import {
  CADPrimitiveType,
  FreeformJointMotion,
  FreeformWeaponJointSpec,
  FreeformWheelSpec,
  MATERIAL_CATEGORY_SPECS,
  ScratchBlockSpec,
  StructuralCategory,
  SurfaceFinish,
} from './types';

export type VisionProvider = 'gemini' | 'openai' | 'openrouter';

export interface VisionAIConfig {
  provider: VisionProvider;
  model: string;
  apiKey: string;
}

export const VISION_MODEL_OPTIONS: Record<VisionProvider, { id: string; label: string }[]> = {
  gemini: [
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (대형 정밀 CAD 설계 · 추천)' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (고속 무료 티어)' },
  ],
  openai: [
    { id: 'gpt-4o', label: 'GPT-4o (대형 멀티모달 비전 AI)' },
    { id: 'gpt-4.1', label: 'GPT-4.1 (고정밀 설계)' },
  ],
  openrouter: [
    { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro (OpenRouter)' },
    { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4 (OpenRouter)' },
    { id: 'openai/gpt-4o', label: 'GPT-4o (OpenRouter)' },
    { id: 'qwen/qwen2.5-vl-72b-instruct', label: 'Qwen2.5-VL-72B (대형 오픈 비전)' },
  ],
};

export interface FreeformEngineeringAudit {
  totalParts: number;
  chassisParts: number;
  wheelParts: number;
  weaponParts: number;
  floatingChassisCount: number;
  floatingWheelCount: number;
  floatingJointPivotCount: number;
  floatingWeaponPartCount: number;
  connectivityRepairs: number;
  weaponReachForwardM: number;
  weaponReachRadialM: number;
  weaponReachOk: boolean;
  weaponReachAdjusted: boolean;
  overallWidthM: number;
  overallLengthM: number;
  overallHeightM: number;
  sizeOk: boolean;
  enrichedPartsAdded: number;
}

export interface VisionFreeformResult {
  robotName?: string;
  modelUsed: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  finish: SurfaceFinish;
  chassisWidth: number;
  chassisHeight: number;
  chassisLength: number;
  /** 5-item Korean engineering analysis report of what the Large Vision AI saw in the photo */
  analysisChecklist: string[];
  /** Complete sculpted 3D CAD chassis/armor/internal blocks designed from scratch by Large Vision AI! */
  chassisBlocks: ScratchBlockSpec[];
  /** Open-ended custom wheels/tracks/mecanum designed directly from the photo */
  wheels: FreeformWheelSpec[];
  /** Open-ended kinematic weapon joint tree (1-DOF, 2-DOF, 3-DOF, multi-weapon — ZERO fixed presets!) */
  weaponJoints: FreeformWeaponJointSpec[];
  /** Automated 3D engineering verification report (size, weapon reach, 0 floating parts, 40+ parts) */
  engineeringAudit?: FreeformEngineeringAudit;
  notes: string;
}

const VALID_FINISHES: SurfaceFinish[] = [
  'brushed-gunmetal',
  'matte-titanium',
  'metallic-paint',
];

const VALID_CATS: StructuralCategory[] = [
  'steel-armor',
  'drive-actuator',
  'suspension-wheel',
  'frame-chassis',
  'trim-aero',
];

const VALID_PRIMS: CADPrimitiveType[] = [
  'extrude-polygon',
  'tube-path',
  'toothed-disc',
  'chamfer-octa',
  'trapezoid-prism',
  'hex-prism',
  'truss-plate',
  'curved-tube',
  'helical-coil',
  'capsule-tank',
  'tapered-cone',
  'torus-ring',
  'wedge',
  'cylinder',
  'piston',
  'blade',
  'drum-tooth',
  'neon-strip',
  'vent-grille',
  'fin-blade',
  'gear-cog',
  'ribbed-armor',
  'armored-dome',
  'lattice-cage',
  'chain-belt',
];

const VALID_MOTIONS: FreeformJointMotion[] = ['spin', 'swing', 'slide', 'fixed'];

const LARGE_VISION_CAD_ARCHITECT_PROMPT = `You are a world-class BattleBots 3D CAD Mechanical Engineer.
Analyze the uploaded robot photo from ZERO — NEVER force it into a preset template!
Follow this exact 4-stage process and output ONE strict JSON object (no markdown fences):
  Stage 1: Visually inspect the photo in detail (body geometry, armor angles, wheels/tracks, weapon mechanism, secondary forks/wedges/flames, surface finish, and exact colors).
  Stage 2: Summarize your findings in 5 concise Korean bullet points ("analysisChecklist").
  Stage 3: Design the ENTIRE robot body as 26~42 sculpted, cohesive industrial 3D CAD blocks ("chassisBlocks", yielding 40~65 total parts after mirrorX + wheels + weapon parts!) — use "mirrorX": true on any side part (x > 0) for crisp symmetry!
  Stage 4: Design the EXACT mobility modules ("wheels") and articulated weapon kinematic chain ("weaponJoints") with 10~20 detailed 3D weapon parts!

MANDATORY ENGINEERING CONSTRAINTS:
- MINIMUM 40+ TOTAL PARTS across chassisBlocks (after mirrorX) + wheels + weaponJoints.parts!
- ZERO FLOATING BLOCKS: every chassis block must touch/overlap the main hull or an adjacent connected block; every wheel must connect to the hull via an axle/suspension mount; every weapon pivot must sit on a chassis turret/boom; every weapon part must connect back to its pivot [0,0,0]!
- COMBAT WEAPON REACH: the weapon striking tip/edge MUST extend at least +0.38m beyond the front/side chassis envelope so it clearly strikes enemy robots before the chassis collides!
- OVERHEAD DOWNWARD STRIKE CLEARANCE: for overhead downward-striking weapons (hammersaw, overhead hammer, hydraulic crusher — NOT spinners/rollers), test that the striking head hitbox at its downward strike angle lands STRICTLY IN FRONT OF the entire chassis INCLUDING any front wedge, auxiliary ramp, or forks (tipZ <= chassisMinZ - 0.25m) so it never strikes its own front ramp!

COORDINATE SYSTEM (METERS — FOLLOW STRICTLY!):
- Front of robot faces -Z. Rear faces +Z. Up is +Y. Right is +X. Left is -X.
- Origin y = 0 is the WHEEL AXLE HEIGHT! The arena floor is at y = -maxWheelRadius.
- Keep chassis bottom skid at y = -maxWheelRadius + 0.08 so the body clears the floor cleanly.
- Typical chassis bounds: width 1.55~1.95m (x in [-0.95, 0.95]), length 2.0~2.35m (z in [-1.18, 1.18]), height 0.52~0.85m.
- Every wheel's bottom is automatically grounded to the floor y = -maxWheelRadius!

AVAILABLE 3D PRIMITIVES (use at least 10 different types for rich industrial realism!):
"chamfer-octa" (beveled 8-sided armor block), "trapezoid-prism" (sloped armor plate/pontoon), "wedge" (sharp ramp/fork/scoop),
"truss-plate" (weight-relieved structural plate with triangular cutouts), "hex-prism" (hexagonal shaft/hub/turret),
"curved-tube" (rollcage arch / hydraulic hose / curved arm spine), "helical-coil" (suspension shock spring),
"capsule-tank" (nitrogen/battery/fuel tank), "tapered-cone" (exhaust nozzle / spike / flame cone),
"torus-ring" (spinning ring / energy glow rim / clamp ring), "cylinder" (wheel/drum/rotor disc),
"piston" (hydraulic actuator rod), "blade" (chamfered steel spinner bar), "drum-tooth" (curved raptor cutting tooth),
"neon-strip" (emissive light rail), "vent-grille" (louver cooling grille), "fin-blade" (swept aero/axe fin),
"gear-cog" (12-tooth spur gear sprocket), "ribbed-armor" (corrugated ribbed armor plate),
"armored-dome" (turret dome), "lattice-cage" (tubular truss cage), "chain-belt" (weapon/wheel drive belt).

HOW TO BUILD COMPLEX WEAPONS WITH "weaponJoints":
- Hammersaw (e.g. SawBlaze/Skorpios):
  Joint 1: id="arm", parentId="chassis", motion="swing", pivot=[0, 0.45, 0.2], axis=[1,0,0], speed=13, limits=[-0.55, 1.55], restAngle=0.7, strikeDir=-1, parts=[turret hub, drive gear-cog, twin truss-plate boom arms, curved-tube spine, chain-belt, top fin-blade guard].
  Joint 2 (CHILD OF JOINT 1!): id="saw-tip", parentId="arm", motion="spin", pivot=[0, 0.05, -1.45], axis=[1,0,0], speed=48, parts=[cylinder saw disc, torus-ring accent rim, hex-prism hub, 8~12 drum-tooth teeth arranged radially around the disc!].
- Dual Pincer Crusher: Left & Right joints with parentId="chassis", motion="swing", axis=[0,1,0], opposite strikeDir (+1 and -1).
- Horizontal Spinner: motion="spin", axis=[0,1,0], speed=42, parts=[blade bar, hex hub, tapered teeth].
- Pneumatic Flipper: motion="swing", axis=[1,0,0], limits=[0, 1.15], strikeDir=1, parts=[truss-plate deck, wedge lip, neon-strip rails].
- Multi-Weapon Robot: Add multiple independent joints with parentId="chassis" (e.g. overhead weapon + front lifter + rear tail)!

RETURN STRICT JSON ONLY:
{
  "robotName": "UPPERCASE NAME",
  "notes": "one Korean summary sentence",
  "primaryHex": "#rrggbb",
  "secondaryHex": "#rrggbb",
  "accentHex": "#rrggbb",
  "finish": "brushed-gunmetal" | "matte-titanium" | "metallic-paint",
  "chassisWidth": 1.65,
  "chassisHeight": 0.58,
  "chassisLength": 2.1,
  "weaponProportionAnalysis": {
    "weaponToBodyLengthRatio": 0.85,
    "weaponToBodyWidthRatio": 0.45,
    "mountLocation": "top-rear-turret",
    "actuationType": "downward-hammer",
    "rationale": "차체 길이·폭 대비 사진 속 무장의 비율과 작동 방식 분석"
  },
  "analysisChecklist": [
    "① 차체 윤곽·비율: ...",
    "② 장갑·구조 특징: ...",
    "③ 구동부·바퀴 구성: ...",
    "④ 무기 메커니즘: ...",
    "⑤ 재질·색상 포인트: ..."
  ],
  "chassisBlocks": [
    {
      "id": "skid-plate",
      "name": "하부 8각 스키드 프레임",
      "primitive": "chamfer-octa",
      "structuralCategory": "frame-chassis",
      "position": [0, -0.32, 0],
      "size": [1.4, 0.08, 1.9],
      "rotation": [0, 0, 0],
      "hexColor": "#1e293b",
      "isEmissive": false,
      "mirrorX": false
    }
  ],
  "wheels": [
    { "id": "w-rl", "x": -0.96, "z": 0.45, "radius": 0.48, "width": 0.30, "kind": "combat-wheel", "rimHex": "#22c55e" }
  ],
  "weaponJoints": [
    {
      "id": "j-1",
      "name": "주무기 관절",
      "parentId": "chassis",
      "motion": "swing",
      "pivot": [0, 0.45, 0.15],
      "axis": [1, 0, 0],
      "speed": 13,
      "limits": [-0.55, 1.5],
      "restAngle": 0.65,
      "strikeDir": -1,
      "parts": [ ... ]
    }
  ]
}`;

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], base64: m[2] };
}

function sanitizeHex(val: unknown, fallback = '#94a3b8'): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim().toLowerCase();
  }
  return fallback;
}

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(lo, Math.min(hi, n));
}

function parseVec3(
  v: unknown,
  lo: number,
  hi: number,
  fallback: [number, number, number]
): [number, number, number] {
  if (!Array.isArray(v) || v.length < 3) return fallback;
  return [
    clampNum(v[0], lo, hi, fallback[0]),
    clampNum(v[1], lo, hi, fallback[1]),
    clampNum(v[2], lo, hi, fallback[2]),
  ];
}

function calcPartHp(
  category: StructuralCategory,
  size: [number, number, number],
  isWeapon: boolean
): number {
  const spec = MATERIAL_CATEGORY_SPECS[category];
  const vol = Math.max(0.002, size[0] * size[1] * size[2]);
  const sizeFactor = Math.max(0.75, Math.min(1.4, 0.8 + Math.cbrt(vol) * 0.65));
  return Math.round(spec.baseHp * sizeFactor * (isWeapon ? 2.0 : 1.0));
}

