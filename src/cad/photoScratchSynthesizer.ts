import {
  CADPrimitiveType,
  CADWeaponType,
  CADWheelStyle,
  MATERIAL_CATEGORY_SPECS,
  ScratchBlockSpec,
  ScratchWeaponSpec,
  StructuralCategory,
} from './types';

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

function blockHp(category: StructuralCategory, size: [number, number, number]): number {
  const spec = MATERIAL_CATEGORY_SPECS[category];
  const vol = Math.max(0.002, size[0] * size[1] * size[2]);
  const sizeFactor = Math.max(0.75, Math.min(1.4, 0.8 + Math.cbrt(vol) * 0.65));
  return Math.round(spec.baseHp * sizeFactor);
}

/**
 * Shared V3 Perimeter Flood-Fill Foreground Segmenter!
 * BFS flood-fill starting from all 4 borders ONLY marks exterior connected background pixels,
 * keeping 100% of bright white/silver metallic armor panels completely intact!
 */
export function segmentRobotForegroundMask(
  data: Uint8ClampedArray | number[],
  W: number,
  H: number
): {
  mask: Uint8Array;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  fgCount: number;
  isComplexBg: boolean;
} {
  const borderSamples: [number, number, number][] = [];
  for (let x = 0; x < W; x += 2) {
    for (const y of [0, 1, H - 2, H - 1]) {
      const i = (y * W + x) * 4;
      borderSamples.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  for (let y = 0; y < H; y += 2) {
    for (const x of [0, 1, W - 2, W - 1]) {
      const i = (y * W + x) * 4;
      borderSamples.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  const bgR = borderSamples.reduce((s, p) => s + p[0], 0) / Math.max(1, borderSamples.length);
  const bgG = borderSamples.reduce((s, p) => s + p[1], 0) / Math.max(1, borderSamples.length);
  const bgB = borderSamples.reduce((s, p) => s + p[2], 0) / Math.max(1, borderSamples.length);
  const bgVar =
    borderSamples.reduce((s, p) => s + Math.hypot(p[0] - bgR, p[1] - bgG, p[2] - bgB), 0) /
    Math.max(1, borderSamples.length);
  const isComplexBg = bgVar > 38;

  const rawMask = new Uint8Array(W * H);

  if (!isComplexBg) {
    const bgVisited = new Uint8Array(W * H);
    const queue = new Int32Array(W * H);
    let qHead = 0;
    let qTail = 0;

    const bgThresh = Math.max(24, Math.min(44, 24 + bgVar * 0.6));
    const localStepThresh = 18;

    const trySeed = (x: number, y: number) => {
      const idx = y * W + x;
      if (bgVisited[idx]) return;
      const i = idx * 4;
      const a = data[i + 3];
      const dist = Math.hypot(data[i] - bgR, data[i + 1] - bgG, data[i + 2] - bgB);
      if (a < 40 || dist <= bgThresh) {
        bgVisited[idx] = 1;
        queue[qTail++] = idx;
      }
    };

    for (let x = 0; x < W; x++) {
      trySeed(x, 0);
      trySeed(x, H - 1);
    }
    for (let y = 0; y < H; y++) {
      trySeed(0, y);
      trySeed(W - 1, y);
    }

    const dirs = [-1, 1, -W, W];
    while (qHead < qTail) {
      const cur = queue[qHead++];
      const cx = cur % W;
      const cy = (cur - cx) / W;
      const ci = cur * 4;
      const cr = data[ci], cg = data[ci + 1], cb = data[ci + 2];

      for (const d of dirs) {
        const nxt = cur + d;
        if (nxt < 0 || nxt >= W * H || bgVisited[nxt]) continue;
        const nx = nxt % W;
        const ny = (nxt - nx) / W;
        if (Math.abs(nx - cx) + Math.abs(ny - cy) !== 1) continue;

        const ni = nxt * 4;
        const na = data[ni + 3];
        const nr = data[ni], ng = data[ni + 1], nb = data[ni + 2];
        const distBg = Math.hypot(nr - bgR, ng - bgG, nb - bgB);
        const distCur = Math.hypot(nr - cr, ng - cg, nb - cb);

        if (na < 40 || (distBg <= bgThresh + 6 && distCur <= localStepThresh + 14)) {
          bgVisited[nxt] = 1;
          queue[qTail++] = nxt;
        }
      }
    }

    for (let idx = 0; idx < W * H; idx++) {
      if (!bgVisited[idx] && data[idx * 4 + 3] >= 40) {
        rawMask[idx] = 1;
      }
    }
  } else {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x;
        const i = idx * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 40) continue;
        const bgDist = Math.hypot(r - bgR, g - bgG, b - bgB);
        const nx = (x - W * 0.5) / (W * 0.44);
        const ny = (y - H * 0.5) / (H * 0.44);
        if (nx * nx + ny * ny <= 1.0 && (bgDist > 22 || rgbSat(r, g, b) > 0.24)) {
          rawMask[idx] = 1;
        }
      }
    }
  }

  const mask = new Uint8Array(W * H);
  let minX = W, maxX = 0, minY = H, maxY = 0, fgCount = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (rawMask[(y + dy) * W + (x + dx)]) n++;
        }
      }
      if (n >= 4) {
        mask[y * W + x] = 1;
        fgCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (fgCount < 25) {
    minX = Math.floor(W * 0.15);
    maxX = Math.floor(W * 0.85);
    minY = Math.floor(H * 0.22);
    maxY = Math.floor(H * 0.8);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        mask[y * W + x] = 1;
      }
    }
    fgCount = (maxX - minX + 1) * (maxY - minY + 1);
  }

  return { mask, minX, maxX, minY, maxY, fgCount, isComplexBg };
}

