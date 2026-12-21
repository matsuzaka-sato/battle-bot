import { Vec3 } from '../math/Vec3';
import {
  CollisionImpactEvent,
  ContactManifold,
  ContactPoint,
} from '../collision/Contact';

interface PreparedPoint {
  point: ContactPoint;
  rAx: number; rAy: number; rAz: number;
  rBx: number; rBy: number; rBz: number;
  // Precomputed angular impulse responses: invI * (r x dir) -> zero mat-mul/cross in velocity loop!
  nAngAx: number; nAngAy: number; nAngAz: number;
  nAngBx: number; nAngBy: number; nAngBz: number;
  t1AngAx: number; t1AngAy: number; t1AngAz: number;
  t1AngBx: number; t1AngBy: number; t1AngBz: number;
  t2AngAx: number; t2AngAy: number; t2AngAz: number;
  t2AngBx: number; t2AngBy: number; t2AngBz: number;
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
  nx: number; ny: number; nz: number;
  t1x: number; t1y: number; t1z: number;
  t2x: number; t2y: number; t2z: number;
  points: PreparedPoint[];
  pointCount: number;
  /** Effective contact-patch radius & precomputed invI*n for torsional (twist) friction */
  patchRadius: number;
  twistMass: number;
  twistAngAx: number; twistAngAy: number; twistAngAz: number;
  twistAngBx: number; twistAngBy: number; twistAngBz: number;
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

function createEmptyPreparedPoint(cp: ContactPoint): PreparedPoint {
  return {
    point: cp,
    rAx: 0, rAy: 0, rAz: 0,
    rBx: 0, rBy: 0, rBz: 0,
    nAngAx: 0, nAngAy: 0, nAngAz: 0,
    nAngBx: 0, nAngBy: 0, nAngBz: 0,
    t1AngAx: 0, t1AngAy: 0, t1AngAz: 0,
    t1AngBx: 0, t1AngBy: 0, t1AngBz: 0,
    t2AngAx: 0, t2AngAy: 0, t2AngAz: 0,
    t2AngBx: 0, t2AngBy: 0, t2AngBz: 0,
    normalMass: 0,
    tangentMass1: 0,
    tangentMass2: 0,
    velocityBias: 0,
    positionBias: 0,
    pseudoNormalImpulse: 0,
    initialApproachSpeed: 0,
  };
}

/**
 * Zero-GC Sequential Impulse (Projected Gauss-Seidel) 3D Contact Solver
 * with Precomputed Jacobians, Split-Impulse Stabilization (zero artificial bounce),
 * Static/Dynamic Coulomb Friction, Contact-Patch Torsional Friction, Speculative Contacts, and Warm Starting.
 */
export class ContactSolver {
  private preparedPool: PreparedManifold[] = [];
  private preparedCount = 0;
  private warmCacheNum = new Map<number, ContactPoint[]>();
  private warmCacheStr = new Map<string, ContactPoint[]>();

