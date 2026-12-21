import { Vec3 } from '../math/Vec3';
import {
  ColliderInstance,
  ConvexPolyhedronShape,
  SphereShape,
} from '../core/Shape';
import { RigidBody } from '../core/RigidBody';
import { ContactManifold, ContactPoint, WorldTransform } from './Contact';

/**
 * Per-collider cached world SAT representation (reused across pairs in the same substep
 * and permanently cached for static bodies — ZERO redundant transforms!).
 */
export interface SATPolyCache {
  stamp: number;
  isBox: boolean;
  cx: number; cy: number; cz: number;
  // Box orthonormal world axes & half-extents for O(1) analytical SAT projection
  ux: number; uy: number; uz: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  hx: number; hy: number; hz: number;
  // Flat world arrays for general polyhedra (wedges/cylinders)
  vertsFlat: number[];
  normalsFlat: number[];
  edgesFlat: number[];
  // Lazily materialized Vec3 arrays ONLY when an actual collision needs face clipping
  vertsMaterialized: boolean;
  worldVertices: Vec3[];
  worldFaceNormals: Vec3[];
}

export function createSATPolyCache(): SATPolyCache {
  return {
    stamp: -1,
    isBox: false,
    cx: 0, cy: 0, cz: 0,
    ux: 1, uy: 0, uz: 0,
    vx: 0, vy: 1, vz: 0,
    wx: 0, wy: 0, wz: 1,
    hx: 0, hy: 0, hz: 0,
    vertsFlat: [],
    normalsFlat: [],
    edgesFlat: [],
    vertsMaterialized: false,
    worldVertices: [],
    worldFaceNormals: [],
  };
}

// Fallback temporary caches when detectCollision is called directly without World broad-phase cache
const _fallbackCacheA = createSATPolyCache();
const _fallbackCacheB = createSATPolyCache();

// Double-buffered Zero-GC ContactManifold & ContactPoint pools!
// Substep N writes into buffer N&1 while ContactSolver warm-starts safely from buffer (N-1)&1!
interface PooledManifoldSlot {
  manifold: ContactManifold;
  pointPool: ContactPoint[];
}
const _manifoldBuffers: [PooledManifoldSlot[], PooledManifoldSlot[]] = [[], []];
let _activeBufIdx: 0 | 1 = 0;
let _activeBufCursor = 0;
const _pairKeyCache = new Map<number, string>();

/** Switches active double-buffer pool at the start of each substep's narrow-phase pass. */
export function beginNarrowPhaseBuffer(): void {
  _activeBufIdx = _activeBufIdx === 0 ? 1 : 0;
  _activeBufCursor = 0;
}

function acquireManifoldSlot(
  bodyA: RigidBody,
  colA: ColliderInstance,
  bodyB: RigidBody,
  colB: ColliderInstance,
  nx: number, ny: number, nz: number,
  pairId?: number
): PooledManifoldSlot {
  const buf = _manifoldBuffers[_activeBufIdx];
  let slot = buf[_activeBufCursor];
  let key: string;
  if (pairId !== undefined) {
    let cached = _pairKeyCache.get(pairId);
    if (!cached) {
      cached = `${bodyA.id}|${colA.id}::${bodyB.id}|${colB.id}`;
      if (_pairKeyCache.size > 4096) _pairKeyCache.clear();
      _pairKeyCache.set(pairId, cached);
    }
    key = cached;
  } else {
    key = `${bodyA.id}|${colA.id}::${bodyB.id}|${colB.id}`;
  }

  const friction = Math.sqrt(colA.friction * colB.friction);
  const restitution = colA.restitution > colB.restitution ? colA.restitution : colB.restitution;

  if (!slot) {
    const pointPool: ContactPoint[] = [];
    for (let i = 0; i < 4; i++) {
      pointPool.push({
        position: new Vec3(),
        localA: new Vec3(),
        localB: new Vec3(),
        penetration: 0,
        normalImpulse: 0,
        tangentImpulse1: 0,
        tangentImpulse2: 0,
      });
    }
    slot = {
      pointPool,
      manifold: {
        key,
        pairId,
        bodyA,
        bodyB,
        colliderA: colA,
        colliderB: colB,
        normal: new Vec3(nx, ny, nz),
        friction,
        restitution,
        points: [],
      },
    };
    buf[_activeBufCursor] = slot;
  } else {
    const m = slot.manifold;
    m.key = key;
    m.pairId = pairId;
    m.bodyA = bodyA;
    m.bodyB = bodyB;
    m.colliderA = colA;
    m.colliderB = colB;
    m.normal.set(nx, ny, nz);
    m.friction = friction;
    m.restitution = restitution;
    m.points.length = 0;
  }
  _activeBufCursor++;
  return slot;
}

/** Writes contact point directly into a pooled ContactPoint slot with inline worldToLocal (ZERO allocs!). */
function writeContactPoint(
  slot: PooledManifoldSlot,
  idx: number,
  px: number, py: number, pz: number,
  depth: number,
  bodyA: RigidBody,
  bodyB: RigidBody
): void {
  let cp = slot.pointPool[idx];
  if (!cp) {
    cp = {
      position: new Vec3(),
      localA: new Vec3(),
      localB: new Vec3(),
      penetration: 0,
      normalImpulse: 0,
      tangentImpulse1: 0,
      tangentImpulse2: 0,
    };
    slot.pointPool[idx] = cp;
  }
  cp.position.set(px, py, pz);
  cp.penetration = depth;
  cp.normalImpulse = 0;
  cp.tangentImpulse1 = 0;
  cp.tangentImpulse2 = 0;

  // Inline worldToLocalPoint for bodyA
  {
    const dx = px - bodyA.position.x, dy = py - bodyA.position.y, dz = pz - bodyA.position.z;
    const q = bodyA.orientation;
    const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
    const tx = 2 * (qy * dz - qz * dy);
    const ty = 2 * (qz * dx - qx * dz);
    const tz = 2 * (qx * dy - qy * dx);
    cp.localA.set(
      dx + qw * tx + (qy * tz - qz * ty),
      dy + qw * ty + (qz * tx - qx * tz),
      dz + qw * tz + (qx * ty - qy * tx)
    );
  }
  // Inline worldToLocalPoint for bodyB
  {
    const dx = px - bodyB.position.x, dy = py - bodyB.position.y, dz = pz - bodyB.position.z;
    const q = bodyB.orientation;
    const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
    const tx = 2 * (qy * dz - qz * dy);
    const ty = 2 * (qz * dx - qx * dz);
    const tz = 2 * (qx * dy - qy * dx);
    cp.localB.set(
      dx + qw * tx + (qy * tz - qz * ty),
      dy + qw * ty + (qz * tx - qx * tz),
      dz + qw * tz + (qx * ty - qy * tx)
    );
  }
  slot.manifold.points.push(cp);
}

