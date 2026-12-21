import { Vec3 } from '../math/Vec3';
import { Quat } from '../math/Quat';
import { Mat3 } from '../math/Mat3';
import { ColliderInstance, computeShapeInertia } from './Shape';

export type BodyType = 'dynamic' | 'static' | 'kinematic';

export interface RigidBodyOptions {
  id: string;
  label?: string;
  type?: BodyType;
  position?: Vec3;
  orientation?: Quat;
  linearVelocity?: Vec3;
  angularVelocity?: Vec3;
  linearDamping?: number;
  angularDamping?: number;
  /** Quadratic aerodynamic drag coefficient (0.5 * rho * Cd * A); realistic airborne arcs! */
  linearAeroDrag?: number;
  /** Quadratic rotational windage drag (realistic high-RPM spinner air resistance) */
  angularAeroDrag?: number;
  colliders?: ColliderInstance[];
  collisionGroup?: number;
  collisionMask?: number;
  enableGyroscopic?: boolean;
  /** Optional custom inertia scale (e.g., high-inertia flywheel/spinner) */
  inertiaScale?: number;
}

// Module-scoped scratch matrix for zero-GC inertia similarity transform
const _scratchRotMat = Mat3.identity();

/**
 * 3D Rigid Body supporting Compound Colliders, Parallel Axis Theorem Inertia,
 * World-Space Inertia Tensor, and Implicit Gyroscopic Torque integration.
 */
export class RigidBody {
  private static nextUid = 1;
  /** Fast numeric ID for zero-allocation broad-phase pair keys */
  public readonly uid: number = RigidBody.nextUid++;
  public readonly id: string;
  public label: string;
  public type: BodyType;

  // Last orientation snapshot for skipping redundant world-inertia recomputation
  private inertiaQx = NaN;
  private inertiaQy = NaN;
  private inertiaQz = NaN;
  private inertiaQw = NaN;

  // Spatial state
  public position: Vec3;
  public orientation: Quat;
  public linearVelocity: Vec3;
  public angularVelocity: Vec3;

  // Split-Impulse pseudo-velocities (used ONLY for penetration recovery -> ZERO artificial bounce!)
  public pseudoLinearVelocity: Vec3 = Vec3.zero();
  public pseudoAngularVelocity: Vec3 = Vec3.zero();

  // Force & Torque accumulators
  public force: Vec3 = Vec3.zero();
  public torque: Vec3 = Vec3.zero();

  // Mass & Inertia properties
  public mass = 0;
  public invMass = 0;
  /** True compound Center of Mass offset in body-local coordinates */
  public comLocal: Vec3 = Vec3.zero();
  public localInertia: Mat3 = Mat3.zero();
  public invLocalInertia: Mat3 = Mat3.zero();
  public worldInertia: Mat3 = Mat3.zero();
  public invWorldInertia: Mat3 = Mat3.zero();

  public linearDamping: number;
  public angularDamping: number;
  public linearAeroDrag: number;
  public angularAeroDrag: number;
  public enableGyroscopic: boolean;
  public inertiaScale: number;

  // Collision filtering bitmasks
  public collisionGroup: number;
  public collisionMask: number;

  // Compound colliders attached to this rigid body
  public colliders: ColliderInstance[] = [];

  // Battle / Telemetry metadata
  public hp = 100;
  public maxHp = 100;
  public lastImpulseMagnitude = 0;

  constructor(opts: RigidBodyOptions) {
    this.id = opts.id;
    this.label = opts.label ?? opts.id;
    this.type = opts.type ?? 'dynamic';
    this.position = opts.position ? opts.position.clone() : Vec3.zero();
    this.orientation = opts.orientation ? opts.orientation.clone().normalize() : Quat.identity();
    this.linearVelocity = opts.linearVelocity ? opts.linearVelocity.clone() : Vec3.zero();
    this.angularVelocity = opts.angularVelocity ? opts.angularVelocity.clone() : Vec3.zero();
    this.linearDamping = opts.linearDamping ?? 0.05;
    this.angularDamping = opts.angularDamping ?? 0.05;
    this.linearAeroDrag = opts.linearAeroDrag ?? (this.linearDamping === 0 ? 0 : 0.015);
    this.angularAeroDrag = opts.angularAeroDrag ?? (this.angularDamping === 0 ? 0 : 0.0004);
    this.collisionGroup = opts.collisionGroup ?? 0x0001;
    this.collisionMask = opts.collisionMask ?? 0xffff;
    this.enableGyroscopic = opts.enableGyroscopic ?? true;
    this.inertiaScale = opts.inertiaScale ?? 1.0;

    if (opts.colliders) {
      for (const c of opts.colliders) {
        this.colliders.push(c);
      }
    }

    this.recomputeMassData();
  }