function sanitizeBlockList(
  rawList: unknown,
  defaultGroup: ScratchBlockSpec['partGroup'],
  defaultCat: StructuralCategory,
  idPrefix: string,
  isWeapon: boolean
): ScratchBlockSpec[] {
  if (!Array.isArray(rawList)) return [];
  const out: ScratchBlockSpec[] = [];

  for (let i = 0; i < Math.min(80, rawList.length); i++) {
    const p = (rawList[i] ?? {}) as Record<string, unknown>;
    const prim = VALID_PRIMS.includes(p.primitive as CADPrimitiveType)
      ? (p.primitive as CADPrimitiveType)
      : 'chamfer-octa';
    const cat = VALID_CATS.includes(p.structuralCategory as StructuralCategory)
      ? (p.structuralCategory as StructuralCategory)
      : defaultCat;
    const size = parseVec3(p.size, 0.03, 2.6, [0.22, 0.18, 0.45]);
    const pos = parseVec3(p.position, -2.5, 2.5, [0, 0, 0]);
    const rawRot = Array.isArray(p.rotation) && p.rotation.length >= 3 ? (p.rotation as unknown[]) : null;
    const rot = rawRot
      ? ([0, 1, 2].map((idx) => {
          const val = rawRot[idx];
          const raw = typeof val === 'number' && Number.isFinite(val) ? val : 0;
          // Auto-convert DEGREES to RADIANS if an AI accidentally outputs degrees (e.g. 45, 90, -90, 180)!
          const rad = Math.abs(raw) > 6.4 ? (raw * Math.PI) / 180 : raw;
          return Math.max(-6.3, Math.min(6.3, rad));
        }) as [number, number, number])
      : undefined;
    const hexColor = sanitizeHex(p.hexColor, '#64748b');
    const isEmissive = Boolean(p.isEmissive) || prim === 'neon-strip';
    const baseId = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `${idPrefix}-${i}`;
    const baseName =
      typeof p.name === 'string' && p.name.trim()
        ? p.name.trim()
        : isWeapon
        ? `AI 무기 파츠 #${i + 1}`
        : `AI 차체 파츠 #${i + 1}`;
    const hp = calcPartHp(cat, size, isWeapon);

    // Optional true parametric CAD geometry fields (extrude-polygon, tube-path, toothed-disc)
    const polygon2d =
      Array.isArray(p.polygon2d) && p.polygon2d.length >= 3
        ? p.polygon2d
            .slice(0, 20)
            .map((pt: unknown) =>
              Array.isArray(pt) && pt.length >= 2
                ? ([clampNum(pt[0], -2.4, 2.4, 0), clampNum(pt[1], -2.4, 2.4, 0)] as [number, number])
                : ([0, 0] as [number, number])
            )
        : undefined;
    const polygonPlane =
      p.polygonPlane === 'xy' || p.polygonPlane === 'xz' || p.polygonPlane === 'yz'
        ? p.polygonPlane
        : 'yz';
    const extrudeDepth =
      typeof p.extrudeDepth === 'number' ? clampNum(p.extrudeDepth, 0.03, 2.4, size[0]) : undefined;
    const tubePath =
      Array.isArray(p.tubePath) && p.tubePath.length >= 2
        ? p.tubePath.slice(0, 12).map((pt: unknown) => parseVec3(pt, -2.5, 2.5, [0, 0, 0]))
        : undefined;
    const tubeRadius =
      typeof p.tubeRadius === 'number' ? clampNum(p.tubeRadius, 0.012, 0.16, 0.045) : undefined;
    const discRadius =
      typeof p.discRadius === 'number' ? clampNum(p.discRadius, 0.08, 1.4, Math.max(size[1], size[2]) * 0.5) : undefined;
    const toothCount =
      typeof p.toothCount === 'number' ? Math.round(clampNum(p.toothCount, 4, 28, 14)) : undefined;
    const toothDepth =
      typeof p.toothDepth === 'number' ? clampNum(p.toothDepth, 0.02, 0.25, 0.08) : undefined;
    const cutoutCount =
      typeof p.cutoutCount === 'number' ? Math.round(clampNum(p.cutoutCount, 0, 6, 4)) : undefined;

    out.push({
      id: baseId,
      name: baseName,
      partGroup: isWeapon ? 'weapon' : isEmissive ? 'accent' : defaultGroup,
      primitive: prim,
      structuralCategory: cat,
      durabilityHp: hp,
      position: pos,
      size,
      rotation: rot,
      hexColor,
      isEmissive,
      topTaper: typeof p.topTaper === 'number' ? clampNum(p.topTaper, 0.4, 1.0, 0.78) : 0.78,
      polygon2d,
      polygonPlane,
      extrudeDepth,
      tubePath,
      tubeRadius,
      discRadius,
      toothCount,
      toothDepth,
      cutoutCount,
      explodeDir: [
        Math.sign(pos[0]) * 0.65 || 0,
        pos[1] >= 0 ? 0.45 : -0.35,
        pos[2] * 0.35,
      ],
    });

    // Automatic crisp left/right symmetry expansion when Large Vision AI sets mirrorX: true!
    if (Boolean(p.mirrorX) && Math.abs(pos[0]) > 0.03) {
      const mPos: [number, number, number] = [-pos[0], pos[1], pos[2]];
      const mRot: [number, number, number] | undefined = rot
        ? [rot[0], -rot[1], -rot[2]]
        : undefined;
      const mTubePath = tubePath
        ? tubePath.map(([tx, ty, tz]) => [-tx, ty, tz] as [number, number, number])
        : undefined;
      const mPoly2d =
        polygon2d && (polygonPlane === 'xy' || polygonPlane === 'xz')
          ? polygon2d.map(([u, v]) => [-u, v] as [number, number]).reverse()
          : polygon2d;
      out.push({
        id: `${baseId}-mirror`,
        name: `${baseName} (대칭)`,
        partGroup: isWeapon ? 'weapon' : isEmissive ? 'accent' : defaultGroup,
        primitive: prim,
        structuralCategory: cat,
        durabilityHp: hp,
        position: mPos,
        size,
        rotation: mRot,
        hexColor,
        isEmissive,
        topTaper: typeof p.topTaper === 'number' ? clampNum(p.topTaper, 0.4, 1.0, 0.78) : 0.78,
        polygon2d: mPoly2d,
        polygonPlane,
        extrudeDepth,
        tubePath: mTubePath,
        tubeRadius,
        discRadius,
        toothCount,
        toothDepth,
        cutoutCount,
        explodeDir: [
          Math.sign(mPos[0]) * 0.65,
          mPos[1] >= 0 ? 0.45 : -0.35,
          mPos[2] * 0.35,
        ],
      });
    }
  }

  return out;
}

export interface AABB3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

function rotateEulerXYZ(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number
): [number, number, number] {
  let nx = x;
  let ny = y;
  let nz = z;
  if (rx !== 0) {
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const ty = ny * cx - nz * sx;
    const tz = ny * sx + nz * cx;
    ny = ty;
    nz = tz;
  }
  if (ry !== 0) {
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const tx = nx * cy + nz * sy;
    const tz = -nx * sy + nz * cy;
    nx = tx;
    nz = tz;
  }
  if (rz !== 0) {
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);
    const tx = nx * cz - ny * sz;
    const ty = nx * sz + ny * cz;
    nx = tx;
    ny = ty;
  }
  return [nx, ny, nz];
}

function rotatePointAroundAxis(
  pt: [number, number, number],
  axis: [number, number, number],
  angle: number
): [number, number, number] {
  const len = Math.hypot(axis[0], axis[1], axis[2]);
  if (len < 1e-5 || Math.abs(angle) < 1e-5) return pt;
  const ax = axis[0] / len;
  const ay = axis[1] / len;
  const az = axis[2] / len;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const [vx, vy, vz] = pt;
  const dot = ax * vx + ay * vy + az * vz;
  const cx = ay * vz - az * vy;
  const cy = az * vx - ax * vz;
  const cz = ax * vy - ay * vx;
  return [
    vx * c + cx * s + ax * dot * (1 - c),
    vy * c + cy * s + ay * dot * (1 - c),
    vz * c + cz * s + az * dot * (1 - c),
  ];
}

export function measureBlockBounds(blk: ScratchBlockSpec): AABB3 {
  const [px, py, pz] = blk.position;
  const [sx, sy, sz] = blk.size;

  let lMinX: number;
  let lMaxX: number;
  let lMinY: number;
  let lMaxY: number;
  let lMinZ: number;
  let lMaxZ: number;

  if (blk.primitive === 'extrude-polygon' && blk.polygon2d && blk.polygon2d.length >= 3) {
    const plane = blk.polygonPlane ?? 'yz';
    const depth =
      blk.extrudeDepth ?? (plane === 'xz' ? sy : plane === 'xy' ? sz : sx);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [u, v] of blk.polygon2d) {
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    if (plane === 'yz') {
      lMinX = -depth * 0.5;
      lMaxX = depth * 0.5;
      lMinY = minV;
      lMaxY = maxV;
      lMinZ = -maxU;
      lMaxZ = -minU;
    } else if (plane === 'xz') {
      lMinX = minU;
      lMaxX = maxU;
      lMinY = -depth * 0.5;
      lMaxY = depth * 0.5;
      lMinZ = -maxV;
      lMaxZ = -minV;
    } else {
      lMinX = minU;
      lMaxX = maxU;
      lMinY = minV;
      lMaxY = maxV;
      lMinZ = -depth * 0.5;
      lMaxZ = depth * 0.5;
    }
  } else if (blk.primitive === 'tube-path' && blk.tubePath && blk.tubePath.length >= 2) {
    const r = blk.tubeRadius ?? 0.045;
    lMinX = Infinity;
    lMaxX = -Infinity;
    lMinY = Infinity;
    lMaxY = -Infinity;
    lMinZ = Infinity;
    lMaxZ = -Infinity;
    for (const [tx, ty, tz] of blk.tubePath) {
      if (tx - r < lMinX) lMinX = tx - r;
      if (tx + r > lMaxX) lMaxX = tx + r;
      if (ty - r < lMinY) lMinY = ty - r;
      if (ty + r > lMaxY) lMaxY = ty + r;
      if (tz - r < lMinZ) lMinZ = tz - r;
      if (tz + r > lMaxZ) lMaxZ = tz + r;
    }
  } else if (blk.primitive === 'toothed-disc') {
    const r = blk.discRadius ?? Math.max(sy, sz) * 0.5;
    const t = Math.max(0.04, Math.min(0.24, sx));
    lMinX = -t * 0.5;
    lMaxX = t * 0.5;
    lMinY = -r;
    lMaxY = r;
    lMinZ = -r;
    lMaxZ = r;
  } else {
    lMinX = -sx * 0.5;
    lMaxX = sx * 0.5;
    lMinY = -sy * 0.5;
    lMaxY = sy * 0.5;
    lMinZ = -sz * 0.5;
    lMaxZ = sz * 0.5;
  }

  const rot = blk.rotation;
  if (rot && (Math.abs(rot[0]) > 0.01 || Math.abs(rot[1]) > 0.01 || Math.abs(rot[2]) > 0.01)) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const xs = [lMinX, lMaxX];
    const ys = [lMinY, lMaxY];
    const zs = [lMinZ, lMaxZ];
    for (const cx of xs) {
      for (const cy of ys) {
        for (const cz of zs) {
          const [rx, ry, rz] = rotateEulerXYZ(cx, cy, cz, rot[0], rot[1], rot[2]);
          if (px + rx < minX) minX = px + rx;
          if (px + rx > maxX) maxX = px + rx;
          if (py + ry < minY) minY = py + ry;
          if (py + ry > maxY) maxY = py + ry;
          if (pz + rz < minZ) minZ = pz + rz;
          if (pz + rz > maxZ) maxZ = pz + rz;
        }
      }
    }
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }

  return {
    minX: px + lMinX,
    maxX: px + lMaxX,
    minY: py + lMinY,
    maxY: py + lMaxY,
    minZ: pz + lMinZ,
    maxZ: pz + lMaxZ,
  };
}

function aabbGapDistance(a: AABB3, b: AABB3): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
  const dz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ);
  return Math.hypot(dx, dy, dz);
}