// Pre-allocated ping-pong buffers for Zero-GC Sutherland-Hodgman polygon clipping & point reduction
const _clipA: Vec3[] = Array.from({ length: 24 }, () => new Vec3());
const _clipB: Vec3[] = Array.from({ length: 24 }, () => new Vec3());
const _candX: number[] = new Array(24).fill(0);
const _candY: number[] = new Array(24).fill(0);
const _candZ: number[] = new Array(24).fill(0);
const _candDepth: number[] = new Array(24).fill(0);
const _redIndices: number[] = [0, 0, 0, 0];

// Module-scoped projection scratch outputs (eliminates { min, max } heap allocs!)
let _projMin = 0;
let _projMax = 0;

function prepareSATCache(
  cache: SATPolyCache,
  shape: ConvexPolyhedronShape,
  tf: WorldTransform,
  stamp: number
): void {
  if (cache.stamp === stamp && stamp >= 0) return;
  cache.stamp = stamp;
  cache.vertsMaterialized = false;

  const px = tf.position.x, py = tf.position.y, pz = tf.position.z;
  const q = tf.orientation;
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  cache.cx = px; cache.cy = py; cache.cz = pz;

  if (shape.subType === 'box' && shape.meta.hx !== undefined && shape.meta.hy !== undefined && shape.meta.hz !== undefined) {
    cache.isBox = true;
    cache.hx = shape.meta.hx;
    cache.hy = shape.meta.hy;
    cache.hz = shape.meta.hz;

    // World basis columns of rotation matrix R(q)
    const xx = qx * qx, yy = qy * qy, zz = qz * qz;
    const xy = qx * qy, xz = qx * qz, yz = qy * qz;
    const wx = qw * qx, wy = qw * qy, wz = qw * qz;

    cache.ux = 1 - 2 * (yy + zz); cache.uy = 2 * (xy + wz);     cache.uz = 2 * (xz - wy);
    cache.vx = 2 * (xy - wz);     cache.vy = 1 - 2 * (xx + zz); cache.vz = 2 * (yz + wx);
    cache.wx = 2 * (xz + wy);     cache.wy = 2 * (yz - wx);     cache.wz = 1 - 2 * (xx + yy);

    // 3 unique axes serve as both face normals (3 instead of 6!) and edge dirs!
    const ef = cache.edgesFlat;
    ef.length = 9;
    ef[0] = cache.ux; ef[1] = cache.uy; ef[2] = cache.uz;
    ef[3] = cache.vx; ef[4] = cache.vy; ef[5] = cache.vz;
    ef[6] = cache.wx; ef[7] = cache.wy; ef[8] = cache.wz;
    return;
  }

  cache.isBox = false;
  // Transform vertices into flat array (zero Vec3 allocations!)
  const verts = shape.vertices;
  const vLen = verts.length;
  const vf = cache.vertsFlat;
  vf.length = vLen * 3;
  for (let i = 0; i < vLen; i++) {
    const v = verts[i];
    const tx = 2 * (qy * v.z - qz * v.y);
    const ty = 2 * (qz * v.x - qx * v.z);
    const tz = 2 * (qx * v.y - qy * v.x);
    const o = i * 3;
    vf[o]     = px + v.x + qw * tx + (qy * tz - qz * ty);
    vf[o + 1] = py + v.y + qw * ty + (qz * tx - qx * tz);
    vf[o + 2] = pz + v.z + qw * tz + (qx * ty - qy * tx);
  }

  const faces = shape.faces;
  const fLen = faces.length;
  const nf = cache.normalsFlat;
  nf.length = fLen * 3;
  for (let i = 0; i < fLen; i++) {
    const n = faces[i].normal;
    const tx = 2 * (qy * n.z - qz * n.y);
    const ty = 2 * (qz * n.x - qx * n.z);
    const tz = 2 * (qx * n.y - qy * n.x);
    const rx = n.x + qw * tx + (qy * tz - qz * ty);
    const ry = n.y + qw * ty + (qz * tx - qx * tz);
    const rz = n.z + qw * tz + (qx * ty - qy * tx);
    const inv = 1.0 / (Math.sqrt(rx * rx + ry * ry + rz * rz) || 1);
    const o = i * 3;
    nf[o] = rx * inv; nf[o + 1] = ry * inv; nf[o + 2] = rz * inv;
  }

  const uEdges = shape.uniqueEdgeDirs;
  const eLen = uEdges.length;
  const ef = cache.edgesFlat;
  ef.length = eLen * 3;
  for (let i = 0; i < eLen; i++) {
    const d = uEdges[i];
    const tx = 2 * (qy * d.z - qz * d.y);
    const ty = 2 * (qz * d.x - qx * d.z);
    const tz = 2 * (qx * d.y - qy * d.x);
    const rx = d.x + qw * tx + (qy * tz - qz * ty);
    const ry = d.y + qw * ty + (qz * tx - qx * tz);
    const rz = d.z + qw * tz + (qx * ty - qy * tx);
    const inv = 1.0 / (Math.sqrt(rx * rx + ry * ry + rz * rz) || 1);
    const o = i * 3;
    ef[o] = rx * inv; ef[o + 1] = ry * inv; ef[o + 2] = rz * inv;
  }
}