  /**
   * Matches newly detected contacts against previous frame's cached impulses for Warm Starting.
   */
  applyWarmCache(manifolds: ContactManifold[]): void {
    const matchDistSq = 0.04 * 0.04;
    for (let mi = 0; mi < manifolds.length; mi++) {
      const m = manifolds[mi];
      const prevPoints =
        m.pairId !== undefined
          ? this.warmCacheNum.get(m.pairId)
          : this.warmCacheStr.get(m.key);
      if (!prevPoints) continue;

      const pts = m.points;
      const prevLen = prevPoints.length;
      for (let pi = 0; pi < pts.length; pi++) {
        const cp = pts[pi];
        const lAx = cp.localA.x, lAy = cp.localA.y, lAz = cp.localA.z;
        const lBx = cp.localB.x, lBy = cp.localB.y, lBz = cp.localB.z;
        let best: ContactPoint | null = null;
        let bestD = matchDistSq;
        for (let oi = 0; oi < prevLen; oi++) {
          const old = prevPoints[oi];
          const dxA = lAx - old.localA.x;
          const dyA = lAy - old.localA.y;
          const dzA = lAz - old.localA.z;
          const dxB = lBx - old.localB.x;
          const dyB = lBy - old.localB.y;
          const dzB = lBz - old.localB.z;
          const d = dxA * dxA + dyA * dyA + dzA * dzA + dxB * dxB + dyB * dyB + dzB * dzB;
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
    this.preparedCount = 0;
    this.applyWarmCache(manifolds);

    const invDt = 1.0 / dt;
    const betaPos = settings.splitImpulseBeta ?? Math.max(0.22, settings.baumgarteBeta);
    const slop = settings.penetrationSlop;
    const restThresh = settings.restitutionThreshold;
    const warmFactor = settings.warmStartFactor;

    for (let mi = 0; mi < manifolds.length; mi++) {
      const m = manifolds[mi];
      const bodyA = m.bodyA;
      const bodyB = m.bodyB;
      const normal = m.normal;
      const nx = normal.x, ny = normal.y, nz = normal.z;

      // Branchless-safe orthonormal tangent basis (t1, t2) without Vec3 allocations
      let t1x: number, t1y: number, t1z: number;
      if (Math.abs(nx) >= 0.57735) {
        const inv = 1.0 / Math.hypot(ny, nx);
        t1x = ny * inv;
        t1y = -nx * inv;
        t1z = 0;
      } else {
        const inv = 1.0 / Math.hypot(nz, ny);
        t1x = 0;
        t1y = nz * inv;
        t1z = -ny * inv;
      }
      const t2x = ny * t1z - nz * t1y;
      const t2y = nz * t1x - nx * t1z;
      const t2z = nx * t1y - ny * t1x;

      const invMA = bodyA.invMass;
      const invMB = bodyB.invMass;
      const invMassSum = invMA + invMB;
      const iA = bodyA.invWorldInertia.m;
      const iB = bodyB.invWorldInertia.m;
      const pAx = bodyA.position.x, pAy = bodyA.position.y, pAz = bodyA.position.z;
      const pBx = bodyB.position.x, pBy = bodyB.position.y, pBz = bodyB.position.z;
      const vA = bodyA.linearVelocity;
      const wA = bodyA.angularVelocity;
      const vB = bodyB.linearVelocity;
      const wB = bodyB.angularVelocity;

      let pm = this.preparedPool[this.preparedCount];
      if (!pm) {
        pm = {
          manifold: m,
          nx, ny, nz,
          t1x, t1y, t1z,
          t2x, t2y, t2z,
          points: [],
          pointCount: 0,
          patchRadius: 0,
          twistMass: 0,
          twistAngAx: 0, twistAngAy: 0, twistAngAz: 0,
          twistAngBx: 0, twistAngBy: 0, twistAngBz: 0,
          accumulatedTwistImpulse: 0,
        };
        this.preparedPool[this.preparedCount] = pm;
      } else {
        pm.manifold = m;
        pm.nx = nx; pm.ny = ny; pm.nz = nz;
        pm.t1x = t1x; pm.t1y = t1y; pm.t1z = t1z;
        pm.t2x = t2x; pm.t2y = t2y; pm.t2z = t2z;
        pm.accumulatedTwistImpulse = 0;
      }
      this.preparedCount++;

      const mPts = m.points;
      const ptCount = mPts.length;
      pm.pointCount = ptCount;

      for (let pi = 0; pi < ptCount; pi++) {
        const cp = mPts[pi];
        let pp = pm.points[pi];
        if (!pp) {
          pp = createEmptyPreparedPoint(cp);
          pm.points[pi] = pp;
        } else {
          pp.point = cp;
        }

        const rAx = cp.position.x - pAx;
        const rAy = cp.position.y - pAy;
        const rAz = cp.position.z - pAz;
        const rBx = cp.position.x - pBx;
        const rBy = cp.position.y - pBy;
        const rBz = cp.position.z - pBz;
        pp.rAx = rAx; pp.rAy = rAy; pp.rAz = rAz;
        pp.rBx = rBx; pp.rBy = rBy; pp.rBz = rBz;

        // Precompute Normal Jacobian: r x n and invI * (r x n)
        const rnAx = rAy * nz - rAz * ny;
        const rnAy = rAz * nx - rAx * nz;
        const rnAz = rAx * ny - rAy * nx;
        const rnBx = rBy * nz - rBz * ny;
        const rnBy = rBz * nx - rBx * nz;
        const rnBz = rBx * ny - rBy * nx;

        const nAngAx = iA[0] * rnAx + iA[1] * rnAy + iA[2] * rnAz;
        const nAngAy = iA[3] * rnAx + iA[4] * rnAy + iA[5] * rnAz;
        const nAngAz = iA[6] * rnAx + iA[7] * rnAy + iA[8] * rnAz;
        const nAngBx = iB[0] * rnBx + iB[1] * rnBy + iB[2] * rnBz;
        const nAngBy = iB[3] * rnBx + iB[4] * rnBy + iB[5] * rnBz;
        const nAngBz = iB[6] * rnBx + iB[7] * rnBy + iB[8] * rnBz;
        pp.nAngAx = nAngAx; pp.nAngAy = nAngAy; pp.nAngAz = nAngAz;
        pp.nAngBx = nAngBx; pp.nAngBy = nAngBy; pp.nAngBz = nAngBz;

        const kN =
          invMassSum +
          (nAngAx * rnAx + nAngAy * rnAy + nAngAz * rnAz) +
          (nAngBx * rnBx + nAngBy * rnBy + nAngBz * rnBz);
        pp.normalMass = kN > 1e-10 ? 1.0 / kN : 0;

        // Precompute Tangent 1 Jacobian: r x t1 and invI * (r x t1)
        const rt1Ax = rAy * t1z - rAz * t1y;
        const rt1Ay = rAz * t1x - rAx * t1z;
        const rt1Az = rAx * t1y - rAy * t1x;
        const rt1Bx = rBy * t1z - rBz * t1y;
        const rt1By = rBz * t1x - rBx * t1z;
        const rt1Bz = rBx * t1y - rBy * t1x;

        const t1AngAx = iA[0] * rt1Ax + iA[1] * rt1Ay + iA[2] * rt1Az;
        const t1AngAy = iA[3] * rt1Ax + iA[4] * rt1Ay + iA[5] * rt1Az;
        const t1AngAz = iA[6] * rt1Ax + iA[7] * rt1Ay + iA[8] * rt1Az;
        const t1AngBx = iB[0] * rt1Bx + iB[1] * rt1By + iB[2] * rt1Bz;
        const t1AngBy = iB[3] * rt1Bx + iB[4] * rt1By + iB[5] * rt1Bz;
        const t1AngBz = iB[6] * rt1Bx + iB[7] * rt1By + iB[8] * rt1Bz;
        pp.t1AngAx = t1AngAx; pp.t1AngAy = t1AngAy; pp.t1AngAz = t1AngAz;
        pp.t1AngBx = t1AngBx; pp.t1AngBy = t1AngBy; pp.t1AngBz = t1AngBz;

        const kT1 =
          invMassSum +
          (t1AngAx * rt1Ax + t1AngAy * rt1Ay + t1AngAz * rt1Az) +
          (t1AngBx * rt1Bx + t1AngBy * rt1By + t1AngBz * rt1Bz);
        pp.tangentMass1 = kT1 > 1e-10 ? 1.0 / kT1 : 0;

        // Precompute Tangent 2 Jacobian: r x t2 and invI * (r x t2)
        const rt2Ax = rAy * t2z - rAz * t2y;
        const rt2Ay = rAz * t2x - rAx * t2z;
        const rt2Az = rAx * t2y - rAy * t2x;
        const rt2Bx = rBy * t2z - rBz * t2y;
        const rt2By = rBz * t2x - rBx * t2z;
        const rt2Bz = rBx * t2y - rBy * t2x;

        const t2AngAx = iA[0] * rt2Ax + iA[1] * rt2Ay + iA[2] * rt2Az;
        const t2AngAy = iA[3] * rt2Ax + iA[4] * rt2Ay + iA[5] * rt2Az;
        const t2AngAz = iA[6] * rt2Ax + iA[7] * rt2Ay + iA[8] * rt2Az;
        const t2AngBx = iB[0] * rt2Bx + iB[1] * rt2By + iB[2] * rt2Bz;
        const t2AngBy = iB[3] * rt2Bx + iB[4] * rt2By + iB[5] * rt2Bz;
        const t2AngBz = iB[6] * rt2Bx + iB[7] * rt2By + iB[8] * rt2Bz;
        pp.t2AngAx = t2AngAx; pp.t2AngAy = t2AngAy; pp.t2AngAz = t2AngAz;
        pp.t2AngBx = t2AngBx; pp.t2AngBy = t2AngBy; pp.t2AngBz = t2AngBz;

        const kT2 =
          invMassSum +
          (t2AngAx * rt2Ax + t2AngAy * rt2Ay + t2AngAz * rt2Az) +
          (t2AngBx * rt2Bx + t2AngBy * rt2By + t2AngBz * rt2Bz);
        pp.tangentMass2 = kT2 > 1e-10 ? 1.0 / kT2 : 0;

        // Relative velocity at contact point (B relative to A)
        const rvx = (vB.x + (wB.y * rBz - wB.z * rBy)) - (vA.x + (wA.y * rAz - wA.z * rAy));
        const rvy = (vB.y + (wB.z * rBx - wB.x * rBz)) - (vA.y + (wA.z * rAx - wA.x * rAz));
        const rvz = (vB.z + (wB.x * rBy - wB.y * rBx)) - (vA.z + (wA.x * rAy - wA.y * rAx));
        const vn = rvx * nx + rvy * ny + rvz * nz;

        // Speculative vs real penetration bias
        const isSpeculative = cp.penetration < 0;
        let velocityBias: number;
        let positionBias = 0;
        if (isSpeculative) {
          const gapSpeed = cp.penetration * invDt;
          if (vn < gapSpeed && m.restitution >= 0.6 && -vn > restThresh) {
            velocityBias = -m.restitution * vn;
          } else {
            velocityBias = gapSpeed;
          }
          cp.normalImpulse = 0;
          cp.tangentImpulse1 = 0;
          cp.tangentImpulse2 = 0;
        } else {
          velocityBias = vn < -restThresh ? -m.restitution * vn : 0;
          const penExcess = cp.penetration - slop;
          positionBias = penExcess > 0 ? Math.min(8.0, betaPos * invDt * penExcess) : 0;

          if (warmFactor > 0) {
            const jn = cp.normalImpulse * warmFactor;
            const jt1 = cp.tangentImpulse1 * warmFactor;
            const jt2 = cp.tangentImpulse2 * warmFactor;
            cp.normalImpulse = jn;
            cp.tangentImpulse1 = jt1;
            cp.tangentImpulse2 = jt2;

            if (jn !== 0 || jt1 !== 0 || jt2 !== 0) {
              const px = nx * jn + t1x * jt1 + t2x * jt2;
              const py = ny * jn + t1y * jt1 + t2y * jt2;
              const pz = nz * jn + t1z * jt1 + t2z * jt2;
              if (invMA > 0) {
                vA.x -= px * invMA;
                vA.y -= py * invMA;
                vA.z -= pz * invMA;
                wA.x -= nAngAx * jn + t1AngAx * jt1 + t2AngAx * jt2;
                wA.y -= nAngAy * jn + t1AngAy * jt1 + t2AngAy * jt2;
                wA.z -= nAngAz * jn + t1AngAz * jt1 + t2AngAz * jt2;
              }
              if (invMB > 0) {
                vB.x += px * invMB;
                vB.y += py * invMB;
                vB.z += pz * invMB;
                wB.x += nAngBx * jn + t1AngBx * jt1 + t2AngBx * jt2;
                wB.y += nAngBy * jn + t1AngBy * jt1 + t2AngBy * jt2;
                wB.z += nAngBz * jn + t1AngBz * jt1 + t2AngBz * jt2;
              }
            }
          } else {
            cp.normalImpulse = 0;
            cp.tangentImpulse1 = 0;
            cp.tangentImpulse2 = 0;
          }
        }

        pp.velocityBias = velocityBias;
        pp.positionBias = positionBias;
        pp.pseudoNormalImpulse = 0;
        pp.initialApproachSpeed = vn < 0 ? -vn : 0;
      }

      // Compute contact-patch effective radius & precomputed invI * n for torsional (twist) friction
      let patchRadius = 0;
      let twistMass = 0;
      if (m.friction > 0 && ptCount >= 2) {
        let cx = 0, cy = 0, cz = 0;
        for (let pi = 0; pi < ptCount; pi++) {
          const p = mPts[pi].position;
          cx += p.x; cy += p.y; cz += p.z;
        }
        const invLen = 1.0 / ptCount;
        cx *= invLen; cy *= invLen; cz *= invLen;
        let rSum = 0;
        for (let pi = 0; pi < ptCount; pi++) {
          const p = mPts[pi].position;
          const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
          rSum += Math.sqrt(dx * dx + dy * dy + dz * dz);
        }
        patchRadius = rSum * invLen;
        if (patchRadius > 0.75) patchRadius = 0.75;
        if (patchRadius > 0.03) {
          const twAx = iA[0] * nx + iA[1] * ny + iA[2] * nz;
          const twAy = iA[3] * nx + iA[4] * ny + iA[5] * nz;
          const twAz = iA[6] * nx + iA[7] * ny + iA[8] * nz;
          const twBx = iB[0] * nx + iB[1] * ny + iB[2] * nz;
          const twBy = iB[3] * nx + iB[4] * ny + iB[5] * nz;
          const twBz = iB[6] * nx + iB[7] * ny + iB[8] * nz;
          pm.twistAngAx = twAx; pm.twistAngAy = twAy; pm.twistAngAz = twAz;
          pm.twistAngBx = twBx; pm.twistAngBy = twBy; pm.twistAngBz = twBz;
          const kTwist = (twAx + twBx) * nx + (twAy + twBy) * ny + (twAz + twBz) * nz;
          twistMass = kTwist > 1e-10 ? 1.0 / kTwist : 0;
        }
      }
      pm.patchRadius = patchRadius;
      pm.twistMass = twistMass;
    }
  }

  solveVelocityIteration(): number {
    const pCount = this.preparedCount;
    let maxDelta = 0;

    for (let mi = 0; mi < pCount; mi++) {
      const pm = this.preparedPool[mi];
      const m = pm.manifold;
      const bodyA = m.bodyA;
      const bodyB = m.bodyB;
      const invMA = bodyA.invMass;
      const invMB = bodyB.invMass;
      const vA = bodyA.linearVelocity;
      const wA = bodyA.angularVelocity;
      const vB = bodyB.linearVelocity;
      const wB = bodyB.angularVelocity;

      // Register-hoist body velocities into local JS floats for the entire manifold!
      let vAx = vA.x, vAy = vA.y, vAz = vA.z;
      let wAx = wA.x, wAy = wA.y, wAz = wA.z;
      let vBx = vB.x, vBy = vB.y, vBz = vB.z;
      let wBx = wB.x, wBy = wB.y, wBz = wB.z;
      let dirtyA = false;
      let dirtyB = false;

      const friction = m.friction;
      const nx = pm.nx, ny = pm.ny, nz = pm.nz;
      const t1x = pm.t1x, t1y = pm.t1y, t1z = pm.t1z;
      const t2x = pm.t2x, t2y = pm.t2y, t2z = pm.t2z;

      let totalNormalImpulse = 0;
      const ptCount = pm.pointCount;
      const pts = pm.points;

      for (let pi = 0; pi < ptCount; pi++) {
        const pp = pts[pi];
        const cp = pp.point;
        const rAx = pp.rAx, rAy = pp.rAy, rAz = pp.rAz;
        const rBx = pp.rBx, rBy = pp.rBy, rBz = pp.rBz;

        // 1. Solve Normal Impulse (Non-penetration: lambda_n >= 0) — ZERO allocations!
        let rvx = (vBx + (wBy * rBz - wBz * rBy)) - (vAx + (wAy * rAz - wAz * rAy));
        let rvy = (vBy + (wBz * rBx - wBx * rBz)) - (vAy + (wAz * rAx - wAx * rAz));
        let rvz = (vBz + (wBx * rBy - wBy * rBx)) - (vAz + (wAx * rAy - wAy * rAx));
        const vn = rvx * nx + rvy * ny + rvz * nz;

        const dLambda = pp.normalMass * (-vn + pp.velocityBias);
        const oldImpulse = cp.normalImpulse;
        const nextImpulse = oldImpulse + dLambda;
        const clamped = nextImpulse > 0 ? nextImpulse : 0;
        cp.normalImpulse = clamped;
        const applied = clamped - oldImpulse;
        const absApplied = applied < 0 ? -applied : applied;
        let normalChanged = false;

        if (absApplied > 1e-10) {
          if (absApplied > maxDelta) maxDelta = absApplied;
          normalChanged = true;
          if (invMA > 0) {
            const sA = applied * invMA;
            vAx -= nx * sA; vAy -= ny * sA; vAz -= nz * sA;
            wAx -= pp.nAngAx * applied; wAy -= pp.nAngAy * applied; wAz -= pp.nAngAz * applied;
            dirtyA = true;
          }
          if (invMB > 0) {
            const sB = applied * invMB;
            vBx += nx * sB; vBy += ny * sB; vBz += nz * sB;
            wBx += pp.nAngBx * applied; wBy += pp.nAngBy * applied; wBz += pp.nAngBz * applied;
            dirtyB = true;
          }
        }

        totalNormalImpulse += clamped;

        // 2. Solve Static vs Dynamic 2-Axis Coulomb Friction Cone (reuses rv if normal didn't change!)
        if (friction > 0 && clamped > 0) {
          if (normalChanged) {
            rvx = (vBx + (wBy * rBz - wBz * rBy)) - (vAx + (wAy * rAz - wAz * rAy));
            rvy = (vBy + (wBz * rBx - wBx * rBz)) - (vAy + (wAz * rAx - wAx * rAz));
            rvz = (vBz + (wBx * rBy - wBy * rBx)) - (vAz + (wAx * rAy - wAy * rAx));
          }

          const vt1 = rvx * t1x + rvy * t1y + rvz * t1z;
          const vt2 = rvx * t2x + rvy * t2y + rvz * t2z;

          const oldT1 = cp.tangentImpulse1;
          const oldT2 = cp.tangentImpulse2;
          let newT1 = oldT1 - vt1 * pp.tangentMass1;
          let newT2 = oldT2 - vt2 * pp.tangentMass2;

          const muJn = friction * clamped;
          const maxStatic = muJn * 1.25;
          const maxDynamic = muJn * 0.92;
          const slipSpeedSq = vt1 * vt1 + vt2 * vt2;
          const magSq = newT1 * newT1 + newT2 * newT2;
          if ((slipSpeedSq > 0.048 || magSq > maxStatic * maxStatic) && magSq > maxDynamic * maxDynamic) {
            const scale = maxDynamic / Math.sqrt(magSq);
            newT1 *= scale;
            newT2 *= scale;
          }

          cp.tangentImpulse1 = newT1;
          cp.tangentImpulse2 = newT2;

          const applied1 = newT1 - oldT1;
          const applied2 = newT2 - oldT2;
          const abs1 = applied1 < 0 ? -applied1 : applied1;
          const abs2 = applied2 < 0 ? -applied2 : applied2;

          if (abs1 > 1e-10 || abs2 > 1e-10) {
            if (abs1 > maxDelta) maxDelta = abs1;
            if (abs2 > maxDelta) maxDelta = abs2;
            const pfx = t1x * applied1 + t2x * applied2;
            const pfy = t1y * applied1 + t2y * applied2;
            const pfz = t1z * applied1 + t2z * applied2;
            if (invMA > 0) {
              vAx -= pfx * invMA; vAy -= pfy * invMA; vAz -= pfz * invMA;
              wAx -= pp.t1AngAx * applied1 + pp.t2AngAx * applied2;
              wAy -= pp.t1AngAy * applied1 + pp.t2AngAy * applied2;
              wAz -= pp.t1AngAz * applied1 + pp.t2AngAz * applied2;
              dirtyA = true;
            }
            if (invMB > 0) {
              vBx += pfx * invMB; vBy += pfy * invMB; vBz += pfz * invMB;
              wBx += pp.t1AngBx * applied1 + pp.t2AngBx * applied2;
              wBy += pp.t1AngBy * applied1 + pp.t2AngBy * applied2;
              wBz += pp.t1AngBz * applied1 + pp.t2AngBz * applied2;
              dirtyB = true;
            }
          }
        }
      }

      // 3. Solve Contact-Patch Torsional (Twist) Friction around the contact normal
      if (pm.twistMass > 0 && pm.patchRadius > 0.03 && friction > 0 && totalNormalImpulse > 1e-6) {
        const relWn = (wBx - wAx) * nx + (wBy - wAy) * ny + (wBz - wAz) * nz;
        const dTwist = -relWn * pm.twistMass;
        const maxTwist = friction * totalNormalImpulse * pm.patchRadius * 0.16;
        const oldTwist = pm.accumulatedTwistImpulse;
        let nextTwist = oldTwist + dTwist;
        if (nextTwist > maxTwist) nextTwist = maxTwist;
        else if (nextTwist < -maxTwist) nextTwist = -maxTwist;
        pm.accumulatedTwistImpulse = nextTwist;
        const appliedTwist = nextTwist - oldTwist;
        const absT = appliedTwist < 0 ? -appliedTwist : appliedTwist;
        if (absT > 1e-10) {
          if (absT > maxDelta) maxDelta = absT;
          if (invMA > 0) {
            wAx -= pm.twistAngAx * appliedTwist; wAy -= pm.twistAngAy * appliedTwist; wAz -= pm.twistAngAz * appliedTwist;
            dirtyA = true;
          }
          if (invMB > 0) {
            wBx += pm.twistAngBx * appliedTwist; wBy += pm.twistAngBy * appliedTwist; wBz += pm.twistAngBz * appliedTwist;
            dirtyB = true;
          }
        }
      }

      // Write back hoisted velocity registers once per manifold
      if (dirtyA) {
        vA.x = vAx; vA.y = vAy; vA.z = vAz;
        wA.x = wAx; wA.y = wAy; wA.z = wAz;
      }
      if (dirtyB) {
        vB.x = vBx; vB.y = vBy; vB.z = vBz;
        wB.x = wBx; wB.y = wBy; wB.z = wBz;
      }
    }

    return maxDelta;
  }

  /**
   * Zero-GC Split-Impulse Pseudo-Velocity Penetration Solver:
   * Resolves overlap with full 3D angular coupling (r x normal) strictly on pseudo-velocities,
   * so bodies separate smoothly without EVER injecting fake bounce into real velocities!
   */
  solvePseudoVelocityIteration(): void {
    const pCount = this.preparedCount;
    for (let mi = 0; mi < pCount; mi++) {
      const pm = this.preparedPool[mi];
      const m = pm.manifold;
      const bodyA = m.bodyA;
      const bodyB = m.bodyB;
      const invMA = bodyA.invMass;
      const invMB = bodyB.invMass;
      const pvA = bodyA.pseudoLinearVelocity;
      const pwA = bodyA.pseudoAngularVelocity;
      const pvB = bodyB.pseudoLinearVelocity;
      const pwB = bodyB.pseudoAngularVelocity;
      const nx = pm.nx, ny = pm.ny, nz = pm.nz;
      const ptCount = pm.pointCount;
      const pts = pm.points;

      for (let pi = 0; pi < ptCount; pi++) {
        const pp = pts[pi];
        if (pp.positionBias <= 0 || pp.normalMass <= 0) continue;
        const rAx = pp.rAx, rAy = pp.rAy, rAz = pp.rAz;
        const rBx = pp.rBx, rBy = pp.rBy, rBz = pp.rBz;

        const rvx = (pvB.x + (pwB.y * rBz - pwB.z * rBy)) - (pvA.x + (pwA.y * rAz - pwA.z * rAy));
        const rvy = (pvB.y + (pwB.z * rBx - pwB.x * rBz)) - (pvA.y + (pwA.z * rAx - pwA.x * rAz));
        const rvz = (pvB.z + (pwB.x * rBy - pwB.y * rBx)) - (pvA.z + (pwA.x * rAy - pwA.y * rAx));
        const pvn = rvx * nx + rvy * ny + rvz * nz;

        const dLambda = pp.normalMass * (-pvn + pp.positionBias);
        const oldP = pp.pseudoNormalImpulse;
        const nextP = oldP + dLambda;
        const clamped = nextP > 0 ? nextP : 0;
        pp.pseudoNormalImpulse = clamped;
        const applied = clamped - oldP;

        if (applied > 1e-10 || applied < -1e-10) {
          if (invMA > 0) {
            const sA = applied * invMA;
            pvA.x -= nx * sA;
            pvA.y -= ny * sA;
            pvA.z -= nz * sA;
            pwA.x -= pp.nAngAx * applied;
            pwA.y -= pp.nAngAy * applied;
            pwA.z -= pp.nAngAz * applied;
          }
          if (invMB > 0) {
            const sB = applied * invMB;
            pvB.x += nx * sB;
            pvB.y += ny * sB;
            pvB.z += nz * sB;
            pwB.x += pp.nAngBx * applied;
            pwB.y += pp.nAngBy * applied;
            pwB.z += pp.nAngBz * applied;
          }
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
    const threshold = slop * 4;
    const pCount = this.preparedCount;
    for (let mi = 0; mi < pCount; mi++) {
      const pm = this.preparedPool[mi];
      const { bodyA, bodyB } = pm.manifold;
      const invMA = bodyA.invMass;
      const invMB = bodyB.invMass;
      const invMassSum = invMA + invMB;
      if (invMassSum <= 0) continue;

      let maxPen = 0;
      const ptCount = pm.pointCount;
      const pts = pm.points;
      for (let pi = 0; pi < ptCount; pi++) {
        const pen = pts[pi].point.penetration;
        if (pen > maxPen) maxPen = pen;
      }

      const excess = maxPen - threshold;
      if (excess <= 1e-6) continue;
      const correctionMag = (excess / invMassSum) * percent;

      if (invMA > 0) {
        const sA = correctionMag * invMA;
        bodyA.position.x -= pm.nx * sA;
        bodyA.position.y -= pm.ny * sA;
        bodyA.position.z -= pm.nz * sA;
      }
      if (invMB > 0) {
        const sB = correctionMag * invMB;
        bodyB.position.x += pm.nx * sB;
        bodyB.position.y += pm.ny * sB;
        bodyB.position.z += pm.nz * sB;
      }
    }
  }

  /**
   * Saves warm-start cache and emits impact events (including tangential shear impulse) for battle damage/sparks.
   */
  finalizeAndCollectImpacts(outEvents: CollisionImpactEvent[] = []): CollisionImpactEvent[] {
    this.warmCacheNum.clear();
    this.warmCacheStr.clear();
    const pCount = this.preparedCount;

    for (let mi = 0; mi < pCount; mi++) {
      const pm = this.preparedPool[mi];
      const m = pm.manifold;
      if (m.pairId !== undefined) {
        this.warmCacheNum.set(m.pairId, m.points);
      } else {
        this.warmCacheStr.set(m.key, m.points);
      }

      let maxImpulse = 0;
      let maxTangentialSq = 0;
      let maxSpeed = 0;
      let bestPoint: Vec3 | null = null;

      const ptCount = pm.pointCount;
      const pts = pm.points;
      for (let pi = 0; pi < ptCount; pi++) {
        const pp = pts[pi];
        const cp = pp.point;
        const tSq = cp.tangentImpulse1 * cp.tangentImpulse1 + cp.tangentImpulse2 * cp.tangentImpulse2;
        if (tSq > maxTangentialSq) maxTangentialSq = tSq;
        if (cp.normalImpulse > maxImpulse) {
          maxImpulse = cp.normalImpulse;
          maxSpeed = pp.initialApproachSpeed;
          bestPoint = cp.position;
        }
      }

      if (maxImpulse > 0.5) {
        if (maxImpulse > m.bodyA.lastImpulseMagnitude) m.bodyA.lastImpulseMagnitude = maxImpulse;
        if (maxImpulse > m.bodyB.lastImpulseMagnitude) m.bodyB.lastImpulseMagnitude = maxImpulse;

        // Clone pooled point & normal for external listeners so double-buffered narrow-phase pools stay safe!
        outEvents.push({
          bodyA: m.bodyA,
          bodyB: m.bodyB,
          colliderA: m.colliderA,
          colliderB: m.colliderB,
          point: bestPoint ? new Vec3(bestPoint.x, bestPoint.y, bestPoint.z) : Vec3.zero(),
          normal: new Vec3(m.normal.x, m.normal.y, m.normal.z),
          normalImpulse: maxImpulse,
          tangentialImpulse: maxTangentialSq > 0 ? Math.sqrt(maxTangentialSq) : 0,
          impactSpeed: maxSpeed,
        });
      }
    }

    return outEvents;
  }

  clearCache(): void {
    this.warmCacheNum.clear();
    this.warmCacheStr.clear();
    this.preparedCount = 0;
  }
}