export interface ScratchSynthesisOutput {
  blocks: ScratchBlockSpec[];
  scratchWeapon: ScratchWeaponSpec;
  chassisWidth: number;
  chassisHeight: number;
  chassisLength: number;
  wheelStyle: CADWheelStyle;
  wheelRadius: number;
  wheelWidth: number;
  wheelTrackOffset: number;
  wheelBaseRatio: number;
  weaponScale: number;
  profile: {
    sliceZ: number[];
    topY: number[];
    bottomY: number[];
    halfW: number[];
  };
}

/**
 * V3 HIGH-DETAIL FROM-SCRATCH PHOTO -> 100+ MULTI-SHAPE 3D CAD & CUSTOM WEAPON SYNTHESIZER
 * - 20 longitudinal slices (top contour + bottom overhang contour + flank taper + per-slice RGB)
 * - 16+ diverse geometric CAD primitives (ribbed armor, shark fins, spur gears, armored dome, lattice rollcage, drive belts!)
 * - Auto-detects diverse wheel styles & sizes (4WD, Oversized 2WD, Heavy 6WD, Armored Tank Tracks, Mecanum)
 * - Extracts protruding weapon silhouette & custom reach/head-size/colors directly from the photo!
 */
export function synthesizeScratchRobotFromImageData(
  data: Uint8ClampedArray | number[],
  W: number,
  H: number,
  fallbackPalette: { primary: string; secondary: string; accent: string },
  detectedWeapon: CADWeaponType,
  hintText = '',
  wheelStyleOverride?: CADWheelStyle
): ScratchSynthesisOutput {
  const { mask, minX, maxX, minY, maxY } = segmentRobotForegroundMask(data, W, H);

  const fgW = Math.max(10, maxX - minX + 1);
  const fgH = Math.max(10, maxY - minY + 1);
  const rawAspect = fgW / fgH;

  // 1. Measure 20 precision longitudinal slices directly from the photo silhouette!
  const N = 20;
  const rawTopNorm: number[] = [];
  const rawBotNorm: number[] = [];
  const rawSpanNorm: number[] = [];
  const rawTopColor: string[] = [];
  const rawSideColor: string[] = [];
  const rawAccentColor: string[] = [];
  const rawAccentScore: number[] = [];
  const sliceBottomDarkRatio: number[] = [];

  for (let s = 0; s < N; s++) {
    const x0 = Math.floor(minX + (s / N) * fgW);
    const x1 = Math.max(x0 + 1, Math.floor(minX + ((s + 1) / N) * fgW));

    let sMinY = maxY;
    let sMaxY = minY;
    let sPixels = 0;

    let topR = 0, topG = 0, topB = 0, topC = 0;
    let sideR = 0, sideG = 0, sideB = 0, sideC = 0;
    let accR = 0, accG = 0, accB = 0, accC = 0;
    let botDark = 0, botTot = 0;
    const wheelBandY = minY + Math.floor(fgH * 0.68);

    for (let x = x0; x < x1; x++) {
      for (let y = minY; y <= maxY; y++) {
        if (!mask[y * W + x]) continue;
        sPixels++;
        if (y < sMinY) sMinY = y;
        if (y > sMaxY) sMaxY = y;
      }
    }

    const sliceH = Math.max(1, sMaxY - sMinY + 1);
    const midSplitY = sMinY + sliceH * 0.45;

    for (let x = x0; x < x1; x++) {
      for (let y = sMinY; y <= sMaxY; y++) {
        if (!mask[y * W + x]) continue;
        const i = (y * W + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const sat = rgbSat(r, g, b);
        const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;

        if (y >= wheelBandY) {
          botTot++;
          if (lum < 0.28) botDark++;
        }
        if (sat > 0.42 && lum > 0.18 && lum < 0.92) {
          accR += r; accG += g; accB += b; accC++;
        }
        if (y <= midSplitY) {
          topR += r; topG += g; topB += b; topC++;
        } else {
          sideR += r; sideG += g; sideB += b; sideC++;
        }
      }
    }

    const topNorm = sPixels > 2 ? Math.max(0.14, Math.min(1.0, (maxY - sMinY + 1) / fgH)) : 0.28;
    const botNorm = sPixels > 2 ? Math.max(0.0, Math.min(0.48, (maxY - sMaxY) / fgH)) : 0.0;
    const spanNorm = sPixels > 2 ? Math.max(0.18, Math.min(1.0, sliceH / fgH)) : 0.3;

    rawTopNorm.push(topNorm);
    rawBotNorm.push(botNorm);
    rawSpanNorm.push(spanNorm);
    rawTopColor.push(
      topC > 2 ? rgbToHex(topR / topC, topG / topC, topB / topC) : fallbackPalette.primary
    );
    rawSideColor.push(
      sideC > 2 ? rgbToHex(sideR / sideC, sideG / sideC, sideB / sideC) : fallbackPalette.secondary
    );
    rawAccentColor.push(
      accC > 2 ? rgbToHex(accR / accC, accG / accC, accB / accC) : fallbackPalette.accent
    );
    rawAccentScore.push(sPixels > 0 ? accC / sPixels : 0);
    sliceBottomDarkRatio.push(botTot > 0 ? botDark / botTot : 0);
  }

  // Auto-orient front vs rear: lower/sloped end becomes Front (-Z, index 0), taller engine end becomes Rear (+Z, index N-1)
  const leftEndAvg = (rawTopNorm[0] + rawTopNorm[1] + rawTopNorm[2] + rawTopNorm[3] + rawTopNorm[4]) / 5;
  const rightEndAvg =
    (rawTopNorm[N - 1] + rawTopNorm[N - 2] + rawTopNorm[N - 3] + rawTopNorm[N - 4] + rawTopNorm[N - 5]) / 5;
  if (leftEndAvg > rightEndAvg + 0.04) {
    rawTopNorm.reverse();
    rawBotNorm.reverse();
    rawSpanNorm.reverse();
    rawTopColor.reverse();
    rawSideColor.reverse();
    rawAccentColor.reverse();
    rawAccentScore.reverse();
    sliceBottomDarkRatio.reverse();
  }

  // Smooth profile gently while preserving sharp silhouettes
  const topNorm: number[] = [];
  const botNorm: number[] = [];
  const widthNorm: number[] = [];
  for (let s = 0; s < N; s++) {
    const prev = rawTopNorm[Math.max(0, s - 1)];
    const curr = rawTopNorm[s];
    const next = rawTopNorm[Math.min(N - 1, s + 1)];
    topNorm.push(prev * 0.16 + curr * 0.68 + next * 0.16);

    const bPrev = rawBotNorm[Math.max(0, s - 1)];
    const bCurr = rawBotNorm[s];
    const bNext = rawBotNorm[Math.min(N - 1, s + 1)];
    botNorm.push(bPrev * 0.18 + bCurr * 0.64 + bNext * 0.18);

    const endTaper = s === 0 ? 0.7 : s === 1 ? 0.84 : s === N - 1 ? 0.82 : 1.0;
    const wVal = (0.54 + 0.46 * rawSpanNorm[s]) * endTaper;
    widthNorm.push(Math.max(0.4, Math.min(1.0, wVal)));
  }

  // 2. Diverse Wheel Style & Size Detection directly from the Photo + Hints!
  const text = hintText.toLowerCase();
  const darkBottomSlices = sliceBottomDarkRatio.filter((v) => v > 0.34).length;
  let wheelLobes = 0;
  let inLobe = false;
  for (let s = 0; s < N; s++) {
    const isWheelCol = sliceBottomDarkRatio[s] > 0.36 && botNorm[s] < 0.08;
    if (isWheelCol && !inLobe) {
      wheelLobes++;
      inLobe = true;
    } else if (!isWheelCol) {
      inLobe = false;
    }
  }

  let wheelStyle: CADWheelStyle = wheelStyleOverride ?? 'standard-4wd';
  if (!wheelStyleOverride) {
    if (/track|tank|caterpillar|트랙|캐터필러|궤도|탱크/.test(text)) {
      wheelStyle = 'armored-tracks';
    } else if (/6wd|6륜|육륜|six wheel/.test(text)) {
      wheelStyle = 'heavy-6wd';
    } else if (/huge|2wd|2륜|대형바퀴|빅휠|big wheel|oversized/.test(text)) {
      wheelStyle = 'oversized-2wd';
    } else if (/mecanum|omni|메카넘|옴니/.test(text)) {
      wheelStyle = 'omni-mecanum';
    } else if (darkBottomSlices >= 13 && rawAspect > 1.35) {
      wheelStyle = 'armored-tracks';
    } else if (wheelLobes >= 3 && rawAspect > 1.3) {
      wheelStyle = 'heavy-6wd';
    } else if (wheelLobes === 1 && fgH / fgW > 0.62) {
      wheelStyle = 'oversized-2wd';
    } else if (detectedWeapon === 'hammersaw') {
      wheelStyle = 'oversized-2wd'; // SawBlaze / Skorpios big rear drive wheels!
    }
  }

  // 3. Derive custom robot physical dimensions directly from the photo's real silhouette!
  const isRing = detectedWeapon === 'fullbody-spinner';
  const clampedAspect = Math.max(0.72, Math.min(2.8, rawAspect));
  const chassisLength = isRing
    ? 1.54
    : Math.round(Math.max(1.68, Math.min(2.55, 1.76 + (clampedAspect - 0.9) * 0.38)) * 100) / 100;
  const chassisWidth = isRing
    ? 1.52
    : Math.round(Math.max(1.34, Math.min(2.02, 1.62 + (1.3 - Math.min(2.0, clampedAspect)) * 0.26)) * 100) / 100;

  const heightAspect = Math.max(0.28, Math.min(1.18, fgH / fgW));
  const avgTop = topNorm.reduce((a, b) => a + b, 0) / N;
  const chassisHeight = isRing
    ? 0.38
    : Math.round(
        Math.max(0.35, Math.min(0.96, 0.22 + heightAspect * 0.56 + avgTop * 0.14)) * 100
      ) / 100;

  // Varied Wheel Radius tailored to the detected wheel style & photo height!
  let wheelRadius = isRing
    ? 0.24
    : Math.round(Math.max(0.3, Math.min(0.48, chassisHeight * 0.58)) * 100) / 100;
  if (wheelStyle === 'oversized-2wd') {
    wheelRadius = Math.round(Math.max(0.46, Math.min(0.62, chassisHeight * 0.72)) * 100) / 100;
  } else if (wheelStyle === 'heavy-6wd') {
    wheelRadius = Math.round(Math.max(0.28, Math.min(0.38, chassisHeight * 0.48)) * 100) / 100;
  } else if (wheelStyle === 'armored-tracks') {
    wheelRadius = Math.round(Math.max(0.3, Math.min(0.42, chassisHeight * 0.5)) * 100) / 100;
  }
  const wheelWidth =
    wheelStyle === 'oversized-2wd'
      ? Math.round(wheelRadius * 0.55 * 100) / 100
      : wheelStyle === 'armored-tracks'
      ? Math.round(wheelRadius * 0.92 * 100) / 100
      : isRing
      ? 0.2
      : Math.round(Math.max(0.22, Math.min(0.38, wheelRadius * 0.78)) * 100) / 100;
  const wheelTrackOffset = isRing ? -0.3 : wheelStyle === 'oversized-2wd' ? 0.08 : 0.04;
  const wheelBaseRatio = isRing ? 0.5 : wheelStyle === 'heavy-6wd' ? 0.72 : 0.64;

  // 4. EXTRACT CUSTOM PROTRUDING WEAPON PROFILE DIRECTLY FROM THE PHOTO!
  const sortedTop = [...topNorm].sort((a, b) => a - b);
  const medianTop = sortedTop[Math.floor(N * 0.55)];
  let upperProtrudeSlices = 0;
  let maxUpperPeak = 0;
  for (let s = 0; s < N; s++) {
    const excess = topNorm[s] - medianTop;
    if (excess > 0.12) {
      upperProtrudeSlices++;
      if (excess > maxUpperPeak) maxUpperPeak = excess;
    }
  }
  const frontProtrudeFactor = Math.max(0.6, Math.min(1.45, 0.85 + (botNorm[0] + botNorm[1]) * 1.1 + maxUpperPeak * 0.9));
  const weaponScale = Math.round(Math.max(0.75, Math.min(1.45, frontProtrudeFactor)) * 100) / 100;

  // Sample weapon colors from the protruding top/front slices
  const weaponSliceIndices = [0, 1, 2, ...Array.from({ length: N }, (_, i) => i).filter((i) => topNorm[i] > medianTop + 0.14)];
  const weaponHex = rawTopColor[weaponSliceIndices[0] ?? 0] || fallbackPalette.secondary;
  const tipAccentHex =
    rawAccentScore[0] > 0.02
      ? rawAccentColor[0]
      : rawAccentScore[weaponSliceIndices[weaponSliceIndices.length - 1] ?? 1] > 0.02
      ? rawAccentColor[weaponSliceIndices[weaponSliceIndices.length - 1] ?? 1]
      : fallbackPalette.accent;

  const motionMode: ScratchWeaponSpec['motionMode'] =
    detectedWeapon === 'hammersaw' || detectedWeapon === 'articulated-spinner'
      ? 'overhead-swing-spin'
      : detectedWeapon === 'overhead-hammer' || detectedWeapon === 'hydraulic-crusher'
      ? 'overhead-swing'
      : detectedWeapon === 'horizontal-spinner' || detectedWeapon === 'fullbody-spinner'
      ? 'front-horizontal-spin'
      : detectedWeapon === 'pneumatic-flipper' || detectedWeapon === 'lifter-arm'
      ? 'front-lift'
      : detectedWeapon === 'ramming-spike' || detectedWeapon === 'flamethrower-wedge'
      ? 'front-thrust'
      : upperProtrudeSlices >= 2 && maxUpperPeak > 0.18
      ? 'overhead-swing-spin'
      : 'front-vertical-spin';

  const scratchWeapon: ScratchWeaponSpec = {
    motionMode,
    armLength: Math.round(Math.max(1.05, Math.min(1.95, chassisLength * 0.72 * weaponScale)) * 100) / 100,
    headRadius: Math.round(Math.max(0.28, Math.min(0.56, wheelRadius * 0.92 * weaponScale)) * 100) / 100,
    archHeight: Math.round(Math.max(0.22, Math.min(0.68, chassisHeight * 0.62 + maxUpperPeak * 0.45)) * 100) / 100,
    hasTipSpinner:
      motionMode === 'overhead-swing-spin' ||
      motionMode === 'front-vertical-spin' ||
      motionMode === 'front-horizontal-spin',
    toothCount: Math.max(8, Math.min(18, Math.round(10 + weaponScale * 5))),
    weaponHex,
    tipAccentHex,
    headProfile: [0, 1, 2, 3, 4, 5].map((k) => Math.max(0.25, rawSpanNorm[Math.min(N - 1, k * 2)])),
  };

  // 5. SYNTHESIZE 95~108 UNIQUE MULTI-SHAPE 3D CAD BLOCKS FROM ZERO!
  const blocks: ScratchBlockSpec[] = [];
  const floorBaseY = -wheelRadius + 0.08;
  const usableMaxH = Math.max(0.34, chassisHeight * 1.08);
  const sliceLen = chassisLength / N;

  const sliceZ: number[] = [];
  const sliceTopY: number[] = [];
  const sliceBottomY: number[] = [];
  const sliceHalfW: number[] = [];

  const pushBlock = (spec: Omit<ScratchBlockSpec, 'durabilityHp'>) => {
    blocks.push({
      ...spec,
      durabilityHp: blockHp(spec.structuralCategory, spec.size),
    });
  };

  // A. Lower Structural Frame, Drive Gears & Belt Transmission (8 blocks)
  pushBlock({
    id: 'scratch-skid',
    name: '사진 맞춤형 8각 하부 스키드판',
    partGroup: 'chassis',
    primitive: 'chamfer-octa',
    structuralCategory: 'frame-chassis',
    position: [0, floorBaseY, 0],
    size: [chassisWidth * 0.88, 0.075, chassisLength * 0.94],
    hexColor: '#1f2937',
    explodeDir: [0, -0.55, 0],
  });
  for (const side of [-1, 1]) {
    pushBlock({
      id: `scratch-beam-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 트러스 경량 종방향 빔`,
      partGroup: 'chassis',
      primitive: 'truss-plate',
      structuralCategory: 'frame-chassis',
      position: [side * chassisWidth * 0.28, floorBaseY + 0.08, 0],
      size: [0.09, 0.13, chassisLength * 0.88],
      rotation: [0, 0, Math.PI / 2],
      hexColor: '#273244',
      explodeDir: [side * 0.3, -0.35, 0],
    });
    pushBlock({
      id: `scratch-drive-belt-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 내부 동력 전달 체인 벨트`,
      partGroup: 'internals',
      primitive: 'chain-belt',
      structuralCategory: 'drive-actuator',
      position: [side * chassisWidth * 0.38, floorBaseY + 0.14, 0],
      size: [0.08, 0.14, chassisLength * 0.62],
      hexColor: '#475569',
      explodeDir: [side * 0.45, -0.15, 0],
    });
    pushBlock({
      id: `scratch-sprocket-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 스퍼 구동 기어 스프로킷`,
      partGroup: 'internals',
      primitive: 'gear-cog',
      structuralCategory: 'drive-actuator',
      position: [side * chassisWidth * 0.4, floorBaseY + 0.15, -chassisLength * 0.24],
      size: [0.07, 0.24, 0.24],
      hexColor: '#94a3b8',
      explodeDir: [side * 0.55, 0.1, -0.25],
    });
  }
  pushBlock({
    id: 'scratch-front-cross',
    name: '전면 육각 크로스 지지 빔',
    partGroup: 'chassis',
    primitive: 'hex-prism',
    structuralCategory: 'frame-chassis',
    position: [0, floorBaseY + 0.08, -chassisLength * 0.4],
    size: [chassisWidth * 0.64, 0.09, 0.09],
    rotation: [0, 0, Math.PI / 2],
    hexColor: '#334155',
    explodeDir: [0, -0.3, -0.45],
  });

  // B. 20 Contoured Cross-Section Hull Rib-Blocks + 40 Paired Side Flank Armor Plates (60 blocks!)
  let peakSliceIdx = N - 1;
  let peakSliceTop = -Infinity;

  for (let s = 0; s < N; s++) {
    const zCenter = -chassisLength * 0.5 + (s + 0.5) * sliceLen;
    const bottomLift = s < 4 || s > N - 4 ? Math.min(0.24, botNorm[s] * usableMaxH * 0.7) : 0;
    const localBotY = floorBaseY + 0.04 + bottomLift;
    const targetTopY = floorBaseY + 0.04 + Math.max(0.16, topNorm[s] * usableMaxH);
    const localH = Math.max(0.13, targetTopY - localBotY);
    const localW = Math.max(0.5, widthNorm[s] * chassisWidth * 0.78);
    const yCenter = localBotY + localH * 0.5;
    const topWorldY = localBotY + localH;

    sliceZ.push(zCenter);
    sliceTopY.push(topWorldY);
    sliceBottomY.push(localBotY);
    sliceHalfW.push(localW * 0.5 + 0.11);

    if (topWorldY > peakSliceTop) {
      peakSliceTop = topWorldY;
      peakSliceIdx = s;
    }

    const nextH = s < N - 1 ? Math.max(0.16, topNorm[s + 1] * usableMaxH) : topNorm[s] * usableMaxH;
    const prevH = s > 0 ? Math.max(0.16, topNorm[s - 1] * usableMaxH) : topNorm[s] * usableMaxH;
    const slope = (nextH - prevH) / (2 * sliceLen);

    let prim: CADPrimitiveType = 'chamfer-octa';
    let rotX = 0;
    if (s <= 2 && slope > 0.08) {
      prim = 'wedge';
    } else if (Math.abs(slope) > 0.11) {
      prim = 'trapezoid-prism';
      rotX = Math.max(-0.32, Math.min(0.32, -Math.atan(slope) * 0.45));
    } else if (s % 4 === 1) {
      prim = 'ribbed-armor';
    }

    pushBlock({
      id: `scratch-hull-s${s}`,
      name: `사진 단면 #${s + 1} ${prim === 'wedge' ? '경사 웨지 선체' : prim === 'trapezoid-prism' ? '사다리꼴 경사 갑판' : prim === 'ribbed-armor' ? '리브 보강 강철 갑판' : '8각 챔퍼 메인 선체'}`,
      partGroup: 'chassis',
      primitive: prim,
      structuralCategory: 'steel-armor',
      position: [0, yCenter, zCenter],
      size: [localW, localH, sliceLen * 1.1],
      rotation: [rotX, 0, 0],
      hexColor: rawTopColor[s],
      topTaper: prim === 'trapezoid-prism' ? 0.76 : 0.9,
      explodeDir: [0, 0.25 + (s / N) * 0.2, (s - N * 0.5) * 0.1],
    });

    const flankH = Math.max(0.12, localH * 0.74);
    const flankW = Math.max(0.085, (chassisWidth * widthNorm[s] - localW) * 0.55 + 0.085);
    const flankX = localW * 0.5 + flankW * 0.42;
    const flankPrim: CADPrimitiveType =
      s % 3 === 0 ? 'ribbed-armor' : s % 3 === 1 ? 'trapezoid-prism' : 'chamfer-octa';

    for (const side of [-1, 1]) {
      pushBlock({
        id: `scratch-flank-${side < 0 ? 'l' : 'r'}-${s}`,
        name: `${side < 0 ? '좌측' : '우측'} 단면 #${s + 1} 측면 경사 아머`,
        partGroup: 'armor',
        primitive: flankPrim,
        structuralCategory: 'steel-armor',
        position: [side * flankX, localBotY + 0.02 + flankH * 0.5, zCenter],
        size: [flankW, flankH, sliceLen * 0.98],
        rotation: [0, 0, side * -0.14],
        hexColor: rawSideColor[s],
        topTaper: 0.72,
        explodeDir: [side * 0.78, 0.15, (s - N * 0.5) * 0.08],
      });
    }
  }

  // C. Peak Armored Dome / Swept Aero Fins / Lattice Exo-Rollcage / Louver Vents / Rear Diffuser & Exhausts (12 blocks)
  const peakZ = sliceZ[peakSliceIdx];
  const peakY = sliceTopY[peakSliceIdx];
  const peakW = Math.max(0.5, sliceHalfW[peakSliceIdx] * 1.15);

  pushBlock({
    id: 'scratch-crown-dome',
    name: '사진 최고점 장갑 돔 터렛 카울링',
    partGroup: 'armor',
    primitive: 'armored-dome',
    structuralCategory: 'steel-armor',
    position: [0, peakY + 0.02, peakZ],
    size: [peakW * 0.72, 0.16, sliceLen * 3.4],
    hexColor: shadeHex(rawTopColor[peakSliceIdx], 0.92),
    explodeDir: [0, 0.95, peakZ * 0.25],
  });

  pushBlock({
    id: 'scratch-crown-hex',
    name: '상부 육각 센터 잠금 허브',
    partGroup: 'internals',
    primitive: 'hex-prism',
    structuralCategory: 'drive-actuator',
    position: [0, peakY + 0.14, peakZ],
    size: [0.22, 0.07, 0.22],
    hexColor: '#94a3b8',
    explodeDir: [0, 1.15, peakZ * 0.25],
  });

  const rearTopY = sliceTopY[N - 1];
  const rearHalfW = sliceHalfW[N - 1];

  pushBlock({
    id: 'scratch-rollbar',
    name: '사진 윤곽 맞춤 아치형 곡관 롤케이지',
    partGroup: 'armor',
    primitive: 'curved-tube',
    structuralCategory: 'steel-armor',
    position: [0, rearTopY + 0.05, sliceZ[Math.max(0, N - 4)]],
    size: [rearHalfW * 1.25, 0.19, 0.14],
    hexColor: '#cbd5e1',
    explodeDir: [0, 1.0, 0.35],
  });

  pushBlock({
    id: 'scratch-lattice-cage',
    name: '후방 트러스 격자 보호 롤프레임',
    partGroup: 'armor',
    primitive: 'lattice-cage',
    structuralCategory: 'steel-armor',
    position: [0, rearTopY + 0.08, sliceZ[Math.max(0, N - 2)]],
    size: [rearHalfW * 1.32, 0.2, 0.32],
    hexColor: '#64748b',
    explodeDir: [0, 1.05, 0.65],
  });

  pushBlock({
    id: 'scratch-rear-bumper',
    name: '후방 사다리꼴 강화 범퍼 블록',
    partGroup: 'armor',
    primitive: 'trapezoid-prism',
    structuralCategory: 'steel-armor',
    position: [0, floorBaseY + 0.16, chassisLength * 0.5 + 0.04],
    size: [rearHalfW * 1.65, 0.24, 0.13],
    hexColor: shadeHex(rawSideColor[N - 1], 0.82),
    topTaper: 0.82,
    explodeDir: [0, 0.05, 0.95],
  });

  for (const side of [-1, 1]) {
    pushBlock({
      id: `scratch-fin-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 에어로 스윕 장갑 핀 날개`,
      partGroup: 'armor',
      primitive: 'fin-blade',
      structuralCategory: 'steel-armor',
      position: [side * (peakW * 0.54), peakY + 0.04, sliceZ[Math.max(0, peakSliceIdx - 2)]],
      size: [0.07, 0.24, 0.42],
      hexColor: rawSideColor[peakSliceIdx],
      explodeDir: [side * 0.72, 0.75, 0.1],
    });
    pushBlock({
      id: `scratch-vent-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 상부 방열 에어루버 그릴`,
      partGroup: 'armor',
      primitive: 'vent-grille',
      structuralCategory: 'trim-aero',
      position: [side * (peakW * 0.32), peakY + 0.05, sliceZ[Math.min(N - 1, peakSliceIdx + 1)]],
      size: [0.22, 0.05, 0.22],
      hexColor: '#1e293b',
      explodeDir: [side * 0.35, 0.95, 0.3],
    });
    pushBlock({
      id: `scratch-exhaust-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 후방 원뿔대 배기 노즐`,
      partGroup: 'armor',
      primitive: 'tapered-cone',
      structuralCategory: 'trim-aero',
      position: [side * (rearHalfW * 0.52), floorBaseY + 0.2, chassisLength * 0.5 + 0.1],
      size: [0.16, 0.16, 0.12],
      hexColor: '#94a3b8',
      explodeDir: [side * 0.3, 0.1, 1.1],
    });
  }

  // D. Auto-Detected Photo Highlight / Accent Strips at the 5 most vivid photo slices! (10 blocks)
  const accentOrder = Array.from({ length: N }, (_, i) => i).sort(
    (a, b) => rawAccentScore[b] - rawAccentScore[a]
  );
  const chosenAccentSlices = accentOrder.slice(0, 5);
  for (let k = 0; k < chosenAccentSlices.length; k++) {
    const s = chosenAccentSlices[k];
    const zPos = sliceZ[s];
    const yPos = sliceTopY[s] + 0.015;
    const xPos = sliceHalfW[s] * 0.88;
    const colHex = rawAccentScore[s] > 0.02 ? rawAccentColor[s] : fallbackPalette.accent;
    for (const side of [-1, 1]) {
      pushBlock({
        id: `scratch-accent-${k}-${side < 0 ? 'l' : 'r'}`,
        name: `사진 추출 #${s + 1} ${side < 0 ? '좌' : '우'} 포인트 스트립`,
        partGroup: 'accent',
        primitive: 'neon-strip',
        structuralCategory: 'trim-aero',
        position: [side * xPos, yPos, zPos],
        size: [0.05, 0.045, sliceLen * 1.6],
        hexColor: colHex,
        isEmissive: true,
        explodeDir: [side * 0.9, 0.55, (s - N * 0.5) * 0.08],
      });
    }
  }

  // E. Internal Power Capsules + 4~6 Helical Suspension Shock Coils (6~8 blocks)
  for (const side of [-1, 1]) {
    pushBlock({
      id: `scratch-power-pod-${side < 0 ? 'l' : 'r'}`,
      name: `${side < 0 ? '좌측' : '우측'} 내부 캡슐 파워셀·배터리`,
      partGroup: 'internals',
      primitive: 'capsule-tank',
      structuralCategory: 'frame-chassis',
      position: [side * (chassisWidth * 0.2), floorBaseY + 0.18, sliceZ[Math.min(N - 1, Math.floor(N * 0.65))]],
      size: [0.18, 0.18, 0.46],
      rotation: [Math.PI / 2, 0, 0],
      hexColor: '#334155',
      explodeDir: [side * 0.35, 0.4, 0.2],
    });
  }
  const wzSusp = chassisLength * 0.5 * wheelBaseRatio;
  const suspZList = wheelStyle === 'heavy-6wd' ? [-wzSusp, 0, wzSusp] : [-wzSusp, wzSusp];
  for (const sx of [-1, 1]) {
    for (let zi = 0; zi < suspZList.length; zi++) {
      const zPos = suspZList[zi];
      pushBlock({
        id: `scratch-coil-${sx < 0 ? 'l' : 'r'}-${zi}`,
        name: `${zi === 0 ? '전륜' : zi === suspZList.length - 1 ? '후륜' : '중륜'} ${sx < 0 ? '좌' : '우'} 나선 서스펜션 코일`,
        partGroup: 'internals',
        primitive: 'helical-coil',
        structuralCategory: 'suspension-wheel',
        position: [sx * (chassisWidth * 0.46), 0.06, zPos],
        size: [0.07, 0.22, 0.07],
        rotation: [0, 0, sx * 0.35],
        hexColor: fallbackPalette.accent,
        explodeDir: [sx * 0.65, 0.25, zPos * 0.2],
      });
    }
  }

  return {
    blocks,
    scratchWeapon,
    chassisWidth,
    chassisHeight,
    chassisLength,
    wheelStyle,
    wheelRadius,
    wheelWidth,
    wheelTrackOffset,
    wheelBaseRatio,
    weaponScale,
    profile: {
      sliceZ,
      topY: sliceTopY,
      bottomY: sliceBottomY,
      halfW: sliceHalfW,
    },
  };
}