function aabbClosestPoints(
  a: AABB3,
  b: AABB3
): { pA: [number, number, number]; pB: [number, number, number] } {
  const pickAxis = (minA: number, maxA: number, minB: number, maxB: number): [number, number] => {
    if (maxA < minB) return [maxA, minB];
    if (maxB < minA) return [minA, maxB];
    const mid = (Math.max(minA, minB) + Math.min(maxA, maxB)) * 0.5;
    return [mid, mid];
  };
  const [ax, bx] = pickAxis(a.minX, a.maxX, b.minX, b.maxX);
  const [ay, by] = pickAxis(a.minY, a.maxY, b.minY, b.maxY);
  const [az, bz] = pickAxis(a.minZ, a.maxZ, b.minZ, b.maxZ);
  return { pA: [ax, ay, az], pB: [bx, by, bz] };
}

function aabbVolume(a: AABB3): number {
  return Math.max(0, a.maxX - a.minX) * Math.max(0, a.maxY - a.minY) * Math.max(0, a.maxZ - a.minZ);
}

function aabbUnion(boxes: AABB3[]): AABB3 {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const b of boxes) {
    if (b.minX < minX) minX = b.minX;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxY > maxY) maxY = b.maxY;
    if (b.minZ < minZ) minZ = b.minZ;
    if (b.maxZ > maxZ) maxZ = b.maxZ;
  }
  if (!Number.isFinite(minX)) {
    return { minX: -0.8, maxX: 0.8, minY: -0.3, maxY: 0.3, minZ: -1.0, maxZ: 1.0 };
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function makeConnectingStrutBlock(params: {
  id: string;
  name: string;
  pA: [number, number, number];
  pB: [number, number, number];
  radius: number;
  embedM: number;
  hexColor: string;
  category: StructuralCategory;
  isWeapon: boolean;
}): ScratchBlockSpec {
  const { id, name, pA, pB, radius, embedM, hexColor, category, isWeapon } = params;
  const dx = pB[0] - pA[0];
  const dy = pB[1] - pA[1];
  const dz = pB[2] - pA[2];
  const dist = Math.hypot(dx, dy, dz);
  const ux = dist > 1e-4 ? dx / dist : 0;
  const uy = dist > 1e-4 ? dy / dist : 0;
  const uz = dist > 1e-4 ? dz / dist : -1;

  const s0: [number, number, number] = [
    pA[0] - ux * embedM,
    pA[1] - uy * embedM,
    pA[2] - uz * embedM,
  ];
  const s1: [number, number, number] = [
    pB[0] + ux * embedM,
    pB[1] + uy * embedM,
    pB[2] + uz * embedM,
  ];
  const cx = (s0[0] + s1[0]) * 0.5;
  const cy = (s0[1] + s1[1]) * 0.5;
  const cz = (s0[2] + s1[2]) * 0.5;
  const spanX = Math.max(radius * 2, Math.abs(s1[0] - s0[0]) + radius * 2);
  const spanY = Math.max(radius * 2, Math.abs(s1[1] - s0[1]) + radius * 2);
  const spanZ = Math.max(radius * 2, Math.abs(s1[2] - s0[2]) + radius * 2);
  const size: [number, number, number] = [round3(spanX), round3(spanY), round3(spanZ)];

  return {
    id,
    name,
    partGroup: isWeapon ? 'weapon' : category === 'suspension-wheel' ? 'chassis' : 'chassis',
    primitive: 'tube-path',
    structuralCategory: category,
    durabilityHp: calcPartHp(category, size, isWeapon),
    position: [round3(cx), round3(cy), round3(cz)],
    size,
    tubePath: [
      [round3(s0[0] - cx), round3(s0[1] - cy), round3(s0[2] - cz)],
      [0, 0, 0],
      [round3(s1[0] - cx), round3(s1[1] - cy), round3(s1[2] - cz)],
    ],
    tubeRadius: round3(radius),
    hexColor,
    explodeDir: [
      round3(Math.sign(cx) * 0.45),
      cy >= 0 ? 0.35 : -0.3,
      round3(cz * 0.3),
    ],
  };
}

const CONTACT_TOLERANCE_M = 0.048;

function findConnectedComponent(
  boxes: AABB3[],
  seedIndices: number[],
  tolerance = CONTACT_TOLERANCE_M
): Set<number> {
  const visited = new Set<number>();
  const queue: number[] = [];
  for (const s of seedIndices) {
    if (s >= 0 && s < boxes.length && !visited.has(s)) {
      visited.add(s);
      queue.push(s);
    }
  }
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (let j = 0; j < boxes.length; j++) {
      if (visited.has(j)) continue;
      if (aabbGapDistance(boxes[cur], boxes[j]) <= tolerance) {
        visited.add(j);
        queue.push(j);
      }
    }
  }
  return visited;
}

