import { CADWeaponType } from './types';

export interface CombatDamageInput {
  tagA: string;
  tagB: string;
  normalImpulse: number;
  impactSpeed: number;
  playerLinearSpeed: number;
  enemyLinearSpeed: number;
  playerWeaponType: CADWeaponType;
  enemyWeaponType: CADWeaponType;
  /** Actual relative angular speed (rad/s) of player's weapon rotor/blade */
  playerWeaponSpinSpeed: number;
  /** Actual relative angular speed (rad/s) of enemy's weapon rotor/blade */
  enemyWeaponSpinSpeed: number;
  /** False once the primary weapon breaks off (prevents phantom mid-air hits!) */
  playerWeaponOperational: boolean;
  enemyWeaponOperational: boolean;
  /** True for overhead downward-striking weapons (hammers, hammersaws, crushers) */
  playerWeaponIsOverheadStrike?: boolean;
  enemyWeaponIsOverheadStrike?: boolean;
  /** Real-time downward swing power ratio (0..1+); >= 0.80 triggers 2x overhead slam damage */
  playerOverheadPowerRatio?: number;
  enemyOverheadPowerRatio?: number;
}

export interface CombatDamageResult {
  enemyDamageImpulse: number;
  playerDamageImpulse: number;
  /** Landing/fall impact shock directed specifically at Suspension & Wheels! */
  enemyLandingShockImpulse: number;
  playerLandingShockImpulse: number;
  reason: 'none' | 'weapon' | 'high-speed' | 'landing-shock';
}

/** Minimum relative approach speed (m/s) for non-weapon chassis collisions to deal damage */
export const HIGH_SPEED_RAM_THRESHOLD_MS = 6.2;
/** Minimum impulse (N*s) for high-speed chassis ramming damage */
export const HIGH_SPEED_MIN_IMPULSE = 48;
/** Minimum angular speed (rad/s) required for spinning blades/drums/saws/rings to deal cutting damage */
export const SPINNER_MIN_OMEGA_RADS = 12.0;
/** Minimum relative contact speed (m/s) for overhead hammer swing strike */
export const HAMMER_MIN_SPEED_MS = 2.4;
/** Minimum crash/drop speed (m/s) for floor landing shock onto suspension & wheels */
export const ENV_LANDING_SHOCK_SPEED_MS = 4.6;
export const ENV_LANDING_SHOCK_MIN_IMPULSE = 42;
/** Wall collision shock multiplier (1% of normal -> hitting arena walls barely hurts at all!) */
export const WALL_SHOCK_MULTIPLIER = 0.01;

function isSpinningWeapon(wt: CADWeaponType): boolean {
  return (
    wt === 'horizontal-spinner' ||
    wt === 'vertical-drum' ||
    wt === 'vertical-saw' ||
    wt === 'fullbody-spinner' ||
    wt === 'twin-vertical-disc'
  );
}

function isCompoundSwingSpinner(wt: CADWeaponType): boolean {
  return wt === 'hammersaw' || wt === 'articulated-spinner' || wt === 'photo-custom-weapon';
}

function isNonDirectDamageLifter(wt: CADWeaponType): boolean {
  return wt === 'pneumatic-flipper' || wt === 'lifter-arm';
}

/**
 * Evaluates whether a 3D physics collision should inflict localized block damage:
 * 1. Pneumatic Flipper: deals ZERO direct contact damage (it launches opponents airborne!).
 * 2. Floor/Wall Fall & Landing Shock: slamming into the floor/wall at >= 4.2 m/s (after being flipped/launched)
 *    inflicts focused landing shock directly into Suspension & Wheels (`suspension-wheel`)!
 * 3. Spinning Blades/Drums/Saws/Rings: deal weapon damage ONLY when operational AND actually spinning (>= 12 rad/s)!
 * 4. Overhead Hammer: deals weapon damage ONLY when operational AND swinging down fast (>= 2.4 m/s)!
 * 5. Destroyed Weapons (`operational === false`): NEVER deal ghost/phantom damage!
 * 6. High-Speed Chassis Rams: deal kinetic damage ONLY at >= 5.5 m/s; slow bumps deal ZERO damage!
 */