/**
 * Materializes Vec3 world vertices & world face normals ONLY when a real collision occurs
 * (reusing pooled Vec3 slots on the cache — ZERO allocations on steady-state frames!).
 */
function ensureMaterialized(cache: SATPolyCache, shape: ConvexPolyhedronShape): void {
  if (cache.vertsMaterialized) return;
  cache.vertsMaterialized = true;

  const verts = shape.vertices;
  const vLen = verts.length;
  const wv = cache.worldVertices;
  if (cache.isBox) {
    // Fast 8-corner expansion from precomputed world OBB axes
    const cx = cache.cx, cy = cache.cy, cz = cache.cz;
    const ux = cache.ux * cache.hx, uy = cache.uy * cache.hx, uz = cache.uz * cache.hx;
    const vx = cache.vx * cache.hy, vy = cache.vy * cache.hy, vz = cache.vz * cache.hy;
    const wx = cache.wx * cache.hz, wy = cache.wy * cache.hz, wz = cache.wz * cache.hz;

    while (wv.length < 8) wv.push(new Vec3());
    wv[0].set(cx - ux - vx - wx, cy - uy - vy - wy, cz - uz - vz - wz);
    wv[1].set(cx + ux - vx - wx, cy + uy - vy - wy, cz + uz - vz - wz);
    wv[2].set(cx + ux + vx - wx, cy + uy + vy - wy, cz + uz + vz - wz);
    wv[3].set(cx - ux + vx - wx, cy - uy + vy - wy, cz - uz + vz - wz);
    wv[4].set(cx - ux - vx + wx, cy - uy - vy + wy, cz - uz - vz + wz);
    wv[5].set(cx + ux - vx + wx, cy + uy - vy + wy, cz + uz - vz + wz);
    wv[6].set(cx + ux + vx + wx, cy + uy + vy + wy, cz + uz + vz + wz);
    wv[7].set(cx - ux + vx + wx, cy - uy + vy + wy, cz - uz + vz + wz);
    wv.length = 8;

    // 6 box face normals matching createBoxShape ordering: -Z, +Z, -Y, +Y, -X, +X
    const wn = cache.worldFaceNormals;
    while (wn.length < 6) wn.push(new Vec3());
    wn[0].set(-cache.wx, -cache.wy, -cache.wz);
    wn[1].set( cache.wx,  cache.wy,  cache.wz);
    wn[2].set(-cache.vx, -cache.vy, -cache.vz);
    wn[3].set( cache.vx,  cache.vy,  cache.vz);
    wn[4].set(-cache.ux, -cache.uy, -cache.uz);
    wn[5].set( cache.ux,  cache.uy,  cache.uz);
    wn.length = 6;
    return;
  }

  const vf = cache.vertsFlat;
  while (wv.length < vLen) wv.push(new Vec3());
  wv.length = vLen;
  for (let i = 0; i < vLen; i++) {
    const o = i * 3;
    wv[i].set(vf[o], vf[o + 1], vf[o + 2]);
  }

  const fLen = shape.faces.length;
  const nf = cache.normalsFlat;
  const wn = cache.worldFaceNormals;
  while (wn.length < fLen) wn.push(new Vec3());
  wn.length = fLen;
  for (let i = 0; i < fLen; i++) {
    const o = i * 3;
    wn[i].set(nf[o], nf[o + 1], nf[o + 2]);
  }
}

