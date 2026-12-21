import { Vec3 } from '../math/Vec3';
import { Mat3 } from '../math/Mat3';
import { RigidBody } from '../core/RigidBody';

export interface PhysicsJoint {
  id: string;
  bodyA: RigidBody;
  bodyB: RigidBody;
  broken: boolean;
  /** Maximum impulse before joint snaps/breaks (Infinity = unbreakable) */
  breakImpulse: number;
  lastImpulseMag: number;
  prepare(dt: number): void;
  solveVelocity(): void;
}

export interface RevoluteJointOptions {
  id: string;
  bodyA: RigidBody;
  bodyB: RigidBody;
  /** Anchor point in bodyA local coordinates */
  localAnchorA: Vec3;
  /** Anchor point in bodyB local coordinates */
  localAnchorB: Vec3;
  /** Hinge axis in bodyA local coordinates */
  localAxisA: Vec3;
  /** Hinge axis in bodyB local coordinates */
  localAxisB: Vec3;
  enableMotor?: boolean;
  motorSpeed?: number;
  maxMotorTorque?: number;
  enableLimit?: boolean;
  lowerAngle?: number;
  upperAngle?: number;
  breakImpulse?: number;
}

/**
 * 3D Revolute (Hinge + Motor + Angle Limit + Breakable) Joint
 * Constrains 3 linear DOF (exact 3x3 matrix effective mass) + 2 angular alignment DOF,
 * leaving 1 rotational DOF driven by motor torque.
 * Newton's 3rd Law reaction torque is automatically transmitted to both bodies!
 */
export class RevoluteJoint implements PhysicsJoint {
  public readonly id: string;
  public readonly bodyA: RigidBody;
  public readonly bodyB: RigidBody;
  public localAnchorA: Vec3;
  public localAnchorB: Vec3;
  public localAxisA: Vec3;
  public localAxisB: Vec3;

  public enableMotor: boolean;
  public motorSpeed: number;
  public maxMotorTorque: number;

  public enableLimit: boolean;
  public lowerAngle: number;
  public upperAngle: number;

  public breakImpulse: number;
  public broken = false;
  public lastImpulseMag = 0;

  // Cached per-step solver state
  private rA = Vec3.zero();
  private rB = Vec3.zero();
  private invKPoint = Mat3.zero();
  private pointBias = Vec3.zero();

  private axisAWorld = Vec3.unitY();
  private axisBWorld = Vec3.unitY();
  private perp1 = Vec3.unitX();
  private perp2 = Vec3.unitZ();
  private invAngAlign1 = 0;
  private invAngAlign2 = 0;
  private alignBias1 = 0;
  private alignBias2 = 0;

  private motorEffMass = 0;
  private maxMotorImpulse = 0;
  private accumulatedMotorImpulse = 0;
  private accumulatedPointImpulse = Vec3.zero();
  /** World-space accumulated 2-DOF axis alignment angular impulse (for warm starting) */
  private accumulatedAlignImpulse = Vec3.zero();
  public warmStartFactor = 0.85;

  // Reference perpendicular axis for measuring hinge angle
  private refPerpLocalA: Vec3;
  private refPerpLocalB: Vec3;
  public currentAngle = 0;
  private limitState: 'none' | 'lower' | 'upper' = 'none';
  private prevLimitState: 'none' | 'lower' | 'upper' = 'none';
  private limitBias = 0;
  private accumulatedLimitImpulse = 0;

  constructor(opts: RevoluteJointOptions) {
    this.id = opts.id;
    this.bodyA = opts.bodyA;
    this.bodyB = opts.bodyB;
    this.localAnchorA = opts.localAnchorA.clone();
    this.localAnchorB = opts.localAnchorB.clone();
    this.localAxisA = opts.localAxisA.normalize();
    this.localAxisB = opts.localAxisB.normalize();
    this.enableMotor = opts.enableMotor ?? false;
    this.motorSpeed = opts.motorSpeed ?? 0;
    this.maxMotorTorque = opts.maxMotorTorque ?? 100;
    this.enableLimit = opts.enableLimit ?? false;
    this.lowerAngle = opts.lowerAngle ?? -Math.PI;
    this.upperAngle = opts.upperAngle ?? Math.PI;
    this.breakImpulse = opts.breakImpulse ?? Infinity;

    const [pA] = this.localAxisA.computeOrthonormalBasis();
    this.refPerpLocalA = pA;
    const worldRef = this.bodyA.orientation.rotateVec3(pA);
    this.refPerpLocalB = this.bodyB.orientation.unrotateVec3(worldRef).normalize();
  }

