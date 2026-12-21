import { Vec3 } from './Vec3';
import { Mat3 } from './Mat3';

/**
 * Unit Quaternion (x, y, z, w) representing 3D rigid body orientation.
 */
export class Quat {
  public x: number;
  public y: number;
  public z: number;
  public w: number;

  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
  }

  static identity(): Quat {
    return new Quat(0, 0, 0, 1);
  }

  static fromAxisAngle(axis: Vec3, angleRad: number): Quat {
    const n = axis.normalize();
    const half = angleRad * 0.5;
    const s = Math.sin(half);
    return new Quat(n.x * s, n.y * s, n.z * s, Math.cos(half));
  }

  static fromEulerXYZ(rx: number, ry: number, rz: number): Quat {
    const qx = Quat.fromAxisAngle(Vec3.unitX(), rx);
    const qy = Quat.fromAxisAngle(Vec3.unitY(), ry);
    const qz = Quat.fromAxisAngle(Vec3.unitZ(), rz);
    return qz.multiply(qy).multiply(qx).normalize();
  }

  clone(): Quat {
    return new Quat(this.x, this.y, this.z, this.w);
  }

  copy(q: Quat): this {
    this.x = q.x;
    this.y = q.y;
    this.z = q.z;
    this.w = q.w;
    return this;
  }

  conjugate(): Quat {
    return new Quat(-this.x, -this.y, -this.z, this.w);
  }

  normalize(): Quat {
    const len = Math.hypot(this.x, this.y, this.z, this.w);
    if (len < 1e-12) return Quat.identity();
    return new Quat(this.x / len, this.y / len, this.z / len, this.w / len);
  }

  normalizeMut(): this {
    const len = Math.hypot(this.x, this.y, this.z, this.w);
    if (len > 1e-12) {
      this.x /= len;
      this.y /= len;
      this.z /= len;
      this.w /= len;
    } else {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.w = 1;
    }
    return this;
  }

  multiply(q: Quat): Quat {
    return new Quat(
      this.w * q.x + this.x * q.w + this.y * q.z - this.z * q.y,
      this.w * q.y - this.x * q.z + this.y * q.w + this.z * q.x,
      this.w * q.z + this.x * q.y - this.y * q.x + this.z * q.w,
      this.w * q.w - this.x * q.x - this.y * q.y - this.z * q.z
    );
  }

  /**
   * Rotates vector v by this unit quaternion: q * (0, v) * q*
   */
  rotateVec3(v: Vec3): Vec3 {
    const qx = this.x, qy = this.y, qz = this.z, qw = this.w;
    // t = 2 * cross(q.xyz, v)
    const tx = 2 * (qy * v.z - qz * v.y);
    const ty = 2 * (qz * v.x - qx * v.z);
    const tz = 2 * (qx * v.y - qy * v.x);
    return new Vec3(
      v.x + qw * tx + (qy * tz - qz * ty),
      v.y + qw * ty + (qz * tx - qx * tz),
      v.z + qw * tz + (qx * ty - qy * tx)
    );
  }

  /**
   * Inverse-rotates vector v by conjugate of this unit quaternion (inline, no conjugate alloc).
   */
  unrotateVec3(v: Vec3): Vec3 {
    const qx = -this.x, qy = -this.y, qz = -this.z, qw = this.w;
    const tx = 2 * (qy * v.z - qz * v.y);
    const ty = 2 * (qz * v.x - qx * v.z);
    const tz = 2 * (qx * v.y - qy * v.x);
    return new Vec3(
      v.x + qw * tx + (qy * tz - qz * ty),
      v.y + qw * ty + (qz * tx - qx * tz),
      v.z + qw * tz + (qx * ty - qy * tx)
    );
  }

  /**
   * Exponential map integration: q(t+dt) = exp(0.5 * omega * dt) * q(t)
   * More accurate than linear q + 0.5*dt*omega*q for high-RPM spinners!
   */
  integrateAngularVelocity(omega: Vec3, dt: number): Quat {
    return this.clone().integrateAngularVelocityMut(omega.x, omega.y, omega.z, dt);
  }

  /**
   * In-place exponential map integration (ZERO heap allocations!).
   */
  integrateAngularVelocityMut(wx: number, wy: number, wz: number, dt: number): this {
    const speedSq = wx * wx + wy * wy + wz * wz;
    if (speedSq * dt * dt < 1e-20) return this;
    const speed = Math.sqrt(speedSq);
    const halfAngle = 0.5 * speed * dt;
    const s = Math.sin(halfAngle) / speed;
    const dqx = wx * s;
    const dqy = wy * s;
    const dqz = wz * s;
    const dqw = Math.cos(halfAngle);

    const x = this.x, y = this.y, z = this.z, w = this.w;
    const nx = dqw * x + dqx * w + dqy * z - dqz * y;
    const ny = dqw * y - dqx * z + dqy * w + dqz * x;
    const nz = dqw * z + dqx * y - dqy * x + dqz * w;
    const nw = dqw * w - dqx * x - dqy * y - dqz * z;

    const len = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
    if (len > 1e-12) {
      const inv = 1.0 / len;
      this.x = nx * inv;
      this.y = ny * inv;
      this.z = nz * inv;
      this.w = nw * inv;
    } else {
      this.x = 0; this.y = 0; this.z = 0; this.w = 1;
    }
    return this;
  }

  /**
   * Converts unit quaternion to 3x3 rotation matrix.
   */
  toMat3(): Mat3 {
    const x = this.x, y = this.y, z = this.z, w = this.w;
    const xx = x * x, yy = y * y, zz = z * z;
    const xy = x * y, xz = x * z, yz = y * z;
    const wx = w * x, wy = w * y, wz = w * z;

    return new Mat3(
      1 - 2 * (yy + zz), 2 * (xy - wz),     2 * (xz + wy),
      2 * (xy + wz),     1 - 2 * (xx + zz), 2 * (yz - wx),
      2 * (xz - wy),     2 * (yz + wx),     1 - 2 * (xx + yy)
    );
  }
}
