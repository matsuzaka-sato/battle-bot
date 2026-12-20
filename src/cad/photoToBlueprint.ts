import {
  BlueprintShapeSpec,
  CADChassisStyle,
  CADPrimitiveType,
  CADWeaponType,
  MATERIAL_CATEGORY_SPECS,
  MaterialAnalysisProfile,
  RobotCADBlueprint,
  StructuralCategory,
  SurfaceFinish,
} from './types';
import {
  segmentRobotForegroundMask,
} from './photoScratchSynthesizer';
import { requestPureVisionBlueprint } from './localVisionClient';
import {
  parseVisionCADJson,
  VisionAIConfig,
  VisionFreeformResult,
} from './visionAiAnalyzer';
import upgradedPresetsRaw from './upgradedPresets.json';

export function classifyStructuralCategory(
  id: string,
  partGroup: BlueprintShapeSpec['partGroup'],
  primitive: CADPrimitiveType
): StructuralCategory {
  if (
    partGroup === 'wheel' ||
    primitive === 'helical-coil' ||
    id.includes('axle') ||
    id.includes('susp-') ||
    id.includes('shock') ||
    id.includes('coil')
  ) {
    return 'suspension-wheel';
  }
  if (
    partGroup === 'weapon' ||
    primitive === 'piston' ||
    primitive === 'blade' ||
    primitive === 'drum-tooth' ||
    primitive === 'gear-cog' ||
    primitive === 'chain-belt' ||
    id.includes('hinge') ||
    id.includes('valve') ||
    id.includes('bearing') ||
    id.includes('spindle') ||
    id.includes('chain') ||
    id.includes('roller') ||
    id.includes('turret') ||
    id.includes('hose')
  ) {
    return 'drive-actuator';
  }
  if (
    primitive === 'neon-strip' ||
    primitive === 'vent-grille' ||
    primitive === 'tapered-cone' ||
    id.includes('neon') ||
    id.includes('exhaust') ||
    id.includes('nozzle') ||
    id.includes('thruster') ||
    id.includes('energy-ring') ||
    id.includes('stripe')
  ) {
    return 'trim-aero';
  }
  if (
    partGroup === 'internals' ||
    primitive === 'capsule-tank' ||
    id.includes('skid') ||
    id.includes('frame-rail') ||
    id.includes('crossbeam') ||
    id.includes('core') ||
    id.includes('engine-bay') ||
    id.includes('battery') ||
    id.includes('motor') ||
    id.includes('tank')
  ) {
    return 'frame-chassis';
  }
  return 'steel-armor';
}

export function computeBlockDurabilityHp(
  category: StructuralCategory,
  size: [number, number, number],
  partGroup?: BlueprintShapeSpec['partGroup']
): number {
  const spec = MATERIAL_CATEGORY_SPECS[category];
  const vol = Math.max(0.002, size[0] * size[1] * size[2]);
  const sizeFactor = Math.max(0.75, Math.min(1.4, 0.8 + Math.cbrt(vol) * 0.65));
  // Balanced 10x weapon durability + reinforced combat wheels so ramming/wall grazing never snaps wheels!
  const groupMultiplier =
    partGroup === 'weapon' ? 2.0 : partGroup === 'wheel' ? 1.45 : 1.0;
  return Math.round(spec.baseHp * sizeFactor * groupMultiplier);
}

export const PRIMITIVE_LABELS: Record<CADPrimitiveType, string> = {
  'extrude-polygon': '자유다각압출',
  'tube-path': '자유3D곡관',
  'toothed-disc': '자유톱날원반',
  'extruded-prism': '다각압출',
  'chamfer-octa': '8각챔퍼',
  'trapezoid-prism': '사다리꼴',
  'hex-prism': '육각기둥',
  'truss-plate': '삼각트러스',
  'curved-tube': '곡관튜브',
  'helical-coil': '나선코일',
  'capsule-tank': '캡슐탱크',
  'tapered-cone': '원뿔노즐',
  'torus-ring': '토러스링',
  'bevel-box': '베벨판재',
  wedge: '경사웨지',
  cylinder: '원통축',
  piston: '2단유압',
  blade: '챔퍼날',
  'drum-tooth': '후크이빨',
  'neon-strip': '광파이프',
  'vent-grille': '에어루버',
  'fin-blade': '에어로핀',
  'gear-cog': '스퍼기어',
  'ribbed-armor': '리브장갑',
  'armored-dome': '장갑돔',
  'lattice-cage': '격자케이지',
  'chain-belt': '구동벨트',
};

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [c(r), c(g), c(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function rgbSat(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  return mx === 0 ? 0 : (mx - mn) / mx;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Never set crossOrigin on data: or blob: URLs (can cause browser decode failures on local uploads)
    if (url.startsWith('http://') || url.startsWith('https://')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function shadeHex(hex: string, factor: number): string {
  const m = hex.replace('#', '');
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  return rgbToHex(r * factor, g * factor, b * factor);
}

export interface CVPhotoAnalysisResult {
  primary: string;
  secondary: string;
  accent: string;
  accentIsEmissive: boolean;
  finish: SurfaceFinish;
  detectedWeapon: CADWeaponType;
  detectedStyle: CADChassisStyle;
  hasFrontWedge: boolean;
  hasGroundForks: boolean;
  aspect: number;
  fillRatio: number;
  lumStd: number;
  confidenceNote: string;
}

/**
 * V2 Computer-Vision Photo Analyzer (runs in browser Canvas or Node.js tests):
 * - Uses Perimeter Flood-Fill Foreground Segmentation (keeps white/silver armor panels intact!)
 * - Clusters 12-hue + achromatic histograms to extract true Primary, Secondary & Vivid Accent colors
 * - Extracts 14 geometric & color CV features (aspect, fill, symmetry, slope, top beak/tower shape,
 *   front overhang gap, multi-prong fork transitions, flame-jet hue ratio) + 50+ KO/EN hints
 *   to recognize ALL 11 articulated BattleBot weapon archetypes!
 */
export function classifyRobotFromImageData(
  data: Uint8ClampedArray | number[],
  W: number,
  H: number,
  hintText = ''
): CVPhotoAnalysisResult {
  const { mask, minX, maxX, minY, maxY, fgCount } = segmentRobotForegroundMask(data, W, H);

  let lumSum = 0;
  let lumSqSum = 0;
  let flamePixelCount = 0;

  // 12 hue bins (30 deg each) + 3 achromatic bins (dark/mid/bright) for true color clustering!
  const hueBins = Array.from({ length: 12 }, () => ({ r: 0, g: 0, b: 0, count: 0, satSum: 0, lumSum: 0 }));
  const achroDark = { r: 0, g: 0, b: 0, count: 0 };
  const achroMid = { r: 0, g: 0, b: 0, count: 0 };
  const achroBright = { r: 0, g: 0, b: 0, count: 0 };
  const vividPixels: { r: number; g: number; b: number; h: number; weight: number }[] = [];

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      const i = idx * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];

      const [hue, sat, lum] = rgbToHsl(r, g, b);
      lumSum += lum;
      lumSqSum += lum * lum;

      // Fiery orange/yellow/bright-red plasma flame signature
      if ((hue <= 48 || hue >= 352) && sat > 0.72 && lum > 0.48 && lum < 0.88 && r > 210 && g > 70) {
        flamePixelCount++;
      }

      if (sat > 0.28 && lum > 0.12 && lum < 0.88) {
        const bin = hueBins[Math.floor(hue / 30) % 12];
        bin.r += r; bin.g += g; bin.b += b; bin.count++;
        bin.satSum += sat; bin.lumSum += lum;
        if (sat > 0.44 && lum > 0.2 && lum < 0.88) {
          vividPixels.push({ r, g, b, h: hue, weight: sat * (0.6 + lum) });
        }
      } else if (lum < 0.28) {
        achroDark.r += r; achroDark.g += g; achroDark.b += b; achroDark.count++;
      } else if (lum < 0.68) {
        achroMid.r += r; achroMid.g += g; achroMid.b += b; achroMid.count++;
      } else {
        achroBright.r += r; achroBright.g += g; achroBright.b += b; achroBright.count++;
      }
    }
  }

  const fgW = Math.max(1, maxX - minX + 1);
  const fgH = Math.max(1, maxY - minY + 1);
  const aspect = fgW / fgH;
  const fillRatio = fgCount / (fgW * fgH);
  const meanLum = lumSum / Math.max(1, fgCount);
  const lumStd = Math.sqrt(Math.max(0, lumSqSum / Math.max(1, fgCount) - meanLum * meanLum));
  const flameRatio = flamePixelCount / Math.max(1, fgCount);

  // 3. True Multi-Hue Primary / Secondary / Accent Color Extraction!
  const sortedHues = hueBins
    .map((b, idx) => ({ ...b, idx, hueDeg: idx * 30 + 15 }))
    .sort((a, b) => b.count - a.count);

  const topHue = sortedHues[0];
  const dominantHueRatio = topHue.count / fgCount;
  const darkRatio = achroDark.count / fgCount;
  const midRatio = achroMid.count / fgCount;

  let finish: SurfaceFinish = 'brushed-gunmetal';
  let primary = '#525c6b';
  let primaryHueDeg = -1;

  if (dominantHueRatio >= 0.16) {
    // Distinct painted/colored robot armor (Red, Blue, Yellow, Green, Purple, Orange, etc.!)
    finish = 'metallic-paint';
    primary = rgbToHex(topHue.r / topHue.count, topHue.g / topHue.count, topHue.b / topHue.count);
    primaryHueDeg = topHue.hueDeg;
  } else if (darkRatio >= 0.42 && meanLum < 0.32) {
    finish = 'matte-titanium';
    primary =
      achroDark.count > 10
        ? rgbToHex(
            Math.max(26, Math.min(62, achroDark.r / achroDark.count)),
            Math.max(28, Math.min(64, achroDark.g / achroDark.count)),
            Math.max(32, Math.min(70, achroDark.b / achroDark.count))
          )
        : '#232830';
  } else if (achroBright.count / fgCount > 0.38 && meanLum > 0.62) {
    finish = 'brushed-gunmetal';
    primary = '#b8c2cf';
  } else {
    finish = 'brushed-gunmetal';
    primary =
      achroMid.count > 10
        ? rgbToHex(
            Math.max(68, Math.min(155, achroMid.r / achroMid.count)),
            Math.max(72, Math.min(160, achroMid.g / achroMid.count)),
            Math.max(78, Math.min(168, achroMid.b / achroMid.count))
          )
        : '#56606e';
  }

  // Secondary armor tone: complementary darker/lighter metal or second hue cluster
  const secondHue = sortedHues[1];
  let secondary =
    meanLum < 0.32 ? shadeHex(primary, 1.32) : shadeHex(primary, 0.78);
  if (secondHue && secondHue.count > fgCount * 0.12 && dominantHueRatio < 0.45) {
    secondary = rgbToHex(
      secondHue.r / secondHue.count,
      secondHue.g / secondHue.count,
      secondHue.b / secondHue.count
    );
  }

  // Vivid accent: pick highest-weight vivid color DISTINCT from primary hue!
  let accent = '#06e6f5';
  let accentIsEmissive = finish !== 'metallic-paint';
  if (vividPixels.length >= 6) {
    const distinctVivid =
      primaryHueDeg >= 0
        ? vividPixels.filter((p) => {
            const dh = Math.abs(p.h - primaryHueDeg);
            return Math.min(dh, 360 - dh) > 38;
          })
        : vividPixels;
    const pool = distinctVivid.length >= 5 ? distinctVivid : vividPixels;
    pool.sort((a, b) => b.weight - a.weight);
    const take = Math.max(4, Math.floor(pool.length * 0.22));
    let ar = 0, ag = 0, ab = 0;
    for (let k = 0; k < take; k++) {
      ar += pool[k].r;
      ag += pool[k].g;
      ab += pool[k].b;
    }
    accent = rgbToHex(ar / take, ag / take, ab / take);
    const [, aSat, aLum] = rgbToHsl(ar / take, ag / take, ab / take);
    accentIsEmissive = aSat > 0.65 && aLum > 0.46;
  } else if (primaryHueDeg >= 0) {
    // Complementary accent if monochrome painted bot
    accent = primaryHueDeg > 180 && primaryHueDeg < 260 ? '#facc15' : '#06e6f5';
  }

  // 4. Real Geometric Silhouette Feature Extraction!
  // a) Top 26% band width ratio (detects protruding overhead hammer OR tall vertical saw disc!)
  const topBandEndY = minY + Math.floor(fgH * 0.26);
  let topMinX = W, topMaxX = 0, topPixels = 0;
  let topCenterPixels = 0;
  for (let y = minY; y <= topBandEndY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (mask[y * W + x]) {
        topPixels++;
        if (x < topMinX) topMinX = x;
        if (x > topMaxX) topMaxX = x;
        if (Math.abs(x - (minX + fgW * 0.5)) < fgW * 0.22) topCenterPixels++;
      }
    }
  }
  const topSpanRatio = topPixels > 4 ? (topMaxX - topMinX + 1) / fgW : 1.0;
  const topCenterRatio = topPixels > 4 ? topCenterPixels / topPixels : 0;

  // b) Left-Right Horizontal Symmetry Score (360° Ring Spinners & Symmetric Drums score high!)
  let symMatch = 0;
  let symTotal = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= minX + Math.floor(fgW / 2); x++) {
      const mx = maxX - (x - minX);
      const a = mask[y * W + x];
      const b = mask[y * W + mx];
      if (a || b) {
        symTotal++;
        if (a && b) symMatch++;
      }
    }
  }
  const lrSymmetry = symTotal > 0 ? symMatch / symTotal : 0.5;

  // c) Diagonal Slope Difference (left half average top Y vs right half average top Y -> Wedge/Flipper!)
  let leftTopSum = 0, leftTopCnt = 0;
  let rightTopSum = 0, rightTopCnt = 0;
  const midX = minX + fgW * 0.5;
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      if (mask[y * W + x]) {
        const normY = (y - minY) / fgH;
        if (x < midX) { leftTopSum += normY; leftTopCnt++; }
        else { rightTopSum += normY; rightTopCnt++; }
        break;
      }
    }
  }
  const slopeDiff =
    leftTopCnt > 0 && rightTopCnt > 0
      ? Math.abs(leftTopSum / leftTopCnt - rightTopSum / rightTopCnt)
      : 0;

  // d) Bottom-half width vs Top-half width (low wide spinners & wedges are bottom-heavy!)
  let botPixels = 0;
  const midY = minY + Math.floor(fgH * 0.5);
  for (let y = midY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (mask[y * W + x]) botPixels++;
    }
  }
  const bottomHeavyRatio = botPixels / fgCount;

  // e) Front-End Overhang Gap & Multi-Prong / Spike Detection (for Lifter Fork, Crusher Jaw & Ramming Spike!)
  const frontBandEndX = minX + Math.max(2, Math.floor(fgW * 0.22));
  let frontGapCols = 0;
  let frontMultiProngCols = 0;
  let frontThinCenterSpikeCols = 0;
  let frontColsChecked = 0;
  for (let x = minX; x <= frontBandEndX; x++) {
    let transitions = 0;
    let prev = 0;
    let firstY = -1;
    let lastY = -1;
    let colFg = 0;
    for (let y = minY; y <= maxY; y++) {
      const v = mask[y * W + x];
      if (v) {
        colFg++;
        if (firstY < 0) firstY = y;
        lastY = y;
      }
      if (v !== prev) {
        transitions++;
        prev = v;
      }
    }
    if (colFg > 0) {
      frontColsChecked++;
      const bottomGap = (maxY - lastY) / fgH;
      const topGap = (firstY - minY) / fgH;
      const colSpan = (lastY - firstY + 1) / fgH;
      if (bottomGap > 0.18 && topGap > 0.18 && colSpan < 0.34) {
        frontThinCenterSpikeCols++;
      } else if (bottomGap > 0.16 && colFg < fgH * 0.45) {
        frontGapCols++;
      }
      if (transitions >= 4) {
        frontMultiProngCols++;
      }
    }
  }
  const frontOverhangGapRatio = frontColsChecked > 0 ? frontGapCols / frontColsChecked : 0;
  const frontMultiProngRatio = frontColsChecked > 0 ? frontMultiProngCols / frontColsChecked : 0;
  const frontSpikeRatio = frontColsChecked > 0 ? frontThinCenterSpikeCols / frontColsChecked : 0;

  // f) Top Curved Beak / Crusher Jaw Arch (wide arched top band with hollow pocket underneath!)
  let topArchHollowCount = 0;
  let topArchChecked = 0;
  const archStartY = minY + Math.floor(fgH * 0.24);
  const archEndY = minY + Math.floor(fgH * 0.52);
  for (let x = minX; x <= minX + Math.floor(fgW * 0.48); x++) {
    let hasTop = false;
    let hasBot = false;
    let hasGapBetween = false;
    for (let y = minY; y <= maxY; y++) {
      const v = mask[y * W + x];
      if (y < archStartY && v) hasTop = true;
      else if (y >= archStartY && y <= archEndY && !v && hasTop) hasGapBetween = true;
      else if (y > archEndY && v && hasGapBetween) hasBot = true;
    }
    topArchChecked++;
    if (hasTop && hasGapBetween && hasBot) topArchHollowCount++;
  }
  const crusherBeakRatio = topArchChecked > 0 ? topArchHollowCount / topArchChecked : 0;

  // g) Hammersaw Overhead Arm + Circular Saw Head Detection (elevated arm + thick rounded saw bulb at upper-front!)
  let upperFrontBulbPixels = 0;
  const bulbX0 = minX + Math.floor(fgW * 0.08);
  const bulbX1 = minX + Math.floor(fgW * 0.56);
  const bulbY0 = minY;
  const bulbY1 = minY + Math.floor(fgH * 0.42);
  let bulbBoxArea = 1;
  for (let y = bulbY0; y <= bulbY1; y++) {
    for (let x = bulbX0; x <= bulbX1; x++) {
      bulbBoxArea++;
      if (mask[y * W + x]) upperFrontBulbPixels++;
    }
  }
  const upperFrontBulbFill = upperFrontBulbPixels / bulbBoxArea;

  // 5. Combine Visual Shape Features + Optional Filename/User Keyword Hints for ALL 14 WEAPONS!
  const text = hintText.toLowerCase();
  const scores: Record<CADWeaponType, number> = {
    hammersaw: 0,
    'articulated-spinner': 0,
    'pneumatic-flipper': 0,
    'horizontal-spinner': 0,
    'vertical-drum': 0,
    'overhead-hammer': 0,
    'vertical-saw': 0,
    'fullbody-spinner': 0,
    'hydraulic-crusher': 0,
    'lifter-arm': 0,
    'flamethrower-wedge': 0,
    'twin-vertical-disc': 0,
    'ramming-spike': 0,
    'photo-custom-weapon': 0,
  };

  // Expanded Bilingual KO + EN Keyword Hints (70+ combat robot keywords, with compound weapons prioritized!)
  if (/hammersaw|hammer.?saw|sawblaze|skorpios|해머쏘|해머소|해머.?톱|톱.?해머|오버헤드.?톱|스윙.?톱|쏘블레이즈|스콜피오/.test(text)) {
    scores.hammersaw += 9.5;
  }
  if (/whiplash|articulated.?spin|lift.?spin|리프터.?스피너|리프팅.?디스크|관절.?스피너|위플래시/.test(text)) {
    scores['articulated-spinner'] += 9.0;
  }
  if (/custom.?weapon|커스텀.?무기|직접.?추출/.test(text)) {
    scores['photo-custom-weapon'] += 8.5;
  }
  if (/flip|플리퍼|웨지|wedge|hydra|bronco|뒤집/.test(text)) scores['pneumatic-flipper'] += 6.0;
  if (/blade|spin|reaper|tombstone|블레이드|수평|스피너|칼날|회전날/.test(text)) scores['horizontal-spinner'] += 5.5;
  if (/drum|minotaur|roller|드럼|롤러|원통/.test(text)) scores['vertical-drum'] += 6.0;
  if (/hammer|axe|titan|해머|망치|도끼|철퇴/.test(text)) scores['overhead-hammer'] += 5.5;
  if (/saw|viper|톱|원형톱|쏘우|전기톱/.test(text)) scores['vertical-saw'] += 5.5;
  if (/ring|vortex|fullbody|shred|링|팽이|원반|유에프오|ufo|saucer/.test(text)) scores['fullbody-spinner'] += 6.0;
  if (/crush|claw|jaw|beak|pincer|quantum|razer|kraken|크러셔|집게|턱|부리|가위|물기|클램프/.test(text)) scores['hydraulic-crusher'] += 6.5;
  if (/lift|fork|gruff|리프터|포크|지게차|들어올/.test(text)) scores['lifter-arm'] += 6.2;
  if (/flame|fire|torch|burner|pyro|dragon|화염|불꽃|버너|파이어|방사기/.test(text)) scores['flamethrower-wedge'] += 6.5;
  if (/twin|double|dual|disc|flywheel|endgame|biteforce|트윈|더블|쌍|듀얼|버티컬|디스크/.test(text)) scores['twin-vertical-disc'] += 6.5;
  if (/spike|spear|lance|ram|punch|drill|horn|rhino|스파이크|창|드릴|돌격|램|펀처|뿔/.test(text)) scores['ramming-spike'] += 6.5;

  // Pure Visual CV scoring for all 14 weapon silhouettes:
  // 0) Elevated arched overhead arm WITH a large round saw head bulb at front-top -> HAMMERSAW!
  if (crusherBeakRatio > 0.14 && upperFrontBulbFill > 0.34 && topSpanRatio < 0.68) {
    scores.hammersaw += 4.2 + upperFrontBulbFill * 2.5;
  }
  // 1) Fiery flame-jet pixels -> Flamethrower Wedge!
  if (flameRatio > 0.08 && aspect >= 1.1) {
    scores['flamethrower-wedge'] += 3.6 + Math.min(2.5, flameRatio * 8);
  }
  // 2) Hollow curved upper jaw/beak pocket over lower body (thinner beak) -> Hydraulic Crusher Claw!
  if (crusherBeakRatio > 0.16 && upperFrontBulbFill <= 0.34) {
    scores['hydraulic-crusher'] += 3.4 + crusherBeakRatio * 4.5;
  }
  // 3) Thin protruding horizontal front spear/spike -> Pneumatic Ramming Spike!
  if (frontSpikeRatio > 0.35 && aspect > 1.32) {
    scores['ramming-spike'] += 3.4 + frontSpikeRatio * 2.5;
  }
  // 4) Multi-prong vertical gaps at front nose -> Articulated Lifter Fork Arm OR Articulated Spinner!
  if (frontMultiProngRatio > 0.25 && frontOverhangGapRatio > 0.12 && crusherBeakRatio <= 0.16) {
    if (upperFrontBulbFill > 0.28) {
      scores['articulated-spinner'] += 3.5 + frontMultiProngRatio * 2.5;
    } else {
      scores['lifter-arm'] += 3.3 + frontMultiProngRatio * 3.0;
    }
  }
  // 5) Top narrow tower protrusion -> Overhead Hammer OR Vertical Saw OR Twin Vertical Disc
  if (topSpanRatio < 0.54 && bottomHeavyRatio > 0.58 && crusherBeakRatio <= 0.16) {
    if (topCenterRatio > 0.62 && lrSymmetry > 0.72) {
      scores['vertical-saw'] += 3.2;
    } else if (topSpanRatio >= 0.32 && topSpanRatio < 0.5 && lrSymmetry > 0.68) {
      scores['twin-vertical-disc'] += 3.1;
    } else {
      scores['overhead-hammer'] += 3.2;
    }
  }
  // 6) High horizontal symmetry + low-profile round/wide saucer silhouette -> 360° Ring Spinner
  if (lrSymmetry > 0.8 && aspect >= 1.25 && aspect <= 2.15 && topSpanRatio >= 0.45 && fillRatio >= 0.5 && fillRatio <= 0.78) {
    scores['fullbody-spinner'] += 2.8;
  }
  // 7) Very wide flat low-profile -> Horizontal Blade Spinner
  if (aspect > 1.48 && bottomHeavyRatio > 0.54 && fillRatio < 0.62 && frontSpikeRatio <= 0.35) {
    scores['horizontal-spinner'] += 2.7;
  }
  // 8) Strong sloped diagonal wedge silhouette -> Pneumatic Flipper
  if (slopeDiff > 0.085 && aspect >= 1.05 && aspect <= 1.65) {
    scores['pneumatic-flipper'] += 2.6;
  }
  // 9) Compact chunky high-fill brawler -> Vertical Drum
  if (fillRatio >= 0.62 && aspect >= 0.95 && aspect <= 1.48 && topSpanRatio >= 0.52) {
    scores['vertical-drum'] += 2.6;
  }

  // Tie-breakers using silhouette geometry
  scores['horizontal-spinner'] += Math.max(0, (aspect - 1.35) * 1.4);
  scores['vertical-drum'] += Math.max(0, (fillRatio - 0.55) * 2.2);
  scores['pneumatic-flipper'] += slopeDiff * 8.0;
  scores['fullbody-spinner'] += Math.max(0, (lrSymmetry - 0.72) * 4.0);
  scores['overhead-hammer'] += Math.max(0, (0.55 - topSpanRatio) * 3.5);

  let detectedWeapon: CADWeaponType = 'pneumatic-flipper';
  let bestScore = -Infinity;
  for (const wt of Object.keys(scores) as CADWeaponType[]) {
    if (scores[wt] > bestScore) {
      bestScore = scores[wt];
      detectedWeapon = wt;
    }
  }

  const weaponToStyle: Record<CADWeaponType, CADChassisStyle> = {
    hammersaw: 'twin-crusher',
    'articulated-spinner': 'wedge-angular',
    'pneumatic-flipper': 'wedge-angular',
    'horizontal-spinner': 'low-stealth',
    'vertical-drum': 'compact-brawler',
    'overhead-hammer': 'heavy-fortress',
    'vertical-saw': 'twin-crusher',
    'fullbody-spinner': 'hex-shredder',
    'hydraulic-crusher': 'heavy-fortress',
    'lifter-arm': 'wedge-angular',
    'flamethrower-wedge': 'compact-brawler',
    'twin-vertical-disc': 'twin-crusher',
    'ramming-spike': 'low-stealth',
    'photo-custom-weapon': 'photo-scratch',
  };
  const detectedStyle = weaponToStyle[detectedWeapon];

  const reasonParts: string[] = [
    `실루엣 비율 ${aspect.toFixed(2)}:1`,
    `밀도 ${Math.round(fillRatio * 100)}%`,
    `대칭도 ${Math.round(lrSymmetry * 100)}%`,
  ];
  if (detectedWeapon === 'hammersaw') reasonParts.push('2축 오버헤드 스윙 암 + 선단 원형톱(해머쏘) 감지');
  else if (detectedWeapon === 'articulated-spinner') reasonParts.push('2축 관절 리프팅 스피너 감지');
  else if (flameRatio > 0.08) reasonParts.push('화염 발광 픽셀 감지');
  else if (crusherBeakRatio > 0.16) reasonParts.push('상부 아치형 집게턱 감지');
  else if (frontSpikeRatio > 0.35) reasonParts.push('전면 돌출 스파이크 감지');
  else if (frontMultiProngRatio > 0.25) reasonParts.push('전면 다중 포크 간극 감지');
  else if (topSpanRatio < 0.54) reasonParts.push('상단 돌출 무기 감지');
  else if (slopeDiff > 0.085) reasonParts.push('경사 웨지 실루엣 감지');
  else if (lrSymmetry > 0.8) reasonParts.push('원형 대칭 외곽 감지');

  return {
    primary,
    secondary,
    accent,
    accentIsEmissive,
    finish,
    detectedWeapon,
    detectedStyle,
    hasFrontWedge:
      detectedStyle === 'wedge-angular' ||
      detectedStyle === 'heavy-fortress' ||
      detectedWeapon === 'flamethrower-wedge',
    hasGroundForks:
      detectedStyle === 'compact-brawler' ||
      detectedStyle === 'twin-crusher' ||
      detectedWeapon === 'hammersaw' ||
      detectedWeapon === 'lifter-arm' ||
      detectedWeapon === 'articulated-spinner' ||
      detectedWeapon === 'twin-vertical-disc',
    aspect,
    fillRatio,
    lumStd,
    confidenceNote: reasonParts.join(' · '),
  };
}

