export type CADWeaponType =
  | 'hammersaw'
  | 'articulated-spinner'
  | 'pneumatic-flipper'
  | 'horizontal-spinner'
  | 'vertical-drum'
  | 'overhead-hammer'
  | 'vertical-saw'
  | 'fullbody-spinner'
  | 'hydraulic-crusher'
  | 'lifter-arm'
  | 'flamethrower-wedge'
  | 'twin-vertical-disc'
  | 'ramming-spike'
  | 'photo-custom-weapon';

export type CADWheelStyle =
  | 'standard-4wd'
  | 'oversized-2wd'
  | 'heavy-6wd'
  | 'armored-tracks'
  | 'omni-mecanum';

export type SecondaryAttachmentType =
  | 'none'
  | 'dustpan-forks'
  | 'plow-wedge'
  | 'side-skirts'
  | 'twin-flamers';

export type CADChassisStyle =
  | 'wedge-angular'
  | 'low-stealth'
  | 'compact-brawler'
  | 'heavy-fortress'
  | 'twin-crusher'
  | 'hex-shredder'
  | 'photo-scratch';

export type SurfaceFinish = 'brushed-gunmetal' | 'matte-titanium' | 'metallic-paint';

export type MaterialSlot =
  | 'armor-primary'
  | 'armor-secondary'
  | 'frame-dark'
  | 'steel-machined'
  | 'chrome-piston'
  | 'accent-neon'
  | 'accent-paint'
  | 'tire-rubber'
  | 'wheel-rim';

export type CADPrimitiveType =
  | 'extrude-polygon'
  | 'tube-path'
  | 'toothed-disc'
  | 'extruded-prism'
  | 'chamfer-octa'
  | 'trapezoid-prism'
  | 'hex-prism'
  | 'truss-plate'
  | 'curved-tube'
  | 'helical-coil'
  | 'capsule-tank'
  | 'tapered-cone'
  | 'torus-ring'
  | 'bevel-box'
  | 'wedge'
  | 'cylinder'
  | 'piston'
  | 'blade'
  | 'drum-tooth'
  | 'neon-strip'
  | 'vent-grille'
  | 'fin-blade'
  | 'gear-cog'
  | 'ribbed-armor'
  | 'armored-dome'
  | 'lattice-cage'
  | 'chain-belt';

export type StructuralCategory =
  | 'steel-armor'
  | 'drive-actuator'
  | 'suspension-wheel'
  | 'frame-chassis'
  | 'trim-aero';

export interface MaterialCategorySpec {
  id: StructuralCategory;
  label: string;
  shortLabel: string;
  materialName: string;
  baseHp: number;
  /** Damage multiplier (<1 = harder steel armor, >1 = fragile outer trim) */
  damageScale: number;
  colorClass: string;
  barColor: string;
}

export const MATERIAL_CATEGORY_SPECS: Record<StructuralCategory, MaterialCategorySpec> = {
  'steel-armor': {
    id: 'steel-armor',
    label: '철제 장갑·구조물',
    shortLabel: '철제장갑',
    materialName: 'AR500 강화강·티타늄 장갑',
    baseHp: 425,
    damageScale: 0.85,
    colorClass: 'bg-sky-950 text-sky-300 border-sky-700/60',
    barColor: 'bg-sky-400',
  },
  'drive-actuator': {
    id: 'drive-actuator',
    label: '움직이는 구동 구조물',
    shortLabel: '구동기구',
    materialName: 'S7 공구강 무기·유압 실린더',
    baseHp: 475,
    damageScale: 0.8,
    colorClass: 'bg-red-950 text-red-300 border-red-700/60',
    barColor: 'bg-red-400',
  },
  'suspension-wheel': {
    id: 'suspension-wheel',
    label: '서스펜션·바퀴',
    shortLabel: '서스·바퀴',
    materialName: '강화 고무 타이어·위시본·코일스프링',
    baseHp: 920,
    damageScale: 0.55,
    colorClass: 'bg-amber-950 text-amber-300 border-amber-700/60',
    barColor: 'bg-amber-400',
  },
  'frame-chassis': {
    id: 'frame-chassis',
    label: '내부 프레임·코어',
    shortLabel: '내부코어',
    materialName: 'CNC 알루미늄 7075·배터리 팩',
    baseHp: 550,
    damageScale: 0.72,
    colorClass: 'bg-purple-950 text-purple-300 border-purple-700/60',
    barColor: 'bg-purple-400',
  },
  'trim-aero': {
    id: 'trim-aero',
    label: '외장 트림·덕트',
    shortLabel: '트림·덕트',
    materialName: '경량 폴리머·에어루버·광파이프',
    baseHp: 200,
    damageScale: 1.35,
    colorClass: 'bg-emerald-950 text-emerald-300 border-emerald-700/60',
    barColor: 'bg-emerald-400',
  },
};