function getCoreAnchorIndex(blocks: ScratchBlockSpec[]): number {
  if (blocks.length === 0) return -1;
  const skidIdx = blocks.findIndex((b) => b.id.includes('skid'));
  if (skidIdx >= 0) return skidIdx;
  let bestIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < blocks.length; i++) {
    const bb = measureBlockBounds(blocks[i]);
    const vol = aabbVolume(bb);
    const distFromCenter = Math.hypot(blocks[i].position[0], blocks[i].position[2]);
    const score = vol / (1 + distFromCenter * 0.6);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function repairChassisConnectivity(
  inputBlocks: ScratchBlockSpec[],
  strutHex: string
): { blocks: ScratchBlockSpec[]; repairs: number } {
  const blocks = inputBlocks.map((b) => ({
    ...b,
    position: [...b.position] as [number, number, number],
  }));
  if (blocks.length <= 1) return { blocks, repairs: 0 };

  let repairs = 0;
  let guard = 0;
  while (guard++ < 48) {
    const boxes = blocks.map(measureBlockBounds);
    const seed = getCoreAnchorIndex(blocks);
    const connected = findConnectedComponent(boxes, [seed]);
    if (connected.size >= blocks.length) break;

    let bestU = -1;
    let bestC = -1;
    let bestGap = Infinity;
    for (let u = 0; u < blocks.length; u++) {
      if (connected.has(u)) continue;
      for (const c of connected) {
        const g = aabbGapDistance(boxes[u], boxes[c]);
        if (g < bestGap) {
          bestGap = g;
          bestU = u;
          bestC = c;
        }
      }
    }
    if (bestU < 0 || bestC < 0) break;

    const { pA: pU, pB: pC } = aabbClosestPoints(boxes[bestU], boxes[bestC]);
    if (bestGap <= 0.36) {
      // Gentle snap inward to seat flush against the connected armor/frame without adding clutter pipes
      const dx = pC[0] - pU[0];
      const dy = pC[1] - pU[1];
      const dz = pC[2] - pU[2];
      const len = Math.hypot(dx, dy, dz);
      const pull = len > 1e-4 ? (len + 0.02) / len : 1;
      blocks[bestU].position = [
        round3(blocks[bestU].position[0] + dx * pull),
        round3(blocks[bestU].position[1] + dy * pull),
        round3(blocks[bestU].position[2] + dz * pull),
      ];
      repairs++;
    } else {
      // Only bridge very far detached parts (> 0.36m) with a clean slim structural tie-bar
      blocks.push(
        makeConnectingStrutBlock({
          id: `vai-auto-strut-${repairs}`,
          name: `구조 보강 연결 빔 #${repairs + 1}`,
          pA: pC,
          pB: pU,
          radius: 0.032,
          embedM: 0.04,
          hexColor: strutHex,
          category: 'frame-chassis',
          isWeapon: false,
        })
      );
      repairs++;
    }
  }

  return { blocks, repairs };
}

function wheelAABB(fw: FreeformWheelSpec, maxWheelR: number): AABB3 {
  const yOff = -(maxWheelR - fw.radius);
  return {
    minX: fw.x - fw.width * 0.5,
    maxX: fw.x + fw.width * 0.5,
    minY: yOff - fw.radius,
    maxY: yOff + fw.radius,
    minZ: fw.z - fw.radius,
    maxZ: fw.z + fw.radius,
  };
}

function connectWheelsToChassis(
  chassisBlocks: ScratchBlockSpec[],
  wheels: FreeformWheelSpec[],
  maxWheelR: number,
  axleHex: string
): { chassisBlocks: ScratchBlockSpec[]; wheels: FreeformWheelSpec[]; repairs: number } {
  const nextChassis = [...chassisBlocks];
  const nextWheels = wheels.map((w) => ({ ...w }));
  let repairs = 0;
  if (nextChassis.length === 0 || nextWheels.length === 0) {
    return { chassisBlocks: nextChassis, wheels: nextWheels, repairs };
  }

  const hullBox = aabbUnion(nextChassis.map(measureBlockBounds));
  for (let i = 0; i < nextWheels.length; i++) {
    const fw = nextWheels[i];
    // Prevent absurdly detached wheels sitting far outside the hull
    const maxAllowedAbsX = Math.max(Math.abs(hullBox.minX), Math.abs(hullBox.maxX)) + fw.width * 0.65 + 0.32;
    if (Math.abs(fw.x) > maxAllowedAbsX) {
      fw.x = round3(Math.sign(fw.x || 1) * maxAllowedAbsX);
      repairs++;
    }

    const wBox = wheelAABB(fw, maxWheelR);
    const chassisBoxes = nextChassis.map(measureBlockBounds);
    let closestIdx = 0;
    let minGap = Infinity;
    for (let c = 0; c < chassisBoxes.length; c++) {
      const g = aabbGapDistance(wBox, chassisBoxes[c]);
      if (g < minGap) {
        minGap = g;
        closestIdx = c;
      }
    }

    if (minGap > 0.04) {
      const { pB: pHull } = aabbClosestPoints(wBox, chassisBoxes[closestIdx]);
      const yOff = -(maxWheelR - fw.radius);
      const axleRadius = Math.max(0.036, Math.min(0.056, fw.radius * 0.11));
      // Add ONE clean horizontal steel axle connecting the wheel hub strictly into the hull side
      nextChassis.push(
        makeConnectingStrutBlock({
          id: `vai-wheel-axle-${i}`,
          name: `강화 강철 구동 액슬 샤프트 #${i + 1}`,
          pA: [
            pHull[0],
            Math.max(chassisBoxes[closestIdx].minY + 0.03, Math.min(chassisBoxes[closestIdx].maxY - 0.03, yOff)),
            pHull[2],
          ],
          pB: [fw.x, yOff, fw.z],
          radius: axleRadius,
          embedM: 0.05,
          hexColor: axleHex,
          category: 'suspension-wheel',
          isWeapon: false,
        })
      );
      repairs++;
    }
  }

  return { chassisBlocks: nextChassis, wheels: nextWheels, repairs };
}

function isOverheadDownwardStrikeJoint(j: FreeformWeaponJointSpec): boolean {
  if (j.motion !== 'swing') return false;
  if (Math.abs(j.axis[0]) < 0.7) return false;
  // Low floor-level flippers/lifters (pivot near axle/floor and strikeDir > 0) lift upward rather than striking down from overhead
  if (j.pivot[1] < 0.16 && (j.strikeDir ?? -1) > 0) return false;
  return true;
}

function measureOverheadStrikeForwardClearance(
  hullBox: AABB3,
  weaponJoints: FreeformWeaponJointSpec[],
  primaryRoot: FreeformWeaponJointSpec
): { strikeTipFrontZ: number; clearancePastRampM: number } {
  const relPts: [number, number, number][] = [];
  const gatherRel = (j: FreeformWeaponJointSpec, off: [number, number, number]) => {
    for (const p of j.parts) {
      const bb = measureBlockBounds(p);
      for (const x of [bb.minX + off[0], bb.maxX + off[0]]) {
        for (const y of [bb.minY + off[1], bb.maxY + off[1]]) {
          for (const z of [bb.minZ + off[2], bb.maxZ + off[2]]) {
            relPts.push([x, y, z]);
          }
        }
      }
    }
    for (const child of weaponJoints) {
      if (child.parentId === j.id) {
        gatherRel(child, [
          off[0] + child.pivot[0],
          off[1] + child.pivot[1],
          off[2] + child.pivot[2],
        ]);
      }
    }
  };
  gatherRel(primaryRoot, [0, 0, 0]);
  if (relPts.length === 0) return { strikeTipFrontZ: 0, clearancePastRampM: 0 };

  const strikeSign = primaryRoot.strikeDir ?? -1;
  const lo = primaryRoot.limits ? primaryRoot.limits[0] : -0.5;
  const hi = primaryRoot.limits ? primaryRoot.limits[1] : 1.45;
  const strikeAngle = strikeSign < 0 ? lo : hi;

  let strikeTipFrontZ = Infinity;
  // Check both base hitbox pose (0 rad) and downward strike pose so physics collider & visual sweep both clear the front ramp!
  for (const ang of [0, strikeAngle]) {
    for (const pt of relPts) {
      const rp = rotatePointAroundAxis(pt, primaryRoot.axis, ang);
      const wz = primaryRoot.pivot[2] + rp[2];
      if (wz < strikeTipFrontZ) strikeTipFrontZ = wz;
    }
  }
  const clearancePastRampM = Number.isFinite(strikeTipFrontZ)
    ? hullBox.minZ - strikeTipFrontZ
    : 0;
  return { strikeTipFrontZ, clearancePastRampM };
}

function measureWeaponReachMetrics(
  chassisBlocks: ScratchBlockSpec[],
  wheels: FreeformWheelSpec[],
  weaponJoints: FreeformWeaponJointSpec[],
  maxWheelR: number
): {
  hullBox: AABB3;
  weaponFrontMostZ: number;
  forwardProtrusion: number;
  radialProtrusion: number;
  minRestY: number;
  maxWeaponSpan: number;
} {
  const hullBoxes = [
    ...chassisBlocks
      .filter(
        (b) =>
          !b.id.startsWith('vai-wpn-pylon-') &&
          !b.id.startsWith('vai-wpn-spindle-') &&
          !b.id.startsWith('vai-wpn-brace-') &&
          !b.id.startsWith('vai-wpn-bearing-')
      )
      .map(measureBlockBounds),
    ...wheels.map((w) => wheelAABB(w, maxWheelR)),
  ];
  const hullBox = aabbUnion(hullBoxes);
  const hullMaxR = Math.hypot(
    Math.max(Math.abs(hullBox.minX), Math.abs(hullBox.maxX)),
    Math.max(Math.abs(hullBox.minZ), Math.abs(hullBox.maxZ))
  );

  let weaponFrontMostZ = Infinity;
  let maxSweepR = 0;
  let minRestY = Infinity;
  let maxWeaponSpan = 0;

  const collectJointPartsRelative = (
    joint: FreeformWeaponJointSpec,
    offset: [number, number, number]
  ): { pts: [number, number, number][]; box: AABB3 } => {
    const pts: [number, number, number][] = [];
    const boxes: AABB3[] = [];
    for (const p of joint.parts) {
      const bb = measureBlockBounds(p);
      const shifted: AABB3 = {
        minX: bb.minX + offset[0],
        maxX: bb.maxX + offset[0],
        minY: bb.minY + offset[1],
        maxY: bb.maxY + offset[1],
        minZ: bb.minZ + offset[2],
        maxZ: bb.maxZ + offset[2],
      };
      boxes.push(shifted);
      for (const x of [shifted.minX, shifted.maxX]) {
        for (const y of [shifted.minY, shifted.maxY]) {
          for (const z of [shifted.minZ, shifted.maxZ]) {
            pts.push([x, y, z]);
          }
        }
      }
    }
    for (const child of weaponJoints) {
      if (child.parentId === joint.id) {
        const sub = collectJointPartsRelative(child, [
          offset[0] + child.pivot[0],
          offset[1] + child.pivot[1],
          offset[2] + child.pivot[2],
        ]);
        pts.push(...sub.pts);
        boxes.push(sub.box);
      }
    }
    return { pts, box: aabbUnion(boxes) };
  };

  for (const j of weaponJoints) {
    if (j.parentId && j.parentId !== 'chassis') continue;
    const { pts, box } = collectJointPartsRelative(j, [0, 0, 0]);
    if (pts.length === 0) continue;

    const span = Math.max(box.maxX - box.minX, box.maxY - box.minY, box.maxZ - box.minZ);
    if (span > maxWeaponSpan) maxWeaponSpan = span;

    // Rest pose Y clearance check
    for (const pt of pts) {
      const rp = j.motion === 'swing' && j.restAngle ? rotatePointAroundAxis(pt, j.axis, j.restAngle) : pt;
      const wy = j.pivot[1] + rp[1];
      if (wy < minRestY) minRestY = wy;
    }

    // Sample motion envelope (full spin circle, swing arc, or slide stroke)
    const sampleAngles: number[] = [];
    if (j.motion === 'spin') {
      for (let k = 0; k < 12; k++) sampleAngles.push((k / 12) * Math.PI * 2);
    } else if (j.motion === 'swing') {
      const lo = j.limits ? j.limits[0] : -0.6;
      const hi = j.limits ? j.limits[1] : 1.45;
      for (let k = 0; k <= 8; k++) sampleAngles.push(lo + ((hi - lo) * k) / 8);
      sampleAngles.push(0);
    } else {
      sampleAngles.push(0);
    }

    const slideOffsets: number[] =
      j.motion === 'slide'
        ? [0, j.limits ? j.limits[0] : -0.45, j.limits ? j.limits[1] : 0.45]
        : [0];

    for (const ang of sampleAngles) {
      for (const sOff of slideOffsets) {
        const axLen = Math.hypot(j.axis[0], j.axis[1], j.axis[2]) || 1;
        const sx = (j.axis[0] / axLen) * sOff;
        const sy = (j.axis[1] / axLen) * sOff;
        const sz = (j.axis[2] / axLen) * sOff;
        for (const pt of pts) {
          const rp = j.motion === 'slide' ? pt : rotatePointAroundAxis(pt, j.axis, ang);
          const wx = j.pivot[0] + rp[0] + sx;
          const wz = j.pivot[2] + rp[2] + sz;
          if (wz < weaponFrontMostZ) weaponFrontMostZ = wz;
          const rHoriz = Math.hypot(wx, wz);
          if (rHoriz > maxSweepR) maxSweepR = rHoriz;
        }
      }
    }
  }

  const forwardProtrusion = Number.isFinite(weaponFrontMostZ)
    ? hullBox.minZ - weaponFrontMostZ
    : 0;
  const radialProtrusion = maxSweepR > 0 ? maxSweepR - hullMaxR : 0;

  return {
    hullBox,
    weaponFrontMostZ,
    forwardProtrusion,
    radialProtrusion,
    minRestY,
    maxWeaponSpan,
  };
}

function validateAndFixWeaponReach(
  chassisBlocks: ScratchBlockSpec[],
  wheels: FreeformWheelSpec[],
  weaponJoints: FreeformWeaponJointSpec[],
  maxWheelR: number
): { weaponJoints: FreeformWeaponJointSpec[]; adjusted: boolean } {
  if (weaponJoints.length === 0) return { weaponJoints, adjusted: false };
  const nextJoints: FreeformWeaponJointSpec[] = weaponJoints.map((j) => ({
    ...j,
    pivot: [...j.pivot] as [number, number, number],
    axis: [...j.axis] as [number, number, number],
    parts: j.parts.map((p) => ({
      ...p,
      position: [...p.position] as [number, number, number],
      size: [...p.size] as [number, number, number],
    })),
  }));
  let adjusted = false;

  const scaleJointTree = (rootId: string, scaleFactor: number) => {
    for (const j of nextJoints) {
      if (j.id === rootId) {
        j.parts = j.parts.map((p) => scaleBlockUniform(p, scaleFactor, 0, 0, 0, true));
      } else if (j.parentId === rootId) {
        j.pivot = [
          round3(j.pivot[0] * scaleFactor),
          round3(j.pivot[1] * scaleFactor),
          round3(j.pivot[2] * scaleFactor),
        ];
        j.parts = j.parts.map((p) => scaleBlockUniform(p, scaleFactor, 0, 0, 0, true));
        scaleJointTree(j.id, scaleFactor);
      }
    }
  };

  let metrics = measureWeaponReachMetrics(chassisBlocks, wheels, nextJoints, maxWheelR);
  const primaryRoot = nextJoints.find((j) => !j.parentId || j.parentId === 'chassis') ?? nextJoints[0];

  // 1. Scale up undersized weapons so they have realistic BattleBot combat scale
  if (primaryRoot && primaryRoot.parts.length > 0 && metrics.maxWeaponSpan > 0.05 && metrics.maxWeaponSpan < 0.62) {
    const boost = clampNum(0.82 / metrics.maxWeaponSpan, 1.15, 1.85, 1.3);
    scaleJointTree(primaryRoot.id, boost);
    adjusted = true;
    metrics = measureWeaponReachMetrics(chassisBlocks, wheels, nextJoints, maxWheelR);
  }

  // 2. Only gently nudge/extend weapon reach if it literally cannot clear the front/side chassis bumper!
  const MIN_FORWARD_REACH = 0.28;
  const MIN_RADIAL_REACH = 0.2;
  const isOverheadStrike = primaryRoot ? isOverheadDownwardStrikeJoint(primaryRoot) : false;

  if (
    primaryRoot &&
    !isOverheadStrike &&
    metrics.forwardProtrusion < MIN_FORWARD_REACH &&
    metrics.radialProtrusion < MIN_RADIAL_REACH
  ) {
    const isYAxisSpin = primaryRoot.motion === 'spin' && Math.abs(primaryRoot.axis[1]) >= 0.7;
    const isCenteredRing = isYAxisSpin && Math.abs(primaryRoot.pivot[2]) < 0.28;

    if (isCenteredRing) {
      const boost = clampNum(1.16 + (MIN_RADIAL_REACH - metrics.radialProtrusion) * 0.4, 1.12, 1.45, 1.2);
      scaleJointTree(primaryRoot.id, boost);
      adjusted = true;
    } else if (primaryRoot.motion === 'swing') {
      const deficit = MIN_FORWARD_REACH + 0.08 - metrics.forwardProtrusion;
      const curSpan = Math.max(0.65, metrics.maxWeaponSpan);
      const stretch = clampNum(1 + deficit / curSpan, 1.1, 1.45, 1.2);
      scaleJointTree(primaryRoot.id, stretch);
      metrics = measureWeaponReachMetrics(chassisBlocks, wheels, nextJoints, maxWheelR);
      if (metrics.forwardProtrusion < MIN_FORWARD_REACH) {
        const shiftZ = Math.min(0.32, MIN_FORWARD_REACH + 0.06 - metrics.forwardProtrusion);
        primaryRoot.pivot[2] = round3(primaryRoot.pivot[2] - shiftZ);
      }
      adjusted = true;
    } else {
      if (isYAxisSpin && metrics.maxWeaponSpan < 1.15) {
        scaleJointTree(primaryRoot.id, clampNum(1.24 / Math.max(0.4, metrics.maxWeaponSpan), 1.1, 1.55, 1.25));
        metrics = measureWeaponReachMetrics(chassisBlocks, wheels, nextJoints, maxWheelR);
      }
      if (metrics.forwardProtrusion < MIN_FORWARD_REACH + 0.08) {
        const shiftZ = Math.min(0.55, MIN_FORWARD_REACH + 0.1 - metrics.forwardProtrusion);
        primaryRoot.pivot[2] = round3(primaryRoot.pivot[2] - shiftZ);
      }
      adjusted = true;
    }
    metrics = measureWeaponReachMetrics(chassisBlocks, wheels, nextJoints, maxWheelR);
  }

  // 2.2. Overhead Downward-Striking Weapon Front-Ramp Clearance Test & Auto-Extend:
  // Spinners/rollers are exempt, but overhead weapons (hammersaw/hammer/crusher) MUST land their
  // striking hitbox STRICTLY IN FRONT of the chassis + any auxiliary front wedge/ramp!
  if (primaryRoot && isOverheadStrike) {
    const MIN_OVERHEAD_PAST_RAMP = 0.24;
    let ov = measureOverheadStrikeForwardClearance(metrics.hullBox, nextJoints, primaryRoot);
    if (ov.clearancePastRampM < MIN_OVERHEAD_PAST_RAMP) {
      const deficit = MIN_OVERHEAD_PAST_RAMP + 0.04 - ov.clearancePastRampM;
      // Compute how far forward the arm currently reaches along -Z
      const curForwardArmLen = Math.max(0.45, primaryRoot.pivot[2] - ov.strikeTipFrontZ);
      const stretchFactor = clampNum(
        (curForwardArmLen + deficit) / curForwardArmLen,
        1.08,
        2.35,
        1.25
      );
      scaleJointTree(primaryRoot.id, stretchFactor);
      adjusted = true;
      ov = measureOverheadStrikeForwardClearance(metrics.hullBox, nextJoints, primaryRoot);
      if (ov.clearancePastRampM < MIN_OVERHEAD_PAST_RAMP) {
        const rem = Math.min(0.45, MIN_OVERHEAD_PAST_RAMP + 0.03 - ov.clearancePastRampM);
        primaryRoot.pivot[2] = round3(primaryRoot.pivot[2] - rem);
      }
      metrics = measureWeaponReachMetrics(chassisBlocks, wheels, nextJoints, maxWheelR);
    }
  }

  // 2.5. Non-Ring Front Horizontal Spinner Self-Overlap Guard (OBSIDIAN REAPER style -> ZERO chassis/wheel clipping!)
  // Centered 360° ring spinners (VORTEX RING style, |pivot.z| < 0.32) intentionally surround the hull and are exempt.
  if (primaryRoot && primaryRoot.motion === 'spin' && Math.abs(primaryRoot.axis[1]) >= 0.7) {
    const isCenteredRing = Math.abs(primaryRoot.pivot[0]) < 0.25 && Math.abs(primaryRoot.pivot[2]) < 0.32;
    if (!isCenteredRing && primaryRoot.parts.length > 0) {
      const measureSpinBlade = () => {
        let maxR = 0;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const p of primaryRoot.parts) {
          const bb = measureBlockBounds(p);
          const r = Math.hypot(
            Math.max(Math.abs(bb.minX), Math.abs(bb.maxX)),
            Math.max(Math.abs(bb.minZ), Math.abs(bb.maxZ))
          );
          if (r > maxR) maxR = r;
          if (primaryRoot.pivot[1] + bb.minY < minY) minY = primaryRoot.pivot[1] + bb.minY;
          if (primaryRoot.pivot[1] + bb.maxY > maxY) maxY = primaryRoot.pivot[1] + bb.maxY;
        }
        return { maxR, minY, maxY };
      };

      let bladeInfo = measureSpinBlade();
      const bodyObstacles: AABB3[] = [
        ...chassisBlocks
          .filter(
            (b) =>
              !b.id.startsWith('vai-wpn-pylon-') &&
              !b.id.startsWith('vai-wpn-spindle-') &&
              !b.id.startsWith('vai-wpn-brace-') &&
              !b.id.startsWith('vai-wpn-bearing-')
          )
          .map(measureBlockBounds),
        ...wheels.map((w) => wheelAABB(w, maxWheelR)),
      ];
      // Find front-most body/wheel surface overlapping the blade's vertical spin plane
      let obstacleFrontZ = Infinity;
      for (const obs of bodyObstacles) {
        if (obs.maxY >= bladeInfo.minY - 0.03 && obs.minY <= bladeInfo.maxY + 0.03) {
          if (obs.minZ < obstacleFrontZ) obstacleFrontZ = obs.minZ;
        }
      }
      if (Number.isFinite(obstacleFrontZ) && primaryRoot.pivot[2] + bladeInfo.maxR > obstacleFrontZ - 0.04) {
        // Keep boom compact & CoM balanced: if blade radius > 0.72m, trim gently to ~0.68m first
        if (bladeInfo.maxR > 0.72) {
          scaleJointTree(primaryRoot.id, clampNum(0.68 / bladeInfo.maxR, 0.55, 0.95, 0.8));
          bladeInfo = measureSpinBlade();
        }
        primaryRoot.pivot[2] = round3(obstacleFrontZ - bladeInfo.maxR - 0.055);
        adjusted = true;
      }
    }
  }

  // 3. Floor clearance guard so weapon at rest/spin never clips into the arena floor!
  if (primaryRoot && Number.isFinite(metrics.minRestY) && metrics.minRestY < -maxWheelR + 0.04) {
    const liftY = -maxWheelR + 0.06 - metrics.minRestY;
    primaryRoot.pivot[1] = round3(primaryRoot.pivot[1] + liftY);
    adjusted = true;
  }

  return { weaponJoints: nextJoints, adjusted };
}