  addCollider(c: ColliderInstance, recompute = true): void {
    this.colliders.push(c);
    if (recompute) this.recomputeMassData();
  }

  /**
   * Computes compound mass and 3x3 inertia tensor using the Parallel Axis Theorem:
   *   I_total = sum_i [ R_i * I_cm_i * R_i^T + m_i * ((r_i . r_i) E - r_i (x) r_i) ]
   */
  recomputeMassData(): void {
    if (this.type !== 'dynamic') {
      this.mass = 0;
      this.invMass = 0;
      this.comLocal.set(0, 0, 0);
      this.localInertia = Mat3.zero();
      this.invLocalInertia = Mat3.zero();
      this.worldInertia = Mat3.zero();
      this.invWorldInertia = Mat3.zero();
      return;
    }

    let totalMass = 0;
    const weightedPos = Vec3.zero();
    let totalI = Mat3.zero();

    for (const c of this.colliders) {
      if (c.mass <= 0) continue;
      totalMass += c.mass;
      weightedPos.addScaledMut(c.localPosition, c.mass);

      // Rotate shape inertia into body frame
      const Rlocal = c.localOrientation.toMat3();
      const Icm = computeShapeInertia(c.shape, c.mass);
      const Irot = Mat3.similarityTransform(Rlocal, Icm);

      // Parallel axis theorem shift by r = c.localPosition
      const r = c.localPosition;
      const rSq = r.lengthSq();
      const Ishift = new Mat3(
        c.mass * (rSq - r.x * r.x), -c.mass * r.x * r.y,       -c.mass * r.x * r.z,
        -c.mass * r.y * r.x,        c.mass * (rSq - r.y * r.y), -c.mass * r.y * r.z,
        -c.mass * r.z * r.x,        -c.mass * r.z * r.y,        c.mass * (rSq - r.z * r.z)
      );

      totalI = totalI.add(Irot).add(Ishift);
    }

    if (totalMass <= 1e-8) {
      totalMass = 1.0;
      this.comLocal.set(0, 0, 0);
      totalI = Mat3.diagonal(0.2, 0.2, 0.2);
    } else {
      this.comLocal = weightedPos.scale(1.0 / totalMass);
    }

    this.mass = totalMass;
    this.invMass = 1.0 / totalMass;
    this.localInertia = totalI.scale(this.inertiaScale);
    this.invLocalInertia = this.localInertia.invert();
    this.inertiaQx = NaN;
    this.updateWorldInertia();
  }

  updateWorldInertia(): void {
    if (this.type !== 'dynamic') return;
    const q = this.orientation;
    if (
      q.x === this.inertiaQx &&
      q.y === this.inertiaQy &&
      q.z === this.inertiaQz &&
      q.w === this.inertiaQw
    ) {
      return;
    }
    this.inertiaQx = q.x;
    this.inertiaQy = q.y;
    this.inertiaQz = q.z;
    this.inertiaQw = q.w;
    _scratchRotMat.setFromQuat(q.x, q.y, q.z, q.w);
    this.worldInertia.setSimilarityTransform(_scratchRotMat, this.localInertia);
    this.invWorldInertia.setSimilarityTransform(_scratchRotMat, this.invLocalInertia);
  }

  applyForce(f: Vec3): void {
    if (this.type !== 'dynamic') return;
    this.force.addMut(f);
  }

  applyForceAtWorldPoint(f: Vec3, worldPoint: Vec3): void {
    if (this.type !== 'dynamic') return;
    this.force.addMut(f);
    const r = worldPoint.sub(this.position);
    this.torque.addMut(r.cross(f));
  }

  applyTorque(t: Vec3): void {
    if (this.type !== 'dynamic') return;
    this.torque.addMut(t);
  }

  applyImpulse(j: Vec3, r: Vec3): void {
    if (this.type !== 'dynamic') return;
    this.linearVelocity.addScaledMut(j, this.invMass);
    const dOmega = this.invWorldInertia.mulVec3(r.cross(j));
    this.angularVelocity.addMut(dOmega);
  }

  applyAngularImpulse(angImpulse: Vec3): void {
    if (this.type !== 'dynamic') return;
    const dOmega = this.invWorldInertia.mulVec3(angImpulse);
    this.angularVelocity.addMut(dOmega);
  }

  /** Split-Impulse pseudo-impulse (corrects overlap with full angular coupling without adding bounce!) */
  applyPseudoImpulse(j: Vec3, r: Vec3): void {
    if (this.type !== 'dynamic') return;
    this.pseudoLinearVelocity.addScaledMut(j, this.invMass);
    const dOmega = this.invWorldInertia.mulVec3(r.cross(j));
    this.pseudoAngularVelocity.addMut(dOmega);
  }