export interface BlueprintShapeSpec {
  id: string;
  name: string;
  partGroup: 'chassis' | 'armor' | 'internals' | 'wheel' | 'weapon' | 'accent';
  primitive: CADPrimitiveType;
  materialSlot: MaterialSlot;
  /** Physical material category (Steel Armor, Moving Actuator, Suspension/Wheel, Frame, Trim) */
  structuralCategory: StructuralCategory;
  /** Individual block durability HP before detaching from the robot! */
  durabilityHp: number;
  size: [number, number, number];
  position: [number, number, number];
  rotation?: [number, number, number];
}

export interface MaterialAnalysisProfile {
  finish: SurfaceFinish;
  finishLabel: string;
  metalness: number;
  roughness: number;
  wearIntensity: number;
  accentIsEmissive: boolean;
  /** Where color accents are placed on this robot */
  accentPlacementSummary: string;
}

export interface GroundAlignmentReport {
  wheelMinYs: [number, number, number, number];
  maxWheelGroundErrorM: number;
  wheelsGroundedPass: boolean;
  chassisClearanceM: number;
  clearancePass: boolean;
  forwardAlignedPass: boolean;
  tiltDeg: number;
  totalShapeCount: number;
}

export interface PhotoRecognitionReport {
  isCustomUpload: boolean;
  detectedAspect: number;
  silhouetteFillRatio: number;
  detectedWeaponLabel: string;
  detectedStyleLabel: string;
  detectedWheelLabel?: string;
  detectedAttachmentLabel?: string;
  dominantColorsHex: [string, string, string];
  confidenceNote: string;
  /** Structured Step-1 analysis findings explaining exactly what was read from the photo */
  analysisChecklist?: string[];
  /** Full Pass-1 mechanical engineering blueprint analysis report from photo inspection */
  pass1Report?: string;
  analysisEngine?: 'rtx-qwen2vl' | 'local-freeform-cv' | 'vision-ai-freeform' | 'local-cv-v3' | 'vision-ai';
}

export type FreeformJointMotion = 'spin' | 'swing' | 'slide' | 'fixed';

export interface FreeformWheelSpec {
  id: string;
  x: number;
  z: number;
  radius: number;
  width: number;
  kind: 'combat-wheel' | 'track-pod' | 'mecanum' | 'skid-roller';
  rimHex?: string;
}

export interface FreeformWeaponJointSpec {
  id: string;
  name: string;
  /** 'chassis' or another joint's id -> supports arbitrary 1-DOF, 2-DOF, 3-DOF compound mechanisms! */
  parentId: string;
  motion: FreeformJointMotion;
  /** Pivot position relative to parent */
  pivot: [number, number, number];
  /** Local rotation or slide axis */
  axis: [number, number, number];
  /** Angular speed (rad/s) for spin/swing, or stroke length (m) for slide */
  speed: number;
  /** [minAngle, maxAngle] in radians for swing, or [0, stroke] for slide */
  limits?: [number, number];
  restAngle?: number;
  strikeDir?: 1 | -1;
  /** Arbitrary 3D geometric parts mounted directly on this joint */
  parts: ScratchBlockSpec[];
}

export interface FreeformAssemblySpec {
  summary: string;
  source: 'local-freeform-cv' | 'vision-ai-freeform';
  chassisBlocks: ScratchBlockSpec[];
  wheels: FreeformWheelSpec[];
  weaponJoints: FreeformWeaponJointSpec[];
}

/** Custom weapon geometry extracted directly from the protruding weapon region of an uploaded photo! */
export interface ScratchWeaponSpec {
  /** Articulated motion archetype extracted from photo */
  motionMode: 'overhead-swing-spin' | 'overhead-swing' | 'front-vertical-spin' | 'front-horizontal-spin' | 'front-lift' | 'front-thrust';
  /** Measured reach length from pivot to weapon tip (meters) */
  armLength: number;
  /** Measured cutting blade / hammer / drum head radius (meters) */
  headRadius: number;
  /** Measured arm arch height curvature (meters) */
  archHeight: number;
  /** Whether the tip carries an independent spinning saw/disc rotor (2-DOF!) */
  hasTipSpinner: boolean;
  /** Tooth count around spinning head or along blade edge */
  toothCount: number;
  /** Sampled primary steel/body color of the weapon region in the photo */
  weaponHex: string;
  /** Sampled vivid edge/tip highlight color of the weapon region in the photo */
  tipAccentHex: string;
  /** Measured protrusion profile slices along the weapon arm (6 normalized thickness values) */
  headProfile: number[];
}

