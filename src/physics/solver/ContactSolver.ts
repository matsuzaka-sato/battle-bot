import { Vec3 } from '../math/Vec3';
import {
  CollisionImpactEvent,
  ContactManifold,
  ContactPoint,
} from '../collision/Contact';

interface PreparedPoint {
  point: ContactPoint;
  rA: Vec3;
  rB: Vec3;
  normalMass: number;
  tangentMass1: number;
  tangentMass2: number;
  velocityBias: number;
  /** Split-Impulse penetration recovery speed (applied ONLY to pseudo-velocities -> zero artificial bounce!) */
  positionBias: number;
  pseudoNormalImpulse: number;
  initialApproachSpeed: number;
}

interface PreparedManifold {
  manifold: ContactManifold;
  t1: Vec3;
  t2: Vec3;
  points: PreparedPoint[];
  /** Effective contact-patch radius for torsional (twist) friction around the normal */
  patchRadius: number;
  twistMass: number;
  accumulatedTwistImpulse: number;
}

export interface SolverSettings {
  velocityIterations: number;
  positionIterations: number;
  baumgarteBeta: number;
  /** Split-Impulse penetration recovery factor (default 0.24) */
  splitImpulseBeta?: number;
  penetrationSlop: number;
  restitutionThreshold: number;
  warmStartFactor: number;
}

export const DEFAULT_SOLVER_SETTINGS: SolverSettings = {
  velocityIterations: 12,
  positionIterations: 4,
  baumgarteBeta: 0.08,
  splitImpulseBeta: 0.24,
  penetrationSlop: 0.008,
  restitutionThreshold: 1.85,
  warmStartFactor: 0.85,
};

/**
 * Sequential Impulse (Projected Gauss-Seidel) 3D Contact Solver
 * with Split-Impulse Stabilization (zero artificial bounce), Static/Dynamic Coulomb Friction,
 * Contact-Patch Torsional Friction, Speculative Contacts, and Warm Starting.
 */
export class ContactSolver {
  private prepared: PreparedManifold[] = [];
  private warmCache = new Map<string, ContactPoint[]>();

  /**
   * Matches newly detected contacts against previous frame's cached impulses for Warm Starting.
   */
  applyWarmCache(manifolds: ContactManifold[]): void {
    const matchDistSq = 0.04 * 0.04;
    for (const m of manifolds) {
      const prevPoints = this.warmCache.get(m.key);
      if (!prevPoints) continue;

      for (const cp of m.points) {
        let best: ContactPoint | null = null;
        let bestD = matchDistSq;
        for (const old of prevPoints) {
          const dA = cp.localA.distanceToSq(old.localA);
          const dB = cp.localB.distanceToSq(old.localB);
          const d = dA + dB;
          if (d < bestD) {
            bestD = d;
            best = old;
          }
        }
        if (best) {
          cp.normalImpulse = best.normalImpulse;
          cp.tangentImpulse1 = best.tangentImpulse1;
          cp.tangentImpulse2 = best.tangentImpulse2;
        }
      }
    }
  }