export function finishLabelOf(finish: SurfaceFinish): string {
  if (finish === 'brushed-gunmetal') return '브러시드 건메탈 스틸';
  if (finish === 'matte-titanium') return '매트 파우더코팅 티타늄';
  return '메탈릭 컴뱃 페인트 + 리벳';
}

export interface ChassisProportions {
  chassisWidth: number;
  chassisHeight: number;
  chassisLength: number;
  wheelRadius: number;
  wheelWidth: number;
  wheelTrackOffset: number;
  wheelBaseRatio: number;
}

/**
 * Returns natural, model-accurate chassis & wheel proportions matching each robot archetype!
 * - APEX FLIPPER: bold 0.45m combat wheels flanking sloped twin pontoons
 * - OBSIDIAN REAPER: sleek 0.39m wide-track open-wheel wishbone tires
 * - SOLAR MINOTAUR: chunky 0.41m x 0.38m wide brawler tires hugging compact armor
 * - TITAN HAMMER: 0.38m armored fortress wheels tucked cleanly under truss fenders
 * - VIPER SAW: 0.43m tall off-road tires flanking low twin pods & tall vertical saw
 * - VORTEX RING: 0.24m compact low-profile inboard wheels tucked cleanly inside the 360° steel ring!
 */
export function getChassisProportions(style: CADChassisStyle): ChassisProportions {
  switch (style) {
    case 'wedge-angular':
      return {
        chassisWidth: 1.64,
        chassisHeight: 0.68,
        chassisLength: 2.16,
        wheelRadius: 0.45,
        wheelWidth: 0.34,
        wheelTrackOffset: 0.03,
        wheelBaseRatio: 0.64,
      };
    case 'low-stealth':
      return {
        chassisWidth: 1.6,
        chassisHeight: 0.5,
        chassisLength: 2.14,
        wheelRadius: 0.39,
        wheelWidth: 0.28,
        wheelTrackOffset: 0.18,
        wheelBaseRatio: 0.66,
      };
    case 'compact-brawler':
      return {
        chassisWidth: 1.62,
        chassisHeight: 0.64,
        chassisLength: 2.02,
        wheelRadius: 0.41,
        wheelWidth: 0.38,
        wheelTrackOffset: 0.02,
        wheelBaseRatio: 0.6,
      };
    case 'heavy-fortress':
      return {
        chassisWidth: 1.62,
        chassisHeight: 0.6,
        chassisLength: 2.12,
        wheelRadius: 0.38,
        wheelWidth: 0.34,
        wheelTrackOffset: 0.04,
        wheelBaseRatio: 0.64,
      };
    case 'twin-crusher':
      return {
        chassisWidth: 1.6,
        chassisHeight: 0.56,
        chassisLength: 2.08,
        wheelRadius: 0.43,
        wheelWidth: 0.34,
        wheelTrackOffset: 0.04,
        wheelBaseRatio: 0.64,
      };
    case 'hex-shredder':
      return {
        chassisWidth: 1.5,
        chassisHeight: 0.36,
        chassisLength: 1.5,
        wheelRadius: 0.24,
        wheelWidth: 0.2,
        wheelTrackOffset: -0.32,
        wheelBaseRatio: 0.5,
      };
    case 'photo-scratch':
      return {
        chassisWidth: 1.6,
        chassisHeight: 0.62,
        chassisLength: 2.08,
        wheelRadius: 0.4,
        wheelWidth: 0.32,
        wheelTrackOffset: 0.04,
        wheelBaseRatio: 0.64,
      };
  }
}

/**
 * Generates a high-precision 54~62 shape geometric CAD blueprint (BOM)
 * detailing every structural beam, sloped armor plate, hydraulic cylinder stage,
 * louver vent, suspension arm, wheel axle, neon trim, and separated articulated weapon!
 */
