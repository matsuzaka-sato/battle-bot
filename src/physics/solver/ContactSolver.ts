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
  initialApproachSpeed: number;
}

interface PreparedManifold {
  manifold: ContactManifold;
  t1: Vec3;
  t2: Vec3;
  points: PreparedPoint[];
}

export interface SolverSettings {
  velocityIterations: number;
  positionIterations: number;
  baumgarteBeta: number;
  penetrationSlop: number;
  restitutionThreshold: number;
  warmStartFactor: number;
}

export const DEFAULT_SOLVER_SETTINGS: SolverSettings = {
  velocityIterations: 12,
  positionIterations: 4,
  baumgarteBeta: 0.08,
  penetrationSlop: 0.008,
  restitutionThreshold: 1.85,
  warmStartFactor: 0.85,
};

/**
 * Sequential Impulse (Projected Gauss-Seidel) 3D Contact Solver
 * with 2-axis Coulomb Friction Cone, Warm Starting, and Baumgarte Stabilization.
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
        // Enforce v_n >= -gap/dt so fast weapon stops cleanly AT surface with ZERO tunneling!
        const isSpeculative = cp.penetration < 0;
        let velocityBias: number;
        if (isSpeculative) {
          velocityBias = cp.penetration / dt; // negative = allowed approach speed to close gap
          cp.normalImpulse = 0;
          cp.tangentImpulse1 = 0;
          cp.tangentImpulse2 = 0;
        } else {
          // Restitution bias (only when approaching faster than threshold)
          const restitutionBias =
            vn < -settings.restitutionThreshold ? -m.restitution * vn : 0;

          // Baumgarte penetration correction bias
          const penBias =
            (settings.baumgarteBeta / dt) *
            Math.max(0, cp.penetration - settings.penetrationSlop);

          velocityBias = Math.max(restitutionBias, penBias);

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
          initialApproachSpeed: Math.max(0, -vn),
        });
      }

      this.prepared.push({ manifold: m, t1, t2, points: pts });
    }
  }

  solveVelocityIteration(): void {
    for (const pm of this.prepared) {
      const { bodyA, bodyB, normal, friction } = pm.manifold;
      const { t1, t2 } = pm;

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

        // 2. Solve 2-Axis Coulomb Friction Cone (sqrt(jt1^2 + jt2^2) <= mu * jn)
        if (friction > 0 && cp.normalImpulse > 0) {
          const vA = bodyA.getVelocityAtOffset(rA);
          const vB = bodyB.getVelocityAtOffset(rB);
          const relVel = vB.sub(vA);

          const dJt1 = -relVel.dot(t1) * pp.tangentMass1;
          const dJt2 = -relVel.dot(t2) * pp.tangentMass2;

          const oldT1 = cp.tangentImpulse1;
          const oldT2 = cp.tangentImpulse2;
          let newT1 = oldT1 + dJt1;
          let newT2 = oldT2 + dJt2;

          const maxFriction = friction * cp.normalImpulse;
          const magSq = newT1 * newT1 + newT2 * newT2;
          if (magSq > maxFriction * maxFriction) {
            const scale = maxFriction / Math.sqrt(magSq);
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
    }
  }

  /**
   * Direct position projection for deep penetrations so heavy high-speed impacts don't tunnel.
   */
  solvePositionProjection(slop: number): void {
    const percent = 0.35;
    for (const pm of this.prepared) {
      const { bodyA, bodyB, normal } = pm.manifold;
      const invMassSum = bodyA.invMass + bodyB.invMass;
      if (invMassSum <= 0) continue;

      let maxPen = 0;
      for (const pp of pm.points) {
        if (pp.point.penetration > maxPen) maxPen = pp.point.penetration;
      }

      const correctionMag = (Math.max(0, maxPen - slop * 2) / invMassSum) * percent;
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
   * Saves warm-start cache and emits impact events for battle damage/sparks.
   */
  finalizeAndCollectImpacts(): CollisionImpactEvent[] {
    this.warmCache.clear();
    const events: CollisionImpactEvent[] = [];

    for (const pm of this.prepared) {
      const m = pm.manifold;
      this.warmCache.set(m.key, m.points);

      let maxImpulse = 0;
      let maxSpeed = 0;
      let bestPoint = m.points[0]?.position ?? Vec3.zero();

      for (const pp of pm.points) {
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