/** O(1) projection for Box OBBs, flat scalar scan for general polyhedra — ZERO allocations! */
function projectCache(c: SATPolyCache, ax: number, ay: number, az: number): void {
  if (c.isBox) {
    const center = c.cx * ax + c.cy * ay + c.cz * az;
    const r =
      c.hx * Math.abs(c.ux * ax + c.uy * ay + c.uz * az) +
      c.hy * Math.abs(c.vx * ax + c.vy * ay + c.vz * az) +
      c.hz * Math.abs(c.wx * ax + c.wy * ay + c.wz * az);
    _projMin = center - r;
    _projMax = center + r;
    return;
  }
  let min = Infinity;
  let max = -Infinity;
  const vf = c.vertsFlat;
  const len = vf.length;
  for (let i = 0; i < len; i += 3) {
    const p = vf[i] * ax + vf[i + 1] * ay + vf[i + 2] * az;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  _projMin = min;
  _projMax = max;
}

/**
 * Zero-GC Sutherland-Hodgman polygon clipping from inBuf[0..inCount-1] into outBuf.
 * Returns number of output vertices.
 */
function clipPolygonInto(
  inBuf: Vec3[],
  inCount: number,
  outBuf: Vec3[],
  ppx: number, ppy: number, ppz: number,
  pnx: number, pny: number, pnz: number
): number {
  if (inCount === 0) return 0;
  let outCount = 0;
  let prev = inBuf[inCount - 1];
  let prevDist = (prev.x - ppx) * pnx + (prev.y - ppy) * pny + (prev.z - ppz) * pnz;

  for (let i = 0; i < inCount; i++) {
    const curr = inBuf[i];
    const currDist = (curr.x - ppx) * pnx + (curr.y - ppy) * pny + (curr.z - ppz) * pnz;

    const prevInside = prevDist <= 1e-6;
    const currInside = currDist <= 1e-6;

    if (currInside) {
      if (!prevInside) {
        const denom = prevDist - currDist;
        const t = Math.abs(denom) > 1e-10 ? prevDist / denom : 0;
        if (outCount >= outBuf.length) outBuf.push(new Vec3());
        outBuf[outCount++].set(
          prev.x + (curr.x - prev.x) * t,
          prev.y + (curr.y - prev.y) * t,
          prev.z + (curr.z - prev.z) * t
        );
      }
      if (outCount >= outBuf.length) outBuf.push(new Vec3());
      outBuf[outCount++].set(curr.x, curr.y, curr.z);
    } else if (prevInside) {
      const denom = prevDist - currDist;
      const t = Math.abs(denom) > 1e-10 ? prevDist / denom : 0;
      if (outCount >= outBuf.length) outBuf.push(new Vec3());
      outBuf[outCount++].set(
        prev.x + (curr.x - prev.x) * t,
        prev.y + (curr.y - prev.y) * t,
        prev.z + (curr.z - prev.z) * t
      );
    }

    prev = curr;
    prevDist = currDist;
  }

  return outCount;
}

/**
 * Zero-GC manifold point reduction (Dirk Gregorius / Bullet algorithm):
 * writes up to 4 selected candidate indices into _redIndices and returns count.
 */
function reduceCandidatesTo4(
  candCount: number,
  nx: number, ny: number, nz: number
): number {
  if (candCount <= 4) {
    for (let i = 0; i < candCount; i++) _redIndices[i] = i;
    return candCount;
  }

  // 1. Deepest point
  let idx0 = 0;
  for (let i = 1; i < candCount; i++) {
    if (_candDepth[i] > _candDepth[idx0]) idx0 = i;
  }
  const p0x = _candX[idx0], p0y = _candY[idx0], p0z = _candZ[idx0];

  // 2. Furthest from p0
  let idx1 = idx0;
  let maxDistSq = -1;
  for (let i = 0; i < candCount; i++) {
    const dx = _candX[i] - p0x, dy = _candY[i] - p0y, dz = _candZ[i] - p0z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d > maxDistSq) { maxDistSq = d; idx1 = i; }
  }
  const p1x = _candX[idx1], p1y = _candY[idx1], p1z = _candZ[idx1];

  // 3. Largest signed triangle area with (p0, p1)
  let idx2 = idx0;
  let maxArea = -1;
  const e01x = p1x - p0x, e01y = p1y - p0y, e01z = p1z - p0z;
  for (let i = 0; i < candCount; i++) {
    const dx = _candX[i] - p0x, dy = _candY[i] - p0y, dz = _candZ[i] - p0z;
    const cx = e01y * dz - e01z * dy;
    const cy = e01z * dx - e01x * dz;
    const cz = e01x * dy - e01y * dx;
    const area = Math.abs(cx * nx + cy * ny + cz * nz);
    if (area > maxArea) { maxArea = area; idx2 = i; }
  }
  const p2x = _candX[idx2], p2y = _candY[idx2], p2z = _candZ[idx2];

  // 4. Largest area on opposite side of triangle edges
  let idx3 = idx0;
  let maxQuadArea = -1;
  const e12x = p2x - p1x, e12y = p2y - p1y, e12z = p2z - p1z;
  const e20x = p0x - p2x, e20y = p0y - p2y, e20z = p0z - p2z;
  for (let i = 0; i < candCount; i++) {
    if (i === idx0 || i === idx1 || i === idx2) continue;
    const px = _candX[i], py = _candY[i], pz = _candZ[i];
    const d0x = px - p0x, d0y = py - p0y, d0z = pz - p0z;
    const a1 = Math.abs((e01y * d0z - e01z * d0y) * nx + (e01z * d0x - e01x * d0z) * ny + (e01x * d0y - e01y * d0x) * nz);
    const d1x = px - p1x, d1y = py - p1y, d1z = pz - p1z;
    const a2 = Math.abs((e12y * d1z - e12z * d1y) * nx + (e12z * d1x - e12x * d1z) * ny + (e12x * d1y - e12y * d1x) * nz);
    const d2x = px - p2x, d2y = py - p2y, d2z = pz - p2z;
    const a3 = Math.abs((e20y * d2z - e20z * d2y) * nx + (e20z * d2x - e20x * d2z) * ny + (e20x * d2y - e20y * d2x) * nz);
    const minA = a1 < a2 ? (a1 < a3 ? a1 : a3) : (a2 < a3 ? a2 : a3);
    const score = minA + a1 + a2 + a3;
    if (score > maxQuadArea) { maxQuadArea = score; idx3 = i; }
  }

  let count = 0;
  _redIndices[count++] = idx0;
  if (idx1 !== idx0) _redIndices[count++] = idx1;
  if (idx2 !== idx0 && idx2 !== idx1) _redIndices[count++] = idx2;
  if (idx3 !== idx0 && idx3 !== idx1 && idx3 !== idx2) _redIndices[count++] = idx3;
  return count;
}

// Scratch outputs for closestPointsSegments & findSupportEdge (ZERO allocs!)
let _segMidX = 0, _segMidY = 0, _segMidZ = 0;
let _edgeA!: Vec3;
let _edgeB!: Vec3;

function computeClosestSegmentMidpoint(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): void {
  const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z;
  const d2x = q2.x - p2.x, d2y = q2.y - p2.y, d2z = q2.z - p2.z;
  const rx = p1.x - p2.x, ry = p1.y - p2.y, rz = p1.z - p2.z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  let s = 0;
  let t = 0;

  if (a <= 1e-10 && e <= 1e-10) {
    _segMidX = (p1.x + p2.x) * 0.5;
    _segMidY = (p1.y + p2.y) * 0.5;
    _segMidZ = (p1.z + p2.z) * 0.5;
    return;
  }
  if (a <= 1e-10) {
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-10) {
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom !== 0 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }

  _segMidX = (p1.x + d1x * s + p2.x + d2x * t) * 0.5;
  _segMidY = (p1.y + d1y * s + p2.y + d2y * t) * 0.5;
  _segMidZ = (p1.z + d1z * s + p2.z + d2z * t) * 0.5;
}