export function buildDetailedPartsList(
  bp: Omit<RobotCADBlueprint, 'partsList'>
): BlueprintShapeSpec[] {
  const w = bp.chassisWidth;
  const h = bp.chassisHeight;
  const l = bp.chassisLength;
  const wr = bp.wheelRadius;
  const ww = bp.wheelWidth;
  const ws = bp.weaponScale;
  const cy = wr;
  const wx = w * 0.5 + ww * 0.54 + bp.wheelTrackOffset;
  const wz = l * 0.5 * bp.wheelBaseRatio;

  type RawShapeSpec = Omit<BlueprintShapeSpec, 'structuralCategory' | 'durabilityHp'> & {
    structuralCategory?: StructuralCategory;
    durabilityHp?: number;
  };
  const parts: RawShapeSpec[] = [];

  const activeScratch =
    bp.freeformAssembly?.chassisBlocks && bp.freeformAssembly.chassisBlocks.length > 0
      ? bp.freeformAssembly.chassisBlocks
      : bp.scratchBlocks;

  if (bp.chassisStyle === 'photo-scratch' && activeScratch && activeScratch.length > 0) {
    // === USER UPLOADED PHOTO: SLEEK CNC-BEVELED SILHOUETTE HULL + ENGINEERED MULTI-SHAPE PARTS ===
    if (bp.scratchProfile && bp.scratchProfile.sliceZ.length >= 4) {
      parts.push({
        id: 'sculpted-photo-hull',
        name: '사진 실루엣 CNC 베벨 압출 메인 선체',
        partGroup: 'chassis',
        primitive: 'extruded-prism',
        materialSlot: 'armor-primary',
        size: [w * 0.74, h, l],
        position: [0, cy, 0],
      });
    }
    for (const blk of activeScratch) {
      if (bp.scratchProfile && (blk.id.startsWith('ff-cell-') || blk.id.startsWith('scratch-hull-s'))) {
        continue;
      }
      parts.push({
        id: blk.id,
        name: blk.name,
        partGroup: blk.partGroup,
        primitive: blk.primitive,
        materialSlot: blk.isEmissive ? 'accent-neon' : 'armor-primary',
        structuralCategory: blk.structuralCategory,
        durabilityHp: blk.durabilityHp,
        size: blk.size,
        position: [blk.position[0], blk.position[1] + wr, blk.position[2]],
        rotation: blk.rotation,
      });
    }
  } else if (bp.chassisStyle === 'wedge-angular') {
    // === APEX FLIPPER: 66+ Precision Multi-Shape CAD Parts (12+ distinct geometric primitives) ===
    const pontW = w * 0.27;
    const pontX = w * 0.5 - pontW * 0.5;
    parts.push(
      // Lower Chassis Frame & Engine Bay (12 parts)
      { id: 'base-skid', name: '하부 8각 챔퍼 AR500 스키드판', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.94, 0.08, l * 0.96], position: [0, cy - h * 0.44, 0] },
      { id: 'frame-rail-l', name: '좌측 트러스 경량 종방향 빔', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.1, 0.14, l * 0.92], position: [-w * 0.34, cy - h * 0.34, 0] },
      { id: 'frame-rail-r', name: '우측 트러스 경량 종방향 빔', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.1, 0.14, l * 0.92], position: [w * 0.34, cy - h * 0.34, 0] },
      { id: 'front-crossbeam', name: '전면 육각 피스톤 지지 크로스바', partGroup: 'chassis', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [w * 0.6, 0.12, 0.14], position: [0, cy - h * 0.34, -l * 0.4] },
      { id: 'rear-engine-bay', name: '후방 8각 챔퍼 엔진·배터리 하우징', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [w * 0.94, h * 0.92, l * 0.4], position: [0, cy, l * 0.3] },
      { id: 'rear-deck-cap', name: '후방 상부 사다리꼴 베벨 커버', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [w * 0.84, 0.06, l * 0.34], position: [0, cy + h * 0.46, l * 0.31] },
      { id: 'rear-top-grille', name: '후방 중앙 각진 방열 루버 그릴', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [w * 0.44, 0.05, l * 0.2], position: [0, cy + h * 0.5, l * 0.32] },
      { id: 'rear-rollbar', name: '후방 아치형 곡관 티타늄 롤케이지', partGroup: 'armor', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [w * 0.68, 0.16, 0.12], position: [0, cy + h * 0.52, l * 0.16] },
      { id: 'rear-bumper', name: '후면 사다리꼴 강화 리어 범퍼', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [w * 0.9, h * 0.44, 0.14], position: [0, cy - 0.06, l * 0.52] },
      { id: 'rear-exhaust-l', name: '후방 좌측 원뿔대 배기 노즐', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.18, 0.18, 0.12], position: [-w * 0.28, cy + 0.04, l * 0.54] },
      { id: 'rear-exhaust-r', name: '후방 우측 원뿔대 배기 노즐', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.18, 0.18, 0.12], position: [w * 0.28, cy + 0.04, l * 0.54] },
      { id: 'rear-diffuser', name: '후방 하부 핀형 웨지 디퓨저', partGroup: 'armor', primitive: 'wedge', materialSlot: 'frame-dark', size: [w * 0.72, 0.14, 0.16], position: [0, cy - h * 0.32, l * 0.52] },
      // Twin Pontoons, Rails, Side Armor, Vents, Neon Trims & Hinge Bearings (24 parts)
      { id: 'pontoon-l', name: '좌측 다각형 압출 경사 폰툰', partGroup: 'chassis', primitive: 'extruded-prism', materialSlot: 'armor-primary', size: [pontW, h, l * 0.68], position: [-pontX, cy, -l * 0.16] },
      { id: 'pontoon-r', name: '우측 다각형 압출 경사 폰툰', partGroup: 'chassis', primitive: 'extruded-prism', materialSlot: 'armor-primary', size: [pontW, h, l * 0.68], position: [pontX, cy, -l * 0.16] },
      { id: 'pontoon-inner-l', name: '좌측 베이 삼각 타공 보강 내벽', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.05, h * 0.72, l * 0.58], position: [-(pontX - pontW * 0.48), cy - 0.04, -l * 0.16] },
      { id: 'pontoon-inner-r', name: '우측 베이 삼각 타공 보강 내벽', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.05, h * 0.72, l * 0.58], position: [(pontX - pontW * 0.48), cy - 0.04, -l * 0.16] },
      { id: 'rail-l', name: '좌측 사다리꼴 경사 가이드 레일', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [pontW * 0.9, 0.07, l * 0.62], position: [-pontX, cy + h * 0.16, -l * 0.26], rotation: [0.46, 0, 0] },
      { id: 'rail-r', name: '우측 사다리꼴 경사 가이드 레일', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [pontW * 0.9, 0.07, l * 0.62], position: [pontX, cy + h * 0.16, -l * 0.26], rotation: [0.46, 0, 0] },
      { id: 'neon-rail-in-l', name: '좌측 내측 광파이프 네온 레일', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.04, 0.04, l * 0.58], position: [-(pontX - pontW * 0.38), cy + h * 0.2, -l * 0.26], rotation: [0.46, 0, 0] },
      { id: 'neon-rail-in-r', name: '우측 내측 광파이프 네온 레일', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.04, 0.04, l * 0.58], position: [(pontX - pontW * 0.38), cy + h * 0.2, -l * 0.26], rotation: [0.46, 0, 0] },
      { id: 'neon-rail-out-l', name: '좌측 외측 광파이프 네온 레일', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.04, 0.04, l * 0.54], position: [-(pontX + pontW * 0.4), cy + h * 0.18, -l * 0.26], rotation: [0.46, 0, 0] },
      { id: 'neon-rail-out-r', name: '우측 외측 광파이프 네온 레일', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.04, 0.04, l * 0.54], position: [(pontX + pontW * 0.4), cy + h * 0.18, -l * 0.26], rotation: [0.46, 0, 0] },
      { id: 'side-vent-l', name: '좌측 측면 에어스쿠프 루버 벤트', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.06, h * 0.3, l * 0.18], position: [-w * 0.51, cy + 0.1, l * 0.08] },
      { id: 'side-vent-r', name: '우측 측면 에어스쿠프 루버 벤트', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.06, h * 0.3, l * 0.18], position: [w * 0.51, cy + 0.1, l * 0.08] },
      { id: 'side-plate-l', name: '좌측 8각 챔퍼 볼트 아머판', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-secondary', size: [0.07, h * 0.42, l * 0.26], position: [-w * 0.51, cy - 0.08, l * 0.24] },
      { id: 'side-plate-r', name: '우측 8각 챔퍼 볼트 아머판', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-secondary', size: [0.07, h * 0.42, l * 0.26], position: [w * 0.51, cy - 0.08, l * 0.24] },
      { id: 'side-skirt-l', name: '좌측 사다리꼴 휠사이 스커트', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [0.1, h * 0.28, l * 0.34], position: [-w * 0.52, cy - 0.22, 0] },
      { id: 'side-skirt-r', name: '우측 사다리꼴 휠사이 스커트', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [0.1, h * 0.28, l * 0.34], position: [w * 0.52, cy - 0.22, 0] },
      { id: 'neon-side-l', name: '좌측 사다리꼴 네온 포인트 패치', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.05, h * 0.22, l * 0.18], position: [-w * 0.52, cy - 0.12, -l * 0.08] },
      { id: 'neon-side-r', name: '우측 사다리꼴 네온 포인트 패치', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.05, h * 0.22, l * 0.18], position: [w * 0.52, cy - 0.12, -l * 0.08] },
      { id: 'neon-rear-l', name: '후방 좌측 상단 네온 윙 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [w * 0.2, 0.04, 0.18], position: [-w * 0.32, cy + h * 0.49, l * 0.36] },
      { id: 'neon-rear-r', name: '후방 우측 상단 네온 윙 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [w * 0.2, 0.04, 0.18], position: [w * 0.32, cy + h * 0.49, l * 0.36] },
      { id: 'hinge-l', name: '좌측 육각 힌지 베어링 하우징', partGroup: 'chassis', primitive: 'hex-prism', materialSlot: 'armor-secondary', size: [0.14, 0.22, 0.22], position: [-w * 0.24, cy + h * 0.42, l * 0.1] },
      { id: 'hinge-r', name: '우측 육각 힌지 베어링 하우징', partGroup: 'chassis', primitive: 'hex-prism', materialSlot: 'armor-secondary', size: [0.14, 0.22, 0.22], position: [w * 0.24, cy + h * 0.42, l * 0.1] },
      { id: 'hinge-pin', name: '플리퍼 메인 스틸 힌지 샤프트', partGroup: 'internals', primitive: 'cylinder', materialSlot: 'chrome-piston', size: [w * 0.56, 0.08, 0.08], position: [0, cy + h * 0.42, l * 0.1] },
      { id: 'valve-manifold', name: '육각 고압 솔레노이드 밸브 매니폴드', partGroup: 'internals', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [0.22, 0.14, 0.2], position: [0, cy - 0.12, -l * 0.1] },
      // Pneumatic Capsule Tank, Curved Hoses & Pin-to-Pin 2-Stage Telescopic Cylinders (10 parts)
      { id: 'pneumatic-tank', name: '반구 캡슐형 고압 질소 탱크', partGroup: 'internals', primitive: 'capsule-tank', materialSlot: 'frame-dark', size: [w * 0.4, 0.3, 0.3], position: [0, cy + 0.02, l * 0.02] },
      { id: 'tank-strap-l', name: '질소 탱크 좌측 토러스 클램프 링', partGroup: 'internals', primitive: 'torus-ring', materialSlot: 'steel-machined', size: [0.05, 0.32, 0.32], position: [-w * 0.12, cy + 0.02, l * 0.02] },
      { id: 'tank-strap-r', name: '질소 탱크 우측 토러스 클램프 링', partGroup: 'internals', primitive: 'torus-ring', materialSlot: 'steel-machined', size: [0.05, 0.32, 0.32], position: [w * 0.12, cy + 0.02, l * 0.02] },
      { id: 'pneumatic-hose-l', name: '좌측 고압 공압 곡관 공급 호스', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'chrome-piston', size: [0.04, 0.22, 0.36], position: [-w * 0.14, cy - 0.1, -l * 0.18] },
      { id: 'pneumatic-hose-r', name: '우측 고압 공압 곡관 공급 호스', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'chrome-piston', size: [0.04, 0.22, 0.36], position: [w * 0.14, cy - 0.1, -l * 0.18] },
      { id: 'piston-crossbar', name: '하단 피스톤 클레비스 크로스축', partGroup: 'internals', primitive: 'cylinder', materialSlot: 'chrome-piston', size: [w * 0.44, 0.1, 0.1], position: [0, cy - 0.22, -l * 0.32] },
      { id: 'piston-barrel-l', name: '좌측 유압 외통 배럴(1단)', partGroup: 'internals', primitive: 'piston', materialSlot: 'frame-dark', size: [0.09, 0.36, 0.09], position: [-w * 0.14, cy - 0.1, -l * 0.28] },
      { id: 'piston-barrel-r', name: '우측 유압 외통 배럴(1단)', partGroup: 'internals', primitive: 'piston', materialSlot: 'frame-dark', size: [0.09, 0.36, 0.09], position: [w * 0.14, cy - 0.1, -l * 0.28] },
      { id: 'piston-rod-l', name: '좌측 크롬 2단 텔레스코픽 로드', partGroup: 'internals', primitive: 'piston', materialSlot: 'chrome-piston', size: [0.055, 0.42, 0.055], position: [-w * 0.14, cy + 0.04, -l * 0.24] },
      { id: 'piston-rod-r', name: '우측 크롬 2단 텔레스코픽 로드', partGroup: 'internals', primitive: 'piston', materialSlot: 'chrome-piston', size: [0.055, 0.42, 0.055], position: [w * 0.14, cy + 0.04, -l * 0.24] },
      // 3-Piece Machined Steel Front Wedge + Hex Seam Bars (5 parts)
      { id: 'wedge-center', name: '전면 중앙 가공 스틸 경사 웨지', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [w * 0.52, h * 0.4, bp.wedgeLength * 0.72], position: [0, cy - wr + h * 0.21, -(l * 0.5 + bp.wedgeLength * 0.34)] },
      { id: 'wedge-wing-l', name: '전면 좌측 사다리꼴 웨지 윙', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [w * 0.22, h * 0.4, bp.wedgeLength * 0.72], position: [-w * 0.38, cy - wr + h * 0.21, -(l * 0.5 + bp.wedgeLength * 0.34)] },
      { id: 'wedge-wing-r', name: '전면 우측 사다리꼴 웨지 윙', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [w * 0.22, h * 0.4, bp.wedgeLength * 0.72], position: [w * 0.38, cy - wr + h * 0.21, -(l * 0.5 + bp.wedgeLength * 0.34)] },
      { id: 'wedge-seam-l', name: '웨지 좌측 육각 볼트 리브바', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.04, 0.05, bp.wedgeLength * 0.68], position: [-w * 0.26, cy - wr + h * 0.22, -(l * 0.5 + bp.wedgeLength * 0.34)] },
      { id: 'wedge-seam-r', name: '웨지 우측 육각 볼트 리브바', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.04, 0.05, bp.wedgeLength * 0.68], position: [w * 0.26, cy - wr + h * 0.22, -(l * 0.5 + bp.wedgeLength * 0.34)] }
    );
  } else if (bp.chassisStyle === 'low-stealth') {
    // === OBSIDIAN REAPER: 60 Precision Multi-Shape CAD Parts ===
    parts.push(
      { id: 'stealth-core', name: '스텔스 8각 챔퍼 티타늄 코어', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.88, h * 0.78, l * 0.9], position: [0, cy - 0.04, 0] },
      { id: 'stealth-skid', name: '하부 8각 티타늄 언더트레이 스키드', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.86, 0.06, l * 0.88], position: [0, cy - h * 0.44, 0] },
      { id: 'battery-pod-l', name: '좌측 캡슐형 6S LiPo 파워셀', partGroup: 'internals', primitive: 'capsule-tank', materialSlot: 'armor-secondary', size: [0.24, 0.22, 0.6], position: [-w * 0.24, cy - 0.06, 0.1] },
      { id: 'battery-pod-r', name: '우측 캡슐형 브러시리스 ESC 모듈', partGroup: 'internals', primitive: 'capsule-tank', materialSlot: 'armor-secondary', size: [0.24, 0.22, 0.6], position: [w * 0.24, cy - 0.06, 0.1] },
      { id: 'top-center-plate', name: '상부 중앙 8각 스텔스 주갑판', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [w * 0.44, 0.1, l * 0.52], position: [0, cy + h * 0.38, l * 0.12] },
      { id: 'top-rear-slope', name: '후방 사다리꼴 경사 스텔스 갑판', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [w * 0.84, 0.1, l * 0.28], position: [0, cy + h * 0.2, l * 0.42], rotation: [-0.38, 0, 0] },
      { id: 'rear-diffuser-c', name: '후방 사다리꼴 스텔스 디퓨저 범퍼', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [w * 0.76, h * 0.38, 0.14], position: [0, cy - 0.06, l * 0.5] },
      { id: 'rear-vent-l', name: '후방 좌측 원뿔대 열배출 노즐', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.16, 0.16, 0.1], position: [-w * 0.24, cy + 0.02, l * 0.52] },
      { id: 'rear-vent-r', name: '후방 우측 원뿔대 열배출 노즐', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.16, 0.16, 0.1], position: [w * 0.24, cy + 0.02, l * 0.52] },
      // 6 Faceted Trapezoidal/Pentagonal Sloped Armor Panels + 2 Lower Side Chin Guards
      { id: 'facet-fl', name: '전방 좌측 사다리꼴 스텔스 패싯', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [w * 0.36, 0.11, l * 0.42], position: [-w * 0.33, cy + h * 0.14, -l * 0.2] },
      { id: 'facet-fr', name: '전방 우측 사다리꼴 스텔스 패싯', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [w * 0.36, 0.11, l * 0.42], position: [w * 0.33, cy + h * 0.14, -l * 0.2] },
      { id: 'facet-ml', name: '중앙 좌측 다각 챔퍼 사이드 아머', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [w * 0.36, 0.11, l * 0.34], position: [-w * 0.36, cy + h * 0.16, l * 0.12] },
      { id: 'facet-mr', name: '중앙 우측 다각 챔퍼 사이드 아머', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [w * 0.36, 0.11, l * 0.34], position: [w * 0.36, cy + h * 0.16, l * 0.12] },
      { id: 'facet-rl', name: '후방 좌측 사다리꼴 윙 아머', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [w * 0.32, 0.11, l * 0.26], position: [-w * 0.34, cy + h * 0.12, l * 0.36] },
      { id: 'facet-rr', name: '후방 우측 사다리꼴 윙 아머', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [w * 0.32, 0.11, l * 0.26], position: [w * 0.34, cy + h * 0.12, l * 0.36] },
      { id: 'side-chin-l', name: '좌측 경사 웨지 하부 충돌 가드', partGroup: 'armor', primitive: 'wedge', materialSlot: 'armor-secondary', size: [0.1, h * 0.36, l * 0.72], position: [-w * 0.47, cy - 0.12, 0] },
      { id: 'side-chin-r', name: '우측 경사 웨지 하부 충돌 가드', partGroup: 'armor', primitive: 'wedge', materialSlot: 'armor-secondary', size: [0.1, h * 0.36, l * 0.72], position: [w * 0.47, cy - 0.12, 0] },
      // 10 Glowing Crimson Red Neon Panel Seam Slits
      { id: 'neon-long-l', name: '좌측 종방향 메인 광파이프 슬릿', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.03, 0.03, l * 0.8], position: [-w * 0.22, cy + h * 0.38, l * 0.08] },
      { id: 'neon-long-r', name: '우측 종방향 메인 광파이프 슬릿', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.03, 0.03, l * 0.8], position: [w * 0.22, cy + h * 0.38, l * 0.08] },
      { id: 'neon-cross-f', name: '전방 횡방향 네온 이음새', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [w * 0.88, 0.03, 0.03], position: [0, cy + h * 0.26, -l * 0.04] },
      { id: 'neon-cross-r', name: '후방 횡방향 네온 이음새', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [w * 0.88, 0.03, 0.03], position: [0, cy + h * 0.26, l * 0.28] },
      { id: 'neon-side-l', name: '좌측 측면 하단 광파이프 슬릿', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.03, 0.03, l * 0.7], position: [-w * 0.46, cy + 0.01, 0.02] },
      { id: 'neon-side-r', name: '우측 측면 하단 광파이프 슬릿', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.03, 0.03, l * 0.7], position: [w * 0.46, cy + 0.01, 0.02] },
      { id: 'neon-front-l', name: '전방 좌측 대각 네온 라인', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.03, 0.03, l * 0.38], position: [-w * 0.36, cy + h * 0.18, -l * 0.28] },
      { id: 'neon-front-r', name: '전방 우측 대각 네온 라인', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.03, 0.03, l * 0.38], position: [w * 0.36, cy + h * 0.18, -l * 0.28] },
      { id: 'neon-rear-tail', name: '후면 테일 네온 시그니처 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [w * 0.68, 0.03, 0.03], position: [0, cy + 0.12, l * 0.51] },
      { id: 'neon-boom-trim', name: '스피너 붐 노즈 네온 링 트림', partGroup: 'accent', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [0.46, 0.04, 0.46], position: [0, cy + 0.17, -(l * 0.5 + 0.48 * ws)] },
      // Curved Overhang Spinner Boom Assembly (6 parts)
      { id: 'boom-base', name: '스피너 붐 8각 상부 마운트', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'armor-secondary', size: [0.44, 0.22, 0.34], position: [0, cy + h * 0.4, -l * 0.2] },
      { id: 'boom-arch', name: '트러스 타공 커브드 오버행 붐', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'armor-secondary', size: [0.42, 0.2, 0.74], position: [0, cy + h * 0.3, -l * 0.4] },
      { id: 'boom-tube-l', name: '붐 좌측 곡관 보강 스파 튜브', partGroup: 'chassis', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.06, 0.24, 0.78], position: [-0.2, cy + h * 0.24, -l * 0.42] },
      { id: 'boom-tube-r', name: '붐 우측 곡관 보강 스파 튜브', partGroup: 'chassis', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.06, 0.24, 0.78], position: [0.2, cy + h * 0.24, -l * 0.42] },
      { id: 'boom-nose', name: '전방 8각 베어링 하우징 노즈', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'armor-secondary', size: [0.44, 0.2, 0.54], position: [0, cy + 0.06, -(l * 0.5 + 0.42 * ws)] },
      { id: 'boom-spindle-cap', name: '노즈 상단 육각 베어링 리테이너', partGroup: 'internals', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [0.22, 0.08, 0.22], position: [0, cy + 0.18, -(l * 0.5 + 0.52 * ws)] },
      // 12-Part Exposed Double-Wishbone Suspension (V-Triangular A-Arm x8 + Helical Coilover Spring x4)
      { id: 'susp-up-fl', name: '좌전륜 V형 삼각 상부 위시본', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.45, 0.06, 0.24], position: [-w * 0.52, cy + 0.08, -wz] },
      { id: 'susp-up-fr', name: '우전륜 V형 삼각 상부 위시본', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.45, 0.06, 0.24], position: [w * 0.52, cy + 0.08, -wz] },
      { id: 'susp-up-rl', name: '좌후륜 V형 삼각 상부 위시본', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.45, 0.06, 0.24], position: [-w * 0.52, cy + 0.08, wz] },
      { id: 'susp-up-rr', name: '우후륜 V형 삼각 상부 위시본', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.45, 0.06, 0.24], position: [w * 0.52, cy + 0.08, wz] },
      { id: 'susp-lo-fl', name: '좌전륜 V형 삼각 하부 로워암', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'frame-dark', size: [0.45, 0.07, 0.26], position: [-w * 0.52, cy - 0.08, -wz] },
      { id: 'susp-lo-fr', name: '우전륜 V형 삼각 하부 로워암', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'frame-dark', size: [0.45, 0.07, 0.26], position: [w * 0.52, cy - 0.08, -wz] },
      { id: 'susp-lo-rl', name: '좌후륜 V형 삼각 하부 로워암', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'frame-dark', size: [0.45, 0.07, 0.26], position: [-w * 0.52, cy - 0.08, wz] },
      { id: 'susp-lo-rr', name: '우후륜 V형 삼각 하부 로워암', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'frame-dark', size: [0.45, 0.07, 0.26], position: [w * 0.52, cy - 0.08, wz] },
      { id: 'shock-fl', name: '좌전륜 나선 코일오버 쇼크 스프링', partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'chrome-piston', size: [0.08, 0.28, 0.08], position: [-w * 0.49, cy + 0.1, -wz] },
      { id: 'shock-fr', name: '우전륜 나선 코일오버 쇼크 스프링', partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'chrome-piston', size: [0.08, 0.28, 0.08], position: [w * 0.49, cy + 0.1, -wz] },
      { id: 'shock-rl', name: '좌후륜 나선 코일오버 쇼크 스프링', partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'chrome-piston', size: [0.08, 0.28, 0.08], position: [-w * 0.49, cy + 0.1, wz] },
      { id: 'shock-rr', name: '우후륜 나선 코일오버 쇼크 스프링', partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'chrome-piston', size: [0.08, 0.28, 0.08], position: [w * 0.49, cy + 0.1, wz] }
    );
  } else if (bp.chassisStyle === 'compact-brawler') {
    // === SOLAR MINOTAUR: 58 Precision Multi-Shape CAD Parts ===
    const pontW = w * 0.24;
    const pontX = w * 0.5 - pontW * 0.5;
    parts.push(
      { id: 'mino-rear-core', name: '후방 8각 챔퍼 코발트 메인 차체', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [w, h, l * 0.62], position: [0, cy, l * 0.19] },
      { id: 'mino-bottom-skid', name: '하부 8각 일체형 스키드 프레임', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.92, 0.09, l * 0.86], position: [0, cy - h * 0.45, l * 0.05] },
      { id: 'mino-rear-bumper', name: '후방 사다리꼴 강화 리어 범퍼', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [w * 0.92, h * 0.42, 0.14], position: [0, cy - 0.06, l * 0.52] },
      { id: 'mino-corner-rl', name: '후방 좌측 육각 코너 범퍼 블록', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'armor-primary', size: [0.22, h * 0.72, 0.22], position: [-w * 0.45, cy, l * 0.46] },
      { id: 'mino-corner-rr', name: '후방 우측 육각 코너 범퍼 블록', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'armor-primary', size: [0.22, h * 0.72, 0.22], position: [w * 0.45, cy, l * 0.46] },
      { id: 'mino-roll-arch', name: '상부 아치형 곡관 전복방지 바', partGroup: 'armor', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [w * 0.64, 0.16, 0.14], position: [0, cy + h * 0.54, l * 0.28] },
      // Recessed Drum Bulkhead Pontoons + Truss Inner Liners + Torus Bearings (6 parts)
      { id: 'mino-pontoon-l', name: '좌측 다각 압출 드럼 벌크헤드', partGroup: 'chassis', primitive: 'extruded-prism', materialSlot: 'armor-primary', size: [pontW, h * 0.96, l * 0.46], position: [-pontX, cy, -l * 0.28] },
      { id: 'mino-pontoon-r', name: '우측 다각 압출 드럼 벌크헤드', partGroup: 'chassis', primitive: 'extruded-prism', materialSlot: 'armor-primary', size: [pontW, h * 0.96, l * 0.46], position: [pontX, cy, -l * 0.28] },
      { id: 'mino-liner-l', name: '좌측 드럼 베이 삼각 트러스 라이너', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'steel-machined', size: [0.05, h * 0.82, l * 0.42], position: [-(pontX - pontW * 0.48), cy, -l * 0.28] },
      { id: 'mino-liner-r', name: '우측 드럼 베이 삼각 트러스 라이너', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'steel-machined', size: [0.05, h * 0.82, l * 0.42], position: [(pontX - pontW * 0.48), cy, -l * 0.28] },
      { id: 'drum-bearing-l', name: '좌측 토러스 드럼 베어링 칼라', partGroup: 'internals', primitive: 'torus-ring', materialSlot: 'frame-dark', size: [0.12, 0.24, 0.24], position: [-(pontX - pontW * 0.4), cy + 0.06, -(l * 0.5 - 0.06)] },
      { id: 'drum-bearing-r', name: '우측 토러스 드럼 베어링 칼라', partGroup: 'internals', primitive: 'torus-ring', materialSlot: 'frame-dark', size: [0.12, 0.24, 0.24], position: [(pontX - pontW * 0.4), cy + 0.06, -(l * 0.5 - 0.06)] },
      // 10 Hazard Yellow Accent Plates (Trapezoids & Chamfered Octagons!)
      { id: 'yel-slope-l', name: '좌측 사다리꼴 전면 옐로우 장갑', partGroup: 'accent', primitive: 'trapezoid-prism', materialSlot: 'accent-paint', size: [pontW * 0.78, 0.07, l * 0.36], position: [-pontX, cy + h * 0.26, -l * 0.18] },
      { id: 'yel-slope-r', name: '우측 사다리꼴 전면 옐로우 장갑', partGroup: 'accent', primitive: 'trapezoid-prism', materialSlot: 'accent-paint', size: [pontW * 0.78, 0.07, l * 0.36], position: [pontX, cy + h * 0.26, -l * 0.18] },
      { id: 'yel-front-l', name: '전면 좌측 8각 옐로우 충격판', partGroup: 'accent', primitive: 'chamfer-octa', materialSlot: 'accent-paint', size: [pontW * 0.86, h * 0.42, 0.07], position: [-pontX, cy - 0.04, -l * 0.51] },
      { id: 'yel-front-r', name: '전면 우측 8각 옐로우 충격판', partGroup: 'accent', primitive: 'chamfer-octa', materialSlot: 'accent-paint', size: [pontW * 0.86, h * 0.42, 0.07], position: [pontX, cy - 0.04, -l * 0.51] },
      { id: 'yel-top-l', name: '상부 좌측 사다리꼴 옐로우 트림', partGroup: 'accent', primitive: 'trapezoid-prism', materialSlot: 'accent-paint', size: [w * 0.24, 0.05, l * 0.26], position: [-w * 0.3, cy + h * 0.5, l * 0.14] },
      { id: 'yel-top-r', name: '상부 우측 사다리꼴 옐로우 트림', partGroup: 'accent', primitive: 'trapezoid-prism', materialSlot: 'accent-paint', size: [w * 0.24, 0.05, l * 0.26], position: [w * 0.3, cy + h * 0.5, l * 0.14] },
      { id: 'yel-side-l', name: '좌측 8각 휠사이 옐로우 스커트', partGroup: 'accent', primitive: 'chamfer-octa', materialSlot: 'accent-paint', size: [0.06, h * 0.38, l * 0.24], position: [-(w * 0.5 + 0.13), cy - 0.06, l * 0.04] },
      { id: 'yel-side-r', name: '우측 8각 휠사이 옐로우 스커트', partGroup: 'accent', primitive: 'chamfer-octa', materialSlot: 'accent-paint', size: [0.06, h * 0.38, l * 0.24], position: [(w * 0.5 + 0.13), cy - 0.06, l * 0.04] },
      { id: 'yel-stripe-l', name: '좌측 상부 챔퍼 옐로우 스트라이프', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-paint', size: [0.05, 0.08, l * 0.54], position: [-w * 0.51, cy + h * 0.22, l * 0.16] },
      { id: 'yel-stripe-r', name: '우측 상부 챔퍼 옐로우 스트라이프', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-paint', size: [0.05, 0.08, l * 0.54], position: [w * 0.51, cy + h * 0.22, l * 0.16] },
      // Top Dark Steel Access Hatches, Vents & Hex Power Core (7 parts)
      { id: 'hatch-center-f', name: '상부 중앙 8각 ESC 점검 해치', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.34, 0.06, l * 0.22], position: [0, cy + h * 0.5, l * 0.08] },
      { id: 'hatch-center-r', name: '상부 후방 8각 배터리 점검 해치', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.34, 0.06, l * 0.22], position: [0, cy + h * 0.5, l * 0.34] },
      { id: 'hatch-side-l', name: '상부 좌측 육각 보조 정비 캡', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.22, 0.05, 0.2], position: [-w * 0.32, cy + h * 0.5, l * 0.38] },
      { id: 'hatch-side-r', name: '상부 우측 육각 보조 정비 캡', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.22, 0.05, 0.2], position: [w * 0.32, cy + h * 0.5, l * 0.38] },
      { id: 'vent-rear-l', name: '후방 좌측 각진 냉각 루버 벤트', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.24, 0.05, 0.18], position: [-w * 0.28, cy + h * 0.51, l * 0.4] },
      { id: 'vent-rear-r', name: '후방 우측 각진 냉각 루버 벤트', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.24, 0.05, 0.18], position: [w * 0.28, cy + h * 0.51, l * 0.4] },
      { id: 'power-link-cap', name: '상부 육각 메인 전원 링크 스위치', partGroup: 'internals', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [0.14, 0.07, 0.14], position: [0, cy + h * 0.52, l * 0.21] },
      // Side Wheel Skirt Guards + Rear Exhaust Cones (5 parts)
      { id: 'guard-l', name: '좌측 사다리꼴 휠사이 스커트', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [0.16, h * 0.48, l * 0.32], position: [-(w * 0.5 + 0.05), cy - 0.06, l * 0.04] },
      { id: 'guard-r', name: '우측 사다리꼴 휠사이 스커트', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [0.16, h * 0.48, l * 0.32], position: [(w * 0.5 + 0.05), cy - 0.06, l * 0.04] },
      { id: 'guard-cap-l', name: '좌측 스커트 상부 경사 웨지 캡', partGroup: 'armor', primitive: 'wedge', materialSlot: 'armor-secondary', size: [0.18, 0.07, l * 0.3], position: [-(w * 0.5 + 0.05), cy + h * 0.2, l * 0.04] },
      { id: 'guard-cap-r', name: '우측 스커트 상부 경사 웨지 캡', partGroup: 'armor', primitive: 'wedge', materialSlot: 'armor-secondary', size: [0.18, 0.07, l * 0.3], position: [(w * 0.5 + 0.05), cy + h * 0.2, l * 0.04] },
      { id: 'rear-thruster-c', name: '후방 중앙 원뿔대 냉각 배기 콘', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.22, 0.22, 0.14], position: [0, cy + 0.04, l * 0.54] },
      // Twin Machined Steel Ground Forks + Hex Mount Brackets + Hinge Pins (6 parts)
      { id: 'fork-l', name: '좌측 테이퍼 경사 강철 포크', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [0.18, 0.14, 0.78], position: [-pontX, 0.08, -(l * 0.5 + 0.38)] },
      { id: 'fork-r', name: '우측 테이퍼 경사 강철 포크', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [0.18, 0.14, 0.78], position: [pontX, 0.08, -(l * 0.5 + 0.38)] },
      { id: 'fork-mount-l', name: '좌측 포크 8각 볼트 브래킷', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [0.24, 0.18, 0.16], position: [-pontX, 0.18, -l * 0.52] },
      { id: 'fork-mount-r', name: '우측 포크 8각 볼트 브래킷', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [0.24, 0.18, 0.16], position: [pontX, 0.18, -l * 0.52] },
      { id: 'fork-pin-l', name: '좌측 포크 힌지 스틸 핀', partGroup: 'internals', primitive: 'cylinder', materialSlot: 'chrome-piston', size: [0.26, 0.06, 0.06], position: [-pontX, 0.16, -l * 0.52] },
      { id: 'fork-pin-r', name: '우측 포크 힌지 스틸 핀', partGroup: 'internals', primitive: 'cylinder', materialSlot: 'chrome-piston', size: [0.26, 0.06, 0.06], position: [pontX, 0.16, -l * 0.52] }
    );
  } else if (bp.chassisStyle === 'heavy-fortress') {
    // === TITAN HAMMER: 58 Multi-Shape Fortress Parts (Octagonal Turret, Truss Fenders, Ram Wedge, Rollbar) ===
    parts.push(
      { id: 'fort-core', name: '8각 중장갑 요새 메인 선체', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [w * 0.96, h, l * 0.92], position: [0, cy, 0] },
      { id: 'fort-skid', name: '하부 8각 AR500 방탄 바닥판', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.94, 0.09, l * 0.94], position: [0, cy - h * 0.46, 0] },
      { id: 'fort-turret-base', name: '상부 육각 해머 포탑 링 베이스', partGroup: 'chassis', primitive: 'hex-prism', materialSlot: 'armor-secondary', size: [w * 0.62, 0.16, w * 0.62], position: [0, cy + h * 0.52, 0.06] },
      { id: 'fort-turret-collar', name: '포탑 베어링 토러스 가드 링', partGroup: 'internals', primitive: 'torus-ring', materialSlot: 'steel-machined', size: [w * 0.58, 0.07, w * 0.58], position: [0, cy + h * 0.58, 0.06] },
      { id: 'fort-rollbar', name: '후방 아치형 곡관 티타늄 롤케이지', partGroup: 'armor', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [w * 0.72, 0.22, 0.16], position: [0, cy + h * 0.58, l * 0.36] },
      { id: 'fort-rear-bumper', name: '후방 사다리꼴 중장갑 리어 범퍼', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [w * 0.92, h * 0.5, 0.18], position: [0, cy - 0.04, l * 0.52] },
      { id: 'fort-exhaust-l', name: '후방 좌측 원뿔대 냉각 부스터', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.18, 0.18, 0.14], position: [-w * 0.28, cy + 0.08, l * 0.56] },
      { id: 'fort-exhaust-r', name: '후방 우측 원뿔대 냉각 부스터', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.18, 0.18, 0.14], position: [w * 0.28, cy + 0.08, l * 0.56] },
      { id: 'fort-tank-l', name: '좌측 고압 공압 해머 구동 탱크', partGroup: 'internals', primitive: 'capsule-tank', materialSlot: 'frame-dark', size: [0.22, 0.22, 0.54], position: [-w * 0.32, cy + 0.05, l * 0.16] },
      { id: 'fort-tank-r', name: '우측 고압 공압 해머 구동 탱크', partGroup: 'internals', primitive: 'capsule-tank', materialSlot: 'frame-dark', size: [0.22, 0.22, 0.54], position: [w * 0.32, cy + 0.05, l * 0.16] },
      { id: 'fort-hose-l', name: '좌측 포탑 공압 곡관 공급관', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'chrome-piston', size: [0.05, 0.24, 0.34], position: [-w * 0.22, cy + h * 0.32, l * 0.14] },
      { id: 'fort-hose-r', name: '우측 포탑 공압 곡관 공급관', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'chrome-piston', size: [0.05, 0.24, 0.34], position: [w * 0.22, cy + h * 0.32, l * 0.14] },
      // 4 Heavy Armored Truss Wheel Fenders + 4 Sloped Skirt Accents + 4 Corner Hex Pillars + Top Vents
      { id: 'fender-fl', name: '좌전륜 트러스 중장갑 휠 펜더', partGroup: 'armor', primitive: 'truss-plate', materialSlot: 'armor-secondary', size: [0.46, 0.12, 0.88], position: [-(w * 0.52 + 0.12), cy + h * 0.26, -wz] },
      { id: 'fender-fr', name: '우전륜 트러스 중장갑 휠 펜더', partGroup: 'armor', primitive: 'truss-plate', materialSlot: 'armor-secondary', size: [0.46, 0.12, 0.88], position: [(w * 0.52 + 0.12), cy + h * 0.26, -wz] },
      { id: 'fender-rl', name: '좌후륜 트러스 중장갑 휠 펜더', partGroup: 'armor', primitive: 'truss-plate', materialSlot: 'armor-secondary', size: [0.46, 0.12, 0.88], position: [-(w * 0.52 + 0.12), cy + h * 0.26, wz] },
      { id: 'fender-rr', name: '우후륜 트러스 중장갑 휠 펜더', partGroup: 'armor', primitive: 'truss-plate', materialSlot: 'armor-secondary', size: [0.46, 0.12, 0.88], position: [(w * 0.52 + 0.12), cy + h * 0.26, wz] },
      { id: 'fort-skirt-l', name: '좌측 사다리꼴 오렌지 경사 스커트', partGroup: 'accent', primitive: 'trapezoid-prism', materialSlot: 'accent-paint', size: [0.16, h * 0.52, l * 0.42], position: [-w * 0.54, cy - 0.06, 0] },
      { id: 'fort-skirt-r', name: '우측 사다리꼴 오렌지 경사 스커트', partGroup: 'accent', primitive: 'trapezoid-prism', materialSlot: 'accent-paint', size: [0.16, h * 0.52, l * 0.42], position: [w * 0.54, cy - 0.06, 0] },
      { id: 'fort-trim-fl', name: '전면 좌측 8각 오렌지 아머판', partGroup: 'accent', primitive: 'chamfer-octa', materialSlot: 'accent-paint', size: [w * 0.28, 0.07, l * 0.28], position: [-w * 0.3, cy + h * 0.48, -l * 0.28] },
      { id: 'fort-trim-fr', name: '전면 우측 8각 오렌지 아머판', partGroup: 'accent', primitive: 'chamfer-octa', materialSlot: 'accent-paint', size: [w * 0.28, 0.07, l * 0.28], position: [w * 0.3, cy + h * 0.48, -l * 0.28] },
      { id: 'fort-trim-rl', name: '후방 좌측 사다리꼴 포인트판', partGroup: 'accent', primitive: 'trapezoid-prism', materialSlot: 'accent-paint', size: [w * 0.26, 0.07, l * 0.24], position: [-w * 0.32, cy + h * 0.48, l * 0.32] },
      { id: 'fort-trim-rr', name: '후방 우측 사다리꼴 포인트판', partGroup: 'accent', primitive: 'trapezoid-prism', materialSlot: 'accent-paint', size: [w * 0.26, 0.07, l * 0.24], position: [w * 0.32, cy + h * 0.48, l * 0.32] },
      { id: 'fort-pillar-fl', name: '전방 좌측 육각 코너 범퍼 기둥', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.18, h * 0.8, 0.18], position: [-w * 0.46, cy, -l * 0.44] },
      { id: 'fort-pillar-fr', name: '전방 우측 육각 코너 범퍼 기둥', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.18, h * 0.8, 0.18], position: [w * 0.46, cy, -l * 0.44] },
      { id: 'fort-pillar-rl', name: '후방 좌측 육각 코너 범퍼 기둥', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.18, h * 0.8, 0.18], position: [-w * 0.46, cy, l * 0.44] },
      { id: 'fort-pillar-rr', name: '후방 우측 육각 코너 범퍼 기둥', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.18, h * 0.8, 0.18], position: [w * 0.46, cy, l * 0.44] },
      { id: 'fort-vent-l', name: '좌측 상부 각진 에어루버 벤트', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.22, 0.06, 0.28], position: [-w * 0.34, cy + h * 0.51, l * 0.06] },
      { id: 'fort-vent-r', name: '우측 상부 각진 에어루버 벤트', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.22, 0.06, 0.28], position: [w * 0.34, cy + h * 0.51, l * 0.06] },
      { id: 'fort-vent-rear', name: '후방 중앙 방열 루버 그릴', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [w * 0.46, 0.06, 0.2], position: [0, cy + h * 0.51, l * 0.38] },
      { id: 'fort-fender-trim-fl', name: '좌전륜 펜더 엣지 오렌지 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-paint', size: [0.05, 0.06, 0.72], position: [-(w * 0.52 + 0.32), cy + h * 0.26, -wz] },
      { id: 'fort-fender-trim-fr', name: '우전륜 펜더 엣지 오렌지 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-paint', size: [0.05, 0.06, 0.72], position: [(w * 0.52 + 0.32), cy + h * 0.26, -wz] },
      { id: 'fort-fender-trim-rl', name: '좌후륜 펜더 엣지 오렌지 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-paint', size: [0.05, 0.06, 0.72], position: [-(w * 0.52 + 0.32), cy + h * 0.26, wz] },
      { id: 'fort-fender-trim-rr', name: '우후륜 펜더 엣지 오렌지 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-paint', size: [0.05, 0.06, 0.72], position: [(w * 0.52 + 0.32), cy + h * 0.26, wz] },
      // 3-Piece Heavy Toothed Front Ram Wedge + Twin Hex Gussets + Lower Chin Teeth (11 parts)
      { id: 'fort-wedge-c', name: '전면 중앙 중장갑 강철 램 웨지', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [w * 0.52, h * 0.46, bp.wedgeLength * 0.72], position: [0, cy - wr + h * 0.24, -(l * 0.5 + bp.wedgeLength * 0.34)] },
      { id: 'fort-wedge-l', name: '전면 좌측 경사 강철 램 윙', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [w * 0.24, h * 0.46, bp.wedgeLength * 0.72], position: [-w * 0.38, cy - wr + h * 0.24, -(l * 0.5 + bp.wedgeLength * 0.34)] },
      { id: 'fort-wedge-r', name: '전면 우측 경사 강철 램 윙', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [w * 0.24, h * 0.46, bp.wedgeLength * 0.72], position: [w * 0.38, cy - wr + h * 0.24, -(l * 0.5 + bp.wedgeLength * 0.34)] },
      { id: 'fort-ram-tooth-1', name: '램 웨지 좌외측 톱니 범퍼 이빨', partGroup: 'armor', primitive: 'drum-tooth', materialSlot: 'accent-paint', size: [0.1, 0.14, 0.16], position: [-w * 0.36, cy - wr + 0.12, -(l * 0.5 + bp.wedgeLength * 0.65)] },
      { id: 'fort-ram-tooth-2', name: '램 웨지 좌내측 톱니 범퍼 이빨', partGroup: 'armor', primitive: 'drum-tooth', materialSlot: 'accent-paint', size: [0.1, 0.14, 0.16], position: [-w * 0.14, cy - wr + 0.12, -(l * 0.5 + bp.wedgeLength * 0.65)] },
      { id: 'fort-ram-tooth-3', name: '램 웨지 우내측 톱니 범퍼 이빨', partGroup: 'armor', primitive: 'drum-tooth', materialSlot: 'accent-paint', size: [0.1, 0.14, 0.16], position: [w * 0.14, cy - wr + 0.12, -(l * 0.5 + bp.wedgeLength * 0.65)] },
      { id: 'fort-ram-tooth-4', name: '램 웨지 우외측 톱니 범퍼 이빨', partGroup: 'armor', primitive: 'drum-tooth', materialSlot: 'accent-paint', size: [0.1, 0.14, 0.16], position: [w * 0.36, cy - wr + 0.12, -(l * 0.5 + bp.wedgeLength * 0.65)] },
      { id: 'fort-gusset-l', name: '웨지 좌측 삼각 트러스 보강대', partGroup: 'armor', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.06, 0.2, 0.45], position: [-w * 0.25, cy - 0.1, -(l * 0.5 + 0.22)] },
      { id: 'fort-gusset-r', name: '웨지 우측 삼각 트러스 보강대', partGroup: 'armor', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.06, 0.2, 0.45], position: [w * 0.25, cy - 0.1, -(l * 0.5 + 0.22)] },
      { id: 'fort-shock-l', name: '전면 좌측 램 충격흡수 코일', partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'chrome-piston', size: [0.08, 0.24, 0.08], position: [-w * 0.22, cy - 0.14, -l * 0.46] },
      { id: 'fort-shock-r', name: '전면 우측 램 충격흡수 코일', partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'chrome-piston', size: [0.08, 0.24, 0.08], position: [w * 0.22, cy - 0.14, -l * 0.46] }
    );
  } else if (bp.chassisStyle === 'twin-crusher') {
    // === VIPER SAW: 60 Multi-Shape Twin-Pod Saw Chassis Parts ===
    const podW = w * 0.34;
    const podX = w * 0.5 - podW * 0.5;
    parts.push(
      { id: 'viper-rear', name: '후방 8각 건메탈 파워트레인 코어', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [w * 0.96, h * 0.9, l * 0.46], position: [0, cy, l * 0.26] },
      { id: 'viper-skid', name: '하부 8각 저중심 카본 스키드판', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.92, 0.07, l * 0.92], position: [0, cy - h * 0.44, 0] },
      { id: 'viper-pod-l', name: '좌측 다각 압출 트윈 포드 암', partGroup: 'chassis', primitive: 'extruded-prism', materialSlot: 'armor-primary', size: [podW, h * 0.9, l * 0.58], position: [-podX, cy, -l * 0.22] },
      { id: 'viper-pod-r', name: '우측 다각 압출 트윈 포드 암', partGroup: 'chassis', primitive: 'extruded-prism', materialSlot: 'armor-primary', size: [podW, h * 0.9, l * 0.58], position: [podX, cy, -l * 0.22] },
      { id: 'viper-liner-l', name: '좌측 톱날 채널 삼각 트러스 내벽', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.05, h * 0.78, l * 0.54], position: [-(podX - podW * 0.48), cy, -l * 0.22] },
      { id: 'viper-liner-r', name: '우측 톱날 채널 삼각 트러스 내벽', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.05, h * 0.78, l * 0.54], position: [(podX - podW * 0.48), cy, -l * 0.22] },
      { id: 'viper-rail-l', name: '좌측 사다리꼴 슬로프 포드 커버', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [podW * 0.88, 0.07, l * 0.52], position: [-podX, cy + h * 0.34, -l * 0.2] },
      { id: 'viper-rail-r', name: '우측 사다리꼴 슬로프 포드 커버', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [podW * 0.88, 0.07, l * 0.52], position: [podX, cy + h * 0.34, -l * 0.2] },
      { id: 'viper-chain-l', name: '좌측 톱날 구동 체인 가드 튜브', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.06, 0.26, 0.72], position: [-0.18, cy + 0.14, -l * 0.14] },
      { id: 'viper-chain-r', name: '우측 톱날 구동 체인 가드 튜브', partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.06, 0.26, 0.72], position: [0.18, cy + 0.14, -l * 0.14] },
      { id: 'viper-motor-l', name: '좌측 캡슐 브러시리스 톱날 모터', partGroup: 'internals', primitive: 'capsule-tank', materialSlot: 'frame-dark', size: [0.22, 0.22, 0.48], position: [-w * 0.24, cy + 0.02, l * 0.16] },
      { id: 'viper-motor-r', name: '우측 캡슐 6S LiPo 고방전 팩', partGroup: 'internals', primitive: 'capsule-tank', materialSlot: 'frame-dark', size: [0.22, 0.22, 0.48], position: [w * 0.24, cy + 0.02, l * 0.16] },
      { id: 'viper-bearing-l', name: '좌측 톱날 토러스 베어링 하우징', partGroup: 'internals', primitive: 'torus-ring', materialSlot: 'steel-machined', size: [0.1, 0.26, 0.26], position: [-0.17, cy + 0.14, -(l * 0.5 - 0.05)] },
      { id: 'viper-bearing-r', name: '우측 톱날 토러스 베어링 하우징', partGroup: 'internals', primitive: 'torus-ring', materialSlot: 'steel-machined', size: [0.1, 0.26, 0.26], position: [0.17, cy + 0.14, -(l * 0.5 - 0.05)] },
      { id: 'viper-roll-arch', name: '상부 아치형 곡관 전복방지 롤바', partGroup: 'armor', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [w * 0.72, 0.22, 0.14], position: [0, cy + h * 0.54, l * 0.22] },
      { id: 'viper-rear-bumper', name: '후방 사다리꼴 스텔스 범퍼', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [w * 0.88, h * 0.4, 0.14], position: [0, cy - 0.06, l * 0.52] },
      { id: 'viper-exhaust-l', name: '후방 좌측 원뿔대 냉각 노즐', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.16, 0.16, 0.12], position: [-w * 0.26, cy + 0.04, l * 0.55] },
      { id: 'viper-exhaust-r', name: '후방 우측 원뿔대 냉각 노즐', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.16, 0.16, 0.12], position: [w * 0.26, cy + 0.04, l * 0.55] },
      { id: 'viper-vent-c', name: '후방 상부 방열 루버 그릴', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [w * 0.44, 0.05, 0.24], position: [0, cy + h * 0.48, l * 0.3] },
      { id: 'viper-vent-l', name: '좌측 측면 에어스쿠프 벤트', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.06, h * 0.3, 0.28], position: [-w * 0.5, cy + 0.06, l * 0.14] },
      { id: 'viper-vent-r', name: '우측 측면 에어스쿠프 벤트', partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.06, h * 0.3, 0.28], position: [w * 0.5, cy + 0.06, l * 0.14] },
      { id: 'viper-skirt-l', name: '좌측 사다리꼴 사이드 휠 스커트', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [0.12, h * 0.34, l * 0.34], position: [-w * 0.52, cy - 0.14, 0] },
      { id: 'viper-skirt-r', name: '우측 사다리꼴 사이드 휠 스커트', partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-secondary', size: [0.12, h * 0.34, l * 0.34], position: [w * 0.52, cy - 0.14, 0] },
      { id: 'viper-hatch-l', name: '후방 좌측 8각 정비 해치', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [0.24, 0.06, 0.24], position: [-w * 0.3, cy + h * 0.48, l * 0.3] },
      { id: 'viper-hatch-r', name: '후방 우측 8각 정비 해치', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [0.24, 0.06, 0.24], position: [w * 0.3, cy + h * 0.48, l * 0.3] },
      // 8 Glowing Emerald-Lime Neon Accents
      { id: 'viper-neon-in-l', name: '좌측 톱날 채널 에메랄드 광파이프', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.035, 0.04, l * 0.54], position: [-(podX - podW * 0.42), cy + h * 0.38, -l * 0.2] },
      { id: 'viper-neon-in-r', name: '우측 톱날 채널 에메랄드 광파이프', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.035, 0.04, l * 0.54], position: [(podX - podW * 0.42), cy + h * 0.38, -l * 0.2] },
      { id: 'viper-neon-out-l', name: '좌측 외곽 에메랄드 광파이프', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.035, 0.04, l * 0.54], position: [-(podX + podW * 0.42), cy + h * 0.34, -l * 0.2] },
      { id: 'viper-neon-out-r', name: '우측 외곽 에메랄드 광파이프', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.035, 0.04, l * 0.54], position: [(podX + podW * 0.42), cy + h * 0.34, -l * 0.2] },
      { id: 'viper-neon-side-l', name: '좌측 측면 8각 라임 네온 패치', partGroup: 'accent', primitive: 'chamfer-octa', materialSlot: 'accent-neon', size: [0.05, h * 0.2, 0.26], position: [-w * 0.53, cy - 0.06, -l * 0.14] },
      { id: 'viper-neon-side-r', name: '우측 측면 8각 라임 네온 패치', partGroup: 'accent', primitive: 'chamfer-octa', materialSlot: 'accent-neon', size: [0.05, h * 0.2, 0.26], position: [w * 0.53, cy - 0.06, -l * 0.14] },
      { id: 'viper-neon-tail-l', name: '후방 좌측 상단 라임 네온 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.22, 0.04, 0.06], position: [-w * 0.3, cy + h * 0.47, l * 0.48] },
      { id: 'viper-neon-tail-r', name: '후방 우측 상단 라임 네온 바', partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.22, 0.04, 0.06], position: [w * 0.3, cy + h * 0.47, l * 0.48] },
      // Twin Ground Forks + Hex Mounts + Hinge Pins + Shock Coils (10 parts)
      { id: 'viper-fork-l', name: '좌측 저상 스틸 지면 밀착 포크', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [0.18, 0.13, 0.84], position: [-podX, 0.07, -(l * 0.5 + 0.4)] },
      { id: 'viper-fork-r', name: '우측 저상 스틸 지면 밀착 포크', partGroup: 'armor', primitive: 'wedge', materialSlot: 'steel-machined', size: [0.18, 0.13, 0.84], position: [podX, 0.07, -(l * 0.5 + 0.4)] },
      { id: 'viper-fmount-l', name: '좌측 포크 8각 마운트 블록', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-secondary', size: [0.24, 0.18, 0.18], position: [-podX, 0.18, -l * 0.52] },
      { id: 'viper-fmount-r', name: '우측 포크 8각 마운트 블록', partGroup: 'armor', primitive: 'chamfer-octa', materialSlot: 'armor-secondary', size: [0.24, 0.18, 0.18], position: [podX, 0.18, -l * 0.52] },
      { id: 'viper-fpin-l', name: '좌측 포크 육각 스틸 힌지 핀', partGroup: 'internals', primitive: 'hex-prism', materialSlot: 'chrome-piston', size: [0.26, 0.06, 0.06], position: [-podX, 0.16, -l * 0.52] },
      { id: 'viper-fpin-r', name: '우측 포크 육각 스틸 힌지 핀', partGroup: 'internals', primitive: 'hex-prism', materialSlot: 'chrome-piston', size: [0.26, 0.06, 0.06], position: [podX, 0.16, -l * 0.52] },
      { id: 'viper-coil-l', name: '좌측 포크 리턴 코일 스프링', partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'accent-neon', size: [0.06, 0.2, 0.06], position: [-podX, 0.24, -l * 0.46] },
      { id: 'viper-coil-r', name: '우측 포크 리턴 코일 스프링', partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'accent-neon', size: [0.06, 0.2, 0.06], position: [podX, 0.24, -l * 0.46] },
      { id: 'viper-hex-bolt-l', name: '좌측 포드 상부 육각 체결 볼트', partGroup: 'internals', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [0.1, 0.08, 0.1], position: [-podX, cy + h * 0.4, -l * 0.34] },
      { id: 'viper-hex-bolt-r', name: '우측 포드 상부 육각 체결 볼트', partGroup: 'internals', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [0.1, 0.08, 0.1], position: [podX, cy + h * 0.4, -l * 0.34] }
    );
  } else {
    // === VORTEX RING (hex-shredder): 58 Multi-Shape 360° Ring-Spinner Core Parts ===
    parts.push(
      { id: 'vortex-core', name: '8각 로우프로파일 자이로 중심 코어', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'armor-primary', size: [w * 0.88, h * 0.84, l * 0.88], position: [0, cy - 0.02, 0] },
      { id: 'vortex-skid', name: '하부 8각 티타늄 슬립 스키드판', partGroup: 'chassis', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.86, 0.07, l * 0.86], position: [0, cy - h * 0.44, 0] },
      { id: 'vortex-dome', name: '상부 육각 경사 자이로 돔 하우징', partGroup: 'armor', primitive: 'hex-prism', materialSlot: 'armor-secondary', size: [w * 0.62, 0.24, w * 0.62], position: [0, cy + h * 0.44, 0] },
      { id: 'vortex-cap', name: '자이로 돔 원뿔대 센터 캡', partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.36, 0.16, 0.36], position: [0, cy + h * 0.62, 0] },
      { id: 'vortex-energy-ring-1', name: '상부 마젠타 에너지 토러스 링(외)', partGroup: 'accent', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [w * 0.68, 0.06, w * 0.68], position: [0, cy + h * 0.44, 0] },
      { id: 'vortex-energy-ring-2', name: '상부 마젠타 에너지 토러스 링(내)', partGroup: 'accent', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [w * 0.42, 0.05, w * 0.42], position: [0, cy + h * 0.58, 0] },
      { id: 'vortex-bearing-race', name: '대구경 링 스피너 슬루 베어링 레이스', partGroup: 'internals', primitive: 'torus-ring', materialSlot: 'steel-machined', size: [w * 0.86, 0.09, w * 0.86], position: [0, cy + 0.06, 0] },
      { id: 'vortex-top-truss', name: '내부 삼각 타공 자이로 보강 데크', partGroup: 'chassis', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [w * 0.72, 0.07, l * 0.72], position: [0, cy + h * 0.32, 0] },
      // 4 Radial Motor Capsules + 4 Curved Conduit Pipes + 4 Trapezoid Side Armor Shields + 4 Vents + 4 Neon Slits
      ...[0, 1, 2, 3].flatMap((i): RawShapeSpec[] => {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const c = Math.cos(a);
        const s = Math.sin(a);
        return [
          { id: `vortex-pod-${i}`, name: `방사형 캡슐 구동 모터 #${i + 1}`, partGroup: 'internals', primitive: 'capsule-tank', materialSlot: 'frame-dark', size: [0.16, 0.16, 0.4], position: [c * w * 0.28, cy, s * l * 0.28] },
          { id: `vortex-pipe-${i}`, name: `방사형 곡관 전력 케이블 튜브 #${i + 1}`, partGroup: 'internals', primitive: 'curved-tube', materialSlot: 'chrome-piston', size: [0.04, 0.18, 0.34], position: [c * w * 0.24, cy + h * 0.26, s * l * 0.24] },
          { id: `vortex-shield-${i}`, name: `사다리꼴 대각 스텔스 아머 #${i + 1}`, partGroup: 'armor', primitive: 'trapezoid-prism', materialSlot: 'armor-primary', size: [0.46, 0.12, 0.26], position: [c * w * 0.38, cy + h * 0.24, s * l * 0.38] },
          { id: `vortex-vent-${i}`, name: `방사형 방열 에어루버 벤트 #${i + 1}`, partGroup: 'armor', primitive: 'vent-grille', materialSlot: 'frame-dark', size: [0.22, 0.05, 0.16], position: [c * w * 0.34, cy + h * 0.38, s * l * 0.34] },
          { id: `vortex-neon-${i}`, name: `방사형 마젠타 광파이프 슬릿 #${i + 1}`, partGroup: 'accent', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.36, 0.035, 0.035], position: [c * w * 0.36, cy + h * 0.36, s * l * 0.36] },
          { id: `vortex-roller-${i}`, name: `링 지지 육각 가이드 롤러 #${i + 1}`, partGroup: 'internals', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [0.12, 0.14, 0.12], position: [c * w * 0.44, cy + 0.06, s * l * 0.44] },
          { id: `vortex-coil-${i}`, name: `링 충격 완충 코일 댐퍼 #${i + 1}`, partGroup: 'internals', primitive: 'helical-coil', materialSlot: 'accent-neon', size: [0.06, 0.18, 0.06], position: [c * w * 0.36, cy + 0.02, s * l * 0.36] },
          { id: `vortex-nozzle-${i}`, name: `코어 원뿔대 방열 배기 포트 #${i + 1}`, partGroup: 'armor', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.12, 0.12, 0.1], position: [c * w * 0.42, cy + 0.22, s * l * 0.42] },
        ];
      })
    );
  }

  // === 4 INDEPENDENT COMBAT WHEELS (Torus Beadlock + Hex Hub) + 4 STEEL DRIVE AXLES (8 parts) ===
  const wheelCoords: [string, string, number, number][] = [
    ['wheel-fl', '좌전륜 토러스 비드락 셰브론 휠', -wx, -wz],
    ['wheel-fr', '우전륜 토러스 비드락 셰브론 휠', wx, -wz],
    ['wheel-rl', '좌후륜 토러스 비드락 셰브론 휠', -wx, wz],
    ['wheel-rr', '우후륜 토러스 비드락 셰브론 휠', wx, wz],
  ];
  for (const [id, name, x, z] of wheelCoords) {
    parts.push(
      {
        id,
        name,
        partGroup: 'wheel',
        primitive: 'torus-ring',
        materialSlot: 'wheel-rim',
        size: [ww, wr * 2, wr * 2],
        position: [x, wr, z],
      },
      {
        id: `${id}-axle`,
        name: `${name.slice(0, 3)} 육각 스플라인 구동 액슬`,
        partGroup: 'internals',
        primitive: 'hex-prism',
        materialSlot: 'steel-machined',
        size: [0.26, 0.1, 0.1],
        position: [x - Math.sign(x) * (ww * 0.45), wr, z],
      }
    );
  }

  // === SEPARATED ARTICULATED WEAPON ASSEMBLY (7~10 sub-parts!) ===
  if (bp.weaponType === 'pneumatic-flipper') {
    const armLen = l * 0.64 * ws;
    parts.push(
      { id: 'wpn-flipper-deck', name: '삼각 경량 타공 트러스 플리퍼 갑판', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'armor-secondary', size: [w * 0.44 * ws, 0.08, armLen], position: [0, cy + h * 0.22, -l * 0.2] },
      { id: 'wpn-flipper-lip', name: '플리퍼 선단 강화 스틸 웨지 립', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'steel-machined', size: [w * 0.46 * ws, 0.07, 0.22], position: [0, cy - 0.04, -(l * 0.48)] },
      { id: 'wpn-flipper-trim-l', name: '플리퍼 좌측 광파이프 엣지 레일', partGroup: 'weapon', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.045, 0.09, armLen * 0.94], position: [-w * 0.23 * ws, cy + h * 0.22, -l * 0.2] },
      { id: 'wpn-flipper-trim-r', name: '플리퍼 우측 광파이프 엣지 레일', partGroup: 'weapon', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.045, 0.09, armLen * 0.94], position: [w * 0.23 * ws, cy + h * 0.22, -l * 0.2] },
      { id: 'wpn-flipper-rib-l', name: '플리퍼 하부 사다리꼴 좌측 보강리브', partGroup: 'weapon', primitive: 'trapezoid-prism', materialSlot: 'frame-dark', size: [0.06, 0.08, armLen * 0.85], position: [-w * 0.14 * ws, cy + h * 0.16, -l * 0.2] },
      { id: 'wpn-flipper-rib-r', name: '플리퍼 하부 사다리꼴 우측 보강리브', partGroup: 'weapon', primitive: 'trapezoid-prism', materialSlot: 'frame-dark', size: [0.06, 0.08, armLen * 0.85], position: [w * 0.14 * ws, cy + h * 0.16, -l * 0.2] },
      { id: 'wpn-flipper-clevis', name: '플리퍼 상단 육각 피스톤 클레비스', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [w * 0.36 * ws, 0.08, 0.12], position: [0, cy + h * 0.14, -l * 0.28] }
    );
  } else if (bp.weaponType === 'horizontal-spinner') {
    const barLen = 1.72 * ws;
    const zPos = -(l * 0.5 + 0.92 * ws);
    parts.push(
      { id: 'wpn-spin-hub', name: '스피너 육각 센터 베어링 허브', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.28, 0.28, 0.28], position: [0, cy - 0.08, zPos] },
      { id: 'wpn-spin-collar', name: '스피너 하부 토러스 스러스트 칼라', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'steel-machined', size: [0.34, 0.08, 0.34], position: [0, cy - 0.16, zPos] },
      { id: 'wpn-spin-bar', name: 'S7 공구강 다이아몬드 챔퍼 블레이드', partGroup: 'weapon', primitive: 'blade', materialSlot: 'steel-machined', size: [barLen, 0.12, 0.36 * ws], position: [0, cy - 0.08, zPos] },
      { id: 'wpn-spin-tip-l', name: '블레이드 좌측 삼각 챔퍼 타격날', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'chrome-piston', size: [0.36 * ws, 0.14, 0.32 * ws], position: [-barLen * 0.46, cy - 0.08, zPos] },
      { id: 'wpn-spin-tip-r', name: '블레이드 우측 삼각 챔퍼 타격날', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'chrome-piston', size: [0.36 * ws, 0.14, 0.32 * ws], position: [barLen * 0.46, cy - 0.08, zPos] },
      { id: 'wpn-spin-bolt-l', name: '블레이드 좌측 육각 밸런스 볼트', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.08, 0.16, 0.08], position: [-barLen * 0.32, cy - 0.08, zPos] },
      { id: 'wpn-spin-bolt-r', name: '블레이드 우측 육각 밸런스 볼트', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.08, 0.16, 0.08], position: [barLen * 0.32, cy - 0.08, zPos] }
    );
  } else if (bp.weaponType === 'vertical-drum') {
    const drumW = w * 0.46 * ws;
    const drumZ = -(l * 0.5 - 0.06);
    parts.push(
      { id: 'wpn-drum-core', name: '대구경 가공 강철 수직 드럼 로터', partGroup: 'weapon', primitive: 'cylinder', materialSlot: 'frame-dark', size: [drumW, 0.84 * ws, 0.84 * ws], position: [0, cy + 0.06, drumZ] },
      { id: 'wpn-drum-axle', name: '드럼 육각 메인 강철 구동축', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [drumW + 0.26, 0.22, 0.22], position: [0, cy + 0.06, drumZ] },
      { id: 'wpn-drum-cap-l', name: '드럼 좌측 원뿔 테이퍼 플랜지', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.06, 0.72 * ws, 0.72 * ws], position: [-drumW * 0.48, cy + 0.06, drumZ] },
      { id: 'wpn-drum-cap-r', name: '드럼 우측 원뿔 테이퍼 플랜지', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.06, 0.72 * ws, 0.72 * ws], position: [drumW * 0.48, cy + 0.06, drumZ] },
      { id: 'wpn-drum-teeth-1', name: '드럼 좌열 상부 후크 타격 이빨(x3)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'steel-machined', size: [0.13, 0.16, 0.18], position: [-drumW * 0.26, cy + 0.48, drumZ] },
      { id: 'wpn-drum-teeth-2', name: '드럼 좌열 하부 후크 타격 이빨(x3)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'steel-machined', size: [0.13, 0.16, 0.18], position: [-drumW * 0.26, cy - 0.36, drumZ] },
      { id: 'wpn-drum-teeth-3', name: '드럼 우열 상부 후크 타격 이빨(x3)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'steel-machined', size: [0.13, 0.16, 0.18], position: [drumW * 0.26, cy + 0.48, drumZ] },
      { id: 'wpn-drum-teeth-4', name: '드럼 우열 하부 후크 타격 이빨(x3)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'steel-machined', size: [0.13, 0.16, 0.18], position: [drumW * 0.26, cy - 0.36, drumZ] },
      { id: 'wpn-drum-rib-l', name: '드럼 중앙 토러스 보강 링(좌)', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'armor-secondary', size: [0.05, 0.86 * ws, 0.86 * ws], position: [-drumW * 0.12, cy + 0.06, drumZ] },
      { id: 'wpn-drum-rib-r', name: '드럼 중앙 토러스 보강 링(우)', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'armor-secondary', size: [0.05, 0.86 * ws, 0.86 * ws], position: [drumW * 0.12, cy + 0.06, drumZ] }
    );
  } else if (bp.weaponType === 'vertical-saw') {
    const sawR = Math.min(0.42 * ws, wr * 0.86);
    const sawZ = -(l * 0.5 - 0.05);
    parts.push(
      { id: 'wpn-saw-disc', name: '삼각 타공 경량 원형 톱날 디스크', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'steel-machined', size: [0.07, sawR * 2, sawR * 2], position: [0, cy + 0.14, sawZ] },
      { id: 'wpn-saw-hub', name: '톱날 중앙 육각 스플라인 허브', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.22, 0.26, 0.26], position: [0, cy + 0.14, sawZ] },
      { id: 'wpn-saw-ring', name: '톱날 외곽 강화 토러스 림 링', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [0.06, sawR * 1.65, sawR * 1.65], position: [0, cy + 0.14, sawZ] },
      { id: 'wpn-saw-axle', name: '톱날 메인 스틸 구동 샤프트', partGroup: 'weapon', primitive: 'cylinder', materialSlot: 'chrome-piston', size: [0.42, 0.12, 0.12], position: [0, cy + 0.14, sawZ] },
      { id: 'wpn-saw-teeth-q1', name: '원형 톱날 1사분면 후크 이빨(x4)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.08, 0.14, 0.14], position: [0, cy + 0.14 + sawR, sawZ] },
      { id: 'wpn-saw-teeth-q2', name: '원형 톱날 2사분면 후크 이빨(x4)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.08, 0.14, 0.14], position: [0, cy + 0.14, sawZ - sawR] },
      { id: 'wpn-saw-teeth-q3', name: '원형 톱날 3사분면 후크 이빨(x4)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.08, 0.14, 0.14], position: [0, cy + 0.14 - sawR, sawZ] },
      { id: 'wpn-saw-teeth-q4', name: '원형 톱날 4사분면 후크 이빨(x4)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.08, 0.14, 0.14], position: [0, cy + 0.14, sawZ + sawR] }
    );
  } else if (bp.weaponType === 'fullbody-spinner') {
    const ringR = (Math.max(w, l) * 0.55 + 0.18) * ws;
    parts.push(
      { id: 'wpn-ring-outer', name: '360° 외곽 중량 토러스 강철 링', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'steel-machined', size: [ringR * 2, 0.22, ringR * 2], position: [0, cy + 0.06, 0] },
      { id: 'wpn-ring-neon', name: '360° 링 상부 광파이프 에너지 림', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [ringR * 1.92, 0.05, ringR * 1.92], position: [0, cy + 0.18, 0] },
      { id: 'wpn-ring-spoke-1', name: '링 스피너 전후 트러스 스포크 빔', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'armor-secondary', size: [0.16, 0.07, ringR * 1.9], position: [0, cy + 0.06, 0] },
      { id: 'wpn-ring-spoke-2', name: '링 스피너 좌우 트러스 스포크 빔', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'armor-secondary', size: [ringR * 1.9, 0.07, 0.16], position: [0, cy + 0.06, 0] },
      { id: 'wpn-ring-tooth-n', name: '360° 링 북측 챔퍼 타격 이빨(x2)', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'chrome-piston', size: [0.24, 0.2, 0.28], position: [0, cy + 0.06, -ringR] },
      { id: 'wpn-ring-tooth-s', name: '360° 링 남측 챔퍼 타격 이빨(x2)', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'chrome-piston', size: [0.24, 0.2, 0.28], position: [0, cy + 0.06, ringR] },
      { id: 'wpn-ring-tooth-w', name: '360° 링 서측 챔퍼 타격 이빨(x2)', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'chrome-piston', size: [0.28, 0.2, 0.24], position: [-ringR, cy + 0.06, 0] },
      { id: 'wpn-ring-tooth-e', name: '360° 링 동측 챔퍼 타격 이빨(x2)', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'chrome-piston', size: [0.28, 0.2, 0.24], position: [ringR, cy + 0.06, 0] },
      { id: 'wpn-ring-hub', name: '360° 링 상부 육각 센터 록너트', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.34, 0.14, 0.34], position: [0, cy + 0.12, 0] },
      { id: 'wpn-ring-collar', name: '360° 링 하부 스틸 지지 칼라', partGroup: 'weapon', primitive: 'cylinder', materialSlot: 'steel-machined', size: [0.42, 0.08, 0.42], position: [0, cy + 0.02, 0] }
    );
  } else if (bp.weaponType === 'hammersaw') {
    const sawR = Math.min(0.46 * ws, 0.56);
    const armLen = (l * 0.72 + 0.38) * ws;
    parts.push(
      { id: 'wpn-hsaw-turret', name: '해머쏘 상단 육각 2축 스윙 터렛', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.44, 0.28, 0.42], position: [0, cy + h * 0.52, l * 0.14] },
      { id: 'wpn-hsaw-gear', name: '해머쏘 암 구동 스퍼 기어 스프로킷', partGroup: 'weapon', primitive: 'gear-cog', materialSlot: 'chrome-piston', size: [0.1, 0.34, 0.34], position: [0.22, cy + h * 0.52, l * 0.14] },
      { id: 'wpn-hsaw-arm-l', name: '해머쏘 좌측 트러스 스윙 붐 암', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.06, 0.22, armLen], position: [-0.14, cy + h * 0.66, -armLen * 0.38] },
      { id: 'wpn-hsaw-arm-r', name: '해머쏘 우측 트러스 스윙 붐 암', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.06, 0.22, armLen], position: [0.14, cy + h * 0.66, -armLen * 0.38] },
      { id: 'wpn-hsaw-spine', name: '해머쏘 곡관 고강성 메인 스윙 스파인', partGroup: 'weapon', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.14, 0.32, armLen], position: [0, cy + h * 0.72, -armLen * 0.42] },
      { id: 'wpn-hsaw-belt', name: '해머쏘 선단 톱날 고속 구동 체인 벨트', partGroup: 'weapon', primitive: 'chain-belt', materialSlot: 'frame-dark', size: [0.07, 0.14, armLen * 0.88], position: [0.16, cy + h * 0.64, -armLen * 0.4] },
      { id: 'wpn-hsaw-disc', name: '해머쏘 선단 고속 회전 원형 톱날 디스크', partGroup: 'weapon', primitive: 'blade', materialSlot: 'steel-machined', size: [0.08, sawR * 2, sawR * 2], position: [0, cy + h * 0.38, -armLen * 0.86] },
      { id: 'wpn-hsaw-ring', name: '해머쏘 톱날 외곽 발광 밸런스 토러스 링', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [0.06, sawR * 1.65, sawR * 1.65], position: [0, cy + h * 0.38, -armLen * 0.86] },
      { id: 'wpn-hsaw-hub', name: '해머쏘 선단 육각 고속 베어링 허브', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'chrome-piston', size: [0.28, 0.22, 0.22], position: [0, cy + h * 0.38, -armLen * 0.86] },
      { id: 'wpn-hsaw-teeth-1', name: '해머쏘 톱날 비대칭 절단 후크 이빨(상)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.09, 0.16, 0.16], position: [0, cy + h * 0.38 + sawR, -armLen * 0.86] },
      { id: 'wpn-hsaw-teeth-2', name: '해머쏘 톱날 비대칭 절단 후크 이빨(하)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.09, 0.16, 0.16], position: [0, cy + h * 0.38 - sawR, -armLen * 0.86] },
      { id: 'wpn-hsaw-guard', name: '해머쏘 상부 반원형 에어로 톱날 가드', partGroup: 'weapon', primitive: 'fin-blade', materialSlot: 'armor-secondary', size: [0.16, 0.22, 0.56 * ws], position: [0, cy + h * 0.68, -armLen * 0.78] }
    );
  } else if (bp.weaponType === 'articulated-spinner') {
    const discR = Math.min(0.42 * ws, 0.52);
    parts.push(
      { id: 'wpn-aspin-hinge', name: '관절 스피너 리프팅 육각 메인 축', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [w * 0.58, 0.18, 0.18], position: [0, cy + h * 0.34, -l * 0.15] },
      { id: 'wpn-aspin-arm-l', name: '좌측 리프팅 스피너 트러스 포크 암', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.08, 0.18, 1.12 * ws], position: [-w * 0.22, cy + 0.16, -l * 0.52] },
      { id: 'wpn-aspin-arm-r', name: '우측 리프팅 스피너 트러스 포크 암', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.08, 0.18, 1.12 * ws], position: [w * 0.22, cy + 0.16, -l * 0.52] },
      { id: 'wpn-aspin-belt', name: '스피너 동력 전달 체인 벨트', partGroup: 'weapon', primitive: 'chain-belt', materialSlot: 'frame-dark', size: [0.06, 0.12, 0.96 * ws], position: [w * 0.24, cy + 0.16, -l * 0.52] },
      { id: 'wpn-aspin-disc', name: '선단 고속 회전 수직 플라이휠 디스크', partGroup: 'weapon', primitive: 'blade', materialSlot: 'steel-machined', size: [0.09, discR * 2, discR * 2], position: [0, cy + 0.1, -(l * 0.5 + 0.48 * ws)] },
      { id: 'wpn-aspin-ring', name: '플라이휠 외곽 발광 토러스 밸런스 링', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [0.06, discR * 1.65, discR * 1.65], position: [0, cy + 0.1, -(l * 0.5 + 0.48 * ws)] },
      { id: 'wpn-aspin-teeth', name: '플라이휠 타격 후크 이빨(x6)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.1, 0.18, 0.18], position: [0, cy + 0.1 + discR, -(l * 0.5 + 0.48 * ws)] }
    );
  } else if (bp.weaponType === 'photo-custom-weapon') {
    if (bp.freeformAssembly && bp.freeformAssembly.weaponJoints.length > 0) {
      // Exact open-ended freeform parts extracted from the uploaded photo / Vision AI!
      for (const jSpec of bp.freeformAssembly.weaponJoints) {
        for (const p of jSpec.parts) {
          parts.push({
            id: p.id,
            name: `${jSpec.name} · ${p.name}`,
            partGroup: 'weapon',
            primitive: p.primitive,
            materialSlot: p.isEmissive ? 'accent-neon' : 'steel-machined',
            structuralCategory: p.structuralCategory,
            durabilityHp: p.durabilityHp,
            size: p.size,
            position: [
              jSpec.pivot[0] + p.position[0],
              cy + jSpec.pivot[1] + p.position[1],
              jSpec.pivot[2] + p.position[2],
            ],
            rotation: p.rotation,
          });
        }
      }
    } else {
      const sw = bp.scratchWeapon;
      const armLen = (sw?.armLength ?? 1.4) * ws;
      const headR = (sw?.headRadius ?? 0.38) * ws;
      parts.push(
        { id: 'wpn-cust-turret', name: '사진 추출 커스텀 무기 육각 마운트 허브', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.38, 0.24, 0.38], position: [0, cy + h * 0.46, 0] },
        { id: 'wpn-cust-gear', name: '커스텀 무기 기어 감속 스프로킷', partGroup: 'weapon', primitive: 'gear-cog', materialSlot: 'chrome-piston', size: [0.09, 0.3, 0.3], position: [0.2, cy + h * 0.46, 0] },
        { id: 'wpn-cust-arm', name: '사진 윤곽 맞춤 아치형 메인 무기 암', partGroup: 'weapon', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.14, 0.24, armLen], position: [0, cy + h * 0.52, -armLen * 0.45] },
        { id: 'wpn-cust-brace-l', name: '커스텀 무기 좌측 트러스 보강 리브', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.06, 0.2, armLen * 0.78], position: [-0.14, cy + h * 0.5, -armLen * 0.4] },
        { id: 'wpn-cust-brace-r', name: '커스텀 무기 우측 트러스 보강 리브', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.06, 0.2, armLen * 0.78], position: [0.14, cy + h * 0.5, -armLen * 0.4] },
        { id: 'wpn-cust-head', name: '사진 추출 커스텀 선단 타격·절단 헤드', partGroup: 'weapon', primitive: 'blade', materialSlot: 'steel-machined', size: [0.14, headR * 2, headR * 2], position: [0, cy + h * 0.3, -armLen * 0.9] },
        { id: 'wpn-cust-ring', name: '커스텀 무기 선단 발광 에너지 링', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [0.06, headR * 1.6, headR * 1.6], position: [0, cy + h * 0.3, -armLen * 0.9] },
        { id: 'wpn-cust-fin', name: '커스텀 무기 선단 스윕 핀 날개', partGroup: 'weapon', primitive: 'fin-blade', materialSlot: 'chrome-piston', size: [0.1, headR * 1.2, headR * 1.2], position: [0, cy + h * 0.46, -armLen * 0.85] }
      );
    }
  } else if (bp.weaponType === 'hydraulic-crusher') {
    parts.push(
      { id: 'wpn-crush-hinge', name: '유압 크러셔 육각 메인 힌지 블록', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.46, 0.24, 0.34], position: [0, cy + h * 0.52, l * 0.14] },
      { id: 'wpn-crush-jaw-main', name: '고압 유압 곡관 상부 크러셔 턱 암', partGroup: 'weapon', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.22, 0.45, 1.55 * ws], position: [0, cy + h * 0.62, -0.45] },
      { id: 'wpn-crush-rib-l', name: '크러셔 턱 좌측 삼각 트러스 보강판', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.06, 0.28, 1.15 * ws], position: [-0.15, cy + h * 0.6, -0.42] },
      { id: 'wpn-crush-rib-r', name: '크러셔 턱 우측 삼각 트러스 보강판', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.06, 0.28, 1.15 * ws], position: [0.15, cy + h * 0.6, -0.42] },
      { id: 'wpn-crush-tooth', name: '크러셔 선단 텅스텐 관통 송곳니', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'chrome-piston', size: [0.22 * ws, 0.56 * ws, 0.22 * ws], position: [0, cy + h * 0.22, -l * 0.52] },
      { id: 'wpn-crush-piston', name: '20톤 고압 크러셔 유압 실린더', partGroup: 'weapon', primitive: 'piston', materialSlot: 'chrome-piston', size: [0.14, 0.62, 0.14], position: [0, cy + h * 0.34, l * 0.22] }
    );
  } else if (bp.weaponType === 'lifter-arm') {
    parts.push(
      { id: 'wpn-lift-shaft', name: '4절 리프터 육각 메인 힌지 축', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'steel-machined', size: [w * 0.62, 0.14, 0.14], position: [0, cy + h * 0.32, -l * 0.18] },
      { id: 'wpn-lift-arm-l', name: '좌측 트러스 리프터 링크 암', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.1, 0.18, 1.15 * ws], position: [-w * 0.24, cy + 0.1, -l * 0.45] },
      { id: 'wpn-lift-arm-r', name: '우측 트러스 리프터 링크 암', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'accent-paint', size: [0.1, 0.18, 1.15 * ws], position: [w * 0.24, cy + 0.1, -l * 0.45] },
      { id: 'wpn-lift-crossbar', name: '리프터 전면 가로 타이바', partGroup: 'weapon', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.68, 0.12, 0.16], position: [0, cy - 0.04, -(l * 0.5 + 0.35 * ws)] },
      { id: 'wpn-lift-fork-l', name: '좌측 강화강 리프팅 포크 타인', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'chrome-piston', size: [0.14, 0.12, 0.72 * ws], position: [-w * 0.24, cy - 0.14, -(l * 0.5 + 0.62 * ws)] },
      { id: 'wpn-lift-fork-r', name: '우측 강화강 리프팅 포크 타인', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'chrome-piston', size: [0.14, 0.12, 0.72 * ws], position: [w * 0.24, cy - 0.14, -(l * 0.5 + 0.62 * ws)] }
    );
  } else if (bp.weaponType === 'flamethrower-wedge') {
    parts.push(
      { id: 'wpn-flame-wedge', name: '고열 내화 AR500 전면 돌격 웨지', partGroup: 'weapon', primitive: 'wedge', materialSlot: 'steel-machined', size: [w * 0.88, h * 0.44, 0.72 * ws], position: [0, cy - 0.12, -(l * 0.5 + 0.25 * ws)] },
      { id: 'wpn-flame-tank', name: '고압 프로판 연료 캡슐 탱크', partGroup: 'weapon', primitive: 'capsule-tank', materialSlot: 'accent-paint', size: [w * 0.46, 0.24, 0.24], position: [0, cy + h * 0.28, -l * 0.32] },
      { id: 'wpn-flame-nozzle-l', name: '좌측 트윈 화염방사 원뿔 노즐', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'chrome-piston', size: [0.16, 0.16, 0.44 * ws], position: [-w * 0.24, cy + 0.16, -(l * 0.5 + 0.22 * ws)] },
      { id: 'wpn-flame-nozzle-r', name: '우측 트윈 화염방사 원뿔 노즐', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'chrome-piston', size: [0.16, 0.16, 0.44 * ws], position: [w * 0.24, cy + 0.16, -(l * 0.5 + 0.22 * ws)] },
      { id: 'wpn-flame-jet-l', name: '좌측 고온 플라즈마 화염 방사구', partGroup: 'weapon', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.18, 0.18, 0.85 * ws], position: [-w * 0.24, cy + 0.16, -(l * 0.5 + 0.78 * ws)] },
      { id: 'wpn-flame-jet-r', name: '우측 고온 플라즈마 화염 방사구', partGroup: 'weapon', primitive: 'neon-strip', materialSlot: 'accent-neon', size: [0.18, 0.18, 0.85 * ws], position: [w * 0.24, cy + 0.16, -(l * 0.5 + 0.78 * ws)] }
    );
  } else if (bp.weaponType === 'twin-vertical-disc') {
    const discR = Math.min(0.42 * ws, wr * 0.88);
    const discZ = -(l * 0.5 - 0.04);
    parts.push(
      { id: 'wpn-tdisc-axle', name: '트윈 디스크 고강성 스틸 공유 축', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'chrome-piston', size: [w * 0.58, 0.14, 0.14], position: [0, cy + 0.12, discZ] },
      { id: 'wpn-tdisc-l', name: '좌측 고에너지 수직 플라이휠 디스크', partGroup: 'weapon', primitive: 'chamfer-octa', materialSlot: 'steel-machined', size: [0.09, discR * 2, discR * 2], position: [-w * 0.22, cy + 0.12, discZ] },
      { id: 'wpn-tdisc-r', name: '우측 고에너지 수직 플라이휠 디스크', partGroup: 'weapon', primitive: 'chamfer-octa', materialSlot: 'steel-machined', size: [0.09, discR * 2, discR * 2], position: [w * 0.22, cy + 0.12, discZ] },
      { id: 'wpn-tdisc-ring-l', name: '좌측 디스크 외곽 토러스 밸런스 링', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [0.07, discR * 1.65, discR * 1.65], position: [-w * 0.22, cy + 0.12, discZ] },
      { id: 'wpn-tdisc-ring-r', name: '우측 디스크 외곽 토러스 밸런스 링', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [0.07, discR * 1.65, discR * 1.65], position: [w * 0.22, cy + 0.12, discZ] },
      { id: 'wpn-tdisc-teeth-l', name: '좌측 디스크 비대칭 후크 타격날(x4)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.1, 0.18, 0.18], position: [-w * 0.22, cy + 0.12 + discR, discZ] },
      { id: 'wpn-tdisc-teeth-r', name: '우측 디스크 비대칭 후크 타격날(x4)', partGroup: 'weapon', primitive: 'drum-tooth', materialSlot: 'chrome-piston', size: [0.1, 0.18, 0.18], position: [w * 0.22, cy + 0.12 + discR, discZ] }
    );
  } else if (bp.weaponType === 'ramming-spike') {
    parts.push(
      { id: 'wpn-spike-housing', name: '전면 공압 왕복 램 가이드 하우징', partGroup: 'weapon', primitive: 'chamfer-octa', materialSlot: 'frame-dark', size: [w * 0.44, 0.28, 0.56], position: [0, cy + 0.04, -(l * 0.5 - 0.05)] },
      { id: 'wpn-spike-piston', name: '고압 공압 돌격 펀처 피스톤 로드', partGroup: 'weapon', primitive: 'piston', materialSlot: 'chrome-piston', size: [0.16, 0.16, 0.85 * ws], position: [0, cy + 0.04, -(l * 0.5 + 0.32 * ws)] },
      { id: 'wpn-spike-main', name: '중앙 티타늄 원뿔 관통 창끝 스파이크', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'steel-machined', size: [0.24 * ws, 0.24 * ws, 0.88 * ws], position: [0, cy + 0.04, -(l * 0.5 + 0.78 * ws)] },
      { id: 'wpn-spike-sub-l', name: '좌측 보조 돌격 스파이크 창', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'accent-paint', size: [0.14 * ws, 0.14 * ws, 0.58 * ws], position: [-w * 0.22, cy - 0.02, -(l * 0.5 + 0.52 * ws)] },
      { id: 'wpn-spike-sub-r', name: '우측 보조 돌격 스파이크 창', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'accent-paint', size: [0.14 * ws, 0.14 * ws, 0.58 * ws], position: [w * 0.22, cy - 0.02, -(l * 0.5 + 0.52 * ws)] },
      { id: 'wpn-spike-collar', name: '스파이크 충격 흡수 토러스 칼라', partGroup: 'weapon', primitive: 'torus-ring', materialSlot: 'accent-neon', size: [0.3, 0.3, 0.08], position: [0, cy + 0.04, -(l * 0.5 + 0.34 * ws)] }
    );
  } else {
    parts.push(
      { id: 'wpn-hammer-turret', name: '상단 육각 해머 회전 터렛 하우징', partGroup: 'weapon', primitive: 'hex-prism', materialSlot: 'frame-dark', size: [0.36, 0.24, 0.36], position: [0, cy + h * 0.56, 0.12] },
      { id: 'wpn-hammer-shaft', name: '강철 곡관 스윙 해머 메인 암', partGroup: 'weapon', primitive: 'curved-tube', materialSlot: 'steel-machined', size: [0.14, 0.14, 1.65 * ws], position: [0, cy + h * 0.65, -0.65] },
      { id: 'wpn-hammer-brace', name: '해머 암 삼각 트러스 보강 리브', partGroup: 'weapon', primitive: 'truss-plate', materialSlot: 'frame-dark', size: [0.18, 0.08, 1.1 * ws], position: [0, cy + h * 0.72, -0.5] },
      { id: 'wpn-hammer-head', name: '8각 챔퍼 중량 픽액스 해머 헤드', partGroup: 'weapon', primitive: 'chamfer-octa', materialSlot: 'accent-paint', size: [0.38 * ws, 0.62 * ws, 0.4 * ws], position: [0, cy + h * 0.5, -1.5] },
      { id: 'wpn-hammer-spike', name: '해머 선단 원뿔 텅스텐 스파이크', partGroup: 'weapon', primitive: 'tapered-cone', materialSlot: 'chrome-piston', size: [0.2 * ws, 0.42 * ws, 0.2 * ws], position: [0, cy + h * 0.1, -1.5] }
    );
  }

  return parts.map((p) => {
    const structuralCategory =
      p.structuralCategory ?? classifyStructuralCategory(p.id, p.partGroup, p.primitive);
    const durabilityHp =
      p.durabilityHp ?? computeBlockDurabilityHp(structuralCategory, p.size, p.partGroup);
    return {
      ...p,
      structuralCategory,
      durabilityHp,
    };
  });
}