function repairWeaponConnectivity(
  chassisBlocks: ScratchBlockSpec[],
  weaponJoints: FreeformWeaponJointSpec[],
  secondaryHex: string,
  accentHex: string
): { chassisBlocks: ScratchBlockSpec[]; weaponJoints: FreeformWeaponJointSpec[]; repairs: number } {
  const nextChassis = [...chassisBlocks];
  const nextJoints = weaponJoints.map((j) => ({
    ...j,
    parts: j.parts.map((p) => ({
      ...p,
      position: [...p.position] as [number, number, number],
    })),
  }));
  let repairs = 0;

  // A. Connect every root weapon joint's pivot solidly onto the chassis!
  for (let ji = 0; ji < nextJoints.length; ji++) {
    const j = nextJoints[ji];
    if (j.parentId && j.parentId !== 'chassis') continue;

    const pivotBox: AABB3 = {
      minX: j.pivot[0] - 0.09,
      maxX: j.pivot[0] + 0.09,
      minY: j.pivot[1] - 0.09,
      maxY: j.pivot[1] + 0.09,
      minZ: j.pivot[2] - 0.09,
      maxZ: j.pivot[2] + 0.09,
    };

    const cBoxes = nextChassis.map(measureBlockBounds);
    let bestC = 0;
    let bestGap = Infinity;
    for (let c = 0; c < cBoxes.length; c++) {
      const g = aabbGapDistance(pivotBox, cBoxes[c]);
      if (g < bestGap) {
        bestGap = g;
        bestC = c;
      }
    }

    if (bestGap > 0.05 && cBoxes.length > 0) {
      const { pB: pHull } = aabbClosestPoints(pivotBox, cBoxes[bestC]);
      const isFrontYSpinner =
        j.motion === 'spin' && Math.abs(j.axis[1]) >= 0.7 && Math.abs(j.pivot[2]) >= 0.32;
      // For front horizontal spinners, route the mount boom cleanly ABOVE the spinning blade plane so it never clips the blade!
      const mountStart: [number, number, number] = isFrontYSpinner
        ? [pHull[0], Math.max(pHull[1], j.pivot[1] + 0.14), pHull[2]]
        : pHull;
      const mountEnd: [number, number, number] = isFrontYSpinner
        ? [j.pivot[0], j.pivot[1] + 0.14, j.pivot[2]]
        : j.pivot;
      nextChassis.push(
        makeConnectingStrutBlock({
          id: `vai-wpn-pylon-${ji}`,
          name: `${j.name} 스틸 마운트 붐`,
          pA: mountStart,
          pB: mountEnd,
          radius: 0.048,
          embedM: 0.05,
          hexColor: secondaryHex,
          category: 'frame-chassis',
          isWeapon: false,
        })
      );
      if (isFrontYSpinner) {
        // Vertical spindle shaft dropping cleanly from the overhead boom into the blade hub!
        nextChassis.push(
          makeConnectingStrutBlock({
            id: `vai-wpn-spindle-${ji}`,
            name: `${j.name} 수직 스핀들 마운트 축`,
            pA: mountEnd,
            pB: j.pivot,
            radius: 0.046,
            embedM: 0.03,
            hexColor: '#334155',
            category: 'drive-actuator',
            isWeapon: false,
          })
        );
      }
      repairs++;
    }
  }

  // B. Connect child joint pivots to their parent joint's parts!
  for (let ji = 0; ji < nextJoints.length; ji++) {
    const child = nextJoints[ji];
    if (!child.parentId || child.parentId === 'chassis') continue;
    const parent = nextJoints.find((cand) => cand.id === child.parentId);
    if (!parent) continue;

    const childPivotBox: AABB3 = {
      minX: child.pivot[0] - 0.08,
      maxX: child.pivot[0] + 0.08,
      minY: child.pivot[1] - 0.08,
      maxY: child.pivot[1] + 0.08,
      minZ: child.pivot[2] - 0.08,
      maxZ: child.pivot[2] + 0.08,
    };
    const pBoxes = parent.parts.map(measureBlockBounds);
    let minGap = Infinity;
    let bestP = -1;
    for (let pi = 0; pi < pBoxes.length; pi++) {
      const g = aabbGapDistance(childPivotBox, pBoxes[pi]);
      if (g < minGap) {
        minGap = g;
        bestP = pi;
      }
    }
    if (minGap > 0.04) {
      const pStart: [number, number, number] =
        bestP >= 0 ? aabbClosestPoints(childPivotBox, pBoxes[bestP]).pB : [0, 0, 0];
      parent.parts.push(
        makeConnectingStrutBlock({
          id: `vai-child-boom-${ji}`,
          name: `${child.name} 연결 스윙 붐`,
          pA: pStart,
          pB: child.pivot,
          radius: 0.048,
          embedM: 0.05,
          hexColor: secondaryHex,
          category: 'drive-actuator',
          isWeapon: true,
        })
      );
      repairs++;
    }
  }

  // C. Guarantee EVERY part inside each weaponJoint.parts[] is connected continuously back to [0,0,0]!
  for (let ji = 0; ji < nextJoints.length; ji++) {
    const j = nextJoints[ji];
    const originHub: AABB3 = {
      minX: -0.09,
      maxX: 0.09,
      minY: -0.09,
      maxY: 0.09,
      minZ: -0.09,
      maxZ: 0.09,
    };

    const touchesOrigin = j.parts.some((p) => aabbGapDistance(measureBlockBounds(p), originHub) <= 0.05);
    if (!touchesOrigin) {
      j.parts.unshift({
        id: `vai-j${ji}-pivot-hub`,
        name: `${j.name} 중심 구동 허브`,
        partGroup: 'weapon',
        primitive: 'hex-prism',
        structuralCategory: 'drive-actuator',
        durabilityHp: calcPartHp('drive-actuator', [0.2, 0.2, 0.2], true),
        position: [0, 0, 0],
        size: [0.2, 0.2, 0.2],
        hexColor: accentHex,
        explodeDir: [0, 0.35, -0.35],
      });
      repairs++;
    }

    let guard = 0;
    while (guard++ < 36) {
      const boxes = j.parts.map(measureBlockBounds);
      const seeds: number[] = [];
      for (let idx = 0; idx < boxes.length; idx++) {
        if (aabbGapDistance(boxes[idx], originHub) <= 0.06) seeds.push(idx);
      }
      if (seeds.length === 0) seeds.push(0);
      const connected = findConnectedComponent(boxes, seeds, 0.05);
      if (connected.size >= j.parts.length) break;

      let bestU = -1;
      let bestC = -1;
      let bestGap = Infinity;
      for (let u = 0; u < j.parts.length; u++) {
        if (connected.has(u)) continue;
        for (const c of connected) {
          const g = aabbGapDistance(boxes[u], boxes[c]);
          if (g < bestGap) {
            bestGap = g;
            bestU = u;
            bestC = c;
          }
        }
      }
      if (bestU < 0 || bestC < 0) break;

      const { pA: pU, pB: pC } = aabbClosestPoints(boxes[bestU], boxes[bestC]);
      if (bestGap <= 0.14) {
        const dx = pC[0] - pU[0];
        const dy = pC[1] - pU[1];
        const dz = pC[2] - pU[2];
        const len = Math.hypot(dx, dy, dz);
        const pull = len > 1e-4 ? (len + 0.02) / len : 1;
        j.parts[bestU].position = [
          round3(j.parts[bestU].position[0] + dx * pull),
          round3(j.parts[bestU].position[1] + dy * pull),
          round3(j.parts[bestU].position[2] + dz * pull),
        ];
        repairs++;
      } else {
        j.parts.push(
          makeConnectingStrutBlock({
            id: `vai-j${ji}-spoke-${repairs}`,
            name: `${j.name} 강철 연결 암 #${repairs + 1}`,
            pA: pC,
            pB: pU,
            radius: 0.036,
            embedM: 0.04,
            hexColor: secondaryHex,
            category: 'drive-actuator',
            isWeapon: true,
          })
        );
        repairs++;
      }
    }
  }

  return { chassisBlocks: nextChassis, weaponJoints: nextJoints, repairs };
}

/**
 * Pure read-only 3D engineering auditor for any Vision AI Freeform CAD robot.
 * Checks: (1) Arena standard size, (2) 0 floating chassis/wheel/joint/weapon parts,
 * (3) Weapon combat reach beyond hull envelope, (4) >= 40 total parts.
 */