function findSupportEdgeInto(
  shape: ConvexPolyhedronShape,
  worldVertices: Vec3[],
  dx: number, dy: number, dz: number,
  ex: number, ey: number, ez: number
): void {
  let bestScore = -Infinity;
  _edgeA = worldVertices[0];
  _edgeB = worldVertices[1];
  const edges = shape.edges;

  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const va = worldVertices[e.a];
    const vb = worldVertices[e.b];
    const ux = vb.x - va.x, uy = vb.y - va.y, uz = vb.z - va.z;
    const inv = 1.0 / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1);
    if (Math.abs((ux * ex + uy * ey + uz * ez) * inv) < 0.96) continue;
    const score = ((va.x + vb.x) * dx + (va.y + vb.y) * dy + (va.z + vb.z) * dz) * 0.5;
    if (score > bestScore) {
      bestScore = score;
      _edgeA = va;
      _edgeB = vb;
    }
  }
}

/**
 * High-Speed Zero-GC Polyhedron vs Polyhedron collision using O(1) Box SAT + Cached World Polyhedra
 * + Double-Buffered Pooled Sutherland-Hodgman Contact Manifold Clipping.
 */
function collidePolyPoly(
  bodyA: RigidBody,
  colA: ColliderInstance,
  tfA: WorldTransform,
  bodyB: RigidBody,
  colB: ColliderInstance,
  tfB: WorldTransform,
  speculativeDt = 0,
  cacheA?: SATPolyCache,
  cacheB?: SATPolyCache,
  stampA = -1,
  stampB = -1,
  pairId?: number
): ContactManifold | null {
  const shapeA = colA.shape as ConvexPolyhedronShape;
  const shapeB = colB.shape as ConvexPolyhedronShape;
  const cA = cacheA ?? _fallbackCacheA;
  const cB = cacheB ?? _fallbackCacheB;
  prepareSATCache(cA, shapeA, tfA, cacheA ? stampA : -2);
  prepareSATCache(cB, shapeB, tfB, cacheB ? stampB : -3);

  let minOverlap = Infinity;
  let bestAx = 0, bestAy = 1, bestAz = 0;
  let bestType: 0 | 1 | 2 = 0; // 0=faceA, 1=faceB, 2=edge
  let bestEdgeAx = 1, bestEdgeAy = 0, bestEdgeAz = 0;
  let bestEdgeBx = 0, bestEdgeBy = 1, bestEdgeBz = 0;

  const cdx = cB.cx - cA.cx;
  const cdy = cB.cy - cA.cy;
  const cdz = cB.cz - cA.cz;

  const isWeaponPair =
    colA.tag === 'player-weapon' ||
    colB.tag === 'player-weapon' ||
    colA.tag === 'enemy-weapon' ||
    colB.tag === 'enemy-weapon';
  let dynSpec = 0;
  if (speculativeDt > 0) {
    const rvx = bodyB.linearVelocity.x - bodyA.linearVelocity.x;
    const rvy = bodyB.linearVelocity.y - bodyA.linearVelocity.y;
    const rvz = bodyB.linearVelocity.z - bodyA.linearVelocity.z;
    const relSpeedSq = rvx * rvx + rvy * rvy + rvz * rvz;
    if (relSpeedSq > 25.0) {
      const s = Math.sqrt(relSpeedSq) * speculativeDt * 1.15;
      dynSpec = s < 0.35 ? s : 0.35;
    }
  }
  const specMargin = isWeaponPair ? (dynSpec > 0.08 ? dynSpec : 0.08) : dynSpec;
  const negSpec = -specMargin;

  // 1. Test Face Normals of A (3 unique axes for Boxes, F faces for general polyhedra)
  const axesA = cA.isBox ? cA.edgesFlat : cA.normalsFlat;
  const axesALen = axesA.length;
  for (let i = 0; i < axesALen; i += 3) {
    const ax = axesA[i], ay = axesA[i + 1], az = axesA[i + 2];
    projectCache(cA, ax, ay, az);
    const minA = _projMin, maxA = _projMax;
    projectCache(cB, ax, ay, az);
    const overlap = (maxA < _projMax ? maxA : _projMax) - (minA > _projMin ? minA : _projMin);
    if (overlap <= negSpec) return null;

    if (overlap < minOverlap) {
      minOverlap = overlap;
      const flip = ax * cdx + ay * cdy + az * cdz < 0 ? -1 : 1;
      bestAx = ax * flip; bestAy = ay * flip; bestAz = az * flip;
      bestType = 0;
    }
  }

  // 2. Test Face Normals of B (3 unique axes for Boxes, F faces for general polyhedra)
  const axesB = cB.isBox ? cB.edgesFlat : cB.normalsFlat;
  const axesBLen = axesB.length;
  for (let i = 0; i < axesBLen; i += 3) {
    const ax = axesB[i], ay = axesB[i + 1], az = axesB[i + 2];
    projectCache(cA, ax, ay, az);
    const minA = _projMin, maxA = _projMax;
    projectCache(cB, ax, ay, az);
    const overlap = (maxA < _projMax ? maxA : _projMax) - (minA > _projMin ? minA : _projMin);
    if (overlap <= negSpec) return null;

    if (overlap < minOverlap * 0.999) {
      minOverlap = overlap;
      const flip = ax * cdx + ay * cdy + az * cdz < 0 ? -1 : 1;
      bestAx = ax * flip; bestAy = ay * flip; bestAz = az * flip;
      bestType = 1;
    }
  }

  // 3. Test Edge-Edge Cross Products (pure scalar inline — ZERO Vec3 allocations!)
  const edgeBias = 0.96;
  const eA = cA.edgesFlat;
  const eB = cB.edgesFlat;
  const eALen = eA.length;
  const eBLen = eB.length;
  for (let i = 0; i < eALen; i += 3) {
    const eax = eA[i], eay = eA[i + 1], eaz = eA[i + 2];
    for (let j = 0; j < eBLen; j += 3) {
      const ebx = eB[j], eby = eB[j + 1], ebz = eB[j + 2];
      const cx = eay * ebz - eaz * eby;
      const cy = eaz * ebx - eax * ebz;
      const cz = eax * eby - eay * ebx;
      const lenSq = cx * cx + cy * cy + cz * cz;
      if (lenSq < 1e-6) continue;
      const invLen = 1.0 / Math.sqrt(lenSq);
      const ax = cx * invLen, ay = cy * invLen, az = cz * invLen;

      projectCache(cA, ax, ay, az);
      const minA = _projMin, maxA = _projMax;
      projectCache(cB, ax, ay, az);
      const overlap = (maxA < _projMax ? maxA : _projMax) - (minA > _projMin ? minA : _projMin);
      if (overlap <= negSpec) return null;

      if (overlap < minOverlap * edgeBias) {
        minOverlap = overlap;
        const flip = ax * cdx + ay * cdy + az * cdz < 0 ? -1 : 1;
        bestAx = ax * flip; bestAy = ay * flip; bestAz = az * flip;
        bestType = 2;
        bestEdgeAx = eax; bestEdgeAy = eay; bestEdgeAz = eaz;
        bestEdgeBx = ebx; bestEdgeBy = eby; bestEdgeBz = ebz;
      }
    }
  }

  // Only materialize world Vec3 vertices & face normals AFTER collision is confirmed!
  ensureMaterialized(cA, shapeA);
  ensureMaterialized(cB, shapeB);

  const nInv = 1.0 / (Math.sqrt(bestAx * bestAx + bestAy * bestAy + bestAz * bestAz) || 1);
  const slot = acquireManifoldSlot(
    bodyA, colA, bodyB, colB,
    bestAx * nInv, bestAy * nInv, bestAz * nInv,
    pairId
  );

  if (minOverlap <= 0) {
    // Speculative near-contact (negative penetration = exact separating gap)
    let bestPt = cB.worldVertices[0];
    if (bestType === 1) {
      let maxD = -Infinity;
      const verts = cA.worldVertices;
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i];
        const d = v.x * bestAx + v.y * bestAy + v.z * bestAz;
        if (d > maxD) { maxD = d; bestPt = v; }
      }
    } else {
      let minD = Infinity;
      const verts = cB.worldVertices;
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i];
        const d = v.x * bestAx + v.y * bestAy + v.z * bestAz;
        if (d < minD) { minD = d; bestPt = v; }
      }
    }
    writeContactPoint(slot, 0, bestPt.x, bestPt.y, bestPt.z, minOverlap, bodyA, bodyB);
  } else if (bestType === 2) {
    findSupportEdgeInto(shapeA, cA.worldVertices, bestAx, bestAy, bestAz, bestEdgeAx, bestEdgeAy, bestEdgeAz);
    const a1 = _edgeA, a2 = _edgeB;
    findSupportEdgeInto(shapeB, cB.worldVertices, -bestAx, -bestAy, -bestAz, bestEdgeBx, bestEdgeBy, bestEdgeBz);
    computeClosestSegmentMidpoint(a1, a2, _edgeA, _edgeB);
    writeContactPoint(slot, 0, _segMidX, _segMidY, _segMidZ, minOverlap, bodyA, bodyB);
  } else {
    // Reference vs Incident Face Clipping (ZERO heap allocations!)
    const isA = bestType === 0;
    const refShape = isA ? shapeA : shapeB;
    const incShape = isA ? shapeB : shapeA;
    const refCache = isA ? cA : cB;
    const incCache = isA ? cB : cA;
    const refDirX = isA ? bestAx : -bestAx;
    const refDirY = isA ? bestAy : -bestAy;
    const refDirZ = isA ? bestAz : -bestAz;

    let refFaceIdx = 0;
    let maxRefDot = -Infinity;
    const refNormals = refCache.worldFaceNormals;
    for (let i = 0; i < refNormals.length; i++) {
      const n = refNormals[i];
      const d = n.x * refDirX + n.y * refDirY + n.z * refDirZ;
      if (d > maxRefDot) { maxRefDot = d; refFaceIdx = i; }
    }

    const refIdx = refShape.faces[refFaceIdx].indices;
    const refNormal = refNormals[refFaceIdx];
    const rnx = refNormal.x, rny = refNormal.y, rnz = refNormal.z;
    const refWorldVerts = refCache.worldVertices;
    const refPlanePoint = refWorldVerts[refIdx[0]];

    let incFaceIdx = 0;
    let minDot = Infinity;
    const incNormals = incCache.worldFaceNormals;
    for (let i = 0; i < incNormals.length; i++) {
      const n = incNormals[i];
      const d = n.x * rnx + n.y * rny + n.z * rnz;
      if (d < minDot) { minDot = d; incFaceIdx = i; }
    }

    const incIdx = incShape.faces[incFaceIdx].indices;
    const incWorldVerts = incCache.worldVertices;
    let clipCount = incIdx.length;
    let srcBuf = _clipA;
    let dstBuf = _clipB;
    for (let i = 0; i < clipCount; i++) {
      const v = incWorldVerts[incIdx[i]];
      if (i >= srcBuf.length) srcBuf.push(new Vec3());
      srcBuf[i].set(v.x, v.y, v.z);
    }

    const rvCount = refIdx.length;
    for (let i = 0; i < rvCount; i++) {
      const v0 = refWorldVerts[refIdx[i]];
      const v1 = refWorldVerts[refIdx[(i + 1) % rvCount]];
      const ex = v1.x - v0.x, ey = v1.y - v0.y, ez = v1.z - v0.z;
      const sx = ey * rnz - ez * rny;
      const sy = ez * rnx - ex * rnz;
      const sz = ex * rny - ey * rnx;
      const sLenSq = sx * sx + sy * sy + sz * sz;
      if (sLenSq > 1e-8) {
        const inv = 1.0 / Math.sqrt(sLenSq);
        clipCount = clipPolygonInto(srcBuf, clipCount, dstBuf, v0.x, v0.y, v0.z, sx * inv, sy * inv, sz * inv);
        const tmp = srcBuf; srcBuf = dstBuf; dstBuf = tmp;
        if (clipCount === 0) break;
      }
    }

    let candCount = 0;
    const rpx = refPlanePoint.x, rpy = refPlanePoint.y, rpz = refPlanePoint.z;
    for (let i = 0; i < clipCount; i++) {
      const pt = srcBuf[i];
      const signedDist = (pt.x - rpx) * rnx + (pt.y - rpy) * rny + (pt.z - rpz) * rnz;
      if (signedDist <= 0.005) {
        const depth = -signedDist > 0.0005 ? -signedDist : 0.0005;
        const halfBack = -signedDist * 0.5;
        _candX[candCount] = pt.x + rnx * halfBack;
        _candY[candCount] = pt.y + rny * halfBack;
        _candZ[candCount] = pt.z + rnz * halfBack;
        _candDepth[candCount] = depth;
        candCount++;
      }
    }

    if (candCount > 0) {
      const redCount = reduceCandidatesTo4(candCount, bestAx, bestAy, bestAz);
      for (let i = 0; i < redCount; i++) {
        const ci = _redIndices[i];
        writeContactPoint(slot, i, _candX[ci], _candY[ci], _candZ[ci], _candDepth[ci], bodyA, bodyB);
      }
    } else {
      writeContactPoint(
        slot, 0,
        (cA.cx + cB.cx) * 0.5, (cA.cy + cB.cy) * 0.5, (cA.cz + cB.cz) * 0.5,
        minOverlap, bodyA, bodyB
      );
    }
  }

  return slot.manifold;
}