export function evaluateCombatImpactDamage(input: CombatDamageInput): CombatDamageResult {
  const {
    tagA,
    tagB,
    normalImpulse,
    impactSpeed,
    playerLinearSpeed,
    enemyLinearSpeed,
    playerWeaponType,
    enemyWeaponType,
    playerWeaponSpinSpeed,
    enemyWeaponSpinSpeed,
    playerWeaponOperational,
    enemyWeaponOperational,
    playerWeaponIsOverheadStrike,
    enemyWeaponIsOverheadStrike,
    playerOverheadPowerRatio,
    enemyOverheadPowerRatio,
  } = input;

  const isPlayerA = tagA.startsWith('player');
  const isPlayerB = tagB.startsWith('player');
  const isEnemyA = tagA.startsWith('enemy');
  const isEnemyB = tagB.startsWith('enemy');
  const isWallHit = tagA === 'wall' || tagB === 'wall';
  const isFloorHit = tagA === 'floor' || tagB === 'floor';

  let enemyDamageImpulse = 0;
  let playerDamageImpulse = 0;
  let enemyLandingShockImpulse = 0;
  let playerLandingShockImpulse = 0;
  let reason: CombatDamageResult['reason'] = 'none';

  // Case 1A: Robot vs Arena Wall -> Reduced to ~1% (100 -> 1) so wall bumps NEVER wreck wheels/armor!
  if (isWallHit) {
    if (impactSpeed >= ENV_LANDING_SHOCK_SPEED_MS && normalImpulse >= ENV_LANDING_SHOCK_MIN_IMPULSE) {
      const tinyWallShock = normalImpulse * WALL_SHOCK_MULTIPLIER;
      if (isEnemyA || isEnemyB) {
        enemyLandingShockImpulse = tinyWallShock;
      } else if (isPlayerA || isPlayerB) {
        playerLandingShockImpulse = tinyWallShock;
      }
      // Keep reason='none' when wall shock is tiny (< 2) so walls don't spam sparks or break wheels!
      if (tinyWallShock >= 2.5) reason = 'landing-shock';
    }
    return {
      enemyDamageImpulse: 0,
      playerDamageImpulse: 0,
      enemyLandingShockImpulse,
      playerLandingShockImpulse,
      reason,
    };
  }

  // Case 1B: Robot vs Steel Floor — Fall & Landing Shock focused on Suspension & Wheels!
  if (
    isFloorHit &&
    impactSpeed >= ENV_LANDING_SHOCK_SPEED_MS &&
    normalImpulse >= ENV_LANDING_SHOCK_MIN_IMPULSE
  ) {
    const shockScale = Math.min(2.0, 0.72 + (impactSpeed - ENV_LANDING_SHOCK_SPEED_MS) * 0.2);
    if (isEnemyA || isEnemyB) {
      enemyLandingShockImpulse = normalImpulse * shockScale;
      reason = 'landing-shock';
    } else if (isPlayerA || isPlayerB) {
      playerLandingShockImpulse = normalImpulse * shockScale;
      reason = 'landing-shock';
    }
    return {
      enemyDamageImpulse,
      playerDamageImpulse,
      enemyLandingShockImpulse,
      playerLandingShockImpulse,
      reason,
    };
  }

  // Must be a Player <-> Enemy collision beyond this point
  const isPlayerVsEnemy = (isPlayerA && isEnemyB) || (isPlayerB && isEnemyA);
  if (!isPlayerVsEnemy) {
    return {
      enemyDamageImpulse: 0,
      playerDamageImpulse: 0,
      enemyLandingShockImpulse: 0,
      playerLandingShockImpulse: 0,
      reason: 'none',
    };
  }

  const isPlayerWeapon = tagA === 'player-weapon' || tagB === 'player-weapon';
  const isEnemyWeapon = tagA === 'enemy-weapon' || tagB === 'enemy-weapon';

  // Case 2: Active Weapon Strikes (Flipper & Lifter NEVER deal direct armor damage; Spinners MUST be spinning!)
  // Balanced weapon damage scale so armor & weapons wear down over dramatic multi-hit exchanges!
  if (isPlayerWeapon && playerWeaponOperational && !isNonDirectDamageLifter(playerWeaponType)) {
    if (isSpinningWeapon(playerWeaponType)) {
      if (Math.abs(playerWeaponSpinSpeed) >= SPINNER_MIN_OMEGA_RADS) {
        const spinFactor = Math.min(1.45, Math.max(0.55, Math.abs(playerWeaponSpinSpeed) / 34));
        enemyDamageImpulse = Math.max(enemyDamageImpulse, normalImpulse * 1.15 * spinFactor);
        reason = 'weapon';
      }
    } else if (isCompoundSwingSpinner(playerWeaponType)) {
      // 2-DOF Compound Weapons (Hammersaw / Articulated Spinner / Photo-Custom):
      // 2x overhead slam bonus applies ONLY when swinging down at >= 80% power!
      if (impactSpeed >= 1.4 || normalImpulse >= 18) {
        const tipFactor =
          Math.abs(playerWeaponSpinSpeed) > 1
            ? Math.min(1.65, Math.max(0.45, Math.abs(playerWeaponSpinSpeed) / 42))
            : 1.0;
        const isOverhead = playerWeaponType === 'hammersaw' || Boolean(playerWeaponIsOverheadStrike);
        const fullPowerSlam = isOverhead && (playerOverheadPowerRatio ?? 0) >= 0.8;
        const chopBoost = fullPowerSlam ? 2.75 : 1.25;
        const baseFloor = fullPowerSlam ? 92 : 32;
        enemyDamageImpulse = Math.max(
          enemyDamageImpulse,
          Math.max(baseFloor, normalImpulse * chopBoost) * tipFactor
        );
        reason = 'weapon';
      }
    } else if (playerWeaponType === 'flamethrower-wedge') {
      // Sustained thermal flame jet + heated ramming wedge damage on close engagement
      enemyDamageImpulse = Math.max(enemyDamageImpulse, Math.max(34, normalImpulse * 0.92));
      reason = 'weapon';
    } else if (playerWeaponType === 'hydraulic-crusher') {
      // High-pressure overhead hydraulic jaw piercing crush (2x ONLY at >= 80% downward power!)
      if (impactSpeed >= 1.2 || normalImpulse >= 20) {
        const fullPowerSlam = (playerOverheadPowerRatio ?? 0) >= 0.8;
        enemyDamageImpulse = Math.max(
          enemyDamageImpulse,
          fullPowerSlam ? Math.max(92, normalImpulse * 2.64) : normalImpulse * 1.25
        );
        reason = 'weapon';
      }
    } else if (playerWeaponType === 'ramming-spike') {
      // Reciprocating pneumatic spear/spike ram punch!
      if (impactSpeed >= 2.0 || normalImpulse >= 26) {
        enemyDamageImpulse = Math.max(enemyDamageImpulse, normalImpulse * 1.26);
        reason = 'weapon';
      }
    } else if (impactSpeed >= 1.4 || normalImpulse >= 16) {
      // Heavy overhead hammer impact (2x damage ONLY when slamming down at >= 80% power!)
      const fullPowerSlam = (playerOverheadPowerRatio ?? 0) >= 0.8;
      enemyDamageImpulse = Math.max(
        enemyDamageImpulse,
        fullPowerSlam ? Math.max(240, normalImpulse * 7.2) : normalImpulse * 1.15
      );
      reason = 'weapon';
    }
  }

  if (isEnemyWeapon && enemyWeaponOperational && !isNonDirectDamageLifter(enemyWeaponType)) {
    if (isSpinningWeapon(enemyWeaponType)) {
      if (Math.abs(enemyWeaponSpinSpeed) >= SPINNER_MIN_OMEGA_RADS) {
        const spinFactor = Math.min(1.35, Math.max(0.55, Math.abs(enemyWeaponSpinSpeed) / 34));
        playerDamageImpulse = Math.max(playerDamageImpulse, normalImpulse * 0.95 * spinFactor);
        reason = 'weapon';
      }
    } else if (isCompoundSwingSpinner(enemyWeaponType)) {
      if (impactSpeed >= 1.4 || normalImpulse >= 18) {
        const tipFactor =
          Math.abs(enemyWeaponSpinSpeed) > 1
            ? Math.min(1.65, Math.max(0.45, Math.abs(enemyWeaponSpinSpeed) / 42))
            : 1.0;
        const isOverhead = enemyWeaponType === 'hammersaw' || Boolean(enemyWeaponIsOverheadStrike);
        const fullPowerSlam = isOverhead && (enemyOverheadPowerRatio ?? 0) >= 0.8;
        const chopBoost = fullPowerSlam ? 2.25 : 1.05;
        const baseFloor = fullPowerSlam ? 76 : 26;
        playerDamageImpulse = Math.max(
          playerDamageImpulse,
          Math.max(baseFloor, normalImpulse * chopBoost) * tipFactor
        );
        reason = 'weapon';
      }
    } else if (enemyWeaponType === 'flamethrower-wedge') {
      playerDamageImpulse = Math.max(playerDamageImpulse, Math.max(28, normalImpulse * 0.78));
      reason = 'weapon';
    } else if (enemyWeaponType === 'hydraulic-crusher') {
      if (impactSpeed >= 1.2 || normalImpulse >= 20) {
        const fullPowerSlam = (enemyOverheadPowerRatio ?? 0) >= 0.8;
        playerDamageImpulse = Math.max(
          playerDamageImpulse,
          fullPowerSlam ? Math.max(76, normalImpulse * 2.1) : normalImpulse * 1.05
        );
        reason = 'weapon';
      }
    } else if (enemyWeaponType === 'ramming-spike') {
      if (impactSpeed >= 2.0 || normalImpulse >= 26) {
        playerDamageImpulse = Math.max(playerDamageImpulse, normalImpulse * 1.02);
        reason = 'weapon';
      }
    } else if (impactSpeed >= 1.4 || normalImpulse >= 16) {
      const fullPowerSlam = (enemyOverheadPowerRatio ?? 0) >= 0.8;
      playerDamageImpulse = Math.max(
        playerDamageImpulse,
        fullPowerSlam ? Math.max(200, normalImpulse * 6.0) : normalImpulse * 0.95
      );
      reason = 'weapon';
    }
  }

  // Case 3: High-Speed Chassis Ramming (greatly reduced shock so charging into opponents doesn't snap wheels!)
  if (impactSpeed >= HIGH_SPEED_RAM_THRESHOLD_MS && normalImpulse >= HIGH_SPEED_MIN_IMPULSE) {
    const speedFactor = Math.min(1.4, 0.5 + (impactSpeed - HIGH_SPEED_RAM_THRESHOLD_MS) * 0.14);
    const playerFaster = playerLinearSpeed >= enemyLinearSpeed;
    const ramToEnemy = normalImpulse * (playerFaster ? 0.28 : 0.12) * speedFactor;
    const ramToPlayer = normalImpulse * (playerFaster ? 0.08 : 0.24) * speedFactor;

    enemyDamageImpulse = Math.max(enemyDamageImpulse, ramToEnemy);
    playerDamageImpulse = Math.max(playerDamageImpulse, ramToPlayer);
    if (reason === 'none') reason = 'high-speed';
  }

  return {
    enemyDamageImpulse,
    playerDamageImpulse,
    enemyLandingShockImpulse,
    playerLandingShockImpulse,
    reason,
  };
}