function buildBlueprintFromVisionResult(
  v: VisionFreeformResult,
  imageUrl: string,
  meta: {
    id: string;
    name: string;
    modelLabel: string;
    summaryPrefix: string;
    pass1Report?: string;
    isCustomUpload: boolean;
    accentIsEmissive?: boolean;
    accentPlacement?: string;
  }
): RobotCADBlueprint {
  const maxWheelR =
    v.wheels.length > 0
      ? Math.max(...v.wheels.map((wh) => wh.radius))
      : Math.round(Math.max(0.28, Math.min(0.5, v.chassisHeight * 0.58)) * 100) / 100;
  const avgWheelW =
    v.wheels.length > 0
      ? Math.round((v.wheels.reduce((s, wh) => s + wh.width, 0) / v.wheels.length) * 100) / 100
      : 0.28;

  const freeformAssembly = {
    summary: `${meta.summaryPrefix}${v.notes}`,
    source: 'vision-ai-freeform' as const,
    chassisBlocks: v.chassisBlocks,
    wheels: v.wheels,
    weaponJoints: v.weaponJoints,
  };

  const materialProfile: MaterialAnalysisProfile = {
    finish: v.finish,
    finishLabel: finishLabelOf(v.finish),
    metalness: v.finish === 'brushed-gunmetal' ? 0.78 : v.finish === 'matte-titanium' ? 0.48 : 0.64,
    roughness: v.finish === 'brushed-gunmetal' ? 0.34 : v.finish === 'matte-titanium' ? 0.56 : 0.32,
    wearIntensity: 0.35,
    accentIsEmissive: meta.accentIsEmissive ?? true,
    accentPlacementSummary:
      meta.accentPlacement ?? '대형 비전 AI가 사진에서 직접 설계한 부위별 도장·발광 포인트',
  };

  const base: Omit<RobotCADBlueprint, 'partsList'> = {
    id: meta.id,
    name: (v.robotName && v.robotName.trim()) || meta.name,
    sourceImageUrl: imageUrl,
    freeformAssembly,
    scratchBlocks: v.chassisBlocks,
    wheelStyle: 'standard-4wd',
    secondaryAttachment: 'none',
    recognitionReport: {
      isCustomUpload: meta.isCustomUpload,
      detectedAspect: Math.round((v.chassisLength / Math.max(0.2, v.chassisHeight)) * 100) / 100,
      silhouetteFillRatio: 100,
      detectedWeaponLabel:
        v.weaponJoints.length > 0
          ? v.weaponJoints.map((j) => j.name).join(' + ')
          : '대형 AI 직접 설계 무기',
      detectedStyleLabel: `${meta.modelLabel} 백지 CAD 도면 직접 설계`,
      detectedWheelLabel: `자유 배치 구동부 ${v.wheels.length}모듈 (최대 Ø${(maxWheelR * 2).toFixed(2)}m)`,
      dominantColorsHex: [v.primaryHex, v.secondaryHex, v.accentHex],
      analysisChecklist: v.analysisChecklist,
      pass1Report: meta.pass1Report,
      analysisEngine: 'vision-ai-freeform',
      confidenceNote: freeformAssembly.summary,
    },
    palette: {
      primary: v.primaryHex,
      secondary: v.secondaryHex,
      accent: v.accentHex,
      rim: v.accentHex,
      rimInner: '#1b222c',
    },
    materialProfile,
    chassisStyle: 'photo-scratch',
    chassisWidth: v.chassisWidth,
    chassisHeight: v.chassisHeight,
    chassisLength: v.chassisLength,
    groundClearance: 0.1,
    hasFrontWedge: false,
    wedgeLength: 0.7,
    hasGroundForks: false,
    wheelRadius: maxWheelR,
    wheelWidth: avgWheelW,
    wheelTrackOffset: 0.04,
    wheelBaseRatio: 0.64,
    weaponType: 'photo-custom-weapon',
    weaponScale: 1.0,
    massKg: Math.round(34 + v.chassisWidth * v.chassisLength * 2.4),
    armorHp: 540,
  };

  return {
    ...base,
    partsList: buildDetailedPartsList(base),
  };
}

