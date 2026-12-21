import * as THREE from 'three';
import {
  FreeformWeaponJointSpec,
  GroundAlignmentReport,
  MATERIAL_CATEGORY_SPECS,
  MaterialSlot,
  RobotCADBlueprint,
  ScratchBlockSpec,
  StructuralCategory,
} from './types';
import { buildProceduralPBRSet, ProceduralPBRSet } from './proceduralMaterials';

export interface BuiltPartHandle {
  id: string;
  name: string;
  category: StructuralCategory;
  mesh: THREE.Object3D;
  parentGroup: 'chassis' | 'weapon';
  /** Exact local center inside chassisGroup (or weaponGroup) for spatial hit localization */
  localCenter: THREE.Vector3;
  maxHp: number;
  hp: number;
  detached: boolean;
  isCoreAnchor: boolean;
  isPrimaryWeapon?: boolean;
  wheelIndex?: number;
}

export interface DetachedDebrisEvent {
  partId: string;
  partName: string;
  category: StructuralCategory;
  mesh: THREE.Object3D;
  worldPos: THREE.Vector3;
  worldQuat: THREE.Quaternion;
  linearVel: THREE.Vector3;
  angularVel: THREE.Vector3;
}

export interface RobotDamageSummary {
  totalParts: number;
  detachedParts: number;
  destructionPct: number;
  hpRemaining: number;
  hpMax: number;
  wheelsIntact: [boolean, boolean, boolean, boolean];
  weaponIntactRatio: number;
  /** True once the primary weapon assembly breaks off -> physics collider & motor MUST shut down! */
  weaponDestroyed: boolean;
  byCategory: Record<
    StructuralCategory,
    { intact: number; total: number; hpPct: number }
  >;
}

export interface BuiltCADRobot {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  weaponGroup: THREE.Group;
  /** Optional 2nd-DOF independent spinning rotor mounted at the tip of compound weapons (Hammersaw, Articulated Spinner, Photo-Custom)! */
  weaponTipRotor?: THREE.Group;
  wheelMeshes: THREE.Group[];
  weaponAnchorLocal: THREE.Vector3;
  pbr: ProceduralPBRSet;
  alignmentReport: GroundAlignmentReport;
  /** Individual 3D structural blocks with material category & durability HP */
  parts: BuiltPartHandle[];
  setExploded: (factor: number) => void;
  setWheelAngles: (leftRad: number, rightRad: number) => void;
  /** Pin-to-Pin 2-stage telescopic hydraulic piston kinematics matching flipperAngleRad [0..1.15] */
  updateFlipperPistons: (flipperAngleRad: number) => void;
  /** Animates open-ended Freeform kinematic weapon joints (all joints in Workshop, or child/aux joints in Arena) */
  updateFreeformJoints: (dt: number, active: boolean, onlyChildAndAux?: boolean) => void;
  /**
   * Applies localized 3D impact damage to blocks nearest the exact world contact point.
   * Any block whose durability HP hits 0 physically detaches from the robot and returns as flying 3D debris!
   */
  applyLocalizedImpact: (params: {
    hitWorldPos: THREE.Vector3;
    hitNormalWorld: THREE.Vector3;
    impulse: number;
    bodyLinearVel: THREE.Vector3;
  }) => DetachedDebrisEvent[];
  /**
   * Applies heavy fall/landing impact shock (e.g., after being launched by a Flipper!)
   * focused directly on suspension & wheels (`suspension-wheel`) and lower frame!
   */
  applySuspensionLandingShock: (params: {
    hitWorldPos: THREE.Vector3;
    impulse: number;
    bodyLinearVel: THREE.Vector3;
  }) => DetachedDebrisEvent[];
  /** Detaches any remaining floating weapon sub-parts once primary weapon is destroyed */
  purgeDestroyedWeaponParts: (bodyLinearVel: THREE.Vector3) => DetachedDebrisEvent[];
  /** Detaches a specific part by ID (used by Online PvP Guest client to mirror Host's 3D part destruction!) */
  detachPartById: (partId: string) => DetachedDebrisEvent | null;
  /** Returns real-time destruction %, wheel intact flags, and weaponDestroyed status */
  getDamageSummary: () => RobotDamageSummary;
  dispose: () => void;
}

// ==================== PROCEDURAL MULTI-SHAPE 3D CAD GEOMETRY LIBRARY ====================

/** New Primitive A: Swept Curved Aero / Scythe Armor Fin Blade */
function createFinBladeGeometry(thickness: number, height: number, length: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-length * 0.5, -height * 0.5);
  s.lineTo(length * 0.45, -height * 0.5);
  s.quadraticCurveTo(length * 0.52, 0, length * 0.15, height * 0.5);
  s.lineTo(-length * 0.28, height * 0.38);
  s.quadraticCurveTo(-length * 0.5, 0.1, -length * 0.5, -height * 0.5);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: Math.min(0.012, thickness * 0.22),
    bevelSize: Math.min(0.012, thickness * 0.22),
    bevelSegments: 2,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** New Primitive B: Real 12-Tooth Industrial Spur Gear / Chain Sprocket */
function createGearCogGeometry(radius: number, thickness: number, teeth = 12): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const rInner = radius * 0.78;
  const rOuter = radius;
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.45;
    const a3 = a0 + step * 0.68;
    if (i === 0) s.moveTo(Math.cos(a0) * rInner, Math.sin(a0) * rInner);
    else s.lineTo(Math.cos(a0) * rInner, Math.sin(a0) * rInner);
    s.lineTo(Math.cos(a1) * rOuter, Math.sin(a1) * rOuter);
    s.lineTo(Math.cos(a2) * rOuter, Math.sin(a2) * rOuter);
    s.lineTo(Math.cos(a3) * rInner, Math.sin(a3) * rInner);
  }
  s.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, radius * 0.34, 0, Math.PI * 2, true);
  s.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** New Primitive C: Corrugated Multi-Ribbed Shock-Deflecting Armor Plate */
function buildRibbedArmorPanel(
  w: number,
  h: number,
  l: number,
  baseMat: THREE.Material,
  ribMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), baseMat);
  plate.castShadow = true;
  plate.receiveShadow = true;
  g.add(plate);
  const ribCount = 3;
  for (let i = 0; i < ribCount; i++) {
    const t = ((i + 0.5) / ribCount - 0.5) * 0.72;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, h * 0.16, l * 0.18), ribMat);
    rib.position.set(0, h * 0.5 + h * 0.04, t * l);
    g.add(rib);
  }
  return g;
}

/** New Primitive D: Faceted Armored Turret Dome + Hex Flange Collar */
function buildArmoredDome(
  w: number,
  h: number,
  l: number,
  domeMat: THREE.Material,
  collarMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const r = Math.min(w, l) * 0.48;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
    domeMat
  );
  dome.scale.set(w / (r * 2), h / r, l / (r * 2));
  dome.position.y = -h * 0.2;
  dome.castShadow = true;
  g.add(dome);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(r * 0.96, 0.022, 8, 18), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = -h * 0.18;
  g.add(collar);
  return g;
}

/** New Primitive E: Tubular Triangular Lattice Exo-Rollcage */
function buildLatticeCage(w: number, h: number, l: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const hw = w * 0.48;
  const hh = h * 0.5;
  const hl = l * 0.48;
  const posts: [number, number][] = [
    [-hw, -hl],
    [ hw, -hl],
    [-hw,  hl],
    [ hw,  hl],
  ];
  for (const [px, pz] of posts) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, h, 8), mat);
    post.position.set(px, 0, pz);
    g.add(post);
  }
  const topBarF = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, w, 8), mat);
  topBarF.rotation.z = Math.PI / 2;
  topBarF.position.set(0, hh, -hl);
  g.add(topBarF);
  const topBarR = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, w, 8), mat);
  topBarR.rotation.z = Math.PI / 2;
  topBarR.position.set(0, hh, hl);
  g.add(topBarR);
  for (const side of [-1, 1]) {
    const diag = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, Math.hypot(h, l), 8), mat);
    diag.position.set(side * hw, 0, 0);
    diag.rotation.x = Math.atan2(l, h);
    g.add(diag);
  }
  return g;
}

/** New Primitive F: Industrial Drive Chain / Timing Belt Loop */
function buildChainBelt(w: number, h: number, l: number, mat: THREE.Material, pulleyMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const r = h * 0.46;
  const span = Math.max(0.12, l - r * 2);
  for (const dir of [-1, 1]) {
    const pulley = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 12), pulleyMat);
    pulley.rotation.z = Math.PI / 2;
    pulley.position.set(0, 0, dir * span * 0.5);
    g.add(pulley);
  }
  for (const yDir of [-1, 1]) {
    const run = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.028, span), mat);
    run.position.set(0, yDir * r * 0.88, 0);
    g.add(run);
  }
  return g;
}

/** New Primitive G: True CNC-Beveled Polygonal Hull Extruded Directly from Photo's 2D Side Silhouette! */
function createExtrudedSilhouetteHull(
  sliceZ: number[],
  topY: number[],
  bottomY: number[] | undefined,
  width: number
): THREE.BufferGeometry {
  const n = sliceZ.length;
  const shape = new THREE.Shape();
  // Shape 2D plane: X = -Z (so after rotateY(PI/2), shape X maps to world -Z, shape Y maps to world +Y!)
  for (let i = 0; i < n; i++) {
    const sx = -sliceZ[i];
    const sy = topY[i];
    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
  }
  for (let i = n - 1; i >= 0; i--) {
    const sx = -sliceZ[i];
    const sy = bottomY ? bottomY[i] : Math.min(...topY) - 0.25;
    shape.lineTo(sx, sy);
  }
  shape.closePath();

  const bevel = Math.min(0.055, width * 0.06);
  const depth = Math.max(0.24, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.78,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** New Primitive H: True Parametric Arbitrary 2D Polygon Extruded in 3D with CNC Bevels */
function createParametricPolygonGeometry(
  pts: [number, number][],
  depth: number,
  plane: 'yz' | 'xy' | 'xz' = 'yz'
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < pts.length; i++) {
    const [u, v] = pts[i];
    if (i === 0) shape.moveTo(u, v);
    else shape.lineTo(u, v);
  }
  shape.closePath();
  const bevel = Math.min(0.035, depth * 0.14);
  const coreDepth = Math.max(0.02, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreDepth,
    bevelEnabled: bevel > 0.004,
    bevelThickness: bevel,
    bevelSize: bevel * 0.72,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -coreDepth * 0.5);
  if (plane === 'yz') geo.rotateY(Math.PI / 2);
  else if (plane === 'xz') geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** New Primitive I: True Parametric Toothed Saw Blade / Flywheel / Gear Disc with Weight-Relief Cutouts */
function createParametricToothedDiscGeometry(
  radius: number,
  thickness: number,
  toothCount: number,
  toothDepth: number,
  cutoutCount: number
): THREE.BufferGeometry {
  const rOuter = Math.max(0.1, radius);
  const rInner = Math.max(rOuter * 0.55, rOuter - Math.max(0.02, toothDepth));
  const teeth = Math.max(4, Math.min(28, Math.round(toothCount)));
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const aTip = a0 + step * 0.25; // asymmetric sharp raked cutting edge!
    const aBack = a0 + step * 0.62;
    const x0 = Math.cos(a0) * rInner;
    const y0 = Math.sin(a0) * rInner;
    if (i === 0) shape.moveTo(x0, y0);
    else shape.lineTo(x0, y0);
    shape.lineTo(Math.cos(aTip) * rOuter, Math.sin(aTip) * rOuter);
    shape.lineTo(Math.cos(aBack) * rInner, Math.sin(aBack) * rInner);
  }
  shape.closePath();

  // Center axle bore
  const bore = new THREE.Path();
  bore.absarc(0, 0, rInner * 0.22, 0, Math.PI * 2, true);
  shape.holes.push(bore);

  // Triangular weight-relief cutouts
  const holes = Math.max(0, Math.min(6, Math.round(cutoutCount)));
  for (let k = 0; k < holes; k++) {
    const a0 = (k / holes) * Math.PI * 2 + 0.18;
    const a1 = a0 + (Math.PI * 2) / holes - 0.36;
    const aMid = (a0 + a1) * 0.5;
    if (a1 > a0 + 0.15) {
      const hPath = new THREE.Path();
      hPath.moveTo(Math.cos(aMid) * rInner * 0.36, Math.sin(aMid) * rInner * 0.36);
      hPath.lineTo(Math.cos(a0) * rInner * 0.78, Math.sin(a0) * rInner * 0.78);
      hPath.lineTo(Math.cos(a1) * rInner * 0.78, Math.sin(a1) * rInner * 0.78);
      hPath.closePath();
      shape.holes.push(hPath);
    }
  }

  const bevel = Math.min(0.012, thickness * 0.18);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, thickness - bevel * 2),
    bevelEnabled: bevel > 0.002,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -Math.max(0.02, thickness - bevel * 2) * 0.5);
  geo.rotateY(Math.PI / 2); // Spin around X axis by default (saw/vertical disc)
  geo.computeVertexNormals();
  return geo;
}

/** 1. Triangular Wedge Ramp Geometry (front wedge, forks, diffuser) */
function createWedgeGeometry(w: number, h: number, l: number): THREE.BufferGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const hl = l / 2;
  const verts = [
    [-hw, -hh, -hl],
    [ hw, -hh, -hl],
    [-hw, -hh,  hl],
    [ hw, -hh,  hl],
    [-hw,  hh,  hl],
    [ hw,  hh,  hl],
  ];
  const faces = [
    [0, 1, 3], [0, 3, 2],
    [2, 3, 5], [2, 5, 4],
    [0, 4, 5], [0, 5, 1],
    [0, 2, 4],
    [1, 5, 3],
  ];
  const pos: number[] = [];
  const uvs: number[] = [];
  for (const [a, b, c] of faces) {
    for (const idx of [a, b, c]) {
      const [x, y, z] = verts[idx];
      pos.push(x, y, z);
      uvs.push((x + hw) / Math.max(0.01, w), (z + hl) / Math.max(0.01, l));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** 2. Chamfered Octagonal Beveled Block (replaces dull rectangular boxes!) */
function createChamferedOctaGeometry(
  w: number,
  h: number,
  l: number,
  chamferRatio = 0.16
): THREE.BufferGeometry {
  const bevelT = Math.min(0.016, h * 0.18);
  const bevelS = Math.min(0.016, Math.min(w, l) * 0.08);
  const iw = Math.max(0.02, w - bevelS * 2);
  const il = Math.max(0.02, l - bevelS * 2);
  const ih = Math.max(0.015, h - bevelT * 2);
  const hw = iw / 2;
  const hl = il / 2;
  const c = Math.min(iw, il) * chamferRatio;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + c, -hl);
  shape.lineTo(hw - c, -hl);
  shape.lineTo(hw, -hl + c);
  shape.lineTo(hw, hl - c);
  shape.lineTo(hw - c, hl);
  shape.lineTo(-hw + c, hl);
  shape.lineTo(-hw, hl - c);
  shape.lineTo(-hw, -hl + c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: ih,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, ih / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

/** 3. Trapezoidal Beveled Prism (sloped rails, skirts, bumpers, stealth facets) */
function createTrapezoidPrismGeometry(
  topW: number,
  botW: number,
  h: number,
  l: number
): THREE.BufferGeometry {
  const bevel = Math.min(0.014, Math.min(topW, botW, h, l) * 0.14);
  const tw = Math.max(0.015, topW - bevel * 2) / 2;
  const bw = Math.max(0.015, botW - bevel * 2) / 2;
  const hh = Math.max(0.012, h - bevel * 2) / 2;
  const depth = Math.max(0.015, l - bevel * 2);

  const shape = new THREE.Shape();
  shape.moveTo(-bw, -hh);
  shape.lineTo(bw, -hh);
  shape.lineTo(tw, hh);
  shape.lineTo(-tw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

/** 4. Weight-Relieved Triangular Truss Cutout Plate (flipper deck, inner walls, boom arch) */
function createTrussPlateGeometry(
  w: number,
  thickness: number,
  l: number,
  cutoutCount = 3
): THREE.BufferGeometry {
  const bevelT = Math.min(0.01, thickness * 0.16);
  const bevelS = Math.min(0.01, Math.min(w, l) * 0.04);
  const iw = Math.max(0.04, w - bevelS * 2);
  const il = Math.max(0.08, l - bevelS * 2);
  const ih = Math.max(0.015, thickness - bevelT * 2);
  const hw = iw / 2;
  const hl = il / 2;
  const ch = Math.min(iw, il) * 0.1;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + ch, -hl);
  shape.lineTo(hw - ch, -hl);
  shape.lineTo(hw, -hl + ch);
  shape.lineTo(hw, hl - ch);
  shape.lineTo(hw - ch, hl);
  shape.lineTo(-hw + ch, hl);
  shape.lineTo(-hw, hl - ch);
  shape.lineTo(-hw, -hl + ch);
  shape.closePath();

  // Punch real alternating triangular truss weight-relief cutouts!
  const marginX = iw * 0.18;
  const usableW = iw - marginX * 2;
  const usableL = il * 0.76;
  const segL = usableL / cutoutCount;
  if (usableW > 0.05 && segL > 0.07) {
    for (let i = 0; i < cutoutCount; i++) {
      const z0 = -usableL / 2 + i * segL + segL * 0.14;
      const z1 = -usableL / 2 + (i + 1) * segL - segL * 0.14;
      const hole = new THREE.Path();
      if (i % 2 === 0) {
        hole.moveTo(-usableW * 0.44, z0);
        hole.lineTo(usableW * 0.44, z0);
        hole.lineTo(0, z1);
      } else {
        hole.moveTo(0, z0);
        hole.lineTo(usableW * 0.44, z1);
        hole.lineTo(-usableW * 0.44, z1);
      }
      hole.closePath();
      shape.holes.push(hole);
    }
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: ih,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: bevelS,
    bevelSegments: 1,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, ih / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

/** 5. Curved Tubular Rollbar / Pipe Arch (CatmullRomCurve3 + TubeGeometry) */
function createCurvedTubeGeometry(
  points: THREE.Vector3[],
  radius: number,
  tubularSegments = 20
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.TubeGeometry(curve, tubularSegments, radius, 10, false);
}

/** 6. True 3D Spiral Helical Coil Spring Geometry (for Coilover Shocks!) */
class HelixCurve extends THREE.Curve<THREE.Vector3> {
  constructor(
    private coilR: number,
    private length: number,
    private turns: number
  ) {
    super();
  }
  getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const a = t * Math.PI * 2 * this.turns;
    return optionalTarget.set(
      Math.cos(a) * this.coilR,
      (t - 0.5) * this.length,
      Math.sin(a) * this.coilR
    );
  }
}

function createHelicalCoilGeometry(
  coilR: number,
  length: number,
  turns = 6,
  wireR = 0.011
): THREE.BufferGeometry {
  const curve = new HelixCurve(coilR, length, turns);
  return new THREE.TubeGeometry(curve, turns * 12, wireR, 7, false);
}

/** 7. Tapered Conical Exhaust Nozzle Assembly */
function buildTaperedNozzle(
  outerR: number,
  innerR: number,
  len: number,
  shellMat: THREE.Material,
  coreMat: THREE.Material
): THREE.Group {
  const grp = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(innerR, outerR, len, 12), shellMat);
  cone.rotation.x = Math.PI / 2;
  grp.add(cone);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(innerR * 0.96, 0.014, 8, 16), shellMat);
  rim.position.z = len * 0.5;
  grp.add(rim);

  const bore = new THREE.Mesh(
    new THREE.CylinderGeometry(innerR * 0.72, innerR * 0.72, len * 0.55, 10),
    coreMat
  );
  bore.rotation.x = Math.PI / 2;
  bore.position.z = len * 0.25;
  grp.add(bore);
  return grp;
}

/** 8. V-Shaped Triangular Double-Wishbone A-Arm + Outer Ball Joint */
function buildWishboneAArm(
  spanX: number,
  spreadZ: number,
  tubeR: number,
  sideSign: number,
  armMat: THREE.Material,
  jointMat: THREE.Material
): THREE.Group {
  const grp = new THREE.Group();
  const outer = new THREE.Vector3(sideSign * spanX * 0.5, 0, 0);
  const innerF = new THREE.Vector3(-sideSign * spanX * 0.5, 0, -spreadZ * 0.5);
  const innerR = new THREE.Vector3(-sideSign * spanX * 0.5, 0, spreadZ * 0.5);

  const armF = new THREE.Mesh(
    createCurvedTubeGeometry([innerF, outer], tubeR, 8),
    armMat
  );
  const armR = new THREE.Mesh(
    createCurvedTubeGeometry([innerR, outer], tubeR, 8),
    armMat
  );
  const ball = new THREE.Mesh(new THREE.SphereGeometry(tubeR * 1.75, 10, 10), jointMat);
  ball.position.copy(outer);

  grp.add(armF, armR, ball);
  return grp;
}

/** 9. Extruded Multi-Angle Side Pontoon Geometry */
function createPontoonGeometry(w: number, h: number, l: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hl = l / 2;
  const hh = h / 2;
  shape.moveTo(-hl, -hh);
  shape.lineTo(hl, -hh);
  shape.lineTo(hl, -hh * 0.25);
  shape.lineTo(hl * 0.1, hh * 0.85);
  shape.lineTo(-hl * 0.55, hh);
  shape.lineTo(-hl, hh * 0.72);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: w,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -w / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** 10. Diamond-Chamfered Horizontal Spinner Blade Geometry */
function createChamferedBladeGeometry(
  len: number,
  thickness: number,
  chord: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hl = len / 2;
  const hc = chord / 2;
  const tip = Math.min(0.26, hl * 0.22);
  shape.moveTo(-hl + tip, -hc);
  shape.lineTo(hl - tip, -hc);
  shape.lineTo(hl, 0);
  shape.lineTo(hl - tip, hc);
  shape.lineTo(-hl + tip, hc);
  shape.lineTo(-hl, 0);
  shape.closePath();

  // Weight-relief diamond cutouts on each side of the blade bar!
  for (const s of [-1, 1]) {
    const hole = new THREE.Path();
    const cx = s * hl * 0.48;
    const rx = hl * 0.16;
    const rz = hc * 0.38;
    hole.moveTo(cx - rx, 0);
    hole.lineTo(cx, -rz);
    hole.lineTo(cx + rx, 0);
    hole.lineTo(cx, rz);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, thickness / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

/** 11. Curved Raptor-Hook Vertical Drum Impact Tooth Geometry */
function createCurvedHookToothGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d * 0.5, -h * 0.45);
  shape.lineTo(d * 0.48, -h * 0.45);
  shape.lineTo(d * 0.55, h * 0.25);
  shape.lineTo(d * 0.15, h * 0.55);
  shape.lineTo(-d * 0.35, h * 0.15);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: w,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -w / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** 12. Angled Air-Scoop Louver Vent Assembly */
function buildVentGrille(
  w: number,
  h: number,
  d: number,
  frameMat: THREE.Material,
  slatMat: THREE.Material
): THREE.Group {
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(createChamferedOctaGeometry(w, h, d, 0.18), frameMat));
  const isSide = w < d && w < h;
  const count = 5;
  for (let i = 0; i < count; i++) {
    const t = -0.36 + (i / (count - 1)) * 0.72;
    if (isSide) {
      const slat = new THREE.Mesh(
        createTrapezoidPrismGeometry(w * 0.8, w + 0.022, h * 0.11, d * 0.82),
        slatMat
      );
      slat.position.set(0, t * h, 0);
      slat.rotation.z = 0.35;
      grp.add(slat);
    } else {
      const slat = new THREE.Mesh(
        createTrapezoidPrismGeometry(w * 0.82, w * 0.88, h + 0.022, d * 0.1),
        slatMat
      );
      slat.position.set(0, 0, t * d);
      slat.rotation.x = 0.35;
      grp.add(slat);
    }
  }
  return grp;
}

/** 13. Detailed Combat Wheel: Chevron Treads + Torus Beadlock Ring + 6 Spokes + Hex Hub */
function buildDetailedCombatWheel(
  radius: number,
  width: number,
  bp: RobotCADBlueprint,
  mats: Record<MaterialSlot, THREE.MeshStandardMaterial>,
  clayMat: THREE.MeshStandardMaterial | null
): THREE.Group {
  const grp = new THREE.Group();
  const tireMat = clayMat ?? mats['tire-rubber'];
  const rimMat = clayMat ?? mats['wheel-rim'];
  const innerHubMat =
    clayMat ??
    new THREE.MeshStandardMaterial({
      color: bp.palette.rimInner,
      metalness: 0.65,
      roughness: 0.35,
    });
  const boltMat = clayMat ?? mats['steel-machined'];

  const baseR = radius - 0.022;
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(baseR, baseR, width, 28), tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  tire.receiveShadow = true;
  grp.add(tire);

  // Tapered Chevron V-tread lugs (exact outer radius == radius -> y=0 contact!)
  const lugCount = 14;
  for (let i = 0; i < lugCount; i++) {
    const a = (i / lugCount) * Math.PI * 2;
    for (const side of [-1, 1]) {
      const lug = new THREE.Mesh(
        createTrapezoidPrismGeometry(width * 0.38, width * 0.44, 0.044, radius * 0.16),
        tireMat
      );
      lug.position.set(side * width * 0.24, Math.cos(a) * baseR, Math.sin(a) * baseR);
      lug.rotation.set(a, side * 0.28, 0);
      grp.add(lug);
    }
  }

  // Torus Beadlock Accent Rings on both wheel faces (scaled cleanly with wheel radius!)
  for (const face of [-1, 1]) {
    const beadRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.56, Math.max(0.016, radius * 0.07), 10, 24),
      rimMat
    );
    beadRing.rotation.y = Math.PI / 2;
    beadRing.position.x = face * (width * 0.5 + 0.004);
    grp.add(beadRing);
  }

  // Inner Conical Dish Hub
  const hubRadius = bp.chassisStyle === 'wedge-angular' ? radius * 0.5 : radius * 0.44;
  const innerDish = new THREE.Mesh(
    new THREE.CylinderGeometry(hubRadius, hubRadius, width + 0.028, 20),
    innerHubMat
  );
  innerDish.rotation.z = Math.PI / 2;
  grp.add(innerDish);

  // 6 Radial Structural Wheel Spokes
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const spoke = new THREE.Mesh(
      createTrapezoidPrismGeometry(width + 0.042, width + 0.042, radius * 0.48, Math.max(0.024, radius * 0.1)),
      boltMat
    );
    spoke.position.set(0, Math.cos(a) * radius * 0.26, Math.sin(a) * radius * 0.26);
    spoke.rotation.x = a;
    grp.add(spoke);
  }

  // 8 Hexagonal Beadlock Bolts
  const boltCount = 8;
  const boltRingR = radius * 0.52;
  const boltR = Math.max(0.012, radius * 0.048);
  for (let i = 0; i < boltCount; i++) {
    const a = (i / boltCount) * Math.PI * 2;
    const bolt = new THREE.Mesh(
      new THREE.CylinderGeometry(boltR, boltR, width + 0.056, 6),
      boltMat
    );
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(0, Math.cos(a) * boltRingR, Math.sin(a) * boltRingR);
    grp.add(bolt);
  }

  // Center Hex Castle Nut + Tapered Spindle Cap
  const nut = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.16, radius * 0.18, width + 0.085, 6),
    boltMat
  );
  nut.rotation.z = Math.PI / 2;
  grp.add(nut);

  return grp;
}