export const KO_COUNTDOWN_SEC = 5.0;

export type ImmobilizationReason = 'none' | 'flipped' | 'no-wheels' | 'power-dead';

export interface ImmobilizationState {
  immobilized: boolean;
  reason: ImmobilizationReason;
  reasonLabel: string;
  timerSec: number;
  countdownRemainingSec: number;
  isKO: boolean;
}

export interface ImmobilizationInput {
  /** Chassis world up vector Y component (< 0.25 means flipped upside-down / on side) */
  upY: number;
  /** Current horizontal chassis speed (m/s) */
  linearSpeed: number;
  /** Intact status of [FL, FR, RL, RR] wheels */
  wheelsIntact: [boolean, boolean, boolean, boolean];
  /** Internal frame/power core remaining HP percentage (0..100) */
  coreHpPct: number;
  /** Accumulated immobilization timer from previous frame (seconds) */
  prevTimerSec: number;
  /** Delta time (seconds) */
  dt: number;
}

/**
 * Evaluates BattleBots-style Immobilization Count-Out K.O.:
 * - A robot is immobilized when:
 *   1. Internal power/frame core is destroyed (coreHpPct <= 0)
 *   2. Drivetrain lost (all 4 wheels broken off, leaving 0 wheels)
 *   3. Flipped upside-down / stuck on side (upY < 0.25) and unable to move (< 0.5 m/s)
 * - Staying immobilized for KO_COUNTDOWN_SEC (5.0s) triggers K.O.!
 * - Self-righting back onto wheels before 0.0s immediately cancels the countdown!
 */