  getPseudoVelocityAtOffset(r: Vec3): Vec3 {
    return this.pseudoLinearVelocity.add(this.pseudoAngularVelocity.cross(r));
  }

  getWorldCenterOfMass(): Vec3 {
    return this.orientation.rotateVec3(this.comLocal).add(this.position);
  }

  /**
   * Velocity of a point r (offset from body center in world coordinates):
   *   v_p = v + omega x r
   */
  getVelocityAtOffset(r: Vec3): Vec3 {
    return this.linearVelocity.add(this.angularVelocity.cross(r));
  }

  /**
   * Transforms a point from body-local coordinates to world coordinates.
   */
  localToWorldPoint(localPt: Vec3): Vec3 {
    return this.orientation.rotateVec3(localPt).add(this.position);
  }

  worldToLocalPoint(worldPt: Vec3): Vec3 {
    return this.orientation.unrotateVec3(worldPt.sub(this.position));
  }

  /**
   * Computes total kinetic energy: E_k = 0.5*m*|v|^2 + 0.5 * w . (I_world * w)
   */
  getKineticEnergy(): { linear: number; rotational: number; total: number } {
    if (this.type !== 'dynamic') return { linear: 0, rotational: 0, total: 0 };
    const linear = 0.5 * this.mass * this.linearVelocity.lengthSq();
    const Iw = this.worldInertia.mulVec3(this.angularVelocity);
    const rotational = 0.5 * this.angularVelocity.dot(Iw);
    return { linear, rotational, total: linear + rotational };
  }

  /**
   * Computes world-space angular momentum L = I_world * omega.
   */
  getAngularMomentum(): Vec3 {
    if (this.type !== 'dynamic') return Vec3.zero();
    return this.worldInertia.mulVec3(this.angularVelocity);
  }