  prepare(manifolds: ContactManifold[], dt: number, settings: SolverSettings): void {
    this.prepared = [];
    this.applyWarmCache(manifolds);

    for (const m of manifolds) {
      const { bodyA, bodyB, normal } = m;
      const [t1, t2] = normal.computeOrthonormalBasis();
      const invMassSum = bodyA.invMass + bodyB.invMass;
      const pts: PreparedPoint[] = [];

      for (const cp of m.points) {
        const rA = cp.position.sub(bodyA.position);
        const rB = cp.position.sub(bodyB.position);

        // Compute effective mass along normal and 2 tangents
        const calcEffMass = (dir: Vec3): number => {
          const rAxD = rA.cross(dir);
          const rBxD = rB.cross(dir);
          const angA = bodyA.invWorldInertia.mulVec3(rAxD).cross(rA).dot(dir);
          const angB = bodyB.invWorldInertia.mulVec3(rBxD).cross(rB).dot(dir);
          const k = invMassSum + angA + angB;
          return k > 1e-10 ? 1.0 / k : 0;
        };

        const normalMass = calcEffMass(normal);
        const tangentMass1 = calcEffMass(t1);
        const tangentMass2 = calcEffMass(t2);

        // Relative velocity at contact point (B relative to A)
        const vA = bodyA.getVelocityAtOffset(rA);
        const vB = bodyB.getVelocityAtOffset(rB);
        const relVel = vB.sub(vA);
        const vn = relVel.dot(normal);

        // Speculative contact (cp.penetration < 0 = separating gap):
        // Enforce v_n >= -gap/dt so fast bodies/weapons stop cleanly AT surface with ZERO tunneling!
        const isSpeculative = cp.penetration < 0;
        let velocityBias: number;
        let positionBias = 0;
        if (isSpeculative) {
          const gapSpeed = cp.penetration / dt; // negative = max closing speed before surface contact
          // Highly elastic bodies (e >= 0.6, e.g., rubber balls) preserve rebound across speculative step;
          // metallic/robot contacts (e < 0.6) stop cleanly right AT the surface with ZERO air-bounce!
          if (vn < gapSpeed && m.restitution >= 0.6 && -vn > settings.restitutionThreshold) {
            velocityBias = -m.restitution * vn;
          } else {
            velocityBias = gapSpeed;
          }
          cp.normalImpulse = 0;
          cp.tangentImpulse1 = 0;
          cp.tangentImpulse2 = 0;
        } else {
          // Pure Restitution bias ONLY on real velocity (NO Baumgarte leak -> ZERO artificial bounce!)
          velocityBias =
            vn < -settings.restitutionThreshold ? -m.restitution * vn : 0;

          // Split-Impulse penetration recovery speed (solved strictly on pseudo-velocities!)
          const betaPos = settings.splitImpulseBeta ?? Math.max(0.22, settings.baumgarteBeta);
          const penExcess = Math.max(0, cp.penetration - settings.penetrationSlop);
          positionBias = penExcess > 0 ? Math.min(8.0, (betaPos / dt) * penExcess) : 0;

          // Warm-starting: apply cached impulse from previous step
          if (settings.warmStartFactor > 0) {
            cp.normalImpulse *= settings.warmStartFactor;
            cp.tangentImpulse1 *= settings.warmStartFactor;
            cp.tangentImpulse2 *= settings.warmStartFactor;

            const P = normal
              .scale(cp.normalImpulse)
              .addScaled(t1, cp.tangentImpulse1)
              .addScaled(t2, cp.tangentImpulse2);

            bodyA.applyImpulse(P.negate(), rA);
            bodyB.applyImpulse(P, rB);
          } else {
            cp.normalImpulse = 0;
            cp.tangentImpulse1 = 0;
            cp.tangentImpulse2 = 0;
          }
        }

        pts.push({
          point: cp,
          rA,
          rB,
          normalMass,
          tangentMass1,
          tangentMass2,
          velocityBias,
          positionBias,
          pseudoNormalImpulse: 0,
          initialApproachSpeed: Math.max(0, -vn),
        });
      }

      // Compute contact-patch effective radius & torsional inertia for realistic twist friction
      let patchRadius = 0;
      let twistMass = 0;
      if (m.friction > 0 && m.points.length >= 2) {
        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (const cp of m.points) {
          cx += cp.position.x;
          cy += cp.position.y;
          cz += cp.position.z;
        }
        const invLen = 1 / m.points.length;
        cx *= invLen;
        cy *= invLen;
        cz *= invLen;
        let rSum = 0;
        for (const cp of m.points) {
          rSum += Math.hypot(cp.position.x - cx, cp.position.y - cy, cp.position.z - cz);
        }
        patchRadius = Math.min(0.75, rSum * invLen);
        if (patchRadius > 0.03) {
          const kTwist =
            normal.dot(bodyA.invWorldInertia.mulVec3(normal)) +
            normal.dot(bodyB.invWorldInertia.mulVec3(normal));
          twistMass = kTwist > 1e-10 ? 1.0 / kTwist : 0;
        }
      }

      this.prepared.push({
        manifold: m,
        t1,
        t2,
        points: pts,
        patchRadius,
        twistMass,
        accumulatedTwistImpulse: 0,
      });
    }
  }