/**
 * Analyzes an uploaded AI BattleBot photo (or upgraded reference preset) into a full 3D CAD Blueprint.
 */
export async function analyzePhotoToCADBlueprint(
  imageUrl: string,
  options: {
    id?: string;
    name: string;
    hintText?: string;
    isPreset?: boolean;
    visionAI?: VisionAIConfig;
    styleOverride?: CADChassisStyle;
    weaponOverride?: CADWeaponType;
    finishOverride?: SurfaceFinish;
    hasWedgeOverride?: boolean;
    hasForksOverride?: boolean;
    accentIsEmissive?: boolean;
    accentPlacement?: string;
  }
): Promise<RobotCADBlueprint> {
  // === USER UPLOADED PHOTO: 100% PURE LARGE VISION AI 2-PASS PARAMETRIC BLUEPRINT (ZERO PRESET MATCHING!) ===
  if (!options.isPreset) {
    const pureRes = await requestPureVisionBlueprint(imageUrl, options.hintText ?? '');
    return buildBlueprintFromVisionResult(pureRes.result, imageUrl, {
      id: options.id ?? `pure-cad-${Date.now().toString(36)}`,
      name: options.name.trim() || 'AI BLUEPRINT BOT',
      modelLabel: pureRes.model,
      summaryPrefix: `[${pureRes.provider}:${pureRes.model} · ${pureRes.elapsedSec}s] `,
      pass1Report: pureRes.pass1Report,
      isCustomUpload: true,
    });
  }

  // === UPGRADED AI PRESETS (Generated from the new photorealistic photos!) ===
  const presetKey = (options.id ?? '').replace(/^enemy-/, '');
  const presetPayload = (upgradedPresetsRaw as Record<string, unknown>)[presetKey];
  if (presetPayload && typeof presetPayload === 'object') {
    const parsed = parseVisionCADJson(JSON.stringify(presetPayload), 'gemini-3-flash-preview');
    if (parsed) {
      return buildBlueprintFromVisionResult(parsed, imageUrl, {
        id: options.id ?? presetKey,
        name: options.name.trim() || parsed.robotName || presetKey,
        modelLabel: 'gemini-3-flash-preview',
        summaryPrefix: '[실사 기반 Vision AI 설계] ',
        isCustomUpload: false,
        accentIsEmissive: options.accentIsEmissive,
        accentPlacement: options.accentPlacement,
      });
    }
  }

  // === BUILT-IN REFERENCE PRESETS (Precision 57~66 Part Hand-Tuned CAD Archetypes!) ===
  let img: HTMLImageElement | null = null;
  try {
    img = await loadImage(imageUrl);
  } catch {
    img = null;
  }

  const W = 128;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  if (img) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    const scale = Math.min(W / Math.max(1, img.naturalWidth || img.width), H / Math.max(1, img.naturalHeight || img.height));
    const dw = Math.round((img.naturalWidth || img.width) * scale);
    const dh = Math.round((img.naturalHeight || img.height) * scale);
    ctx.drawImage(img, Math.floor((W - dw) / 2), Math.floor((H - dh) / 2), dw, dh);
  }
  const { data } = ctx.getImageData(0, 0, W, H);

  const cv = classifyRobotFromImageData(
    data,
    W,
    H,
    `${options.name} ${options.hintText ?? ''}`
  );

  const weaponType: CADWeaponType = options.weaponOverride ?? cv.detectedWeapon;
  const chassisStyle: CADChassisStyle = options.styleOverride ?? cv.detectedStyle;
  const finish: SurfaceFinish = options.finishOverride ?? cv.finish;

  let primary = cv.primary;
  let secondary = cv.secondary;
  let accent = cv.accent;

  if (chassisStyle === 'heavy-fortress') {
    primary = '#464d42';
    secondary = '#5a6354';
    accent = '#f59e0b';
  } else if (chassisStyle === 'twin-crusher') {
    primary = '#4a535e';
    secondary = '#64707d';
    accent = '#22c55e';
  } else if (chassisStyle === 'hex-shredder') {
    primary = '#422766';
    secondary = '#5c368f';
    accent = '#e879f9';
  } else if (chassisStyle === 'compact-brawler') {
    primary = '#2458b8';
    secondary = '#1d438a';
  }

  const props = getChassisProportions(chassisStyle);
  const aspectClamped = Math.max(0.88, Math.min(1.24, cv.aspect));
  const chassisWidth =
    chassisStyle === 'hex-shredder'
      ? props.chassisWidth
      : Math.round((props.chassisWidth + (aspectClamped - 1) * 0.16) * 100) / 100;
  const chassisLength =
    chassisStyle === 'hex-shredder'
      ? props.chassisLength
      : Math.round((props.chassisLength - (aspectClamped - 1) * 0.12) * 100) / 100;
  const chassisHeight = props.chassisHeight;
  const wheelRadius = props.wheelRadius;
  const wheelWidth = props.wheelWidth;
  const wheelTrackOffset = props.wheelTrackOffset;
  const wheelBaseRatio = props.wheelBaseRatio;

  const materialProfile: MaterialAnalysisProfile = {
    finish,
    finishLabel: finishLabelOf(finish),
    metalness: finish === 'brushed-gunmetal' ? 0.78 : finish === 'matte-titanium' ? 0.48 : 0.64,
    roughness: finish === 'brushed-gunmetal' ? 0.34 : finish === 'matte-titanium' ? 0.56 : 0.32,
    wearIntensity: Math.min(0.85, Math.max(0.2, cv.lumStd * 2.2)),
    accentIsEmissive: options.accentIsEmissive ?? cv.accentIsEmissive,
    accentPlacementSummary:
      options.accentPlacement ??
      (chassisStyle === 'low-stealth'
        ? '10개 패널 이음새 네온 슬릿 · 스피너 붐 테두리'
        : chassisStyle === 'compact-brawler'
        ? '전면·측면·상부 10개 포인트 장갑판 · 비드락 휠 림'
        : chassisStyle === 'heavy-fortress'
        ? '측면 경사 스커트 · 휠 펜더 트림 · 오버헤드 해머 헤드'
        : chassisStyle === 'twin-crusher'
        ? '트윈포드 광파이프 레일 · 톱날 림 · 4휠 비드락'
        : chassisStyle === 'hex-shredder'
        ? '상부 자이로 에너지 링 · 외곽 360° 회전 링 포인트'
        : '좌우 이중 경사 레일 · 측면 패치 · 플리퍼 엣지 · 휠 림'),
  };

  const base: Omit<RobotCADBlueprint, 'partsList'> = {
    id: options.id ?? `cad-${Date.now().toString(36)}`,
    name: options.name.trim() || 'CUSTOM CAD BOT',
    sourceImageUrl: imageUrl,
    wheelStyle: 'standard-4wd',
    secondaryAttachment: 'none',
    palette: {
      primary,
      secondary,
      accent,
      rim: chassisStyle === 'low-stealth' ? '#1e242d' : accent,
      rimInner: chassisStyle === 'compact-brawler' ? primary : '#1b222c',
    },
    materialProfile,
    chassisStyle,
    chassisWidth,
    chassisHeight,
    chassisLength,
    groundClearance: 0.12,
    hasFrontWedge: options.hasWedgeOverride ?? cv.hasFrontWedge,
    wedgeLength: 0.84,
    hasGroundForks: options.hasForksOverride ?? cv.hasGroundForks,
    wheelRadius,
    wheelWidth,
    wheelTrackOffset,
    wheelBaseRatio,
    weaponType,
    weaponScale: 1.0,
    massKg: Math.round(34 + chassisWidth * chassisLength * 2.4),
    armorHp: chassisStyle === 'heavy-fortress' ? 600 : 520,
  };

  return {
    ...base,
    partsList: buildDetailedPartsList(base),
  };
}
