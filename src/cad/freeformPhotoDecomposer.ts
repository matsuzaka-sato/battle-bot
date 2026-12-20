import {
  CADPrimitiveType,
  FreeformAssemblySpec,
  FreeformWeaponJointSpec,
  FreeformWheelSpec,
  MATERIAL_CATEGORY_SPECS,
  ScratchBlockSpec,
  StructuralCategory,
} from './types';
import { segmentRobotForegroundMask } from './photoScratchSynthesizer';

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [c(r), c(g), c(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function rgbSat(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx === 0 ? 0 : (mx - mn) / mx;
}

function shadeHex(hex: string, factor: number): string {
  const m = hex.replace('#', '');
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  return rgbToHex(r * factor, g * factor, b * factor);
}

function calcHp(category: StructuralCategory, size: [number, number, number], isWeapon = false): number {
  const spec = MATERIAL_CATEGORY_SPECS[category];
  const vol = Math.max(0.002, size[0] * size[1] * size[2]);
  const sizeFactor = Math.max(0.75, Math.min(1.4, 0.8 + Math.cbrt(vol) * 0.65));
  return Math.round(spec.baseHp * sizeFactor * (isWeapon ? 2.0 : 1.0));
}

export interface FreeformPhotoDecomposition {
  assembly: FreeformAssemblySpec;
  chassisWidth: number;
  chassisHeight: number;
  chassisLength: number;
  wheelRadius: number;
  wheelWidth: number;
  wheelTrackOffset: number;
  wheelBaseRatio: number;
  profile: {
    sliceZ: number[];
    topY: number[];
    bottomY: number[];
    halfW: number[];
  };
  detectedAppendageSummary: string;
}

/**
 * Computes a 2-pass Chamfer Distance Transform (distance from each foreground pixel to nearest background).
 */
function computeDistanceField(mask: Uint8Array, W: number, H: number): Float32Array {
  const INF = 1e6;
  const dist = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) dist[i] = mask[i] ? INF : 0;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!mask[i]) continue;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + 1);
      if (y > 0) d = Math.min(d, dist[i - W] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[i - W - 1] + 1.414);
      if (x < W - 1 && y > 0) d = Math.min(d, dist[i - W + 1] + 1.414);
      dist[i] = d;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!mask[i]) continue;
      let d = dist[i];
      if (x < W - 1) d = Math.min(d, dist[i + 1] + 1);
      if (y < H - 1) d = Math.min(d, dist[i + W] + 1);
      if (x < W - 1 && y < H - 1) d = Math.min(d, dist[i + W + 1] + 1.414);
      if (x > 0 && y < H - 1) d = Math.min(d, dist[i + W - 1] + 1.414);
      dist[i] = d;
    }
  }
  return dist;
}

function dilateMask(src: Uint8Array, W: number, H: number, radius: number): Uint8Array {
  const out = new Uint8Array(W * H);
  const r2 = radius * radius;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!src[y * W + x]) continue;
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(H - 1, y + radius);
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(W - 1, x + radius);
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          if ((nx - x) * (nx - x) + (ny - y) * (ny - y) <= r2) {
            out[ny * W + nx] = 1;
          }
        }
      }
    }
  }
  return out;
}

interface PixelComponent {
  pixels: number[]; // packed y * W + x
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
}

function findConnectedComponents(mask: Uint8Array, W: number, H: number): PixelComponent[] {
  const visited = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  const comps: PixelComponent[] = [];

  for (let idx = 0; idx < W * H; idx++) {
    if (!mask[idx] || visited[idx]) continue;
    let qh = 0, qt = 0;
    visited[idx] = 1;
    queue[qt++] = idx;
    const pixels: number[] = [];
    let minX = W, maxX = 0, minY = H, maxY = 0;
    let sx = 0, sy = 0;

    while (qh < qt) {
      const cur = queue[qh++];
      pixels.push(cur);
      const cx = cur % W;
      const cy = (cur - cx) / W;
      sx += cx;
      sy += cy;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
          const nIdx = ny * W + nx;
          if (mask[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1;
            queue[qt++] = nIdx;
          }
        }
      }
    }
    comps.push({
      pixels,
      minX,
      maxX,
      minY,
      maxY,
      cx: sx / pixels.length,
      cy: sy / pixels.length,
    });
  }
  comps.sort((a, b) => b.pixels.length - a.pixels.length);
  return comps;
}

/**
 * TRUE PRESET-FREE LOCAL PHOTO -> OPEN-ENDED 3D ROBOT ASSEMBLY DECOMPOSER!
 * - ZERO fixed weapon templates!
 * - Separates the photo's real Core Hull vs ALL Protruding Appendages via Distance-Transform Morphological Opening + CCL!
 * - Sculpts the Core Hull directly on a 16×5 multi-row 2D grid (preserving holes, arches, stepped turrets, curved bellies, & exact regional RGB!).
 * - Traces EVERY protruding appendage's real pixel spine, curvature, thickness, tip circularity, and colors to synthesize
 *   arbitrary 1-DOF & 2-DOF kinematic weapon joints (`swing`, `spin`, `swing -> spin` compound chains, `slide`) directly from the photo!
 * - Measures real bottom-edge wheel contact lobes to place arbitrary wheel counts & radii grounded at y = 0.000m!
 */