  prepare(dt: number): void {
    if (this.broken) return;

    // 1. 3D Point-to-Point Constraint Setup
    this.rA = this.bodyA.orientation.rotateVec3(this.localAnchorA);
    this.rB = this.bodyB.orientation.rotateVec3(this.localAnchorB);

    const pA = this.bodyA.position.add(this.rA);
    const pB = this.bodyB.position.add(this.rB);
    const posError = pB.sub(pA);
    const beta = 0.25;
    this.pointBias = posError.scale(beta / dt);

    const invM = this.bodyA.invMass + this.bodyB.invMass;
    const skewA = Mat3.skew(this.rA);
    const skewB = Mat3.skew(this.rB);

    // K = invM * I - skewA * invIA * skewA - skewB * invIB * skewB
    const termA = skewA.multiply(this.bodyA.invWorldInertia).multiply(skewA);
    const termB = skewB.multiply(this.bodyB.invWorldInertia).multiply(skewB);
    const K = Mat3.diagonal(invM, invM, invM)
      .add(termA.scale(-1))
      .add(termB.scale(-1));
    this.invKPoint = K.invert();

    // 2. 2-DOF Hinge Axis Alignment Setup
    this.axisAWorld = this.bodyA.orientation.rotateVec3(this.localAxisA).normalize();
    this.axisBWorld = this.bodyB.orientation.rotateVec3(this.localAxisB).normalize();
    const [u, v] = this.axisAWorld.computeOrthonormalBasis();
    this.perp1 = u;
    this.perp2 = v;

    const invI = this.bodyA.invWorldInertia.add(this.bodyB.invWorldInertia);
    const k1 = u.dot(invI.mulVec3(u));
    const k2 = v.dot(invI.mulVec3(v));
    this.invAngAlign1 = k1 > 1e-10 ? 1.0 / k1 : 0;
    this.invAngAlign2 = k2 > 1e-10 ? 1.0 / k2 : 0;

    // Cross product axisA x axisB gives angular misalignment vector
    const axisErr = this.axisAWorld.cross(this.axisBWorld);
    const angBeta = 0.22;
    this.alignBias1 = (angBeta / dt) * axisErr.dot(u);
    this.alignBias2 = (angBeta / dt) * axisErr.dot(v);

    // 3. 1-DOF Motor & Angle Limit Setup
    const kMotor = this.axisAWorld.dot(invI.mulVec3(this.axisAWorld));
    this.motorEffMass = kMotor > 1e-10 ? 1.0 / kMotor : 0;
    this.maxMotorImpulse = this.maxMotorTorque * dt;

    // Measure current hinge angle
    const refA = this.bodyA.orientation.rotateVec3(this.refPerpLocalA);
    const refB = this.bodyB.orientation.rotateVec3(this.refPerpLocalB);
    const sinA = refA.cross(refB).dot(this.axisAWorld);
    const cosA = refA.dot(refB);
    this.currentAngle = Math.atan2(sinA, cosA);

    this.limitState = 'none';
    this.limitBias = 0;
    if (this.enableLimit) {
      // Small angular slop (0.004 rad ~ 0.23 deg) absorbs mechanical hard stops cleanly without rebound!
      const limitSlop = 0.004;
      if (this.currentAngle <= this.lowerAngle) {
        this.limitState = 'lower';
        const pen = Math.min(0, this.currentAngle - this.lowerAngle + limitSlop);
        this.limitBias = (0.18 / dt) * pen;
      } else if (this.currentAngle >= this.upperAngle) {
        this.limitState = 'upper';
        const pen = Math.max(0, this.currentAngle - this.upperAngle - limitSlop);
        this.limitBias = (0.18 / dt) * pen;
      }
    }

    // 4. Joint Warm Starting (dramatically increases hinge stiffness under extreme weapon/impact torque!)
    // Guard against abrupt state teleports / PvP reconciliation snaps by clearing stale impulses if error is huge.
    const isTeleport = posError.lengthSq() > 0.09 || axisErr.lengthSq() > 0.25;
    const ws = isTeleport ? 0 : this.warmStartFactor;
    if (ws > 0) {
      this.accumulatedPointImpulse.scaleMut(ws);
      this.bodyA.applyImpulse(this.accumulatedPointImpulse.negate(), this.rA);
      this.bodyB.applyImpulse(this.accumulatedPointImpulse, this.rB);

      // Keep warm alignment impulse strictly perpendicular to the live hinge axis
      const alongAxis = this.accumulatedAlignImpulse.dot(this.axisAWorld);
      this.accumulatedAlignImpulse.addScaledMut(this.axisAWorld, -alongAxis);
      this.accumulatedAlignImpulse.scaleMut(ws);
      if (this.accumulatedAlignImpulse.lengthSq() > 1e-12) {
        this.bodyA.applyAngularImpulse(this.accumulatedAlignImpulse.negate());
        this.bodyB.applyAngularImpulse(this.accumulatedAlignImpulse);
      }

      if (this.enableMotor && this.motorEffMass > 0) {
        this.accumulatedMotorImpulse = Math.max(
          -this.maxMotorImpulse,
          Math.min(this.maxMotorImpulse, this.accumulatedMotorImpulse * ws)
        );
        if (Math.abs(this.accumulatedMotorImpulse) > 1e-10) {
          const mJ = this.axisAWorld.scale(this.accumulatedMotorImpulse);
          this.bodyA.applyAngularImpulse(mJ.negate());
          this.bodyB.applyAngularImpulse(mJ);
        }
      } else {
        this.accumulatedMotorImpulse = 0;
      }

      if (this.limitState !== 'none' && this.limitState === this.prevLimitState && this.motorEffMass > 0) {
        this.accumulatedLimitImpulse *= ws;
        if (this.limitState === 'lower') {
          this.accumulatedLimitImpulse = Math.max(0, this.accumulatedLimitImpulse);
        } else {
          this.accumulatedLimitImpulse = Math.min(0, this.accumulatedLimitImpulse);
        }
        if (Math.abs(this.accumulatedLimitImpulse) > 1e-10) {
          const lJ = this.axisAWorld.scale(this.accumulatedLimitImpulse);
          this.bodyA.applyAngularImpulse(lJ.negate());
          this.bodyB.applyAngularImpulse(lJ);
        }
      } else {
        this.accumulatedLimitImpulse = 0;
      }
    } else {
      this.accumulatedPointImpulse.set(0, 0, 0);
      this.accumulatedAlignImpulse.set(0, 0, 0);
      this.accumulatedMotorImpulse = 0;
      this.accumulatedLimitImpulse = 0;
    }
    this.prevLimitState = this.limitState;
  }

