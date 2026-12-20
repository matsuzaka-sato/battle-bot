import { Vec3 } from './Vec3';

/**
 * 3x3 Matrix stored in row-major order:
 * [ m00, m01, m02,
 *   m10, m11, m12,
 *   m20, m21, m22 ]
 */
export class Mat3 {
  public m: number[];

  constructor(
    m00 = 1, m01 = 0, m02 = 0,
    m10 = 0, m11 = 1, m12 = 0,
    m20 = 0, m21 = 0, m22 = 1
  ) {
    this.m = [m00, m01, m02, m10, m11, m12, m20, m21, m22];
  }

  static zero(): Mat3 {
    return new Mat3(0, 0, 0, 0, 0, 0, 0, 0, 0);
  }

  static identity(): Mat3 {
    return new Mat3(1, 0, 0, 0, 1, 0, 0, 0, 1);
  }

  static diagonal(dx: number, dy: number, dz: number): Mat3 {
    return new Mat3(dx, 0, 0, 0, dy, 0, 0, 0, dz);
  }

  static skew(v: Vec3): Mat3 {
    return new Mat3(
      0, -v.z, v.y,
      v.z, 0, -v.x,
      -v.y, v.x, 0
    );
  }

  clone(): Mat3 {
    const a = this.m;
    return new Mat3(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8]);
  }

  add(b: Mat3): Mat3 {
    const a = this.m;
    const c = b.m;
    return new Mat3(
      a[0] + c[0], a[1] + c[1], a[2] + c[2],
      a[3] + c[3], a[4] + c[4], a[5] + c[5],
      a[6] + c[6], a[7] + c[7], a[8] + c[8]
    );
  }

  scale(s: number): Mat3 {
    const a = this.m;
    return new Mat3(
      a[0] * s, a[1] * s, a[2] * s,
      a[3] * s, a[4] * s, a[5] * s,
      a[6] * s, a[7] * s, a[8] * s
    );
  }

  transpose(): Mat3 {
    const a = this.m;
    return new Mat3(
      a[0], a[3], a[6],
      a[1], a[4], a[7],
      a[2], a[5], a[8]
    );
  }

  multiply(b: Mat3): Mat3 {
    const a = this.m;
    const c = b.m;
    return new Mat3(
      a[0] * c[0] + a[1] * c[3] + a[2] * c[6],
      a[0] * c[1] + a[1] * c[4] + a[2] * c[7],
      a[0] * c[2] + a[1] * c[5] + a[2] * c[8],

      a[3] * c[0] + a[4] * c[3] + a[5] * c[6],
      a[3] * c[1] + a[4] * c[4] + a[5] * c[7],
      a[3] * c[2] + a[4] * c[5] + a[5] * c[8],

      a[6] * c[0] + a[7] * c[3] + a[8] * c[6],
      a[6] * c[1] + a[7] * c[4] + a[8] * c[7],
      a[6] * c[2] + a[7] * c[5] + a[8] * c[8]
    );
  }

  mulVec3(v: Vec3): Vec3 {
    const a = this.m;
    return new Vec3(
      a[0] * v.x + a[1] * v.y + a[2] * v.z,
      a[3] * v.x + a[4] * v.y + a[5] * v.z,
      a[6] * v.x + a[7] * v.y + a[8] * v.z
    );
  }

  determinant(): number {
    const a = this.m;
    return (
      a[0] * (a[4] * a[8] - a[5] * a[7]) -
      a[1] * (a[3] * a[8] - a[5] * a[6]) +
      a[2] * (a[3] * a[7] - a[4] * a[6])
    );
  }

  invert(): Mat3 {
    const a = this.m;
    const c00 = a[4] * a[8] - a[5] * a[7];
    const c01 = -(a[3] * a[8] - a[5] * a[6]);
    const c02 = a[3] * a[7] - a[4] * a[6];

    const c10 = -(a[1] * a[8] - a[2] * a[7]);
    const c11 = a[0] * a[8] - a[2] * a[6];
    const c12 = -(a[0] * a[7] - a[1] * a[6]);

    const c20 = a[1] * a[5] - a[2] * a[4];
    const c21 = -(a[0] * a[5] - a[2] * a[3]);
    const c22 = a[0] * a[4] - a[1] * a[3];

    const det = a[0] * c00 + a[1] * c01 + a[2] * c02;
    if (Math.abs(det) < 1e-12) {
      return Mat3.zero();
    }
    const invDet = 1.0 / det;
    // Adjugate is transpose of cofactor matrix
    return new Mat3(
      c00 * invDet, c10 * invDet, c20 * invDet,
      c01 * invDet, c11 * invDet, c21 * invDet,
      c02 * invDet, c12 * invDet, c22 * invDet
    );
  }

  /**
   * Computes R * M * R^T (similarity transform for inertia tensor).
   */
  static similarityTransform(R: Mat3, M: Mat3): Mat3 {
    return R.multiply(M).multiply(R.transpose());
  }
}
