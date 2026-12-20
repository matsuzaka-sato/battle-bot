import { RobotCADBlueprint } from './types';

const GARAGE_STORAGE_KEY = 'battlebot_custom_garage_v1';
const MAX_GARAGE_SLOTS = 12;

export interface GarageRobotEntry {
  id: string;
  savedAt: number;
  blueprint: RobotCADBlueprint;
}

/**
 * Compresses a dataURL image to a tiny 128px JPEG thumbnail (<10KB) so custom
 * photo robots save reliably into localStorage without hitting quota limits.
 */
export async function compressThumbnail(imageUrl: string): Promise<string> {
  if (!imageUrl || !imageUrl.startsWith('data:')) return imageUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = imageUrl;
    });
    const maxDim = 128;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}

export function loadGarageRobots(): GarageRobotEntry[] {
  try {
    const raw = localStorage.getItem(GARAGE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GarageRobotEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.id && item.blueprint && item.blueprint.name);
  } catch {
    return [];
  }
}

export async function saveRobotToGarage(bp: RobotCADBlueprint): Promise<GarageRobotEntry[]> {
  const thumb = await compressThumbnail(bp.sourceImageUrl);
  const compactBp: RobotCADBlueprint = {
    ...bp,
    sourceImageUrl: thumb,
  };
  const existing = loadGarageRobots().filter((item) => item.id !== bp.id);
  const next: GarageRobotEntry[] = [
    { id: bp.id, savedAt: Date.now(), blueprint: compactBp },
    ...existing,
  ].slice(0, MAX_GARAGE_SLOTS);
  try {
    localStorage.setItem(GARAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // If storage is tight, drop oldest entries and retry
    const trimmed = next.slice(0, 5);
    try {
      localStorage.setItem(GARAGE_STORAGE_KEY, JSON.stringify(trimmed));
      return trimmed;
    } catch {
      return existing;
    }
  }
  return next;
}

export function removeRobotFromGarage(id: string): GarageRobotEntry[] {
  const next = loadGarageRobots().filter((item) => item.id !== id);
  try {
    localStorage.setItem(GARAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