  solveVelocityIteration(): void {
    for (const pm of this.prepared) {
      const { bodyA, bodyB, normal, friction } = pm.manifold;
      const { t1, t2 } = pm;
      let totalNormalImpulse = 0;

      for (const pp of pm.points) {
        const cp = pp.point;
        const { rA, rB } = pp;

        // 1. Solve Normal Impulse (Non-penetration: lambda_n >= 0)
        {
          const vA = bodyA.getVelocityAtOffset(rA);
          const vB = bodyB.getVelocityAtOffset(rB);
          const vn = vB.sub(vA).dot(normal);

          const dLambda = pp.normalMass * (-vn + pp.velocityBias);
          const oldImpulse = cp.normalImpulse;
          cp.normalImpulse = Math.max(0, oldImpulse + dLambda);
          const applied = cp.normalImpulse - oldImpulse;

          if (Math.abs(applied) > 1e-10) {
            const P = normal.scale(applied);
            bodyA.applyImpulse(P.negate(), rA);
            bodyB.applyImpulse(P, rB);
          }
        }

        totalNormalImpulse += cp.normalImpulse;

        // 2. Solve Static vs Dynamic 2-Axis Coulomb Friction Cone
        // Static friction (1.25 * mu) grips stationary/slow surfaces; breaks to dynamic (0.92 * mu) when sliding!
        if (friction > 0 && cp.normalImpulse > 0) {
          const vA = bodyA.getVelocityAtOffset(rA);
          const vB = bodyB.getVelocityAtOffset(rB);
          const relVel = vB.sub(vA);

          const vt1 = relVel.dot(t1);
          const vt2 = relVel.dot(t2);
          const dJt1 = -vt1 * pp.tangentMass1;
          const dJt2 = -vt2 * pp.tangentMass2;

          const oldT1 = cp.tangentImpulse1;
          const oldT2 = cp.tangentImpulse2;
          let newT1 = oldT1 + dJt1;
          let newT2 = oldT2 + dJt2;

          const maxStatic = friction * 1.25 * cp.normalImpulse;
          const maxDynamic = friction * 0.92 * cp.normalImpulse;
          const slipSpeedSq = vt1 * vt1 + vt2 * vt2;
          const magSq = newT1 * newT1 + newT2 * newT2;
          const isSlipping = slipSpeedSq > 0.048 || magSq > maxStatic * maxStatic;
          if (isSlipping && magSq > maxDynamic * maxDynamic) {
            const scale = maxDynamic / Math.sqrt(magSq);
            newT1 *= scale;
            newT2 *= scale;
          }

          cp.tangentImpulse1 = newT1;
          cp.tangentImpulse2 = newT2;

          const applied1 = newT1 - oldT1;
          const applied2 = newT2 - oldT2;

          if (Math.abs(applied1) > 1e-10 || Math.abs(applied2) > 1e-10) {
            const Pf = t1.scale(applied1).addScaled(t2, applied2);
            bodyA.applyImpulse(Pf.negate(), rA);
            bodyB.applyImpulse(Pf, rB);
          }
        }
      }

      // 3. Solve Contact-Patch Torsional (Twist) Friction around the contact normal
      if (pm.twistMass > 0 && pm.patchRadius > 0.03 && friction > 0 && totalNormalImpulse > 1e-6) {
        const relWn = bodyB.angularVelocity.sub(bodyA.angularVelocity).dot(normal);
        const dTwist = -relWn * pm.twistMass;
        const maxTwist = friction * totalNormalImpulse * pm.patchRadius * 0.16;
        const oldTwist = pm.accumulatedTwistImpulse;
        pm.accumulatedTwistImpulse = Math.max(-maxTwist, Math.min(maxTwist, oldTwist + dTwist));
        const appliedTwist = pm.accumulatedTwistImpulse - oldTwist;
        if (Math.abs(appliedTwist) > 1e-10) {
          const angJ = normal.scale(appliedTwist);
          bodyA.applyAngularImpulse(angJ.negate());
          bodyB.applyAngularImpulse(angJ);
        }
      }
    }
  }