export function evaluateImmobilizationState(input: ImmobilizationInput): ImmobilizationState {
  const intactWheels = input.wheelsIntact.filter(Boolean).length;

  let reason: ImmobilizationReason = 'none';
  let reasonLabel = '정상 기동 중';

  if (input.coreHpPct <= 0) {
    reason = 'power-dead';
    reasonLabel = '내부 동력 코어 파손';
  } else if (intactWheels === 0) {
    reason = 'no-wheels';
    reasonLabel = '모든 바퀴 파괴 (0/4)';
  } else if (input.upY < 0.25 && input.linearSpeed < 0.55) {
    reason = 'flipped';
    reasonLabel = '전복 이동 불가';
  }

  const immobilized = reason !== 'none';
  const timerSec = immobilized ? Math.min(KO_COUNTDOWN_SEC, input.prevTimerSec + input.dt) : 0;
  const countdownRemainingSec = Math.max(0, KO_COUNTDOWN_SEC - timerSec);
  const isKO = immobilized && timerSec >= KO_COUNTDOWN_SEC;

  return {
    immobilized,
    reason,
    reasonLabel,
    timerSec,
    countdownRemainingSec,
    isKO,
  };
}

export type MatchOutcome = 'none' | 'player' | 'enemy' | 'draw';

/** Arena steel deck is ±10.5m with perimeter walls at ±10.75m; crossing ±11.15m or falling below -1.2m is Ring-Out! */
export const ARENA_OUT_OF_BOUNDS_HALF_EXTENT = 11.15;
export const ARENA_OUT_OF_BOUNDS_MIN_Y = -1.2;