/**
 * Sphere vs Sphere collision (Zero-GC pooled!).
 */
function collideSphereSphere(
  bodyA: RigidBody,
  colA: ColliderInstance,
  tfA: WorldTransform,
  bodyB: RigidBody,
  colB: ColliderInstance,
  tfB: WorldTransform,
  pairId?: number
): ContactManifold | null {
  const rA = (colA.shape as SphereShape).radius;
  const rB = (colB.shape as SphereShape).radius;
  const dx = tfB.position.x - tfA.position.x;
  const dy = tfB.position.y - tfA.position.y;
  const dz = tfB.position.z - tfA.position.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  const rSum = rA + rB;
  if (distSq >= rSum * rSum) return null;

  const dist = Math.sqrt(distSq);
  const nx = dist > 1e-8 ? dx / dist : 0;
  const ny = dist > 1e-8 ? dy / dist : 1;
  const nz = dist > 1e-8 ? dz / dist : 0;
  const depth = rSum - dist;
  const offset = rA - depth * 0.5;
  const slot = acquireManifoldSlot(bodyA, colA, bodyB, colB, nx, ny, nz, pairId);
  writeContactPoint(
    slot, 0,
    tfA.position.x + nx * offset, tfA.position.y + ny * offset, tfA.position.z + nz * offset,
    depth, bodyA, bodyB
  );
  return slot.manifold;
}