  /**
   * Split-Impulse Pseudo-Velocity Penetration Solver:
   * Resolves overlap with full 3D angular coupling (r x normal) strictly on pseudo-velocities,
   * so bodies separate smoothly without EVER injecting fake bounce into real velocities!
   */
  solvePseudoVelocityIteration(): void {
    for (const pm of this.prepared) {
      const { bodyA, bodyB, normal } = pm.manifold;

      for (const pp of pm.points) {
        if (pp.positionBias <= 0 || pp.normalMass <= 0) continue;
        const { rA, rB } = pp;

        const pvA = bodyA.getPseudoVelocityAtOffset(rA);
        const pvB = bodyB.getPseudoVelocityAtOffset(rB);
        const pvn = pvB.sub(pvA).dot(normal);

        const dLambda = pp.normalMass * (-pvn + pp.positionBias);
        const oldP = pp.pseudoNormalImpulse;
        pp.pseudoNormalImpulse = Math.max(0, oldP + dLambda);
        const applied = pp.pseudoNormalImpulse - oldP;

        if (Math.abs(applied) > 1e-10) {
          const P = normal.scale(applied);
          bodyA.applyPseudoImpulse(P.negate(), rA);
          bodyB.applyPseudoImpulse(P, rB);
        }
      }
    }
  }

  /**
   * Gentle deep-penetration safety net for extreme multi-body overlaps (> 4 * slop only).
   * Normal resting & collision overlaps are already solved smoothly by Split-Impulse above.
   */
  solvePositionProjection(slop: number): void {
    const percent = 0.25;
    for (const pm of this.prepared) {
      const { bodyA, bodyB, normal } = pm.manifold;
      const invMassSum = bodyA.invMass + bodyB.invMass;
      if (invMassSum <= 0) continue;

      let maxPen = 0;
      for (const pp of pm.points) {
        if (pp.point.penetration > maxPen) maxPen = pp.point.penetration;
      }

      const correctionMag = (Math.max(0, maxPen - slop * 4) / invMassSum) * percent;
      if (correctionMag <= 1e-6) continue;

      const corr = normal.scale(correctionMag);
      if (bodyA.type === 'dynamic') {
        bodyA.position.addScaledMut(corr, -bodyA.invMass);
      }
      if (bodyB.type === 'dynamic') {
        bodyB.position.addScaledMut(corr, bodyB.invMass);
      }
    }
  }

  /**
   * Saves warm-start cache and emits impact events (including tangential shear impulse) for battle damage/sparks.
   */
  finalizeAndCollectImpacts(): CollisionImpactEvent[] {
    this.warmCache.clear();
    const events: CollisionImpactEvent[] = [];

    for (const pm of this.prepared) {
      const m = pm.manifold;
      this.warmCache.set(m.key, m.points);

      let maxImpulse = 0;
      let maxTangential = 0;
      let maxSpeed = 0;
      let bestPoint = m.points[0]?.position ?? Vec3.zero();

      for (const pp of pm.points) {
        const tMag = Math.hypot(pp.point.tangentImpulse1, pp.point.tangentImpulse2);
        if (tMag > maxTangential) maxTangential = tMag;
        if (pp.point.normalImpulse > maxImpulse) {
          maxImpulse = pp.point.normalImpulse;
          maxSpeed = pp.initialApproachSpeed;
          bestPoint = pp.point.position;
        }
      }

      if (maxImpulse > 0.5) {
        m.bodyA.lastImpulseMagnitude = Math.max(m.bodyA.lastImpulseMagnitude, maxImpulse);
        m.bodyB.lastImpulseMagnitude = Math.max(m.bodyB.lastImpulseMagnitude, maxImpulse);

        events.push({
          bodyA: m.bodyA,
          bodyB: m.bodyB,
          colliderA: m.colliderA,
          colliderB: m.colliderB,
          point: bestPoint,
          normal: m.normal,
          normalImpulse: maxImpulse,
          tangentialImpulse: maxTangential,
          impactSpeed: maxSpeed,
        });
      }
    }

    return events;
  }

  clearCache(): void {
    this.warmCache.clear();
  }
}
