import { Vec3 } from '../math/Vec3';
import { Mat3 } from '../math/Mat3';
import { Quat } from '../math/Quat';

export interface PolyFace {
  /** Vertex indices in CCW order when viewed from outside */
  indices: number[];
  /** Outward unit normal */
  normal: Vec3;
}

export interface PolyEdge {
  a: number;
  b: number;
}

export interface ConvexPolyhedronShape {
  kind: 'polyhedron';
  subType: 'box' | 'wedge' | 'cylinder';
  vertices: Vec3[];
  faces: PolyFace[];
  edges: PolyEdge[];
  /** Unique edge direction unit vectors for SAT cross-product tests */
  uniqueEdgeDirs: Vec3[];
  /** Dimensions metadata for visual sync & inertia */
  meta: {
    hx?: number;
    hy?: number;
    hz?: number;
    radius?: number;
    halfHeight?: number;
    axis?: 'x' | 'y' | 'z';
  };
}

export interface SphereShape {
  kind: 'sphere';
  radius: number;
}

export type PhysicsShape = ConvexPolyhedronShape | SphereShape;

export interface ColliderInstance {
  id: string;
  shape: PhysicsShape;
  /** Local offset relative to RigidBody origin */
  localPosition: Vec3;
  /** Local rotation relative to RigidBody orientation */
  localOrientation: Quat;
  /** Mass of this collider part in kg */
  mass: number;
  friction: number;
  restitution: number;
  /** Visual / Gameplay tag (e.g., 'chassis', 'wedge', 'spinner', 'wheel') */
  tag?: string;
  color?: string;
}

/**
 * Helper to deduplicate parallel edge directions so SAT cross-product checks stay fast.
 */
function extractUniqueEdgeDirs(vertices: Vec3[], edges: PolyEdge[]): Vec3[] {
  const dirs: Vec3[] = [];
  for (const e of edges) {
    const d = vertices[e.b].sub(vertices[e.a]).normalize();
    if (d.lengthSq() < 1e-8) continue;
    let exists = false;
    for (const existing of dirs) {
      if (Math.abs(existing.dot(d)) > 0.999) {
        exists = true;
        break;
      }
    }
    if (!exists) dirs.push(d);
  }
  return dirs;
}

/**
 * Creates a Box (OBB) polyhedron with half-extents (hx, hy, hz).
 */
export function createBoxShape(hx: number, hy: number, hz: number): ConvexPolyhedronShape {
  const vertices = [
    new Vec3(-hx, -hy, -hz), // 0
    new Vec3( hx, -hy, -hz), // 1
    new Vec3( hx,  hy, -hz), // 2
    new Vec3(-hx,  hy, -hz), // 3
    new Vec3(-hx, -hy,  hz), // 4
    new Vec3( hx, -hy,  hz), // 5
    new Vec3( hx,  hy,  hz), // 6
    new Vec3(-hx,  hy,  hz), // 7
  ];

  // CCW outward faces
  const faces: PolyFace[] = [
    { indices: [0, 3, 2, 1], normal: new Vec3(0, 0, -1) }, // -Z front
    { indices: [4, 5, 6, 7], normal: new Vec3(0, 0,  1) }, // +Z back
    { indices: [0, 1, 5, 4], normal: new Vec3(0, -1, 0) }, // -Y bottom
    { indices: [3, 7, 6, 2], normal: new Vec3(0,  1, 0) }, // +Y top
    { indices: [0, 4, 7, 3], normal: new Vec3(-1, 0, 0) }, // -X left
    { indices: [1, 2, 6, 5], normal: new Vec3( 1, 0, 0) }, // +X right
  ];

  const edges: PolyEdge[] = [
    { a: 0, b: 1 }, { a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 0 },
    { a: 4, b: 5 }, { a: 5, b: 6 }, { a: 6, b: 7 }, { a: 7, b: 4 },
    { a: 0, b: 4 }, { a: 1, b: 5 }, { a: 2, b: 6 }, { a: 3, b: 7 },
  ];

  return {
    kind: 'polyhedron',
    subType: 'box',
    vertices,
    faces,
    edges,
    uniqueEdgeDirs: [Vec3.unitX(), Vec3.unitY(), Vec3.unitZ()],
    meta: { hx, hy, hz },
  };
}

/**
 * Creates a BattleBot Combat Wedge (triangular prism).
 * Front tip (-Z) meets the ground at y = -hy; back (+Z) rises to y = +hy.
 * Perfect for physically scooping underneath opponent robots!
 */
export function createWedgeShape(hx: number, hy: number, hz: number): ConvexPolyhedronShape {
  const vertices = [
    new Vec3(-hx, -hy, -hz), // 0: front-left bottom sharp edge
    new Vec3( hx, -hy, -hz), // 1: front-right bottom sharp edge
    new Vec3(-hx, -hy,  hz), // 2: rear-left bottom
    new Vec3( hx, -hy,  hz), // 3: rear-right bottom
    new Vec3(-hx,  hy,  hz), // 4: rear-left top
    new Vec3( hx,  hy,  hz), // 5: rear-right top
  ];

  // Slope normal: cross((1->0), (1->5)) -> pointing upward and forward (-Z, +Y)
  const slopeNormal = new Vec3(0, 2 * hz, -2 * hy).normalize();

  const faces: PolyFace[] = [
    { indices: [0, 1, 3, 2], normal: new Vec3(0, -1, 0) }, // Bottom (-Y)
    { indices: [2, 3, 5, 4], normal: new Vec3(0, 0,  1) }, // Rear vertical (+Z)
    { indices: [0, 4, 5, 1], normal: slopeNormal },        // Front sloped ramp!
    { indices: [0, 2, 4],    normal: new Vec3(-1, 0, 0) }, // Left triangle (-X)
    { indices: [1, 5, 3],    normal: new Vec3( 1, 0, 0) }, // Right triangle (+X)
  ];

  const edges: PolyEdge[] = [
    { a: 0, b: 1 }, { a: 2, b: 3 }, { a: 4, b: 5 },
    { a: 0, b: 2 }, { a: 1, b: 3 },
    { a: 2, b: 4 }, { a: 3, b: 5 },
    { a: 0, b: 4 }, { a: 1, b: 5 },
  ];

  return {
    kind: 'polyhedron',
    subType: 'wedge',
    vertices,
    faces,
    edges,
    uniqueEdgeDirs: extractUniqueEdgeDirs(vertices, edges),
    meta: { hx, hy, hz },
  };
}

