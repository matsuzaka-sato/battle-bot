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
 * - Dynamic Longitudinal & Lateral Weight Transfer (squat on accel, dive on brake, roll on cornering)
 * - Per-wheel contact compression & rubber tire landing micro-damping
 * - Combined Pacejka-style Traction Circle (longitudinal drive + lateral cornering share grip budget)
 * - Natural asymmetric pull when wheels are damaged/destroyed
 */
export class DifferentialDriveController {
  public config: DifferentialDriveConfig;
  public input: DriveInput = { left: 0, right: 0, weapon: 0 };
  /** Per-wheel intact status matching wheelOffsets [FL, FR, RL, RR] */
  public wheelsIntact: [boolean, boolean, boolean, boolean] = [true, true, true, true];
  /** Cut drive power when internal core is destroyed or robot is K.O.'d */
  public powerAlive = true;
  /** Smoothed longitudinal acceleration (m/s^2) for dynamic squat/dive weight transfer */
  private prevForwardSpeed = 0;
  private smoothedLongAccel = 0;

  constructor(config: DifferentialDriveConfig) {
    this.config = config;
  }

  update(dt: number): void {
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
    // Only lose drive completely when all wheels are broken off (0 remaining)
    if (intactCount === 0) return;

    const forward = chassis.orientation.rotateVec3(new Vec3(0, 0, -1));
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) return;
    forward.normalizeMut();

    const right = chassis.orientation.rotateVec3(Vec3.unitX());
    right.y = 0;
    if (right.lengthSq() < 1e-6) return;
    right.normalizeMut();

    // Dynamic weight transfer estimate from longitudinal & centripetal acceleration
    const safeDt = Math.max(dt, 1 / 240);
    const vFwdCoM = chassis.linearVelocity.dot(forward);
    const rawAccel = Math.max(-25, Math.min(25, (vFwdCoM - this.prevForwardSpeed) / safeDt));
    this.prevForwardSpeed = vFwdCoM;
    this.smoothedLongAccel += (rawAccel - this.smoothedLongAccel) * Math.min(1, safeDt * 12);
    // Centripetal lateral acceleration: a_lat = v_fwd * omega_y (positive yaw = left turn -> load shifts right)
    const latAccel = Math.max(-18, Math.min(18, vFwdCoM * chassis.angularVelocity.y));

    const clearance = Math.max(0.08, groundClearance);
    let groundedCount = 0;
    let leftGrounded = 0;
    let rightGrounded = 0;
    let totalLoadWeight = 0;
    let totalDriveUtilization = 0;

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

      // 1. Per-wheel normal load weight: suspension droop curve + static CoM balance + dynamic squat/dive + corner roll transfer
      const droopStart = clearance * 0.65;
      const contactComp =
        worldWheelPt.y <= droopStart
          ? 1.0
          : Math.max(0.25, 1.0 - (worldWheelPt.y - droopStart) / Math.max(0.04, clearance - droopStart));
      const isRear = wheel.pos.z > 0;
      const staticComShift = Math.max(-0.18, Math.min(0.18, (isRear ? 1 : -1) * chassis.comLocal.z * 0.3));
      const longShift = (isRear ? 1 : -1) * (this.smoothedLongAccel * 0.014);
      const latShift = (wheel.side === 'right' ? 1 : -1) * (latAccel * 0.016);
      const loadFactor = Math.max(0.45, Math.min(1.45, contactComp * (1.0 + staticComShift + longShift + latShift)));
      totalLoadWeight += loadFactor;

      // 2. Subtle rubber tire sidewall vertical damping on hard landing (absorbs chassis chatter!)
      if (worldWheelPt.y < 0.07 && velAtWheel.y < -0.65) {
        const dampForce = Math.min(chassis.mass * 24, -velAtWheel.y * chassis.mass * 1.8);
        chassis.applyForceAtWorldPoint(new Vec3(0, dampForce, 0), worldWheelPt);
      }

      const vFwd = velAtWheel.dot(forward);
      const throttle = wheel.side === 'left' ? this.input.left : this.input.right;
      const wheelMaxForce = maxDriveForce * loadFactor;

      // 3. Longitudinal drive force (DC motor torque-speed curve scaled by wheel normal load)
      let fDrive = 0;
      if (Math.abs(throttle) > 0.02) {
        const targetSpeed = throttle * maxSpeed;
        const slip = (targetSpeed - vFwd) / Math.max(1, maxSpeed);
        fDrive = Math.max(-wheelMaxForce, Math.min(wheelMaxForce, slip * wheelMaxForce * 2.8));
      } else {
        // Passive braking + rolling resistance when no throttle
        fDrive = -vFwd * wheelMaxForce * 0.2;
      }

      totalDriveUtilization += Math.min(1, Math.abs(fDrive) / Math.max(1, wheelMaxForce));

      // Apply longitudinal traction at low contact height (gives authentic slight squat/dive pitch!)
      const forcePt = new Vec3(worldWheelPt.x, chassis.position.y - 0.06, worldWheelPt.z);
      chassis.applyForceAtWorldPoint(forward.scale(fDrive), forcePt);
    }

    // 4. Combined Pacejka-Style Traction Circle for lateral tire grip:
    // High longitudinal slip reduces available lateral cornering grip -> realistic controlled power-slide/drift!
    if (groundedCount >= 1) {
      const avgLoad = totalLoadWeight / groundedCount;
      const avgDriveRatio = totalDriveUtilization / groundedCount;
      // Friction ellipse residual lateral budget: sqrt(1 - 0.55 * driveRatio^2)
      const lateralBudget = Math.sqrt(Math.max(0.32, 1.0 - 0.55 * avgDriveRatio * avgDriveRatio));
      const groundedScale = Math.min(1.0, groundedCount / 2.0);
      const vLatCoM = chassis.linearVelocity.dot(right);
      const maxLatForce = maxDriveForce * 2.8 * avgLoad * lateralBudget * groundedScale;
      const fLat = Math.max(
        -maxLatForce,
        Math.min(maxLatForce, -vLatCoM * lateralGrip * chassis.mass * lateralBudget * groundedScale)
      );
      chassis.applyForce(right.scale(fLat));
    }

    // 5. Differential skid-steer yaw control (degrades naturally when wheels on one side are lost!)
    if (groundedCount >= 2) {
      const effLeft = leftGrounded > 0 ? this.input.left : 0;
      const effRight = rightGrounded > 0 ? this.input.right : 0;
      const symmetryScale = leftGrounded > 0 && rightGrounded > 0 ? 1.0 : 0.45;
      const steerDiff = effRight - effLeft; // +right, -left -> +Yaw (CCW, left turn)
      const targetYawRate = steerDiff * 1.9 * symmetryScale; // up to ~3.8 rad/s max spin
      const yawErr = targetYawRate - chassis.angularVelocity.y;
      const tauY = Math.max(
        -turnTorque * 1.8 * symmetryScale,
        Math.min(turnTorque * 1.8 * symmetryScale, yawErr * turnTorque * 0.9)
      );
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
