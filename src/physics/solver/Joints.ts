import { Vec3 } from '../math/Vec3';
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
  /** Solves one velocity iteration and returns max impulse delta applied (for early convergence). */
  solveVelocity(): number;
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

/** In-place 3x3 inversion of symmetric/general matrix (k00..k22) into out[0..8]. Zero allocations! */
function invert3x3Into(
  m00: number, m01: number, m02: number,
  m10: number, m11: number, m12: number,
  m20: number, m21: number, m22: number,
  out: number[]
): void {
  const c00 = m11 * m22 - m12 * m21;
  const c01 = -(m10 * m22 - m12 * m20);
  const c02 = m10 * m21 - m11 * m20;
  const det = m00 * c00 + m01 * c01 + m02 * c02;
  if (Math.abs(det) < 1e-12) {
    out[0] = 0; out[1] = 0; out[2] = 0;
    out[3] = 0; out[4] = 0; out[5] = 0;
    out[6] = 0; out[7] = 0; out[8] = 0;
    return;
  }
  const invDet = 1.0 / det;
  const c10 = -(m01 * m22 - m02 * m21);
  const c11 = m00 * m22 - m02 * m20;
  const c12 = -(m00 * m21 - m01 * m20);
  const c20 = m01 * m12 - m02 * m11;
  const c21 = -(m00 * m12 - m02 * m10);
  const c22 = m00 * m11 - m01 * m10;
  out[0] = c00 * invDet; out[1] = c10 * invDet; out[2] = c20 * invDet;
  out[3] = c01 * invDet; out[4] = c11 * invDet; out[5] = c21 * invDet;
  out[6] = c02 * invDet; out[7] = c12 * invDet; out[8] = c22 * invDet;
}

/**
 * Computes K = invM * I - [rA]_x * invIA * [rA]_x - [rB]_x * invIB * [rB]_x
 * and writes K^-1 directly into outInvK[0..8] with ZERO allocations!
 */
function buildInvKPointInto(
  invM: number,
  rAx: number, rAy: number, rAz: number, iA: number[],
  rBx: number, rBy: number, rBz: number, iB: number[],
  outInvK: number[]
): void {
  // Helper: S = [r]_x, T = S * I * S => we subtract T from diag(invM)
  // Row 0 of S: (0, -rz, ry); Row 1: (rz, 0, -rx); Row 2: (-ry, rx, 0)
  // Compute SI = S * I, then (SI) * S
  const a00 = -rAz * iA[3] + rAy * iA[6];
  const a01 = -rAz * iA[4] + rAy * iA[7];
  const a02 = -rAz * iA[5] + rAy * iA[8];
  const a10 =  rAz * iA[0] - rAx * iA[6];
  const a11 =  rAz * iA[1] - rAx * iA[7];
  const a12 =  rAz * iA[2] - rAx * iA[8];
  const a20 = -rAy * iA[0] + rAx * iA[3];
  const a21 = -rAy * iA[1] + rAx * iA[4];
  const a22 = -rAy * iA[2] + rAx * iA[5];

  const b00 = -rBz * iB[3] + rBy * iB[6];
  const b01 = -rBz * iB[4] + rBy * iB[7];
  const b02 = -rBz * iB[5] + rBy * iB[8];
  const b10 =  rBz * iB[0] - rBx * iB[6];
  const b11 =  rBz * iB[1] - rBx * iB[7];
  const b12 =  rBz * iB[2] - rBx * iB[8];
  const b20 = -rBy * iB[0] + rBx * iB[3];
  const b21 = -rBy * iB[1] + rBx * iB[4];
  const b22 = -rBy * iB[2] + rBx * iB[5];

  const k00 = invM - (a01 * rAz - a02 * rAy) - (b01 * rBz - b02 * rBy);
  const k01 =      - (-a00 * rAz + a02 * rAx) - (-b00 * rBz + b02 * rBx);
  const k02 =      - (a00 * rAy - a01 * rAx) - (b00 * rBy - b01 * rBx);

  const k10 =      - (a11 * rAz - a12 * rAy) - (b11 * rBz - b12 * rBy);
  const k11 = invM - (-a10 * rAz + a12 * rAx) - (-b10 * rBz + b12 * rBx);
  const k12 =      - (a10 * rAy - a11 * rAx) - (b10 * rBy - b11 * rBx);

  const k20 =      - (a21 * rAz - a22 * rAy) - (b21 * rBz - b22 * rBy);
  const k21 =      - (-a20 * rAz + a22 * rAx) - (-b20 * rBz + b22 * rBx);
  const k22 = invM - (a20 * rAy - a21 * rAx) - (b20 * rBy - b21 * rBx);

  invert3x3Into(k00, k01, k02, k10, k11, k12, k20, k21, k22, outInvK);
}

