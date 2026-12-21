import { Vec3 } from '../math/Vec3';
import {
  ColliderInstance,
  ConvexPolyhedronShape,
  SphereShape,
} from '../core/Shape';
import { RigidBody } from '../core/RigidBody';
import { ContactManifold, ContactPoint, WorldTransform } from './Contact';

interface WorldPoly {
  shape: ConvexPolyhedronShape;
  worldVertices: Vec3[];
  worldFaceNormals: Vec3[];
  worldEdgeDirs: Vec3[];
  center: Vec3;
}

function buildWorldPoly(shape: ConvexPolyhedronShape, tf: WorldTransform): WorldPoly {
  const worldVertices = shape.vertices.map((v) =>
    tf.orientation.rotateVec3(v).add(tf.position)
  );
  const worldFaceNormals = shape.faces.map((f) =>
    tf.orientation.rotateVec3(f.normal).normalize()
  );
  const worldEdgeDirs = shape.uniqueEdgeDirs.map((d) =>
    tf.orientation.rotateVec3(d).normalize()
  );
  return {
    shape,
    worldVertices,
    worldFaceNormals,
    worldEdgeDirs,
    center: tf.position,
  };
}

function projectPoly(poly: WorldPoly, axis: Vec3): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const v of poly.worldVertices) {
    const p = v.dot(axis);
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return { min, max };
}

/**
 * Clips a polygon against a plane: keep points where dot(planeNormal, p - planePoint) <= 0
 * (Sutherland-Hodgman polygon clipping).
 */
function clipPolygonAgainstPlane(
  polygon: Vec3[],
  planePoint: Vec3,
  planeNormal: Vec3
): Vec3[] {
  if (polygon.length === 0) return [];
  const out: Vec3[] = [];
  const n = polygon.length;

  let prev = polygon[n - 1];
  let prevDist = prev.sub(planePoint).dot(planeNormal);

  for (let i = 0; i < n; i++) {
    const curr = polygon[i];
    const currDist = curr.sub(planePoint).dot(planeNormal);

    const prevInside = prevDist <= 1e-6;
    const currInside = currDist <= 1e-6;

    if (currInside) {
      if (!prevInside) {
        const denom = prevDist - currDist;
        const t = Math.abs(denom) > 1e-10 ? prevDist / denom : 0;
        out.push(prev.add(curr.sub(prev).scale(t)));
      }
      out.push(curr);
    } else if (prevInside) {
      const denom = prevDist - currDist;
      const t = Math.abs(denom) > 1e-10 ? prevDist / denom : 0;
      out.push(prev.add(curr.sub(prev).scale(t)));
    }

    prev = curr;
    prevDist = currDist;
  }

  return out;
}

/**
 * Reduces a contact point array to at most 4 well-spread points (Dirk Gregorius / Bullet algorithm).
 */
function reduceManifoldPoints(
  candidates: { pos: Vec3; depth: number }[],
  normal: Vec3
): { pos: Vec3; depth: number }[] {
  if (candidates.length <= 4) return candidates;

  // 1. Deepest point
  let idx0 = 0;
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i].depth > candidates[idx0].depth) idx0 = i;
  }
  const p0 = candidates[idx0];

  // 2. Furthest from p0
  let idx1 = idx0;
  let maxDistSq = -1;
  for (let i = 0; i < candidates.length; i++) {
    const d = candidates[i].pos.distanceToSq(p0.pos);
    if (d > maxDistSq) {
      maxDistSq = d;
      idx1 = i;
    }
  }
  const p1 = candidates[idx1];

  // 3. Largest signed triangle area with (p0, p1)
  let idx2 = idx0;
  let maxArea = -1;
  const e01 = p1.pos.sub(p0.pos);
  for (let i = 0; i < candidates.length; i++) {
    const area = Math.abs(e01.cross(candidates[i].pos.sub(p0.pos)).dot(normal));
    if (area > maxArea) {
      maxArea = area;
      idx2 = i;
    }
  }
  const p2 = candidates[idx2];

  // 4. Largest area on opposite side of triangle edges
  let idx3 = idx0;
  let maxQuadArea = -1;
  for (let i = 0; i < candidates.length; i++) {
    if (i === idx0 || i === idx1 || i === idx2) continue;
    const p = candidates[i].pos;
    const a1 = Math.abs(p1.pos.sub(p0.pos).cross(p.sub(p0.pos)).dot(normal));
    const a2 = Math.abs(p2.pos.sub(p1.pos).cross(p.sub(p1.pos)).dot(normal));
    const a3 = Math.abs(p0.pos.sub(p2.pos).cross(p.sub(p2.pos)).dot(normal));
    const score = Math.min(a1, a2, a3) + a1 + a2 + a3;
    if (score > maxQuadArea) {
      maxQuadArea = score;
      idx3 = i;
    }
  }

  const chosen = [idx0, idx1, idx2, idx3];
  const unique = Array.from(new Set(chosen));
  return unique.map((idx) => candidates[idx]);
}

