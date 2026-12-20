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
  Stage 3: Design the ENTIRE robot body as 24~40 sculpted, cohesive industrial 3D CAD blocks ("chassisBlocks") using diverse primitives — use "mirrorX": true on any side part (x > 0) to automatically mirror the left counterpart for crisp symmetry!
  Stage 4: Design the EXACT mobility modules ("wheels") and articulated weapon kinematic chain ("weaponJoints") with 10~20 detailed 3D weapon parts!

COORDINATE SYSTEM (METERS — FOLLOW STRICTLY!):
- Front of robot faces -Z. Rear faces +Z. Up is +Y. Right is +X. Left is -X.
- Origin y = 0 is the WHEEL AXLE HEIGHT! The arena floor is at y = -maxWheelRadius.
- Keep chassis bottom skid at y = -maxWheelRadius + 0.08 so the body clears the floor cleanly.
- Typical chassis bounds: width 1.4~2.0m (x in [-0.95, 0.95]), length 1.7~2.4m (z in [-1.2, 1.2]), height 0.4~0.9m.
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

  for (let i = 0; i < Math.min(60, rawList.length); i++) {
    const p = (rawList[i] ?? {}) as Record<string, unknown>;
    const prim = VALID_PRIMS.includes(p.primitive as CADPrimitiveType)
      ? (p.primitive as CADPrimitiveType)
      : 'chamfer-octa';
    const cat = VALID_CATS.includes(p.structuralCategory as StructuralCategory)
      ? (p.structuralCategory as StructuralCategory)
      : defaultCat;
    const size = parseVec3(p.size, 0.03, 2.6, [0.22, 0.18, 0.45]);
    const pos = parseVec3(p.position, -2.5, 2.5, [0, 0, 0]);
    const rot = Array.isArray(p.rotation)
      ? parseVec3(p.rotation, -6.3, 6.3, [0, 0, 0])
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

function measureBlockBounds(blk: ScratchBlockSpec): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} {
  const [px, py, pz] = blk.position;
  const [sx, sy, sz] = blk.size;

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
      return {
        minX: px - depth * 0.5,
        maxX: px + depth * 0.5,
        minY: py + minV,
        maxY: py + maxV,
        minZ: pz - maxU,
        maxZ: pz - minU,
      };
    }
    if (plane === 'xz') {
      return {
        minX: px + minU,
        maxX: px + maxU,
        minY: py - depth * 0.5,
        maxY: py + depth * 0.5,
        minZ: pz - maxV,
        maxZ: pz - minV,
      };
    }
    return {
      minX: px + minU,
      maxX: px + maxU,
      minY: py + minV,
      maxY: py + maxV,
      minZ: pz - depth * 0.5,
      maxZ: pz + depth * 0.5,
    };
  }

  if (blk.primitive === 'tube-path' && blk.tubePath && blk.tubePath.length >= 2) {
    const r = blk.tubeRadius ?? 0.045;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [tx, ty, tz] of blk.tubePath) {
      if (px + tx - r < minX) minX = px + tx - r;
      if (px + tx + r > maxX) maxX = px + tx + r;
      if (py + ty - r < minY) minY = py + ty - r;
      if (py + ty + r > maxY) maxY = py + ty + r;
      if (pz + tz - r < minZ) minZ = pz + tz - r;
      if (pz + tz + r > maxZ) maxZ = pz + tz + r;
    }
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }

  if (blk.primitive === 'toothed-disc') {
    const r = blk.discRadius ?? Math.max(sy, sz) * 0.5;
    const t = Math.max(0.04, Math.min(0.24, sx));
    return {
      minX: px - t * 0.5,
      maxX: px + t * 0.5,
      minY: py - r,
      maxY: py + r,
      minZ: pz - r,
      maxZ: pz + r,
    };
  }

  return {
    minX: px - sx * 0.5,
    maxX: px + sx * 0.5,
    minY: py - sy * 0.5,
    maxY: py + sy * 0.5,
    minZ: pz - sz * 0.5,
    maxZ: pz + sz * 0.5,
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
        axis: parseVec3(j.axis, -1, 1, [1, 0, 0]),
        speed: clampNum(j.speed, -60, 60, motion === 'spin' ? 44 : motion === 'slide' ? 0.5 : 13),
        limits: lim,
        restAngle: clampNum(j.restAngle, -2.4, 2.4, 0),
        strikeDir: j.strikeDir === -1 ? -1 : 1,
        parts,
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

  const checklist = Array.isArray(parsed.analysisChecklist)
    ? parsed.analysisChecklist
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .slice(0, 6)
    : [];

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
        ? [`🧠 [${modelUsed}] 대형 비전 AI 4단계 제로 설계 완료`, ...checklist]
        : [
            `🧠 [${modelUsed}] 대형 비전 AI 정밀 분석 완료`,
            `① 차체 부품 ${chassisBlocks.length}개 · 구동부 ${wheels.length}개 · 관절 무기 ${weaponJoints.length}축 직접 설계`,
          ],
    chassisBlocks,
    wheels,
    weaponJoints,
    notes:
      typeof parsed.notes === 'string' && parsed.notes.trim().length > 0
        ? parsed.notes.trim()
        : `${modelUsed} 자유형 3D CAD 설계 완료 (본체 ${chassisBlocks.length}파츠 · 관절 ${weaponJoints.length}축)`,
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