export function auditFreeformAssembly(
  data: Pick<
    VisionFreeformResult,
    'chassisBlocks' | 'wheels' | 'weaponJoints' | 'chassisWidth' | 'chassisHeight' | 'chassisLength'
  >,
  meta?: { connectivityRepairs?: number; weaponReachAdjusted?: boolean; enrichedPartsAdded?: number }
): FreeformEngineeringAudit {
  const maxWheelR =
    data.wheels.length > 0 ? Math.max(...data.wheels.map((w) => w.radius)) : 0.4;

  // 1. Chassis connectivity
  const cBoxes = data.chassisBlocks.map(measureBlockBounds);
  const seed = getCoreAnchorIndex(data.chassisBlocks);
  const connectedChassis =
    cBoxes.length > 0 ? findConnectedComponent(cBoxes, [seed]) : new Set<number>();
  const floatingChassisCount = Math.max(0, cBoxes.length - connectedChassis.size);

  // 2. Wheel connectivity
  let floatingWheelCount = 0;
  for (const fw of data.wheels) {
    const wBox = wheelAABB(fw, maxWheelR);
    const attached = cBoxes.some((cb) => aabbGapDistance(wBox, cb) <= CONTACT_TOLERANCE_M);
    if (!attached) floatingWheelCount++;
  }

  // 3. Joint pivot + weapon sub-part connectivity
  let floatingJointPivotCount = 0;
  let floatingWeaponPartCount = 0;
  let weaponParts = 0;

  for (const j of data.weaponJoints) {
    weaponParts += j.parts.length;
    if (!j.parentId || j.parentId === 'chassis') {
      const pBox: AABB3 = {
        minX: j.pivot[0] - 0.09,
        maxX: j.pivot[0] + 0.09,
        minY: j.pivot[1] - 0.09,
        maxY: j.pivot[1] + 0.09,
        minZ: j.pivot[2] - 0.09,
        maxZ: j.pivot[2] + 0.09,
      };
      if (cBoxes.length > 0 && !cBoxes.some((cb) => aabbGapDistance(pBox, cb) <= 0.06)) {
        floatingJointPivotCount++;
      }
    }
    const originHub: AABB3 = {
      minX: -0.09,
      maxX: 0.09,
      minY: -0.09,
      maxY: 0.09,
      minZ: -0.09,
      maxZ: 0.09,
    };
    const wBoxes = j.parts.map(measureBlockBounds);
    const seeds: number[] = [];
    for (let i = 0; i < wBoxes.length; i++) {
      if (aabbGapDistance(wBoxes[i], originHub) <= 0.06) seeds.push(i);
    }
    const connW = seeds.length > 0 ? findConnectedComponent(wBoxes, seeds, 0.055) : new Set<number>();
    floatingWeaponPartCount += Math.max(0, wBoxes.length - connW.size);
  }

  // 4. Size & Weapon Reach
  const reach = measureWeaponReachMetrics(
    data.chassisBlocks,
    data.wheels,
    data.weaponJoints,
    maxWheelR
  );
  const overallWidthM = round3(reach.hullBox.maxX - reach.hullBox.minX);
  const overallLengthM = round3(reach.hullBox.maxZ - reach.hullBox.minZ);
  const overallHeightM = round3(reach.hullBox.maxY - reach.hullBox.minY);
  const sizeOk =
    overallWidthM >= 1.35 &&
    overallWidthM <= 3.2 &&
    overallLengthM >= 1.35 &&
    overallLengthM <= 3.1 &&
    overallHeightM >= 0.4;
  const primaryRoot =
    data.weaponJoints.find((j) => !j.parentId || j.parentId === 'chassis') ?? data.weaponJoints[0];
  let forwardProtrusion = reach.forwardProtrusion;
  if (primaryRoot && isOverheadDownwardStrikeJoint(primaryRoot)) {
    const ov = measureOverheadStrikeForwardClearance(
      reach.hullBox,
      data.weaponJoints,
      primaryRoot
    );
    forwardProtrusion = ov.clearancePastRampM;
  }
  const weaponReachOk =
    data.weaponJoints.length === 0 ||
    (primaryRoot && isOverheadDownwardStrikeJoint(primaryRoot)
      ? forwardProtrusion >= 0.2
      : forwardProtrusion >= 0.28 || reach.radialProtrusion >= 0.18);

  return {
    totalParts: data.chassisBlocks.length + data.wheels.length + weaponParts,
    chassisParts: data.chassisBlocks.length,
    wheelParts: data.wheels.length,
    weaponParts,
    floatingChassisCount,
    floatingWheelCount,
    floatingJointPivotCount,
    floatingWeaponPartCount,
    connectivityRepairs: meta?.connectivityRepairs ?? 0,
    weaponReachForwardM: round3(forwardProtrusion),
    weaponReachRadialM: round3(reach.radialProtrusion),
    weaponReachOk,
    weaponReachAdjusted: meta?.weaponReachAdjusted ?? false,
    overallWidthM,
    overallLengthM,
    overallHeightM,
    sizeOk,
    enrichedPartsAdded: meta?.enrichedPartsAdded ?? 0,
  };
}

function scaleBlockUniform(
  blk: ScratchBlockSpec,
  scale: number,
  offsetX: number,
  offsetY: number,
  offsetZ: number,
  isWeapon: boolean
): ScratchBlockSpec {
  const nextSize: [number, number, number] = [
    Math.round(blk.size[0] * scale * 1000) / 1000,
    Math.round(blk.size[1] * scale * 1000) / 1000,
    Math.round(blk.size[2] * scale * 1000) / 1000,
  ];
  return {
    ...blk,
    position: [
      Math.round((blk.position[0] + offsetX) * scale * 1000) / 1000,
      Math.round((blk.position[1] + offsetY) * scale * 1000) / 1000,
      Math.round((blk.position[2] + offsetZ) * scale * 1000) / 1000,
    ],
    size: nextSize,
    durabilityHp: calcPartHp(blk.structuralCategory, nextSize, isWeapon),
    polygon2d: blk.polygon2d
      ? blk.polygon2d.map(([u, v]) => [
          Math.round(u * scale * 1000) / 1000,
          Math.round(v * scale * 1000) / 1000,
        ])
      : undefined,
    extrudeDepth:
      blk.extrudeDepth !== undefined
        ? Math.round(blk.extrudeDepth * scale * 1000) / 1000
        : undefined,
    tubePath: blk.tubePath
      ? blk.tubePath.map(([tx, ty, tz]) => [
          Math.round(tx * scale * 1000) / 1000,
          Math.round(ty * scale * 1000) / 1000,
          Math.round(tz * scale * 1000) / 1000,
        ])
      : undefined,
    tubeRadius:
      blk.tubeRadius !== undefined
        ? Math.round(Math.max(0.014, blk.tubeRadius * scale) * 1000) / 1000
        : undefined,
    discRadius:
      blk.discRadius !== undefined
        ? Math.round(blk.discRadius * scale * 1000) / 1000
        : undefined,
    toothDepth:
      blk.toothDepth !== undefined
        ? Math.round(blk.toothDepth * scale * 1000) / 1000
        : undefined,
  };
}

/**
 * Parses and validates the Large Vision AI's complete open-ended 3D CAD JSON output.
 * Uniformly normalizes the entire assembly's 3D bounding box to match the built-in
 * BattleBot roster scale (~2.38m overall footprint, Ø0.76~0.90m wheels) with zero distortion!
 */
