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
  colliders?: ColliderInstance[];
  collisionGroup?: number;
  collisionMask?: number;
  enableGyroscopic?: boolean;
  /** Optional custom inertia scale (e.g., high-inertia flywheel/spinner) */
  inertiaScale?: number;
}

/**
 * 3D Rigid Body supporting Compound Colliders, Parallel Axis Theorem Inertia,
 * World-Space Inertia Tensor, and Implicit Gyroscopic Torque integration.
 */
export class RigidBody {
  public readonly id: string;
  public label: string;
  public type: BodyType;

  // Spatial state
  public position: Vec3;
  public orientation: Quat;
  public linearVelocity: Vec3;
  public angularVelocity: Vec3;

  // Force & Torque accumulators
  public force: Vec3 = Vec3.zero();
  public torque: Vec3 = Vec3.zero();

  // Mass & Inertia properties
  public mass = 0;
  public invMass = 0;
  public localInertia: Mat3 = Mat3.zero();
  public invLocalInertia: Mat3 = Mat3.zero();
  public worldInertia: Mat3 = Mat3.zero();
  public invWorldInertia: Mat3 = Mat3.zero();

  public linearDamping: number;
  public angularDamping: number;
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
      this.localInertia = Mat3.zero();
      this.invLocalInertia = Mat3.zero();
      this.worldInertia = Mat3.zero();
      this.invWorldInertia = Mat3.zero();
      return;
    }

    let totalMass = 0;
    let totalI = Mat3.zero();

    for (const c of this.colliders) {
      if (c.mass <= 0) continue;
      totalMass += c.mass;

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
      totalI = Mat3.diagonal(0.2, 0.2, 0.2);
    }

    this.mass = totalMass;
    this.invMass = 1.0 / totalMass;
    this.localInertia = totalI.scale(this.inertiaScale);
    this.invLocalInertia = this.localInertia.invert();
    this.updateWorldInertia();
  }

  updateWorldInertia(): void {
    if (this.type !== 'dynamic') return;
    const R = this.orientation.toMat3();
    this.worldInertia = Mat3.similarityTransform(R, this.localInertia);
    this.invWorldInertia = Mat3.similarityTransform(R, this.invLocalInertia);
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
   * Integrates forces & torques (Semi-implicit Euler + Erin Catto Implicit Gyroscopic step).
   */
  integrateVelocities(gravity: Vec3, dt: number): void {
    if (this.type !== 'dynamic') return;

    this.updateWorldInertia();

    // Linear acceleration: v += (g + F/m) * dt
    this.linearVelocity.addScaledMut(gravity, dt);
    this.linearVelocity.addScaledMut(this.force, this.invMass * dt);

    // Angular acceleration: w += I^-1 * tau * dt
    const alpha = this.invWorldInertia.mulVec3(this.torque);
    this.angularVelocity.addScaledMut(alpha, dt);

    // Implicit Gyroscopic Term (Euler's equations: I * dw/dt + w x (I * w) = 0)
    // Solved in local space via 1 Newton-Raphson iteration for unconditional energy stability!
    if (this.enableGyroscopic && this.angularVelocity.lengthSq() > 1e-4) {
      const wLocal = this.orientation.unrotateVec3(this.angularVelocity);
      const Iw = this.localInertia.mulVec3(wLocal);
      // Residual f(w) = dt * (w x (I * w))
      const f = wLocal.cross(Iw).scale(dt);
      // Jacobian J = I + dt * ([w]_x * I - [I*w]_x)
      const skewW = Mat3.skew(wLocal);
      const skewIw = Mat3.skew(Iw);
      const J = this.localInertia.add(
        skewW.multiply(this.localInertia).add(skewIw.scale(-1)).scale(dt)
      );
      const Jinv = J.invert();
      const dw = Jinv.mulVec3(f);
      const wNextLocal = wLocal.sub(dw);
      this.angularVelocity = this.orientation.rotateVec3(wNextLocal);
    }

    // Exponential damping
    const linDamp = Math.exp(-this.linearDamping * dt);
    const angDamp = Math.exp(-this.angularDamping * dt);
    this.linearVelocity.scaleMut(linDamp);
    this.angularVelocity.scaleMut(angDamp);

    // Clear accumulators
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
  }

  integratePosition(dt: number): void {
    if (this.type === 'static') return;
    this.position.addScaledMut(this.linearVelocity, dt);
    this.orientation = this.orientation.integrateAngularVelocity(this.angularVelocity, dt);
    if (this.type === 'dynamic') {
      this.updateWorldInertia();
    }
  }
}