  /**
   * Integrates forces & torques (Zero-GC Semi-implicit Euler + Erin Catto Implicit Gyroscopic step).
   */
  integrateVelocities(gravity: Vec3, dt: number): void {
    if (this.type !== 'dynamic') return;

    this.updateWorldInertia();

    const lv = this.linearVelocity;
    const av = this.angularVelocity;
    const f = this.force;
    const t = this.torque;
    const invM = this.invMass;
    const invMDt = invM * dt;

    // Linear acceleration: v += (g + F/m) * dt
    lv.x += gravity.x * dt + f.x * invMDt;
    lv.y += gravity.y * dt + f.y * invMDt;
    lv.z += gravity.z * dt + f.z * invMDt;

    // Quadratic aerodynamic drag & rotational windage (F_drag = -k * |v| * v)
    const speedSq = lv.x * lv.x + lv.y * lv.y + lv.z * lv.z;
    if (this.linearAeroDrag > 0 && speedSq > 1.0) {
      const speed = Math.sqrt(speedSq);
      const maxAccel = (speed / (dt > 1e-4 ? dt : 1e-4)) * 0.25;
      const rawAccel = this.linearAeroDrag * speedSq * invM;
      const factor = 1 - ((rawAccel < maxAccel ? rawAccel : maxAccel) / speed) * dt;
      lv.x *= factor;
      lv.y *= factor;
      lv.z *= factor;
    }
    const angSpeedSq = av.x * av.x + av.y * av.y + av.z * av.z;
    if (this.angularAeroDrag > 0 && angSpeedSq > 4.0) {
      const angSpeed = Math.sqrt(angSpeedSq);
      const windage = this.angularAeroDrag * angSpeed * dt;
      const factor = 1 - (windage < 0.2 ? windage : 0.2);
      av.x *= factor;
      av.y *= factor;
      av.z *= factor;
    }

    // Angular acceleration: w += I^-1 * tau * dt (inline, zero allocations)
    const invI = this.invWorldInertia.m;
    av.x += (invI[0] * t.x + invI[1] * t.y + invI[2] * t.z) * dt;
    av.y += (invI[3] * t.x + invI[4] * t.y + invI[5] * t.z) * dt;
    av.z += (invI[6] * t.x + invI[7] * t.y + invI[8] * t.z) * dt;

    // Implicit Gyroscopic Term (Euler's equations: I * dw/dt + w x (I * w) = 0)
    // Solved in local space via 1 Newton-Raphson iteration with ZERO heap allocations!
    const postAngSq = av.x * av.x + av.y * av.y + av.z * av.z;
    if (this.enableGyroscopic && postAngSq > 1e-4) {
      const q = this.orientation;
      // Unrotate angular velocity into local space
      const cqx = -q.x, cqy = -q.y, cqz = -q.z, qw = q.w;
      const utx = 2 * (cqy * av.z - cqz * av.y);
      const uty = 2 * (cqz * av.x - cqx * av.z);
      const utz = 2 * (cqx * av.y - cqy * av.x);
      const wx = av.x + qw * utx + (cqy * utz - cqz * uty);
      const wy = av.y + qw * uty + (cqz * utx - cqx * utz);
      const wz = av.z + qw * utz + (cqx * uty - cqy * utx);

      const I = this.localInertia.m;
      const iwx = I[0] * wx + I[1] * wy + I[2] * wz;
      const iwy = I[3] * wx + I[4] * wy + I[5] * wz;
      const iwz = I[6] * wx + I[7] * wy + I[8] * wz;

      // Residual f = dt * (w x (I * w))
      const fx = (wy * iwz - wz * iwy) * dt;
      const fy = (wz * iwx - wx * iwz) * dt;
      const fz = (wx * iwy - wy * iwx) * dt;

      // Fast-skip when spinning along a principal axis (|w x Iw| ~ 0)
      if (fx * fx + fy * fy + fz * fz > 1e-12) {
        // J = I + dt * ([w]_x * I - [Iw]_x)
        const j00 = I[0] + dt * (-wz * I[3] + wy * I[6]);
        const j01 = I[1] + dt * (-wz * I[4] + wy * I[7] + iwz);
        const j02 = I[2] + dt * (-wz * I[5] + wy * I[8] - iwy);

        const j10 = I[3] + dt * (wz * I[0] - wx * I[6] - iwz);
        const j11 = I[4] + dt * (wz * I[1] - wx * I[7]);
        const j12 = I[5] + dt * (wz * I[2] - wx * I[8] + iwx);

        const j20 = I[6] + dt * (-wy * I[0] + wx * I[3] + iwy);
        const j21 = I[7] + dt * (-wy * I[1] + wx * I[4] - iwx);
        const j22 = I[8] + dt * (-wy * I[2] + wx * I[5]);

        const c00 = j11 * j22 - j12 * j21;
        const c01 = -(j10 * j22 - j12 * j20);
        const c02 = j10 * j21 - j11 * j20;
        const det = j00 * c00 + j01 * c01 + j02 * c02;
        if (Math.abs(det) > 1e-12) {
          const invDet = 1.0 / det;
          const c10 = -(j01 * j22 - j02 * j21);
          const c11 = j00 * j22 - j02 * j20;
          const c12 = -(j00 * j21 - j01 * j20);
          const c20 = j01 * j12 - j02 * j11;
          const c21 = -(j00 * j12 - j02 * j10);
          const c22 = j00 * j11 - j01 * j10;

          const nx = wx - (c00 * fx + c10 * fy + c20 * fz) * invDet;
          const ny = wy - (c01 * fx + c11 * fy + c21 * fz) * invDet;
          const nz = wz - (c02 * fx + c12 * fy + c22 * fz) * invDet;

          // Rotate back to world space
          const qx = q.x, qy = q.y, qz = q.z;
          const rtx = 2 * (qy * nz - qz * ny);
          const rty = 2 * (qz * nx - qx * nz);
          const rtz = 2 * (qx * ny - qy * nx);
          av.x = nx + qw * rtx + (qy * rtz - qz * rty);
          av.y = ny + qw * rty + (qz * rtx - qx * rtz);
          av.z = nz + qw * rtz + (qx * rty - qy * rtx);
        }
      }
    }

    // Exponential damping
    if (this.linearDamping > 0) {
      const linDamp = Math.exp(-this.linearDamping * dt);
      lv.x *= linDamp; lv.y *= linDamp; lv.z *= linDamp;
    }
    if (this.angularDamping > 0) {
      const angDamp = Math.exp(-this.angularDamping * dt);
      av.x *= angDamp; av.y *= angDamp; av.z *= angDamp;
    }

    // Clear accumulators
    f.x = 0; f.y = 0; f.z = 0;
    t.x = 0; t.y = 0; t.z = 0;
  }

  integratePosition(dt: number): void {
    if (this.type === 'static') return;
    // Combine true velocity + Split-Impulse pseudo-velocity for overlap-free integration without bounce!
    const lv = this.linearVelocity;
    const plv = this.pseudoLinearVelocity;
    this.position.x += (lv.x + plv.x) * dt;
    this.position.y += (lv.y + plv.y) * dt;
    this.position.z += (lv.z + plv.z) * dt;

    const av = this.angularVelocity;
    const pav = this.pseudoAngularVelocity;
    this.orientation.integrateAngularVelocityMut(
      av.x + pav.x,
      av.y + pav.y,
      av.z + pav.z,
      dt
    );

    // Discard Split-Impulse pseudo-velocities so they NEVER leak artificial energy into real velocities!
    plv.x = 0; plv.y = 0; plv.z = 0;
    pav.x = 0; pav.y = 0; pav.z = 0;

    if (this.type === 'dynamic') {
      this.updateWorldInertia();
    }
  }
}