  solveVelocity(): void {
    if (this.broken) return;

    // 1. Solve 1-DOF Hinge Motor
    if (this.enableMotor && this.motorEffMass > 0) {
      const relW = this.bodyB.angularVelocity.sub(this.bodyA.angularVelocity);
      const currentSpeed = relW.dot(this.axisAWorld);
      const cDot = currentSpeed - this.motorSpeed;
      const dLambda = -this.motorEffMass * cDot;

      const old = this.accumulatedMotorImpulse;
      this.accumulatedMotorImpulse = Math.max(
        -this.maxMotorImpulse,
        Math.min(this.maxMotorImpulse, old + dLambda)
      );
      const applied = this.accumulatedMotorImpulse - old;

      if (Math.abs(applied) > 1e-10) {
        const angJ = this.axisAWorld.scale(applied);
        this.bodyA.applyAngularImpulse(angJ.negate());
        this.bodyB.applyAngularImpulse(angJ);
      }
    }

    // 2. Solve Angle Limit
    if (this.limitState !== 'none' && this.motorEffMass > 0) {
      const relW = this.bodyB.angularVelocity.sub(this.bodyA.angularVelocity);
      const cDot = relW.dot(this.axisAWorld) + this.limitBias;
      const dLambda = -this.motorEffMass * cDot;
      const old = this.accumulatedLimitImpulse;
      if (this.limitState === 'lower') {
        this.accumulatedLimitImpulse = Math.max(0, old + dLambda);
      } else {
        this.accumulatedLimitImpulse = Math.min(0, old + dLambda);
      }
      const applied = this.accumulatedLimitImpulse - old;
      if (Math.abs(applied) > 1e-10) {
        const angJ = this.axisAWorld.scale(applied);
        this.bodyA.applyAngularImpulse(angJ.negate());
        this.bodyB.applyAngularImpulse(angJ);
      }
    }

    // 3. Solve 2-DOF Axis Alignment
    {
      const relW = this.bodyB.angularVelocity.sub(this.bodyA.angularVelocity);
      const j1 = -(relW.dot(this.perp1) + this.alignBias1) * this.invAngAlign1;
      const j2 = -(relW.dot(this.perp2) + this.alignBias2) * this.invAngAlign2;

      const angJ = this.perp1.scale(j1).addScaled(this.perp2, j2);
      this.bodyA.applyAngularImpulse(angJ.negate());
      this.bodyB.applyAngularImpulse(angJ);
      this.accumulatedAlignImpulse.addMut(angJ);
    }

    // 4. Solve 3-DOF Point Anchor Constraint
    {
      const vA = this.bodyA.getVelocityAtOffset(this.rA);
      const vB = this.bodyB.getVelocityAtOffset(this.rB);
      const cDot = vB.sub(vA).add(this.pointBias);
      const impulse = this.invKPoint.mulVec3(cDot.negate());

      this.bodyA.applyImpulse(impulse.negate(), this.rA);
      this.bodyB.applyImpulse(impulse, this.rB);

      this.accumulatedPointImpulse.addMut(impulse);
      this.lastImpulseMag = this.accumulatedPointImpulse.length();

      if (this.lastImpulseMag > this.breakImpulse) {
        this.broken = true;
        this.accumulatedPointImpulse.set(0, 0, 0);
        this.accumulatedAlignImpulse.set(0, 0, 0);
        this.accumulatedMotorImpulse = 0;
        this.accumulatedLimitImpulse = 0;
      }
    }
  }
}

