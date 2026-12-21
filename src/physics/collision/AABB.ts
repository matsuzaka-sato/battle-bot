import { Vec3 } from '../math/Vec3';
import { Quat } from '../math/Quat';
import { ColliderInstance } from '../core/Shape';
import { WorldTransform } from './Contact';

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

/**
 * In-place collider world transform computation (ZERO heap allocations!).
 */
export function computeColliderWorldTransformInto(
  bodyPos: Vec3,
  bodyOri: Quat,
  collider: ColliderInstance,
  outTf: WorldTransform
): void {
  const lp = collider.localPosition;
  const bx = bodyOri.x, by = bodyOri.y, bz = bodyOri.z, bw = bodyOri.w;

  if (lp.x === 0 && lp.y === 0 && lp.z === 0) {
    outTf.position.x = bodyPos.x;
    outTf.position.y = bodyPos.y;
    outTf.position.z = bodyPos.z;
  } else {
    const tx = 2 * (by * lp.z - bz * lp.y);
    const ty = 2 * (bz * lp.x - bx * lp.z);
    const tz = 2 * (bx * lp.y - by * lp.x);
    outTf.position.x = bodyPos.x + lp.x + bw * tx + (by * tz - bz * ty);
    outTf.position.y = bodyPos.y + lp.y + bw * ty + (bz * tx - bx * tz);
    outTf.position.z = bodyPos.z + lp.z + bw * tz + (bx * ty - by * tx);
  }

  const lq = collider.localOrientation;
  if (lq.x === 0 && lq.y === 0 && lq.z === 0 && lq.w === 1) {
    outTf.orientation.x = bx;
    outTf.orientation.y = by;
    outTf.orientation.z = bz;
    outTf.orientation.w = bw;
  } else {
    const ox = bw * lq.x + bx * lq.w + by * lq.z - bz * lq.y;
    const oy = bw * lq.y - bx * lq.z + by * lq.w + bz * lq.x;
    const oz = bw * lq.z + bx * lq.y - by * lq.x + bz * lq.w;
    const ow = bw * lq.w - bx * lq.x - by * lq.y - bz * lq.z;
    const inv = 1.0 / (Math.sqrt(ox * ox + oy * oy + oz * oz + ow * ow) || 1);
    outTf.orientation.x = ox * inv;
    outTf.orientation.y = oy * inv;
    outTf.orientation.z = oz * inv;
    outTf.orientation.w = ow * inv;
  }
}

export function computeColliderWorldTransform(
  bodyPos: Vec3,
  bodyOri: Quat,
  collider: ColliderInstance
): WorldTransform {
  const tf: WorldTransform = { position: new Vec3(), orientation: new Quat() };
  computeColliderWorldTransformInto(bodyPos, bodyOri, collider, tf);
  return tf;
}

/**
 * In-place world AABB computation with O(1) analytical OBB fast-path (ZERO heap allocations!).
 */
export function computeColliderAABBInto(
  collider: ColliderInstance,
  tf: WorldTransform,
  out: AABB
): void {
  const shape = collider.shape;
  const px = tf.position.x, py = tf.position.y, pz = tf.position.z;

  if (shape.kind === 'sphere') {
    const r = shape.radius;
    out.minX = px - r; out.minY = py - r; out.minZ = pz - r;
    out.maxX = px + r; out.maxY = py + r; out.maxZ = pz + r;
    return;
  }

  const q = tf.orientation;
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;

  // O(1) analytical Box OBB AABB: extent = |R| * halfExtents (skips all 8 vertices!)
  if (shape.subType === 'box' && shape.meta.hx !== undefined && shape.meta.hy !== undefined && shape.meta.hz !== undefined) {
    const hx = shape.meta.hx, hy = shape.meta.hy, hz = shape.meta.hz;
    const xx = qx * qx, yy = qy * qy, zz = qz * qz;
    const xy = qx * qy, xz = qx * qz, yz = qy * qz;
    const wx = qw * qx, wy = qw * qy, wz = qw * qz;

    const ex = Math.abs(1 - 2 * (yy + zz)) * hx + Math.abs(2 * (xy - wz)) * hy + Math.abs(2 * (xz + wy)) * hz;
    const ey = Math.abs(2 * (xy + wz)) * hx + Math.abs(1 - 2 * (xx + zz)) * hy + Math.abs(2 * (yz - wx)) * hz;
    const ez = Math.abs(2 * (xz - wy)) * hx + Math.abs(2 * (yz + wx)) * hy + Math.abs(1 - 2 * (xx + yy)) * hz;

    out.minX = px - ex; out.maxX = px + ex;
    out.minY = py - ey; out.maxY = py + ey;
    out.minZ = pz - ez; out.maxZ = pz + ez;
    return;
  }

  // Inline scalar vertex projection for wedges / cylinders (ZERO Vec3 allocations!)
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const verts = shape.vertices;
  const len = verts.length;

  for (let i = 0; i < len; i++) {
    const v = verts[i];
    const tx = 2 * (qy * v.z - qz * v.y);
    const ty = 2 * (qz * v.x - qx * v.z);
    const tz = 2 * (qx * v.y - qy * v.x);
    const wx = px + v.x + qw * tx + (qy * tz - qz * ty);
    const wy = py + v.y + qw * ty + (qz * tx - qx * tz);
    const wz = pz + v.z + qw * tz + (qx * ty - qy * tx);
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wz < minZ) minZ = wz;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
    if (wz > maxZ) maxZ = wz;
  }

  out.minX = minX; out.minY = minY; out.minZ = minZ;
  out.maxX = maxX; out.maxY = maxY; out.maxZ = maxZ;
}

export function computeColliderAABB(
  collider: ColliderInstance,
  tf: WorldTransform
): AABB {
  const out: AABB = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  computeColliderAABBInto(collider, tf, out);
  return out;
}

export function aabbOverlap(a: AABB, b: AABB): boolean {
  return (
    a.minX <= b.maxX && a.maxX >= b.minX &&
    a.minY <= b.maxY && a.maxY >= b.minY &&
    a.minZ <= b.maxZ && a.maxZ >= b.minZ
  );
}