/**
 * Sphere vs ConvexPolyhedron collision with O(1) Sphere-Box fast path (Zero-GC pooled!).
 */
function collideSpherePoly(
  bodySphere: RigidBody,
  colSphere: ColliderInstance,
  tfSphere: WorldTransform,
  bodyPoly: RigidBody,
  colPoly: ColliderInstance,
  tfPoly: WorldTransform,
  flipNormal: boolean,
  speculativeDt = 0,
  pairId?: number
): ContactManifold | null {
  const sphere = colSphere.shape as SphereShape;
  const poly = colPoly.shape as ConvexPolyhedronShape;

  let specMargin = 0;
  if (speculativeDt > 0) {
    const rvx = bodySphere.linearVelocity.x - bodyPoly.linearVelocity.x;
    const rvy = bodySphere.linearVelocity.y - bodyPoly.linearVelocity.y;
    const rvz = bodySphere.linearVelocity.z - bodyPoly.linearVelocity.z;
    const relSpeedSq = rvx * rvx + rvy * rvy + rvz * rvz;
    if (relSpeedSq > 25.0) {
      const s = Math.sqrt(relSpeedSq) * speculativeDt * 1.1;
      specMargin = s < 0.25 ? s : 0.25;
    }
  }
  const effectiveRadius = sphere.radius + specMargin;

  // Transform sphere center into poly local space inline (ZERO allocations!)
  const dx = tfSphere.position.x - tfPoly.position.x;
  const dy = tfSphere.position.y - tfPoly.position.y;
  const dz = tfSphere.position.z - tfPoly.position.z;
  const q = tfPoly.orientation;
  const cqx = -q.x, cqy = -q.y, cqz = -q.z, qw = q.w;
  const utx = 2 * (cqy * dz - cqz * dy);
  const uty = 2 * (cqz * dx - cqx * dz);
  const utz = 2 * (cqx * dy - cqy * dx);
  const lcx = dx + qw * utx + (cqy * utz - cqz * uty);
  const lcy = dy + qw * uty + (cqz * utx - cqx * utz);
  const lcz = dz + qw * utz + (cqx * uty - cqy * utx);

  let clx: number, cly: number, clz: number;
  let nlx = 0, nly = 1, nlz = 0;
  let depth = 0;

  if (poly.subType === 'box' && poly.meta.hx !== undefined && poly.meta.hy !== undefined && poly.meta.hz !== undefined) {
    // O(1) Sphere vs Box exact closest point!
    const hx = poly.meta.hx, hy = poly.meta.hy, hz = poly.meta.hz;
    if (Math.abs(lcx) > hx + effectiveRadius || Math.abs(lcy) > hy + effectiveRadius || Math.abs(lcz) > hz + effectiveRadius) {
      return null;
    }
    clx = lcx < -hx ? -hx : (lcx > hx ? hx : lcx);
    cly = lcy < -hy ? -hy : (lcy > hy ? hy : lcy);
    clz = lcz < -hz ? -hz : (lcz > hz ? hz : lcz);

    const diffX = lcx - clx, diffY = lcy - cly, diffZ = lcz - clz;
    const distSq = diffX * diffX + diffY * diffY + diffZ * diffZ;
    if (distSq > effectiveRadius * effectiveRadius) return null;

    if (distSq > 1e-12) {
      const dist = Math.sqrt(distSq);
      nlx = diffX / dist; nly = diffY / dist; nlz = diffZ / dist;
      depth = sphere.radius - dist;
    } else {
      // Sphere center inside box: push out along nearest face
      const px = hx - Math.abs(lcx);
      const py = hy - Math.abs(lcy);
      const pz = hz - Math.abs(lcz);
      if (px <= py && px <= pz) {
        nlx = lcx >= 0 ? 1 : -1; nly = 0; nlz = 0;
        clx = nlx * hx;
        depth = sphere.radius + px;
      } else if (py <= pz) {
        nlx = 0; nly = lcy >= 0 ? 1 : -1; nlz = 0;
        cly = nly * hy;
        depth = sphere.radius + py;
      } else {
        nlx = 0; nly = 0; nlz = lcz >= 0 ? 1 : -1;
        clz = nlz * hz;
        depth = sphere.radius + pz;
      }
    }
  } else {
    let maxDist = -Infinity;
    let bestFaceIdx = 0;
    const faces = poly.faces;
    const verts = poly.vertices;
    for (let i = 0; i < faces.length; i++) {
      const face = faces[i];
      const v0 = verts[face.indices[0]];
      const fn = face.normal;
      const dist = (lcx - v0.x) * fn.x + (lcy - v0.y) * fn.y + (lcz - v0.z) * fn.z;
      if (dist > effectiveRadius) return null;
      if (dist > maxDist) { maxDist = dist; bestFaceIdx = i; }
    }

    const fn = faces[bestFaceIdx].normal;
    const clampedDist = maxDist > 0 ? maxDist : 0;
    clx = lcx - fn.x * clampedDist;
    cly = lcy - fn.y * clampedDist;
    clz = lcz - fn.z * clampedDist;

    const diffX = lcx - clx, diffY = lcy - cly, diffZ = lcz - clz;
    const distSq = diffX * diffX + diffY * diffY + diffZ * diffZ;
    if (distSq > effectiveRadius * effectiveRadius) return null;

    if (distSq > 1e-12) {
      const dist = Math.sqrt(distSq);
      nlx = diffX / dist; nly = diffY / dist; nlz = diffZ / dist;
      depth = sphere.radius - dist;
    } else {
      nlx = fn.x; nly = fn.y; nlz = fn.z;
      depth = sphere.radius - maxDist;
    }
  }

  // Rotate normal & contact point back to world space inline
  const qx = q.x, qy = q.y, qz = q.z;
  const ntx = 2 * (qy * nlz - qz * nly);
  const nty = 2 * (qz * nlx - qx * nlz);
  const ntz = 2 * (qx * nly - qy * nlx);
  let wnx = nlx + qw * ntx + (qy * ntz - qz * nty);
  let wny = nly + qw * nty + (qz * ntx - qx * ntz);
  let wnz = nlz + qw * ntz + (qx * nty - qy * ntx);
  const wnInv = 1.0 / (Math.sqrt(wnx * wnx + wny * wny + wnz * wnz) || 1);
  wnx *= wnInv; wny *= wnInv; wnz *= wnInv;

  const ctx = 2 * (qy * clz - qz * cly);
  const cty = 2 * (qz * clx - qx * clz);
  const ctz = 2 * (qx * cly - qy * clx);
  const cwx = tfPoly.position.x + clx + qw * ctx + (qy * ctz - qz * cty);
  const cwy = tfPoly.position.y + cly + qw * cty + (qz * ctx - qx * ctz);
  const cwz = tfPoly.position.z + clz + qw * ctz + (qx * cty - qy * ctx);

  const bodyA = flipNormal ? bodyPoly : bodySphere;
  const bodyB = flipNormal ? bodySphere : bodyPoly;
  const colA = flipNormal ? colPoly : colSphere;
  const colB = flipNormal ? colSphere : colPoly;
  const nx = flipNormal ? wnx : -wnx;
  const ny = flipNormal ? wny : -wny;
  const nz = flipNormal ? wnz : -wnz;

  const slot = acquireManifoldSlot(bodyA, colA, bodyB, colB, nx, ny, nz, pairId);
  writeContactPoint(slot, 0, cwx, cwy, cwz, depth, bodyA, bodyB);
  return slot.manifold;
}