/**
 * Computes closest points between two 3D line segments (P1-Q1) and (P2-Q2).
 */
function closestPointsSegments(
  p1: Vec3, q1: Vec3,
  p2: Vec3, q2: Vec3
): { c1: Vec3; c2: Vec3 } {
  const d1 = q1.sub(p1);
  const d2 = q2.sub(p2);
  const r = p1.sub(p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);

  let s = 0;
  let t = 0;

  if (a <= 1e-10 && e <= 1e-10) {
    return { c1: p1.clone(), c2: p2.clone() };
  }
  if (a <= 1e-10) {
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1.dot(r);
    if (e <= 1e-10) {
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = Math.max(0, Math.min(1, (b * f - c * e) / denom));
      } else {
        s = 0;
      }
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

  return {
    c1: p1.addScaled(d1, s),
    c2: p2.addScaled(d2, t),
  };
}

function findSupportEdge(poly: WorldPoly, dir: Vec3, edgeDirTarget: Vec3): [Vec3, Vec3] {
  let bestScore = -Infinity;
  let bestA = poly.worldVertices[0];
  let bestB = poly.worldVertices[1];

  for (const e of poly.shape.edges) {
    const va = poly.worldVertices[e.a];
    const vb = poly.worldVertices[e.b];
    const ed = vb.sub(va).normalize();
    if (Math.abs(ed.dot(edgeDirTarget)) < 0.96) continue;
    const mid = va.add(vb).scale(0.5);
    const score = mid.dot(dir);
    if (score > bestScore) {
      bestScore = score;
      bestA = va;
      bestB = vb;
    }
  }
  return [bestA, bestB];
}

function makeContactPoint(
  pos: Vec3,
  depth: number,
  bodyA: RigidBody,
  bodyB: RigidBody
): ContactPoint {
  return {
    position: pos,
    localA: bodyA.worldToLocalPoint(pos),
    localB: bodyB.worldToLocalPoint(pos),
    penetration: depth,
    normalImpulse: 0,
    tangentImpulse1: 0,
    tangentImpulse2: 0,
  };
}

/**
 * Polyhedron vs Polyhedron collision using 3D SAT + Sutherland-Hodgman Contact Manifold Clipping.
 */
function collidePolyPoly(
  bodyA: RigidBody,
  colA: ColliderInstance,
  tfA: WorldTransform,
  bodyB: RigidBody,
  colB: ColliderInstance,
  tfB: WorldTransform,
  speculativeDt = 0
): ContactManifold | null {
  const polyA = buildWorldPoly(colA.shape as ConvexPolyhedronShape, tfA);
  const polyB = buildWorldPoly(colB.shape as ConvexPolyhedronShape, tfB);

  let minOverlap = Infinity;
  let bestAxis = Vec3.unitY();
  let bestType: 'faceA' | 'faceB' | 'edge' = 'faceA';
  let bestFaceIdx = 0;
  let bestEdgeDirA = Vec3.unitX();
  let bestEdgeDirB = Vec3.unitY();

  const centerDelta = polyB.center.sub(polyA.center);
  // Speculative contact margin:
  // 1) Articulated combat weapons always get 0.08m speculative margin
  // 2) Any fast-closing dynamic pair (> 5 m/s) gets velocity-proportional speculative margin (anti-tunneling CCD!)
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
    const relSpeed = Math.hypot(rvx, rvy, rvz);
    if (relSpeed > 5.0) {
      dynSpec = Math.min(0.35, relSpeed * speculativeDt * 1.15);
    }
  }
  const specMargin = Math.max(isWeaponPair ? 0.08 : 0, dynSpec);

  // 1. Test Face Normals of A
  for (let i = 0; i < polyA.worldFaceNormals.length; i++) {
    const axis = polyA.worldFaceNormals[i];
    const pA = projectPoly(polyA, axis);
    const pB = projectPoly(polyB, axis);
    const overlap = Math.min(pA.max, pB.max) - Math.max(pA.min, pB.min);
    if (overlap <= -specMargin) return null;

    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxis = axis.dot(centerDelta) >= 0 ? axis : axis.negate();
      bestType = 'faceA';
      bestFaceIdx = i;
    }
  }

  // 2. Test Face Normals of B
  for (let i = 0; i < polyB.worldFaceNormals.length; i++) {
    const axis = polyB.worldFaceNormals[i];
    const pA = projectPoly(polyA, axis);
    const pB = projectPoly(polyB, axis);
    const overlap = Math.min(pA.max, pB.max) - Math.max(pA.min, pB.min);
    if (overlap <= -specMargin) return null;

    // Slight hysteresis favoring faceA over faceB for stability
    if (overlap < minOverlap * 0.999) {
      minOverlap = overlap;
      bestAxis = axis.dot(centerDelta) >= 0 ? axis : axis.negate();
      bestType = 'faceB';
      bestFaceIdx = i;
    }
  }

  // 3. Test Edge-Edge Cross Products (with slight bias favoring face contacts)
  const edgeBias = 0.96;
  for (const ea of polyA.worldEdgeDirs) {
    for (const eb of polyB.worldEdgeDirs) {
      const cross = ea.cross(eb);
      const lenSq = cross.lengthSq();
      if (lenSq < 1e-6) continue; // parallel edges
      const axis = cross.scale(1 / Math.sqrt(lenSq));

      const pA = projectPoly(polyA, axis);
      const pB = projectPoly(polyB, axis);
      const overlap = Math.min(pA.max, pB.max) - Math.max(pA.min, pB.min);
      if (overlap <= -specMargin) return null;

      if (overlap < minOverlap * edgeBias) {
        minOverlap = overlap;
        bestAxis = axis.dot(centerDelta) >= 0 ? axis : axis.negate();
        bestType = 'edge';
        bestEdgeDirA = ea;
        bestEdgeDirB = eb;
      }
    }
  }

  // Build Contact Points
  const points: ContactPoint[] = [];

  if (minOverlap <= 0) {
    // Speculative near-contact (negative penetration = exact separating gap):
    // Find the closest approaching vertex on the incident body so the velocity solver stops it right at surface!
    let bestPt = polyB.worldVertices[0];
    if (bestType === 'faceB') {
      let maxD = -Infinity;
      for (const v of polyA.worldVertices) {
        const d = v.dot(bestAxis);
        if (d > maxD) { maxD = d; bestPt = v; }
      }
    } else {
      let minD = Infinity;
      for (const v of polyB.worldVertices) {
        const d = v.dot(bestAxis);
        if (d < minD) { minD = d; bestPt = v; }
      }
    }
    points.push(makeContactPoint(bestPt, minOverlap, bodyA, bodyB));
  } else if (bestType === 'edge') {
    const [a1, a2] = findSupportEdge(polyA, bestAxis, bestEdgeDirA);
    const [b1, b2] = findSupportEdge(polyB, bestAxis.negate(), bestEdgeDirB);
    const { c1, c2 } = closestPointsSegments(a1, a2, b1, b2);
    const mid = c1.add(c2).scale(0.5);
    points.push(makeContactPoint(mid, minOverlap, bodyA, bodyB));
  } else {
    // Reference vs Incident Face Clipping
    const isA = bestType === 'faceA';
    const refPoly = isA ? polyA : polyB;
    const incPoly = isA ? polyB : polyA;
    // Reference face outward normal should point toward incident body
    let refFaceIdx = bestFaceIdx;
    const refDir = isA ? bestAxis : bestAxis.negate();

    // Ensure refFace is actually the face aligned with refDir
    let maxRefDot = -Infinity;
    for (let i = 0; i < refPoly.worldFaceNormals.length; i++) {
      const d = refPoly.worldFaceNormals[i].dot(refDir);
      if (d > maxRefDot) {
        maxRefDot = d;
        refFaceIdx = i;
      }
    }

    const refFace = refPoly.shape.faces[refFaceIdx];
    const refNormal = refPoly.worldFaceNormals[refFaceIdx];
    const refVerts = refFace.indices.map((idx) => refPoly.worldVertices[idx]);
    const refPlanePoint = refVerts[0];

    // Find incident face on incPoly most anti-parallel to refNormal
    let incFaceIdx = 0;
    let minDot = Infinity;
    for (let i = 0; i < incPoly.worldFaceNormals.length; i++) {
      const d = incPoly.worldFaceNormals[i].dot(refNormal);
      if (d < minDot) {
        minDot = d;
        incFaceIdx = i;
      }
    }

    let clipped = incPoly.shape.faces[incFaceIdx].indices.map(
      (idx) => incPoly.worldVertices[idx]
    );

    // Clip incident polygon against all side planes of the reference face
    const rvCount = refVerts.length;
    for (let i = 0; i < rvCount; i++) {
      const v0 = refVerts[i];
      const v1 = refVerts[(i + 1) % rvCount];
      const edge = v1.sub(v0);
      // Outward side plane normal = edge x refNormal
      const sideNormal = edge.cross(refNormal).normalize();
      if (sideNormal.lengthSq() > 1e-8) {
        clipped = clipPolygonAgainstPlane(clipped, v0, sideNormal);
        if (clipped.length === 0) break;
      }
    }

    // Keep clipped points behind/below the reference face plane
    const candidates: { pos: Vec3; depth: number }[] = [];
    for (const pt of clipped) {
      const signedDist = pt.sub(refPlanePoint).dot(refNormal);
      if (signedDist <= 0.005) {
        const depth = Math.max(0.0005, -signedDist);
        // Project onto reference face midpoint for clean contact placement
        const contactPos = pt.addScaled(refNormal, -signedDist * 0.5);
        candidates.push({ pos: contactPos, depth });
      }
    }

    const reduced = reduceManifoldPoints(candidates, bestAxis);
    for (const c of reduced) {
      points.push(makeContactPoint(c.pos, c.depth, bodyA, bodyB));
    }

    // Fallback if numerical precision clipped all vertices
    if (points.length === 0) {
      const fallbackPos = polyA.center.add(polyB.center).scale(0.5);
      points.push(makeContactPoint(fallbackPos, minOverlap, bodyA, bodyB));
    }
  }

  return {
    key: `${bodyA.id}|${colA.id}::${bodyB.id}|${colB.id}`,
    bodyA,
    bodyB,
    colliderA: colA,
    colliderB: colB,
    normal: bestAxis.normalize(),
    friction: Math.sqrt(colA.friction * colB.friction),
    restitution: Math.max(colA.restitution, colB.restitution),
    points,
  };
}