export interface FixedJointOptions {
  id: string;
  bodyA: RigidBody;
  bodyB: RigidBody;
  localAnchorA: Vec3;
  localAnchorB: Vec3;
  breakImpulse?: number;
}

/**
 * 3D Fixed Joint (6 DOF lock) with Warm Starting & Breakable Impulse Threshold!
 * Ideal for detachable armor plates, side skirts, or bolted wedges that shear off on heavy spinner hits!
 */
export class FixedJoint implements PhysicsJoint {
  public readonly id: string;
  public readonly bodyA: RigidBody;
  public readonly bodyB: RigidBody;
  public localAnchorA: Vec3;
  public localAnchorB: Vec3;
  public breakImpulse: number;
  public broken = false;
  public lastImpulseMag = 0;
  public warmStartFactor = 0.85;

  private initialRelQuat: import('../math/Quat').Quat;
  private rA = Vec3.zero();
  private rB = Vec3.zero();
  private invKPoint = Mat3.zero();
  private pointBias = Vec3.zero();
  private invKAng = Mat3.zero();
  private angBias = Vec3.zero();
  private accumulatedImpulse = Vec3.zero();
  private accumulatedAngImpulse = Vec3.zero();

  constructor(opts: FixedJointOptions) {
    this.id = opts.id;
    this.bodyA = opts.bodyA;
    this.bodyB = opts.bodyB;
    this.localAnchorA = opts.localAnchorA.clone();
    this.localAnchorB = opts.localAnchorB.clone();
    this.breakImpulse = opts.breakImpulse ?? Infinity;
    this.initialRelQuat = this.bodyA.orientation
      .conjugate()
      .multiply(this.bodyB.orientation)
      .normalize();
  }

