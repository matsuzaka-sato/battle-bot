import { Vec3 } from '../math/Vec3';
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

export function computeColliderWorldTransform(
  bodyPos: Vec3,
  bodyOri: import('../math/Quat').Quat,
  collider: ColliderInstance
): WorldTransform {
  return {
    position: bodyOri.rotateVec3(collider.localPosition).add(bodyPos),
    orientation: bodyOri.multiply(collider.localOrientation).normalize(),
  };
}

export function computeColliderAABB(
  collider: ColliderInstance,
  tf: WorldTransform
): AABB {
  const shape = collider.shape;
  if (shape.kind === 'sphere') {
    const r = shape.radius;
    return {
      minX: tf.position.x - r,
      minY: tf.position.y - r,
      minZ: tf.position.z - r,
      maxX: tf.position.x + r,
      maxY: tf.position.y + r,
      maxZ: tf.position.z + r,
    };
  }

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (const v of shape.vertices) {
    const wv = tf.orientation.rotateVec3(v).add(tf.position);
    if (wv.x < minX) minX = wv.x;
    if (wv.y < minY) minY = wv.y;
    if (wv.z < minZ) minZ = wv.z;
    if (wv.x > maxX) maxX = wv.x;
    if (wv.y > maxY) maxY = wv.y;
    if (wv.z > maxZ) maxZ = wv.z;
  }

  return { minX, minY, minZ, maxX, maxY, maxZ };
}

export function aabbOverlap(a: AABB, b: AABB): boolean {
  return (
    a.minX <= b.maxX && a.maxX >= b.minX &&
    a.minY <= b.maxY && a.maxY >= b.minY &&
    a.minZ <= b.maxZ && a.maxZ >= b.minZ
  );
}