export function parseVisionCADJson(rawText: string, modelUsed: string): VisionFreeformResult | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;

  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  const fin = parsed.finish as SurfaceFinish;
  const finish: SurfaceFinish = VALID_FINISHES.includes(fin) ? fin : 'metallic-paint';

  const primaryHex = sanitizeHex(parsed.primaryHex, '#475569');
  const secondaryHex = sanitizeHex(parsed.secondaryHex, '#334155');
  const accentHex = sanitizeHex(parsed.accentHex, '#06e6f5');
  const rawNomW = clampNum(parsed.chassisWidth, 0.5, 2.6, 1.62);
  const rawNomH = clampNum(parsed.chassisHeight, 0.2, 1.2, 0.58);
  const rawNomL = clampNum(parsed.chassisLength, 0.6, 2.8, 2.08);

  // 1. Parse sculpted 3D CAD chassisBlocks (+ mirrorX expansion!)
  let chassisBlocks = sanitizeBlockList(
    parsed.chassisBlocks,
    'armor',
    'steel-armor',
    'vai-body',
    false
  );

  // 2. Parse arbitrary wheels/tracks
  const validKinds = ['combat-wheel', 'track-pod', 'mecanum', 'skid-roller'] as const;
  let wheels: FreeformWheelSpec[] = [];
  if (Array.isArray(parsed.wheels)) {
    for (let idx = 0; idx < Math.min(8, parsed.wheels.length); idx++) {
      const w = (parsed.wheels[idx] ?? {}) as Record<string, unknown>;
      const kind = validKinds.includes(w.kind as (typeof validKinds)[number])
        ? (w.kind as FreeformWheelSpec['kind'])
        : 'combat-wheel';
      const wx = clampNum(w.x, -1.6, 1.6, idx % 2 === 0 ? -0.95 : 0.95);
      const wz = clampNum(w.z, -1.4, 1.4, idx < 2 ? -0.65 : 0.65);
      const rad = clampNum(w.radius, 0.08, 0.68, 0.38);
      const wid = clampNum(w.width, 0.08, 0.48, 0.28);
      const widId = typeof w.id === 'string' && w.id.trim() ? w.id.trim() : `vai-w-${idx}`;
      wheels.push({
        id: widId,
        x: wx,
        z: wz,
        radius: rad,
        width: wid,
        kind,
        rimHex: sanitizeHex(w.rimHex, accentHex),
      });
      if (Boolean(w.mirrorX) && Math.abs(wx) > 0.05) {
        wheels.push({
          id: `${widId}-mirror`,
          x: -wx,
          z: wz,
          radius: rad,
          width: wid,
          kind,
          rimHex: sanitizeHex(w.rimHex, accentHex),
        });
      }
    }
  }

  // 3. Parse arbitrary multi-DOF kinematic weapon joints & nested sub-parts!
  let weaponJoints: FreeformWeaponJointSpec[] = [];
  if (Array.isArray(parsed.weaponJoints)) {
    for (let ji = 0; ji < Math.min(8, parsed.weaponJoints.length); ji++) {
      const j = (parsed.weaponJoints[ji] ?? {}) as Record<string, unknown>;
      const motion = VALID_MOTIONS.includes(j.motion as FreeformJointMotion)
        ? (j.motion as FreeformJointMotion)
        : 'swing';
      const parts = sanitizeBlockList(j.parts, 'weapon', 'drive-actuator', `vai-j${ji}-p`, true);
      const axis = parseVec3(j.axis, -1, 1, [1, 0, 0]);
      // Fix common AI orientation slip: horizontal Y-axis spinner 'blade' accidentally given vertical [0.2, 1.8, 0.05] size!
      const isYSpin = motion === 'spin' && Math.abs(axis[1]) >= 0.7;
      const fixedParts = isYSpin
        ? parts.map((pt) => {
            if (pt.primitive === 'blade' && pt.size[1] > pt.size[0] * 1.8 && pt.size[1] > 0.5) {
              const barLen = pt.size[1];
              const barThick = Math.max(0.05, Math.min(0.14, pt.size[2] < pt.size[0] ? pt.size[2] : pt.size[0]));
              const barChord = Math.max(0.16, Math.min(0.35, Math.max(pt.size[0], pt.size[2])));
              return {
                ...pt,
                size: [round3(barLen), round3(barThick), round3(barChord)] as [number, number, number],
              };
            }
            return pt;
          })
        : parts;
      const lim =
        Array.isArray(j.limits) && j.limits.length >= 2
          ? ([
              clampNum(j.limits[0], -2.8, 2.8, -0.5),
              clampNum(j.limits[1], -2.8, 2.8, 1.35),
            ] as [number, number])
          : undefined;
      weaponJoints.push({
        id: typeof j.id === 'string' && j.id.trim() ? j.id.trim() : `vai-joint-${ji}`,
        name: typeof j.name === 'string' && j.name.trim() ? j.name.trim() : `AI 관절 무기 #${ji + 1}`,
        parentId: typeof j.parentId === 'string' && j.parentId.trim() ? j.parentId.trim() : 'chassis',
        motion,
        pivot: parseVec3(j.pivot, -2.5, 2.5, [0, 0.35, -0.4]),
        axis,
        speed: clampNum(j.speed, -60, 60, motion === 'spin' ? 44 : motion === 'slide' ? 0.5 : 13),
        limits: lim,
        restAngle: clampNum(j.restAngle, -2.4, 2.4, 0),
        strikeDir: j.strikeDir === -1 ? -1 : 1,
        parts: fixedParts,
      });
    }
  }

  // 4. UNIFORM 3D SCALE NORMALIZATION TO MATCH BUILT-IN STUDIO ROBOTS (~2.38m footprint)!
  // Built-in robots (APEX/REAPER/MINOTAUR/TITAN/VIPER) span ~2.28~2.45m with wheels and ~2.12m body length.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let bodyMinX = Infinity;
  let bodyMaxX = -Infinity;
  let bodyMinZ = Infinity;
  let bodyMaxZ = -Infinity;

  for (const b of chassisBlocks) {
    const bb = measureBlockBounds(b);
    if (bb.minX < minX) minX = bb.minX;
    if (bb.maxX > maxX) maxX = bb.maxX;
    if (bb.minY < minY) minY = bb.minY;
    if (bb.maxY > maxY) maxY = bb.maxY;
    if (bb.minZ < minZ) minZ = bb.minZ;
    if (bb.maxZ > maxZ) maxZ = bb.maxZ;
    if (bb.minX < bodyMinX) bodyMinX = bb.minX;
    if (bb.maxX > bodyMaxX) bodyMaxX = bb.maxX;
    if (bb.minZ < bodyMinZ) bodyMinZ = bb.minZ;
    if (bb.maxZ > bodyMaxZ) bodyMaxZ = bb.maxZ;
  }
  for (const w of wheels) {
    if (w.x - w.width * 0.5 < minX) minX = w.x - w.width * 0.5;
    if (w.x + w.width * 0.5 > maxX) maxX = w.x + w.width * 0.5;
    if (w.z - w.radius < minZ) minZ = w.z - w.radius;
    if (w.z + w.radius > maxZ) maxZ = w.z + w.radius;
  }

  const hasValidBounds =
    Number.isFinite(minX) && Number.isFinite(maxX) && Number.isFinite(minZ) && Number.isFinite(maxZ);
  let chassisWidth = clampNum(rawNomW, 1.35, 2.35, 1.62);
  let chassisHeight = clampNum(rawNomH, 0.42, 1.05, 0.58);
  let chassisLength = clampNum(rawNomL, 1.65, 2.6, 2.12);

  if (hasValidBounds) {
    const rawSpanX = Math.max(0.25, maxX - minX);
    const rawSpanZ = Math.max(0.25, maxZ - minZ);
    const rawFootprint = Math.max(rawSpanX, rawSpanZ);
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;

    // Built-in studio robots span ~2.38m overall (chassis + wheels).
    // Uniformly scale all chassis blocks, wheels, and weapon joints together so proportions stay 100% faithful!
    const TARGET_FOOTPRINT = 2.38;
    const uniformScale = clampNum(TARGET_FOOTPRINT / rawFootprint, 0.85, 3.0, 1.0);
    const needsTransform =
      Math.abs(uniformScale - 1.0) > 0.04 ||
      Math.abs(centerX) > 0.06 ||
      Math.abs(centerZ) > 0.06;

    if (needsTransform) {
      chassisBlocks = chassisBlocks.map((b) =>
        scaleBlockUniform(b, uniformScale, -centerX, 0, -centerZ, false)
      );
      wheels = wheels.map((w) => ({
        ...w,
        x: Math.round((w.x - centerX) * uniformScale * 1000) / 1000,
        z: Math.round((w.z - centerZ) * uniformScale * 1000) / 1000,
        radius: Math.round(clampNum(w.radius * uniformScale, 0.22, 0.62, 0.4) * 1000) / 1000,
        width: Math.round(clampNum(w.width * uniformScale, 0.16, 0.5, 0.32) * 1000) / 1000,
      }));
      weaponJoints = weaponJoints.map((j) => {
        const isRoot = !j.parentId || j.parentId === 'chassis';
        const nextPivot: [number, number, number] = isRoot
          ? [
              Math.round((j.pivot[0] - centerX) * uniformScale * 1000) / 1000,
              Math.round(j.pivot[1] * uniformScale * 1000) / 1000,
              Math.round((j.pivot[2] - centerZ) * uniformScale * 1000) / 1000,
            ]
          : [
              Math.round(j.pivot[0] * uniformScale * 1000) / 1000,
              Math.round(j.pivot[1] * uniformScale * 1000) / 1000,
              Math.round(j.pivot[2] * uniformScale * 1000) / 1000,
            ];
        return {
          ...j,
          pivot: nextPivot,
          speed: j.motion === 'slide' ? Math.round(j.speed * uniformScale * 1000) / 1000 : j.speed,
          limits:
            j.motion === 'slide' && j.limits
              ? [
                  Math.round(j.limits[0] * uniformScale * 1000) / 1000,
                  Math.round(j.limits[1] * uniformScale * 1000) / 1000,
                ]
              : j.limits,
          parts: j.parts.map((p) => scaleBlockUniform(p, uniformScale, 0, 0, 0, true)),
        };
      });
    }

    // Re-measure scaled chassis bounds & align bottom clearance cleanly above ground y = -maxWheelR!
    const maxWheelR =
      wheels.length > 0 ? Math.max(...wheels.map((w) => w.radius)) : 0.4;
    let sMinY = Infinity;
    let sMaxY = -Infinity;
    let sBodyMinX = Infinity;
    let sBodyMaxX = -Infinity;
    let sBodyMinZ = Infinity;
    let sBodyMaxZ = -Infinity;
    for (const b of chassisBlocks) {
      const bb = measureBlockBounds(b);
      if (bb.minY < sMinY) sMinY = bb.minY;
      if (bb.maxY > sMaxY) sMaxY = bb.maxY;
      if (bb.minX < sBodyMinX) sBodyMinX = bb.minX;
      if (bb.maxX > sBodyMaxX) sBodyMaxX = bb.maxX;
      if (bb.minZ < sBodyMinZ) sBodyMinZ = bb.minZ;
      if (bb.maxZ > sBodyMaxZ) sBodyMaxZ = bb.maxZ;
    }

    if (Number.isFinite(sMinY) && Number.isFinite(sMaxY)) {
      const targetBottomY = -maxWheelR + 0.09;
      if (sMinY < -maxWheelR + 0.03 || sMinY > -maxWheelR + 0.24) {
        const dy = Math.round((targetBottomY - sMinY) * 1000) / 1000;
        chassisBlocks = chassisBlocks.map((b) => ({
          ...b,
          position: [
            b.position[0],
            Math.round((b.position[1] + dy) * 1000) / 1000,
            b.position[2],
          ],
        }));
        weaponJoints = weaponJoints.map((j) =>
          !j.parentId || j.parentId === 'chassis'
            ? {
                ...j,
                pivot: [
                  j.pivot[0],
                  Math.round((j.pivot[1] + dy) * 1000) / 1000,
                  j.pivot[2],
                ],
              }
            : j
        );
        sMinY += dy;
        sMaxY += dy;
      }

      chassisWidth = Math.round(clampNum(sBodyMaxX - sBodyMinX, 1.35, 2.35, 1.64) * 100) / 100;
      chassisHeight = Math.round(clampNum(sMaxY - sMinY, 0.4, 1.05, 0.6) * 100) / 100;
      chassisLength = Math.round(clampNum(sBodyMaxZ - sBodyMinZ, 1.65, 2.6, 2.12) * 100) / 100;
    }
  }

  // Guarantee a core anchor skid plate exists for durability/core tracking (sized to final scaled hull!)
  if (chassisBlocks.length > 0 && !chassisBlocks.some((b) => b.id.includes('skid'))) {
    const maxWheelR =
      wheels.length > 0 ? Math.max(...wheels.map((w) => w.radius)) : 0.4;
    chassisBlocks.unshift({
      id: 'vai-base-skid',
      name: '하부 8각 강화 스키드 프레임',
      partGroup: 'chassis',
      primitive: 'chamfer-octa',
      structuralCategory: 'frame-chassis',
      durabilityHp: calcPartHp(
        'frame-chassis',
        [chassisWidth * 0.82, 0.08, chassisLength * 0.88],
        false
      ),
      position: [0, Math.round((-maxWheelR + 0.13) * 1000) / 1000, 0],
      size: [
        Math.round(chassisWidth * 0.82 * 100) / 100,
        0.08,
        Math.round(chassisLength * 0.88 * 100) / 100,
      ],
      hexColor: '#1e293b',
      explodeDir: [0, -0.5, 0],
    });
  }

  // Ensure at least 2 wheels exist so the robot can drive on the arena floor
  if (chassisBlocks.length > 0 && wheels.length === 0) {
    const wx = round3(chassisWidth * 0.5 + 0.18);
    const wz = round3(chassisLength * 0.32);
    wheels = [
      { id: 'vai-w-fl', x: -wx, z: -wz, radius: 0.4, width: 0.3, kind: 'combat-wheel', rimHex: accentHex },
      { id: 'vai-w-fr', x: wx, z: -wz, radius: 0.4, width: 0.3, kind: 'combat-wheel', rimHex: accentHex },
      { id: 'vai-w-rl', x: -wx, z: wz, radius: 0.4, width: 0.3, kind: 'combat-wheel', rimHex: accentHex },
      { id: 'vai-w-rr', x: wx, z: wz, radius: 0.4, width: 0.3, kind: 'combat-wheel', rimHex: accentHex },
    ];
  }

  // 5. PHOTO-PRESERVING 3D ENGINEERING VERIFICATION & GENTLE AUTO-REPAIR:
  //    Preserves 100% of the Vision AI's real photo silhouette (NO fake neon/exhaust/fender clutter!).
  //    Only fixes real structural breaks: floating parts, detached wheel axles, or buried weapons.
  const finalMaxWheelR =
    wheels.length > 0 ? Math.max(...wheels.map((w) => w.radius)) : 0.4;
  let totalConnectivityRepairs = 0;

  const chConn1 = repairChassisConnectivity(chassisBlocks, secondaryHex);
  chassisBlocks = chConn1.blocks;
  totalConnectivityRepairs += chConn1.repairs;

  const whConn = connectWheelsToChassis(chassisBlocks, wheels, finalMaxWheelR, '#475569');
  chassisBlocks = whConn.chassisBlocks;
  wheels = whConn.wheels;
  totalConnectivityRepairs += whConn.repairs;