/**
 * Creates a convex polygonal prism approximating a Cylinder (for Wheels, Vertical Drums, Saw Discs).
 * Using a convex polyhedron allows exact 3D SAT + Contact Manifold clipping with all shapes!
 */
export function createCylinderShape(
  radius: number,
  halfHeight: number,
  axis: 'x' | 'y' | 'z' = 'y',
  segments = 12
): ConvexPolyhedronShape {
  const vertices: Vec3[] = [];
  const faces: PolyFace[] = [];
  const edges: PolyEdge[] = [];

  const toAxis = (u: number, h: number, v: number): Vec3 => {
    if (axis === 'y') return new Vec3(u, h, v);
    if (axis === 'x') return new Vec3(h, v, u);
    return new Vec3(u, v, h);
  };

  // Bottom ring: 0..segments-1, Top ring: segments..2*segments-1
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a) * radius;
    const s = Math.sin(a) * radius;
    vertices.push(toAxis(c, -halfHeight, s));
  }
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a) * radius;
    const s = Math.sin(a) * radius;
    vertices.push(toAxis(c, halfHeight, s));
  }

  // Bottom cap (CCW looking from outside -axis)
  const botIndices: number[] = [];
  for (let i = 0; i < segments; i++) botIndices.push(i);
  // Check winding against desired normal
  const desiredBotNormal = toAxis(0, -1, 0);
  const e1 = vertices[botIndices[1]].sub(vertices[botIndices[0]]);
  const e2 = vertices[botIndices[2]].sub(vertices[botIndices[0]]);
  if (e1.cross(e2).dot(desiredBotNormal) < 0) botIndices.reverse();
  faces.push({ indices: botIndices, normal: desiredBotNormal });

  // Top cap
  const topIndices: number[] = [];
  for (let i = 0; i < segments; i++) topIndices.push(segments + i);
  const desiredTopNormal = toAxis(0, 1, 0);
  const te1 = vertices[topIndices[1]].sub(vertices[topIndices[0]]);
  const te2 = vertices[topIndices[2]].sub(vertices[topIndices[0]]);
  if (te1.cross(te2).dot(desiredTopNormal) < 0) topIndices.reverse();
  faces.push({ indices: topIndices, normal: desiredTopNormal });

  // Side quads
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    const b0 = i;
    const b1 = next;
    const t0 = segments + i;
    const t1 = segments + next;
    const midAngle = ((i + 0.5) / segments) * Math.PI * 2;
    const sideNormal = toAxis(Math.cos(midAngle), 0, Math.sin(midAngle)).normalize();

    const quad = [b0, b1, t1, t0];
    const qe1 = vertices[quad[1]].sub(vertices[quad[0]]);
    const qe2 = vertices[quad[2]].sub(vertices[quad[0]]);
    if (qe1.cross(qe2).dot(sideNormal) < 0) quad.reverse();

    faces.push({ indices: quad, normal: sideNormal });
    edges.push({ a: b0, b: b1 }, { a: t0, b: t1 }, { a: b0, b: t0 });
  }

  return {
    kind: 'polyhedron',
    subType: 'cylinder',
    vertices,
    faces,
    edges,
    uniqueEdgeDirs: extractUniqueEdgeDirs(vertices, edges),
    meta: { radius, halfHeight, axis },
  };
}

export function createSphereShape(radius: number): SphereShape {
  return { kind: 'sphere', radius };
}

/**
 * Computes analytical local inertia tensor I_cm of a single shape about its center.
 */
export function computeShapeInertia(shape: PhysicsShape, mass: number): Mat3 {
  if (mass <= 0) return Mat3.zero();

  if (shape.kind === 'sphere') {
    const i = 0.4 * mass * shape.radius * shape.radius;
    return Mat3.diagonal(i, i, i);
  }

  if (shape.subType === 'cylinder') {
    const r = shape.meta.radius ?? 0.5;
    const h = (shape.meta.halfHeight ?? 0.5) * 2;
    const iAxis = 0.5 * mass * r * r;
    const iPerp = (mass / 12) * (3 * r * r + h * h);
    if (shape.meta.axis === 'x') return Mat3.diagonal(iAxis, iPerp, iPerp);
    if (shape.meta.axis === 'z') return Mat3.diagonal(iPerp, iPerp, iAxis);
    return Mat3.diagonal(iPerp, iAxis, iPerp);
  }

  // Box or Wedge bounding box approximation (for wedge, scaled slightly denser toward base)
  const w = (shape.meta.hx ?? 0.5) * 2;
  const h = (shape.meta.hy ?? 0.5) * 2;
  const d = (shape.meta.hz ?? 0.5) * 2;
  const factor = shape.subType === 'wedge' ? 1 / 14 : 1 / 12;
  const ix = mass * factor * (h * h + d * d);
  const iy = mass * factor * (w * w + d * d);
  const iz = mass * factor * (w * w + h * h);
  return Mat3.diagonal(ix, iy, iz);
}