/**
 * Sphere vs Sphere collision.
 */
function collideSphereSphere(
  bodyA: RigidBody,
  colA: ColliderInstance,
  tfA: WorldTransform,
  bodyB: RigidBody,
  colB: ColliderInstance,
  tfB: WorldTransform
): ContactManifold | null {
  const rA = (colA.shape as SphereShape).radius;
  const rB = (colB.shape as SphereShape).radius;
  const delta = tfB.position.sub(tfA.position);
  const distSq = delta.lengthSq();
  const rSum = rA + rB;
  if (distSq >= rSum * rSum) return null;

  const dist = Math.sqrt(distSq);
  const normal = dist > 1e-8 ? delta.scale(1 / dist) : Vec3.unitY();
  const depth = rSum - dist;
  const pos = tfA.position.addScaled(normal, rA - depth * 0.5);

  return {
    key: `${bodyA.id}|${colA.id}::${bodyB.id}|${colB.id}`,
    bodyA,
    bodyB,
    colliderA: colA,
    colliderB: colB,
    normal,
    friction: Math.sqrt(colA.friction * colB.friction),
    restitution: Math.max(colA.restitution, colB.restitution),
    points: [makeContactPoint(pos, depth, bodyA, bodyB)],
  };
}

/**
 * Sphere vs ConvexPolyhedron collision using closest-point on convex face planes.
 */
