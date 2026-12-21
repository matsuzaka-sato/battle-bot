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

    const q = chassis.orientation;
    const qx = q.x, qy = q.y, qz = q.z, qw = q.w;

    // World up vector (column 1 of rotation matrix): zero allocations!
    const upY = 1 - 2 * (qx * qx + qz * qz);
    if (upY < 0.3) return;

    const intact = this.wheelsIntact;
    if (!intact[0] && !intact[1] && !intact[2] && !intact[3]) return;

    // World forward (-Z column negated) projected onto XZ plane
    let fwdX = -(2 * (qx * qz + qw * qy));
    let fwdZ = -(1 - 2 * (qx * qx + qy * qy));
    const fwdLenSq = fwdX * fwdX + fwdZ * fwdZ;
    if (fwdLenSq < 1e-6) return;
    const invFwdLen = 1.0 / Math.sqrt(fwdLenSq);
    fwdX *= invFwdLen;
    fwdZ *= invFwdLen;

    // World right (+X column) projected onto XZ plane
    let rgtX = 1 - 2 * (qy * qy + qz * qz);
    let rgtZ = 2 * (qx * qz - qw * qy);
    const rgtLenSq = rgtX * rgtX + rgtZ * rgtZ;
    if (rgtLenSq < 1e-6) return;
    const invRgtLen = 1.0 / Math.sqrt(rgtLenSq);
    rgtX *= invRgtLen;
    rgtZ *= invRgtLen;

    const lv = chassis.linearVelocity;
    const av = chassis.angularVelocity;
    const pos = chassis.position;
    const force = chassis.force;
    const torque = chassis.torque;

    // Dynamic weight transfer estimate from longitudinal & centripetal acceleration
    const safeDt = dt > 1 / 240 ? dt : 1 / 240;
    const vFwdCoM = lv.x * fwdX + lv.z * fwdZ;
    let rawAccel = (vFwdCoM - this.prevForwardSpeed) / safeDt;
    if (rawAccel > 25) rawAccel = 25;
    else if (rawAccel < -25) rawAccel = -25;
    this.prevForwardSpeed = vFwdCoM;
    const alpha = safeDt * 12 < 1 ? safeDt * 12 : 1;
    this.smoothedLongAccel += (rawAccel - this.smoothedLongAccel) * alpha;
    let latAccel = vFwdCoM * av.y;
    if (latAccel > 18) latAccel = 18;
    else if (latAccel < -18) latAccel = -18;

    const clearance = groundClearance > 0.08 ? groundClearance : 0.08;
    const droopStart = clearance * 0.65;
    const droopSpan = clearance - droopStart > 0.04 ? clearance - droopStart : 0.04;
    const invMaxSpeed = 1.0 / (maxSpeed > 1 ? maxSpeed : 1);
    const comZ = chassis.comLocal.z;
    const mass = chassis.mass;

    let groundedCount = 0;
    let leftGrounded = 0;
    let rightGrounded = 0;
    let totalLoadWeight = 0;
    let totalDriveUtilization = 0;

    const wCount = wheelOffsets.length;
    for (let wi = 0; wi < wCount; wi++) {
      if (intact[wi] === false) continue;
      const wheel = wheelOffsets[wi];
      const lp = wheel.pos;

      // Rotate wheel local offset to world offset r (inline quaternion rotate, ZERO alloc!)
      const tx = 2 * (qy * lp.z - qz * lp.y);
      const ty = 2 * (qz * lp.x - qx * lp.z);
      const tz = 2 * (qx * lp.y - qy * lp.x);
      const rx = lp.x + qw * tx + (qy * tz - qz * ty);
      const ry = lp.y + qw * ty + (qz * tx - qx * tz);
      const rz = lp.z + qw * tz + (qx * ty - qy * tx);

      const wy = pos.y + ry;
      if (wy > groundClearance) continue;
      groundedCount++;
      const isRight = wheel.side === 'right';
      if (isRight) rightGrounded++;
      else leftGrounded++;

      // Velocity at wheel contact patch: v + omega x r
      const vWx = lv.x + (av.y * rz - av.z * ry);
      const vWy = lv.y + (av.z * rx - av.x * rz);
      const vWz = lv.z + (av.x * ry - av.y * rx);

      // 1. Per-wheel normal load weight: suspension droop curve + static CoM balance + dynamic squat/dive + corner roll
      let contactComp = 1.0;
      if (wy > droopStart) {
        contactComp = 1.0 - (wy - droopStart) / droopSpan;
        if (contactComp < 0.25) contactComp = 0.25;
      }
      const rearSign = lp.z > 0 ? 1 : -1;
      let staticComShift = rearSign * comZ * 0.3;
      if (staticComShift > 0.18) staticComShift = 0.18;
      else if (staticComShift < -0.18) staticComShift = -0.18;
      const longShift = rearSign * (this.smoothedLongAccel * 0.014);
      const latShift = (isRight ? 1 : -1) * (latAccel * 0.016);
      let loadFactor = contactComp * (1.0 + staticComShift + longShift + latShift);
      if (loadFactor < 0.45) loadFactor = 0.45;
      else if (loadFactor > 1.45) loadFactor = 1.45;
      totalLoadWeight += loadFactor;

      // 2. Subtle rubber tire sidewall vertical damping on hard landing (absorbs chassis chatter!)
      if (wy < 0.07 && vWy < -0.65) {
        let dampForce = -vWy * mass * 1.8;
        const maxDamp = mass * 24;
        if (dampForce > maxDamp) dampForce = maxDamp;
        force.y += dampForce;
        // r x (0, dampForce, 0) = (-rz * dampForce, 0, rx * dampForce)
        torque.x -= rz * dampForce;
        torque.z += rx * dampForce;
      }

      const vFwd = vWx * fwdX + vWz * fwdZ;
      const throttle = isRight ? this.input.right : this.input.left;
      const wheelMaxForce = maxDriveForce * loadFactor;

      // 3. Longitudinal drive force (DC motor torque-speed curve scaled by wheel normal load)
      let fDrive = 0;
      if (throttle > 0.02 || throttle < -0.02) {
        const targetSpeed = throttle * maxSpeed;
        const slip = (targetSpeed - vFwd) * invMaxSpeed;
        fDrive = slip * wheelMaxForce * 2.8;
        if (fDrive > wheelMaxForce) fDrive = wheelMaxForce;
        else if (fDrive < -wheelMaxForce) fDrive = -wheelMaxForce;
      } else {
        fDrive = -vFwd * wheelMaxForce * 0.2;
      }

      const util = Math.abs(fDrive) / (wheelMaxForce > 1 ? wheelMaxForce : 1);
      totalDriveUtilization += util < 1 ? util : 1;

      // Apply longitudinal traction at (rx, -0.06, rz) inline (ZERO allocations!)
      const fx = fwdX * fDrive;
      const fz = fwdZ * fDrive;
      force.x += fx;
      force.z += fz;
      // (rx, -0.06, rz) x (fx, 0, fz) = (-0.06*fz, rz*fx - rx*fz, 0.06*fx)
      torque.x += -0.06 * fz;
      torque.y += rz * fx - rx * fz;
      torque.z += 0.06 * fx;
    }

    // 4. Combined Pacejka-Style Traction Circle for lateral tire grip
    if (groundedCount >= 1) {
      const avgLoad = totalLoadWeight / groundedCount;
      const avgDriveRatio = totalDriveUtilization / groundedCount;
      const budgetInner = 1.0 - 0.55 * avgDriveRatio * avgDriveRatio;
      const lateralBudget = Math.sqrt(budgetInner > 0.32 ? budgetInner : 0.32);
      const groundedScale = groundedCount >= 2 ? 1.0 : 0.5;
      const vLatCoM = lv.x * rgtX + lv.z * rgtZ;
      const maxLatForce = maxDriveForce * 2.8 * avgLoad * lateralBudget * groundedScale;
      let fLat = -vLatCoM * lateralGrip * mass * lateralBudget * groundedScale;
      if (fLat > maxLatForce) fLat = maxLatForce;
      else if (fLat < -maxLatForce) fLat = -maxLatForce;
      force.x += rgtX * fLat;
      force.z += rgtZ * fLat;
    }

    // 5. Differential skid-steer yaw control (degrades naturally when wheels on one side are lost!)
    if (groundedCount >= 2) {
      const effLeft = leftGrounded > 0 ? this.input.left : 0;
      const effRight = rightGrounded > 0 ? this.input.right : 0;
      const symmetryScale = leftGrounded > 0 && rightGrounded > 0 ? 1.0 : 0.45;
      const steerDiff = effRight - effLeft;
      const targetYawRate = steerDiff * 1.9 * symmetryScale;
      const yawErr = targetYawRate - av.y;
      const maxTau = turnTorque * 1.8 * symmetryScale;
      let tauY = yawErr * turnTorque * 0.9;
      if (tauY > maxTau) tauY = maxTau;
      else if (tauY < -maxTau) tauY = -maxTau;
      torque.y += tauY;
      if (av.y > 4.5) av.y = 4.5;
      else if (av.y < -4.5) av.y = -4.5;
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
      // Inline L = I_world * w_weapon, tauGyro = -gyroCoupling * (w_chassis x L) — ZERO allocations!
      const I = weaponBody.worldInertia.m;
      const ww = weaponBody.angularVelocity;
      const lx = I[0] * ww.x + I[1] * ww.y + I[2] * ww.z;
      const ly = I[3] * ww.x + I[4] * ww.y + I[5] * ww.z;
      const lz = I[6] * ww.x + I[7] * ww.y + I[8] * ww.z;
      const cw = chassis.angularVelocity;
      chassis.torque.x -= (cw.y * lz - cw.z * ly) * gyroCoupling;
      chassis.torque.y -= (cw.z * lx - cw.x * lz) * gyroCoupling;
      chassis.torque.z -= (cw.x * ly - cw.y * lx) * gyroCoupling;
    }
  }
}