  prepare(dt: number): void {
    if (this.broken) return;

    this.rA = this.bodyA.orientation.rotateVec3(this.localAnchorA);
    this.rB = this.bodyB.orientation.rotateVec3(this.localAnchorB);

    const pA = this.bodyA.position.add(this.rA);
    const pB = this.bodyB.position.add(this.rB);
    this.pointBias = pB.sub(pA).scale(0.25 / dt);

    const invM = this.bodyA.invMass + this.bodyB.invMass;
    const skewA = Mat3.skew(this.rA);
    const skewB = Mat3.skew(this.rB);
    const K = Mat3.diagonal(invM, invM, invM)
      .add(skewA.multiply(this.bodyA.invWorldInertia).multiply(skewA).scale(-1))
      .add(skewB.multiply(this.bodyB.invWorldInertia).multiply(skewB).scale(-1));
    this.invKPoint = K.invert();

    // Orientation lock
    const targetB = this.bodyA.orientation.multiply(this.initialRelQuat).normalize();
    const qErr = this.bodyB.orientation.multiply(targetB.conjugate()).normalize();
    const sign = qErr.w >= 0 ? 1 : -1;
    const rotErr = new Vec3(qErr.x * 2 * sign, qErr.y * 2 * sign, qErr.z * 2 * sign);
    this.angBias = rotErr.scale(0.22 / dt);

    const KAng = this.bodyA.invWorldInertia.add(this.bodyB.invWorldInertia);
    this.invKAng = KAng.invert();

    // Warm Starting for rock-solid bolted armor without gravitational sag (cleared on teleport snaps)
    const isTeleport = pB.sub(pA).lengthSq() > 0.09 || rotErr.lengthSq() > 0.25;
    const ws = isTeleport ? 0 : this.warmStartFactor;
    if (ws > 0) {
      this.accumulatedImpulse.scaleMut(ws);
      this.accumulatedAngImpulse.scaleMut(ws);
      this.bodyA.applyImpulse(this.accumulatedImpulse.negate(), this.rA);
      this.bodyB.applyImpulse(this.accumulatedImpulse, this.rB);
      this.bodyA.applyAngularImpulse(this.accumulatedAngImpulse.negate());
      this.bodyB.applyAngularImpulse(this.accumulatedAngImpulse);
    } else {
      this.accumulatedImpulse.set(0, 0, 0);
      this.accumulatedAngImpulse.set(0, 0, 0);
    }
  }

  solveVelocity(): void {
    if (this.broken) return;

    // 3-DOF angular lock
    const relW = this.bodyB.angularVelocity.sub(this.bodyA.angularVelocity).add(this.angBias);
    const angJ = this.invKAng.mulVec3(relW.negate());
    this.bodyA.applyAngularImpulse(angJ.negate());
    this.bodyB.applyAngularImpulse(angJ);
    this.accumulatedAngImpulse.addMut(angJ);

    // 3-DOF linear lock
    const vA = this.bodyA.getVelocityAtOffset(this.rA);
    const vB = this.bodyB.getVelocityAtOffset(this.rB);
    const cDot = vB.sub(vA).add(this.pointBias);
    const impulse = this.invKPoint.mulVec3(cDot.negate());
    this.bodyA.applyImpulse(impulse.negate(), this.rA);
    this.bodyB.applyImpulse(impulse, this.rB);

    this.accumulatedImpulse.addMut(impulse);
    this.lastImpulseMag = this.accumulatedImpulse.length();

    if (this.lastImpulseMag > this.breakImpulse) {
      this.broken = true;
      this.accumulatedImpulse.set(0, 0, 0);
      this.accumulatedAngImpulse.set(0, 0, 0);
    }
  }
}