/**
 * Zero-GC 3D Revolute (Hinge + Motor + Angle Limit + Breakable) Joint
 * Constrains 3 linear DOF (exact 3x3 matrix effective mass) + 2 angular alignment DOF,
 * leaving 1 rotational DOF driven by motor torque with Precomputed Jacobians & Warm Starting.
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

  // Cached per-step solver state (pure flat scalars -> ZERO allocations in prepare/solveVelocity!)
  private rAx = 0; private rAy = 0; private rAz = 0;
  private rBx = 0; private rBy = 0; private rBz = 0;
  private invKPointM: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  private pBiasX = 0; private pBiasY = 0; private pBiasZ = 0;

  private axX = 0; private axY = 1; private axZ = 0;
  private p1x = 1; private p1y = 0; private p1z = 0;
  private p2x = 0; private p2y = 0; private p2z = 1;

  // Precomputed invI * axis and invI * perp1/perp2
  private mAngAx = 0; private mAngAy = 0; private mAngAz = 0;
  private mAngBx = 0; private mAngBy = 0; private mAngBz = 0;
  private a1AngAx = 0; private a1AngAy = 0; private a1AngAz = 0;
  private a1AngBx = 0; private a1AngBy = 0; private a1AngBz = 0;
  private a2AngAx = 0; private a2AngAy = 0; private a2AngAz = 0;
  private a2AngBx = 0; private a2AngBy = 0; private a2AngBz = 0;

  private invAngAlign1 = 0;
  private invAngAlign2 = 0;
  private alignBias1 = 0;
  private alignBias2 = 0;

  private motorEffMass = 0;
  private maxMotorImpulse = 0;
  private accumulatedMotorImpulse = 0;
  private accPx = 0; private accPy = 0; private accPz = 0;
  private accAlX = 0; private accAlY = 0; private accAlZ = 0;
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

    const bodyA = this.bodyA;
    const bodyB = this.bodyB;
    const qA = bodyA.orientation;
    const qB = bodyB.orientation;
    const iA = bodyA.invWorldInertia.m;
    const iB = bodyB.invWorldInertia.m;
    const invDt = 1.0 / dt;

    // 1. Rotate local anchors to world space inline (zero allocations)
    {
      const vx = this.localAnchorA.x, vy = this.localAnchorA.y, vz = this.localAnchorA.z;
      const qx = qA.x, qy = qA.y, qz = qA.z, qw = qA.w;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      this.rAx = vx + qw * tx + (qy * tz - qz * ty);
      this.rAy = vy + qw * ty + (qz * tx - qx * tz);
      this.rAz = vz + qw * tz + (qx * ty - qy * tx);
    }
    {
      const vx = this.localAnchorB.x, vy = this.localAnchorB.y, vz = this.localAnchorB.z;
      const qx = qB.x, qy = qB.y, qz = qB.z, qw = qB.w;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      this.rBx = vx + qw * tx + (qy * tz - qz * ty);
      this.rBy = vy + qw * ty + (qz * tx - qx * tz);
      this.rBz = vz + qw * tz + (qx * ty - qy * tx);
    }

    const errX = (bodyB.position.x + this.rBx) - (bodyA.position.x + this.rAx);
    const errY = (bodyB.position.y + this.rBy) - (bodyA.position.y + this.rAy);
    const errZ = (bodyB.position.z + this.rBz) - (bodyA.position.z + this.rAz);
    const posBetaDt = 0.25 * invDt;
    this.pBiasX = errX * posBetaDt;
    this.pBiasY = errY * posBetaDt;
    this.pBiasZ = errZ * posBetaDt;

    buildInvKPointInto(
      bodyA.invMass + bodyB.invMass,
      this.rAx, this.rAy, this.rAz, iA,
      this.rBx, this.rBy, this.rBz, iB,
      this.invKPointM
    );

    // 2. 2-DOF Hinge Axis Alignment Setup (inline quaternion rotation)
    let axX: number, axY: number, axZ: number;
    {
      const vx = this.localAxisA.x, vy = this.localAxisA.y, vz = this.localAxisA.z;
      const qx = qA.x, qy = qA.y, qz = qA.z, qw = qA.w;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      axX = vx + qw * tx + (qy * tz - qz * ty);
      axY = vy + qw * ty + (qz * tx - qx * tz);
      axZ = vz + qw * tz + (qx * ty - qy * tx);
      const invLen = 1.0 / (Math.sqrt(axX * axX + axY * axY + axZ * axZ) || 1);
      axX *= invLen; axY *= invLen; axZ *= invLen;
    }
    let bxX: number, bxY: number, bxZ: number;
    {
      const vx = this.localAxisB.x, vy = this.localAxisB.y, vz = this.localAxisB.z;
      const qx = qB.x, qy = qB.y, qz = qB.z, qw = qB.w;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      bxX = vx + qw * tx + (qy * tz - qz * ty);
      bxY = vy + qw * ty + (qz * tx - qx * tz);
      bxZ = vz + qw * tz + (qx * ty - qy * tx);
      const invLen = 1.0 / (Math.sqrt(bxX * bxX + bxY * bxY + bxZ * bxZ) || 1);
      bxX *= invLen; bxY *= invLen; bxZ *= invLen;
    }
    this.axX = axX; this.axY = axY; this.axZ = axZ;

    let p1x: number, p1y: number, p1z: number;
    if (Math.abs(axX) >= 0.57735) {
      const inv = 1.0 / Math.hypot(axY, axX);
      p1x = axY * inv; p1y = -axX * inv; p1z = 0;
    } else {
      const inv = 1.0 / Math.hypot(axZ, axY);
      p1x = 0; p1y = axZ * inv; p1z = -axY * inv;
    }
    const p2x = axY * p1z - axZ * p1y;
    const p2y = axZ * p1x - axX * p1z;
    const p2z = axX * p1y - axY * p1x;
    this.p1x = p1x; this.p1y = p1y; this.p1z = p1z;
    this.p2x = p2x; this.p2y = p2y; this.p2z = p2z;

    // Precompute invIA/invIB * (perp1, perp2, axis)
    const a1Ax = iA[0] * p1x + iA[1] * p1y + iA[2] * p1z;
    const a1Ay = iA[3] * p1x + iA[4] * p1y + iA[5] * p1z;
    const a1Az = iA[6] * p1x + iA[7] * p1y + iA[8] * p1z;
    const a1Bx = iB[0] * p1x + iB[1] * p1y + iB[2] * p1z;
    const a1By = iB[3] * p1x + iB[4] * p1y + iB[5] * p1z;
    const a1Bz = iB[6] * p1x + iB[7] * p1y + iB[8] * p1z;
    this.a1AngAx = a1Ax; this.a1AngAy = a1Ay; this.a1AngAz = a1Az;
    this.a1AngBx = a1Bx; this.a1AngBy = a1By; this.a1AngBz = a1Bz;

    const a2Ax = iA[0] * p2x + iA[1] * p2y + iA[2] * p2z;
    const a2Ay = iA[3] * p2x + iA[4] * p2y + iA[5] * p2z;
    const a2Az = iA[6] * p2x + iA[7] * p2y + iA[8] * p2z;
    const a2Bx = iB[0] * p2x + iB[1] * p2y + iB[2] * p2z;
    const a2By = iB[3] * p2x + iB[4] * p2y + iB[5] * p2z;
    const a2Bz = iB[6] * p2x + iB[7] * p2y + iB[8] * p2z;
    this.a2AngAx = a2Ax; this.a2AngAy = a2Ay; this.a2AngAz = a2Az;
    this.a2AngBx = a2Bx; this.a2AngBy = a2By; this.a2AngBz = a2Bz;

    const k1 = p1x * (a1Ax + a1Bx) + p1y * (a1Ay + a1By) + p1z * (a1Az + a1Bz);
    const k2 = p2x * (a2Ax + a2Bx) + p2y * (a2Ay + a2By) + p2z * (a2Az + a2Bz);
    this.invAngAlign1 = k1 > 1e-10 ? 1.0 / k1 : 0;
    this.invAngAlign2 = k2 > 1e-10 ? 1.0 / k2 : 0;

    // Cross product axisA x axisB gives angular misalignment vector
    const axisErrX = axY * bxZ - axZ * bxY;
    const axisErrY = axZ * bxX - axX * bxZ;
    const axisErrZ = axX * bxY - axY * bxX;
    const angBetaDt = 0.22 * invDt;
    this.alignBias1 = angBetaDt * (axisErrX * p1x + axisErrY * p1y + axisErrZ * p1z);
    this.alignBias2 = angBetaDt * (axisErrX * p2x + axisErrY * p2y + axisErrZ * p2z);

    // 3. 1-DOF Motor & Angle Limit Setup
    const mAx = iA[0] * axX + iA[1] * axY + iA[2] * axZ;
    const mAy = iA[3] * axX + iA[4] * axY + iA[5] * axZ;
    const mAz = iA[6] * axX + iA[7] * axY + iA[8] * axZ;
    const mBx = iB[0] * axX + iB[1] * axY + iB[2] * axZ;
    const mBy = iB[3] * axX + iB[4] * axY + iB[5] * axZ;
    const mBz = iB[6] * axX + iB[7] * axY + iB[8] * axZ;
    this.mAngAx = mAx; this.mAngAy = mAy; this.mAngAz = mAz;
    this.mAngBx = mBx; this.mAngBy = mBy; this.mAngBz = mBz;

    const kMotor = axX * (mAx + mBx) + axY * (mAy + mBy) + axZ * (mAz + mBz);
    this.motorEffMass = kMotor > 1e-10 ? 1.0 / kMotor : 0;
    this.maxMotorImpulse = this.maxMotorTorque * dt;

    // Measure current hinge angle inline
    let r1x: number, r1y: number, r1z: number;
    {
      const vx = this.refPerpLocalA.x, vy = this.refPerpLocalA.y, vz = this.refPerpLocalA.z;
      const qx = qA.x, qy = qA.y, qz = qA.z, qw = qA.w;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      r1x = vx + qw * tx + (qy * tz - qz * ty);
      r1y = vy + qw * ty + (qz * tx - qx * tz);
      r1z = vz + qw * tz + (qx * ty - qy * tx);
    }
    let r2x: number, r2y: number, r2z: number;
    {
      const vx = this.refPerpLocalB.x, vy = this.refPerpLocalB.y, vz = this.refPerpLocalB.z;
      const qx = qB.x, qy = qB.y, qz = qB.z, qw = qB.w;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      r2x = vx + qw * tx + (qy * tz - qz * ty);
      r2y = vy + qw * ty + (qz * tx - qx * tz);
      r2z = vz + qw * tz + (qx * ty - qy * tx);
    }
    const sinA = (r1y * r2z - r1z * r2y) * axX + (r1z * r2x - r1x * r2z) * axY + (r1x * r2y - r1y * r2x) * axZ;
    const cosA = r1x * r2x + r1y * r2y + r1z * r2z;
    this.currentAngle = Math.atan2(sinA, cosA);

    this.limitState = 'none';
    this.limitBias = 0;
    if (this.enableLimit) {
      const limitSlop = 0.004;
      if (this.currentAngle <= this.lowerAngle) {
        this.limitState = 'lower';
        const pen = Math.min(0, this.currentAngle - this.lowerAngle + limitSlop);
        this.limitBias = 0.18 * invDt * pen;
      } else if (this.currentAngle >= this.upperAngle) {
        this.limitState = 'upper';
        const pen = Math.max(0, this.currentAngle - this.upperAngle - limitSlop);
        this.limitBias = 0.18 * invDt * pen;
      }
    }

    // 4. Joint Warm Starting (cleared cleanly on abrupt state teleports / PvP snaps)
    const errSq = errX * errX + errY * errY + errZ * errZ;
    const axisErrSq = axisErrX * axisErrX + axisErrY * axisErrY + axisErrZ * axisErrZ;
    const ws = (errSq > 0.09 || axisErrSq > 0.25) ? 0 : this.warmStartFactor;
    const invMA = bodyA.invMass;
    const invMB = bodyB.invMass;
    const vA = bodyA.linearVelocity;
    const wA = bodyA.angularVelocity;
    const vB = bodyB.linearVelocity;
    const wB = bodyB.angularVelocity;

    if (ws > 0) {
      this.accPx *= ws; this.accPy *= ws; this.accPz *= ws;
      const px = this.accPx, py = this.accPy, pz = this.accPz;
      if (px !== 0 || py !== 0 || pz !== 0) {
        if (invMA > 0) {
          vA.x -= px * invMA; vA.y -= py * invMA; vA.z -= pz * invMA;
          const tx = this.rAy * pz - this.rAz * py;
          const ty = this.rAz * px - this.rAx * pz;
          const tz = this.rAx * py - this.rAy * px;
          wA.x -= iA[0] * tx + iA[1] * ty + iA[2] * tz;
          wA.y -= iA[3] * tx + iA[4] * ty + iA[5] * tz;
          wA.z -= iA[6] * tx + iA[7] * ty + iA[8] * tz;
        }
        if (invMB > 0) {
          vB.x += px * invMB; vB.y += py * invMB; vB.z += pz * invMB;
          const tx = this.rBy * pz - this.rBz * py;
          const ty = this.rBz * px - this.rBx * pz;
          const tz = this.rBx * py - this.rBy * px;
          wB.x += iB[0] * tx + iB[1] * ty + iB[2] * tz;
          wB.y += iB[3] * tx + iB[4] * ty + iB[5] * tz;
          wB.z += iB[6] * tx + iB[7] * ty + iB[8] * tz;
        }
      }

      const alongAxis = this.accAlX * axX + this.accAlY * axY + this.accAlZ * axZ;
      this.accAlX = (this.accAlX - axX * alongAxis) * ws;
      this.accAlY = (this.accAlY - axY * alongAxis) * ws;
      this.accAlZ = (this.accAlZ - axZ * alongAxis) * ws;
      const alX = this.accAlX, alY = this.accAlY, alZ = this.accAlZ;
      if (alX * alX + alY * alY + alZ * alZ > 1e-12) {
        if (invMA > 0) {
          wA.x -= iA[0] * alX + iA[1] * alY + iA[2] * alZ;
          wA.y -= iA[3] * alX + iA[4] * alY + iA[5] * alZ;
          wA.z -= iA[6] * alX + iA[7] * alY + iA[8] * alZ;
        }
        if (invMB > 0) {
          wB.x += iB[0] * alX + iB[1] * alY + iB[2] * alZ;
          wB.y += iB[3] * alX + iB[4] * alY + iB[5] * alZ;
          wB.z += iB[6] * alX + iB[7] * alY + iB[8] * alZ;
        }
      }

      if (this.enableMotor && this.motorEffMass > 0) {
        let jm = this.accumulatedMotorImpulse * ws;
        if (jm > this.maxMotorImpulse) jm = this.maxMotorImpulse;
        else if (jm < -this.maxMotorImpulse) jm = -this.maxMotorImpulse;
        this.accumulatedMotorImpulse = jm;
        if (jm > 1e-10 || jm < -1e-10) {
          if (invMA > 0) { wA.x -= mAx * jm; wA.y -= mAy * jm; wA.z -= mAz * jm; }
          if (invMB > 0) { wB.x += mBx * jm; wB.y += mBy * jm; wB.z += mBz * jm; }
        }
      } else {
        this.accumulatedMotorImpulse = 0;
      }

      if (this.limitState !== 'none' && this.limitState === this.prevLimitState && this.motorEffMass > 0) {
        let jl = this.accumulatedLimitImpulse * ws;
        if (this.limitState === 'lower') { if (jl < 0) jl = 0; }
        else { if (jl > 0) jl = 0; }
        this.accumulatedLimitImpulse = jl;
        if (jl > 1e-10 || jl < -1e-10) {
          if (invMA > 0) { wA.x -= mAx * jl; wA.y -= mAy * jl; wA.z -= mAz * jl; }
          if (invMB > 0) { wB.x += mBx * jl; wB.y += mBy * jl; wB.z += mBz * jl; }
        }
      } else {
        this.accumulatedLimitImpulse = 0;
      }
    } else {
      this.accPx = 0; this.accPy = 0; this.accPz = 0;
      this.accAlX = 0; this.accAlY = 0; this.accAlZ = 0;
      this.accumulatedMotorImpulse = 0;
      this.accumulatedLimitImpulse = 0;
    }
    this.prevLimitState = this.limitState;
  }

  solveVelocity(): number {
    if (this.broken) return 0;

    const bodyA = this.bodyA;
    const bodyB = this.bodyB;
    const invMA = bodyA.invMass;
    const invMB = bodyB.invMass;
    const vA = bodyA.linearVelocity;
    const wA = bodyA.angularVelocity;
    const vB = bodyB.linearVelocity;
    const wB = bodyB.angularVelocity;
    let maxDelta = 0;

    // 1. Solve 1-DOF Hinge Motor (precomputed Jacobian — ZERO allocations!)
    if (this.enableMotor && this.motorEffMass > 0) {
      const currentSpeed = (wB.x - wA.x) * this.axX + (wB.y - wA.y) * this.axY + (wB.z - wA.z) * this.axZ;
      const dLambda = -this.motorEffMass * (currentSpeed - this.motorSpeed);
      const old = this.accumulatedMotorImpulse;
      let next = old + dLambda;
      if (next > this.maxMotorImpulse) next = this.maxMotorImpulse;
      else if (next < -this.maxMotorImpulse) next = -this.maxMotorImpulse;
      this.accumulatedMotorImpulse = next;
      const applied = next - old;
      const absA = applied < 0 ? -applied : applied;
      if (absA > maxDelta) maxDelta = absA;
      if (absA > 1e-10) {
        if (invMA > 0) { wA.x -= this.mAngAx * applied; wA.y -= this.mAngAy * applied; wA.z -= this.mAngAz * applied; }
        if (invMB > 0) { wB.x += this.mAngBx * applied; wB.y += this.mAngBy * applied; wB.z += this.mAngBz * applied; }
      }
    }

    // 2. Solve Angle Limit
    if (this.limitState !== 'none' && this.motorEffMass > 0) {
      const relW = (wB.x - wA.x) * this.axX + (wB.y - wA.y) * this.axY + (wB.z - wA.z) * this.axZ;
      const dLambda = -this.motorEffMass * (relW + this.limitBias);
      const old = this.accumulatedLimitImpulse;
      let next = old + dLambda;
      if (this.limitState === 'lower') { if (next < 0) next = 0; }
      else { if (next > 0) next = 0; }
      this.accumulatedLimitImpulse = next;
      const applied = next - old;
      const absA = applied < 0 ? -applied : applied;
      if (absA > maxDelta) maxDelta = absA;
      if (absA > 1e-10) {
        if (invMA > 0) { wA.x -= this.mAngAx * applied; wA.y -= this.mAngAy * applied; wA.z -= this.mAngAz * applied; }
        if (invMB > 0) { wB.x += this.mAngBx * applied; wB.y += this.mAngBy * applied; wB.z += this.mAngBz * applied; }
      }
    }

    // 3. Solve 2-DOF Axis Alignment
    {
      const dwx = wB.x - wA.x;
      const dwy = wB.y - wA.y;
      const dwz = wB.z - wA.z;
      const j1 = -(dwx * this.p1x + dwy * this.p1y + dwz * this.p1z + this.alignBias1) * this.invAngAlign1;
      const j2 = -(dwx * this.p2x + dwy * this.p2y + dwz * this.p2z + this.alignBias2) * this.invAngAlign2;
      const abs1 = j1 < 0 ? -j1 : j1;
      const abs2 = j2 < 0 ? -j2 : j2;
      if (abs1 > maxDelta) maxDelta = abs1;
      if (abs2 > maxDelta) maxDelta = abs2;

      if (invMA > 0) {
        wA.x -= this.a1AngAx * j1 + this.a2AngAx * j2;
        wA.y -= this.a1AngAy * j1 + this.a2AngAy * j2;
        wA.z -= this.a1AngAz * j1 + this.a2AngAz * j2;
      }
      if (invMB > 0) {
        wB.x += this.a1AngBx * j1 + this.a2AngBx * j2;
        wB.y += this.a1AngBy * j1 + this.a2AngBy * j2;
        wB.z += this.a1AngBz * j1 + this.a2AngBz * j2;
      }
      this.accAlX += this.p1x * j1 + this.p2x * j2;
      this.accAlY += this.p1y * j1 + this.p2y * j2;
      this.accAlZ += this.p1z * j1 + this.p2z * j2;
    }

    // 4. Solve 3-DOF Point Anchor Constraint
    {
      const rAx = this.rAx, rAy = this.rAy, rAz = this.rAz;
      const rBx = this.rBx, rBy = this.rBy, rBz = this.rBz;
      const cX = (vB.x + (wB.y * rBz - wB.z * rBy)) - (vA.x + (wA.y * rAz - wA.z * rAy)) + this.pBiasX;
      const cY = (vB.y + (wB.z * rBx - wB.x * rBz)) - (vA.y + (wA.z * rAx - wA.x * rAz)) + this.pBiasY;
      const cZ = (vB.z + (wB.x * rBy - wB.y * rBx)) - (vA.z + (wA.x * rAy - wA.y * rAx)) + this.pBiasZ;

      const K = this.invKPointM;
      const jx = -(K[0] * cX + K[1] * cY + K[2] * cZ);
      const jy = -(K[3] * cX + K[4] * cY + K[5] * cZ);
      const jz = -(K[6] * cX + K[7] * cY + K[8] * cZ);
      const pDelta = Math.abs(jx) + Math.abs(jy) + Math.abs(jz);
      if (pDelta > maxDelta) maxDelta = pDelta;

      if (invMA > 0) {
        const iA = bodyA.invWorldInertia.m;
        vA.x -= jx * invMA; vA.y -= jy * invMA; vA.z -= jz * invMA;
        const tx = rAy * jz - rAz * jy;
        const ty = rAz * jx - rAx * jz;
        const tz = rAx * jy - rAy * jx;
        wA.x -= iA[0] * tx + iA[1] * ty + iA[2] * tz;
        wA.y -= iA[3] * tx + iA[4] * ty + iA[5] * tz;
        wA.z -= iA[6] * tx + iA[7] * ty + iA[8] * tz;
      }
      if (invMB > 0) {
        const iB = bodyB.invWorldInertia.m;
        vB.x += jx * invMB; vB.y += jy * invMB; vB.z += jz * invMB;
        const tx = rBy * jz - rBz * jy;
        const ty = rBz * jx - rBx * jz;
        const tz = rBx * jy - rBy * jx;
        wB.x += iB[0] * tx + iB[1] * ty + iB[2] * tz;
        wB.y += iB[3] * tx + iB[4] * ty + iB[5] * tz;
        wB.z += iB[6] * tx + iB[7] * ty + iB[8] * tz;
      }

      this.accPx += jx;
      this.accPy += jy;
      this.accPz += jz;
      const magSq = this.accPx * this.accPx + this.accPy * this.accPy + this.accPz * this.accPz;
      this.lastImpulseMag = Math.sqrt(magSq);

      if (this.lastImpulseMag > this.breakImpulse) {
        this.broken = true;
        this.accPx = 0; this.accPy = 0; this.accPz = 0;
        this.accAlX = 0; this.accAlY = 0; this.accAlZ = 0;
        this.accumulatedMotorImpulse = 0;
        this.accumulatedLimitImpulse = 0;
      }
    }

    return maxDelta;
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
 * Zero-GC 3D Fixed Joint (6 DOF lock) with Warm Starting & Breakable Impulse Threshold!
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
  private rAx = 0; private rAy = 0; private rAz = 0;
  private rBx = 0; private rBy = 0; private rBz = 0;
  private invKPointM: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  private pBiasX = 0; private pBiasY = 0; private pBiasZ = 0;
  private invKAngM: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  private aBiasX = 0; private aBiasY = 0; private aBiasZ = 0;
  private accPx = 0; private accPy = 0; private accPz = 0;
  private accAx = 0; private accAy = 0; private accAz = 0;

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

    const bodyA = this.bodyA;
    const bodyB = this.bodyB;
    const qA = bodyA.orientation;
    const qB = bodyB.orientation;
    const iA = bodyA.invWorldInertia.m;
    const iB = bodyB.invWorldInertia.m;
    const invDt = 1.0 / dt;

    // Rotate anchors inline
    {
      const vx = this.localAnchorA.x, vy = this.localAnchorA.y, vz = this.localAnchorA.z;
      const qx = qA.x, qy = qA.y, qz = qA.z, qw = qA.w;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      this.rAx = vx + qw * tx + (qy * tz - qz * ty);
      this.rAy = vy + qw * ty + (qz * tx - qx * tz);
      this.rAz = vz + qw * tz + (qx * ty - qy * tx);
    }
    {
      const vx = this.localAnchorB.x, vy = this.localAnchorB.y, vz = this.localAnchorB.z;
      const qx = qB.x, qy = qB.y, qz = qB.z, qw = qB.w;
      const tx = 2 * (qy * vz - qz * vy);
      const ty = 2 * (qz * vx - qx * vz);
      const tz = 2 * (qx * vy - qy * vx);
      this.rBx = vx + qw * tx + (qy * tz - qz * ty);
      this.rBy = vy + qw * ty + (qz * tx - qx * tz);
      this.rBz = vz + qw * tz + (qx * ty - qy * tx);
    }

    const errX = (bodyB.position.x + this.rBx) - (bodyA.position.x + this.rAx);
    const errY = (bodyB.position.y + this.rBy) - (bodyA.position.y + this.rAy);
    const errZ = (bodyB.position.z + this.rBz) - (bodyA.position.z + this.rAz);
    const pScale = 0.25 * invDt;
    this.pBiasX = errX * pScale;
    this.pBiasY = errY * pScale;
    this.pBiasZ = errZ * pScale;

    buildInvKPointInto(
      bodyA.invMass + bodyB.invMass,
      this.rAx, this.rAy, this.rAz, iA,
      this.rBx, this.rBy, this.rBz, iB,
      this.invKPointM
    );

    // Orientation lock inline: targetB = qA * initialRelQuat, qErr = qB * targetB^*
    const rq = this.initialRelQuat;
    let tbx = qA.w * rq.x + qA.x * rq.w + qA.y * rq.z - qA.z * rq.y;
    let tby = qA.w * rq.y - qA.x * rq.z + qA.y * rq.w + qA.z * rq.x;
    let tbz = qA.w * rq.z + qA.x * rq.y - qA.y * rq.x + qA.z * rq.w;
    let tbw = qA.w * rq.w - qA.x * rq.x - qA.y * rq.y - qA.z * rq.z;
    const tbInv = 1.0 / (Math.sqrt(tbx * tbx + tby * tby + tbz * tbz + tbw * tbw) || 1);
    tbx *= tbInv; tby *= tbInv; tbz *= tbInv; tbw *= tbInv;

    // qErr = qB * (-tbx, -tby, -tbz, tbw)
    let qex = qB.w * (-tbx) + qB.x * tbw + qB.y * (-tbz) - qB.z * (-tby);
    let qey = qB.w * (-tby) - qB.x * (-tbz) + qB.y * tbw + qB.z * (-tbx);
    let qez = qB.w * (-tbz) + qB.x * (-tby) - qB.y * (-tbx) + qB.z * tbw;
    let qew = qB.w * tbw - qB.x * (-tbx) - qB.y * (-tby) - qB.z * (-tbz);
    const qeInv = 1.0 / (Math.sqrt(qex * qex + qey * qey + qez * qez + qew * qew) || 1);
    const sign2 = (qew >= 0 ? 2 : -2) * qeInv;
    const rotErrX = qex * sign2;
    const rotErrY = qey * sign2;
    const rotErrZ = qez * sign2;
    const aScale = 0.22 * invDt;
    this.aBiasX = rotErrX * aScale;
    this.aBiasY = rotErrY * aScale;
    this.aBiasZ = rotErrZ * aScale;

    invert3x3Into(
      iA[0] + iB[0], iA[1] + iB[1], iA[2] + iB[2],
      iA[3] + iB[3], iA[4] + iB[4], iA[5] + iB[5],
      iA[6] + iB[6], iA[7] + iB[7], iA[8] + iB[8],
      this.invKAngM
    );

    // Warm Starting (cleared on teleport snaps)
    const errSq = errX * errX + errY * errY + errZ * errZ;
    const rotSq = rotErrX * rotErrX + rotErrY * rotErrY + rotErrZ * rotErrZ;
    const ws = (errSq > 0.09 || rotSq > 0.25) ? 0 : this.warmStartFactor;
    if (ws > 0) {
      this.accPx *= ws; this.accPy *= ws; this.accPz *= ws;
      this.accAx *= ws; this.accAy *= ws; this.accAz *= ws;
      const invMA = bodyA.invMass;
      const invMB = bodyB.invMass;
      const vA = bodyA.linearVelocity;
      const wA = bodyA.angularVelocity;
      const vB = bodyB.linearVelocity;
      const wB = bodyB.angularVelocity;
      const px = this.accPx, py = this.accPy, pz = this.accPz;
      const ax = this.accAx, ay = this.accAy, az = this.accAz;

      if (invMA > 0) {
        vA.x -= px * invMA; vA.y -= py * invMA; vA.z -= pz * invMA;
        const tx = (this.rAy * pz - this.rAz * py) + ax;
        const ty = (this.rAz * px - this.rAx * pz) + ay;
        const tz = (this.rAx * py - this.rAy * px) + az;
        wA.x -= iA[0] * tx + iA[1] * ty + iA[2] * tz;
        wA.y -= iA[3] * tx + iA[4] * ty + iA[5] * tz;
        wA.z -= iA[6] * tx + iA[7] * ty + iA[8] * tz;
      }
      if (invMB > 0) {
        vB.x += px * invMB; vB.y += py * invMB; vB.z += pz * invMB;
        const tx = (this.rBy * pz - this.rBz * py) + ax;
        const ty = (this.rBz * px - this.rBx * pz) + ay;
        const tz = (this.rBx * py - this.rBy * px) + az;
        wB.x += iB[0] * tx + iB[1] * ty + iB[2] * tz;
        wB.y += iB[3] * tx + iB[4] * ty + iB[5] * tz;
        wB.z += iB[6] * tx + iB[7] * ty + iB[8] * tz;
      }
    } else {
      this.accPx = 0; this.accPy = 0; this.accPz = 0;
      this.accAx = 0; this.accAy = 0; this.accAz = 0;
    }
  }

  solveVelocity(): number {
    if (this.broken) return 0;

    const bodyA = this.bodyA;
    const bodyB = this.bodyB;
    const invMA = bodyA.invMass;
    const invMB = bodyB.invMass;
    const vA = bodyA.linearVelocity;
    const wA = bodyA.angularVelocity;
    const vB = bodyB.linearVelocity;
    const wB = bodyB.angularVelocity;
    const iA = bodyA.invWorldInertia.m;
    const iB = bodyB.invWorldInertia.m;
    let maxDelta = 0;

    // 3-DOF angular lock
    {
      const rwx = (wB.x - wA.x) + this.aBiasX;
      const rwy = (wB.y - wA.y) + this.aBiasY;
      const rwz = (wB.z - wA.z) + this.aBiasZ;
      const KA = this.invKAngM;
      const ajx = -(KA[0] * rwx + KA[1] * rwy + KA[2] * rwz);
      const ajy = -(KA[3] * rwx + KA[4] * rwy + KA[5] * rwz);
      const ajz = -(KA[6] * rwx + KA[7] * rwy + KA[8] * rwz);
      const aDelta = Math.abs(ajx) + Math.abs(ajy) + Math.abs(ajz);
      if (aDelta > maxDelta) maxDelta = aDelta;

      if (invMA > 0) {
        wA.x -= iA[0] * ajx + iA[1] * ajy + iA[2] * ajz;
        wA.y -= iA[3] * ajx + iA[4] * ajy + iA[5] * ajz;
        wA.z -= iA[6] * ajx + iA[7] * ajy + iA[8] * ajz;
      }
      if (invMB > 0) {
        wB.x += iB[0] * ajx + iB[1] * ajy + iB[2] * ajz;
        wB.y += iB[3] * ajx + iB[4] * ajy + iB[5] * ajz;
        wB.z += iB[6] * ajx + iB[7] * ajy + iB[8] * ajz;
      }
      this.accAx += ajx; this.accAy += ajy; this.accAz += ajz;
    }

    // 3-DOF linear lock
    {
      const rAx = this.rAx, rAy = this.rAy, rAz = this.rAz;
      const rBx = this.rBx, rBy = this.rBy, rBz = this.rBz;
      const cX = (vB.x + (wB.y * rBz - wB.z * rBy)) - (vA.x + (wA.y * rAz - wA.z * rAy)) + this.pBiasX;
      const cY = (vB.y + (wB.z * rBx - wB.x * rBz)) - (vA.y + (wA.z * rAx - wA.x * rAz)) + this.pBiasY;
      const cZ = (vB.z + (wB.x * rBy - wB.y * rBx)) - (vA.z + (wA.x * rAy - wA.y * rAx)) + this.pBiasZ;

      const KP = this.invKPointM;
      const jx = -(KP[0] * cX + KP[1] * cY + KP[2] * cZ);
      const jy = -(KP[3] * cX + KP[4] * cY + KP[5] * cZ);
      const jz = -(KP[6] * cX + KP[7] * cY + KP[8] * cZ);
      const pDelta = Math.abs(jx) + Math.abs(jy) + Math.abs(jz);
      if (pDelta > maxDelta) maxDelta = pDelta;

      if (invMA > 0) {
        vA.x -= jx * invMA; vA.y -= jy * invMA; vA.z -= jz * invMA;
        const tx = rAy * jz - rAz * jy;
        const ty = rAz * jx - rAx * jz;
        const tz = rAx * jy - rAy * jx;
        wA.x -= iA[0] * tx + iA[1] * ty + iA[2] * tz;
        wA.y -= iA[3] * tx + iA[4] * ty + iA[5] * tz;
        wA.z -= iA[6] * tx + iA[7] * ty + iA[8] * tz;
      }
      if (invMB > 0) {
        vB.x += jx * invMB; vB.y += jy * invMB; vB.z += jz * invMB;
        const tx = rBy * jz - rBz * jy;
        const ty = rBz * jx - rBx * jz;
        const tz = rBx * jy - rBy * jx;
        wB.x += iB[0] * tx + iB[1] * ty + iB[2] * tz;
        wB.y += iB[3] * tx + iB[4] * ty + iB[5] * tz;
        wB.z += iB[6] * tx + iB[7] * ty + iB[8] * tz;
      }

      this.accPx += jx; this.accPy += jy; this.accPz += jz;
      this.lastImpulseMag = Math.sqrt(this.accPx * this.accPx + this.accPy * this.accPy + this.accPz * this.accPz);

      if (this.lastImpulseMag > this.breakImpulse) {
        this.broken = true;
        this.accPx = 0; this.accPy = 0; this.accPz = 0;
        this.accAx = 0; this.accAy = 0; this.accAz = 0;
      }
    }

    return maxDelta;
  }
}
