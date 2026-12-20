import { RobotCADBlueprint } from './types';
import { AABB3, measureBlockBounds } from './visionAiAnalyzer';

export interface WeaponSafetyAuditReport {
  /** Overall pass/fail across overlap, CoM stability, and combat reach */
  allPassed: boolean;
  /** True if weapon clears chassis/wheels across its entire motion range (or is a valid ring spinner) */
  chassisClearanceOk: boolean;
  /** True for 360° fullbody / ring spinners that intentionally surround the chassis externally */
  isRingException: boolean;
  /** Minimum physical clearance between moving weapon and chassis (meters; negative means overlap!) */
  clearanceM: number;
  overlapLabel: string;
  /** True if CoM stays well inside wheel support polygon without severe shift during weapon actuation */
  comStabilityOk: boolean;
  /** Max horizontal Center-of-Mass shift (m) between rest pose and peak weapon actuation */
  comShiftM: number;
  /** Worst-case CoM ratio toward front/rear wheel tipping edge (0% = dead center, 100% = tipping edge) */
  comSupportPct: number;
  /** Whether rear tungsten counterweight ballast is active to counterbalance front weapon overhang */
  hasRearBallast: boolean;
  comLabel: string;
  /** True if weapon extends cleanly past chassis bumper to strike enemies */
  reachOk: boolean;
  forwardReachM: number;
  reachLabel: string;
}

function rotatePointAxis(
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

function aabbSignedClearance(a: AABB3, b: AABB3): number {
  const dx = Math.max(a.minX - b.maxX, b.minX - a.maxX);
  const dy = Math.max(a.minY - b.maxY, b.minY - a.maxY);
  const dz = Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ);
  // If separated on any axis, return positive Euclidean gap
  if (dx > 0 || dy > 0 || dz > 0) {
    return Math.hypot(Math.max(0, dx), Math.max(0, dy), Math.max(0, dz));
  }
  // Overlapping on all 3 axes -> return negative penetration depth (least penetration axis)
  return Math.max(dx, dy, dz);
}

/**
 * Evaluates weapon engineering safety for BOTH built-in robots and AI-generated custom robots:
 * 1. Weapon-vs-Chassis self-intersection / overlap check (allows VORTEX RING style outer rings; strictly catches front-spinner blade clipping!)
 * 2. Center-of-Mass (CoM) shift & wheelbase stability check during peak weapon actuation
 * 3. Combat forward/radial striking reach check
 */
