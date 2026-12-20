export type WeaponKind =
  | 'horizontal-spinner'
  | 'vertical-drum'
  | 'pneumatic-flipper'
  | 'wedge-ram';

export interface BotBlueprint {
  id: string;
  name: string;
  prompt: string;
  sourceImageUrl: string;
  /** Local TripoSR generated .glb 3D mesh URL */
  glbUrl: string;
  primaryColor: string;
  accentColor: string;
  weaponType: WeaponKind;
  /** [width, height, length] in meters from real 3D mesh bounds */
  chassisSize: [number, number, number];
  massKg: number;
  armorHp: number;
  weaponPower: number;
  hasWedge: boolean;
  /** Real 3D mesh stats from TripoSR */
  meshVertices?: number;
  meshFaces?: number;
  reconstructSec?: number;
  /** Fine-tune horizontal yaw & leveling rotation (degrees) */
  modelYawDeg?: number;
  modelPitchDeg?: number;
  modelRollDeg?: number;
  /** Whether to attach an extra moving physical weapon bar in front of the GLB mesh */
  attachExtraWeaponMesh?: boolean;
}

export interface PresetConceptArt {
  id: string;
  name: string;
  prompt: string;
  imageUrl: string;
  prebakedGlbUrl: string;
  prebakedSize: [number, number, number];
  defaultYawDeg: number;
  suggestedWeapon: WeaponKind;
  badge: string;
}

export const PRESET_AI_CONCEPTS: PresetConceptArt[] = [
  {
    id: 'obsidian-reaper',
    name: 'OBSIDIAN REAPER',
    prompt: '매트 블랙 티타늄 장갑, 붉은 네온 라인, 전면 대구경 수평 회전 강철 블레이드',
    imageUrl: '/ai-robots/obsidian-reaper.jpg',
    prebakedGlbUrl: '/generated-models/obsidian-reaper.glb',
    prebakedSize: [2.52, 1.25, 2.6],
    defaultYawDeg: 0,
    suggestedWeapon: 'horizontal-spinner',
    badge: '수평 블레이드',
  },
  {
    id: 'solar-minotaur',
    name: 'SOLAR MINOTAUR',
    prompt: '코발트 블루 & 해저드 옐로우 컴팩트 바디, 전면 고속 수직 드럼 스피너, 트윈 포크',
    imageUrl: '/ai-robots/solar-minotaur.jpg',
    prebakedGlbUrl: '/generated-models/solar-minotaur.glb',
    prebakedSize: [2.21, 1.02, 2.6],
    defaultYawDeg: 0,
    suggestedWeapon: 'vertical-drum',
    badge: '수직 드럼 (자이로)',
  },
  {
    id: 'apex-flipper',
    name: 'APEX FLIPPER',
    prompt: '건메탈 실버 & 네온 시안 35도 경사 웨지 차체, 고압 공압 플리퍼 런처 암',
    imageUrl: '/ai-robots/apex-flipper.jpg',
    prebakedGlbUrl: '/generated-models/apex-flipper.glb',
    prebakedSize: [2.12, 1.72, 2.6],
    defaultYawDeg: 0,
    suggestedWeapon: 'pneumatic-flipper',
    badge: '공압 플리퍼',
  },
];