export interface ScratchBlockSpec {
  id: string;
  name: string;
  partGroup: BlueprintShapeSpec['partGroup'];
  primitive: CADPrimitiveType;
  structuralCategory: StructuralCategory;
  durabilityHp: number;
  /** Exact local position inside chassisGroup or parent joint (y=0 is wheel axle height) */
  position: [number, number, number];
  /** [width, height, length] in meters */
  size: [number, number, number];
  /** Optional Euler XYZ rotation in radians */
  rotation?: [number, number, number];
  /** Exact per-block color sampled directly from the photo or designed by Large Vision AI */
  hexColor: string;
  isEmissive?: boolean;
  /** Optional trapezoid top-to-bottom width taper ratio */
  topTaper?: number;
  /** True parametric 2D polygon vertices [u, v][] for 'extrude-polygon' (arbitrary custom CAD hull/blade/jaw!) */
  polygon2d?: [number, number][];
  /** Extrusion plane for 'extrude-polygon': 'yz' (side profile), 'xy' (front profile), 'xz' (top profile) */
  polygonPlane?: 'yz' | 'xy' | 'xz';
  /** Extrusion thickness in meters for 'extrude-polygon' */
  extrudeDepth?: number;
  /** True parametric 3D control points [x, y, z][] for 'tube-path' (arbitrary curved arm/rollcage/claw!) */
  tubePath?: [number, number, number][];
  /** Tube cross-section radius in meters for 'tube-path' */
  tubeRadius?: number;
  /** True parametric toothed disc specs for 'toothed-disc' (arbitrary saw blade / gear / flywheel / ring!) */
  discRadius?: number;
  toothCount?: number;
  toothDepth?: number;
  cutoutCount?: number;
  /** Explosion offset direction for Step 1/2 exploded view */
  explodeDir: [number, number, number];
}

export interface RobotCADBlueprint {
  id: string;
  name: string;
  sourceImageUrl: string;
  recognitionReport?: PhotoRecognitionReport;
  /** Open-ended preset-free 3D assembly (arbitrary chassis blocks + wheels + multi-DOF weapon joints!) */
  freeformAssembly?: FreeformAssemblySpec;
  /** When built from scratch from a user photo, holds all 80~115 synthesized 3D blocks! */
  scratchBlocks?: ScratchBlockSpec[];
  /** Extracted custom weapon geometry synthesized directly from the photo's protruding weapon silhouette! */
  scratchWeapon?: ScratchWeaponSpec;
  /** Extracted normalized side-elevation silhouette contour [0..1] for 2D CAD Blueprint */
  scratchProfile?: {
    sliceZ: number[];
    topY: number[];
    bottomY?: number[];
    halfW: number[];
  };
  /** Wheel / mobility system style (4WD, Oversized 2WD, Heavy 6WD, Tank Tracks, Mecanum) */
  wheelStyle?: CADWheelStyle;
  /** Optional secondary front/side combat attachment (Dustpan Forks, Plow Wedge, Side Skirts, Twin Flamers) */
  secondaryAttachment?: SecondaryAttachmentType;
  palette: {
    primary: string;
    secondary: string;
    accent: string;
    rim: string;
    rimInner: string;
  };
  materialProfile: MaterialAnalysisProfile;
  chassisStyle: CADChassisStyle;
  chassisWidth: number;
  chassisHeight: number;
  chassisLength: number;
  groundClearance: number;
  hasFrontWedge: boolean;
  wedgeLength: number;
  hasGroundForks: boolean;
  wheelRadius: number;
  wheelWidth: number;
  wheelTrackOffset: number;
  wheelBaseRatio: number;
  weaponType: CADWeaponType;
  weaponScale: number;
  /** Optional weapon motor torque/power multiplier (0.5..2.5, default 1.0) */
  weaponMotorScale?: number;
  /** Optional drive motor force/turn torque multiplier (0.5..2.0, default 1.0) */
  driveMotorScale?: number;
  massKg: number;
  armorHp: number;
  /** Detailed 28~38 geometric shapes forming this exact BattleBot blueprint */
  partsList: BlueprintShapeSpec[];
}

export interface PhotoPreset {
  id: string;
  name: string;
  badge: string;
  imageUrl: string;
  description: string;
  defaultStyle: CADChassisStyle;
  defaultWeapon: CADWeaponType;
  defaultFinish: SurfaceFinish;
  defaultHasWedge: boolean;
  defaultHasForks: boolean;
  accentIsEmissive: boolean;
  accentPlacement: string;
}