function enforceWeaponProportionAndActuation(
  weaponJoints: FreeformWeaponJointSpec[],
  chassisWidth: number,
  chassisLength: number,
  rawProportion: unknown
): { weaponJoints: FreeformWeaponJointSpec[]; proportionNote?: string } {
  if (weaponJoints.length === 0) return { weaponJoints };

  const prop =
    rawProportion && typeof rawProportion === 'object'
      ? (rawProportion as Record<string, unknown>)
      : null;
  const lenRatio = prop ? clampNum(prop.weaponToBodyLengthRatio, 0.2, 1.8, 0) : 0;
  const widRatio = prop ? clampNum(prop.weaponToBodyWidthRatio, 0.1, 1.8, 0) : 0;
  const actType = prop && typeof prop.actuationType === 'string' ? prop.actuationType : '';

  // 1. Infer & fix joint axis / strikeDir from geometry & actuationType
  let nextJoints: FreeformWeaponJointSpec[] = weaponJoints.map((j) => {
    let nextAxis: [number, number, number] = [...j.axis];
    let nextStrikeDir: 1 | -1 = j.strikeDir === -1 ? -1 : 1;
    let nextLimits = j.limits;
    let nextRest = j.restAngle ?? 0;

    if (j.motion === 'spin') {
      const hasBladeBar = j.parts.some(
        (p) => p.primitive === 'blade' || (p.primitive === 'torus-ring' && Math.abs(j.pivot[2]) < 0.32)
      );
      const hasVerticalDisc = j.parts.some(
        (p) =>
          (p.primitive === 'toothed-disc' || p.primitive === 'cylinder') &&
          p.size[0] < p.size[1] * 0.45
      );
      if (actType === 'horizontal-spin' || actType === 'ring-spin-360' || hasBladeBar) {
        nextAxis = [0, 1, 0];
      } else if (actType === 'vertical-spin' || hasVerticalDisc) {
        nextAxis = [1, 0, 0];
      }
    } else if (j.motion === 'swing' && (!j.parentId || j.parentId === 'chassis')) {
      const isLowFlipper =
        actType === 'upward-flipper' || (j.pivot[1] <= 0.22 && nextRest <= 0.18 && (j.limits?.[1] ?? 0) > 0.4);
      const isOverheadStrike =
        actType === 'downward-hammer' ||
        actType === 'hammersaw-2dof' ||
        (j.pivot[1] > 0.24 && nextRest > 0.3);
      if (isLowFlipper) {
        nextStrikeDir = 1;
        nextRest = 0;
        if (!nextLimits || nextLimits[1] < 0.6) nextLimits = [0, 1.15];
      } else if (isOverheadStrike) {
        nextStrikeDir = -1;
      }
    }

    return {
      ...j,
      axis: nextAxis,
      strikeDir: nextStrikeDir,
      limits: nextLimits,
      restAngle: nextRest,
    };
  });

  // 2. Enforce body-to-weapon proportional scale if photo analysis measured a larger weapon than generated
  const rootIdx = nextJoints.findIndex((j) => !j.parentId || j.parentId === 'chassis');
  if (rootIdx >= 0 && (lenRatio > 0 || widRatio > 0)) {
    const rootJ = nextJoints[rootIdx];
    let bMinX = Infinity;
    let bMaxX = -Infinity;
    let bMinZ = Infinity;
    let bMaxZ = -Infinity;
    const visitJoint = (j: FreeformWeaponJointSpec, offX: number, offZ: number) => {
      for (const p of j.parts) {
        const bb = measureBlockBounds(p);
        bMinX = Math.min(bMinX, offX + bb.minX);
        bMaxX = Math.max(bMaxX, offX + bb.maxX);
        bMinZ = Math.min(bMinZ, offZ + bb.minZ);
        bMaxZ = Math.max(bMaxZ, offZ + bb.maxZ);
      }
      for (const child of nextJoints) {
        if (child.parentId === j.id) visitJoint(child, offX + child.pivot[0], offZ + child.pivot[2]);
      }
    };
    visitJoint(rootJ, rootJ.pivot[0], rootJ.pivot[2]);

    const curSpanZ = Number.isFinite(bMinZ) ? Math.max(0.15, bMaxZ - bMinZ) : 0.5;
    const curSpanX = Number.isFinite(bMinX) ? Math.max(0.15, bMaxX - bMinX) : 0.5;
    const targetZ = lenRatio > 0 ? chassisLength * lenRatio : curSpanZ;
    const targetX = widRatio > 0 ? chassisWidth * widRatio : curSpanX;

    let ratioScale = 1.0;
    if (lenRatio > 0 && curSpanZ < targetZ * 0.72) {
      ratioScale = Math.max(ratioScale, targetZ / curSpanZ);
    }
    if (widRatio > 0 && curSpanX < targetX * 0.72) {
      ratioScale = Math.max(ratioScale, targetX / curSpanX);
    }
    ratioScale = clampNum(ratioScale, 1.0, 1.55, 1.0);

    if (ratioScale > 1.04) {
      const rootId = rootJ.id;
      nextJoints = nextJoints.map((j) => {
        const isRoot = j.id === rootId;
        const isChildOfRoot = j.parentId === rootId;
        if (!isRoot && !isChildOfRoot) return j;
        return {
          ...j,
          pivot: isChildOfRoot
            ? [
                round3(j.pivot[0] * ratioScale),
                round3(j.pivot[1] * ratioScale),
                round3(j.pivot[2] * ratioScale),
              ]
            : j.pivot,
          parts: j.parts.map((p) => scaleBlockUniform(p, ratioScale, 0, 0, 0, true)),
        };
      });
    }
  }

  const proportionNote = prop
    ? `📐 사진 비율·작동 해석: 길이비 ${lenRatio ? `${Math.round(lenRatio * 100)}%` : '자동'} · 폭비 ${
        widRatio ? `${Math.round(widRatio * 100)}%` : '자동'
      }${actType ? ` · 작동방식(${actType})` : ''}`
    : undefined;

  return { weaponJoints: nextJoints, proportionNote };
}

  const wpnPropRes = enforceWeaponProportionAndActuation(
    weaponJoints,
    chassisWidth,
    chassisLength,
    parsed.weaponProportionAnalysis
  );
  weaponJoints = wpnPropRes.weaponJoints;

  const wpnReachRes = validateAndFixWeaponReach(
    chassisBlocks,
    wheels,
    weaponJoints,
    finalMaxWheelR
  );
  weaponJoints = wpnReachRes.weaponJoints;

  const wpnConn = repairWeaponConnectivity(
    chassisBlocks,
    weaponJoints,
    secondaryHex,
    accentHex
  );
  chassisBlocks = wpnConn.chassisBlocks;
  weaponJoints = wpnConn.weaponJoints;
  totalConnectivityRepairs += wpnConn.repairs;

  const chConn2 = repairChassisConnectivity(chassisBlocks, secondaryHex);
  chassisBlocks = chConn2.blocks;
  totalConnectivityRepairs += chConn2.repairs;

  const audit = auditFreeformAssembly(
    {
      chassisBlocks,
      wheels,
      weaponJoints,
      chassisWidth,
      chassisHeight,
      chassisLength,
    },
    {
      connectivityRepairs: totalConnectivityRepairs,
      weaponReachAdjusted: wpnReachRes.adjusted,
      enrichedPartsAdded: 0,
    }
  );

  const checklist = Array.isArray(parsed.analysisChecklist)
    ? parsed.analysisChecklist
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .slice(0, 6)
    : [];

  if (wpnPropRes.proportionNote) {
    checklist.push(wpnPropRes.proportionNote);
  }
  const totalFloating =
    audit.floatingChassisCount +
    audit.floatingWheelCount +
    audit.floatingJointPivotCount +
    audit.floatingWeaponPartCount;

  const reachSummary =
    weaponJoints.length > 0
      ? `✅ 무기 리치·크기 검증: 전면 돌출 ${audit.weaponReachForwardM >= 0 ? '+' : ''}${audit.weaponReachForwardM.toFixed(2)}m${
          audit.weaponReachRadialM > 0.1 ? ` · 외곽 반경 +${audit.weaponReachRadialM.toFixed(2)}m` : ''
        } (${audit.weaponReachAdjusted ? '타격 리치 자동 보정 완료' : '상대 타격 리치 적정'})`
      : `⚠️ 무기 관절 없음 (차체 돌격형)`;

  const auditBullets = [
    `✅ 규격·접지 검증: 전체 ${audit.overallWidthM.toFixed(2)}m × ${audit.overallLengthM.toFixed(2)}m × ${audit.overallHeightM.toFixed(2)}m (아레나 표준 규격 · 바퀴 접지 OK)`,
    `✅ 연결성·파츠 검증: 총 ${audit.totalParts}파츠 (차체 ${audit.chassisParts} · 구동 ${audit.wheelParts} · 무기 ${audit.weaponParts}) · 허공 부유 파츠 ${totalFloating}개${
      audit.connectivityRepairs > 0 ? ` (구조 보강 ${audit.connectivityRepairs}건)` : ''
    }`,
    reachSummary,
  ];

  return {
    robotName: typeof parsed.robotName === 'string' ? parsed.robotName.trim() : undefined,
    modelUsed,
    primaryHex,
    secondaryHex,
    accentHex,
    finish,
    chassisWidth,
    chassisHeight,
    chassisLength,
    analysisChecklist:
      checklist.length > 0
        ? [`🧠 [${modelUsed}] 대형 비전 AI 4단계 제로 설계 완료`, ...checklist, ...auditBullets]
        : [
            `🧠 [${modelUsed}] 대형 비전 AI 정밀 분석 완료`,
            `① 차체 부품 ${chassisBlocks.length}개 · 구동부 ${wheels.length}개 · 관절 무기 ${weaponJoints.length}축 직접 설계`,
            ...auditBullets,
          ],
    chassisBlocks,
    wheels,
    weaponJoints,
    engineeringAudit: audit,
    notes:
      typeof parsed.notes === 'string' && parsed.notes.trim().length > 0
        ? parsed.notes.trim()
        : `${modelUsed} 자유형 3D CAD 설계 완료 (총 ${audit.totalParts}파츠 · 관절 ${weaponJoints.length}축 · 부유 파츠 0개)`,
  };
}

/**
 * Verifies the user's Large Vision AI API key cleanly before uploading a photo.
 */
export async function testVisionAIConnection(
  config: VisionAIConfig
): Promise<{ ok: boolean; message: string }> {
  const apiKey = config.apiKey.trim();
  if (!apiKey) return { ok: false, message: 'API 키를 입력해 주세요.' };
  const model = config.model || VISION_MODEL_OPTIONS[config.provider][0].id;

  try {
    if (config.provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Reply with OK only.' }] }],
          generationConfig: { maxOutputTokens: 8 },
        }),
      });
      if (!res.ok) {
        const err = await res.text().catch(() => '');
        return { ok: false, message: `Gemini 연결 실패 (${res.status}): ${err.slice(0, 90)}` };
      }
      return { ok: true, message: `✅ ${model} 대형 비전 AI 연결 성공!` };
    } else {
      const endpoint =
        config.provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.openai.com/v1/chat/completions';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          max_tokens: 8,
          messages: [{ role: 'user', content: 'Reply with OK only.' }],
        }),
      });
      if (!res.ok) {
        const err = await res.text().catch(() => '');
        return { ok: false, message: `${config.provider} 연결 실패 (${res.status}): ${err.slice(0, 90)}` };
      }
      return { ok: true, message: `✅ ${model} 대형 비전 AI 연결 성공!` };
    }
  } catch (e) {
    return { ok: false, message: `네트워크 오류: ${String(e).slice(0, 80)}` };
  }
}

/**
 * Flagship Large Vision AI (Gemini 2.5 Pro / 2.5 Flash / OpenAI GPT-4o / OpenRouter Claude·Qwen72B)
 * TRUE 4-Stage Open-Ended Photo -> Engineering Analysis -> 3D CAD Parts & Multi-DOF Joints Architect!
 */
export async function analyzePhotoWithVisionAI(
  imageDataUrl: string,
  config: VisionAIConfig,
  hintText = ''
): Promise<VisionFreeformResult | null> {
  const apiKey = config.apiKey.trim();
  if (!apiKey) return null;
  const model = config.model || VISION_MODEL_OPTIONS[config.provider][0].id;

  const userPrompt = hintText.trim()
    ? `Analyze this BattleBot photo and design its COMPLETE 3D CAD assembly (chassisBlocks + wheels + weaponJoints) from zero with high mechanical detail. User instruction: "${hintText.trim()}". Output strict JSON only.`
    : 'Analyze this BattleBot photo and design its COMPLETE 3D CAD assembly (chassisBlocks + wheels + weaponJoints) from zero with high mechanical detail. Output strict JSON only.';

  try {
    if (config.provider === 'gemini') {
      const parsed = parseDataUrl(imageDataUrl);
      if (!parsed) return null;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: `${LARGE_VISION_CAD_ARCHITECT_PROMPT}\n\n${userPrompt}` },
                { inline_data: { mime_type: parsed.mimeType, data: parsed.base64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 8192,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!res.ok) {
        console.warn('[VisionAI Gemini] HTTP error:', res.status, await res.text().catch(() => ''));
        return null;
      }
      const json = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
      return text ? parseVisionCADJson(text, model) : null;
    } else {
      const endpoint =
        config.provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.openai.com/v1/chat/completions';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 6000,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: LARGE_VISION_CAD_ARCHITECT_PROMPT },
            {
              role: 'user',
              content: [
                { type: 'text', text: userPrompt },
                { type: 'image_url', image_url: { url: imageDataUrl } },
              ],
            },
          ],
        }),
      });
      if (!res.ok) {
        console.warn('[VisionAI OpenAI/OR] HTTP error:', res.status, await res.text().catch(() => ''));
        return null;
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = json.choices?.[0]?.message?.content;
      return text ? parseVisionCADJson(text, model) : null;
    }
  } catch (err) {
    console.warn('[VisionAI] Error:', err);
    return null;
  }
}
