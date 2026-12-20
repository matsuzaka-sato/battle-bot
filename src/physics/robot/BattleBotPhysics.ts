import { Vec3 } from '../math/Vec3';
import { RigidBody } from '../core/RigidBody';
import { RevoluteJoint } from '../solver/Joints';

export interface DriveInput {
  /** Left throttle [-1, 1] */
  left: number;
  /** Right throttle [-1, 1] */
  right: number;
  /** Weapon command [-1, 1] or trigger */
  weapon: number;
}

export interface DifferentialDriveConfig {
  chassis: RigidBody;
  /** Wheel contact offsets in chassis local space (left/right pairs) */
  wheelOffsets: { pos: Vec3; side: 'left' | 'right' }[];
  /** Maximum stall force per wheel (Newtons) */
  maxDriveForce: number;
  /** No-load top speed (m/s) for motor torque-speed droop curve */
  maxSpeed: number;
  /** Lateral tire grip damping coefficient (prevents ice-skating) */
  lateralGrip: number;
  /** Height below wheel offset to consider grounded */
  groundClearance: number;
  /** Direct steering torque multiplier for crisp differential tank turns */
  turnTorque?: number;
}

/**
 * Physically based 4WD/2WD Differential Drive Tire Model:
 * - DC motor torque-speed curve: F = F_stall * (1 - v_fwd / v_max)
 * - Direct differential yaw torque for snappy in-place tank turns even on heavy armored bots
 * - Lateral slip friction impulse at wheel contact patches (realistic cornering & drift)
 */
export class DifferentialDriveController {
  public config: DifferentialDriveConfig;
  public input: DriveInput = { left: 0, right: 0, weapon: 0 };
  /** Per-wheel intact status matching wheelOffsets [FL, FR, RL, RR] */
  public wheelsIntact: [boolean, boolean, boolean, boolean] = [true, true, true, true];
  /** Cut drive power when internal core is destroyed or robot is K.O.'d */
  public powerAlive = true;

  constructor(config: DifferentialDriveConfig) {
    this.config = config;
  }

  update(_dt: number): void {
    if (!this.powerAlive) return;
    const {
      chassis,
      wheelOffsets,
      maxDriveForce,
      maxSpeed,
      lateralGrip,
      groundClearance,
      turnTorque = 240,
    } = this.config;

    const up = chassis.orientation.rotateVec3(Vec3.unitY());
    // Must be mostly upright to get traction on wheels
    if (up.y < 0.3) return;

    const intactCount = this.wheelsIntact.filter(Boolean).length;
    // With 3 or 4 wheels broken off, robot physically loses translational drive!
    if (intactCount <= 1) return;

    const forward = chassis.orientation.rotateVec3(new Vec3(0, 0, -1));
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) return;
    forward.normalizeMut();

    const right = chassis.orientation.rotateVec3(Vec3.unitX());
    right.y = 0;
    if (right.lengthSq() < 1e-6) return;
    right.normalizeMut();

    let groundedCount = 0;
    let leftGrounded = 0;
    let rightGrounded = 0;

    for (let wi = 0; wi < wheelOffsets.length; wi++) {
      if (this.wheelsIntact[wi] === false) continue;
      const wheel = wheelOffsets[wi];
      const worldWheelPt = chassis.localToWorldPoint(wheel.pos);
      // Generous ground check against arena floor (y = 0)
      if (worldWheelPt.y > groundClearance) continue;
      groundedCount++;
      if (wheel.side === 'left') leftGrounded++;
      else rightGrounded++;

      const r = worldWheelPt.sub(chassis.position);
      const velAtWheel = chassis.getVelocityAtOffset(r);

      const vFwd = velAtWheel.dot(forward);

      const throttle = wheel.side === 'left' ? this.input.left : this.input.right;

      // 1. Longitudinal drive force (DC motor torque-speed curve)
      let fDrive = 0;
      if (Math.abs(throttle) > 0.02) {
        const targetSpeed = throttle * maxSpeed;
        const slip = (targetSpeed - vFwd) / Math.max(1, maxSpeed);
        fDrive = Math.max(-maxDriveForce, Math.min(maxDriveForce, slip * maxDriveForce * 2.8));
      } else {
        // Passive braking when no throttle
        fDrive = -vFwd * maxDriveForce * 0.18;
      }

      // Apply longitudinal traction cleanly at wheel offset
      const forcePt = new Vec3(worldWheelPt.x, chassis.position.y - 0.05, worldWheelPt.z);
      chassis.applyForceAtWorldPoint(forward.scale(fDrive), forcePt);
    }

    // 2. Center-of-mass lateral tire grip (prevents sideways ice-skating without fighting skid-steer rotation!)
    if (groundedCount >= 2) {
      const vLatCoM = chassis.linearVelocity.dot(right);
      const maxLatForce = maxDriveForce * 2.8;
      const fLat = Math.max(
        -maxLatForce,
        Math.min(maxLatForce, -vLatCoM * lateralGrip * chassis.mass)
      );
      chassis.applyForce(right.scale(fLat));
    }

    // 3. Explicit differential skid-steer yaw control (degrades naturally if one side loses both wheels!)
    if (groundedCount >= 2) {
      const effLeft = leftGrounded > 0 ? this.input.left : 0;
      const effRight = rightGrounded > 0 ? this.input.right : 0;
      const steerDiff = effRight - effLeft; // +right, -left -> +Yaw (CCW, left turn)
      const targetYawRate = steerDiff * 1.9; // up to ~3.8 rad/s max spin
      const yawErr = targetYawRate - chassis.angularVelocity.y;
      const tauY = Math.max(-turnTorque * 1.8, Math.min(turnTorque * 1.8, yawErr * turnTorque * 0.9));
      chassis.applyTorque(new Vec3(0, tauY, 0));
      // Soft cap on runaway yaw spin
      if (Math.abs(chassis.angularVelocity.y) > 4.5) {
        chassis.angularVelocity.y = Math.sign(chassis.angularVelocity.y) * 4.5;
      }
    }
  }
}

export interface SpinWeaponConfig {
  chassis: RigidBody;
  weaponBody: RigidBody;
  joint: RevoluteJoint;
  targetOmega: number;
  maxTorque: number;
  gyroCoupling: number;
}

export class SpinWeaponController {
  public config: SpinWeaponConfig;
  public active = true;

  constructor(config: SpinWeaponConfig) {
    this.config = config;
  }

  getSpinEnergy(): number {
    return this.config.weaponBody.getKineticEnergy().rotational;
  }

  getRPM(): number {
    const axisWorld = this.config.chassis.orientation
      .rotateVec3(this.config.joint.localAxisA)
      .normalize();
    const relW = this.config.weaponBody.angularVelocity
      .sub(this.config.chassis.angularVelocity)
      .dot(axisWorld);
    return Math.abs((relW * 60) / (Math.PI * 2));
  }

  update(_dt: number): void {
    const { chassis, weaponBody, joint, targetOmega, maxTorque, gyroCoupling } = this.config;
    if (joint.broken) return;

    joint.enableMotor = true;
    joint.maxMotorTorque = maxTorque;
    joint.motorSpeed = this.active ? targetOmega : 0;

    if (gyroCoupling > 0) {
      const L = weaponBody.getAngularMomentum();
      const tauGyro = chassis.angularVelocity.cross(L).scale(-gyroCoupling);
      chassis.applyTorque(tauGyro);
    }
  }
}