function collideSpherePoly(
  bodySphere: RigidBody,
  colSphere: ColliderInstance,
  tfSphere: WorldTransform,
  bodyPoly: RigidBody,
  colPoly: ColliderInstance,
  tfPoly: WorldTransform,
  flipNormal: boolean,
  speculativeDt = 0
): ContactManifold | null {
  const sphere = colSphere.shape as SphereShape;
  const poly = colPoly.shape as ConvexPolyhedronShape;

  // Dynamic velocity-scaled speculative margin for fast spheres (prevents floor/wall tunneling)
  let specMargin = 0;
  if (speculativeDt > 0) {
    const relSpeed = Math.hypot(
      bodySphere.linearVelocity.x - bodyPoly.linearVelocity.x,
      bodySphere.linearVelocity.y - bodyPoly.linearVelocity.y,
      bodySphere.linearVelocity.z - bodyPoly.linearVelocity.z
    );
    if (relSpeed > 5.0) {
      specMargin = Math.min(0.25, relSpeed * speculativeDt * 1.1);
    }
  }
  const effectiveRadius = sphere.radius + specMargin;

  // Transform sphere center into poly local space
  const localCenter = tfPoly.orientation.unrotateVec3(
    tfSphere.position.sub(tfPoly.position)
  );

  // Find closest point on/inside polyhedron by projecting onto faces
  let maxDist = -Infinity;
  let bestFaceIdx = 0;

  for (let i = 0; i < poly.faces.length; i++) {
    const face = poly.faces[i];
    const v0 = poly.vertices[face.indices[0]];
    const dist = localCenter.sub(v0).dot(face.normal);
    if (dist > effectiveRadius) return null; // separated!
    if (dist > maxDist) {
      maxDist = dist;
      bestFaceIdx = i;
    }
  }

  // Clamp closest point for box or project onto best face
  let closestLocal: Vec3;
  if (poly.subType === 'box' && poly.meta.hx && poly.meta.hy && poly.meta.hz) {
    const { hx, hy, hz } = poly.meta;
    closestLocal = new Vec3(
      Math.max(-hx, Math.min(hx, localCenter.x)),
      Math.max(-hy, Math.min(hy, localCenter.y)),
      Math.max(-hz, Math.min(hz, localCenter.z))
    );
  } else {
    const face = poly.faces[bestFaceIdx];
    const clampedDist = Math.max(0, maxDist);
    closestLocal = localCenter.addScaled(face.normal, -clampedDist);
  }

  const diffLocal = localCenter.sub(closestLocal);
  const distSq = diffLocal.lengthSq();
  if (distSq > effectiveRadius * effectiveRadius) return null;

  const dist = Math.sqrt(distSq);
  let normalLocal: Vec3;
  let depth: number;

  if (dist > 1e-6) {
    // Points from poly to sphere
    normalLocal = diffLocal.scale(1 / dist);
    depth = sphere.radius - dist;
  } else {
    normalLocal = poly.faces[bestFaceIdx].normal;
    depth = sphere.radius - maxDist;
  }

  const normalWorldFromPolyToSphere = tfPoly.orientation.rotateVec3(normalLocal).normalize();
  const contactWorld = tfPoly.orientation.rotateVec3(closestLocal).add(tfPoly.position);

  // Manifold normal must point from bodyA to bodyB
  const bodyA = flipNormal ? bodyPoly : bodySphere;
  const bodyB = flipNormal ? bodySphere : bodyPoly;
  const colA = flipNormal ? colPoly : colSphere;
  const colB = flipNormal ? colSphere : colPoly;
  const normal = flipNormal
    ? normalWorldFromPolyToSphere
    : normalWorldFromPolyToSphere.negate();

  return {
    key: `${bodyA.id}|${colA.id}::${bodyB.id}|${colB.id}`,
    bodyA,
    bodyB,
    colliderA: colA,
    colliderB: colB,
    normal,
    friction: Math.sqrt(colA.friction * colB.friction),
    restitution: Math.max(colA.restitution, colB.restitution),
    points: [makeContactPoint(contactWorld, depth, bodyA, bodyB)],
  };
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
  speculativeDt = 0
): ContactManifold | null {
  if (colA.shape.kind === 'polyhedron' && colB.shape.kind === 'polyhedron') {
    return collidePolyPoly(bodyA, colA, tfA, bodyB, colB, tfB, speculativeDt);
  }
  if (colA.shape.kind === 'sphere' && colB.shape.kind === 'sphere') {
    return collideSphereSphere(bodyA, colA, tfA, bodyB, colB, tfB);
  }
  if (colA.shape.kind === 'sphere' && colB.shape.kind === 'polyhedron') {
    return collideSpherePoly(bodyA, colA, tfA, bodyB, colB, tfB, false, speculativeDt);
  }
  if (colA.shape.kind === 'polyhedron' && colB.shape.kind === 'sphere') {
    return collideSpherePoly(bodyB, colB, tfB, bodyA, colA, tfA, true, speculativeDt);
  }
  return null;
}
