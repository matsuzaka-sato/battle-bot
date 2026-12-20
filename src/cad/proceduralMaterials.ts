import * as THREE from 'three';
import { MaterialSlot, RobotCADBlueprint, SurfaceFinish } from './types';

export interface ProceduralPBRSet {
  materials: Record<MaterialSlot, THREE.MeshStandardMaterial>;
  swatchDataUrls: {
    armorPrimary: string;
    steelMachined: string;
    accent: string;
  };
  dispose: () => void;
}

/**
 * Generates procedural PBR Canvas textures (Albedo + Bump/Micro-detail) based on
 * the analyzed finish of the photo — NEVER blindly pasting cropped photo chunks!
 */
function createArmorTextureCanvas(
  baseHex: string,
  finish: SurfaceFinish,
  wear: number,
  addRivets: boolean
): { albedo: HTMLCanvasElement; bump: HTMLCanvasElement } {
  const S = 512;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = S;
  bump.height = S;
  const bctx = bump.getContext('2d')!;

  // 1. Base color & mid-gray bump
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);

  // 2. Micro-grain / Brushed hairline / Matte sandblast depending on analyzed finish
  if (finish === 'brushed-gunmetal') {
    // Directional brushed steel hairlines + subtle metallic gradient
    const grad = ctx.createLinearGradient(0, 0, S, S);
    grad.addColorStop(0, 'rgba(255,255,255,0.10)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.06)');
    grad.addColorStop(1, 'rgba(255,255,255,0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    for (let i = 0; i < 650; i++) {
      const y = Math.random() * S;
      const alpha = (0.03 + Math.random() * 0.08) * (0.6 + wear * 0.6);
      const bright = Math.random() > 0.45;
      ctx.strokeStyle = bright
        ? `rgba(235,245,255,${alpha})`
        : `rgba(10,15,25,${alpha})`;
      ctx.lineWidth = 0.8 + Math.random() * 1.4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(S, y + (Math.random() - 0.5) * 4);
      ctx.stroke();

      bctx.strokeStyle = bright ? 'rgba(180,180,180,0.22)' : 'rgba(80,80,80,0.22)';
      bctx.lineWidth = 1;
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(S, y);
      bctx.stroke();
    }
  } else if (finish === 'matte-titanium') {
    // Fine anodized powder-coat micro-speckle
    for (let i = 0; i < 1800; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      const bright = Math.random() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(x, y, 2, 2);
      bctx.fillStyle = bright ? 'rgba(155,155,155,0.25)' : 'rgba(105,105,105,0.25)';
      bctx.fillRect(x, y, 2, 2);
    }
  } else {
    // Metallic automotive/combat paint with metallic flake & subtle edge scratches
    const grad = ctx.createLinearGradient(0, 0, 0, S);
    grad.addColorStop(0, 'rgba(255,255,255,0.14)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.14)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    for (let i = 0; i < 900; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  // 3. Battle wear scratches proportional to wearIntensity
  const scratchCount = Math.round(wear * 40);
  for (let i = 0; i < scratchCount; i++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const len = 14 + Math.random() * 48;
    const ang = (Math.random() - 0.5) * 1.4;
    ctx.strokeStyle = 'rgba(226,232,240,0.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();

    bctx.strokeStyle = 'rgba(55,55,55,0.45)';
    bctx.lineWidth = 1.5;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bctx.stroke();
  }

  // 4. Precision armor panel seam border + hex bolts/rivets (matches photo craftsmanship!)
  ctx.strokeStyle = 'rgba(10,15,25,0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, S - 20, S - 20);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, S - 32, S - 32);

  bctx.strokeStyle = '#383838';
  bctx.lineWidth = 6;
  bctx.strokeRect(10, 10, S - 20, S - 20);

  if (addRivets) {
    const offsets = [32, S * 0.35, S * 0.65, S - 32];
    const rivetPts: [number, number][] = [];
    for (const o of offsets) {
      rivetPts.push([o, 30], [o, S - 30], [30, o], [S - 30, o]);
    }
    for (const [rx, ry] of rivetPts) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(rx, ry, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(rx - 0.8, ry - 0.8, 5, 0, Math.PI * 2);
      ctx.fill();

      bctx.fillStyle = '#d8d8d8';
      bctx.beginPath();
      bctx.arc(rx, ry, 6, 0, Math.PI * 2);
      bctx.fill();
    }
  }

  return { albedo, bump };
}

function createBrushedSteelCanvas(): { albedo: HTMLCanvasElement; bump: HTMLCanvasElement } {
  return createArmorTextureCanvas('#94a3b8', 'brushed-gunmetal', 0.55, false);
}

/**
 * Creates the full slot-based PBR material palette tailored to the current robot's
 * analyzed photo finish, metallic roughness, and point-color placement!
 */
export function buildProceduralPBRSet(bp: RobotCADBlueprint): ProceduralPBRSet {
  const { finish, metalness, roughness, wearIntensity, accentIsEmissive } = bp.materialProfile;
  const texturesToDispose: THREE.Texture[] = [];
  const matsToDispose: THREE.Material[] = [];

  const toTex = (c: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(c);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    texturesToDispose.push(t);
    return t;
  };

  const primCanv = createArmorTextureCanvas(
    bp.palette.primary,
    finish,
    wearIntensity,
    finish !== 'matte-titanium'
  );
  const secCanv = createArmorTextureCanvas(
    bp.palette.secondary,
    finish,
    wearIntensity * 0.85,
    true
  );
  const steelCanv = createBrushedSteelCanvas();

  const makeMat = (params: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial(params);
    matsToDispose.push(m);
    return m;
  };

  const materials: Record<MaterialSlot, THREE.MeshStandardMaterial> = {
    'armor-primary': makeMat({
      map: toTex(primCanv.albedo, true),
      bumpMap: toTex(primCanv.bump, false),
      bumpScale: 0.018,
      metalness,
      roughness,
      envMapIntensity: 1.25,
    }),
    'armor-secondary': makeMat({
      map: toTex(secCanv.albedo, true),
      bumpMap: toTex(secCanv.bump, false),
      bumpScale: 0.015,
      metalness: Math.min(0.9, metalness + 0.08),
      roughness: Math.max(0.22, roughness - 0.05),
      envMapIntensity: 1.3,
    }),
    'frame-dark': makeMat({
      color: '#171c24',
      metalness: 0.65,
      roughness: 0.52,
      envMapIntensity: 1.0,
    }),
    'steel-machined': makeMat({
      map: toTex(steelCanv.albedo, true),
      bumpMap: toTex(steelCanv.bump, false),
      bumpScale: 0.012,
      color: '#e2e8f0',
      metalness: 0.88,
      roughness: 0.24,
      envMapIntensity: 1.5,
    }),
    'chrome-piston': makeMat({
      color: '#f1f5f9',
      metalness: 0.96,
      roughness: 0.1,
      envMapIntensity: 1.8,
    }),
    'accent-neon': makeMat({
      color: bp.palette.accent,
      emissive: bp.palette.accent,
      emissiveIntensity: accentIsEmissive ? 1.15 : 0.18,
      metalness: accentIsEmissive ? 0.25 : 0.55,
      roughness: accentIsEmissive ? 0.2 : 0.34,
    }),
    'accent-paint': makeMat({
      color: bp.palette.accent,
      metalness: 0.45,
      roughness: 0.32,
      emissive: bp.palette.accent,
      emissiveIntensity: accentIsEmissive ? 0.4 : 0.04,
      envMapIntensity: 1.2,
    }),
    'tire-rubber': makeMat({
      color: '#14171d',
      metalness: 0.05,
      roughness: 0.92,
      envMapIntensity: 0.55,
    }),
    'wheel-rim': makeMat({
      color: bp.palette.rim,
      emissive: bp.palette.rim,
      emissiveIntensity: accentIsEmissive ? 0.55 : 0.05,
      metalness: 0.72,
      roughness: 0.28,
    }),
  };

  // Generate small accent swatch preview
  const accCanvas = document.createElement('canvas');
  accCanvas.width = 64;
  accCanvas.height = 64;
  const actx = accCanvas.getContext('2d')!;
  actx.fillStyle = bp.palette.accent;
  actx.fillRect(0, 0, 64, 64);

  return {
    materials,
    swatchDataUrls: {
      armorPrimary: primCanv.albedo.toDataURL('image/png'),
      steelMachined: steelCanv.albedo.toDataURL('image/png'),
      accent: accCanvas.toDataURL('image/png'),
    },
    dispose: () => {
      texturesToDispose.forEach((t) => t.dispose());
      matsToDispose.forEach((m) => m.dispose());
    },
  };
}