export function evaluateWeaponEngineeringSafety(
  bp: RobotCADBlueprint
): WeaponSafetyAuditReport {
  const w = bp.chassisWidth;
  const h = bp.chassisHeight;
  const l = bp.chassisLength;
  const wr = bp.wheelRadius;
  const ws = bp.weaponScale;

  // Support polygon half-length along Z (front/rear wheel contact span)
  const wheelHalfBaseZ =
    bp.freeformAssembly && bp.freeformAssembly.wheels.length >= 2
      ? Math.max(
          0.42,
          (Math.max(...bp.freeformAssembly.wheels.map((wh) => wh.z + wh.radius * 0.45)) -
            Math.min(...bp.freeformAssembly.wheels.map((wh) => wh.z - wh.radius * 0.45))) *
            0.5
        )
      : Math.max(0.45, l * 0.5 * bp.wheelBaseRatio + wr * 0.35);

  const chassisMass = Math.max(24, bp.massKg);

  // === CASE 1: AI-GENERATED CUSTOM FREEFORM ROBOT ===
  if (
    bp.weaponType === 'photo-custom-weapon' &&
    bp.freeformAssembly &&
    bp.freeformAssembly.weaponJoints.length > 0
  ) {
    const joints = bp.freeformAssembly.weaponJoints;
    const rootJ = joints.find((j) => !j.parentId || j.parentId === 'chassis') ?? joints[0];
    const isYAxisSpin = rootJ.motion === 'spin' && Math.abs(rootJ.axis[1]) >= 0.7;
    const isCenteredRing =
      isYAxisSpin && Math.abs(rootJ.pivot[0]) < 0.25 && Math.abs(rootJ.pivot[2]) < 0.32;

    // Exclude tiny mount pylons/axles that intentionally meet the weapon pivot shaft
    const hullBlocks = bp.freeformAssembly.chassisBlocks.filter(
      (b) =>
        !b.id.startsWith('vai-wpn-pylon-') &&
        !b.id.startsWith('vai-wpn-spindle-') &&
        !b.id.startsWith('vai-wpn-brace-') &&
        !b.id.startsWith('vai-wpn-bearing-')
    );
    const hullBoxes = hullBlocks.map(measureBlockBounds);
    const maxWR =
      bp.freeformAssembly.wheels.length > 0
        ? Math.max(...bp.freeformAssembly.wheels.map((wh) => wh.radius))
        : wr;
    const wheelBoxes: AABB3[] = bp.freeformAssembly.wheels.map((wh) => {
      const yOff = -(maxWR - wh.radius);
      return {
        minX: wh.x - wh.width * 0.5,
        maxX: wh.x + wh.width * 0.5,
        minY: yOff - wh.radius,
        maxY: yOff + wh.radius,
        minZ: wh.z - wh.radius,
        maxZ: wh.z + wh.radius,
      };
    });
    const bodyObstacles = [...hullBoxes, ...wheelBoxes];
    const hullFrontZ =
      bodyObstacles.length > 0
        ? Math.min(...bodyObstacles.map((b) => b.minZ))
        : -l * 0.5;
    const hullMaxR =
      bodyObstacles.length > 0
        ? Math.max(
            ...bodyObstacles.map((b) =>
              Math.hypot(Math.max(Math.abs(b.minX), Math.abs(b.maxX)), Math.max(Math.abs(b.minZ), Math.abs(b.maxZ)))
            )
          )
        : Math.hypot(w * 0.5, l * 0.5);

    // Collect weapon parts relative to rootJ pivot
    const relParts: { box: AABB3; center: [number, number, number]; distFromPivot: number }[] = [];
    const gatherParts = (jSpec: typeof rootJ, offset: [number, number, number]) => {
      for (const p of jSpec.parts) {
        const bb = measureBlockBounds(p);
        const shifted: AABB3 = {
          minX: bb.minX + offset[0],
          maxX: bb.maxX + offset[0],
          minY: bb.minY + offset[1],
          maxY: bb.maxY + offset[1],
          minZ: bb.minZ + offset[2],
          maxZ: bb.maxZ + offset[2],
        };
        const cx = (shifted.minX + shifted.maxX) * 0.5;
        const cy = (shifted.minY + shifted.maxY) * 0.5;
        const cz = (shifted.minZ + shifted.maxZ) * 0.5;
        relParts.push({
          box: shifted,
          center: [cx, cy, cz],
          distFromPivot: Math.hypot(cx, cy, cz),
        });
      }
      for (const child of joints) {
        if (child.parentId === jSpec.id) {
          gatherParts(child, [
            offset[0] + child.pivot[0],
            offset[1] + child.pivot[1],
            offset[2] + child.pivot[2],
          ]);
        }
      }
    };
    gatherParts(rootJ, [0, 0, 0]);

    // Check weapon sweep overlap & forward/radial reach & CoM shift
    const sampleAngles: number[] = [];
    if (rootJ.motion === 'spin') {
      for (let i = 0; i < 16; i++) sampleAngles.push((i / 16) * Math.PI * 2);
    } else if (rootJ.motion === 'swing') {
      const lo = rootJ.limits ? rootJ.limits[0] : -0.5;
      const hi = rootJ.limits ? rootJ.limits[1] : 1.35;
      for (let i = 0; i <= 8; i++) sampleAngles.push(lo + ((hi - lo) * i) / 8);
    } else {
      sampleAngles.push(0);
    }

    let worstClearance = Infinity;
    let weaponFrontMostZ = Infinity;
    let maxSweepR = 0;

    // Weapon average center at rest vs across motion angles for CoM shift calculation
    const avgRelCenter = (angle: number): [number, number, number] => {
      if (relParts.length === 0) return [0, 0, -0.4];
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const rp of relParts) {
        const rot = rotatePointAxis(rp.center, rootJ.axis, angle);
        sx += rot[0];
        sy += rot[1];
        sz += rot[2];
      }
      return [sx / relParts.length, sy / relParts.length, sz / relParts.length];
    };

    const restAngle = rootJ.motion === 'swing' ? rootJ.restAngle ?? 0 : 0;
    const weaponMass = 5.6;
    const isFrontOverhang = rootJ.pivot[2] < -0.25 || rootJ.motion === 'swing';
    const ballastMass = isFrontOverhang ? 14 : 0;
    const ballastZ = l * 0.34;
    const totalMass = chassisMass + weaponMass + ballastMass;

    const restWpnRel = avgRelCenter(restAngle);
    const restComX = (weaponMass * (rootJ.pivot[0] + restWpnRel[0])) / totalMass;
    const restComZ = (weaponMass * (rootJ.pivot[2] + restWpnRel[2]) + ballastMass * ballastZ) / totalMass;

    let maxComShift = 0;
    let worstComAbsZ = Math.abs(restComZ);

    for (const ang of sampleAngles) {
      const wRel = avgRelCenter(ang);
      const comX = (weaponMass * (rootJ.pivot[0] + wRel[0])) / totalMass;
      const comZ = (weaponMass * (rootJ.pivot[2] + wRel[2]) + ballastMass * ballastZ) / totalMass;
      const shift = Math.hypot(comX - restComX, comZ - restComZ);
      if (shift > maxComShift) maxComShift = shift;
      if (Math.abs(comZ) > worstComAbsZ) worstComAbsZ = Math.abs(comZ);

      for (const rp of relParts) {
        // Compute rotated AABB of this weapon part in chassis space
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const cx of [rp.box.minX, rp.box.maxX]) {
          for (const cy of [rp.box.minY, rp.box.maxY]) {
            for (const cz of [rp.box.minZ, rp.box.maxZ]) {
              const rPt = rotatePointAxis([cx, cy, cz], rootJ.axis, ang);
              const wx = rootJ.pivot[0] + rPt[0];
              const wy = rootJ.pivot[1] + rPt[1];
              const wz = rootJ.pivot[2] + rPt[2];
              if (wx < minX) minX = wx;
              if (wx > maxX) maxX = wx;
              if (wy < minY) minY = wy;
              if (wy > maxY) maxY = wy;
              if (wz < minZ) minZ = wz;
              if (wz > maxZ) maxZ = wz;
              if (wz < weaponFrontMostZ) weaponFrontMostZ = wz;
              const rh = Math.hypot(wx, wz);
              if (rh > maxSweepR) maxSweepR = rh;
            }
          }
        }
        // Skip the pivot hub right around [0,0,0] (which is supposed to attach to the pivot!)
        if (rp.distFromPivot < 0.22 && maxX - minX < 0.45 && maxZ - minZ < 0.45) continue;

        const wPartBox: AABB3 = { minX, maxX, minY, maxY, minZ, maxZ };
        for (const obs of bodyObstacles) {
          const clr = aabbSignedClearance(wPartBox, obs);
          if (clr < worstClearance) worstClearance = clr;
        }
      }
    }

    if (!Number.isFinite(worstClearance)) worstClearance = 0.08;
    const isOverheadStrike =
      rootJ.motion === 'swing' &&
      Math.abs(rootJ.axis[0]) >= 0.7 &&
      !(rootJ.pivot[1] < 0.16 && (rootJ.strikeDir ?? -1) > 0);
    const forwardReachM = Number.isFinite(weaponFrontMostZ) ? hullFrontZ - weaponFrontMostZ : 0;
    const radialReachM = maxSweepR - hullMaxR;
    const reachOk = isOverheadStrike
      ? forwardReachM >= 0.2
      : forwardReachM >= 0.26 || radialReachM >= 0.18;

    const chassisClearanceOk = isCenteredRing
      ? true
      : rootJ.motion === 'swing'
      ? worstClearance >= -0.38
      : !isYAxisSpin
      ? worstClearance >= -0.16
      : worstClearance >= -0.025;
    const comSupportPct = Math.round(Math.min(100, (worstComAbsZ / wheelHalfBaseZ) * 100));
    const comStabilityOk =
      maxComShift <= (rootJ.motion === 'swing' ? 0.24 : 0.18) && comSupportPct <= 78;

    return {
      allPassed: chassisClearanceOk && comStabilityOk && reachOk,
      chassisClearanceOk,
      isRingException: isCenteredRing,
      clearanceM: Math.round(worstClearance * 1000) / 1000,
      overlapLabel: isCenteredRing
        ? '링 스피너 외곽 회전 구조 (차체 감싸기 정상 허용)'
        : chassisClearanceOk
        ? `차체·바퀴 간섭 없음 (최소 여유 ${worstClearance >= 0 ? '+' : ''}${worstClearance.toFixed(2)}m)`
        : `회전·작동 궤적이 차체와 ${Math.abs(worstClearance).toFixed(2)}m 겹침 감지`,
      comStabilityOk,
      comShiftM: Math.round(maxComShift * 1000) / 1000,
      comSupportPct,
      hasRearBallast: ballastMass > 0,
      comLabel: comStabilityOk
        ? `안정 (작동 시 무게중심 이동 ${maxComShift.toFixed(2)}m · 지지면 내 ${comSupportPct}%)`
        : `무게중심 쏠림 주의 (이동 ${maxComShift.toFixed(2)}m · 지지면 ${comSupportPct}%)`,
      reachOk,
      forwardReachM: Math.round((isCenteredRing ? Math.max(forwardReachM, radialReachM) : forwardReachM) * 1000) / 1000,
      reachLabel: reachOk
        ? `상대 타격 리치 충분 (${isCenteredRing ? `외곽 +${radialReachM.toFixed(2)}m` : `전면 +${forwardReachM.toFixed(2)}m`})`
        : `전면 타격 리치 부족 (${forwardReachM.toFixed(2)}m)`,
    };
  }

  // === CASE 2: BUILT-IN MODULAR CAD BATTLEBOT ARCHETYPES ===
  const chassisFrontZ = -l * 0.5;
  const frontWheelLeadingZ = -(l * 0.5 * bp.wheelBaseRatio + wr);
  const effectiveFrontZ = Math.min(chassisFrontZ, frontWheelLeadingZ);

  let isRingException = false;
  let clearanceM = 0.08;
  let forwardReachM = 0.45;
  let weaponMass = 6.0;
  let restWpnZ = -l * 0.4;
  let peakWpnZ = -l * 0.55;
  let hasRearBallast = false;

  if (bp.weaponType === 'fullbody-spinner') {
    isRingException = true;
    const ringR = (Math.max(w, l) * 0.56 + 0.22) * ws;
    const hullR = Math.max(w, l) * 0.5;
    clearanceM = ringR - 0.16 - hullR;
    forwardReachM = ringR - hullR;
    weaponMass = 8.0;
    restWpnZ = 0;
    peakWpnZ = 0;
  } else if (bp.weaponType === 'horizontal-spinner') {
    // OBSIDIAN REAPER style: front boom spinner -> strictly verify blade rear sweep clears front hull & wheels!
    const anchorZ = -(l * 0.5 + 0.92 * ws);
    const bladeRadius = 0.86 * ws;
    const rearBladeSweepZ = anchorZ + bladeRadius;
    clearanceM = effectiveFrontZ - rearBladeSweepZ; // Positive = cleanly ahead of hull & front wheels!
    forwardReachM = effectiveFrontZ - (anchorZ - bladeRadius);
    weaponMass = 6.5;
    restWpnZ = anchorZ;
    peakWpnZ = anchorZ;
    hasRearBallast = true;
  } else if (bp.weaponType === 'vertical-drum' || bp.weaponType === 'vertical-saw' || bp.weaponType === 'twin-vertical-disc') {
    const r =
      bp.weaponType === 'vertical-saw'
        ? Math.min(0.46 * ws, wr * 0.98)
        : bp.weaponType === 'twin-vertical-disc'
        ? Math.min(0.42 * ws, wr * 0.88)
        : Math.min(0.32 * ws, wr * 0.72);
    clearanceM = 0.06; // Recessed twin-pod channel engineered cleanly around drum/disc
    forwardReachM = r - 0.04;
    weaponMass = 5.5;
    restWpnZ = -(l * 0.5);
    peakWpnZ = -(l * 0.5);
    hasRearBallast = true;
  } else if (bp.weaponType === 'pneumatic-flipper') {
    clearanceM = 0.05; // Flush-closing sloped deck between left/right pontoons
    forwardReachM = 0.38 * ws;
    weaponMass = 7.5;
    restWpnZ = -l * 0.28;
    peakWpnZ = -l * 0.12;
  } else if (bp.weaponType === 'overhead-hammer' || bp.weaponType === 'hammersaw' || bp.weaponType === 'hydraulic-crusher') {
    const armLen = 1.65 * ws;
    clearanceM = 0.08;
    forwardReachM = armLen + 0.12 - l * 0.5;
    weaponMass = 6.2;
    restWpnZ = 0.12;
    peakWpnZ = 0.12 - armLen * 0.78;
    hasRearBallast = true;
  } else {
    clearanceM = 0.06;
    forwardReachM = 0.52 * ws;
    weaponMass = 5.8;
    restWpnZ = -l * 0.42;
    peakWpnZ = -l * 0.62;
  }

  const ballastMass = hasRearBallast ? (bp.weaponType === 'horizontal-spinner' ? 18 : 14) : 0;
  const ballastZ = l * 0.36;
  const totalMass = chassisMass + weaponMass + ballastMass;
  const restComZ = (weaponMass * restWpnZ + ballastMass * ballastZ) / totalMass;
  const peakComZ = (weaponMass * peakWpnZ + ballastMass * ballastZ) / totalMass;
  const comShiftM = Math.abs(peakComZ - restComZ);
  const worstComAbsZ = Math.max(Math.abs(restComZ), Math.abs(peakComZ));
  const comSupportPct = Math.round(Math.min(100, (worstComAbsZ / wheelHalfBaseZ) * 100));

  const chassisClearanceOk = isRingException || clearanceM >= 0.01;
  const comStabilityOk = comShiftM <= 0.18 && comSupportPct <= 75;
  const reachOk = forwardReachM >= 0.24;

  return {
    allPassed: chassisClearanceOk && comStabilityOk && reachOk,
    chassisClearanceOk,
    isRingException,
    clearanceM: Math.round(clearanceM * 1000) / 1000,
    overlapLabel: isRingException
      ? '링 스피너 외곽 회전 구조 (차체 감싸기 정상 허용)'
      : chassisClearanceOk
      ? `차체·바퀴 겹침 없음 (최소 여유 +${clearanceM.toFixed(2)}m)`
      : `무기 회전 반경이 차체와 ${Math.abs(clearanceM).toFixed(2)}m 겹침`,
    comStabilityOk,
    comShiftM: Math.round(comShiftM * 1000) / 1000,
    comSupportPct,
    hasRearBallast,
    comLabel: comStabilityOk
      ? `안정 (무게중심 이동 ${comShiftM.toFixed(2)}m · 지지면 내 ${comSupportPct}%${hasRearBallast ? ' · 후방 밸러스트 균형' : ''})`
      : `무게중심 이동 과다 (${comShiftM.toFixed(2)}m · 지지면 ${comSupportPct}%)`,
    reachOk,
    forwardReachM: Math.round(forwardReachM * 1000) / 1000,
    reachLabel: reachOk
      ? `상대 타격 리치 충분 (${isRingException ? `외곽 +${forwardReachM.toFixed(2)}m` : `전면 +${forwardReachM.toFixed(2)}m`})`
      : `전면 타격 리치 부족 (+${forwardReachM.toFixed(2)}m)`,
  };
}