export function isOutsideArenaBounds(pos: { x: number; y: number; z: number }): boolean {
  return (
    Math.abs(pos.x) > ARENA_OUT_OF_BOUNDS_HALF_EXTENT ||
    Math.abs(pos.z) > ARENA_OUT_OF_BOUNDS_HALF_EXTENT ||
    pos.y < ARENA_OUT_OF_BOUNDS_MIN_Y
  );
}

export interface MatchOutcomeInput {
  playerPos: { x: number; y: number; z: number };
  enemyPos: { x: number; y: number; z: number };
  playerWeaponDestroyed: boolean;
  enemyWeaponDestroyed: boolean;
  /** Remaining integrity/HP percentage (0..100) for tie-break decision when both weapons break */
  playerHpPct?: number;
  enemyHpPct?: number;
  /** Remaining raw HP for secondary tie-break when percentages are identical */
  playerHp?: number;
  enemyHp?: number;
  playerImmob: ImmobilizationState;
  enemyImmob: ImmobilizationState;
}

export interface MatchOutcomeResult {
  winner: MatchOutcome;
  koReason: string;
}

/**
 * Unified BattleBots Match Outcome Evaluator:
 * 1. Ring-Out (Out of Arena Bounds): leaving the arena loses immediately (both out => draw).
 * 2. Mutual Weapon Destruction: if BOTH robots lose their weapons => higher remaining HP wins (exact tie => draw)!
 * 3. Immobilization Count-Out K.O.: unable to move for 5.0 seconds => K.O. (both at once => draw).
 */
export function evaluateMatchOutcome(input: MatchOutcomeInput): MatchOutcomeResult {
  const playerOut = isOutsideArenaBounds(input.playerPos);
  const enemyOut = isOutsideArenaBounds(input.enemyPos);

  if (playerOut && enemyOut) {
    return { winner: 'draw', koReason: '양측 동시 경기장 밖 이탈 (무승부)' };
  }
  if (enemyOut) {
    return { winner: 'player', koReason: '경기장 밖 이탈 (링아웃)' };
  }
  if (playerOut) {
    return { winner: 'enemy', koReason: '경기장 밖 이탈 (링아웃)' };
  }

  if (input.playerWeaponDestroyed && input.enemyWeaponDestroyed) {
    const pHp = input.playerHp ?? 0;
    const eHp = input.enemyHp ?? 0;
    const pPct = input.playerHpPct ?? pHp;
    const ePct = input.enemyHpPct ?? eHp;

    if (Math.abs(pPct - ePct) > 0.05) {
      return pPct > ePct
        ? { winner: 'player', koReason: '양측 무기 파괴 · 체력 판정승' }
        : { winner: 'enemy', koReason: '양측 무기 파괴 · 체력 판정승' };
    }
    if (Math.abs(pHp - eHp) > 0.5) {
      return pHp > eHp
        ? { winner: 'player', koReason: '양측 무기 파괴 · 체력 판정승' }
        : { winner: 'enemy', koReason: '양측 무기 파괴 · 체력 판정승' };
    }
    return { winner: 'draw', koReason: '양측 무기 파괴 · 체력 동률 무승부' };
  }

  if (input.playerImmob.isKO && input.enemyImmob.isKO) {
    return { winner: 'draw', koReason: '양측 동시 이동 불가 (무승부)' };
  }
  if (input.enemyImmob.isKO) {
    return { winner: 'player', koReason: input.enemyImmob.reasonLabel };
  }
  if (input.playerImmob.isKO) {
    return { winner: 'enemy', koReason: input.playerImmob.reasonLabel };
  }

  return { winner: 'none', koReason: '' };
}
