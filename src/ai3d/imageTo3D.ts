import { BotBlueprint, WeaponKind } from './types';

export interface TripoServerHealth {
  online: boolean;
  gpu?: string;
  vramGb?: number;
  device?: string;
  modelLoaded?: boolean;
}

export interface TripoReconstructResponse {
  glbUrl: string;
  vertices: number;
  faces: number;
  size: [number, number, number];
  elapsedSec: number;
  device: string;
}

export async function checkTripoServerHealth(): Promise<TripoServerHealth> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return { online: false };
    const data = await res.json();
    return {
      online: true,
      gpu: data.gpu,
      vramGb: data.vramGb,
      device: data.device,
      modelLoaded: data.modelLoaded,
    };
  } catch {
    return { online: false };
  }
}

export function inferWeaponFromPrompt(prompt: string, fallback?: WeaponKind): WeaponKind {
  const p = prompt.toLowerCase();
  if (p.includes('드럼') || p.includes('drum') || p.includes('미노타') || p.includes('어퍼컷')) {
    return 'vertical-drum';
  }
  if (p.includes('플리퍼') || p.includes('flipper') || p.includes('런처') || p.includes('공압')) {
    return 'pneumatic-flipper';
  }
  if (p.includes('웨지') || p.includes('wedge') || p.includes('돌진') || p.includes('푸셔')) {
    return 'wedge-ram';
  }
  if (p.includes('스피너') || p.includes('블레이드') || p.includes('spinner') || p.includes('blade')) {
    return 'horizontal-spinner';
  }
  return fallback ?? 'horizontal-spinner';
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [c(r), c(g), c(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function extractPaletteFromImage(imageUrl: string): Promise<{ primary: string; accent: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0, 64, 64);
      const { data } = ctx.getImageData(0, 0, 64, 64);

      let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
      let bestAcc = -1, aR = 6, aG = 182, aB = 212;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 50) continue;
        // skip pure white background
        if (r > 235 && g > 235 && b > 235) continue;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const sat = max === 0 ? 0 : (max - min) / max;
        const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255;

        if (sat < 0.4) {
          sumR += r; sumG += g; sumB += b; cnt++;
        }
        const score = sat * (0.4 + lum * 0.6);
        if (sat > 0.45 && lum > 0.18 && score > bestAcc) {
          bestAcc = score;
          aR = r; aG = g; aB = b;
        }
      }

      resolve({
        primary: cnt > 0 ? rgbToHex(sumR / cnt, sumG / cnt, sumB / cnt) : '#334155',
        accent: rgbToHex(aR, aG, aB),
      });
    };
    img.onerror = () => resolve({ primary: '#334155', accent: '#06b6d4' });
    img.src = imageUrl;
  });
}

/**
 * Sends any image (File, DataURL, or local URL) to the local RTX 4060 TripoSR FastAPI server
 * to generate a genuine neural 3D .glb mesh!
 */
export async function reconstructViaLocalTripoSR(
  imageInput: File | string,
  meta: { name: string; prompt: string; weaponType: WeaponKind; resolution?: number }
): Promise<BotBlueprint> {
  let blob: Blob;
  let sourceImageUrl: string;

  if (typeof imageInput === 'string') {
    sourceImageUrl = imageInput;
    const res = await fetch(imageInput);
    blob = await res.blob();
  } else {
    blob = imageInput;
    sourceImageUrl = URL.createObjectURL(imageInput);
  }

  const form = new FormData();
  form.append('image', blob, 'robot.png');
  form.append('resolution', String(meta.resolution ?? 256));
  form.append('name', meta.name || 'robot');

  const [apiRes, palette] = await Promise.all([
    fetch('/api/image-to-3d', { method: 'POST', body: form }),
    extractPaletteFromImage(sourceImageUrl),
  ]);

  if (!apiRes.ok) {
    const errText = await apiRes.text();
    throw new Error(`TripoSR 서버 오류 (${apiRes.status}): ${errText}`);
  }

  const result: TripoReconstructResponse = await apiRes.json();
  const [sx, sy, sz] = result.size;
  const clampedSize: [number, number, number] = [
    Math.max(1.4, Math.min(3.0, sx)),
    Math.max(0.6, Math.min(1.8, sy)),
    Math.max(1.6, Math.min(3.2, sz)),
  ];

  const volume = clampedSize[0] * clampedSize[1] * clampedSize[2];
  const massKg = Math.round(Math.max(24, Math.min(55, 18 + volume * 5.2)));
  const armorHp = Math.round(380 + massKg * 4.5);

  return {
    id: `tripo-${Date.now().toString(36)}`,
    name: meta.name.trim() || 'AI 3D BATTLEBOT',
    prompt: meta.prompt,
    sourceImageUrl,
    glbUrl: result.glbUrl,
    primaryColor: palette.primary,
    accentColor: palette.accent,
    weaponType: meta.weaponType,
    chassisSize: clampedSize,
    massKg,
    armorHp,
    weaponPower:
      meta.weaponType === 'horizontal-spinner'
        ? 95
        : meta.weaponType === 'vertical-drum'
        ? 92
        : meta.weaponType === 'pneumatic-flipper'
        ? 88
        : 80,
    hasWedge: meta.weaponType === 'wedge-ram' || meta.weaponType === 'pneumatic-flipper',
    meshVertices: result.vertices,
    meshFaces: result.faces,
    reconstructSec: result.elapsedSec,
    modelYawDeg: 0,
    attachExtraWeaponMesh: false,
  };
}

/**
 * Loads a pre-generated TripoSR .glb blueprint instantly (with real palette & exact 3D bounds).
 */
export async function loadPrebakedBlueprint(preset: {
  id: string;
  name: string;
  prompt: string;
  imageUrl: string;
  prebakedGlbUrl: string;
  prebakedSize: [number, number, number];
  defaultYawDeg: number;
  suggestedWeapon: WeaponKind;
}): Promise<BotBlueprint> {
  const palette = await extractPaletteFromImage(preset.imageUrl);
  return {
    id: preset.id,
    name: preset.name,
    prompt: preset.prompt,
    sourceImageUrl: preset.imageUrl,
    glbUrl: preset.prebakedGlbUrl,
    primaryColor: palette.primary,
    accentColor: palette.accent,
    weaponType: preset.suggestedWeapon,
    chassisSize: [...preset.prebakedSize] as [number, number, number],
    massKg: 38,
    armorHp: 520,
    weaponPower: 92,
    hasWedge: preset.suggestedWeapon === 'wedge-ram' || preset.suggestedWeapon === 'pneumatic-flipper',
    modelYawDeg: preset.defaultYawDeg,
    attachExtraWeaponMesh: false,
  };
}

/**
 * Optional OpenAI DALL-E / gpt-image-1 image generation when user enters an API key.
 */
export async function generateAiConceptViaOpenAI(
  prompt: string,
  openAiKey: string
): Promise<string> {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${openAiKey.trim()}`,
    },
    body: JSON.stringify({
      model: 'gpt-image-1',
      prompt: `High-contrast 3D studio render of a heavyweight combat BattleBot robot on a pure solid white background (#FFFFFF), clean silhouette, no floor shadow: ${prompt}`,
      size: '1024x1024',
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI API 오류 (${res.status})`);
  }
  const json = await res.json();
  const b64 = json.data?.[0]?.b64_json;
  const url = json.data?.[0]?.url;
  if (b64) return `data:image/png;base64,${b64}`;
  if (url) return url;
  throw new Error('이미지 응답이 비어 있습니다.');
}