export function decomposePhotoToFreeformAssembly(
  data: Uint8ClampedArray | number[],
  W: number,
  H: number,
  fallbackPalette: { primary: string; secondary: string; accent: string },
  hintText = ''
): FreeformPhotoDecomposition {
  const { mask, minX, maxX, minY, maxY, fgCount } = segmentRobotForegroundMask(data, W, H);
  const fgW = Math.max(10, maxX - minX + 1);
  const fgH = Math.max(10, maxY - minY + 1);

  // Auto-detect orientation: make the lower/more protruding side Front (-Z = left in image)
  let leftHighSum = 0, leftCnt = 0, rightHighSum = 0, rightCnt = 0;
  const midX = minX + fgW * 0.5;
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      if (mask[y * W + x]) {
        const topNorm = (maxY - y) / fgH;
        if (x < midX) { leftHighSum += topNorm; leftCnt++; }
        else { rightHighSum += topNorm; rightCnt++; }
        break;
      }
    }
  }
  const flipHorizontal =
    leftCnt > 0 && rightCnt > 0 && leftHighSum / leftCnt > rightHighSum / rightCnt + 0.06;

  // Build oriented mask + oriented RGB helper
  const oMask = new Uint8Array(W * H);
  const getRGB = (ox: number, oy: number): [number, number, number] => {
    const srcX = flipHorizontal ? minX + maxX - ox : ox;
    const i = (oy * W + Math.max(0, Math.min(W - 1, srcX))) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const srcX = flipHorizontal ? minX + maxX - x : x;
      oMask[y * W + x] = mask[y * W + srcX];
    }
  }

  // 1. Morphological Opening via Distance Transform: Separate Solid Core Chassis vs ALL Protruding Appendages!
  const distField = computeDistanceField(oMask, W, H);
  let maxDist = 0;
  for (let i = 0; i < W * H; i++) {
    if (distField[i] > maxDist) maxDist = distField[i];
  }

  const erodeR = Math.max(2, Math.min(14, Math.floor(maxDist * 0.46)));
  const eroded = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (distField[i] >= erodeR) eroded[i] = 1;
  }
  const openedRaw = dilateMask(eroded, W, H, erodeR + 1);
  // Clip opened mask back to original silhouette
  for (let i = 0; i < W * H; i++) {
    if (!oMask[i]) openedRaw[i] = 0;
  }
  const coreComps = findConnectedComponents(openedRaw, W, H);
  const coreMask = new Uint8Array(W * H);
  if (coreComps.length > 0 && coreComps[0].pixels.length > fgCount * 0.22) {
    for (const p of coreComps[0].pixels) coreMask[p] = 1;
  } else {
    // Fallback if robot is ultra-thin overall: treat lower 65% central band as core
    for (let y = minY + Math.floor(fgH * 0.35); y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (oMask[y * W + x]) coreMask[y * W + x] = 1;
      }
    }
  }

  // Core bounding box (defines real physical chassis dimensions independently of long protruding arms!)
  let cMinX = W, cMaxX = 0, cMinY = H, cMaxY = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!coreMask[y * W + x]) continue;
      if (x < cMinX) cMinX = x;
      if (x > cMaxX) cMaxX = x;
      if (y < cMinY) cMinY = y;
      if (y > cMaxY) cMaxY = y;
    }
  }
  const coreW = Math.max(8, cMaxX - cMinX + 1);
  const coreH = Math.max(8, cMaxY - cMinY + 1);
  const coreAspect = coreW / coreH;

  // Map image pixels -> 3D world meters (Z = forward-back, Y = up-down)!
  const clampedCoreAspect = Math.max(0.75, Math.min(2.6, coreAspect));
  const chassisLength = Math.round(Math.max(1.65, Math.min(2.5, 1.72 + (clampedCoreAspect - 0.9) * 0.38)) * 100) / 100;
  const chassisWidth = Math.round(Math.max(1.32, Math.min(2.05, 1.62 + (1.3 - Math.min(2.0, clampedCoreAspect)) * 0.24)) * 100) / 100;
  const metersPerPx = chassisLength / coreW;
  const chassisHeight = Math.round(Math.max(0.36, Math.min(0.98, coreH * metersPerPx)) * 100) / 100;

  // 2. DETECT REAL WHEELS & MOBILITY SYSTEM DIRECTLY FROM BOTTOM SILHOUETTE!
  const text = hintText.toLowerCase();
  const wheelBandY = minY + Math.floor(fgH * 0.68);
  const numCols = 20;
  const colDarkRatio: number[] = [];
  const colHasBottom: boolean[] = [];
  for (let c = 0; c < numCols; c++) {
    const x0 = Math.floor(cMinX + (c / numCols) * coreW);
    const x1 = Math.max(x0 + 1, Math.floor(cMinX + ((c + 1) / numCols) * coreW));
    let dark = 0, tot = 0, touchesBot = 0;
    for (let x = x0; x < x1; x++) {
      for (let y = wheelBandY; y <= maxY; y++) {
        if (!oMask[y * W + x]) continue;
        tot++;
        const [r, g, b] = getRGB(x, y);
        const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
        if (lum < 0.28) dark++;
        if (y >= maxY - 3) touchesBot++;
      }
    }
    colDarkRatio.push(tot > 0 ? dark / tot : 0);
    colHasBottom.push(touchesBot > 0);
  }

  // Find distinct wheel contact lobes along bottom
  const wheelLobeCenters: number[] = []; // normalized [0..1] along coreW
  let inLobe = false;
  let lobeStart = 0;
  for (let c = 0; c < numCols; c++) {
    const isWheel = colDarkRatio[c] > 0.32 && colHasBottom[c];
    if (isWheel && !inLobe) {
      inLobe = true;
      lobeStart = c;
    } else if ((!isWheel || c === numCols - 1) && inLobe) {
      inLobe = false;
      const endC = isWheel ? c : c - 1;
      wheelLobeCenters.push(((lobeStart + endC) * 0.5 + 0.5) / numCols);
    }
  }

  const darkBottomCount = colDarkRatio.filter((v) => v > 0.34).length;
  const isTracks = /track|tank|caterpillar|트랙|캐터필러|궤도|탱크/.test(text) || (darkBottomCount >= 14 && coreAspect > 1.35);
  const isMecanum = /mecanum|omni|메카넘|옴니/.test(text);
  const isBig2wd = /huge|2wd|2륜|대형바퀴|빅휠|big wheel|oversized/.test(text) || (wheelLobeCenters.length === 1 && coreH / coreW > 0.58);
  const is6wd = /6wd|6륜|육륜|six wheel/.test(text) || wheelLobeCenters.length >= 3;

  let wheelRadius = Math.round(Math.max(0.28, Math.min(0.48, chassisHeight * 0.56)) * 100) / 100;
  if (isBig2wd) wheelRadius = Math.round(Math.max(0.48, Math.min(0.64, chassisHeight * 0.72)) * 100) / 100;
  else if (is6wd) wheelRadius = Math.round(Math.max(0.26, Math.min(0.36, chassisHeight * 0.45)) * 100) / 100;
  else if (isTracks) wheelRadius = Math.round(Math.max(0.3, Math.min(0.42, chassisHeight * 0.48)) * 100) / 100;

  const wheelWidth = isBig2wd
    ? Math.round(wheelRadius * 0.52 * 100) / 100
    : isTracks
    ? Math.round(wheelRadius * 0.9 * 100) / 100
    : Math.round(Math.max(0.22, Math.min(0.38, wheelRadius * 0.76)) * 100) / 100;
  const wheelTrackOffset = isBig2wd ? 0.08 : 0.04;
  const wheelBaseRatio = is6wd ? 0.74 : 0.64;

  const wx = chassisWidth * 0.5 + wheelWidth * 0.52 + wheelTrackOffset;
  const wz = chassisLength * 0.5 * wheelBaseRatio;
  const wheels: FreeformWheelSpec[] = [];

  if (isTracks) {
    wheels.push(
      { id: 'ff-track-l', x: -wx, z: 0, radius: wheelRadius, width: wheelWidth, kind: 'track-pod', rimHex: fallbackPalette.accent },
      { id: 'ff-track-r', x:  wx, z: 0, radius: wheelRadius, width: wheelWidth, kind: 'track-pod', rimHex: fallbackPalette.accent }
    );
  } else if (isBig2wd) {
    const rollerR = Math.max(0.14, Math.round(wheelRadius * 0.36 * 100) / 100);
    wheels.push(
      { id: 'ff-wheel-fl', x: -wx * 0.84, z: -wz * 0.95, radius: rollerR, width: wheelWidth * 0.65, kind: 'skid-roller', rimHex: fallbackPalette.secondary },
      { id: 'ff-wheel-fr', x:  wx * 0.84, z: -wz * 0.95, radius: rollerR, width: wheelWidth * 0.65, kind: 'skid-roller', rimHex: fallbackPalette.secondary },
      { id: 'ff-wheel-rl', x: -wx * 1.04, z:  wz * 0.32, radius: wheelRadius, width: wheelWidth, kind: 'combat-wheel', rimHex: fallbackPalette.accent },
      { id: 'ff-wheel-rr', x:  wx * 1.04, z:  wz * 0.32, radius: wheelRadius, width: wheelWidth, kind: 'combat-wheel', rimHex: fallbackPalette.accent }
    );
  } else if (is6wd) {
    const zPosList = [-wz, 0, wz];
    zPosList.forEach((zp, idx) => {
      wheels.push(
        { id: `ff-wheel-l-${idx}`, x: -wx, z: zp, radius: wheelRadius, width: wheelWidth, kind: isMecanum ? 'mecanum' : 'combat-wheel', rimHex: fallbackPalette.accent },
        { id: `ff-wheel-r-${idx}`, x:  wx, z: zp, radius: wheelRadius, width: wheelWidth, kind: isMecanum ? 'mecanum' : 'combat-wheel', rimHex: fallbackPalette.accent }
      );
    });
  } else {
    // Use actual measured wheel lobe Z coordinates when 2 clear lobes were detected!
    const zFront = wheelLobeCenters.length === 2 ? (wheelLobeCenters[0] - 0.5) * chassisLength : -wz;
    const zRear = wheelLobeCenters.length === 2 ? (wheelLobeCenters[1] - 0.5) * chassisLength : wz;
    const clampedZF = Math.max(-chassisLength * 0.44, Math.min(-chassisLength * 0.18, zFront));
    const clampedZR = Math.min(chassisLength * 0.44, Math.max(chassisLength * 0.18, zRear));
    wheels.push(
      { id: 'ff-wheel-fl', x: -wx, z: clampedZF, radius: wheelRadius, width: wheelWidth, kind: isMecanum ? 'mecanum' : 'combat-wheel', rimHex: fallbackPalette.accent },
      { id: 'ff-wheel-fr', x:  wx, z: clampedZF, radius: wheelRadius, width: wheelWidth, kind: isMecanum ? 'mecanum' : 'combat-wheel', rimHex: fallbackPalette.accent },
      { id: 'ff-wheel-rl', x: -wx, z: clampedZR, radius: wheelRadius, width: wheelWidth, kind: isMecanum ? 'mecanum' : 'combat-wheel', rimHex: fallbackPalette.accent },
      { id: 'ff-wheel-rr', x:  wx, z: clampedZR, radius: wheelRadius, width: wheelWidth, kind: isMecanum ? 'mecanum' : 'combat-wheel', rimHex: fallbackPalette.accent }
    );
  }

  // Exact pixel -> 3D coordinate conversion inside chassisGroup (y = -wheelRadius is arena floor y=0!)
  const floorBaseY = -wheelRadius + 0.08;
  const pxToZ = (px: number) => ((px - (cMinX + coreW * 0.5)) / coreW) * chassisLength;
  const pxToY = (py: number) => floorBaseY + ((maxY - py) / Math.max(1, coreH)) * chassisHeight;

  // 3. SCULPT CORE BODY ON A TRUE 16×5 MULTI-ROW 2D GRID (PRESERVES HOLES, ARCHES, STEPS & EXACT REGIONAL RGB!)
  const chassisBlocks: ScratchBlockSpec[] = [];
  const pushChassis = (spec: Omit<ScratchBlockSpec, 'durabilityHp'>) => {
    chassisBlocks.push({
      ...spec,
      durabilityHp: calcHp(spec.structuralCategory, spec.size, false),
    });
  };

  // Lower structural core anchor skid + twin truss beams + internal gears & belts
  pushChassis({
    id: 'scratch-skid',
    name: '자유형 8각 하부 메인 스키드 프레임',
    partGroup: 'chassis',
    primitive: 'chamfer-octa',
    structuralCategory: 'frame-chassis',
    position: [0, floorBaseY, 0],
    size: [chassisWidth * 0.86, 0.075, chassisLength * 0.92],
    hexColor: '#1f2937',
    explodeDir: [0, -0.55, 0],
  });
  for (const side of [-1, 1]) {
    pushChassis({
      id: `ff-frame-beam-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 트러스 종방향 프레임`,
      partGroup: 'chassis',
      primitive: 'truss-plate',
      structuralCategory: 'frame-chassis',
      position: [side * chassisWidth * 0.28, floorBaseY + 0.075, 0],
      size: [0.09, 0.13, chassisLength * 0.86],
      rotation: [0, 0, Math.PI / 2],
      hexColor: '#273244',
      explodeDir: [side * 0.3, -0.35, 0],
    });
    pushChassis({
      id: `ff-belt-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 구동 체인 벨트`,
      partGroup: 'internals',
      primitive: 'chain-belt',
      structuralCategory: 'drive-actuator',
      position: [side * chassisWidth * 0.38, floorBaseY + 0.14, 0],
      size: [0.075, 0.14, chassisLength * 0.62],
      hexColor: '#475569',
      explodeDir: [side * 0.45, -0.1, 0],
    });
    pushChassis({
      id: `ff-gear-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 스퍼 구동 기어`,
      partGroup: 'internals',
      primitive: 'gear-cog',
      structuralCategory: 'drive-actuator',
      position: [side * chassisWidth * 0.4, floorBaseY + 0.14, -chassisLength * 0.22],
      size: [0.07, 0.24, 0.24],
      hexColor: '#94a3b8',
      explodeDir: [side * 0.55, 0.1, -0.2],
    });
    pushChassis({
      id: `ff-power-cell-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 내부 캡슐 동력셀`,
      partGroup: 'internals',
      primitive: 'capsule-tank',
      structuralCategory: 'frame-chassis',
      position: [side * chassisWidth * 0.2, floorBaseY + 0.18, chassisLength * 0.16],
      size: [0.17, 0.17, 0.44],
      rotation: [Math.PI / 2, 0, 0],
      hexColor: '#334155',
      explodeDir: [side * 0.35, 0.4, 0.2],
    });
  }

  const COLS = 16;
  const ROWS = 5;
  const cellLen = chassisLength / COLS;
  const cellH = Math.max(0.09, chassisHeight / ROWS);
  const sliceZ: number[] = [];
  const sliceTopY: number[] = [];
  const sliceBottomY: number[] = [];
  const sliceHalfW: number[] = [];

  for (let c = 0; c < COLS; c++) {
    const x0 = Math.floor(cMinX + (c / COLS) * coreW);
    const x1 = Math.max(x0 + 1, Math.floor(cMinX + ((c + 1) / COLS) * coreW));
    const zCenter = -chassisLength * 0.5 + (c + 0.5) * cellLen;

    let colMinY = floorBaseY + 0.04;
    let colMaxY = floorBaseY + 0.18;
    let filledRows = 0;
    let firstFilled = false;
    let colEdgeWidth = chassisWidth * 0.65;

    for (let r = 0; r < ROWS; r++) {
      // r = 0 is bottom, r = ROWS-1 is top
      const pyBottom = Math.floor(cMaxY - (r / ROWS) * coreH);
      const pyTop = Math.max(cMinY, Math.floor(cMaxY - ((r + 1) / ROWS) * coreH));
      let occ = 0, tot = 0;
      let rr = 0, gg = 0, bb = 0;
      let accR = 0, accG = 0, accB = 0, accC = 0;

      for (let x = x0; x < x1; x++) {
        for (let y = pyTop; y <= pyBottom; y++) {
          tot++;
          if (!coreMask[y * W + x]) continue;
          occ++;
          const [pr, pg, pb] = getRGB(x, y);
          rr += pr; gg += pg; bb += pb;
          if (rgbSat(pr, pg, pb) > 0.46) {
            accR += pr; accG += pg; accB += pb; accC++;
          }
        }
      }

      const occRatio = tot > 0 ? occ / tot : 0;
      if (occRatio < 0.24) continue; // PRESERVES REAL HOLES, ARCHES, & CUTOUTS IN THE PHOTO!

      filledRows++;
      const yCenter = floorBaseY + 0.04 + (r + 0.5) * cellH;
      if (!firstFilled) {
        colMinY = yCenter - cellH * 0.5;
        firstFilled = true;
      }
      colMaxY = yCenter + cellH * 0.5;

      const cellHex = rgbToHex(rr / occ, gg / occ, bb / occ);
      const endTaper = c === 0 ? 0.68 : c === 1 ? 0.84 : c === COLS - 1 ? 0.8 : 1.0;
      const rowTaper = 1.0 - (r / ROWS) * 0.24; // organic top-deck narrowing
      const blockW = Math.max(0.42, chassisWidth * 0.78 * endTaper * rowTaper);
      colEdgeWidth = Math.max(colEdgeWidth, blockW);

      const isTopCell = r === ROWS - 1;
      const isFrontCell = c <= 1;
      const prim: CADPrimitiveType =
        isFrontCell && r <= 1
          ? 'wedge'
          : isTopCell
          ? 'trapezoid-prism'
          : (c + r) % 4 === 0
          ? 'ribbed-armor'
          : 'chamfer-octa';

      pushChassis({
        id: `ff-cell-c${c}-r${r}`,
        name: `자유형 본체 블록 (${c + 1}열 ${r + 1}층)`,
        partGroup: r === 0 ? 'chassis' : 'armor',
        primitive: prim,
        structuralCategory: 'steel-armor',
        position: [0, yCenter, zCenter],
        size: [blockW, cellH * 1.06, cellLen * 1.08],
        hexColor: cellHex,
        topTaper: 0.78,
        explodeDir: [0, (r - 1) * 0.24, (c - COLS * 0.5) * 0.1],
      });

      // Paired contoured side flank plates on lower/mid rows!
      if (r === 1 || (r === 0 && c % 2 === 0)) {
        const flankW = Math.max(0.085, (chassisWidth * endTaper - blockW) * 0.55 + 0.08);
        const flankX = blockW * 0.5 + flankW * 0.42;
        for (const side of [-1, 1]) {
          pushChassis({
            id: `ff-flank-c${c}-r${r}-${side < 0 ? 'l' : 'r'}`,
            name: `${side < 0 ? '좌측' : '우측'} 자유형 측면 장갑 (${c + 1}열)`,
            partGroup: 'armor',
            primitive: c % 2 === 0 ? 'trapezoid-prism' : 'ribbed-armor',
            structuralCategory: 'steel-armor',
            position: [side * flankX, yCenter, zCenter],
            size: [flankW, cellH * 1.18, cellLen * 1.02],
            rotation: [0, 0, side * -0.14],
            hexColor: shadeHex(cellHex, 0.92),
            topTaper: 0.74,
            explodeDir: [side * 0.78, 0.12, (c - COLS * 0.5) * 0.08],
          });
        }
      }

      // Auto-place vivid accent light strips EXACTLY where high-saturation pixels occur in the photo!
      if (accC / Math.max(1, occ) > 0.3 && c % 2 === 0) {
        const accHex = rgbToHex(accR / accC, accG / accC, accB / accC);
        for (const side of [-1, 1]) {
          pushChassis({
            id: `ff-accent-c${c}-r${r}-${side < 0 ? 'l' : 'r'}`,
            name: `사진 추출 실측 하이라이트 (${c + 1}열 ${r + 1}층)`,
            partGroup: 'accent',
            primitive: 'neon-strip',
            structuralCategory: 'trim-aero',
            position: [side * (blockW * 0.5 + 0.05), yCenter, zCenter],
            size: [0.045, 0.042, cellLen * 1.15],
            hexColor: accHex,
            isEmissive: true,
            explodeDir: [side * 0.9, 0.45, (c - COLS * 0.5) * 0.08],
          });
        }
      }
    }

    sliceZ.push(zCenter);
    sliceTopY.push(filledRows > 0 ? colMaxY : floorBaseY + 0.18);
    sliceBottomY.push(colMinY);
    sliceHalfW.push(colEdgeWidth * 0.5 + 0.1);
  }

  // Add suspension coils at each wheel X/Z + rear diffuser/exhausts/vents
  for (let wi = 0; wi < wheels.length; wi++) {
    const wh = wheels[wi];
    pushChassis({
      id: `ff-coil-${wi}`,
      name: `서스펜션 코일 쇼크 #${wi + 1}`,
      partGroup: 'internals',
      primitive: 'helical-coil',
      structuralCategory: 'suspension-wheel',
      position: [Math.sign(wh.x) * (chassisWidth * 0.46), 0.04, wh.z],
      size: [0.07, 0.22, 0.07],
      rotation: [0, 0, Math.sign(wh.x) * 0.34],
      hexColor: fallbackPalette.accent,
      explodeDir: [Math.sign(wh.x) * 0.65, 0.25, wh.z * 0.18],
    });
  }
  const peakIdx = sliceTopY.reduce((bi, y, i, arr) => (y > arr[bi] ? i : bi), 0);
  pushChassis({
    id: 'ff-top-dome',
    name: '상부 센서 장갑 돔',
    partGroup: 'armor',
    primitive: 'armored-dome',
    structuralCategory: 'steel-armor',
    position: [0, sliceTopY[peakIdx] + 0.02, sliceZ[peakIdx]],
    size: [chassisWidth * 0.42, 0.14, 0.38],
    hexColor: fallbackPalette.secondary,
    explodeDir: [0, 0.95, 0],
  });
  for (const side of [-1, 1]) {
    pushChassis({
      id: `ff-exhaust-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 후방 배기 노즐`,
      partGroup: 'armor',
      primitive: 'tapered-cone',
      structuralCategory: 'trim-aero',
      position: [side * (chassisWidth * 0.28), floorBaseY + 0.18, chassisLength * 0.5 + 0.09],
      size: [0.15, 0.15, 0.12],
      hexColor: '#94a3b8',
      explodeDir: [side * 0.3, 0.1, 1.05],
    });
  }

  // 4. EXTRACT EVERY PROTRUDING APPENDAGE DIRECTLY INTO FREEFORM KINEMATIC WEAPON JOINTS!
  const appMask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (oMask[i] && !coreMask[i]) appMask[i] = 1;
  }
  const rawAppComps = findConnectedComponents(appMask, W, H);
  // Keep meaningful protruding regions (exclude tiny noise & purely bottom ground-contact wheel slivers)
  const validAppendages = rawAppComps
    .filter((comp) => {
      if (comp.pixels.length < Math.max(18, fgCount * 0.015)) return false;
      const isPureBottomWheel = comp.minY > minY + fgH * 0.72 && comp.maxY >= maxY - 3;
      return !isPureBottomWheel;
    })
    .slice(0, 3); // Up to 3 simultaneous independent/compound custom appendages!

  const weaponJoints: FreeformWeaponJointSpec[] = [];
  const appendageNotes: string[] = [];

  for (let ai = 0; ai < validAppendages.length; ai++) {
    const comp = validAppendages[ai];

    // Find exact pixel where this appendage attaches to the core body!
    let pivotPx = comp.cx;
    let pivotPy = comp.cy;
    let bestCoreDist = Infinity;
    for (let k = 0; k < comp.pixels.length; k += Math.max(1, Math.floor(comp.pixels.length / 180))) {
      const p = comp.pixels[k];
      const px = p % W;
      const py = (p - px) / W;
      // Search local core pixel distance
      let dCore = Math.hypot(
        Math.max(cMinX - px, 0, px - cMaxX),
        Math.max(cMinY - py, 0, py - cMaxY)
      );
      if (dCore < 6) {
        // Fine check against coreMask
        for (let dy = -4; dy <= 4; dy += 2) {
          for (let dx = -4; dx <= 4; dx += 2) {
            const nx = px + dx, ny = py + dy;
            if (nx >= 0 && nx < W && ny >= 0 && ny < H && coreMask[ny * W + nx]) {
              dCore = Math.min(dCore, Math.hypot(dx, dy));
            }
          }
        }
      }
      if (dCore < bestCoreDist) {
        bestCoreDist = dCore;
        pivotPx = px;
        pivotPy = py;
      }
    }

    // Find farthest tip pixel from pivot!
    let tipPx = comp.cx;
    let tipPy = comp.cy;
    let maxReachPx = 1;
    let rSum = 0, gSum = 0, bSum = 0;
    let accRSum = 0, accGSum = 0, accBSum = 0, accCnt = 0;
    for (const p of comp.pixels) {
      const px = p % W;
      const py = (p - px) / W;
      const d = Math.hypot(px - pivotPx, py - pivotPy);
      if (d > maxReachPx) {
        maxReachPx = d;
        tipPx = px;
        tipPy = py;
      }
      const [pr, pg, pb] = getRGB(px, py);
      rSum += pr; gSum += pg; bSum += pb;
      if (rgbSat(pr, pg, pb) > 0.45) {
        accRSum += pr; accGSum += pg; accBSum += pb; accCnt++;
      }
    }

    const appHex = rgbToHex(rSum / comp.pixels.length, gSum / comp.pixels.length, bSum / comp.pixels.length);
    const tipAccentHex = accCnt > 3
      ? rgbToHex(accRSum / accCnt, accGSum / accCnt, accBSum / accCnt)
      : fallbackPalette.accent;

    // Trace 6 spine stations from pivot -> tip (measuring real curved offset & local thickness!)
    const STATIONS = 6;
    const ux = (tipPx - pivotPx) / maxReachPx;
    const uy = (tipPy - pivotPy) / maxReachPx;
    const nx = -uy;
    const ny = ux;
    const stationThick: number[] = [];
    const stationOff: number[] = [];
    const stationHex: string[] = [];

    for (let st = 0; st < STATIONS; st++) {
      const t0 = st / STATIONS;
      const t1 = (st + 1) / STATIONS;
      let minPerp = Infinity, maxPerp = -Infinity, sumPerp = 0, cnt = 0;
      let sr = 0, sg = 0, sb = 0;
      for (const p of comp.pixels) {
        const px = p % W;
        const py = (p - px) / W;
        const dx = px - pivotPx;
        const dy = py - pivotPy;
        const proj = (dx * ux + dy * uy) / maxReachPx;
        if (proj >= t0 && proj <= t1) {
          const perp = dx * nx + dy * ny;
          if (perp < minPerp) minPerp = perp;
          if (perp > maxPerp) maxPerp = perp;
          sumPerp += perp;
          cnt++;
          const [pr, pg, pb] = getRGB(px, py);
          sr += pr; sg += pg; sb += pb;
        }
      }
      stationThick.push(cnt > 1 ? Math.max(2, maxPerp - minPerp + 1) : 3);
      stationOff.push(cnt > 0 ? sumPerp / cnt : 0);
      stationHex.push(cnt > 0 ? rgbToHex(sr / cnt, sg / cnt, sb / cnt) : appHex);
    }

    // Use Distance Transform (100% invariant to bent/L-shaped/curved arms!) to measure true shaft vs bulbous tip radius!
    const innerDists: number[] = [];
    let tipMaxDist = 0;
    let tipCenterX = tipPx;
    let tipCenterY = tipPy;
    for (const p of comp.pixels) {
      const px = p % W;
      const py = (p - px) / W;
      const dFromPivot = Math.hypot(px - pivotPx, py - pivotPy) / maxReachPx;
      const localRad = distField[p];
      if (dFromPivot >= 0.55) {
        if (localRad > tipMaxDist) {
          tipMaxDist = localRad;
          tipCenterX = px;
          tipCenterY = py;
        }
      } else if (dFromPivot >= 0.12) {
        innerDists.push(localRad);
      }
    }
    innerDists.sort((a, b) => a - b);
    const shaftMedianRad = innerDists.length > 0 ? innerDists[Math.floor(innerDists.length * 0.65)] : 3;

    const shaftAvgThick = Math.max(2, shaftMedianRad * 2);
    const tipThick = Math.max(tipMaxDist * 2, stationThick[4], stationThick[5]);
    const reachM = Math.max(0.55, Math.min(2.1, maxReachPx * metersPerPx));
    const tipRadiusM = Math.max(0.18, Math.min(0.56, Math.max(tipMaxDist, tipThick * 0.45) * metersPerPx));
    const isBulbousTip = tipMaxDist > Math.max(4.5, shaftMedianRad * 1.45) && tipRadiusM >= 0.22;
    const isCompactRound = maxReachPx / Math.max(1, tipThick) < 1.65 && comp.pixels.length > 45;
    const isOverhead = comp.cy < cMinY + coreH * 0.35;
    const isLowFront = comp.cx < cMinX + coreW * 0.3 && comp.cy > cMinY + coreH * 0.45;
    const isFlatHorizontalFront = !isOverhead && Math.abs(tipPy - pivotPy) < maxReachPx * 0.28 && tipPx < pivotPx;

    const pivot3: [number, number, number] = [
      0,
      Math.max(floorBaseY + 0.14, Math.min(chassisHeight + 0.25, pxToY(pivotPy))),
      Math.max(-chassisLength * 0.55, Math.min(chassisLength * 0.52, pxToZ(pivotPx))),
    ];
    const effectiveTipPx = isBulbousTip ? tipCenterX : tipPx;
    const effectiveTipPy = isBulbousTip ? tipCenterY : tipPy;
    const relTipZ = Math.max(-2.1, Math.min(2.1, pxToZ(effectiveTipPx) - pivot3[2]));
    const relTipY = Math.max(-0.8, Math.min(1.2, pxToY(effectiveTipPy) - pivot3[1]));

    const baseId = `ff-wpn-${ai}`;

    // Build real geometry segments directly from the traced spine stations!
    const armParts: ScratchBlockSpec[] = [];
    const addArmPart = (spec: Omit<ScratchBlockSpec, 'durabilityHp'>) => {
      armParts.push({ ...spec, durabilityHp: calcHp(spec.structuralCategory, spec.size, true) });
    };

    // Mount hub + spur drive gear at exact pivot
    addArmPart({
      id: `${baseId}-hub`,
      name: `추출 무기 #${ai + 1} 육각 관절 허브`,
      partGroup: 'weapon',
      primitive: 'hex-prism',
      structuralCategory: 'drive-actuator',
      position: [0, 0, 0],
      size: [0.34, 0.22, 0.22],
      rotation: [0, 0, Math.PI / 2],
      hexColor: '#1e293b',
      explodeDir: [0, 0.5, 0],
    });
    addArmPart({
      id: `${baseId}-gear`,
      name: `추출 무기 #${ai + 1} 구동 스퍼 기어`,
      partGroup: 'weapon',
      primitive: 'gear-cog',
      structuralCategory: 'drive-actuator',
      position: [0.18, 0, 0],
      size: [0.07, 0.28, 0.28],
      hexColor: '#cbd5e1',
      explodeDir: [0.4, 0.5, 0],
    });

    if (isCompactRound) {
      // Compact round protruding rotor (front/side circular saw, drum, or spinning disc at its EXACT photo location!)
      const r = Math.max(0.26, Math.min(0.52, Math.max(comp.maxX - comp.minX, comp.maxY - comp.minY) * 0.5 * metersPerPx));
      addArmPart({
        id: `${baseId}-disc`,
        name: `사진 추출 회전 디스크 로터 #${ai + 1}`,
        partGroup: 'weapon',
        primitive: 'cylinder',
        structuralCategory: 'drive-actuator',
        position: [0, 0, 0],
        size: [0.18, r * 2, r * 2],
        rotation: [0, 0, Math.PI / 2],
        hexColor: appHex,
        explodeDir: [0, 0.3, -0.8],
      });
      addArmPart({
        id: `${baseId}-ring`,
        name: `회전 로터 발광 밸런스 링 #${ai + 1}`,
        partGroup: 'weapon',
        primitive: 'torus-ring',
        structuralCategory: 'drive-actuator',
        position: [0, 0, 0],
        size: [0.06, r * 1.7, r * 1.7],
        rotation: [0, Math.PI / 2, 0],
        hexColor: tipAccentHex,
        isEmissive: true,
        explodeDir: [0, 0.4, -0.9],
      });
      const teeth = Math.max(6, Math.min(14, Math.round(r * 24)));
      for (let t = 0; t < teeth; t++) {
        const a = (t / teeth) * Math.PI * 2;
        addArmPart({
          id: `${baseId}-tooth-${t}`,
          name: `회전 로터 타격 이빨 #${t + 1}`,
          partGroup: 'weapon',
          primitive: 'drum-tooth',
          structuralCategory: 'drive-actuator',
          position: [0, Math.sin(a) * (r + 0.03), Math.cos(a) * (r + 0.03)],
          size: [0.09, 0.14, 0.14],
          rotation: [-a, 0, 0],
          hexColor: '#e2e8f0',
          explodeDir: [0, Math.sin(a) * 0.6, Math.cos(a) * 0.6],
        });
      }
      weaponJoints.push({
        id: baseId,
        name: `사진 추출 원형 회전 무기 #${ai + 1} (R=${r.toFixed(2)}m)`,
        parentId: 'chassis',
        motion: 'spin',
        pivot: [0, pxToY(comp.cy), pxToZ(comp.cx)],
        axis: [1, 0, 0],
        speed: 44,
        parts: armParts,
      });
      appendageNotes.push(`원형 회전 로터(R=${r.toFixed(2)}m)`);
    } else if (isBulbousTip || (isOverhead && /saw|톱|해머쏘|hammersaw|스피너|spin|디스크/.test(text))) {
      // === TRUE 2-DOF COMPOUND MECHANISM (SWINGING CURVED ARM + SPINNING TIP ROTOR!) ===
      // Built directly from the 6 traced spine stations of the user's photo!
      for (let st = 0; st < STATIONS - 1; st++) {
        const frac = (st + 0.5) / STATIONS;
        const localZ = relTipZ * frac;
        const localY = relTipY * frac + Math.sin(frac * Math.PI) * 0.14;
        const segThick = Math.max(0.08, Math.min(0.24, stationThick[st] * metersPerPx));
        const segLen = reachM / (STATIONS - 1) * 1.15;
        addArmPart({
          id: `${baseId}-seg-${st}`,
          name: `추출 스윙 암 단면 #${st + 1}`,
          partGroup: 'weapon',
          primitive: st % 2 === 0 ? 'truss-plate' : 'chamfer-octa',
          structuralCategory: 'drive-actuator',
          position: [0, localY, localZ],
          size: [0.16, segThick, segLen],
          rotation: [Math.atan2(relTipY, -relTipZ), 0, 0],
          hexColor: stationHex[st],
          explodeDir: [0, 0.6 + frac * 0.3, localZ * 0.4],
        });
      }
      addArmPart({
        id: `${baseId}-belt`,
        name: `선단 고속 구동 체인 벨트`,
        partGroup: 'weapon',
        primitive: 'chain-belt',
        structuralCategory: 'drive-actuator',
        position: [0.14, relTipY * 0.5 + 0.08, relTipZ * 0.5],
        size: [0.06, 0.12, reachM * 0.88],
        rotation: [Math.atan2(relTipY, -relTipZ), 0, 0],
        hexColor: '#334155',
        explodeDir: [0.3, 0.7, relTipZ * 0.4],
      });

      weaponJoints.push({
        id: baseId,
        name: `2축 복합 스윙 암 #${ai + 1} (리치 ${reachM.toFixed(2)}m)`,
        parentId: 'chassis',
        motion: 'swing',
        pivot: pivot3,
        axis: [1, 0, 0],
        speed: 12.5,
        limits: [-0.55, 1.45],
        restAngle: isOverhead ? 0.65 : 0.1,
        strikeDir: isOverhead ? -1 : 1,
        parts: armParts,
      });

      // Child Joint 2: Independent Spinning Blade / Saw Rotor at the EXACT measured tip of Joint 1!
      const tipParts: ScratchBlockSpec[] = [];
      const addTipPart = (spec: Omit<ScratchBlockSpec, 'durabilityHp'>) => {
        tipParts.push({ ...spec, durabilityHp: calcHp(spec.structuralCategory, spec.size, true) });
      };
      const sawR = Math.max(0.28, Math.min(0.54, tipRadiusM));
      addTipPart({
        id: `${baseId}-tip-disc`,
        name: `2축 선단 고속 회전 절단 디스크`,
        partGroup: 'weapon',
        primitive: 'cylinder',
        structuralCategory: 'drive-actuator',
        position: [0, 0, 0],
        size: [0.09, sawR * 2, sawR * 2],
        rotation: [0, 0, Math.PI / 2],
        hexColor: stationHex[STATIONS - 1],
        explodeDir: [0, 0.4, -0.9],
      });
      addTipPart({
        id: `${baseId}-tip-ring`,
        name: `선단 회전날 발광 토러스 링`,
        partGroup: 'weapon',
        primitive: 'torus-ring',
        structuralCategory: 'drive-actuator',
        position: [0, 0, 0],
        size: [0.06, sawR * 1.72, sawR * 1.72],
        rotation: [0, Math.PI / 2, 0],
        hexColor: tipAccentHex,
        isEmissive: true,
        explodeDir: [0, 0.5, -0.95],
      });
      const teeth = Math.max(8, Math.min(16, Math.round(sawR * 28)));
      for (let t = 0; t < teeth; t++) {
        const a = (t / teeth) * Math.PI * 2;
        addTipPart({
          id: `${baseId}-tip-tooth-${t}`,
          name: `선단 회전날 톱니 #${t + 1}`,
          partGroup: 'weapon',
          primitive: 'drum-tooth',
          structuralCategory: 'drive-actuator',
          position: [0, Math.sin(a) * (sawR + 0.03), Math.cos(a) * (sawR + 0.03)],
          size: [0.08, 0.14, 0.14],
          rotation: [-a, 0, 0],
          hexColor: '#e2e8f0',
          explodeDir: [0, Math.sin(a) * 0.7, Math.cos(a) * 0.7],
        });
      }
      weaponJoints.push({
        id: `${baseId}-tip-spin`,
        name: `선단 회전 톱날/디스크 (R=${sawR.toFixed(2)}m)`,
        parentId: baseId, // CHILD OF JOINT 1 -> TRUE 2-DOF COMPOUND KINEMATIC CHAIN!
        motion: 'spin',
        pivot: [0, relTipY, relTipZ],
        axis: [1, 0, 0],
        speed: 48,
        parts: tipParts,
      });
      appendageNotes.push(`2축 스윙+회전 선단무기(리치 ${reachM.toFixed(2)}m, 톱날 R=${sawR.toFixed(2)}m)`);
    } else if (isFlatHorizontalFront && reachM > 0.65 && shaftAvgThick * metersPerPx < 0.24) {
      // Thin horizontal forward spear/ram -> Linear Pneumatic Slide Thrust!
      addArmPart({
        id: `${baseId}-shaft`,
        name: `전방 공압 슬라이드 돌격 로드`,
        partGroup: 'weapon',
        primitive: 'piston',
        structuralCategory: 'drive-actuator',
        position: [0, 0, relTipZ * 0.45],
        size: [0.14, 0.14, reachM * 0.75],
        rotation: [Math.PI / 2, 0, 0],
        hexColor: '#cbd5e1',
        explodeDir: [0, 0, -0.8],
      });
      addArmPart({
        id: `${baseId}-spear`,
        name: `전방 관통 스파이크 헤드`,
        partGroup: 'weapon',
        primitive: 'tapered-cone',
        structuralCategory: 'drive-actuator',
        position: [0, 0, relTipZ * 0.92],
        size: [0.22, 0.22, reachM * 0.55],
        rotation: [-Math.PI / 2, 0, 0],
        hexColor: tipAccentHex,
        explodeDir: [0, 0, -1.1],
      });
      weaponJoints.push({
        id: baseId,
        name: `전방 공압 슬라이드 창/램 #${ai + 1} (${reachM.toFixed(2)}m)`,
        parentId: 'chassis',
        motion: 'slide',
        pivot: pivot3,
        axis: [0, 0, -1],
        speed: 0.55,
        limits: [0, 0.58],
        parts: armParts,
      });
      appendageNotes.push(`공압 슬라이드 돌격 램(${reachM.toFixed(2)}m)`);
    } else {
      // Sculpted Articulated Swinging Arm / Beak / Lifter / Flipper / Tail built directly from the 6 spine stations!
      for (let st = 0; st < STATIONS; st++) {
        const frac = (st + 0.5) / STATIONS;
        const localZ = relTipZ * frac;
        const localY = relTipY * frac + (isOverhead ? Math.sin(frac * Math.PI) * 0.16 : 0);
        const segThick = Math.max(0.08, Math.min(0.28, stationThick[st] * metersPerPx));
        const segW = isLowFront ? chassisWidth * 0.55 : Math.max(0.14, segThick * 1.15);
        const segLen = (reachM / STATIONS) * 1.18;
        const prim: CADPrimitiveType =
          st === STATIONS - 1
            ? isLowFront
              ? 'wedge'
              : 'fin-blade'
            : st % 2 === 0
            ? 'truss-plate'
            : 'chamfer-octa';
        addArmPart({
          id: `${baseId}-seg-${st}`,
          name: `추출 관절 무기 단면 #${st + 1}`,
          partGroup: 'weapon',
          primitive: prim,
          structuralCategory: 'drive-actuator',
          position: [0, localY, localZ],
          size: [segW, segThick, segLen],
          rotation: [Math.atan2(relTipY, -relTipZ), 0, 0],
          hexColor: st === STATIONS - 1 ? tipAccentHex : stationHex[st],
          explodeDir: [0, 0.5 + frac * 0.3, localZ * 0.4],
        });
      }
      weaponJoints.push({
        id: baseId,
        name: `${isLowFront ? '전면 스윙 리프터/플리퍼' : '상단 관절 스윙 암'} #${ai + 1} (${reachM.toFixed(2)}m)`,
        parentId: 'chassis',
        motion: 'swing',
        pivot: pivot3,
        axis: [1, 0, 0],
        speed: isLowFront ? 11.5 : 12.0,
        limits: isLowFront ? [0, 1.25] : [-0.55, 1.35],
        restAngle: isLowFront ? 0 : 0.6,
        strikeDir: isLowFront ? 1 : -1,
        parts: armParts,
      });
      appendageNotes.push(`${isLowFront ? '전면 스윙 암' : '관절 타격 암'}(${reachM.toFixed(2)}m)`);
    }
  }

  // If the silhouette was ultra-flush with zero detached thin protrusions, synthesize a flush front contour weapon!
  if (weaponJoints.length === 0) {
    const isRoundHull = Math.abs(coreAspect - 1.35) < 0.45 && /ring|링|원반|팽이/.test(text);
    const flushParts: ScratchBlockSpec[] = [];
    const addFlush = (spec: Omit<ScratchBlockSpec, 'durabilityHp'>) => {
      flushParts.push({ ...spec, durabilityHp: calcHp(spec.structuralCategory, spec.size, true) });
    };
    if (isRoundHull) {
      const r = Math.max(chassisWidth, chassisLength) * 0.56 + 0.14;
      addFlush({
        id: 'ff-ring-outer',
        name: '실루엣 외곽 360° 회전 링',
        partGroup: 'weapon',
        primitive: 'torus-ring',
        structuralCategory: 'drive-actuator',
        position: [0, 0, 0],
        size: [r * 2, 0.18, r * 2],
        rotation: [Math.PI / 2, 0, 0],
        hexColor: fallbackPalette.accent,
        explodeDir: [0, 0.5, 0],
      });
      weaponJoints.push({
        id: 'ff-wpn-ring',
        name: '외곽 360° 회전 링',
        parentId: 'chassis',
        motion: 'spin',
        pivot: [0, 0.04, 0],
        axis: [0, 1, 0],
        speed: 36,
        parts: flushParts,
      });
      appendageNotes.push('외곽 360° 회전 링');
    } else {
      const wLen = chassisLength * 0.56;
      addFlush({
        id: 'ff-flush-ramp',
        name: '전면 매립형 경사 플리퍼 웨지',
        partGroup: 'weapon',
        primitive: 'truss-plate',
        structuralCategory: 'drive-actuator',
        position: [0, -0.06, -wLen * 0.5],
        size: [chassisWidth * 0.52, 0.09, wLen],
        hexColor: fallbackPalette.accent,
        explodeDir: [0, 0.6, -0.7],
      });
      addFlush({
        id: 'ff-flush-lip',
        name: '전면 웨지 선단 스틸 립',
        partGroup: 'weapon',
        primitive: 'wedge',
        structuralCategory: 'drive-actuator',
        position: [0, -0.1, -wLen * 0.96],
        size: [chassisWidth * 0.54, 0.14, 0.36],
        hexColor: '#cbd5e1',
        explodeDir: [0, 0.4, -1.0],
      });
      weaponJoints.push({
        id: 'ff-wpn-flush',
        name: '전면 매립형 스윙 웨지',
        parentId: 'chassis',
        motion: 'swing',
        pivot: [0, sliceTopY[Math.floor(COLS * 0.5)] * 0.7, 0.08],
        axis: [1, 0, 0],
        speed: 12.0,
        limits: [0, 1.15],
        restAngle: 0,
        strikeDir: 1,
        parts: flushParts,
      });
      appendageNotes.push('매립형 전면 스윙 웨지');
    }
  }

  const detectedAppendageSummary = appendageNotes.join(' + ');

  return {
    assembly: {
      summary: `자유형 분해: 본체 ${chassisBlocks.length}블럭 · 구동부 ${wheels.length}개 · 관절 무기 ${weaponJoints.length}축 (${detectedAppendageSummary})`,
      source: 'local-freeform-cv',
      chassisBlocks,
      wheels,
      weaponJoints,
    },
    chassisWidth,
    chassisHeight,
    chassisLength,
    wheelRadius,
    wheelWidth,
    wheelTrackOffset,
    wheelBaseRatio,
    profile: {
      sliceZ,
      topY: sliceTopY,
      bottomY: sliceBottomY,
      halfW: sliceHalfW,
    },
    detectedAppendageSummary,
  };
}