export const PHOTO_PRESETS: PhotoPreset[] = [
  {
    id: 'apex-flipper',
    name: 'APEX FLIPPER',
    badge: '66파츠 · 12종 도형 · 플리퍼',
    imageUrl: '/ai-robots/apex-flipper.jpg?v=3',
    description:
      '다각형 폰툰 + 삼각 타공 트러스 플리퍼 + 2단 크롬 유압 실린더 + 반구 캡슐 질소탱크 + 곡관 롤케이지·호스 + 8각 챔퍼 장갑',
    defaultStyle: 'wedge-angular',
    defaultWeapon: 'pneumatic-flipper',
    defaultFinish: 'brushed-gunmetal',
    defaultHasWedge: true,
    defaultHasForks: false,
    accentIsEmissive: true,
    accentPlacement: '좌우 이중 경사 레일 · 측면 패치 · 플리퍼 엣지 · 4휠 토러스 림',
  },
  {
    id: 'obsidian-reaper',
    name: 'OBSIDIAN REAPER',
    badge: '60파츠 · 12종 도형 · 블레이드',
    imageUrl: '/ai-robots/obsidian-reaper.jpg?v=3',
    description:
      '8각 스텔스 코어 + 사다리꼴 다면 장갑 + V형 삼각 위시본·나선형 코일 스프링 + 곡관 붐 아치 + 다이아몬드 챔퍼 블레이드',
    defaultStyle: 'low-stealth',
    defaultWeapon: 'horizontal-spinner',
    defaultFinish: 'matte-titanium',
    defaultHasWedge: false,
    defaultHasForks: false,
    accentIsEmissive: true,
    accentPlacement: '10개 장갑 패널 이음새 발광 슬릿 · 스피너 붐 테두리',
  },
  {
    id: 'solar-minotaur',
    name: 'SOLAR MINOTAUR',
    badge: '58파츠 · 13종 도형 · 수직 드럼',
    imageUrl: '/ai-robots/solar-minotaur.jpg?v=3',
    description:
      '8각 볼트 차체 + 사다리꼴 옐로우 장갑판 + 후크형 12이빨 수직 드럼 + 테이퍼 강철 포크 + 6각 비드락 토러스 휠',
    defaultStyle: 'compact-brawler',
    defaultWeapon: 'vertical-drum',
    defaultFinish: 'metallic-paint',
    defaultHasWedge: false,
    defaultHasForks: true,
    accentIsEmissive: false,
    accentPlacement: '전면/측면/상부/후면 10개 사다리꼴 옐로우 장갑 · 4휠 비드락 림',
  },
  {
    id: 'titan-hammer',
    name: 'TITAN HAMMER',
    badge: '57파츠 · 13종 도형 · 오버헤드 해머',
    imageUrl: '/ai-robots/titan-hammer.jpg?v=3',
    description:
      '중장갑 8각 요새 차체 + 대형 트러스 휠펜더 + 전면 3분할 램 웨지 + 상부 회전 포탑 곡관 배틀 해머 & 텅스텐 스파이크',
    defaultStyle: 'heavy-fortress',
    defaultWeapon: 'overhead-hammer',
    defaultFinish: 'metallic-paint',
    defaultHasWedge: true,
    defaultHasForks: false,
    accentIsEmissive: false,
    accentPlacement: '오렌지-골드 경사 스커트 · 해머 헤드 · 휠 펜더 트림 · 4휠 골드 림',
  },
  {
    id: 'viper-saw',
    name: 'VIPER SAW',
    badge: '59파츠 · 15종 도형 · 수직 원형톱',
    imageUrl: '/ai-robots/viper-saw.jpg?v=3',
    description:
      '저중심 브러시드 건메탈 트윈포드 + 에메랄드 네온 라인 + 전면 저상 스틸 포크 + 16이빨 경량 타공 수직 원형 톱날 디스크',
    defaultStyle: 'twin-crusher',
    defaultWeapon: 'vertical-saw',
    defaultFinish: 'brushed-gunmetal',
    defaultHasWedge: false,
    defaultHasForks: true,
    accentIsEmissive: true,
    accentPlacement: '트윈포드 에메랄드 네온 레일 · 체인 가드 스트립 · 4휠 라임 림',
  },
  {
    id: 'vortex-ring',
    name: 'VORTEX RING',
    badge: '58파츠 · 13종 도형 · 360° 링 스피너',
    imageUrl: '/ai-robots/vortex-ring.jpg?v=3',
    description:
      '매트 티타늄·퍼플 8각 자이로 코어 + 마젠타 에너지 링 + 차체 전방위 360° 회전 강철 링 아머 & 8개 챔퍼 타격 이빨',
    defaultStyle: 'hex-shredder',
    defaultWeapon: 'fullbody-spinner',
    defaultFinish: 'matte-titanium',
    defaultHasWedge: false,
    defaultHasForks: false,
    accentIsEmissive: true,
    accentPlacement: '상부 6각 자이로 돔 마젠타 링 · 외곽 360° 링 스피너 포인트',
  },
];