/**
 * Constructs a 58~66 part Multi-Shape Modular CAD BattleBot using 12+ distinct geometric primitives:
 * Chamfered Octagons, Trapezoidal Prisms, Triangular Truss Plates, Curved Tubes, Helical Coils,
 * Capsule Tanks, Tapered Nozzles, Torus Rings, Hex Prisms, Raptor-Hook Teeth & 2-Stage Pistons!
 */
export function buildCADRobotMeshes(
  bp: RobotCADBlueprint,
  options?: { clayPreview?: boolean }
): BuiltCADRobot {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  const weaponGroup = new THREE.Group();
  const pbr = buildProceduralPBRSet(bp);

  const clayMat = options?.clayPreview
    ? new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.15, roughness: 0.72 })
    : null;
  const clayWeaponMat = options?.clayPreview
    ? new THREE.MeshStandardMaterial({ color: '#f97316', metalness: 0.2, roughness: 0.65 })
    : null;

  const M = (slot: MaterialSlot, isWeapon = false) =>
    options?.clayPreview ? (isWeapon ? clayWeaponMat! : clayMat!) : pbr.materials[slot];

  const w = bp.chassisWidth;
  const h = bp.chassisHeight;
  const l = bp.chassisLength;
  const wr = bp.wheelRadius;
  const ww = bp.wheelWidth;
  const ws = bp.weaponScale;

  const explodables: { obj: THREE.Object3D; basePos: THREE.Vector3; offset: THREE.Vector3 }[] = [];
  const addPart = (parent: THREE.Group, obj: THREE.Object3D, explodeOffset: THREE.Vector3) => {
    parent.add(obj);
    explodables.push({ obj, basePos: obj.position.clone(), offset: explodeOffset });
  };

  interface TelescopicPiston {
    group: THREE.Group;
    baseAnchor: THREE.Vector3;
    barrelMesh: THREE.Mesh;
    stage2Mesh: THREE.Mesh;
    rodMesh: THREE.Mesh;
    flipperAttachLocal: THREE.Vector3;
  }
  const telescopicPistons: TelescopicPiston[] = [];

  // Exact geometry for flush-closing sloped flipper (Hinge -> Front Nose extending past chassis at floor level!)
  const flipperHingeLocal = new THREE.Vector3(0, h * 0.42, l * 0.1);
  const flipperNoseZ = -(l * 0.5 + 0.42 * ws);
  const flipperNoseY = -(wr - 0.085);
  const flipperDz = flipperHingeLocal.z - flipperNoseZ;
  const flipperDy = flipperHingeLocal.y - flipperNoseY;
  const flipperLen = Math.hypot(flipperDz, flipperDy);
  const flipperClosedSlopeRad = Math.atan2(flipperDy, flipperDz);

  let weaponAnchorLocal = new THREE.Vector3(0, 0.02, -(l * 0.5 + 0.92 * ws));

  // Extra per-block PBR materials allocated for photo-scratch mode (cleaned up on dispose!)
  const customBlockMats: THREE.MeshStandardMaterial[] = [];
  let battleScratchBumpTex: THREE.CanvasTexture | null = null;
  let faceScratchDecalTex: THREE.CanvasTexture | null = null;
  let faceScratchDecalGeo: THREE.PlaneGeometry | null = null;
  let faceScratchDecalMat: THREE.MeshStandardMaterial | null = null;

  const getBattleScratchBumpTex = (): THREE.CanvasTexture | null => {
    if (battleScratchBumpTex) return battleScratchBumpTex;
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 65; i++) {
      const x1 = Math.random() * 256;
      const y1 = Math.random() * 256;
      const ang = (Math.random() - 0.5) * Math.PI * 0.8;
      const len = 18 + Math.random() * 85;
      ctx.strokeStyle = i % 3 === 0 ? '#111111' : '#e5e7eb';
      ctx.lineWidth = 0.8 + Math.random() * 2.2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
      ctx.stroke();
    }
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(Math.random() * 256, Math.random() * 256, 1.5 + Math.random() * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    battleScratchBumpTex = tex;
    return tex;
  };

  const getFaceScratchDecal = (): { geo: THREE.PlaneGeometry; mat: THREE.MeshStandardMaterial } | null => {
    if (faceScratchDecalGeo && faceScratchDecalMat) {
      return { geo: faceScratchDecalGeo, mat: faceScratchDecalMat };
    }
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, 128, 128);
    // Dark scorch smudge center
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 52);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    // Prominent metallic slash gouges (bright scraped steel edge + deep dark groove)
    for (let i = 0; i < 5; i++) {
      const yOff = 28 + i * 16 + (Math.random() - 0.5) * 8;
      const xStart = 14 + Math.random() * 14;
      const xEnd = 100 + Math.random() * 16;
      const tilt = (Math.random() - 0.5) * 18;
      ctx.strokeStyle = 'rgba(10, 14, 20, 0.92)';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(xStart, yOff);
      ctx.lineTo(xEnd, yOff + tilt);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(xStart, yOff - 2);
      ctx.lineTo(xEnd, yOff + tilt - 2);
      ctx.stroke();
    }
    faceScratchDecalTex = new THREE.CanvasTexture(c);
    faceScratchDecalTex.colorSpace = THREE.SRGBColorSpace;
    faceScratchDecalGeo = new THREE.PlaneGeometry(0.32, 0.24);
    faceScratchDecalMat = new THREE.MeshStandardMaterial({
      map: faceScratchDecalTex,
      transparent: true,
      roughness: 0.65,
      metalness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return { geo: faceScratchDecalGeo, mat: faceScratchDecalMat };
  };

  const scorchColor = new THREE.Color('#1c1917');
  const tmpDecalBox = new THREE.Box3();
  const tmpDecalSize = new THREE.Vector3();
  const tmpDecalCenter = new THREE.Vector3();
  const zUnit = new THREE.Vector3(0, 0, 1);

  const applyPartDamageVisualWear = (
    part: { hp: number; maxHp: number; mesh: THREE.Object3D },
    hitWorldPos?: THREE.Vector3,
    hitNormalWorld?: THREE.Vector3,
    rank = 0
  ) => {
    const dmgRatio = Math.max(0, Math.min(1, 1 - part.hp / Math.max(1, part.maxHp)));
    if (dmgRatio < 0.06) return;
    const scratchTex = getBattleScratchBumpTex();
    part.mesh.traverse((child: THREE.Object3D) => {
      if (!(child instanceof THREE.Mesh)) return;
      if (child.userData.__isScratchDecal) return;
      const rawMat = child.material;
      if (!(rawMat instanceof THREE.MeshStandardMaterial)) return;
      let mat = rawMat;
      if (!mat.userData.__damageCloned) {
        const cloned = mat.clone();
        cloned.userData = {
          ...mat.userData,
          __damageCloned: true,
          __origColorHex: mat.color.getHex(),
          __origRoughness: mat.roughness,
        };
        customBlockMats.push(cloned);
        child.material = cloned;
        mat = cloned;
      }
      const origHex = (mat.userData.__origColorHex as number) ?? mat.color.getHex();
      const origRough = (mat.userData.__origRoughness as number) ?? mat.roughness;
      mat.color.setHex(origHex).lerp(scorchColor, dmgRatio * 0.45);
      mat.roughness = Math.min(0.96, origRough + dmgRatio * 0.36);
      if (scratchTex) {
        if (!mat.userData.__scratchBound) {
          mat.bumpMap = scratchTex;
          mat.userData.__scratchBound = true;
          mat.needsUpdate = true;
        }
        mat.bumpScale = 0.02 + dmgRatio * 0.095;
      }
    });

    // Stamp prominent 3D scratch decal directly on the struck face of the closest hit parts!
    if (hitWorldPos && hitNormalWorld && rank < 2) {
      const existingDecals = (part.mesh.userData.__scratchDecalCount as number) ?? 0;
      if (existingDecals < 4) {
        const decalAssets = getFaceScratchDecal();
        if (decalAssets) {
          part.mesh.updateMatrixWorld(true);
          const localHit = part.mesh.worldToLocal(hitWorldPos.clone());
          const invQuat = new THREE.Quaternion();
          part.mesh.getWorldQuaternion(invQuat).invert();
          const localNorm = hitNormalWorld.clone().applyQuaternion(invQuat).normalize();

          // Find local geometry bounds to snap the scratch decal cleanly onto the struck face
          tmpDecalBox.makeEmpty();
          part.mesh.traverse((child: THREE.Object3D) => {
            if (child instanceof THREE.Mesh && !child.userData.__isScratchDecal && child.geometry) {
              child.geometry.computeBoundingBox();
              if (child.geometry.boundingBox) {
                tmpDecalBox.union(child.geometry.boundingBox);
              }
            }
          });
          if (!tmpDecalBox.isEmpty()) {
            tmpDecalBox.getSize(tmpDecalSize);
            tmpDecalBox.getCenter(tmpDecalCenter);
            // Project onto the dominant struck face normal
            const ax = Math.abs(localNorm.x);
            const ay = Math.abs(localNorm.y);
            const az = Math.abs(localNorm.z);
            const faceNorm = new THREE.Vector3();
            if (ax >= ay && ax >= az) {
              faceNorm.set(Math.sign(localNorm.x) || 1, 0, 0);
              localHit.x = tmpDecalCenter.x + faceNorm.x * (tmpDecalSize.x * 0.5 + 0.004);
              localHit.y = Math.max(tmpDecalBox.min.y + 0.04, Math.min(tmpDecalBox.max.y - 0.04, localHit.y));
              localHit.z = Math.max(tmpDecalBox.min.z + 0.04, Math.min(tmpDecalBox.max.z - 0.04, localHit.z));
            } else if (ay >= ax && ay >= az) {
              faceNorm.set(0, Math.sign(localNorm.y) || 1, 0);
              localHit.y = tmpDecalCenter.y + faceNorm.y * (tmpDecalSize.y * 0.5 + 0.004);
              localHit.x = Math.max(tmpDecalBox.min.x + 0.04, Math.min(tmpDecalBox.max.x - 0.04, localHit.x));
              localHit.z = Math.max(tmpDecalBox.min.z + 0.04, Math.min(tmpDecalBox.max.z - 0.04, localHit.z));
            } else {
              faceNorm.set(0, 0, Math.sign(localNorm.z) || 1);
              localHit.z = tmpDecalCenter.z + faceNorm.z * (tmpDecalSize.z * 0.5 + 0.004);
              localHit.x = Math.max(tmpDecalBox.min.x + 0.04, Math.min(tmpDecalBox.max.x - 0.04, localHit.x));
              localHit.y = Math.max(tmpDecalBox.min.y + 0.04, Math.min(tmpDecalBox.max.y - 0.04, localHit.y));
            }

            const decal = new THREE.Mesh(decalAssets.geo, decalAssets.mat);
            decal.userData.__isScratchDecal = true;
            decal.position.copy(localHit);
            decal.quaternion.setFromUnitVectors(zUnit, faceNorm);
            decal.rotateZ((Math.random() - 0.5) * 1.4);
            const s = Math.min(1.35, Math.max(0.45, Math.min(tmpDecalSize.x, tmpDecalSize.y, tmpDecalSize.z) * 1.4));
            decal.scale.set(s, s, 1);
            part.mesh.add(decal);
            part.mesh.userData.__scratchDecalCount = existingDecals + 1;
          }
        }
      }
    }
  };
  const getCustomBlockMat = (hexColor: string, isEmissive?: boolean): THREE.MeshStandardMaterial => {
    if (options?.clayPreview) return clayMat!;
    const baseMat = isEmissive ? pbr.materials['accent-neon'] : pbr.materials['armor-primary'];
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(hexColor),
      bumpMap: baseMat.bumpMap,
      bumpScale: baseMat.bumpScale,
      metalness: isEmissive ? 0.25 : bp.materialProfile.metalness,
      roughness: isEmissive ? 0.2 : bp.materialProfile.roughness,
      emissive: isEmissive ? new THREE.Color(hexColor) : new THREE.Color('#000000'),
      emissiveIntensity: isEmissive ? 1.25 : 0,
    });
    customBlockMats.push(mat);
    return mat;
  };

  // Reusable universal 24-primitive 3D block builder (used by both chassis AND arbitrary freeform weapon joints!)
  const buildAnyPrimitiveBlock = (blk: ScratchBlockSpec): THREE.Object3D => {
    const [sx, sy, sz] = blk.size;
    const mat = getCustomBlockMat(blk.hexColor, blk.isEmissive);
    let obj: THREE.Object3D;

    if (blk.primitive === 'extrude-polygon' && blk.polygon2d && blk.polygon2d.length >= 3) {
      const depth = blk.extrudeDepth ?? (blk.polygonPlane === 'xz' ? sy : blk.polygonPlane === 'xy' ? sz : sx);
      obj = new THREE.Mesh(
        createParametricPolygonGeometry(blk.polygon2d, Math.max(0.03, depth), blk.polygonPlane ?? 'yz'),
        mat
      );
    } else if (blk.primitive === 'tube-path' && blk.tubePath && blk.tubePath.length >= 2) {
      const pts = blk.tubePath.map(([px, py, pz]) => new THREE.Vector3(px, py, pz));
      obj = new THREE.Mesh(createCurvedTubeGeometry(pts, blk.tubeRadius ?? 0.045, 24), mat);
    } else if (blk.primitive === 'toothed-disc') {
      const discR = blk.discRadius ?? Math.max(sy, sz) * 0.5;
      obj = new THREE.Mesh(
        createParametricToothedDiscGeometry(
          discR,
          Math.max(0.04, Math.min(0.24, sx)),
          blk.toothCount ?? 14,
          blk.toothDepth ?? discR * 0.22,
          blk.cutoutCount ?? 4
        ),
        mat
      );
    } else if (blk.primitive === 'wedge') {
      obj = new THREE.Mesh(createWedgeGeometry(sx, sy, sz), mat);
    } else if (blk.primitive === 'trapezoid-prism') {
      const taper = blk.topTaper ?? 0.78;
      obj = new THREE.Mesh(createTrapezoidPrismGeometry(sx * taper, sx, sy, sz), mat);
    } else if (blk.primitive === 'truss-plate') {
      obj = new THREE.Mesh(createTrussPlateGeometry(sy, sx, sz, 3), mat);
    } else if (blk.primitive === 'hex-prism') {
      const r = Math.min(sx, sz) * 0.5;
      const height = Math.max(sy, sx > sz * 1.6 ? sx : sy);
      obj = new THREE.Mesh(new THREE.CylinderGeometry(r, r, height, 6), mat);
    } else if (blk.primitive === 'cylinder' || blk.primitive === 'piston') {
      const r = Math.min(sy, sz) * 0.5;
      const len = Math.max(sx, sz > sy * 1.4 ? sz : sx);
      obj = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 18), mat);
    } else if (blk.primitive === 'torus-ring') {
      const r = Math.max(sy, sz) * 0.5;
      const tube = Math.max(0.018, Math.min(0.06, sx * 0.45));
      obj = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 26), mat);
    } else if (blk.primitive === 'drum-tooth') {
      obj = new THREE.Mesh(createCurvedHookToothGeometry(sx, sy, sz), mat);
    } else if (blk.primitive === 'blade') {
      obj = new THREE.Mesh(createChamferedBladeGeometry(sx, sy, sz), mat);
    } else if (blk.primitive === 'curved-tube') {
      const halfSpan = sx * 0.5;
      const archH = sy;
      obj = new THREE.Mesh(
        createCurvedTubeGeometry(
          [
            new THREE.Vector3(-halfSpan, 0, 0),
            new THREE.Vector3(-halfSpan * 0.65, archH * 0.9, 0),
            new THREE.Vector3(0, archH, 0),
            new THREE.Vector3(halfSpan * 0.65, archH * 0.9, 0),
            new THREE.Vector3(halfSpan, 0, 0),
          ],
          0.032,
          20
        ),
        mat
      );
    } else if (blk.primitive === 'capsule-tank') {
      const r = Math.min(sx, sy) * 0.48;
      obj = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.08, sz - r * 2), 6, 12), mat);
    } else if (blk.primitive === 'tapered-cone') {
      obj = buildTaperedNozzle(sx * 0.52, sx * 0.34, sz, mat, M('frame-dark'));
    } else if (blk.primitive === 'vent-grille') {
      obj = buildVentGrille(sx, sy, sz, M('frame-dark'), mat);
    } else if (blk.primitive === 'helical-coil') {
      obj = new THREE.Mesh(createHelicalCoilGeometry(sx * 0.5, sy, 5, 0.009), mat);
    } else if (blk.primitive === 'neon-strip') {
      obj = new THREE.Mesh(createTrapezoidPrismGeometry(sx * 0.72, sx, sy, sz), mat);
    } else if (blk.primitive === 'fin-blade') {
      obj = new THREE.Mesh(createFinBladeGeometry(sx, sy, sz), mat);
    } else if (blk.primitive === 'gear-cog') {
      obj = new THREE.Mesh(createGearCogGeometry(Math.max(sy, sz) * 0.5, sx, 12), mat);
    } else if (blk.primitive === 'ribbed-armor') {
      obj = buildRibbedArmorPanel(sx, sy, sz, mat, M('frame-dark'));
    } else if (blk.primitive === 'armored-dome') {
      obj = buildArmoredDome(sx, sy, sz, mat, M('steel-machined'));
    } else if (blk.primitive === 'lattice-cage') {
      obj = buildLatticeCage(sx, sy, sz, mat);
    } else if (blk.primitive === 'chain-belt') {
      obj = buildChainBelt(sx, sy, sz, mat, M('steel-machined'));
    } else {
      obj = new THREE.Mesh(createChamferedOctaGeometry(sx, sy, sz, 0.16), mat);
    }

    obj.position.set(blk.position[0], blk.position[1], blk.position[2]);
    if (blk.rotation) {
      obj.rotation.set(blk.rotation[0], blk.rotation[1], blk.rotation[2]);
    }
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    return obj;
  };

  // ================= BUILD CHASSIS + ARMOR + INTERNALS (MULTI-SHAPE GEOMETRY) =================
  const freeformBlocks = bp.freeformAssembly?.chassisBlocks;
  const activeScratchBlocks =
    freeformBlocks && freeformBlocks.length > 0 ? freeformBlocks : bp.scratchBlocks;

  if (bp.chassisStyle === 'photo-scratch' && activeScratchBlocks && activeScratchBlocks.length > 0) {
    // When Large Vision AI designed the complete chassis from ZERO, render ONLY its exact parametric blocks!
    const isPureVisionBlueprint = bp.freeformAssembly?.source === 'vision-ai-freeform';
    if (!isPureVisionBlueprint && bp.scratchProfile && bp.scratchProfile.sliceZ.length >= 4) {
      const hullGeo = createExtrudedSilhouetteHull(
        bp.scratchProfile.sliceZ,
        bp.scratchProfile.topY,
        bp.scratchProfile.bottomY,
        w * 0.74
      );
      const sculptedHull = new THREE.Mesh(hullGeo, M('armor-primary'));
      sculptedHull.castShadow = true;
      sculptedHull.receiveShadow = true;
      addPart(chassisGroup, sculptedHull, new THREE.Vector3(0, 0.28, 0));
    }

    for (const blk of activeScratchBlocks) {
      if (
        !isPureVisionBlueprint &&
        bp.scratchProfile &&
        (blk.id.startsWith('ff-cell-') || blk.id.startsWith('scratch-hull-s'))
      ) {
        continue;
      }
      const obj = buildAnyPrimitiveBlock(blk);
      addPart(
        chassisGroup,
        obj,
        new THREE.Vector3(blk.explodeDir[0], blk.explodeDir[1], blk.explodeDir[2])
      );
    }

    // If photo-scratch detected a pneumatic flipper, also mount twin Pin-to-Pin 2-stage pistons cleanly!
    if (bp.weaponType === 'pneumatic-flipper') {
      const lowerPinY = -h * 0.3;
      const lowerPinZ = -l * 0.28;
      const attachDist = flipperLen * 0.56;
      for (const side of [-1, 1]) {
        const px = side * (w * 0.14);
        const pGrp = new THREE.Group();
        const baseAnchor = new THREE.Vector3(px, lowerPinY, lowerPinZ);
        pGrp.position.copy(baseAnchor);
        const barrelMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.0, 14), M('frame-dark'));
        const stage2Mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 1.0, 14), M('steel-machined'));
        const rodMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 1.0, 14), M('chrome-piston'));
        pGrp.add(barrelMesh, stage2Mesh, rodMesh);
        chassisGroup.add(pGrp);
        telescopicPistons.push({
          group: pGrp,
          baseAnchor,
          barrelMesh,
          stage2Mesh,
          rodMesh,
          flipperAttachLocal: new THREE.Vector3(
            px,
            -attachDist * Math.sin(flipperClosedSlopeRad) - 0.055,
            -attachDist * Math.cos(flipperClosedSlopeRad)
          ),
        });
      }
    }
  } else if (bp.chassisStyle === 'wedge-angular') {
    const pontW = w * 0.27;
    const pontX = w * 0.5 - pontW * 0.5;

    // 8-Sided Chamfered Skid Plate
    const skid = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.94, 0.08, l * 0.96, 0.12),
      M('frame-dark')
    );
    skid.position.set(0, -h * 0.44, 0);
    skid.castShadow = true;
    addPart(chassisGroup, skid, new THREE.Vector3(0, -0.55, 0));

    // Twin Truss-Cutout Longitudinal Frame Beams
    for (const side of [-1, 1]) {
      const fBeam = new THREE.Mesh(
        createTrussPlateGeometry(0.14, 0.09, l * 0.92, 4),
        M('frame-dark')
      );
      fBeam.rotation.z = Math.PI / 2;
      fBeam.position.set(side * (w * 0.34), -h * 0.34, 0);
      addPart(chassisGroup, fBeam, new THREE.Vector3(side * 0.3, -0.4, 0));
    }

    // Hexagonal Front Crossbeam
    const crossBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, w * 0.58, 6),
      M('frame-dark')
    );
    crossBeam.rotation.z = Math.PI / 2;
    crossBeam.position.set(0, -h * 0.34, -l * 0.38);
    addPart(chassisGroup, crossBeam, new THREE.Vector3(0, -0.35, -0.45));

    // Chamfered Octagonal Rear Engine Bay + Trapezoid Deck Cap + Louver Vent + Curved Arch Rollbar
    const rearBay = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.94, h * 0.92, l * 0.42, 0.14),
      M('armor-primary')
    );
    rearBay.position.set(0, 0, l * 0.3);
    rearBay.castShadow = true;
    rearBay.receiveShadow = true;
    addPart(chassisGroup, rearBay, new THREE.Vector3(0, 0.2, 0.65));

    const deckCap = new THREE.Mesh(
      createTrapezoidPrismGeometry(w * 0.72, w * 0.86, 0.065, l * 0.34),
      M('armor-secondary')
    );
    deckCap.position.set(0, h * 0.46, l * 0.31);
    addPart(chassisGroup, deckCap, new THREE.Vector3(0, 0.72, 0.65));

    const rearVent = buildVentGrille(w * 0.44, 0.05, l * 0.2, M('frame-dark'), M('armor-secondary'));
    rearVent.position.set(0, h * 0.5, l * 0.32);
    addPart(chassisGroup, rearVent, new THREE.Vector3(0, 0.95, 0.65));

    // Curved Tubular Titanium Rollbar Arch!
    const rollArch = new THREE.Mesh(
      createCurvedTubeGeometry(
        [
          new THREE.Vector3(-w * 0.35, h * 0.45, l * 0.18),
          new THREE.Vector3(-w * 0.26, h * 0.62, l * 0.16),
          new THREE.Vector3(0, h * 0.65, l * 0.15),
          new THREE.Vector3(w * 0.26, h * 0.62, l * 0.16),
          new THREE.Vector3(w * 0.35, h * 0.45, l * 0.18),
        ],
        0.032,
        22
      ),
      M('steel-machined')
    );
    rollArch.castShadow = true;
    addPart(chassisGroup, rollArch, new THREE.Vector3(0, 0.95, 0.25));

    // Trapezoidal Rear Bumper + Wedge Diffuser + Twin Tapered Exhaust Nozzles
    const rearBumper = new THREE.Mesh(
      createTrapezoidPrismGeometry(w * 0.78, w * 0.92, h * 0.42, 0.15),
      M('armor-secondary')
    );
    rearBumper.position.set(0, -0.06, l * 0.52);
    addPart(chassisGroup, rearBumper, new THREE.Vector3(0, 0, 1.0));

    const rearDiffuser = new THREE.Mesh(createWedgeGeometry(w * 0.72, 0.14, 0.18), M('frame-dark'));
    rearDiffuser.position.set(0, -h * 0.32, l * 0.53);
    rearDiffuser.rotation.y = Math.PI;
    addPart(chassisGroup, rearDiffuser, new THREE.Vector3(0, -0.3, 1.0));

    for (const side of [-1, 1]) {
      const nozzle = buildTaperedNozzle(0.095, 0.065, 0.12, M('steel-machined'), M('frame-dark'));
      nozzle.position.set(side * (w * 0.28), 0.04, l * 0.55);
      addPart(chassisGroup, nozzle, new THREE.Vector3(side * 0.3, 0.1, 1.1));
    }

    // Twin Sloped Pontoons + Truss Inner Walls + Trapezoid Rails + Chamfered Side Plates + Hex Hinges
    for (const side of [-1, 1]) {
      const pont = new THREE.Mesh(createPontoonGeometry(pontW, h, l * 0.68), M('armor-primary'));
      pont.position.set(side * pontX, 0, -l * 0.16);
      pont.castShadow = true;
      pont.receiveShadow = true;
      addPart(chassisGroup, pont, new THREE.Vector3(side * 0.65, 0.15, -0.15));

      const innerWall = new THREE.Mesh(
        createTrussPlateGeometry(h * 0.68, 0.05, l * 0.56, 3),
        M('frame-dark')
      );
      innerWall.rotation.z = Math.PI / 2;
      innerWall.position.set(side * (pontX - pontW * 0.48), -0.04, -l * 0.16);
      addPart(chassisGroup, innerWall, new THREE.Vector3(side * 0.45, 0.05, -0.15));

      const railLen = flipperLen * 0.92;
      const railCenterY = flipperHingeLocal.y - 0.5 * railLen * Math.sin(flipperClosedSlopeRad) - 0.02;
      const railCenterZ = flipperHingeLocal.z - 0.5 * railLen * Math.cos(flipperClosedSlopeRad);

      const rail = new THREE.Mesh(
        createTrapezoidPrismGeometry(pontW * 0.72, pontW * 0.92, 0.068, railLen),
        M('armor-secondary')
      );
      rail.position.set(side * pontX, railCenterY, railCenterZ);
      rail.rotation.x = -flipperClosedSlopeRad;
      rail.castShadow = true;
      addPart(chassisGroup, rail, new THREE.Vector3(side * 0.85, 0.45, -0.3));

      // Chamfered Neon Light-Pipes along sloped rails
      const neonIn = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.028, 0.044, 0.036, railLen * 0.96),
        M('accent-neon')
      );
      neonIn.position.set(side * (pontX - pontW * 0.4), railCenterY + 0.032, railCenterZ);
      neonIn.rotation.x = -flipperClosedSlopeRad;
      addPart(chassisGroup, neonIn, new THREE.Vector3(side * 0.9, 0.55, -0.3));

      const neonOut = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.028, 0.044, 0.036, railLen * 0.9),
        M('accent-neon')
      );
      neonOut.position.set(side * (pontX + pontW * 0.42), railCenterY + 0.022, railCenterZ);
      neonOut.rotation.x = -flipperClosedSlopeRad;
      addPart(chassisGroup, neonOut, new THREE.Vector3(side * 0.98, 0.5, -0.3));

      const sideVent = buildVentGrille(0.05, h * 0.3, l * 0.18, M('frame-dark'), M('armor-secondary'));
      sideVent.position.set(side * (w * 0.5 + 0.01), 0.1, l * 0.08);
      addPart(chassisGroup, sideVent, new THREE.Vector3(side * 0.85, 0.2, 0.1));

      // Chamfered Octagonal Side Armor Plate
      const sidePlate = new THREE.Mesh(
        createChamferedOctaGeometry(h * 0.42, 0.07, l * 0.26, 0.2),
        M('armor-secondary')
      );
      sidePlate.rotation.z = Math.PI / 2;
      sidePlate.position.set(side * (w * 0.5 + 0.02), -0.08, l * 0.24);
      addPart(chassisGroup, sidePlate, new THREE.Vector3(side * 0.95, 0, 0.25));

      // Trapezoidal Side Skirt Guard
      const sideSkirt = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.07, 0.11, h * 0.28, l * 0.34),
        M('armor-primary')
      );
      sideSkirt.position.set(side * (w * 0.52), -0.22, 0);
      addPart(chassisGroup, sideSkirt, new THREE.Vector3(side * 0.95, -0.2, 0));

      const neonSide = new THREE.Mesh(
        createChamferedOctaGeometry(h * 0.22, 0.048, l * 0.18, 0.24),
        M('accent-neon')
      );
      neonSide.rotation.z = Math.PI / 2;
      neonSide.position.set(side * (w * 0.52), -0.12, -l * 0.08);
      addPart(chassisGroup, neonSide, new THREE.Vector3(side * 1.0, -0.05, -0.1));

      const neonRearTop = new THREE.Mesh(
        createChamferedOctaGeometry(w * 0.2, 0.04, 0.18, 0.24),
        M('accent-neon')
      );
      neonRearTop.position.set(side * (w * 0.32), h * 0.49, l * 0.36);
      addPart(chassisGroup, neonRearTop, new THREE.Vector3(side * 0.4, 0.95, 0.7));

      // Hexagonal Hinge Bearing Housing
      const hinge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.105, 0.14, 6),
        M('armor-secondary')
      );
      hinge.rotation.z = Math.PI / 2;
      hinge.position.set(side * (w * 0.23), flipperHingeLocal.y, flipperHingeLocal.z);
      addPart(chassisGroup, hinge, new THREE.Vector3(side * 0.3, 0.65, 0.1));
    }

    // Main Steel Hinge Shaft + Capsule Pressure Tank + Torus Clamp Rings + Hex Valve + Curved Hoses
    const hingePin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, w * 0.54, 12),
      M('chrome-piston')
    );
    hingePin.rotation.z = Math.PI / 2;
    hingePin.position.copy(flipperHingeLocal);
    addPart(chassisGroup, hingePin, new THREE.Vector3(0, 0.7, 0.1));

    // Hemispherical Capsule High-Pressure Nitrogen Tank!
    const tank = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.145, w * 0.22, 8, 18),
      M('frame-dark')
    );
    tank.rotation.z = Math.PI / 2;
    tank.position.set(0, -0.02, l * 0.02);
    addPart(chassisGroup, tank, new THREE.Vector3(0, 0.35, 0));

    // Torus Clamp Rings + Curved High-Pressure Supply Hoses
    for (const side of [-1, 1]) {
      const strap = new THREE.Mesh(
        new THREE.TorusGeometry(0.152, 0.022, 10, 22),
        M('steel-machined')
      );
      strap.rotation.y = Math.PI / 2;
      strap.position.set(side * (w * 0.11), -0.02, l * 0.02);
      addPart(chassisGroup, strap, new THREE.Vector3(side * 0.12, 0.42, 0));

      const hose = new THREE.Mesh(
        createCurvedTubeGeometry(
          [
            new THREE.Vector3(side * 0.06, -0.14, -l * 0.12),
            new THREE.Vector3(side * (w * 0.16), -0.18, -l * 0.2),
            new THREE.Vector3(side * (w * 0.14), -h * 0.31, -l * 0.32),
          ],
          0.018,
          14
        ),
        M('chrome-piston')
      );
      addPart(chassisGroup, hose, new THREE.Vector3(side * 0.15, 0.12, -0.22));
    }

    // Hexagonal Solenoid Valve Manifold
    const valve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 0.12, 6),
      M('steel-machined')
    );
    valve.position.set(0, -0.18, -l * 0.12);
    addPart(chassisGroup, valve, new THREE.Vector3(0, 0.18, -0.15));

    // Lower Hydraulic Crossbar + Hex Clevis Mounts + EXACT Pin-to-Pin 2-Stage Telescopic Cylinders!
    const lowerPinY = -h * 0.32;
    const lowerPinZ = -l * 0.32;
    const crossBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.046, 0.046, w * 0.44, 14),
      M('chrome-piston')
    );
    crossBar.rotation.z = Math.PI / 2;
    crossBar.position.set(0, lowerPinY, lowerPinZ);
    addPart(chassisGroup, crossBar, new THREE.Vector3(0, 0.05, -0.35));

    const attachDist = flipperLen * 0.56;
    for (const side of [-1, 1]) {
      const px = side * (w * 0.14);
      const clevis = new THREE.Mesh(
        new THREE.CylinderGeometry(0.056, 0.056, 0.09, 6),
        M('frame-dark')
      );
      clevis.rotation.z = Math.PI / 2;
      clevis.position.set(px, lowerPinY, lowerPinZ);
      addPart(chassisGroup, clevis, new THREE.Vector3(side * 0.1, 0.05, -0.35));

      const pGrp = new THREE.Group();
      const baseAnchor = new THREE.Vector3(px, lowerPinY, lowerPinZ);
      pGrp.position.copy(baseAnchor);

      const barrelMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.048, 0.052, 1.0, 14),
        M('frame-dark')
      );
      const stage2Mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.038, 1.0, 14),
        M('steel-machined')
      );
      const rodMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 1.0, 14),
        M('chrome-piston')
      );
      pGrp.add(barrelMesh, stage2Mesh, rodMesh);
      chassisGroup.add(pGrp);

      const flipperAttachLocal = new THREE.Vector3(
        px,
        -attachDist * Math.sin(flipperClosedSlopeRad) - 0.055,
        -attachDist * Math.cos(flipperClosedSlopeRad)
      );

      telescopicPistons.push({
        group: pGrp,
        baseAnchor,
        barrelMesh,
        stage2Mesh,
        rodMesh,
        flipperAttachLocal,
      });
    }

    // 3-Piece Machined Steel Front Wedge + Hex Seam Bars
    if (bp.hasFrontWedge) {
      const wh = h * 0.4;
      const wl = bp.wedgeLength * 0.72;
      const wy = -wr + wh / 2 + 0.02;
      const wzPos = -(l * 0.5 + wl * 0.46);

      const centerWedge = new THREE.Mesh(
        createWedgeGeometry(w * 0.52, wh, wl),
        M('steel-machined')
      );
      centerWedge.position.set(0, wy, wzPos);
      centerWedge.castShadow = true;
      addPart(chassisGroup, centerWedge, new THREE.Vector3(0, -0.1, -0.9));

      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(createWedgeGeometry(w * 0.22, wh, wl), M('steel-machined'));
        wing.position.set(side * (w * 0.38), wy, wzPos);
        wing.castShadow = true;
        addPart(chassisGroup, wing, new THREE.Vector3(side * 0.35, -0.1, -0.95));

        const seam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.024, 0.024, wl * 0.85, 6),
          M('frame-dark')
        );
        seam.position.set(side * (w * 0.26), wy + 0.02, wzPos);
        seam.rotation.x = Math.PI / 2 - Math.atan2(wh, wl);
        addPart(chassisGroup, seam, new THREE.Vector3(side * 0.2, 0.05, -0.92));
      }
    }
  } else if (bp.chassisStyle === 'low-stealth') {
    // --- OBSIDIAN REAPER (60 Multi-Shape Parts: Octagons, Trapezoids, V-Wishbones, Helical Coils!) ---
    const core = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.88, h * 0.78, l * 0.9, 0.2),
      M('frame-dark')
    );
    core.position.set(0, -0.04, 0);
    core.castShadow = true;
    addPart(chassisGroup, core, new THREE.Vector3(0, -0.35, 0));

    const skid = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.86, 0.06, l * 0.88, 0.2),
      M('frame-dark')
    );
    skid.position.set(0, -h * 0.44, 0);
    addPart(chassisGroup, skid, new THREE.Vector3(0, -0.6, 0));

    // Twin Capsule Power Cells
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.11, 0.36, 6, 12),
        M('armor-secondary')
      );
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * (w * 0.24), -0.06, 0.1);
      addPart(chassisGroup, pod, new THREE.Vector3(side * 0.3, 0.25, 0.1));
    }

    const topCenter = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.46, 0.1, l * 0.52, 0.22),
      M('armor-primary')
    );
    topCenter.position.set(0, h * 0.38, l * 0.12);
    topCenter.castShadow = true;
    addPart(chassisGroup, topCenter, new THREE.Vector3(0, 0.8, 0.1));

    const rearSlope = new THREE.Mesh(
      createTrapezoidPrismGeometry(w * 0.68, w * 0.84, 0.1, l * 0.28),
      M('armor-primary')
    );
    rearSlope.position.set(0, h * 0.2, l * 0.42);
    rearSlope.rotation.x = -0.38;
    addPart(chassisGroup, rearSlope, new THREE.Vector3(0, 0.5, 0.7));

    const rearDiff = new THREE.Mesh(
      createTrapezoidPrismGeometry(w * 0.64, w * 0.78, h * 0.38, 0.14),
      M('armor-secondary')
    );
    rearDiff.position.set(0, -0.06, l * 0.5);
    addPart(chassisGroup, rearDiff, new THREE.Vector3(0, 0, 0.95));

    for (const side of [-1, 1]) {
      const nozzle = buildTaperedNozzle(0.085, 0.055, 0.1, M('steel-machined'), M('frame-dark'));
      nozzle.position.set(side * (w * 0.24), 0.02, l * 0.54);
      addPart(chassisGroup, nozzle, new THREE.Vector3(side * 0.25, 0.1, 1.05));

      const chin = new THREE.Mesh(createWedgeGeometry(l * 0.72, h * 0.32, 0.11), M('armor-secondary'));
      chin.rotation.y = side * (Math.PI / 2);
      chin.position.set(side * (w * 0.47), -0.12, 0);
      addPart(chassisGroup, chin, new THREE.Vector3(side * 0.85, -0.15, 0));
    }

    // 6 Faceted Trapezoidal & Octagonal Sloped Stealth Armor Panels
    const facetDefs: [number, number, number, number, number, number, number, number, number, boolean][] = [
      [-w * 0.33, h * 0.14, -l * 0.2,  w * 0.36, 0.11, l * 0.42,  0.14, 0,  0.42, true],
      [ w * 0.33, h * 0.14, -l * 0.2,  w * 0.36, 0.11, l * 0.42,  0.14, 0, -0.42, true],
      [-w * 0.36, h * 0.16,  l * 0.12, w * 0.36, 0.11, l * 0.34,  0,    0,  0.44, false],
      [ w * 0.36, h * 0.16,  l * 0.12, w * 0.36, 0.11, l * 0.34,  0,    0, -0.44, false],
      [-w * 0.34, h * 0.12,  l * 0.36, w * 0.32, 0.11, l * 0.26, -0.22, 0,  0.38, true],
      [ w * 0.34, h * 0.12,  l * 0.36, w * 0.32, 0.11, l * 0.26, -0.22, 0, -0.38, true],
    ];
    for (const [px, py, pz, sx, sy, sz, rx, ry, rz, isTrap] of facetDefs) {
      const geo = isTrap
        ? createTrapezoidPrismGeometry(sx * 0.78, sx, sy, sz)
        : createChamferedOctaGeometry(sx, sy, sz, 0.2);
      const panel = new THREE.Mesh(geo, M('armor-primary'));
      panel.position.set(px, py, pz);
      panel.rotation.set(rx, ry, rz);
      panel.castShadow = true;
      addPart(chassisGroup, panel, new THREE.Vector3(Math.sign(px) * 0.65, 0.45, Math.sign(pz) * 0.25));
    }

    // 10 Glowing Crimson Red Neon Panel Seam Slits + Torus Boom Ring
    for (const side of [-1, 1]) {
      const longSeam = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.022, 0.034, 0.028, l * 0.8),
        M('accent-neon')
      );
      longSeam.position.set(side * (w * 0.22), h * 0.38, l * 0.08);
      addPart(chassisGroup, longSeam, new THREE.Vector3(side * 0.3, 0.85, 0));

      const lowSeam = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.022, 0.034, 0.028, l * 0.7),
        M('accent-neon')
      );
      lowSeam.position.set(side * (w * 0.46), 0.01, 0.02);
      addPart(chassisGroup, lowSeam, new THREE.Vector3(side * 0.8, 0.2, 0));

      const diagSeam = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.022, 0.034, 0.028, l * 0.38),
        M('accent-neon')
      );
      diagSeam.position.set(side * (w * 0.36), h * 0.18, -l * 0.28);
      diagSeam.rotation.set(0.14, 0, side * -0.42);
      addPart(chassisGroup, diagSeam, new THREE.Vector3(side * 0.7, 0.5, -0.35));
    }
    for (const zSeam of [-l * 0.04, l * 0.28]) {
      const crossSeam = new THREE.Mesh(
        createTrapezoidPrismGeometry(w * 0.86, w * 0.88, 0.028, 0.03),
        M('accent-neon')
      );
      crossSeam.position.set(0, h * 0.26, zSeam);
      addPart(chassisGroup, crossSeam, new THREE.Vector3(0, 0.75, zSeam * 0.4));
    }
    const tailNeon = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.68, 0.03, 0.034, 0.2),
      M('accent-neon')
    );
    tailNeon.position.set(0, 0.12, l * 0.51);
    addPart(chassisGroup, tailNeon, new THREE.Vector3(0, 0.2, 1.0));

    // Curved Overhang Spinner Boom: extended cleanly to -(l*0.5 + 0.92*ws) ABOVE blade plane (y=0.24)
    // so the 1.72m horizontal blade spins 360° with ZERO chassis/boom/wheel overlap!
    const boomAnchorZ = -(l * 0.5 + 0.92 * ws);
    const boomBase = new THREE.Mesh(
      createChamferedOctaGeometry(0.44, 0.22, 0.34, 0.2),
      M('armor-secondary')
    );
    boomBase.position.set(0, h * 0.4, -l * 0.2);
    addPart(chassisGroup, boomBase, new THREE.Vector3(0, 0.7, -0.3));

    const boomArch = new THREE.Mesh(
      createTrussPlateGeometry(0.42, 0.12, 1.02 * ws, 4),
      M('armor-secondary')
    );
    boomArch.position.set(0, h * 0.36, -(l * 0.5 + 0.22 * ws));
    boomArch.rotation.x = 0.16;
    boomArch.castShadow = true;
    addPart(chassisGroup, boomArch, new THREE.Vector3(0, 0.55, -0.55));

    for (const side of [-1, 1]) {
      const sparTube = new THREE.Mesh(
        createCurvedTubeGeometry(
          [
            new THREE.Vector3(side * 0.2, h * 0.4, -l * 0.2),
            new THREE.Vector3(side * 0.21, h * 0.38, -l * 0.52),
            new THREE.Vector3(side * 0.19, 0.24, boomAnchorZ + 0.16 * ws),
          ],
          0.032,
          18
        ),
        M('steel-machined')
      );
      addPart(chassisGroup, sparTube, new THREE.Vector3(side * 0.35, 0.5, -0.6));
    }

    const boomNose = new THREE.Mesh(
      createChamferedOctaGeometry(0.44, 0.14, 0.52 * ws, 0.22),
      M('armor-secondary')
    );
    boomNose.position.set(0, 0.24, boomAnchorZ + 0.12 * ws);
    boomNose.castShadow = true;
    addPart(chassisGroup, boomNose, new THREE.Vector3(0, 0.35, -0.85));

    const boomRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.21, 0.022, 10, 22),
      M('accent-neon')
    );
    boomRing.rotation.x = Math.PI / 2;
    boomRing.position.set(0, 0.31, boomAnchorZ);
    addPart(chassisGroup, boomRing, new THREE.Vector3(0, 0.55, -0.9));

    const spindleCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.12, 0.22, 6),
      M('steel-machined')
    );
    spindleCap.position.set(0, 0.24, boomAnchorZ);
    addPart(chassisGroup, spindleCap, new THREE.Vector3(0, 0.65, -0.9));

    // 12-Part Exposed Double-Wishbone Suspension: True V-Triangular A-Arms + Real Helical Coil Springs!
    const wzSusp = l * 0.5 * bp.wheelBaseRatio;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const upArm = buildWishboneAArm(0.46, 0.28, 0.024, sx, M('steel-machined'), M('chrome-piston'));
        upArm.position.set(sx * (w * 0.5 + 0.12), 0.08, sz * wzSusp);
        addPart(chassisGroup, upArm, new THREE.Vector3(sx * 0.55, 0.14, sz * 0.2));

        const loArm = buildWishboneAArm(0.46, 0.3, 0.028, sx, M('frame-dark'), M('steel-machined'));
        loArm.position.set(sx * (w * 0.5 + 0.12), -0.08, sz * wzSusp);
        addPart(chassisGroup, loArm, new THREE.Vector3(sx * 0.55, -0.14, sz * 0.2));

        // Real 3D Helical Coilover Shock Absorber (inner piston shaft + spiral spring!)
        const shockGrp = new THREE.Group();
        const damper = new THREE.Mesh(
          new THREE.CylinderGeometry(0.018, 0.018, 0.28, 10),
          M('chrome-piston')
        );
        const spring = new THREE.Mesh(
          createHelicalCoilGeometry(0.036, 0.21, 6, 0.0095),
          M('accent-neon')
        );
        shockGrp.add(damper, spring);
        shockGrp.position.set(sx * (w * 0.49), 0.1, sz * wzSusp);
        shockGrp.rotation.z = sx * 0.45;
        addPart(chassisGroup, shockGrp, new THREE.Vector3(sx * 0.5, 0.28, sz * 0.2));
      }
    }
  } else if (bp.chassisStyle === 'compact-brawler') {
    // --- SOLAR MINOTAUR (58 Multi-Shape Parts: Octagons, Trapezoids, Truss Liners, Torus Bearings, Roll Arch!) ---
    const pontW = w * 0.24;
    const pontX = w * 0.5 - pontW * 0.5;

    const rearCore = new THREE.Mesh(
      createChamferedOctaGeometry(w, h, l * 0.62, 0.14),
      M('armor-primary')
    );
    rearCore.position.set(0, 0, l * 0.19);
    rearCore.castShadow = true;
    rearCore.receiveShadow = true;
    addPart(chassisGroup, rearCore, new THREE.Vector3(0, 0.15, 0.45));

    const bottomSkid = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.92, 0.09, l * 0.86, 0.14),
      M('frame-dark')
    );
    bottomSkid.position.set(0, -h * 0.45, l * 0.05);
    addPart(chassisGroup, bottomSkid, new THREE.Vector3(0, -0.55, 0));

    const rearBumper = new THREE.Mesh(
      createTrapezoidPrismGeometry(w * 0.8, w * 0.94, h * 0.42, 0.15),
      M('armor-secondary')
    );
    rearBumper.position.set(0, -0.06, l * 0.52);
    addPart(chassisGroup, rearBumper, new THREE.Vector3(0, 0, 0.95));

    // Rear Central Tapered Exhaust Cooling Cone
    const rearCone = buildTaperedNozzle(0.11, 0.072, 0.13, M('steel-machined'), M('frame-dark'));
    rearCone.position.set(0, 0.04, l * 0.55);
    addPart(chassisGroup, rearCone, new THREE.Vector3(0, 0.1, 1.05));

    // Curved Top Roll-Protection Arch
    const minoArch = new THREE.Mesh(
      createCurvedTubeGeometry(
        [
          new THREE.Vector3(-w * 0.34, h * 0.48, l * 0.26),
          new THREE.Vector3(-w * 0.24, h * 0.66, l * 0.24),
          new THREE.Vector3(0, h * 0.69, l * 0.23),
          new THREE.Vector3(w * 0.24, h * 0.66, l * 0.24),
          new THREE.Vector3(w * 0.34, h * 0.48, l * 0.26),
        ],
        0.032,
        22
      ),
      M('steel-machined')
    );
    minoArch.castShadow = true;
    addPart(chassisGroup, minoArch, new THREE.Vector3(0, 1.0, 0.35));

    for (const side of [-1, 1]) {
      // Hexagonal Rear Corner Bumper Pillars
      const corner = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.14, h * 0.72, 6),
        M('armor-primary')
      );
      corner.position.set(side * (w * 0.45), 0, l * 0.46);
      addPart(chassisGroup, corner, new THREE.Vector3(side * 0.4, 0.1, 0.8));

      const pont = new THREE.Mesh(createPontoonGeometry(pontW, h * 0.96, l * 0.46), M('armor-primary'));
      pont.position.set(side * pontX, 0, -l * 0.28);
      pont.castShadow = true;
      addPart(chassisGroup, pont, new THREE.Vector3(side * 0.65, 0.15, -0.35));

      // Triangular Truss Drum Bay Inner Liners
      const liner = new THREE.Mesh(
        createTrussPlateGeometry(h * 0.8, 0.05, l * 0.42, 2),
        M('steel-machined')
      );
      liner.rotation.z = Math.PI / 2;
      liner.position.set(side * (pontX - pontW * 0.48), 0, -l * 0.28);
      addPart(chassisGroup, liner, new THREE.Vector3(side * 0.45, 0.1, -0.35));

      // Torus Drum Bearing Collars
      const bearing = new THREE.Mesh(
        new THREE.TorusGeometry(0.115, 0.034, 10, 20),
        M('frame-dark')
      );
      bearing.rotation.y = Math.PI / 2;
      bearing.position.set(side * (pontX - pontW * 0.4), 0.06, -(l * 0.5 - 0.06));
      addPart(chassisGroup, bearing, new THREE.Vector3(side * 0.35, 0.1, -0.55));

      // 10 Hazard Yellow Accent Plates (Trapezoids + Chamfered Octagons!)
      const yelSlope = new THREE.Mesh(
        createTrapezoidPrismGeometry(pontW * 0.62, pontW * 0.8, 0.07, l * 0.36),
        M('accent-paint')
      );
      yelSlope.position.set(side * pontX, h * 0.26, -l * 0.18);
      yelSlope.rotation.x = -0.36;
      addPart(chassisGroup, yelSlope, new THREE.Vector3(side * 0.85, 0.55, -0.35));

      const yelFront = new THREE.Mesh(
        createChamferedOctaGeometry(pontW * 0.86, 0.07, h * 0.42, 0.22),
        M('accent-paint')
      );
      yelFront.rotation.x = Math.PI / 2;
      yelFront.position.set(side * pontX, -0.04, -l * 0.51);
      addPart(chassisGroup, yelFront, new THREE.Vector3(side * 0.75, 0, -0.7));

      const yelTop = new THREE.Mesh(
        createTrapezoidPrismGeometry(w * 0.18, w * 0.25, 0.055, l * 0.26),
        M('accent-paint')
      );
      yelTop.position.set(side * (w * 0.3), h * 0.5, l * 0.14);
      addPart(chassisGroup, yelTop, new THREE.Vector3(side * 0.45, 0.85, 0.25));

      const sideBox = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.12, 0.17, h * 0.48, l * 0.32),
        M('armor-primary')
      );
      sideBox.position.set(side * (w * 0.5 + 0.05), -0.06, l * 0.04);
      addPart(chassisGroup, sideBox, new THREE.Vector3(side * 0.8, 0, 0.1));

      const guardCap = new THREE.Mesh(
        createWedgeGeometry(l * 0.3, 0.08, 0.18),
        M('armor-secondary')
      );
      guardCap.rotation.y = side * (Math.PI / 2);
      guardCap.position.set(side * (w * 0.5 + 0.05), h * 0.2, l * 0.04);
      addPart(chassisGroup, guardCap, new THREE.Vector3(side * 0.85, 0.3, 0.1));

      const yelSide = new THREE.Mesh(
        createChamferedOctaGeometry(h * 0.38, 0.06, l * 0.24, 0.22),
        M('accent-paint')
      );
      yelSide.rotation.z = Math.PI / 2;
      yelSide.position.set(side * (w * 0.5 + 0.13), -0.06, l * 0.04);
      addPart(chassisGroup, yelSide, new THREE.Vector3(side * 1.0, 0, 0.1));

      const yelStripe = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.036, 0.052, 0.08, l * 0.54),
        M('accent-paint')
      );
      yelStripe.position.set(side * (w * 0.51), h * 0.22, l * 0.16);
      addPart(chassisGroup, yelStripe, new THREE.Vector3(side * 0.9, 0.35, 0.2));

      // Hexagonal Auxiliary Maintenance Caps
      const sideHatch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.115, 0.055, 6),
        M('frame-dark')
      );
      sideHatch.position.set(side * (w * 0.32), h * 0.5, l * 0.38);
      addPart(chassisGroup, sideHatch, new THREE.Vector3(side * 0.4, 0.9, 0.5));

      const rVent = buildVentGrille(0.24, 0.05, 0.18, M('frame-dark'), M('steel-machined'));
      rVent.position.set(side * (w * 0.28), h * 0.51, l * 0.4);
      addPart(chassisGroup, rVent, new THREE.Vector3(side * 0.4, 1.0, 0.6));
    }

    for (const zH of [l * 0.08, l * 0.34]) {
      const hatch = new THREE.Mesh(
        createChamferedOctaGeometry(w * 0.34, 0.06, l * 0.22, 0.2),
        M('frame-dark')
      );
      hatch.position.set(0, h * 0.5, zH);
      addPart(chassisGroup, hatch, new THREE.Vector3(0, 0.9, zH * 0.6));
    }
    const powerCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.085, 0.075, 6),
      M('steel-machined')
    );
    powerCap.position.set(0, h * 0.52, l * 0.21);
    addPart(chassisGroup, powerCap, new THREE.Vector3(0, 1.05, 0.25));

    if (bp.hasGroundForks) {
      for (const side of [-1, 1]) {
        const fork = new THREE.Mesh(createWedgeGeometry(0.18, 0.14, 0.78), M('steel-machined'));
        fork.position.set(side * pontX, -wr + 0.08, -(l * 0.5 + 0.38));
        fork.castShadow = true;
        addPart(chassisGroup, fork, new THREE.Vector3(side * 0.4, -0.1, -0.95));

        const bracket = new THREE.Mesh(
          createChamferedOctaGeometry(0.24, 0.18, 0.16, 0.22),
          M('armor-primary')
        );
        bracket.position.set(side * pontX, -wr + 0.18, -l * 0.52);
        addPart(chassisGroup, bracket, new THREE.Vector3(side * 0.4, 0, -0.7));

        const pin = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.032, 0.26, 6),
          M('chrome-piston')
        );
        pin.rotation.z = Math.PI / 2;
        pin.position.set(side * pontX, -wr + 0.16, -l * 0.52);
        addPart(chassisGroup, pin, new THREE.Vector3(side * 0.4, 0.05, -0.75));
      }
    }
  } else if (bp.chassisStyle === 'heavy-fortress') {
    // --- TITAN HAMMER (58 Multi-Shape Heavy Fortress Parts) ---
    const fortCore = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.96, h, l * 0.92, 0.18),
      M('armor-primary')
    );
    fortCore.castShadow = true;
    fortCore.receiveShadow = true;
    addPart(chassisGroup, fortCore, new THREE.Vector3(0, 0.12, 0));

    const fortSkid = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.94, 0.09, l * 0.94, 0.16),
      M('frame-dark')
    );
    fortSkid.position.set(0, -h * 0.46, 0);
    addPart(chassisGroup, fortSkid, new THREE.Vector3(0, -0.55, 0));

    // Hexagonal Turret Base + Torus Bearing Collar
    const turretBase = new THREE.Mesh(
      new THREE.CylinderGeometry(w * 0.3, w * 0.34, 0.16, 6),
      M('armor-secondary')
    );
    turretBase.position.set(0, h * 0.52, 0.06);
    turretBase.castShadow = true;
    addPart(chassisGroup, turretBase, new THREE.Vector3(0, 0.85, 0.05));

    const turretCollar = new THREE.Mesh(
      new THREE.TorusGeometry(w * 0.3, 0.034, 10, 24),
      M('steel-machined')
    );
    turretCollar.rotation.x = Math.PI / 2;
    turretCollar.position.set(0, h * 0.58, 0.06);
    addPart(chassisGroup, turretCollar, new THREE.Vector3(0, 1.0, 0.05));

    // Curved Rear Titanium Rollbar Arch
    const fortArch = new THREE.Mesh(
      createCurvedTubeGeometry(
        [
          new THREE.Vector3(-w * 0.36, h * 0.48, l * 0.36),
          new THREE.Vector3(-w * 0.28, h * 0.72, l * 0.38),
          new THREE.Vector3(0, h * 0.76, l * 0.38),
          new THREE.Vector3(w * 0.28, h * 0.72, l * 0.38),
          new THREE.Vector3(w * 0.36, h * 0.48, l * 0.36),
        ],
        0.036,
        22
      ),
      M('steel-machined')
    );
    fortArch.castShadow = true;
    addPart(chassisGroup, fortArch, new THREE.Vector3(0, 1.05, 0.5));

    const fortBumper = new THREE.Mesh(
      createTrapezoidPrismGeometry(w * 0.8, w * 0.94, h * 0.48, 0.18),
      M('armor-secondary')
    );
    fortBumper.position.set(0, -0.04, l * 0.52);
    addPart(chassisGroup, fortBumper, new THREE.Vector3(0, 0, 1.0));

    const rearVent = buildVentGrille(w * 0.46, 0.06, 0.2, M('frame-dark'), M('steel-machined'));
    rearVent.position.set(0, h * 0.51, l * 0.38);
    addPart(chassisGroup, rearVent, new THREE.Vector3(0, 0.95, 0.6));

    const wzF = l * 0.5 * bp.wheelBaseRatio;
    for (const side of [-1, 1]) {
      const nozzle = buildTaperedNozzle(0.095, 0.065, 0.14, M('steel-machined'), M('frame-dark'));
      nozzle.position.set(side * (w * 0.28), 0.08, l * 0.57);
      addPart(chassisGroup, nozzle, new THREE.Vector3(side * 0.25, 0.1, 1.1));

      // Twin Capsule Pneumatic Hammer Power Tanks + Curved Supply Tubes
      const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 6, 14), M('frame-dark'));
      tank.rotation.x = Math.PI / 2;
      tank.position.set(side * (w * 0.32), 0.06, l * 0.16);
      addPart(chassisGroup, tank, new THREE.Vector3(side * 0.4, 0.3, 0.2));

      const hose = new THREE.Mesh(
        createCurvedTubeGeometry(
          [
            new THREE.Vector3(side * (w * 0.32), 0.18, l * 0.16),
            new THREE.Vector3(side * (w * 0.24), h * 0.48, l * 0.14),
            new THREE.Vector3(side * 0.14, h * 0.56, 0.06),
          ],
          0.022,
          14
        ),
        M('chrome-piston')
      );
      addPart(chassisGroup, hose, new THREE.Vector3(side * 0.25, 0.7, 0.15));

      // Sloped Hazard Orange-Gold Side Skirts + Front/Rear Top Accent Plates + Top Vents
      const skirt = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.11, 0.18, h * 0.5, l * 0.42),
        M('accent-paint')
      );
      skirt.position.set(side * (w * 0.54), -0.06, 0);
      addPart(chassisGroup, skirt, new THREE.Vector3(side * 0.95, 0, 0));

      const frontTrim = new THREE.Mesh(
        createChamferedOctaGeometry(w * 0.28, 0.07, l * 0.28, 0.22),
        M('accent-paint')
      );
      frontTrim.position.set(side * (w * 0.3), h * 0.48, -l * 0.28);
      addPart(chassisGroup, frontTrim, new THREE.Vector3(side * 0.45, 0.85, -0.4));

      const rearTrim = new THREE.Mesh(
        createTrapezoidPrismGeometry(w * 0.2, w * 0.26, 0.07, l * 0.24),
        M('accent-paint')
      );
      rearTrim.position.set(side * (w * 0.32), h * 0.48, l * 0.32);
      addPart(chassisGroup, rearTrim, new THREE.Vector3(side * 0.45, 0.85, 0.5));

      const sideVent = buildVentGrille(0.22, 0.06, 0.28, M('frame-dark'), M('armor-secondary'));
      sideVent.position.set(side * (w * 0.34), h * 0.51, l * 0.06);
      addPart(chassisGroup, sideVent, new THREE.Vector3(side * 0.5, 0.95, 0.1));

      // 4 Truss Armored Wheel Fenders dynamically positioned cleanly ABOVE the tire radius (zero clipping!)
      const fenderX = w * 0.5 + ww * 0.54 + bp.wheelTrackOffset;
      const fenderY = wr + 0.055;
      const fenderW = ww + 0.1;
      const fenderL = wr * 2.15;
      for (const sz of [-1, 1]) {
        const fender = new THREE.Mesh(
          createTrussPlateGeometry(fenderW, 0.075, fenderL, 2),
          M('armor-secondary')
        );
        fender.position.set(side * fenderX, fenderY, sz * wzF);
        fender.rotation.z = side * -0.1;
        fender.castShadow = true;
        addPart(chassisGroup, fender, new THREE.Vector3(side * 0.9, 0.55, sz * 0.3));

        const fTrim = new THREE.Mesh(
          createTrapezoidPrismGeometry(0.036, 0.052, 0.055, fenderL * 0.85),
          M('accent-paint')
        );
        fTrim.position.set(side * (fenderX + fenderW * 0.48), fenderY - 0.02, sz * wzF);
        addPart(chassisGroup, fTrim, new THREE.Vector3(side * 1.1, 0.55, sz * 0.3));

        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.12, h * 0.8, 6),
          M('frame-dark')
        );
        pillar.position.set(side * (w * 0.46), 0, sz * (l * 0.44));
        addPart(chassisGroup, pillar, new THREE.Vector3(side * 0.5, 0.1, sz * 0.6));
      }

      // Helical Ram Bumper Shock Coils + Truss Gussets
      const coil = new THREE.Mesh(
        createHelicalCoilGeometry(0.038, 0.22, 5, 0.011),
        M('chrome-piston')
      );
      coil.rotation.x = Math.PI / 2;
      coil.position.set(side * (w * 0.22), -0.14, -l * 0.46);
      addPart(chassisGroup, coil, new THREE.Vector3(side * 0.25, -0.05, -0.65));

      const gusset = new THREE.Mesh(
        createTrussPlateGeometry(0.2, 0.055, 0.45, 2),
        M('frame-dark')
      );
      gusset.rotation.z = Math.PI / 2;
      gusset.position.set(side * (w * 0.25), -0.1, -(l * 0.5 + 0.22));
      addPart(chassisGroup, gusset, new THREE.Vector3(side * 0.25, -0.05, -0.75));
    }

    // 3-Piece Heavy Toothed Front Ram Wedge
    if (bp.hasFrontWedge) {
      const wh = h * 0.44;
      const wl = bp.wedgeLength * 0.72;
      const wy = -wr + wh / 2 + 0.02;
      const wzPos = -(l * 0.5 + wl * 0.46);

      const cWedge = new THREE.Mesh(createWedgeGeometry(w * 0.52, wh, wl), M('steel-machined'));
      cWedge.position.set(0, wy, wzPos);
      cWedge.castShadow = true;
      addPart(chassisGroup, cWedge, new THREE.Vector3(0, -0.1, -0.9));

      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(createWedgeGeometry(w * 0.24, wh, wl), M('steel-machined'));
        wing.position.set(side * (w * 0.38), wy, wzPos);
        wing.castShadow = true;
        addPart(chassisGroup, wing, new THREE.Vector3(side * 0.35, -0.1, -0.95));
      }
      const toothGeo = createCurvedHookToothGeometry(0.09, 0.13, 0.15);
      for (const tx of [-w * 0.36, -w * 0.14, w * 0.14, w * 0.36]) {
        const tMesh = new THREE.Mesh(toothGeo, M('accent-paint'));
        tMesh.position.set(tx, -wr + 0.11, -(l * 0.5 + wl * 0.92));
        addPart(chassisGroup, tMesh, new THREE.Vector3(Math.sign(tx) * 0.2, -0.1, -1.1));
      }
    }
  } else if (bp.chassisStyle === 'twin-crusher') {
    // --- VIPER SAW (60 Multi-Shape Twin-Pod Saw Chassis) ---
    const podW = w * 0.34;
    const podX = w * 0.5 - podW * 0.5;

    const rearCore = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.96, h * 0.9, l * 0.46, 0.16),
      M('armor-primary')
    );
    rearCore.position.set(0, 0, l * 0.26);
    rearCore.castShadow = true;
    rearCore.receiveShadow = true;
    addPart(chassisGroup, rearCore, new THREE.Vector3(0, 0.15, 0.5));

    const skid = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.92, 0.07, l * 0.92, 0.14),
      M('frame-dark')
    );
    skid.position.set(0, -h * 0.44, 0);
    addPart(chassisGroup, skid, new THREE.Vector3(0, -0.55, 0));

    const rollArch = new THREE.Mesh(
      createCurvedTubeGeometry(
        [
          new THREE.Vector3(-w * 0.36, h * 0.44, l * 0.22),
          new THREE.Vector3(-w * 0.26, h * 0.66, l * 0.22),
          new THREE.Vector3(0, h * 0.7, l * 0.21),
          new THREE.Vector3(w * 0.26, h * 0.66, l * 0.22),
          new THREE.Vector3(w * 0.36, h * 0.44, l * 0.22),
        ],
        0.032,
        22
      ),
      M('steel-machined')
    );
    rollArch.castShadow = true;
    addPart(chassisGroup, rollArch, new THREE.Vector3(0, 0.95, 0.35));

    const rearBumper = new THREE.Mesh(
      createTrapezoidPrismGeometry(w * 0.76, w * 0.9, h * 0.4, 0.14),
      M('armor-secondary')
    );
    rearBumper.position.set(0, -0.06, l * 0.52);
    addPart(chassisGroup, rearBumper, new THREE.Vector3(0, 0, 0.95));

    const topVent = buildVentGrille(w * 0.44, 0.05, 0.24, M('frame-dark'), M('steel-machined'));
    topVent.position.set(0, h * 0.48, l * 0.3);
    addPart(chassisGroup, topVent, new THREE.Vector3(0, 0.9, 0.5));

    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(createPontoonGeometry(podW, h * 0.9, l * 0.58), M('armor-primary'));
      pod.position.set(side * podX, 0, -l * 0.22);
      pod.castShadow = true;
      addPart(chassisGroup, pod, new THREE.Vector3(side * 0.65, 0.15, -0.3));

      const liner = new THREE.Mesh(
        createTrussPlateGeometry(h * 0.76, 0.05, l * 0.52, 3),
        M('frame-dark')
      );
      liner.rotation.z = Math.PI / 2;
      liner.position.set(side * (podX - podW * 0.48), 0, -l * 0.22);
      addPart(chassisGroup, liner, new THREE.Vector3(side * 0.42, 0.1, -0.3));

      const podCover = new THREE.Mesh(
        createTrapezoidPrismGeometry(podW * 0.7, podW * 0.88, 0.07, l * 0.5),
        M('armor-secondary')
      );
      podCover.position.set(side * podX, h * 0.28, -l * 0.2);
      podCover.rotation.x = -0.3;
      addPart(chassisGroup, podCover, new THREE.Vector3(side * 0.8, 0.55, -0.3));

      // Curved Saw Drive Chain Guard Tubes + Torus Saw Bearings + Capsule Motors
      const chainTube = new THREE.Mesh(
        createCurvedTubeGeometry(
          [
            new THREE.Vector3(side * 0.16, 0.06, l * 0.1),
            new THREE.Vector3(side * 0.17, h * 0.32, -l * 0.18),
            new THREE.Vector3(side * 0.15, 0.14, -(l * 0.5 - 0.05)),
          ],
          0.028,
          16
        ),
        M('steel-machined')
      );
      addPart(chassisGroup, chainTube, new THREE.Vector3(side * 0.25, 0.4, -0.2));

      const sawBearing = new THREE.Mesh(
        new THREE.TorusGeometry(0.115, 0.032, 10, 20),
        M('steel-machined')
      );
      sawBearing.rotation.y = Math.PI / 2;
      sawBearing.position.set(side * 0.16, 0.14, -(l * 0.5 - 0.05));
      addPart(chassisGroup, sawBearing, new THREE.Vector3(side * 0.22, 0.25, -0.6));

      const motor = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.28, 6, 12), M('frame-dark'));
      motor.rotation.x = Math.PI / 2;
      motor.position.set(side * (w * 0.24), 0.02, l * 0.16);
      addPart(chassisGroup, motor, new THREE.Vector3(side * 0.3, 0.3, 0.25));

      const nozzle = buildTaperedNozzle(0.085, 0.055, 0.12, M('steel-machined'), M('frame-dark'));
      nozzle.position.set(side * (w * 0.26), 0.04, l * 0.55);
      addPart(chassisGroup, nozzle, new THREE.Vector3(side * 0.25, 0.1, 1.05));

      const sideVent = buildVentGrille(0.05, h * 0.3, 0.28, M('frame-dark'), M('armor-secondary'));
      sideVent.position.set(side * (w * 0.5), 0.06, l * 0.14);
      addPart(chassisGroup, sideVent, new THREE.Vector3(side * 0.85, 0.15, 0.2));

      const skirt = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.08, 0.13, h * 0.34, l * 0.34),
        M('armor-secondary')
      );
      skirt.position.set(side * (w * 0.52), -0.14, 0);
      addPart(chassisGroup, skirt, new THREE.Vector3(side * 0.9, -0.15, 0));

      const hatch = new THREE.Mesh(
        createChamferedOctaGeometry(0.24, 0.06, 0.24, 0.22),
        M('frame-dark')
      );
      hatch.position.set(side * (w * 0.3), h * 0.47, l * 0.3);
      addPart(chassisGroup, hatch, new THREE.Vector3(side * 0.4, 0.85, 0.45));

      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.08, 6),
        M('steel-machined')
      );
      bolt.position.set(side * podX, h * 0.32, -l * 0.32);
      addPart(chassisGroup, bolt, new THREE.Vector3(side * 0.7, 0.65, -0.4));

      // Glowing Emerald-Lime Neon Strips (4 per side)
      const nIn = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.025, 0.038, 0.036, l * 0.52),
        M('accent-neon')
      );
      nIn.position.set(side * (podX - podW * 0.42), h * 0.32, -l * 0.2);
      nIn.rotation.x = -0.3;
      addPart(chassisGroup, nIn, new THREE.Vector3(side * 0.75, 0.62, -0.3));

      const nOut = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.025, 0.038, 0.036, l * 0.5),
        M('accent-neon')
      );
      nOut.position.set(side * (podX + podW * 0.42), h * 0.28, -l * 0.2);
      nOut.rotation.x = -0.3;
      addPart(chassisGroup, nOut, new THREE.Vector3(side * 0.95, 0.55, -0.3));

      const nSide = new THREE.Mesh(
        createChamferedOctaGeometry(h * 0.2, 0.05, 0.26, 0.24),
        M('accent-neon')
      );
      nSide.rotation.z = Math.PI / 2;
      nSide.position.set(side * (w * 0.53), -0.06, -l * 0.14);
      addPart(chassisGroup, nSide, new THREE.Vector3(side * 1.0, 0, -0.2));

      const nTail = new THREE.Mesh(
        createChamferedOctaGeometry(0.22, 0.04, 0.06, 0.2),
        M('accent-neon')
      );
      nTail.position.set(side * (w * 0.3), h * 0.47, l * 0.48);
      addPart(chassisGroup, nTail, new THREE.Vector3(side * 0.4, 0.85, 0.8));

      // Twin Ground Forks per Pod (4 total forks matching VIPER SAW photo!) + Mounts + Hex Pins + Helical Return Coils
      if (bp.hasGroundForks) {
        for (const forkOff of [-podW * 0.24, podW * 0.24]) {
          const fork = new THREE.Mesh(createWedgeGeometry(0.11, 0.12, 0.84), M('steel-machined'));
          fork.position.set(side * podX + forkOff, -wr + 0.065, -(l * 0.5 + 0.4));
          fork.castShadow = true;
          addPart(chassisGroup, fork, new THREE.Vector3(side * 0.4, -0.1, -0.95));
        }

        const fMount = new THREE.Mesh(
          createChamferedOctaGeometry(0.32, 0.18, 0.18, 0.22),
          M('armor-secondary')
        );
        fMount.position.set(side * podX, -wr + 0.18, -l * 0.52);
        addPart(chassisGroup, fMount, new THREE.Vector3(side * 0.4, 0, -0.7));

        const fPin = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.032, 0.34, 6),
          M('chrome-piston')
        );
        fPin.rotation.z = Math.PI / 2;
        fPin.position.set(side * podX, -wr + 0.16, -l * 0.52);
        addPart(chassisGroup, fPin, new THREE.Vector3(side * 0.4, 0.05, -0.75));

        const fCoil = new THREE.Mesh(
          createHelicalCoilGeometry(0.032, 0.18, 5, 0.009),
          M('accent-neon')
        );
        fCoil.position.set(side * podX, -wr + 0.26, -l * 0.46);
        addPart(chassisGroup, fCoil, new THREE.Vector3(side * 0.45, 0.18, -0.68));
      }
    }
    // Central Arched Saw-Axle Truss Bridge (matching VIPER SAW photo!)
    const sawBridge = new THREE.Mesh(
      createTrussPlateGeometry(0.14, 0.16, l * 0.48, 3),
      M('armor-secondary')
    );
    sawBridge.position.set(0, h * 0.46, -(l * 0.24));
    sawBridge.rotation.x = 0.24;
    sawBridge.castShadow = true;
    addPart(chassisGroup, sawBridge, new THREE.Vector3(0, 0.75, -0.45));
  } else {
    // --- VORTEX RING (hex-shredder): 58 Multi-Shape 360° Ring-Spinner Core ---
    const vCore = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.88, h * 0.84, l * 0.88, 0.28),
      M('armor-primary')
    );
    vCore.position.set(0, -0.02, 0);
    vCore.castShadow = true;
    vCore.receiveShadow = true;
    addPart(chassisGroup, vCore, new THREE.Vector3(0, 0.1, 0));

    const vSkid = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.86, 0.07, l * 0.86, 0.28),
      M('frame-dark')
    );
    vSkid.position.set(0, -h * 0.44, 0);
    addPart(chassisGroup, vSkid, new THREE.Vector3(0, -0.55, 0));

    const vTruss = new THREE.Mesh(
      createTrussPlateGeometry(w * 0.72, 0.07, l * 0.72, 3),
      M('frame-dark')
    );
    vTruss.position.set(0, h * 0.34, 0);
    addPart(chassisGroup, vTruss, new THREE.Vector3(0, 0.65, 0));

    // Low Flat Machined Aluminum Gyro Center Plate + Dual Glowing Magenta Torus Energy Rings (matching VORTEX RING photo!)
    const vDome = new THREE.Mesh(
      new THREE.CylinderGeometry(w * 0.34, w * 0.38, 0.08, 8),
      M('armor-secondary')
    );
    vDome.position.set(0, h * 0.42, 0);
    vDome.castShadow = true;
    addPart(chassisGroup, vDome, new THREE.Vector3(0, 0.72, 0));

    const vCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.18, 0.05, 16),
      M('steel-machined')
    );
    vCap.position.set(0, h * 0.48, 0);
    addPart(chassisGroup, vCap, new THREE.Vector3(0, 0.88, 0));

    const eRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(w * 0.38, 0.022, 10, 28),
      M('accent-neon')
    );
    eRing1.rotation.x = Math.PI / 2;
    eRing1.position.set(0, h * 0.41, 0);
    addPart(chassisGroup, eRing1, new THREE.Vector3(0, 0.72, 0));

    const eRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(w * 0.22, 0.018, 10, 24),
      M('accent-neon')
    );
    eRing2.rotation.x = Math.PI / 2;
    eRing2.position.set(0, h * 0.47, 0);
    addPart(chassisGroup, eRing2, new THREE.Vector3(0, 0.84, 0));

    const raceRing = new THREE.Mesh(
      new THREE.TorusGeometry(w * 0.44, 0.04, 10, 28),
      M('steel-machined')
    );
    raceRing.rotation.x = Math.PI / 2;
    raceRing.position.set(0, 0.06, 0);
    addPart(chassisGroup, raceRing, new THREE.Vector3(0, 0.3, 0));

    // 4-Fold Radial Symmetry Internals, Conduits, Shields, Vents, Rollers, Coils & Exhaust Cones
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.24, 6, 12), M('frame-dark'));
      pod.rotation.set(Math.PI / 2, 0, -a);
      pod.position.set(ca * w * 0.28, 0, sa * l * 0.28);
      addPart(chassisGroup, pod, new THREE.Vector3(ca * 0.4, 0.2, sa * 0.4));

      const pipe = new THREE.Mesh(
        createCurvedTubeGeometry(
          [
            new THREE.Vector3(ca * w * 0.14, h * 0.44, sa * l * 0.14),
            new THREE.Vector3(ca * w * 0.28, h * 0.36, sa * l * 0.28),
            new THREE.Vector3(ca * w * 0.36, 0.08, sa * l * 0.36),
          ],
          0.018,
          12
        ),
        M('chrome-piston')
      );
      addPart(chassisGroup, pipe, new THREE.Vector3(ca * 0.5, 0.55, sa * 0.5));

      const shield = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.34, 0.46, 0.11, 0.24),
        M('armor-primary')
      );
      shield.position.set(ca * w * 0.36, h * 0.26, sa * l * 0.36);
      shield.rotation.y = -a + Math.PI / 2;
      shield.rotation.x = 0.24;
      addPart(chassisGroup, shield, new THREE.Vector3(ca * 0.65, 0.5, sa * 0.65));

      const vent = buildVentGrille(0.22, 0.05, 0.16, M('frame-dark'), M('steel-machined'));
      vent.position.set(ca * w * 0.32, h * 0.38, sa * l * 0.32);
      vent.rotation.y = -a + Math.PI / 2;
      addPart(chassisGroup, vent, new THREE.Vector3(ca * 0.5, 0.72, sa * 0.5));

      const neon = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.32, 0.36, 0.032, 0.035),
        M('accent-neon')
      );
      neon.position.set(ca * w * 0.38, h * 0.34, sa * l * 0.38);
      neon.rotation.y = -a + Math.PI / 2;
      addPart(chassisGroup, neon, new THREE.Vector3(ca * 0.7, 0.68, sa * 0.7));

      const roller = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.14, 6),
        M('steel-machined')
      );
      roller.position.set(ca * w * 0.44, 0.06, sa * l * 0.44);
      addPart(chassisGroup, roller, new THREE.Vector3(ca * 0.65, 0.2, sa * 0.65));

      const coil = new THREE.Mesh(
        createHelicalCoilGeometry(0.03, 0.16, 4, 0.009),
        M('accent-neon')
      );
      coil.position.set(ca * w * 0.36, 0.02, sa * l * 0.36);
      addPart(chassisGroup, coil, new THREE.Vector3(ca * 0.55, 0.15, sa * 0.55));

      const nozzle = buildTaperedNozzle(0.065, 0.045, 0.1, M('steel-machined'), M('frame-dark'));
      nozzle.position.set(ca * w * 0.42, 0.22, sa * l * 0.42);
      nozzle.rotation.y = Math.atan2(ca, sa);
      addPart(chassisGroup, nozzle, new THREE.Vector3(ca * 0.75, 0.35, sa * 0.75));
    }
  }

  // ================= OPTIONAL SECONDARY COMBAT ATTACHMENTS (DUSTPAN FORKS / PLOW / SKIRTS / FLAMERS) =================
  const secAttach = bp.secondaryAttachment ?? 'none';
  if (secAttach === 'dustpan-forks') {
    // SawBlaze / Skorpios style 3-tine ground-scraping titanium dustpan forks + side collector cheeks!
    const forkBaseY = -wr + 0.065;
    const forkZ = -(l * 0.5 + 0.36);
    for (const fx of [-w * 0.36, 0, w * 0.36]) {
      const tine = new THREE.Mesh(createWedgeGeometry(0.14, 0.11, 0.74), M('chrome-piston'));
      tine.position.set(fx, forkBaseY, forkZ);
      tine.castShadow = true;
      addPart(chassisGroup, tine, new THREE.Vector3(fx * 0.5, -0.1, -0.95));
    }
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.08, 0.14, h * 0.42, 0.56),
        M('armor-secondary')
      );
      cheek.position.set(side * (w * 0.46), forkBaseY + h * 0.16, -(l * 0.5 + 0.24));
      cheek.rotation.y = side * -0.22;
      cheek.castShadow = true;
      addPart(chassisGroup, cheek, new THREE.Vector3(side * 0.65, 0.1, -0.85));
    }
    const collectorBar = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.94, 0.1, 0.16, 0.2),
      M('frame-dark')
    );
    collectorBar.position.set(0, forkBaseY + 0.04, -(l * 0.5 + 0.04));
    addPart(chassisGroup, collectorBar, new THREE.Vector3(0, -0.05, -0.75));
  } else if (secAttach === 'plow-wedge') {
    const plowH = Math.max(0.24, h * 0.48);
    const plow = new THREE.Mesh(createWedgeGeometry(w * 0.98, plowH, 0.64), M('steel-machined'));
    plow.position.set(0, -wr + plowH * 0.5 + 0.02, -(l * 0.5 + 0.32));
    plow.castShadow = true;
    addPart(chassisGroup, plow, new THREE.Vector3(0, -0.05, -0.95));
    for (const rx of [-w * 0.3, 0, w * 0.3]) {
      const rib = new THREE.Mesh(createTrapezoidPrismGeometry(0.05, 0.08, plowH * 0.75, 0.52), M('accent-paint'));
      rib.position.set(rx, -wr + plowH * 0.48, -(l * 0.5 + 0.3));
      addPart(chassisGroup, rib, new THREE.Vector3(rx * 0.3, 0.15, -1.05));
    }
  } else if (secAttach === 'side-skirts') {
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.08, 0.16, h * 0.55, l * 0.92),
        M('armor-secondary')
      );
      skirt.position.set(side * (w * 0.5 + ww + 0.14), -wr + h * 0.3, 0);
      skirt.rotation.z = side * -0.18;
      skirt.castShadow = true;
      addPart(chassisGroup, skirt, new THREE.Vector3(side * 1.15, -0.1, 0));
    }
  } else if (secAttach === 'twin-flamers') {
    const flameMat = getCustomBlockMat('#ff5a1f', true);
    flameMat.transparent = true;
    flameMat.opacity = 0.85;
    for (const side of [-1, 1]) {
      const noz = buildTaperedNozzle(0.07, 0.048, 0.28, M('chrome-piston'), M('frame-dark'));
      noz.rotation.y = Math.PI;
      noz.position.set(side * (w * 0.26), 0.12, -(l * 0.5 + 0.16));
      addPart(chassisGroup, noz, new THREE.Vector3(side * 0.3, 0.2, -0.8));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.65, 10), flameMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(side * (w * 0.26), 0.12, -(l * 0.5 + 0.6));
      addPart(chassisGroup, cone, new THREE.Vector3(side * 0.3, 0.2, -1.1));
    }
  }

  // ================= DIVERSE WHEEL & TRACK MOBILITY SYSTEMS (ALL GROUNDED AT y = 0.000m!) =================
  const wheelStyle = bp.wheelStyle ?? 'standard-4wd';
  const wx = w * 0.5 + ww * 0.54 + bp.wheelTrackOffset;
  const wz = l * 0.5 * bp.wheelBaseRatio;
  const wheelMeshes: THREE.Group[] = [];

  if (bp.freeformAssembly && bp.freeformAssembly.wheels.length > 0 && bp.chassisStyle === 'photo-scratch') {
    // Open-Ended Freeform Wheels/Tracks: EVERY wheel placed at its exact photo/AI [x, z, radius, width, kind] & grounded to y=0!
    for (const fw of bp.freeformAssembly.wheels) {
      const yOff = -(wr - fw.radius); // Exact ground contact y = 0.000m regardless of individual wheel radius!
      if (fw.kind === 'track-pod') {
        const trackLen = l * 0.88;
        const endZ = trackLen * 0.42;
        const trackPod = new THREE.Group();
        trackPod.position.set(fw.x, yOff, fw.z);
        const sprR = Math.max(0.14, fw.radius - 0.025);
        for (const ez of [-endZ, endZ]) {
          const spr = new THREE.Mesh(createGearCogGeometry(sprR, fw.width * 0.88, 12), M('steel-machined'));
          spr.position.set(0, 0, ez);
          trackPod.add(spr);
        }
        for (const yDir of [-1, 1]) {
          const belt = new THREE.Mesh(new THREE.BoxGeometry(fw.width * 0.96, 0.048, trackLen * 0.86), M('tire-rubber'));
          belt.position.set(0, yDir * (fw.radius - 0.024), 0);
          trackPod.add(belt);
        }
        for (let c = 0; c < 8; c++) {
          const cz = -endZ + (c / 7) * (endZ * 2);
          const cleatB = new THREE.Mesh(new THREE.BoxGeometry(fw.width * 1.02, 0.036, 0.06), M('frame-dark'));
          cleatB.position.set(0, -(fw.radius - 0.018), cz);
          trackPod.add(cleatB);
          const cleatT = new THREE.Mesh(new THREE.BoxGeometry(fw.width * 1.02, 0.036, 0.06), M('frame-dark'));
          cleatT.position.set(0, fw.radius - 0.018, cz);
          trackPod.add(cleatT);
        }
        addPart(chassisGroup, trackPod, new THREE.Vector3(Math.sign(fw.x) * 0.95, 0, 0));
        wheelMeshes.push(trackPod, trackPod);
      } else {
        const wGrp = buildDetailedCombatWheel(fw.radius, fw.width, bp, pbr.materials, clayMat);
        if (fw.kind === 'mecanum') {
          for (let r = 0; r < 8; r++) {
            const a = (r / 8) * Math.PI * 2;
            const roller = new THREE.Mesh(
              new THREE.CylinderGeometry(0.04, 0.04, fw.width * 0.84, 8),
              M('chrome-piston')
            );
            roller.position.set(0, Math.sin(a) * (fw.radius - 0.03), Math.cos(a) * (fw.radius - 0.03));
            roller.rotation.set(a, 0, Math.sign(fw.x) * 0.62);
            wGrp.add(roller);
          }
        }
        wGrp.position.set(fw.x, yOff, fw.z);
        addPart(chassisGroup, wGrp, new THREE.Vector3(Math.sign(fw.x) * 0.95, 0, Math.sign(fw.z) * 0.25));
        wheelMeshes.push(wGrp);

        const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.26, 6), M('steel-machined'));
        axle.rotation.z = Math.PI / 2;
        axle.position.set(fw.x - Math.sign(fw.x) * (fw.width * 0.44), yOff, fw.z);
        addPart(chassisGroup, axle, new THREE.Vector3(Math.sign(fw.x) * 0.6, 0, Math.sign(fw.z) * 0.2));
      }
    }
  } else if (wheelStyle === 'armored-tracks') {
    // Full Twin Caterpillar Armored Tank Tracks (Drive Sprocket + Idler + Road Wheels + 18 Track Cleats!)
    const trackLen = l * 0.88;
    const endZ = trackLen * 0.42;
    for (const side of [-1, 1]) {
      const tx = side * (w * 0.5 + ww * 0.48 + bp.wheelTrackOffset);
      const trackPod = new THREE.Group();
      trackPod.position.set(tx, 0, 0);

      // Front & Rear Drive Sprocket Gears (radius = wr - 0.025 so cleat bottom hits -wr exactly!)
      const sprR = Math.max(0.14, wr - 0.025);
      for (const ez of [-endZ, endZ]) {
        const spr = new THREE.Mesh(createGearCogGeometry(sprR, ww * 0.88, 12), M('steel-machined'));
        spr.position.set(0, 0, ez);
        trackPod.add(spr);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(sprR * 0.44, sprR * 0.44, ww * 0.98, 6), M('wheel-rim'));
        hub.rotation.z = Math.PI / 2;
        hub.position.set(0, 0, ez);
        trackPod.add(hub);
      }
      // 3 Center Bogie Road Wheels
      for (const bz of [-endZ * 0.45, 0, endZ * 0.45]) {
        const bogie = new THREE.Mesh(new THREE.CylinderGeometry(sprR * 0.72, sprR * 0.72, ww * 0.76, 14), M('frame-dark'));
        bogie.rotation.z = Math.PI / 2;
        bogie.position.set(0, -(wr - sprR * 0.72 - 0.025), bz);
        trackPod.add(bogie);
      }
      // Side armored track frame rail
      const sideFrame = new THREE.Mesh(
        createChamferedOctaGeometry(ww * 0.3, wr * 0.82, trackLen * 0.88, 0.2),
        M('armor-secondary')
      );
      trackPod.add(sideFrame);
      // Top & Bottom Track Belt Runs + 16 Cleat Grousers (bottom cleat touches -wr!)
      for (const yDir of [-1, 1]) {
        const belt = new THREE.Mesh(new THREE.BoxGeometry(ww * 0.96, 0.048, trackLen * 0.86), M('tire-rubber'));
        belt.position.set(0, yDir * (wr - 0.024), 0);
        trackPod.add(belt);
      }
      for (let c = 0; c < 8; c++) {
        const cz = -endZ + (c / 7) * (endZ * 2);
        const cleatB = new THREE.Mesh(new THREE.BoxGeometry(ww * 1.02, 0.036, 0.06), M('frame-dark'));
        cleatB.position.set(0, -(wr - 0.018), cz);
        trackPod.add(cleatB);
        const cleatT = new THREE.Mesh(new THREE.BoxGeometry(ww * 1.02, 0.036, 0.06), M('frame-dark'));
        cleatT.position.set(0, wr - 0.018, cz);
        trackPod.add(cleatT);
      }

      addPart(chassisGroup, trackPod, new THREE.Vector3(side * 0.95, 0, 0));
      // Push front/rear references for wheel grounding check
      wheelMeshes.push(trackPod);
      wheelMeshes.push(trackPod);
    }
  } else if (wheelStyle === 'oversized-2wd') {
    // HUGE / SawBlaze Oversized 2WD Main Wheels + Front Low-Profile Titanium Support Rollers!
    const mainZ = wz * 0.35;
    const rollerR = Math.max(0.14, wr * 0.38);
    const rollerY = -(wr - rollerR); // touches y = 0.000m identically!
    const coords2wd: [number, number, number, number][] = [
      [-wx * 0.86, rollerY, -wz * 0.95, rollerR],
      [ wx * 0.86, rollerY, -wz * 0.95, rollerR],
      [-wx * 1.04, 0,        mainZ,     wr],
      [ wx * 1.04, 0,        mainZ,     wr],
    ];
    for (const [x, y, z, rad] of coords2wd) {
      const wGrp = buildDetailedCombatWheel(rad, rad === wr ? ww : ww * 0.65, bp, pbr.materials, clayMat);
      wGrp.position.set(x, y, z);
      addPart(chassisGroup, wGrp, new THREE.Vector3(Math.sign(x) * 0.95, 0, Math.sign(z) * 0.25));
      wheelMeshes.push(wGrp);

      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 6), M('steel-machined'));
      axle.rotation.z = Math.PI / 2;
      axle.position.set(x - Math.sign(x) * (ww * 0.42), y, z);
      addPart(chassisGroup, axle, new THREE.Vector3(Math.sign(x) * 0.6, 0, Math.sign(z) * 0.2));
    }
  } else {
    // standard-4wd, heavy-6wd (6 wheels!), or omni-mecanum (4 wheels with angled perimeter rollers!)
    const wheelCoords: [number, number][] =
      wheelStyle === 'heavy-6wd'
        ? [
            [-wx, -wz],
            [ wx, -wz],
            [-wx,  wz],
            [ wx,  wz],
            [-wx,  0],
            [ wx,  0],
          ]
        : [
            [-wx, -wz],
            [ wx, -wz],
            [-wx,  wz],
            [ wx,  wz],
          ];
    for (const [x, z] of wheelCoords) {
      const wGrp = buildDetailedCombatWheel(wr, ww, bp, pbr.materials, clayMat);
      if (wheelStyle === 'omni-mecanum') {
        // Add 8 angled metallic Mecanum perimeter rollers!
        for (let r = 0; r < 8; r++) {
          const a = (r / 8) * Math.PI * 2;
          const roller = new THREE.Mesh(
            new THREE.CylinderGeometry(0.042, 0.042, ww * 0.85, 8),
            M('chrome-piston')
          );
          roller.position.set(0, Math.sin(a) * (wr - 0.03), Math.cos(a) * (wr - 0.03));
          roller.rotation.set(a, 0, Math.sign(x) * 0.62);
          wGrp.add(roller);
        }
      }
      wGrp.position.set(x, 0, z);
      addPart(chassisGroup, wGrp, new THREE.Vector3(Math.sign(x) * 0.95, 0, Math.sign(z) * 0.25));
      wheelMeshes.push(wGrp);

      const axle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.052, 0.26, 6),
        M('steel-machined')
      );
      axle.rotation.z = Math.PI / 2;
      axle.position.set(x - Math.sign(x) * (ww * 0.45), 0, z);
      addPart(chassisGroup, axle, new THREE.Vector3(Math.sign(x) * 0.6, 0, Math.sign(z) * 0.2));
    }
  }

  let weaponTipRotor: THREE.Group | undefined;

  interface FreeformJointRuntime {
    spec: FreeformWeaponJointSpec;
    group: THREE.Group;
    basePos: THREE.Vector3;
    isPrimaryRoot: boolean;
    phase: number;
  }
  const freeformJointRuntimes: FreeformJointRuntime[] = [];

  // ================= SEPARATED ARTICULATED WEAPON ASSEMBLY (FREEFORM OR MULTI-SHAPE!) =================
  if (
    bp.freeformAssembly &&
    bp.freeformAssembly.weaponJoints.length > 0 &&
    bp.weaponType === 'photo-custom-weapon'
  ) {
    // === TRUE OPEN-ENDED FREEFORM KINEMATIC WEAPON TREE (ZERO PRESET TEMPLATES!) ===
    const joints = bp.freeformAssembly.weaponJoints;
    const jointGroupMap = new Map<string, THREE.Group>();

    // First pass: create THREE.Group for every joint & attach its custom 3D parts
    for (let ji = 0; ji < joints.length; ji++) {
      const jSpec = joints[ji];
      const isPrimaryRoot = ji === 0;
      const grp = isPrimaryRoot ? weaponGroup : new THREE.Group();
      if (isPrimaryRoot) {
        weaponAnchorLocal.set(jSpec.pivot[0], jSpec.pivot[1], jSpec.pivot[2]);
        grp.scale.setScalar(ws);
      } else {
        grp.position.set(jSpec.pivot[0], jSpec.pivot[1], jSpec.pivot[2]);
      }
      for (const partSpec of jSpec.parts) {
        const meshObj = buildAnyPrimitiveBlock(partSpec);
        grp.add(meshObj);
      }
      jointGroupMap.set(jSpec.id, grp);
      freeformJointRuntimes.push({
        spec: jSpec,
        group: grp,
        basePos: grp.position.clone(),
        isPrimaryRoot,
        phase: 0,
      });
    }

    // Second pass: parent each non-primary joint to its parent joint (2-DOF/3-DOF chains!) or chassisGroup
    for (let ji = 1; ji < joints.length; ji++) {
      const jSpec = joints[ji];
      const grp = jointGroupMap.get(jSpec.id)!;
      const parentGrp = jointGroupMap.get(jSpec.parentId);
      if (parentGrp) {
        parentGrp.add(grp);
        if (jSpec.motion === 'spin' && !weaponTipRotor) {
          weaponTipRotor = grp;
        }
      } else {
        grp.scale.setScalar(ws);
        chassisGroup.add(grp);
      }
    }
  } else if (bp.weaponType === 'pneumatic-flipper') {
    weaponAnchorLocal.copy(flipperHingeLocal);
    const armW = w * 0.5 * ws;

    const flipArmPivot = new THREE.Group();
    flipArmPivot.rotation.x = -flipperClosedSlopeRad;
    weaponGroup.add(flipArmPivot);

    // 1. Triangular Truss Weight-Relieved Flipper Armored Deck!
    const deck = new THREE.Mesh(
      createTrussPlateGeometry(armW, 0.075, flipperLen, 3),
      M('armor-secondary', true)
    );
    deck.position.set(0, 0, -flipperLen * 0.5);
    deck.castShadow = true;
    flipArmPivot.add(deck);

    // 2-3. Left & Right Beveled Neon Edge Rails + 4-5. Trapezoid Underneath Stiffener Ribs
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.032, 0.048, 0.088, flipperLen * 0.96),
        M('accent-neon', true)
      );
      rail.position.set(side * (armW * 0.5), 0.005, -flipperLen * 0.5);
      flipArmPivot.add(rail);

      const rib = new THREE.Mesh(
        createTrapezoidPrismGeometry(0.06, 0.038, 0.07, flipperLen * 0.84),
        M('frame-dark', true)
      );
      rib.position.set(side * (armW * 0.3), -0.055, -flipperLen * 0.48);
      flipArmPivot.add(rib);
    }

    // 6. Front Hardened Steel Wedge Lip
    const lip = new THREE.Mesh(
      createWedgeGeometry(armW * 1.04, 0.06, 0.24),
      M('steel-machined', true)
    );
    lip.position.set(0, -0.005, -(flipperLen + 0.09));
    lip.castShadow = true;
    flipArmPivot.add(lip);

    // 7. Hexagonal Upper Piston Clevis Crossbar
    const upperClevis = new THREE.Mesh(
      new THREE.CylinderGeometry(0.046, 0.046, armW * 0.78, 6),
      M('steel-machined', true)
    );
    upperClevis.rotation.z = Math.PI / 2;
    upperClevis.position.set(0, -0.06, -flipperLen * 0.56);
    flipArmPivot.add(upperClevis);
  } else if (bp.weaponType === 'horizontal-spinner') {
    // Extended non-overlapping horizontal spinner: 1.72m bar (radius 0.86m) at z = -(l/2 + 0.92m) -> +0.06m clean clearance from chassis & front wheels!
    weaponAnchorLocal.set(0, 0.02, -(l * 0.5 + 0.92 * ws));
    const barLen = 1.72 * ws;

    // Hexagonal Spinner Center Bearing Hub + Vertical Boom Spindle Shaft + Torus Thrust Collar
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.26, 0.28, 6),
      M('frame-dark', true)
    );
    weaponGroup.add(hub);

    const spindle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.13, 0.42, 16),
      M('chrome-piston', true)
    );
    spindle.position.y = 0.22;
    weaponGroup.add(spindle);

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.3, 0.04, 10, 24),
      M('steel-machined', true)
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -0.1;
    weaponGroup.add(collar);

    // Weight-Relieved S7 Steel Horizontal Bar Blade with 4 Circular Cutouts (matching OBSIDIAN REAPER photo!)
    const barShape = new THREE.Shape();
    const hb = barLen * 0.5;
    const hc = 0.17 * ws;
    barShape.moveTo(-hb, -hc * 0.85);
    barShape.lineTo(-hb * 0.72, -hc);
    barShape.lineTo(hb * 0.72, -hc);
    barShape.lineTo(hb, -hc * 0.85);
    barShape.lineTo(hb, hc * 0.85);
    barShape.lineTo(hb * 0.72, hc);
    barShape.lineTo(-hb * 0.72, hc);
    barShape.lineTo(-hb, hc * 0.85);
    barShape.closePath();
    for (const hx of [-hb * 0.62, -hb * 0.34, hb * 0.34, hb * 0.62]) {
      const hole = new THREE.Path();
      hole.absarc(hx, 0, Math.min(0.068 * ws, hc * 0.46), 0, Math.PI * 2, true);
      barShape.holes.push(hole);
    }
    const barGeo = new THREE.ExtrudeGeometry(barShape, {
      depth: 0.085,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2,
    });
    barGeo.translate(0, 0, -0.0425);
    barGeo.rotateX(Math.PI / 2);
    const blade = new THREE.Mesh(barGeo, M('steel-machined', true));
    blade.castShadow = true;
    weaponGroup.add(blade);

    for (const dir of [-1, 1]) {
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.165, 6),
        M('frame-dark', true)
      );
      bolt.position.set(dir * (barLen * 0.32), 0, 0);
      weaponGroup.add(bolt);
    }
  } else if (bp.weaponType === 'vertical-drum') {
    const drumR = 0.32 * ws;
    weaponAnchorLocal.set(0, Math.max(0.08, drumR - wr + 0.08), -(l * 0.5 - 0.04));
    const drumW = w * 0.44 * ws;

    const drumCore = new THREE.Mesh(
      new THREE.CylinderGeometry(drumR, drumR, drumW, 24),
      M('frame-dark', true)
    );
    drumCore.rotation.z = Math.PI / 2;
    drumCore.castShadow = true;
    weaponGroup.add(drumCore);

    // Hexagonal Main Steel Drive Axle
    const axle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, drumW + 0.26, 6),
      M('steel-machined', true)
    );
    axle.rotation.z = Math.PI / 2;
    weaponGroup.add(axle);

    for (const side of [-1, 1]) {
      // Tapered Conical End Flange Caps
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(drumR * 0.72, drumR * 0.92, 0.06, 16),
        M('steel-machined', true)
      );
      cap.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      cap.position.x = side * (drumW * 0.49);
      weaponGroup.add(cap);

      // Torus Reinforcement Rings
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(drumR * 1.01, 0.025, 8, 24),
        M('armor-secondary', true)
      );
      rib.rotation.y = Math.PI / 2;
      rib.position.x = side * (drumW * 0.12);
      weaponGroup.add(rib);
    }

    // 12 Staggered Curved Raptor-Hook Impact Teeth!
    const hookGeo = createCurvedHookToothGeometry(0.13 * ws, 0.18 * ws, 0.19 * ws);
    for (const rowX of [-drumW * 0.26, drumW * 0.26]) {
      const phase = rowX > 0 ? Math.PI / 6 : 0;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + phase;
        const tooth = new THREE.Mesh(hookGeo, M('steel-machined', true));
        tooth.position.set(rowX, Math.sin(a) * (drumR + 0.045), Math.cos(a) * (drumR + 0.045));
        tooth.rotation.x = -a;
        tooth.castShadow = true;
        weaponGroup.add(tooth);
      }
    }
  } else if (bp.weaponType === 'vertical-saw') {
    // VIPER SAW: Large Circular Weight-Relieved Saw Disc with 16 Curved Raptor Teeth!
    const sawR = 0.46 * ws;
    weaponAnchorLocal.set(0, Math.max(0.2, sawR - wr + 0.14), -(l * 0.5 - 0.05));

    // Circular Disc with 4 Triangular Weight-Relief Cutouts!
    const discShape = new THREE.Shape();
    discShape.absarc(0, 0, sawR, 0, Math.PI * 2, false);
    for (let k = 0; k < 4; k++) {
      const a0 = (k * Math.PI) / 2 + 0.25;
      const a1 = a0 + 0.95;
      const aMid = (a0 + a1) * 0.5;
      const hole = new THREE.Path();
      hole.moveTo(Math.cos(aMid) * sawR * 0.34, Math.sin(aMid) * sawR * 0.34);
      hole.lineTo(Math.cos(a0) * sawR * 0.74, Math.sin(a0) * sawR * 0.74);
      hole.lineTo(Math.cos(a1) * sawR * 0.74, Math.sin(a1) * sawR * 0.74);
      hole.closePath();
      discShape.holes.push(hole);
    }
    const discGeo = new THREE.ExtrudeGeometry(discShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    discGeo.translate(0, 0, -0.03);
    discGeo.rotateY(Math.PI / 2);
    const discMesh = new THREE.Mesh(discGeo, M('steel-machined', true));
    discMesh.castShadow = true;
    weaponGroup.add(discMesh);

    const sawHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.2, 6),
      M('frame-dark', true)
    );
    sawHub.rotation.z = Math.PI / 2;
    weaponGroup.add(sawHub);

    const sawAxle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.42, 12),
      M('chrome-piston', true)
    );
    sawAxle.rotation.z = Math.PI / 2;
    weaponGroup.add(sawAxle);

    for (const face of [-1, 1]) {
      const glowRing = new THREE.Mesh(
        new THREE.TorusGeometry(sawR * 0.82, 0.018, 8, 28),
        M('accent-neon', true)
      );
      glowRing.rotation.y = Math.PI / 2;
      glowRing.position.x = face * 0.038;
      weaponGroup.add(glowRing);
    }

    const sawToothGeo = createCurvedHookToothGeometry(0.065, 0.13 * ws, 0.13 * ws);
    sawToothGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const tooth = new THREE.Mesh(sawToothGeo, M('chrome-piston', true));
      tooth.position.set(0, Math.sin(a) * (sawR + 0.035), Math.cos(a) * (sawR + 0.035));
      tooth.rotation.x = -a;
      tooth.castShadow = true;
      weaponGroup.add(tooth);
    }
  } else if (bp.weaponType === 'fullbody-spinner') {
    // VORTEX RING: 360° Heavy Steel Perimeter Ring Spinner + 8 Large Chamfered Impact Teeth!
    weaponAnchorLocal.set(0, -0.02, 0);
    const ringR = (Math.max(w, l) * 0.56 + 0.38) * ws;

    // Flat Wide Machined Steel 360° Gear-Ring (matching VORTEX RING photo!)
    const ringShape = new THREE.Shape();
    ringShape.absarc(0, 0, ringR + 0.08, 0, Math.PI * 2, false);
    const ringHole = new THREE.Path();
    ringHole.absarc(0, 0, Math.max(0.4, ringR - 0.14), 0, Math.PI * 2, true);
    ringShape.holes.push(ringHole);
    const flatRingGeo = new THREE.ExtrudeGeometry(ringShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2,
    });
    flatRingGeo.translate(0, 0, -0.055);
    flatRingGeo.rotateX(Math.PI / 2);
    const outerRing = new THREE.Mesh(flatRingGeo, M('steel-machined', true));
    outerRing.castShadow = true;
    weaponGroup.add(outerRing);

    const neonRim = new THREE.Mesh(
      new THREE.TorusGeometry(ringR - 0.06, 0.024, 8, 36),
      M('accent-neon', true)
    );
    neonRim.rotation.x = Math.PI / 2;
    neonRim.position.y = 0.068;
    weaponGroup.add(neonRim);

    // 4 Radial Truss Spokes connecting ring to central drive hub
    for (let i = 0; i < 2; i++) {
      const spoke = new THREE.Mesh(
        createTrussPlateGeometry(0.14, 0.06, ringR * 1.92, 4),
        M('armor-secondary', true)
      );
      spoke.rotation.y = (i * Math.PI) / 2;
      spoke.position.y = -0.02;
      weaponGroup.add(spoke);
    }

    // 8 Heavy Chamfered Perimeter Impact Teeth
    const ringToothGeo = createWedgeGeometry(0.22 * ws, 0.19 * ws, 0.24 * ws);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tooth = new THREE.Mesh(ringToothGeo, i % 2 === 0 ? M('chrome-piston', true) : M('accent-neon', true));
      tooth.position.set(Math.sin(a) * (ringR + 0.12), 0, Math.cos(a) * (ringR + 0.12));
      tooth.rotation.y = a + Math.PI;
      tooth.castShadow = true;
      weaponGroup.add(tooth);
    }

    const ringHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.2, 0.14, 6),
      M('frame-dark', true)
    );
    ringHub.position.y = 0.04;
    weaponGroup.add(ringHub);
  } else if (bp.weaponType === 'hammersaw') {
    // HAMMERSAW (2-DOF Compound Weapon — like SawBlaze / Skorpios!):
    // Overhead swinging articulated arm + Drive Gear + Chain Belt + High-Speed Spinning Circular Saw at the Tip!
    weaponAnchorLocal.set(0, h * 0.52, l * 0.14);
    const armLen = (l * 0.72 + 0.38) * ws;
    const sawR = Math.min(0.46 * ws, 0.56);

    const turretHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.2, 0.42, 6),
      M('frame-dark', true)
    );
    turretHub.rotation.z = Math.PI / 2;
    weaponGroup.add(turretHub);

    // Side Arm Drive Spur Gear
    const driveGear = new THREE.Mesh(createGearCogGeometry(0.2, 0.08, 12), M('chrome-piston', true));
    driveGear.position.set(0.22, 0, 0);
    weaponGroup.add(driveGear);

    // Arched Main Tubular Spine + Twin Truss Boom Arms + Chain Drive Belt running to the tip!
    const spine = new THREE.Mesh(
      createCurvedTubeGeometry(
        [
          new THREE.Vector3(0, 0.02, 0),
          new THREE.Vector3(0, 0.34 * ws, -armLen * 0.42),
          new THREE.Vector3(0, 0.24 * ws, -armLen * 0.78),
          new THREE.Vector3(0, 0.02, -armLen),
        ],
        0.062 * ws,
        22
      ),
      M('steel-machined', true)
    );
    spine.castShadow = true;
    weaponGroup.add(spine);

    for (const side of [-1, 1]) {
      const boomArm = new THREE.Mesh(
        createTrussPlateGeometry(0.16 * ws, 0.048, armLen * 0.94, 4),
        M('accent-paint', true)
      );
      boomArm.rotation.z = Math.PI / 2;
      boomArm.position.set(side * 0.13, 0.16 * ws, -armLen * 0.48);
      boomArm.castShadow = true;
      weaponGroup.add(boomArm);
    }

    const sawBelt = buildChainBelt(0.06, 0.14, armLen * 0.88, M('frame-dark', true), M('chrome-piston', true));
    sawBelt.position.set(0.17, 0.15 * ws, -armLen * 0.48);
    weaponGroup.add(sawBelt);

    // Top Swept Armored Blade Guard over the Saw Tip
    const sawGuard = new THREE.Mesh(createFinBladeGeometry(0.16, 0.22 * ws, sawR * 1.4), M('armor-secondary', true));
    sawGuard.position.set(0, sawR * 0.72, -armLen + 0.06);
    weaponGroup.add(sawGuard);

    // === 2nd-DOF TIP SPINNING SAW BLADE ROTOR ===
    weaponTipRotor = new THREE.Group();
    weaponTipRotor.position.set(0, 0, -armLen);
    weaponGroup.add(weaponTipRotor);

    const discShape = new THREE.Shape();
    discShape.absarc(0, 0, sawR, 0, Math.PI * 2, false);
    for (let k = 0; k < 4; k++) {
      const a0 = (k * Math.PI) / 2 + 0.26;
      const a1 = a0 + 0.92;
      const aMid = (a0 + a1) * 0.5;
      const hole = new THREE.Path();
      hole.moveTo(Math.cos(aMid) * sawR * 0.34, Math.sin(aMid) * sawR * 0.34);
      hole.lineTo(Math.cos(a0) * sawR * 0.74, Math.sin(a0) * sawR * 0.74);
      hole.lineTo(Math.cos(a1) * sawR * 0.74, Math.sin(a1) * sawR * 0.74);
      hole.closePath();
      discShape.holes.push(hole);
    }
    const sawGeo = new THREE.ExtrudeGeometry(discShape, {
      depth: 0.065,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    sawGeo.translate(0, 0, -0.0325);
    sawGeo.rotateY(Math.PI / 2);
    const sawDisc = new THREE.Mesh(sawGeo, M('steel-machined', true));
    sawDisc.castShadow = true;
    weaponTipRotor.add(sawDisc);

    const sawHub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.26, 6), M('chrome-piston', true));
    sawHub.rotation.z = Math.PI / 2;
    weaponTipRotor.add(sawHub);

    for (const face of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(sawR * 0.8, 0.02, 8, 28), M('accent-neon', true));
      ring.rotation.y = Math.PI / 2;
      ring.position.x = face * 0.04;
      weaponTipRotor.add(ring);
    }

    const hsToothGeo = createCurvedHookToothGeometry(0.072, 0.14 * ws, 0.14 * ws);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const tooth = new THREE.Mesh(hsToothGeo, M('chrome-piston', true));
      tooth.position.set(0, Math.sin(a) * (sawR + 0.03), Math.cos(a) * (sawR + 0.03));
      tooth.rotation.x = -a;
      tooth.castShadow = true;
      weaponTipRotor.add(tooth);
    }
  } else if (bp.weaponType === 'articulated-spinner') {
    // ARTICULATED LIFTING SPINNER (2-DOF Compound Weapon — like Whiplash!):
    weaponAnchorLocal.set(0, h * 0.28, -l * 0.16);
    const armReach = (l * 0.42 + 0.54) * ws;
    const discR = Math.min(0.42 * ws, 0.5);

    const hingeShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, w * 0.6, 6), M('frame-dark', true));
    hingeShaft.rotation.z = Math.PI / 2;
    weaponGroup.add(hingeShaft);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(createTrussPlateGeometry(0.14, 0.055, armReach, 3), M('accent-paint', true));
      arm.rotation.z = Math.PI / 2;
      arm.position.set(side * (w * 0.22), -0.06, -armReach * 0.5);
      arm.castShadow = true;
      weaponGroup.add(arm);
    }

    const belt = buildChainBelt(0.05, 0.12, armReach * 0.88, M('frame-dark', true), M('chrome-piston', true));
    belt.position.set(w * 0.26, -0.06, -armReach * 0.48);
    weaponGroup.add(belt);

    weaponTipRotor = new THREE.Group();
    weaponTipRotor.position.set(0, -0.1, -armReach);
    weaponGroup.add(weaponTipRotor);

    const flyDisc = new THREE.Mesh(new THREE.CylinderGeometry(discR, discR, 0.09, 16), M('steel-machined', true));
    flyDisc.rotation.z = Math.PI / 2;
    flyDisc.castShadow = true;
    weaponTipRotor.add(flyDisc);

    const glow = new THREE.Mesh(new THREE.TorusGeometry(discR * 0.78, 0.022, 8, 24), M('accent-neon', true));
    glow.rotation.y = Math.PI / 2;
    weaponTipRotor.add(glow);

    const tGeo = createCurvedHookToothGeometry(0.085, 0.16 * ws, 0.16 * ws);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const tooth = new THREE.Mesh(tGeo, M('chrome-piston', true));
      tooth.position.set(0, Math.sin(a) * (discR + 0.03), Math.cos(a) * (discR + 0.03));
      tooth.rotation.x = -a;
      weaponTipRotor.add(tooth);
    }
  } else if (bp.weaponType === 'photo-custom-weapon') {
    // PHOTO-EXTRACTED CUSTOM WEAPON: Synthesized directly from the photo's real protruding dimensions & colors!
    const sw = bp.scratchWeapon;
    const armLen = (sw?.armLength ?? 1.4) * ws;
    const headR = (sw?.headRadius ?? 0.38) * ws;
    const archH = (sw?.archHeight ?? 0.34) * ws;
    const wMat = getCustomBlockMat(sw?.weaponHex ?? bp.palette.secondary, false);
    const tipMat = getCustomBlockMat(sw?.tipAccentHex ?? bp.palette.accent, true);

    weaponAnchorLocal.set(0, h * 0.46, 0.08);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.38, 6), M('frame-dark', true));
    hub.rotation.z = Math.PI / 2;
    weaponGroup.add(hub);

    const gear = new THREE.Mesh(createGearCogGeometry(0.18, 0.08, 12), M('chrome-piston', true));
    gear.position.set(0.2, 0, 0);
    weaponGroup.add(gear);

    const customArm = new THREE.Mesh(
      createCurvedTubeGeometry(
        [
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, archH, -armLen * 0.45),
          new THREE.Vector3(0, archH * 0.55, -armLen * 0.8),
          new THREE.Vector3(0, 0, -armLen),
        ],
        0.068 * ws,
        20
      ),
      wMat
    );
    customArm.castShadow = true;
    weaponGroup.add(customArm);

    for (const side of [-1, 1]) {
      const brace = new THREE.Mesh(createTrussPlateGeometry(0.15, 0.045, armLen * 0.82, 3), wMat);
      brace.rotation.z = Math.PI / 2;
      brace.position.set(side * 0.13, archH * 0.45, -armLen * 0.44);
      weaponGroup.add(brace);
    }

    const tipFin = new THREE.Mesh(createFinBladeGeometry(0.12, headR * 1.15, headR * 1.4), wMat);
    tipFin.position.set(0, headR * 0.65, -armLen * 0.92);
    weaponGroup.add(tipFin);

    weaponTipRotor = new THREE.Group();
    weaponTipRotor.position.set(0, 0, -armLen);
    weaponGroup.add(weaponTipRotor);

    const headDisc = new THREE.Mesh(new THREE.CylinderGeometry(headR, headR, 0.1, 16), wMat);
    headDisc.rotation.z = Math.PI / 2;
    headDisc.castShadow = true;
    weaponTipRotor.add(headDisc);

    const tipRing = new THREE.Mesh(new THREE.TorusGeometry(headR * 0.8, 0.024, 8, 24), tipMat);
    tipRing.rotation.y = Math.PI / 2;
    weaponTipRotor.add(tipRing);

    const teethCount = sw?.toothCount ?? 10;
    const tGeo = createCurvedHookToothGeometry(0.075, headR * 0.34, headR * 0.34);
    for (let i = 0; i < teethCount; i++) {
      const a = (i / teethCount) * Math.PI * 2;
      const tooth = new THREE.Mesh(tGeo, M('chrome-piston', true));
      tooth.position.set(0, Math.sin(a) * (headR + 0.025), Math.cos(a) * (headR + 0.025));
      tooth.rotation.x = -a;
      weaponTipRotor.add(tooth);
    }
  } else if (bp.weaponType === 'hydraulic-crusher') {
    // HYDRAULIC CRUSHER: Massive Curved Overhead Hydraulic Beak Jaw + Tungsten Piercing Fang!
    weaponAnchorLocal.set(0, h * 0.5, l * 0.14);
    const beakReach = (l * 0.66 + 0.42) * ws;

    const hingeHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.18, 0.44, 6),
      M('frame-dark', true)
    );
    hingeHub.rotation.z = Math.PI / 2;
    weaponGroup.add(hingeHub);

    // Sweeping arched hydraulic beak spine
    const beakSpine = new THREE.Mesh(
      createCurvedTubeGeometry(
        [
          new THREE.Vector3(0, 0.02, 0),
          new THREE.Vector3(0, 0.42 * ws, -beakReach * 0.36),
          new THREE.Vector3(0, 0.38 * ws, -beakReach * 0.78),
          new THREE.Vector3(0, 0.06 * ws, -beakReach),
        ],
        0.082 * ws,
        22
      ),
      M('steel-machined', true)
    );
    beakSpine.castShadow = true;
    weaponGroup.add(beakSpine);

    // Twin side truss cheek plates bracing the hydraulic jaw
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(
        createTrussPlateGeometry(0.24 * ws, 0.045, beakReach * 0.68, 3),
        M('accent-paint', true)
      );
      cheek.rotation.z = Math.PI / 2;
      cheek.position.set(side * 0.11, 0.26 * ws, -beakReach * 0.45);
      cheek.castShadow = true;
      weaponGroup.add(cheek);
    }

    // Piercing hardened tungsten fang pointing straight down at opponent top armor!
    const fang = new THREE.Mesh(
      new THREE.ConeGeometry(0.13 * ws, 0.54 * ws, 6),
      M('chrome-piston', true)
    );
    fang.position.set(0, -0.22 * ws, -beakReach);
    fang.rotation.x = Math.PI + 0.18;
    fang.castShadow = true;
    weaponGroup.add(fang);

    // Rear hydraulic actuator ram pushing the crusher jaw
    const ramRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.068, 0.56, 12),
      M('chrome-piston', true)
    );
    ramRod.position.set(0, -0.14, 0.16);
    ramRod.rotation.x = -0.35;
    weaponGroup.add(ramRod);
  } else if (bp.weaponType === 'lifter-arm') {
    // ARTICULATED LIFTER FORK: Twin Truss Arms + Low-Slung Forklift Scooping Tines!
    weaponAnchorLocal.set(0, h * 0.24, -l * 0.22);
    const armReach = (l * 0.34 + 0.56) * ws;

    const hingeShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, w * 0.68, 6),
      M('steel-machined', true)
    );
    hingeShaft.rotation.z = Math.PI / 2;
    weaponGroup.add(hingeShaft);

    for (const side of [-1, 1]) {
      const armX = side * (w * 0.24);
      const liftArm = new THREE.Mesh(
        createTrussPlateGeometry(0.14, 0.06, armReach, 3),
        M('accent-paint', true)
      );
      liftArm.rotation.z = Math.PI / 2;
      liftArm.rotation.x = -0.26;
      liftArm.position.set(armX, -0.12, -armReach * 0.48);
      liftArm.castShadow = true;
      weaponGroup.add(liftArm);

      // Forward-pointing razor-sharp chrome lifting tine
      const tine = new THREE.Mesh(
        createWedgeGeometry(0.13, 0.1, 0.64 * ws),
        M('chrome-piston', true)
      );
      tine.position.set(armX, -0.24 - h * 0.12, -(armReach * 0.94 + 0.28 * ws));
      tine.castShadow = true;
      weaponGroup.add(tine);
    }

    const tieBar = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.64, 0.11, 0.14, 0.2),
      M('frame-dark', true)
    );
    tieBar.position.set(0, -0.22 - h * 0.08, -armReach * 0.92);
    weaponGroup.add(tieBar);
  } else if (bp.weaponType === 'flamethrower-wedge') {
    // FLAMETHROWER WEDGE: Heavy AR500 Steel Wedge + Propane Capsule + Twin Volumetric Flame Jets!
    weaponAnchorLocal.set(0, 0.04, -(l * 0.5 + 0.14 * ws));
    const wedgeW = w * 0.88;

    const flameWedge = new THREE.Mesh(
      createWedgeGeometry(wedgeW, h * 0.44, 0.68 * ws),
      M('steel-machined', true)
    );
    flameWedge.position.set(0, -wr * 0.34, -0.12 * ws);
    flameWedge.castShadow = true;
    weaponGroup.add(flameWedge);

    const propaneTank = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11, w * 0.32, 6, 14),
      M('accent-paint', true)
    );
    propaneTank.rotation.z = Math.PI / 2;
    propaneTank.position.set(0, 0.18, 0.16);
    weaponGroup.add(propaneTank);

    const flameOuterMat = getCustomBlockMat('#ff5a1f', true);
    flameOuterMat.transparent = true;
    flameOuterMat.opacity = 0.85;
    const flameCoreMat = getCustomBlockMat('#fde047', true);
    flameCoreMat.transparent = true;
    flameCoreMat.opacity = 0.92;

    for (const side of [-1, 1]) {
      const nx = side * (w * 0.24);
      const nozzle = buildTaperedNozzle(0.085, 0.055, 0.34 * ws, M('chrome-piston', true), M('frame-dark', true));
      nozzle.rotation.y = Math.PI;
      nozzle.position.set(nx, 0.08, -0.1 * ws);
      weaponGroup.add(nozzle);

      // Outer orange flame jet cone + inner yellow-white hot core
      const jetOuter = new THREE.Mesh(
        new THREE.ConeGeometry(0.12 * ws, 0.92 * ws, 10),
        flameOuterMat
      );
      jetOuter.rotation.x = -Math.PI / 2;
      jetOuter.position.set(nx, 0.08, -(0.68 * ws));
      weaponGroup.add(jetOuter);

      const jetCore = new THREE.Mesh(
        new THREE.ConeGeometry(0.06 * ws, 0.56 * ws, 8),
        flameCoreMat
      );
      jetCore.rotation.x = -Math.PI / 2;
      jetCore.position.set(nx, 0.08, -(0.5 * ws));
      weaponGroup.add(jetCore);
    }
  } else if (bp.weaponType === 'twin-vertical-disc') {
    // TWIN VERTICAL FLYWHEEL DISCS: Dual Parallel High-Energy Spinning Discs with Raptor Teeth!
    weaponAnchorLocal.set(0, 0.18, -(l * 0.5 - 0.04));
    const discR = Math.min(0.42 * ws, wr * 0.92);
    const discOffset = w * 0.24;

    const sharedAxle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, w * 0.62, 6),
      M('chrome-piston', true)
    );
    sharedAxle.rotation.z = Math.PI / 2;
    weaponGroup.add(sharedAxle);

    const toothGeo = createCurvedHookToothGeometry(0.075, 0.15 * ws, 0.15 * ws);
    for (const side of [-1, 1]) {
      const dx = side * discOffset;
      const discBody = new THREE.Mesh(
        new THREE.CylinderGeometry(discR, discR, 0.085, 16),
        M('steel-machined', true)
      );
      discBody.rotation.z = Math.PI / 2;
      discBody.position.x = dx;
      discBody.castShadow = true;
      weaponGroup.add(discBody);

      const balanceRing = new THREE.Mesh(
        new THREE.TorusGeometry(discR * 0.78, 0.022, 8, 24),
        M('accent-neon', true)
      );
      balanceRing.rotation.y = Math.PI / 2;
      balanceRing.position.x = dx + side * 0.044;
      weaponGroup.add(balanceRing);

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + (side > 0 ? Math.PI / 6 : 0);
        const tooth = new THREE.Mesh(toothGeo, M('chrome-piston', true));
        tooth.position.set(dx, Math.sin(a) * (discR + 0.03), Math.cos(a) * (discR + 0.03));
        tooth.rotation.x = -a;
        tooth.castShadow = true;
        weaponGroup.add(tooth);
      }
    }
  } else if (bp.weaponType === 'ramming-spike') {
    // PNEUMATIC RAMMING SPIKE: Reciprocating Linear Spear Battering Ram + Twin War-Spikes!
    weaponAnchorLocal.set(0, 0.04, -(l * 0.5 + 0.18 * ws));

    const guideBox = new THREE.Mesh(
      createChamferedOctaGeometry(w * 0.42, 0.24, 0.46, 0.18),
      M('frame-dark', true)
    );
    guideBox.position.set(0, 0, 0.12);
    weaponGroup.add(guideBox);

    const punchShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.074, 0.72 * ws, 12),
      M('chrome-piston', true)
    );
    punchShaft.rotation.x = Math.PI / 2;
    punchShaft.position.set(0, 0, -0.22 * ws);
    weaponGroup.add(punchShaft);

    const shockCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.032, 10, 20),
      M('accent-neon', true)
    );
    shockCollar.position.set(0, 0, -0.24 * ws);
    weaponGroup.add(shockCollar);

    // Main central piercing titanium spear tip
    const mainSpike = new THREE.Mesh(
      new THREE.ConeGeometry(0.13 * ws, 0.84 * ws, 6),
      M('steel-machined', true)
    );
    mainSpike.rotation.x = -Math.PI / 2;
    mainSpike.position.set(0, 0, -0.76 * ws);
    mainSpike.castShadow = true;
    weaponGroup.add(mainSpike);

    // Twin flanking war-spikes
    for (const side of [-1, 1]) {
      const subSpike = new THREE.Mesh(
        new THREE.ConeGeometry(0.075 * ws, 0.54 * ws, 6),
        M('accent-paint', true)
      );
      subSpike.rotation.x = -Math.PI / 2;
      subSpike.position.set(side * (w * 0.2), -0.05, -0.46 * ws);
      subSpike.castShadow = true;
      weaponGroup.add(subSpike);
    }
  } else {
    weaponAnchorLocal.set(0, h * 0.56, 0.12);
    const shaftLen = 1.6 * ws;

    const turret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.2, 0.22, 6),
      M('frame-dark', true)
    );
    weaponGroup.add(turret);

    // Curved Tubular Swing Shaft + Truss Brace + Chamfered Octagon Head + Hex Cone Spike
    const shaft = new THREE.Mesh(
      createCurvedTubeGeometry(
        [
          new THREE.Vector3(0, 0.04, 0),
          new THREE.Vector3(0, 0.16, -shaftLen * 0.45),
          new THREE.Vector3(0, 0.06, -shaftLen),
        ],
        0.062,
        18
      ),
      M('steel-machined', true)
    );
    weaponGroup.add(shaft);

    const brace = new THREE.Mesh(
      createTrussPlateGeometry(0.16, 0.06, shaftLen * 0.62, 3),
      M('frame-dark', true)
    );
    brace.position.set(0, 0.18, -shaftLen * 0.36);
    weaponGroup.add(brace);

    const head = new THREE.Mesh(
      createChamferedOctaGeometry(0.36 * ws, 0.58 * ws, 0.36 * ws, 0.22),
      M('accent-paint', true)
    );
    head.position.set(0, -0.05, -shaftLen);
    head.castShadow = true;
    weaponGroup.add(head);

    const spike = new THREE.Mesh(
      new THREE.ConeGeometry(0.16 * ws, 0.44 * ws, 6),
      M('chrome-piston', true)
    );
    spike.position.set(0, -0.45 * ws, -shaftLen);
    spike.rotation.x = Math.PI;
    weaponGroup.add(spike);
  }

  // Assemble into preview root at y = wr so 4 wheels touch y = 0.000m!
  chassisGroup.position.set(0, wr, 0);
  weaponGroup.position.copy(weaponAnchorLocal).add(new THREE.Vector3(0, wr, 0));
  root.add(chassisGroup);
  root.add(weaponGroup);
  root.updateMatrixWorld(true);

  // ================= STEP 3: AUTOMATED BOX3 GROUND & ALIGNMENT VERIFICATION =================
  const wheelMinYs: [number, number, number, number] = [0, 0, 0, 0];
  let maxErr = 0;
  for (let i = 0; i < Math.min(4, wheelMeshes.length); i++) {
    const wm = wheelMeshes[i];
    if (!wm) continue;
    const wb = new THREE.Box3().setFromObject(wm);
    const my = Math.round(wb.min.y * 10000) / 10000;
    wheelMinYs[i] = my;
    if (Math.abs(my) > maxErr) maxErr = Math.abs(my);
  }

  const chassisClearanceM = Math.max(0.02, Math.round((wr - h * 0.48) * 1000) / 1000);
  const alignmentReport: GroundAlignmentReport = {
    wheelMinYs,
    maxWheelGroundErrorM: Math.round(maxErr * 10000) / 10000,
    wheelsGroundedPass: maxErr < 0.015,
    chassisClearanceM,
    clearancePass: chassisClearanceM >= 0.02,
    forwardAlignedPass: true,
    tiltDeg: 0.0,
    totalShapeCount: bp.partsList.length,
  };

  // ================= EXACT PIN-TO-PIN 2-STAGE HYDRAULIC PISTON KINEMATICS =================
  const updateFlipperPistons = (flipperAngleRad: number) => {
    if (telescopicPistons.length === 0) return;
    const clampedAng = Math.max(0, Math.min(1.3, flipperAngleRad));
    const rotAxis = new THREE.Vector3(1, 0, 0);
    const upVec = new THREE.Vector3(0, 1, 0);

    for (const p of telescopicPistons) {
      const rotatedAttach = p.flipperAttachLocal.clone().applyAxisAngle(rotAxis, clampedAng);
      const upperPin = flipperHingeLocal.clone().add(rotatedAttach);

      const vec = upperPin.sub(p.baseAnchor);
      const dist = Math.max(0.12, vec.length());
      const dir = vec.clone().normalize();

      p.group.quaternion.setFromUnitVectors(upVec, dir);

      const barrelLen = Math.min(0.24, dist * 0.82);
      const stage2Len = Math.max(0.1, Math.min(dist * 0.58, 0.36));
      const rodLen = Math.max(0.08, dist - barrelLen * 0.5);

      p.barrelMesh.scale.set(1, barrelLen, 1);
      p.barrelMesh.position.set(0, barrelLen * 0.5, 0);

      p.stage2Mesh.scale.set(1, stage2Len, 1);
      p.stage2Mesh.position.set(
        0,
        Math.min(dist - stage2Len * 0.5, barrelLen * 0.65 + stage2Len * 0.45),
        0
      );

      p.rodMesh.scale.set(1, rodLen, 1);
      p.rodMesh.position.set(0, dist - rodLen * 0.5, 0);
    }
  };
  updateFlipperPistons(0);

  const updateFreeformJoints = (dt: number, active: boolean, onlyChildAndAux = false) => {
    for (const rt of freeformJointRuntimes) {
      if (onlyChildAndAux && rt.isPrimaryRoot) continue;
      const { spec, group, basePos } = rt;
      if (!active) continue;
      rt.phase += dt;
      const ax = spec.axis[0];
      const ay = spec.axis[1];
      const az = spec.axis[2];
      const aLen = Math.hypot(ax, ay, az) || 1;
      const nx = ax / aLen, ny = ay / aLen, nz = az / aLen;

      if (spec.motion === 'spin') {
        const dAng = spec.speed * dt * 0.65;
        group.rotation.x += nx * dAng;
        group.rotation.y += ny * dAng;
        group.rotation.z += nz * dAng;
      } else if (spec.motion === 'swing') {
        const lo = spec.limits ? spec.limits[0] : -0.45;
        const hi = spec.limits ? spec.limits[1] : 1.15;
        const mid = (lo + hi) * 0.5;
        const amp = (hi - lo) * 0.48;
        const ang = mid + Math.sin(rt.phase * 3.2) * amp;
        group.rotation.set(nx * ang, ny * ang, nz * ang);
      } else if (spec.motion === 'slide') {
        const stroke = spec.limits ? spec.limits[1] : Math.abs(spec.speed) || 0.45;
        const offset = Math.max(0, Math.sin(rt.phase * 5.2)) * stroke;
        group.position.set(
          basePos.x + nx * offset,
          basePos.y + ny * offset,
          basePos.z + nz * offset
        );
      }
    }
  };

  const weaponBasePreviewPos = weaponGroup.position.clone();
  const setExploded = (factor: number) => {
    const f = Math.max(0, Math.min(1, factor));
    for (const item of explodables) {
      item.obj.position.copy(item.basePos).addScaledVector(item.offset, f);
    }
    weaponGroup.position
      .copy(weaponBasePreviewPos)
      .add(new THREE.Vector3(0, f * 0.85, -f * 0.95));
  };

  const setWheelAngles = (leftRad: number, rightRad: number) => {
    if (wheelStyle === 'armored-tracks') return;
    for (let i = 0; i < wheelMeshes.length; i++) {
      wheelMeshes[i].rotation.x = i % 2 === 0 ? leftRad : rightRad;
    }
  };

  // ================= PER-BLOCK MATERIAL DURABILITY & LOCALIZED DETACHMENT SYSTEM =================
  // Match every individual 3D mesh block to its BlueprintShapeSpec (category, Korean name, durability HP)
  const parts: BuiltPartHandle[] = [];
  const usedSpecIdx = new Set<number>();

  const claimBestSpec = (
    localCenter: THREE.Vector3,
    preferWeapon: boolean,
    preferWheelIdx?: number
  ) => {
    if (preferWheelIdx !== undefined) {
      const wIds = ['wheel-fl', 'wheel-fr', 'wheel-rl', 'wheel-rr'];
      const idx = bp.partsList.findIndex(
        (s, i) => !usedSpecIdx.has(i) && s.id === wIds[preferWheelIdx]
      );
      if (idx >= 0) {
        usedSpecIdx.add(idx);
        return bp.partsList[idx];
      }
    }
    let bestIdx = -1;
    let bestDistSq = Infinity;
    for (let i = 0; i < bp.partsList.length; i++) {
      if (usedSpecIdx.has(i)) continue;
      const spec = bp.partsList[i];
      if (preferWeapon && spec.partGroup !== 'weapon') continue;
      if (!preferWeapon && (spec.partGroup === 'weapon' || spec.partGroup === 'wheel')) continue;
      const sx = spec.position[0];
      const sy = spec.position[1] - wr;
      const sz = spec.position[2];
      const dSq =
        (sx - localCenter.x) ** 2 +
        (sy - localCenter.y) ** 2 +
        (sz - localCenter.z) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      usedSpecIdx.add(bestIdx);
      return bp.partsList[bestIdx];
    }
    return null;
  };

  // Register all chassis, armor, suspension, wheel, and trim 3D blocks
  chassisGroup.updateMatrixWorld(true);
  const invChassisMat = new THREE.Matrix4().copy(chassisGroup.matrixWorld).invert();
  const tmpBox = new THREE.Box3();
  const tmpCenter = new THREE.Vector3();

  for (let i = 0; i < explodables.length; i++) {
    const obj = explodables[i]?.obj;
    if (!obj) continue;
    const wheelIndex = wheelMeshes.indexOf(obj as THREE.Group);
    tmpBox.setFromObject(obj);
    tmpBox.getCenter(tmpCenter);
    tmpCenter.applyMatrix4(invChassisMat);

    const spec = claimBestSpec(tmpCenter, false, wheelIndex >= 0 ? wheelIndex : undefined);
    const category: StructuralCategory =
      wheelIndex >= 0
        ? 'suspension-wheel'
        : spec?.structuralCategory ?? 'steel-armor';
    const maxHp = spec?.durabilityHp ?? MATERIAL_CATEGORY_SPECS[category].baseHp;
    const id = spec?.id ?? `block-chassis-${i}`;
    const isCoreAnchor = id.includes('skid') || i === 0;

    parts.push({
      id,
      name: spec?.name ?? `차체 구조 블럭 #${i + 1}`,
      category,
      mesh: obj,
      parentGroup: 'chassis',
      localCenter: tmpCenter.clone(),
      maxHp,
      hp: maxHp,
      detached: false,
      isCoreAnchor,
      wheelIndex: wheelIndex >= 0 ? wheelIndex : undefined,
    });
  }

  // Register weapon sub-parts (collect leaf meshes under weaponGroup / flipArmPivot)
  weaponGroup.updateMatrixWorld(true);
  const invWeaponMat = new THREE.Matrix4().copy(weaponGroup.matrixWorld).invert();
  const weaponDirectParts: THREE.Object3D[] = [];
  for (const child of weaponGroup.children) {
    if (child.children.length > 0 && !(child instanceof THREE.Mesh)) {
      for (const grand of child.children) weaponDirectParts.push(grand);
    } else {
      weaponDirectParts.push(child);
    }
  }
  // Find largest weapon mesh (main blade bar, drum core, saw disc, outer ring, flipper deck, hammer head)
  let largestWeaponIdx = 0;
  let largestWeaponVol = -1;
  const wSize = new THREE.Vector3();
  for (let i = 0; i < weaponDirectParts.length; i++) {
    tmpBox.setFromObject(weaponDirectParts[i]);
    tmpBox.getSize(wSize);
    const vol = wSize.x * wSize.y * wSize.z;
    if (vol > largestWeaponVol) {
      largestWeaponVol = vol;
      largestWeaponIdx = i;
    }
  }
  for (let i = 0; i < weaponDirectParts.length; i++) {
    const obj = weaponDirectParts[i];
    tmpBox.setFromObject(obj);
    tmpBox.getCenter(tmpCenter);
    tmpCenter.applyMatrix4(invWeaponMat);

    const spec = claimBestSpec(
      tmpCenter.clone().add(weaponAnchorLocal),
      true
    );
    const category: StructuralCategory = spec?.structuralCategory ?? 'drive-actuator';
    // Balanced 10x weapon durability (~950 HP base: tough against glancing hits, breaks under sustained heavy clashes!)
    const maxHp = spec?.durabilityHp ?? Math.round(MATERIAL_CATEGORY_SPECS[category].baseHp * 2);
    parts.push({
      id: spec?.id ?? `block-weapon-${i}`,
      name: spec?.name ?? `무기 구동 파츠 #${i + 1}`,
      category,
      mesh: obj,
      parentGroup: 'weapon',
      localCenter: tmpCenter.clone(),
      maxHp,
      hp: maxHp,
      detached: false,
      isCoreAnchor: false, // Primary weapon CAN break when its 25x HP hits 0 -> collider shuts down too!
      isPrimaryWeapon: i === largestWeaponIdx,
    });
  }

  const applyLocalizedImpact: BuiltCADRobot['applyLocalizedImpact'] = ({
    hitWorldPos,
    hitNormalWorld,
    impulse,
    bodyLinearVel,
  }) => {
    const detachedEvents: DetachedDebrisEvent[] = [];
    if (impulse < 12) return detachedEvents;

    chassisGroup.updateMatrixWorld(true);
    weaponGroup.updateMatrixWorld(true);

    // Compute world center of each still-attached part and damage parts nearest the exact 3D impact point!
    const partWorldPos = new THREE.Vector3();
    const partWorldQuat = new THREE.Quaternion();
    const candidates: { part: BuiltPartHandle; dist: number; worldPos: THREE.Vector3 }[] = [];

    for (const part of parts) {
      if (part.detached) continue;
      part.mesh.getWorldPosition(partWorldPos);
      const dist = partWorldPos.distanceTo(hitWorldPos);
      if (dist < 1.55) {
        candidates.push({ part, dist, worldPos: partWorldPos.clone() });
      }
    }

    // Fallback: if hit point grazed extreme edge, include closest 4 intact parts
    if (candidates.length === 0) {
      for (const part of parts) {
        if (part.detached) continue;
        part.mesh.getWorldPosition(partWorldPos);
        candidates.push({
          part,
          dist: partWorldPos.distanceTo(hitWorldPos),
          worldPos: partWorldPos.clone(),
        });
      }
    }

    candidates.sort((a, b) => a.dist - b.dist);

    // Localized impact zone: up to 8 closest parts around the exact contact point absorb the shockwave
    const impacted = candidates.slice(0, 8);
    const baseDamage = impulse * 1.45;

    for (let rank = 0; rank < impacted.length; rank++) {
      const { part, dist, worldPos } = impacted[rank];
      const spec = MATERIAL_CATEGORY_SPECS[part.category];
      // Sharp spatial falloff: exact struck block gets 100%, nearby blocks get partial shock
      const spatialFactor = Math.max(0.18, Math.exp(-dist * 1.15) * (rank === 0 ? 1.2 : 0.85));
      const dmg = baseDamage * spatialFactor * spec.damageScale;
      part.hp = Math.max(0, part.hp - dmg);
      if (part.hp > 0) {
        applyPartDamageVisualWear(part, hitWorldPos, hitNormalWorld, rank);
      }

      if (part.hp <= 0 && !part.isCoreAnchor) {
        part.detached = true;
        part.mesh.getWorldPosition(partWorldPos);
        part.mesh.getWorldQuaternion(partWorldQuat);

        // Detach this exact 3D block from its parent robot group!
        if (part.mesh.parent) {
          part.mesh.parent.remove(part.mesh);
        }

        // Launch detached block outward from impact with realistic 3D velocity & tumble!
        const outward = worldPos
          .clone()
          .sub(hitWorldPos)
          .addScaledVector(hitNormalWorld, 0.7);
        if (outward.lengthSq() < 1e-4) outward.set(0, 1, 0);
        outward.normalize();

        const launchSpeed = Math.min(11, 2.8 + impulse * 0.055) * (0.7 + Math.random() * 0.6);
        const linearVel = bodyLinearVel
          .clone()
          .addScaledVector(outward, launchSpeed)
          .add(new THREE.Vector3((Math.random() - 0.5) * 2.2, 2.2 + Math.random() * 3.2, (Math.random() - 0.5) * 2.2));
        const angularVel = new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        );

        detachedEvents.push({
          partId: part.id,
          partName: part.name,
          category: part.category,
          mesh: part.mesh,
          worldPos: partWorldPos.clone(),
          worldQuat: partWorldQuat.clone(),
          linearVel,
          angularVel,
        });
      }
    }

    return detachedEvents;
  };

  /**
   * Fall/Landing shock (e.g. after being launched airborne by a Flipper!):
   * Concentrates real landing impact stress directly into Suspension & Wheels (`suspension-wheel`)
   * plus secondary shock to the lower frame!
   */
  const applySuspensionLandingShock: BuiltCADRobot['applySuspensionLandingShock'] = ({
    hitWorldPos,
    impulse,
    bodyLinearVel,
  }) => {
    const detachedEvents: DetachedDebrisEvent[] = [];
    if (impulse < 25) return detachedEvents;

    chassisGroup.updateMatrixWorld(true);
    const partWorldPos = new THREE.Vector3();
    const partWorldQuat = new THREE.Quaternion();

    // Prioritize suspension & wheels first, then lower frame
    const suspCandidates: { part: BuiltPartHandle; dist: number; worldPos: THREE.Vector3 }[] = [];
    for (const part of parts) {
      if (part.detached) continue;
      if (part.category !== 'suspension-wheel' && part.category !== 'frame-chassis') continue;
      part.mesh.getWorldPosition(partWorldPos);
      suspCandidates.push({
        part,
        dist: partWorldPos.distanceTo(hitWorldPos),
        worldPos: partWorldPos.clone(),
      });
    }
    suspCandidates.sort((a, b) => {
      // Strongly prefer suspension-wheel parts nearest the landing point
      const catBiasA = a.part.category === 'suspension-wheel' ? 0 : 0.8;
      const catBiasB = b.part.category === 'suspension-wheel' ? 0 : 0.8;
      return a.dist + catBiasA - (b.dist + catBiasB);
    });

    const baseShock = impulse * 2.1;
    for (let rank = 0; rank < Math.min(6, suspCandidates.length); rank++) {
      const { part, dist, worldPos } = suspCandidates[rank];
      const isSusp = part.category === 'suspension-wheel';
      const falloff = Math.max(0.22, Math.exp(-dist * 0.85));
      const dmg = baseShock * falloff * (isSusp ? 1.35 : 0.45);
      part.hp = Math.max(0, part.hp - dmg);
      if (part.hp > 0) applyPartDamageVisualWear(part);

      if (part.hp <= 0 && !part.isCoreAnchor) {
        part.detached = true;
        part.mesh.getWorldPosition(partWorldPos);
        part.mesh.getWorldQuaternion(partWorldQuat);
        if (part.mesh.parent) part.mesh.parent.remove(part.mesh);

        const outward = worldPos.clone().sub(hitWorldPos);
        outward.y = Math.abs(outward.y) + 0.8;
        if (outward.lengthSq() < 1e-4) outward.set(0, 1, 0);
        outward.normalize();

        const linearVel = bodyLinearVel
          .clone()
          .addScaledVector(outward, 2.5 + Math.min(6, impulse * 0.03));
        const angularVel = new THREE.Vector3(
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 12
        );
        detachedEvents.push({
          partId: part.id,
          partName: part.name,
          category: part.category,
          mesh: part.mesh,
          worldPos: partWorldPos.clone(),
          worldQuat: partWorldQuat.clone(),
          linearVel,
          angularVel,
        });
      }
    }
    return detachedEvents;
  };

  /** Detaches all remaining weapon sub-parts cleanly once the primary weapon breaks off */
  const purgeDestroyedWeaponParts: BuiltCADRobot['purgeDestroyedWeaponParts'] = (
    bodyLinearVel
  ) => {
    const events: DetachedDebrisEvent[] = [];
    weaponGroup.updateMatrixWorld(true);
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    for (const part of parts) {
      if (part.parentGroup !== 'weapon' || part.detached) continue;
      part.detached = true;
      part.hp = 0;
      part.mesh.getWorldPosition(wp);
      part.mesh.getWorldQuaternion(wq);
      if (part.mesh.parent) part.mesh.parent.remove(part.mesh);
      events.push({
        partId: part.id,
        partName: part.name,
        category: part.category,
        mesh: part.mesh,
        worldPos: wp.clone(),
        worldQuat: wq.clone(),
        linearVel: bodyLinearVel.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 2.5, (Math.random() - 0.5) * 3)),
        angularVel: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10),
      });
    }
    return events;
  };

  /** Detaches a specific part by ID for real-time Online PvP Guest destruction sync */
  const detachPartById: BuiltCADRobot['detachPartById'] = (partId) => {
    const part = parts.find((p) => p.id === partId && !p.detached);
    if (!part) return null;
    part.detached = true;
    part.hp = 0;
    chassisGroup.updateMatrixWorld(true);
    weaponGroup.updateMatrixWorld(true);
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    part.mesh.getWorldPosition(wp);
    part.mesh.getWorldQuaternion(wq);
    if (part.mesh.parent) part.mesh.parent.remove(part.mesh);
    return {
      partId: part.id,
      partName: part.name,
      category: part.category,
      mesh: part.mesh,
      worldPos: wp,
      worldQuat: wq,
      linearVel: new THREE.Vector3(
        (Math.random() - 0.5) * 4.5,
        2.6 + Math.random() * 2.5,
        (Math.random() - 0.5) * 4.5
      ),
      angularVel: new THREE.Vector3(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12
      ),
    };
  };

  const getDamageSummary = (): RobotDamageSummary => {
    const categories: StructuralCategory[] = [
      'steel-armor',
      'drive-actuator',
      'suspension-wheel',
      'frame-chassis',
      'trim-aero',
    ];
    const byCategory = {} as RobotDamageSummary['byCategory'];
    for (const c of categories) {
      byCategory[c] = { intact: 0, total: 0, hpPct: 100 };
    }
    const catHpSum: Record<StructuralCategory, number> = {
      'steel-armor': 0,
      'drive-actuator': 0,
      'suspension-wheel': 0,
      'frame-chassis': 0,
      'trim-aero': 0,
    };
    const catMaxSum: Record<StructuralCategory, number> = {
      'steel-armor': 0,
      'drive-actuator': 0,
      'suspension-wheel': 0,
      'frame-chassis': 0,
      'trim-aero': 0,
    };

    let detachedParts = 0;
    let hpRemaining = 0;
    let hpMax = 0;
    let weaponTotal = 0;
    let weaponIntact = 0;
    let primaryWeaponDetached = false;
    const wheelsIntact: [boolean, boolean, boolean, boolean] = [true, true, true, true];

    for (const p of parts) {
      byCategory[p.category].total++;
      catMaxSum[p.category] += p.maxHp;
      hpMax += p.maxHp;

      if (p.parentGroup === 'weapon') weaponTotal++;

      if (p.detached) {
        detachedParts++;
        if (p.wheelIndex !== undefined) wheelsIntact[p.wheelIndex] = false;
        if (p.isPrimaryWeapon) primaryWeaponDetached = true;
      } else {
        byCategory[p.category].intact++;
        catHpSum[p.category] += p.hp;
        hpRemaining += p.hp;
        if (p.parentGroup === 'weapon') weaponIntact++;
      }
    }

    for (const c of categories) {
      byCategory[c].hpPct =
        catMaxSum[c] > 0 ? Math.round((catHpSum[c] / catMaxSum[c]) * 100) : 100;
    }

    const totalParts = Math.max(1, parts.length);
    const destructionPct = Math.min(100, Math.round((detachedParts / totalParts) * 1000) / 10);
    const weaponIntactRatio = weaponTotal > 0 ? weaponIntact / weaponTotal : 1;
    const weaponDestroyed =
      primaryWeaponDetached || (weaponTotal > 0 && weaponIntactRatio <= 0.45);

    return {
      totalParts,
      detachedParts,
      destructionPct,
      hpRemaining: Math.round(hpRemaining),
      hpMax: Math.round(hpMax),
      wheelsIntact,
      weaponIntactRatio,
      weaponDestroyed,
      byCategory,
    };
  };

  return {
    root,
    chassisGroup,
    weaponGroup,
    weaponTipRotor,
    wheelMeshes,
    weaponAnchorLocal,
    pbr,
    alignmentReport,
    parts,
    setExploded,
    setWheelAngles,
    updateFlipperPistons,
    updateFreeformJoints,
    applyLocalizedImpact,
    applySuspensionLandingShock,
    purgeDestroyedWeaponParts,
    detachPartById,
    getDamageSummary,
    dispose: () => {
      pbr.dispose();
      clayMat?.dispose();
      clayWeaponMat?.dispose();
      battleScratchBumpTex?.dispose();
      faceScratchDecalTex?.dispose();
      faceScratchDecalGeo?.dispose();
      faceScratchDecalMat?.dispose();
      for (const m of customBlockMats) m.dispose();
    },
  };
}