/**
 * Dispatcher for narrow-phase 3D collision detection between any two colliders.
 */
export function detectCollision(
  bodyA: RigidBody,
  colA: ColliderInstance,
  tfA: WorldTransform,
  bodyB: RigidBody,
  colB: ColliderInstance,
  tfB: WorldTransform,
  speculativeDt = 0,
  cacheA?: SATPolyCache,
  cacheB?: SATPolyCache,
  stampA = -1,
  stampB = -1,
  pairId?: number
): ContactManifold | null {
  if (colA.shape.kind === 'polyhedron' && colB.shape.kind === 'polyhedron') {
    return collidePolyPoly(bodyA, colA, tfA, bodyB, colB, tfB, speculativeDt, cacheA, cacheB, stampA, stampB, pairId);
  }
  if (colA.shape.kind === 'sphere' && colB.shape.kind === 'sphere') {
    return collideSphereSphere(bodyA, colA, tfA, bodyB, colB, tfB, pairId);
  }
  if (colA.shape.kind === 'sphere' && colB.shape.kind === 'polyhedron') {
    return collideSpherePoly(bodyA, colA, tfA, bodyB, colB, tfB, false, speculativeDt, pairId);
  }
  if (colA.shape.kind === 'polyhedron' && colB.shape.kind === 'sphere') {
    return collideSpherePoly(bodyB, colB, tfB, bodyA, colA, tfA, true, speculativeDt, pairId);
  }
  return null;
}
