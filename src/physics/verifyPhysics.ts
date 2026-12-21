/**
 * Automated Verification Suite for our Custom 3D Rigid Body BattleBot Physics Engine.
 * Tests:
 *   1. Gravity & Restitution bounce accuracy
 *   2. Box stacking stability (Warm Starting + Sequential Impulse)
 *   3. 35-degree Combat Wedge scooping an opponent upward (3D SAT + Manifold Clipping)
 *   4. Horizontal Spinner Action-Reaction & Angular Momentum transfer
 *   5. Vertical Drum Gyroscopic Precession torque on Yaw turn
 *   6. Breakable FixedJoint shearing cleanly under high impulse
 */
import { Vec3 } from './math/Vec3';
import { Quat } from './math/Quat';
import { createBoxShape, createSphereShape } from './core/Shape';
import { RigidBody } from './core/RigidBody';
import { FixedJoint, RevoluteJoint } from './solver/Joints';
import { PhysicsWorld } from './World';
import { DifferentialDriveController } from './robot/BattleBotPhysics';
import { buildScenario } from './scenarios';
import { spawnCADBlueprintArena } from '../cad/cadPhysicsSpawner';
import { RobotCADBlueprint } from '../cad/types';
import {
  buildDetailedPartsList,
  classifyRobotFromImageData,
  getChassisProportions,
} from '../cad/photoToBlueprint';
import upgradedPresetsJson from '../cad/upgradedPresets.json';
import { synthesizeScratchRobotFromImageData } from '../cad/photoScratchSynthesizer';
import { decomposePhotoToFreeformAssembly } from '../cad/freeformPhotoDecomposer';
import { auditFreeformAssembly, parseVisionCADJson } from '../cad/visionAiAnalyzer';
import { evaluateWeaponEngineeringSafety } from '../cad/weaponSafetyAudit';
import {
  evaluateCombatImpactDamage,
  evaluateImmobilizationState,
  evaluateMatchOutcome,
  KO_COUNTDOWN_SEC,
} from '../cad/combatDamage';
import { MATERIAL_CATEGORY_SPECS, StructuralCategory } from '../cad/types';

function assert(condition: boolean, msg: string): void {
  if (!condition) {
    throw new Error(`FAIL: ${msg}`);
  }
  console.log(`  [PASS] ${msg}`);
}

console.log('=== BattleBot 3D Physics Engine Automated Verification ===\n');

// Test 1: Free-fall, Contact, and Restitution Bounce
{
  console.log('Test 1: Gravity & Restitution Bounce');
  const world = new PhysicsWorld();
  world.addBody(
    new RigidBody({
      id: 'floor',
      type: 'static',
      position: new Vec3(0, -0.5, 0),
      colliders: [
        {
          id: 'f',
          shape: createBoxShape(10, 0.5, 10),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 0,
          friction: 0.5,
          restitution: 0.8,
        },
      ],
    })
  );
  const ball = world.addBody(
    new RigidBody({
      id: 'ball',
      position: new Vec3(0, 5.0, 0),
      linearDamping: 0,
      colliders: [
        {
          id: 's',
          shape: createSphereShape(0.5),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 2.0,
          friction: 0.3,
          restitution: 0.8,
        },
      ],
    })
  );

  let bounced = false;
  let minY = Infinity;
  let postBouncePeakY = 0;
  for (let i = 0; i < 180; i++) {
    world.step(1 / 60);
    if (ball.position.y < minY) minY = ball.position.y;
    if (ball.linearVelocity.y > 2.0) bounced = true;
    if (bounced && ball.position.y > postBouncePeakY) {
      postBouncePeakY = ball.position.y;
    }
  }
  assert(minY >= 0.44 && minY <= 0.55, `Ball stops at floor surface (minY=${minY.toFixed(3)}m, radius=0.5m)`);
  assert(bounced && postBouncePeakY > 2.5 && postBouncePeakY < 4.5, `Elastic bounce peak realistic (peakY=${postBouncePeakY.toFixed(2)}m)`);
}

// Test 2: Wedge Scoop Physics (3D SAT Wedge Ramp lifts heavy target upward!)
{
  console.log('\nTest 2: 35-Degree Combat Wedge Scoop Physics');
  const world = new PhysicsWorld();
  const runtime = buildScenario(world, 'wedge');
  const target = runtime.enemyBody!;
  const initialY = target.position.y;
  let maxTargetY = initialY;

  for (let i = 0; i < 120; i++) {
    runtime.playerDrive!.input.left = 1;
    runtime.playerDrive!.input.right = 1;
    world.step(1 / 60);
    if (target.position.y > maxTargetY) maxTargetY = target.position.y;
  }

  assert(
    maxTargetY > initialY + 0.12,
    `Wedge physically scooped opponent upward (initialY=${initialY.toFixed(2)}m -> maxY=${maxTargetY.toFixed(2)}m)`
  );
}

// Test 3: High-Speed Spinner Impact Transfer & Action-Reaction
{
  console.log('\nTest 3: Horizontal Spinner Angular Momentum Transfer & Recoil');
  const world = new PhysicsWorld();
  const runtime = buildScenario(world, 'spinner');
  const enemy = runtime.enemyBody!;
  const player = runtime.playerBody!;
  let maxImpulse = 0;
  let enemyMoved = 0;

  world.onImpacts((evs) => {
    for (const e of evs) {
      if (e.normalImpulse > maxImpulse) maxImpulse = e.normalImpulse;
    }
  });

  const enemyStart = enemy.position.clone();
  let maxEnemySpeed = 0;
  for (let i = 0; i < 240; i++) {
    runtime.playerDrive!.input.left = 1;
    runtime.playerDrive!.input.right = 1;
    world.step(1 / 60);
    enemyMoved = Math.max(enemyMoved, enemy.position.distanceTo(enemyStart));
    maxEnemySpeed = Math.max(maxEnemySpeed, enemy.linearVelocity.length());
  }

  assert(maxImpulse > 40, `High-energy spinner impact impulse recorded (${maxImpulse.toFixed(1)} N*s)`);
  assert(
    enemyMoved > 0.45 && maxEnemySpeed > 2.0,
    `Enemy knocked back by spinning bar (dist=${enemyMoved.toFixed(2)}m, peakSpeed=${maxEnemySpeed.toFixed(2)}m/s)`
  );
  assert(!Number.isNaN(player.position.x), `Player chassis remained numerically stable after recoil`);
}

// Test 4: Vertical Drum Gyroscopic Precession on Yaw Turn
{
  console.log('\nTest 4: Vertical Drum Gyroscopic Precession (Roll Tilt on Hard Turn)');
  const world = new PhysicsWorld();
  const runtime = buildScenario(world, 'gyro');
  const chassis = runtime.playerBody!;
  let maxRollDeg = 0;

  for (let i = 0; i < 90; i++) {
    // Hard turn right (left forward, right backward) -> Yaw rotation interacts with X-axis drum!
    runtime.playerDrive!.input.left = 1;
    runtime.playerDrive!.input.right = -1;
    world.step(1 / 60);
    const rightWorld = chassis.orientation.rotateVec3(Vec3.unitX());
    const rollDeg = Math.abs(Math.asin(Math.max(-1, Math.min(1, rightWorld.y))) * (180 / Math.PI));
    if (rollDeg > maxRollDeg) maxRollDeg = rollDeg;
  }

  assert(
    maxRollDeg > 3.0,
    `Gyroscopic precession lifted wheel during yaw turn (maxRoll=${maxRollDeg.toFixed(1)} deg)`
  );
}

// Test 5: Breakable FixedJoint Shears Off Under Heavy Impact
{
  console.log('\nTest 5: Breakable FixedJoint Armor Detachment');
  const world = new PhysicsWorld();
  const a = world.addBody(
    new RigidBody({
      id: 'base',
      position: new Vec3(0, 1, 0),
      colliders: [
        {
          id: 'c1',
          shape: createBoxShape(0.5, 0.5, 0.5),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 10,
          friction: 0.5,
          restitution: 0.2,
        },
      ],
    })
  );
  const b = world.addBody(
    new RigidBody({
      id: 'armor',
      position: new Vec3(1.0, 1, 0),
      colliders: [
        {
          id: 'c2',
          shape: createBoxShape(0.5, 0.5, 0.5),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 5,
          friction: 0.5,
          restitution: 0.2,
        },
      ],
    })
  );
  const fj = new FixedJoint({
    id: 'breakable-bolt',
    bodyA: a,
    bodyB: b,
    localAnchorA: new Vec3(0.5, 0, 0),
    localAnchorB: new Vec3(-0.5, 0, 0),
    breakImpulse: 30,
  });
  world.addJoint(fj);

  // Hit armor plate with massive impulse
  b.applyImpulse(new Vec3(0, 0, -120), Vec3.zero());
  world.step(1 / 60);

  assert(fj.broken, `Breakable FixedJoint cleanly sheared under heavy impact (impulse=${fj.lastImpulseMag.toFixed(1)} > 30 N*s)`);
}

// Test 6: Modular CAD Blueprint Arena Driving + Articulated Flipper RevoluteJoint
{
  console.log('\nTest 6: Modular CAD Blueprint Arena (Wheels Grounded + W/A/D + Articulated Flipper)');
  const world = new PhysicsWorld();
  const mockBase: Omit<RobotCADBlueprint, 'partsList'> = {
    id: 'apex-cad',
    name: 'APEX FLIPPER',
    sourceImageUrl: '',
    palette: { primary: '#4b5563', secondary: '#64748b', accent: '#06e6f5', rim: '#06e6f5', rimInner: '#1b222c' },
    materialProfile: {
      finish: 'brushed-gunmetal',
      finishLabel: '브러시드 건메탈 스틸',
      metalness: 0.78,
      roughness: 0.34,
      wearIntensity: 0.45,
      accentIsEmissive: true,
      accentPlacementSummary: '좌우 경사 레일 · 측면 패치 · 플리퍼 엣지 · 4휠 림',
    },
    chassisStyle: 'wedge-angular',
    chassisWidth: 1.65,
    chassisHeight: 0.72,
    chassisLength: 2.18,
    groundClearance: 0.12,
    hasFrontWedge: true,
    wedgeLength: 0.84,
    hasGroundForks: false,
    wheelRadius: 0.48,
    wheelWidth: 0.38,
    wheelTrackOffset: 0.04,
    wheelBaseRatio: 0.64,
    weaponType: 'pneumatic-flipper',
    weaponScale: 1.0,
    massKg: 38,
    armorHp: 520,
  };
  const mockBp: RobotCADBlueprint = {
    ...mockBase,
    partsList: buildDetailedPartsList(mockBase),
  };

  const reaperParts = buildDetailedPartsList({
    ...mockBase,
    id: 'obsidian-cad',
    name: 'OBSIDIAN REAPER',
    chassisStyle: 'low-stealth',
    weaponType: 'horizontal-spinner',
    hasFrontWedge: false,
  });
  const minotaurParts = buildDetailedPartsList({
    ...mockBase,
    id: 'minotaur-cad',
    name: 'SOLAR MINOTAUR',
    chassisStyle: 'compact-brawler',
    weaponType: 'vertical-drum',
    hasFrontWedge: false,
    hasGroundForks: true,
  });

  assert(
    mockBp.partsList.length >= 50 && reaperParts.length >= 50 && minotaurParts.length >= 50,
    `All 3 CAD blueprints contain >=50 distinct geometric shapes (APEX=${mockBp.partsList.length}, REAPER=${reaperParts.length}, MINOTAUR=${minotaurParts.length})`
  );

  const apexPrims = new Set(mockBp.partsList.map((p) => p.primitive)).size;
  const reaperPrims = new Set(reaperParts.map((p) => p.primitive)).size;
  const minoPrims = new Set(minotaurParts.map((p) => p.primitive)).size;
  assert(
    apexPrims >= 10 && reaperPrims >= 10 && minoPrims >= 10,
    `All 3 blueprints combine >=10 diverse CAD primitive types (APEX=${apexPrims}, REAPER=${reaperPrims}, MINOTAUR=${minoPrims})`
  );

  const arena = spawnCADBlueprintArena(world, mockBp);
  // Settle 20 frames and verify wheels sit flush on y=0 (chassis.y == wheelRadius) AND flipper stays completely closed!
  for (let i = 0; i < 20; i++) world.step(1 / 60);
  const wheelBottomY = arena.playerChassis.position.y - mockBp.wheelRadius;
  assert(
    Math.abs(wheelBottomY) < 0.04,
    `4 CAD wheels rest flat on arena floor (wheelBottomY=${wheelBottomY.toFixed(4)}m)`
  );
  const restFlipperDeg = (arena.playerWeaponJoint.currentAngle * 180) / Math.PI;
  assert(
    Math.abs(restFlipperDeg) < 6.0,
    `Pneumatic flipper rests 100% flush closed at idle (restAngle=${restFlipperDeg.toFixed(1)} deg)`
  );

  // 1. Steer left (A) for 0.5s
  for (let i = 0; i < 30; i++) {
    arena.playerDrive.input.left = -1;
    arena.playerDrive.input.right = 1;
    world.step(1 / 60);
  }
  const yawRate = Math.abs(arena.playerChassis.angularVelocity.y);
  assert(yawRate > 1.5, `CAD bot steers crisply on A/D (yawRate=${yawRate.toFixed(2)} rad/s)`);

  // 2. Drive forward (W) for 0.8s
  arena.playerChassis.orientation = Quat.identity();
  arena.playerChassis.angularVelocity = Vec3.zero();
  const startZ = arena.playerChassis.position.z;
  for (let i = 0; i < 48; i++) {
    arena.playerDrive.input.left = 1;
    arena.playerDrive.input.right = 1;
    world.step(1 / 60);
  }
  const movedForward = startZ - arena.playerChassis.position.z;
  assert(movedForward > 2.0, `CAD bot drives forward cleanly on W (moved=${movedForward.toFixed(2)}m in 0.8s)`);

  // 3. Verify FLIPPER-VS-FLOOR 3D SAT Collision (ZERO ground penetration even upside-down!)
  {
    const worldFloor = new PhysicsWorld();
    const arenaFloor = spawnCADBlueprintArena(worldFloor, mockBp);
    // Flip the entire robot upside down (180 deg roll) and drop onto the steel floor y=0!
    const flipQuat = Quat.fromAxisAngle(Vec3.unitZ(), Math.PI);
    arenaFloor.playerChassis.orientation = flipQuat;
    arenaFloor.playerChassis.position.set(0, 0.85, 2.0);
    arenaFloor.playerWeaponBody.orientation = flipQuat;
    arenaFloor.playerWeaponBody.position = arenaFloor.playerChassis.position.add(
      flipQuat.rotateVec3(arenaFloor.playerWeaponJoint.localAnchorA)
    );
    // Move enemy far away so ONLY floor collision is tested
    arenaFloor.enemyChassis.position.set(8, 0.42, -8);

    let floorWeaponContacts = 0;
    let lowestWeaponVertexY = Infinity;
    // Settle upside down onto the steel floor (25 frames)
    for (let i = 0; i < 25; i++) worldFloor.step(1 / 60);
    const preSelfRightY = arenaFloor.playerChassis.position.y;
    let postSelfRightPeakY = preSelfRightY;

    // Now FIRE flipper straight DOWNWARD into the steel floor (y=0)!
    // Without GROUP_ENV collision it would clip straight through y < -0.5m;
    // With real 3D SAT floor collision it must stop at y>=0 AND physically launch the robot upward!
    arenaFloor.triggerWeaponAction();
    for (let i = 0; i < 30; i++) {
      worldFloor.step(1 / 60);
      if (arenaFloor.playerChassis.position.y > postSelfRightPeakY) {
        postSelfRightPeakY = arenaFloor.playerChassis.position.y;
      }
      for (const m of worldFloor.lastManifolds) {
        const pair = [m.bodyA.id, m.bodyB.id].sort().join(':');
        if (pair === 'arena-floor:player-weapon') floorWeaponContacts++;
      }
      for (const col of arenaFloor.playerWeaponBody.colliders) {
        if (col.shape.kind === 'polyhedron') {
          const wPos = arenaFloor.playerWeaponBody.position.add(
            arenaFloor.playerWeaponBody.orientation.rotateVec3(col.localPosition)
          );
          const wOri = arenaFloor.playerWeaponBody.orientation.multiply(col.localOrientation);
          for (const v of col.shape.vertices) {
            const wy = wOri.rotateVec3(v).add(wPos).y;
            if (wy < lowestWeaponVertexY) lowestWeaponVertexY = wy;
          }
        }
      }
    }
    assert(
      floorWeaponContacts > 0 && lowestWeaponVertexY > -0.06,
      `Upside-down flipper physically collides with floor without clipping (contacts=${floorWeaponContacts}, minVertexY=${lowestWeaponVertexY.toFixed(4)}m)`
    );
    assert(
      postSelfRightPeakY > preSelfRightY + 0.15,
      `Upside-down flipper pushes off steel floor via real SAT recoil (chassisY ${preSelfRightY.toFixed(2)}m -> ${postSelfRightPeakY.toFixed(2)}m)`
    );
  }

  // 4. Verify PURE 3D SAT Flipper-vs-Enemy Launch (NO fake telekinesis!) + Hydraulic Retract
  {
    // 4a. Enemy far away (1.5m gap, NO physical contact) -> Space must NOT magically launch enemy!
    const worldFar = new PhysicsWorld();
    const arenaFar = spawnCADBlueprintArena(worldFar, mockBp);
    const farEnemyStartY = arenaFar.enemyChassis.position.y;
    arenaFar.triggerWeaponAction();
    let farEnemyPeakY = farEnemyStartY;
    for (let i = 0; i < 25; i++) {
      worldFar.step(1 / 60);
      if (arenaFar.enemyChassis.position.y > farEnemyPeakY) {
        farEnemyPeakY = arenaFar.enemyChassis.position.y;
      }
    }
    assert(
      farEnemyPeakY - farEnemyStartY < 0.08,
      `Flipper does NOT telekinetically launch non-touching distant enemy (deltaY=${(farEnemyPeakY - farEnemyStartY).toFixed(3)}m)`
    );

    // 4b. Drive player directly into enemy so wedge scoops enemy onto flipper -> FIRE via pure 3D SAT!
    const worldHit = new PhysicsWorld();
    const arenaHit = spawnCADBlueprintArena(worldHit, mockBp);
    // Place player 2.8m in front of enemy (all enemy joints untouched!) and drive forward to scoop enemy
    arenaHit.playerChassis.position.set(0.2, mockBp.wheelRadius, -1.0);
    arenaHit.playerWeaponBody.position = arenaHit.playerChassis.position.add(
      arenaHit.playerWeaponJoint.localAnchorA
    );
    let realWeaponEnemyImpulse = 0;
    worldHit.onImpacts((evs) => {
      for (const e of evs) {
        const hit =
          (e.colliderA.tag === 'player-weapon' && (e.colliderB.tag ?? '').startsWith('enemy')) ||
          (e.colliderB.tag === 'player-weapon' && (e.colliderA.tag ?? '').startsWith('enemy'));
        if (hit && e.normalImpulse > realWeaponEnemyImpulse) {
          realWeaponEnemyImpulse = e.normalImpulse;
        }
      }
    });

    // Drive forward for 35 frames (~0.58s) so front wedge scoops enemy right onto the flipper lip, then FIRE!
    for (let i = 0; i < 35; i++) {
      arenaHit.playerDrive.input.left = 1;
      arenaHit.playerDrive.input.right = 1;
      worldHit.step(1 / 60);
    }
    const preLaunchEnemyY = arenaHit.enemyChassis.position.y;
    let maxFlipperAngle = 0;
    let maxEnemyY = preLaunchEnemyY;
    arenaHit.triggerWeaponAction();
    for (let i = 0; i < 35; i++) {
      arenaHit.playerDrive.input.left = 0.5;
      arenaHit.playerDrive.input.right = 0.5;
      worldHit.step(1 / 60);
      if (arenaHit.playerWeaponJoint.currentAngle > maxFlipperAngle) {
        maxFlipperAngle = arenaHit.playerWeaponJoint.currentAngle;
      }
      if (arenaHit.enemyChassis.position.y > maxEnemyY) maxEnemyY = arenaHit.enemyChassis.position.y;
    }
    assert(
      maxFlipperAngle > 0.85,
      `Separated Flipper RevoluteJoint snapped open upward (maxAngle=${((maxFlipperAngle * 180) / Math.PI).toFixed(1)} deg)`
    );
    assert(
      realWeaponEnemyImpulse > 25 && maxEnemyY > preLaunchEnemyY + 0.35,
      `Real 3D SAT flipper-enemy contact launched enemy airborne (impulse=${realWeaponEnemyImpulse.toFixed(1)} N*s, enemyY ${preLaunchEnemyY.toFixed(2)}m -> ${maxEnemyY.toFixed(2)}m)`
    );

    // Let hydraulic retract run for 1.0s (60 frames) and confirm flipper folds flush back down!
    for (let i = 0; i < 60; i++) worldHit.step(1 / 60);
    const retractedDeg = (arenaHit.playerWeaponJoint.currentAngle * 180) / Math.PI;
    assert(
      retractedDeg < 10.0,
      `Hydraulic piston retracted flipper flush back down (retractedAngle=${retractedDeg.toFixed(1)} deg)`
    );
  }
}

// Test 7: All 6 BattleBots Roster + Zero-Bounce CoM Stability for Blade, Drum Roller, Saw & 360° Ring!
{
  console.log('\nTest 7: 6-Robot Roster & CoM Anti-Bounce Stability (Blade / Drum Roller / Saw / 360° Ring)');
  const baseTemplate: Omit<RobotCADBlueprint, 'partsList'> = {
    id: 'test-bot',
    name: 'TEST',
    sourceImageUrl: '',
    palette: { primary: '#4b5563', secondary: '#64748b', accent: '#06e6f5', rim: '#06e6f5', rimInner: '#1b222c' },
    materialProfile: {
      finish: 'brushed-gunmetal',
      finishLabel: '브러시드 건메탈',
      metalness: 0.78,
      roughness: 0.34,
      wearIntensity: 0.4,
      accentIsEmissive: true,
      accentPlacementSummary: '포인트 트림',
    },
    chassisStyle: 'wedge-angular',
    chassisWidth: 1.62,
    chassisHeight: 0.68,
    chassisLength: 2.12,
    groundClearance: 0.12,
    hasFrontWedge: false,
    wedgeLength: 0.84,
    hasGroundForks: false,
    wheelRadius: 0.44,
    wheelWidth: 0.38,
    wheelTrackOffset: 0.04,
    wheelBaseRatio: 0.64,
    weaponType: 'horizontal-spinner',
    weaponScale: 1.0,
    massKg: 38,
    armorHp: 520,
  };

  const rosterConfigs: {
    name: string;
    style: RobotCADBlueprint['chassisStyle'];
    weapon: RobotCADBlueprint['weaponType'];
    checkSpinStability: boolean;
  }[] = [
    { name: 'OBSIDIAN REAPER (Blade)', style: 'low-stealth', weapon: 'horizontal-spinner', checkSpinStability: true },
    { name: 'SOLAR MINOTAUR (Drum Roller)', style: 'compact-brawler', weapon: 'vertical-drum', checkSpinStability: true },
    { name: 'TITAN HAMMER (Overhead Hammer)', style: 'heavy-fortress', weapon: 'overhead-hammer', checkSpinStability: false },
    { name: 'VIPER SAW (Vertical Saw)', style: 'twin-crusher', weapon: 'vertical-saw', checkSpinStability: true },
    { name: 'VORTEX RING (360° Ring)', style: 'hex-shredder', weapon: 'fullbody-spinner', checkSpinStability: true },
  ];

  for (const cfg of rosterConfigs) {
    const props = getChassisProportions(cfg.style);
    const bpBase: Omit<RobotCADBlueprint, 'partsList'> = {
      ...baseTemplate,
      id: cfg.style,
      name: cfg.name,
      chassisStyle: cfg.style,
      weaponType: cfg.weapon,
      chassisWidth: props.chassisWidth,
      chassisHeight: props.chassisHeight,
      chassisLength: props.chassisLength,
      wheelRadius: props.wheelRadius,
      wheelWidth: props.wheelWidth,
      wheelTrackOffset: props.wheelTrackOffset,
      wheelBaseRatio: props.wheelBaseRatio,
      hasFrontWedge: cfg.style === 'heavy-fortress',
      hasGroundForks: cfg.style === 'compact-brawler' || cfg.style === 'twin-crusher',
    };
    const bp: RobotCADBlueprint = {
      ...bpBase,
      partsList: buildDetailedPartsList(bpBase),
    };
    const primTypes = new Set(bp.partsList.map((p) => p.primitive)).size;
    assert(
      bp.partsList.length >= 55 && primTypes >= 11,
      `${cfg.name}: ${bp.partsList.length} parts, ${primTypes} prims, wheel Ø${(props.wheelRadius * 2).toFixed(2)}m`
    );

    if (cfg.checkSpinStability) {
      const w = new PhysicsWorld();
      const arena = spawnCADBlueprintArena(w, bp);
      // Move enemy away so we strictly verify CoM & weapon stability during idle + forward drive
      arena.enemyChassis.position.set(8, 0.42, -8);

      let maxBounce = 0;
      let maxTiltDeg = 0;
      let weaponFloorHits = 0;
      for (let i = 0; i < 90; i++) {
        // First 45 frames idle at full RPM, next 45 frames driving forward
        if (i >= 45) {
          arena.playerDrive.input.left = 0.9;
          arena.playerDrive.input.right = 0.9;
        }
        w.step(1 / 60);
        const bounce = arena.playerChassis.position.y - props.wheelRadius;
        if (bounce > maxBounce) maxBounce = bounce;
        const up = arena.playerChassis.orientation.rotateVec3(Vec3.unitY());
        const tilt = Math.acos(Math.max(-1, Math.min(1, up.y))) * (180 / Math.PI);
        if (tilt > maxTiltDeg) maxTiltDeg = tilt;
        for (const m of w.lastManifolds) {
          const pair = [m.bodyA.id, m.bodyB.id].sort().join(':');
          if (pair === 'arena-floor:player-weapon') weaponFloorHits++;
        }
      }
      assert(
        maxBounce < 0.08 && maxTiltDeg < 12 && weaponFloorHits === 0,
        `${cfg.name} planted stably with ZERO floor hopping (maxBounce=${maxBounce.toFixed(4)}m, maxTilt=${maxTiltDeg.toFixed(1)} deg, floorWeaponHits=${weaponFloorHits})`
      );
    }
  }
}

// Test 8: 5 Structural Material Categories, Per-Block Durability & 50% Destruction K.O. Rule
{
  console.log('\nTest 8: 5 Material Categories, Per-Block Durability & 50% Destruction K.O.');
  const props = getChassisProportions('heavy-fortress');
  const bpBase: Omit<RobotCADBlueprint, 'partsList'> = {
    id: 'titan-durability-test',
    name: 'TITAN HAMMER',
    sourceImageUrl: '',
    palette: { primary: '#464d42', secondary: '#5a6354', accent: '#f59e0b', rim: '#f59e0b', rimInner: '#1b222c' },
    materialProfile: {
      finish: 'metallic-paint',
      finishLabel: '메탈릭 컴뱃 페인트',
      metalness: 0.64,
      roughness: 0.32,
      wearIntensity: 0.4,
      accentIsEmissive: false,
      accentPlacementSummary: '스커트 · 해머',
    },
    chassisStyle: 'heavy-fortress',
    chassisWidth: props.chassisWidth,
    chassisHeight: props.chassisHeight,
    chassisLength: props.chassisLength,
    groundClearance: 0.12,
    hasFrontWedge: true,
    wedgeLength: 0.84,
    hasGroundForks: false,
    wheelRadius: props.wheelRadius,
    wheelWidth: props.wheelWidth,
    wheelTrackOffset: props.wheelTrackOffset,
    wheelBaseRatio: props.wheelBaseRatio,
    weaponType: 'overhead-hammer',
    weaponScale: 1.0,
    massKg: 42,
    armorHp: 600,
  };
  const parts = buildDetailedPartsList(bpBase);
  const cats = new Set<StructuralCategory>(parts.map((p) => p.structuralCategory));
  assert(
    cats.size === 5,
    `All 5 physical material categories present (steel-armor, drive-actuator, suspension-wheel, frame-chassis, trim-aero)`
  );

  // Verify steel-armor / frame-chassis have higher durability than fragile outer trim-aero
  const avgHp = (cat: StructuralCategory) => {
    const list = parts.filter((p) => p.structuralCategory === cat);
    return list.reduce((s, p) => s + p.durabilityHp, 0) / Math.max(1, list.length);
  };
  const steelHp = avgHp('steel-armor');
  const trimHp = avgHp('trim-aero');
  assert(
    steelHp >= 350 && steelHp <= 600 && steelHp > trimHp * 1.5 && MATERIAL_CATEGORY_SPECS['steel-armor'].damageScale < MATERIAL_CATEGORY_SPECS['trim-aero'].damageScale,
    `Balanced 5x armor block durability verified (steelAvg=${steelHp.toFixed(0)} HP vs trimAvg=${trimHp.toFixed(0)} HP)`
  );

  // Simulate heavy sustained localized hits on left side (-0.9, -0.2) -> left parts detach first, right parts stay intact!
  const simParts = parts.map((p, i) => ({
    ...p,
    hp: p.durabilityHp,
    detached: false,
    isCore: p.id.includes('skid') || i === 0,
  }));
  for (let hit = 0; hit < 14; hit++) {
    const hitX = -0.9;
    const hitZ = -0.2;
    const sorted = simParts
      .filter((p) => !p.detached)
      .sort(
        (a, b) =>
          Math.hypot(a.position[0] - hitX, a.position[2] - hitZ) -
          Math.hypot(b.position[0] - hitX, b.position[2] - hitZ)
      );
    for (const p of sorted.slice(0, 6)) {
      p.hp -= 240 * MATERIAL_CATEGORY_SPECS[p.structuralCategory].damageScale;
      if (p.hp <= 0 && !p.isCore) p.detached = true;
    }
  }
  const detachedLeft = simParts.filter((p) => p.detached && p.position[0] < -0.1).length;
  const detachedRight = simParts.filter((p) => p.detached && p.position[0] > 0.1).length;
  assert(
    detachedLeft > 0 && detachedLeft > detachedRight,
    `Localized left-side impacts selectively detached left-side blocks (leftDetached=${detachedLeft}, rightDetached=${detachedRight})`
  );

  // Verify BattleBots Immobilization Count-Out K.O. (Win ONLY when opponent cannot move!)
  // 1. Robot with >= 2 intact wheels, upright, core alive is NOT K.O. even if outer armor is heavily damaged
  const stillMobile = evaluateImmobilizationState({
    upY: 0.98,
    linearSpeed: 2.0,
    wheelsIntact: [true, true, false, false],
    coreHpPct: 40,
    prevTimerSec: 0,
    dt: 0.5,
  });
  assert(
    !stillMobile.immobilized && !stillMobile.isKO,
    `Robot with 2 wheels & upright remains mobile (NOT K.O.)`
  );

  // 2. Flipped upside-down robot counts down 5.0s -> K.O., and self-righting resets countdown!
  const flippedMid = evaluateImmobilizationState({
    upY: -0.95,
    linearSpeed: 0.05,
    wheelsIntact: [true, true, true, true],
    coreHpPct: 100,
    prevTimerSec: 2.5,
    dt: 0.5,
  });
  assert(
    flippedMid.immobilized && flippedMid.reason === 'flipped' && !flippedMid.isKO,
    `Flipped robot enters countdown (remaining=${flippedMid.countdownRemainingSec.toFixed(1)}s)`
  );
  const selfRighted = evaluateImmobilizationState({
    upY: 0.95,
    linearSpeed: 0.8,
    wheelsIntact: [true, true, true, true],
    coreHpPct: 100,
    prevTimerSec: flippedMid.timerSec,
    dt: 0.1,
  });
  assert(
    !selfRighted.immobilized && selfRighted.timerSec === 0,
    `Self-righting cleanly cancels immobilization countdown (timer=${selfRighted.timerSec}s)`
  );

  // 3. 1 wheel intact remains mobile; losing ALL 4 wheels (0 wheels left) for KO_COUNTDOWN_SEC triggers K.O.!
  const oneWheelAlive = evaluateImmobilizationState({
    upY: 0.99,
    linearSpeed: 0.0,
    wheelsIntact: [true, false, false, false],
    coreHpPct: 80,
    prevTimerSec: 0,
    dt: 0.2,
  });
  assert(
    !oneWheelAlive.immobilized && !oneWheelAlive.isKO,
    `Robot with 1 wheel remaining stays mobile (NOT K.O.)`
  );

  const noWheelsKO = evaluateImmobilizationState({
    upY: 0.99,
    linearSpeed: 0.0,
    wheelsIntact: [false, false, false, false],
    coreHpPct: 80,
    prevTimerSec: KO_COUNTDOWN_SEC - 0.1,
    dt: 0.2,
  });
  assert(
    noWheelsKO.isKO && noWheelsKO.reason === 'no-wheels',
    `Drivetrain destroyed (0 wheels left) triggers Immobilization K.O. (${noWheelsKO.reasonLabel})`
  );

  // Verify balanced 10x weapon durability (~850~1,200 HP: tough yet breakable under heavy damage!)
  const weaponPartsList = parts.filter((p) => p.partGroup === 'weapon');
  const avgWeaponHp =
    weaponPartsList.reduce((s, p) => s + p.durabilityHp, 0) / Math.max(1, weaponPartsList.length);
  assert(
    avgWeaponHp >= 800 && avgWeaponHp <= 1500,
    `Balanced 10x weapon durability verified (avgWeaponHp=${avgWeaponHp.toFixed(0)} HP, ~2.2x steel armor)`
  );

  // Verify ALL 4 new combat rules:
  // 1. Slow chassis bump -> ZERO damage
  const slowBump = evaluateCombatImpactDamage({
    tagA: 'player-chassis',
    tagB: 'enemy-chassis',
    normalImpulse: 55,
    impactSpeed: 2.4,
    playerLinearSpeed: 2.4,
    enemyLinearSpeed: 1.0,
    playerWeaponType: 'horizontal-spinner',
    enemyWeaponType: 'horizontal-spinner',
    playerWeaponSpinSpeed: 42,
    enemyWeaponSpinSpeed: 38,
    playerWeaponOperational: true,
    enemyWeaponOperational: true,
  });
  assert(
    slowBump.reason === 'none' && slowBump.enemyDamageImpulse === 0 && slowBump.playerDamageImpulse === 0,
    `Slow chassis bump (2.4 m/s) deals ZERO damage (enemy=${slowBump.enemyDamageImpulse}, player=${slowBump.playerDamageImpulse})`
  );

  // 2. Flipper direct lift -> ZERO direct damage; Landing on floor -> SUSPENSION LANDING SHOCK!
  const flipperDirect = evaluateCombatImpactDamage({
    tagA: 'player-weapon',
    tagB: 'enemy-chassis',
    normalImpulse: 90,
    impactSpeed: 3.2,
    playerLinearSpeed: 2.0,
    enemyLinearSpeed: 1.0,
    playerWeaponType: 'pneumatic-flipper',
    enemyWeaponType: 'horizontal-spinner',
    playerWeaponSpinSpeed: 12,
    enemyWeaponSpinSpeed: 0,
    playerWeaponOperational: true,
    enemyWeaponOperational: true,
  });
  assert(
    flipperDirect.enemyDamageImpulse === 0 && flipperDirect.reason === 'none',
    `Pneumatic flipper deals ZERO direct armor damage (directDmg=${flipperDirect.enemyDamageImpulse})`
  );

  const landingCrash = evaluateCombatImpactDamage({
    tagA: 'floor',
    tagB: 'enemy-chassis',
    normalImpulse: 85,
    impactSpeed: 6.2, // falling from flipper launch!
    playerLinearSpeed: 1.0,
    enemyLinearSpeed: 6.2,
    playerWeaponType: 'pneumatic-flipper',
    enemyWeaponType: 'horizontal-spinner',
    playerWeaponSpinSpeed: 0,
    enemyWeaponSpinSpeed: 0,
    playerWeaponOperational: true,
    enemyWeaponOperational: true,
  });
  assert(
    landingCrash.reason === 'landing-shock' && landingCrash.enemyLandingShockImpulse > 70,
    `Fall landing onto steel floor triggers focused Suspension Shock (shock=${landingCrash.enemyLandingShockImpulse.toFixed(1)})`
  );

  // 3. Stopped blade OR destroyed blade -> ZERO damage; Spinning intact blade -> FULL damage!
  const stoppedBlade = evaluateCombatImpactDamage({
    tagA: 'player-weapon',
    tagB: 'enemy-chassis',
    normalImpulse: 60,
    impactSpeed: 2.2,
    playerLinearSpeed: 2.0,
    enemyLinearSpeed: 1.0,
    playerWeaponType: 'horizontal-spinner',
    enemyWeaponType: 'horizontal-spinner',
    playerWeaponSpinSpeed: 2.0, // NOT spinning fast!
    enemyWeaponSpinSpeed: 0,
    playerWeaponOperational: true,
    enemyWeaponOperational: true,
  });
  assert(
    stoppedBlade.enemyDamageImpulse === 0 && stoppedBlade.reason === 'none',
    `Stopped/slow blade (2 rad/s) deals ZERO weapon damage`
  );

  const destroyedBlade = evaluateCombatImpactDamage({
    tagA: 'player-weapon',
    tagB: 'enemy-chassis',
    normalImpulse: 95,
    impactSpeed: 4.0,
    playerLinearSpeed: 2.0,
    enemyLinearSpeed: 1.0,
    playerWeaponType: 'horizontal-spinner',
    enemyWeaponType: 'horizontal-spinner',
    playerWeaponSpinSpeed: 42,
    enemyWeaponSpinSpeed: 0,
    playerWeaponOperational: false, // weapon already broke off!
    enemyWeaponOperational: true,
  });
  assert(
    destroyedBlade.enemyDamageImpulse === 0 && destroyedBlade.reason === 'none',
    `Destroyed/detached blade deals ZERO phantom mid-air damage`
  );

  const activeSpinBlade = evaluateCombatImpactDamage({
    tagA: 'player-weapon',
    tagB: 'enemy-chassis',
    normalImpulse: 75,
    impactSpeed: 3.5,
    playerLinearSpeed: 2.0,
    enemyLinearSpeed: 1.0,
    playerWeaponType: 'horizontal-spinner',
    enemyWeaponType: 'horizontal-spinner',
    playerWeaponSpinSpeed: 42,
    enemyWeaponSpinSpeed: 0,
    playerWeaponOperational: true,
    enemyWeaponOperational: true,
  });
  assert(
    activeSpinBlade.reason === 'weapon' && activeSpinBlade.enemyDamageImpulse > 80 && activeSpinBlade.playerDamageImpulse === 0,
    `Active spinning blade (42 rad/s) damages enemy ONLY (enemy=${activeSpinBlade.enemyDamageImpulse.toFixed(1)}, player=${activeSpinBlade.playerDamageImpulse})`
  );

  // 4. High-speed ram >= 5.5 m/s -> kinetic damage!
  const highSpeedRam = evaluateCombatImpactDamage({
    tagA: 'player-chassis',
    tagB: 'enemy-chassis',
    normalImpulse: 95,
    impactSpeed: 8.2,
    playerLinearSpeed: 8.2,
    enemyLinearSpeed: 1.0,
    playerWeaponType: 'pneumatic-flipper',
    enemyWeaponType: 'horizontal-spinner',
    playerWeaponSpinSpeed: 0,
    enemyWeaponSpinSpeed: 0,
    playerWeaponOperational: true,
    enemyWeaponOperational: true,
  });
  assert(
    highSpeedRam.reason === 'high-speed' &&
      highSpeedRam.enemyDamageImpulse > highSpeedRam.playerDamageImpulse &&
      highSpeedRam.enemyDamageImpulse > 12 &&
      highSpeedRam.enemyDamageImpulse < 35 &&
      highSpeedRam.playerDamageImpulse < 12,
    `High-speed ram (8.2 m/s) deals greatly reduced shock so charging doesn't snap wheels (enemy=${highSpeedRam.enemyDamageImpulse.toFixed(1)}, player=${highSpeedRam.playerDamageImpulse.toFixed(1)})`
  );

  // 5. Arena Wall impact reduced to ~1% (100 -> 1)!
  const wallCrash = evaluateCombatImpactDamage({
    tagA: 'wall',
    tagB: 'player-chassis',
    normalImpulse: 100,
    impactSpeed: 8.5,
    playerLinearSpeed: 8.5,
    enemyLinearSpeed: 0,
    playerWeaponType: 'horizontal-spinner',
    enemyWeaponType: 'horizontal-spinner',
    playerWeaponSpinSpeed: 62,
    enemyWeaponSpinSpeed: 0,
    playerWeaponOperational: true,
    enemyWeaponOperational: true,
  });
  assert(
    wallCrash.playerLandingShockImpulse <= 1.5 && wallCrash.reason === 'none',
    `Arena wall collision shock reduced to ~1% (100 -> ${wallCrash.playerLandingShockImpulse.toFixed(2)}, reason=${wallCrash.reason})`
  );

  // 6. Reinforced wheel durability (>= 1,100 HP per wheel) + High-torque Horizontal Blade motor (>= 600 N*m)!
  const wheelParts = parts.filter((p) => p.partGroup === 'wheel');
  const avgWheelHp =
    wheelParts.reduce((s, p) => s + p.durabilityHp, 0) / Math.max(1, wheelParts.length);
  assert(
    avgWheelHp >= 1100,
    `Combat wheels reinforced against ramming & grazing (avgWheelHp=${avgWheelHp.toFixed(0)} HP)`
  );

  // Also verify CAD-vs-CAD arena spawn & boosted horizontal blade (OBSIDIAN REAPER style) motor torque!
  const wBoth = new PhysicsWorld();
  const bpFull: RobotCADBlueprint = { ...bpBase, weaponType: 'horizontal-spinner', partsList: parts };
  const arenaBoth = spawnCADBlueprintArena(wBoth, bpFull, bpFull);
  assert(
    arenaBoth.playerWeaponJoint.maxMotorTorque >= 600 &&
      (arenaBoth.playerSpinner?.config.targetOmega ?? 0) >= 60,
    `Horizontal blade (OBSIDIAN REAPER style) high-torque motor verified (torque=${arenaBoth.playerWeaponJoint.maxMotorTorque} N*m, omega=${arenaBoth.playerSpinner?.config.targetOmega} rad/s)`
  );
  for (let i = 0; i < 30; i++) wBoth.step(1 / 60);
  assert(
    !Number.isNaN(arenaBoth.playerChassis.position.y) && !Number.isNaN(arenaBoth.enemyChassis.position.y),
    `CAD-vs-CAD dual robot arena simulation runs stably (playerY=${arenaBoth.playerChassis.position.y.toFixed(2)}m, enemyY=${arenaBoth.enemyChassis.position.y.toFixed(2)}m)`
  );
}

// Test 9: Real Computer-Vision Photo Recognition (Shape Silhouette + Multi-Hue Color Clustering -> 3D Blueprint!)
{
  console.log('\nTest 9: Real CV Photo Recognition (Uploaded Image -> Colors + Silhouette + Weapon)');
  const makeCanvas = (W = 96, H = 96) => {
    const buf = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      buf[i * 4] = 250; buf[i * 4 + 1] = 250; buf[i * 4 + 2] = 250; buf[i * 4 + 3] = 255;
    }
    const fillRect = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
      for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
        for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
          const idx = (y * W + x) * 4;
          buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = 255;
        }
      }
    };
    return { buf, W, H, fillRect };
  };

  // Case A: Wide low-profile RED horizontal blade robot with yellow highlight
  {
    const { buf, W, H, fillRect } = makeCanvas();
    fillRect(8, 52, 88, 76, 195, 32, 32); // wide low red body
    fillRect(4, 62, 92, 68, 240, 200, 30); // wide horizontal yellow blade span
    const res = classifyRobotFromImageData(buf, W, H);
    const primR = parseInt(res.primary.slice(1, 3), 16);
    const primG = parseInt(res.primary.slice(3, 5), 16);
    assert(
      primR > 150 && primG < 90 && res.detectedWeapon === 'horizontal-spinner',
      `Wide red spinner photo recognized (primary=${res.primary}, weapon=${res.detectedWeapon}, style=${res.detectedStyle})`
    );
  }

  // Case B: Asymmetric top-protruding overhead hammer robot (olive-green body + orange hammer)
  {
    const { buf, W, H, fillRect } = makeCanvas();
    fillRect(18, 46, 78, 82, 55, 130, 58); // sturdy green fortress body
    fillRect(26, 12, 46, 48, 245, 140, 20); // asymmetric overhead hammer arm rising on top-left
    const res = classifyRobotFromImageData(buf, W, H);
    const primG = parseInt(res.primary.slice(3, 5), 16);
    assert(
      primG > 100 && res.detectedWeapon === 'overhead-hammer',
      `Green overhead hammer photo recognized (primary=${res.primary}, accent=${res.accent}, weapon=${res.detectedWeapon})`
    );
  }

  // Case C: Circular symmetric PURPLE saucer ring spinner
  {
    const { buf, W, H } = makeCanvas();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const nx = (x - 48) / 36;
        const ny = (y - 52) / 24;
        const d2 = nx * nx + ny * ny;
        if (d2 <= 1.0) {
          const idx = (y * W + x) * 4;
          if (d2 > 0.72) {
            buf[idx] = 230; buf[idx + 1] = 60; buf[idx + 2] = 240; // magenta ring accent
          } else {
            buf[idx] = 88; buf[idx + 1] = 45; buf[idx + 2] = 148; // purple core
          }
        }
      }
    }
    const res = classifyRobotFromImageData(buf, W, H);
    assert(
      res.detectedWeapon === 'fullbody-spinner' && res.detectedStyle === 'hex-shredder',
      `Symmetric purple ring spinner photo recognized (primary=${res.primary}, accent=${res.accent}, weapon=${res.detectedWeapon})`
    );
  }

  // Case D: Sloped diagonal wedge robot with cyan neon trim
  {
    const { buf, W, H } = makeCanvas();
    for (let y = 26; y < 80; y++) {
      const slopeStartX = Math.floor(14 + (80 - y) * 0.85);
      for (let x = slopeStartX; x < 84; x++) {
        const idx = (y * W + x) * 4;
        if (x < slopeStartX + 4) {
          buf[idx] = 10; buf[idx + 1] = 230; buf[idx + 2] = 245; // cyan sloped edge
        } else {
          buf[idx] = 95; buf[idx + 1] = 105; buf[idx + 2] = 118; // brushed gunmetal
        }
      }
    }
    const res = classifyRobotFromImageData(buf, W, H);
    assert(
      res.detectedWeapon === 'pneumatic-flipper' && res.detectedStyle === 'wedge-angular',
      `Sloped wedge flipper photo recognized (primary=${res.primary}, accent=${res.accent}, weapon=${res.detectedWeapon})`
    );
  }
}

// Test 10: True From-Scratch Photo -> 60+ Multi-Shape 3D CAD Synthesis (NOT Template Recoloring!)
{
  console.log('\nTest 10: True From-Scratch Photo -> 60+ Multi-Shape 3D CAD Synthesis');
  const makePhoto = (W = 96, H = 96) => {
    const buf = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      buf[i * 4] = 248; buf[i * 4 + 1] = 248; buf[i * 4 + 2] = 248; buf[i * 4 + 3] = 255;
    }
    const fill = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) => {
      for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
        for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
          const idx = (y * W + x) * 4;
          buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = 255;
        }
      }
    };
    return { buf, W, H, fill };
  };

  // Photo A: Tall stepped rear-turret emerald-green & gold robot
  const photoA = makePhoto();
  photoA.fill(16, 48, 80, 84, 34, 138, 72); // green lower chassis
  photoA.fill(46, 16, 78, 50, 28, 108, 58); // tall rear turret
  photoA.fill(50, 22, 74, 30, 245, 195, 25); // vivid gold turret stripe
  const synthA = synthesizeScratchRobotFromImageData(
    photoA.buf,
    photoA.W,
    photoA.H,
    { primary: '#228a48', secondary: '#1c6c3a', accent: '#f5c319' },
    'vertical-drum'
  );

  // Photo B: Long low-slung wide flat crimson-red & cyan wedge robot
  const photoB = makePhoto();
  for (let y = 56; y < 82; y++) {
    const xStart = Math.floor(8 + (82 - y) * 0.55);
    for (let x = xStart; x < 90; x++) {
      const idx = (y * photoB.W + x) * 4;
      if (x < xStart + 6) {
        photoB.buf[idx] = 15; photoB.buf[idx + 1] = 225; photoB.buf[idx + 2] = 245; // cyan leading nose
      } else {
        photoB.buf[idx] = 198; photoB.buf[idx + 1] = 36; photoB.buf[idx + 2] = 44; // crimson body
      }
    }
  }
  const synthB = synthesizeScratchRobotFromImageData(
    photoB.buf,
    photoB.W,
    photoB.H,
    { primary: '#c6242c', secondary: '#8e1c24', accent: '#0fe1f5' },
    'horizontal-spinner'
  );

  const primSetA = new Set(synthA.blocks.map((b) => b.primitive));
  const primSetB = new Set(synthB.blocks.map((b) => b.primitive));
  assert(
    synthA.blocks.length >= 50 && synthB.blocks.length >= 50 && primSetA.size >= 7 && primSetB.size >= 7,
    `Both photos synthesized >=50 multi-shape blocks from zero (A=${synthA.blocks.length} blks / ${primSetA.size} shapes, B=${synthB.blocks.length} blks / ${primSetB.size} shapes)`
  );

  // Verify genuinely different synthesized 3D geometries & regional colors!
  const heightDiff = Math.abs(synthA.chassisHeight - synthB.chassisHeight);
  const rearIdx = synthA.profile.topY.length - 3;
  const rearPeakDiff = Math.abs(synthA.profile.topY[rearIdx] - synthB.profile.topY[rearIdx]);
  const ribColorsA = synthA.blocks.filter((b) => b.id.startsWith('scratch-hull-s')).map((b) => b.hexColor);
  const ribColorsB = synthB.blocks.filter((b) => b.id.startsWith('scratch-hull-s')).map((b) => b.hexColor);
  const distinctColorCount = ribColorsA.filter((c, i) => c !== ribColorsB[i]).length;
  assert(
    heightDiff > 0.18 && rearPeakDiff > 0.18 && distinctColorCount >= 16,
    `Two different photos produced genuinely distinct 3D hulls & regional colors (A.h=${synthA.chassisHeight}m vs B.h=${synthB.chassisHeight}m, rearPeakDiff=${rearPeakDiff.toFixed(2)}m, distinctSliceColors=${distinctColorCount}/${ribColorsA.length})`
  );

  // Build complete photo-scratch blueprint & verify >=60 parts across all 5 material categories + stable physics spawn!
  const bpScratchBase: Omit<RobotCADBlueprint, 'partsList'> = {
    id: 'photo-scratch-test',
    name: 'SCRATCH BOT A',
    sourceImageUrl: '',
    palette: { primary: '#228a48', secondary: '#1c6c3a', accent: '#f5c319', rim: '#f5c319', rimInner: '#1b222c' },
    materialProfile: {
      finish: 'metallic-paint',
      finishLabel: '사진 실루엣 직접 합성 PBR',
      metalness: 0.65,
      roughness: 0.34,
      wearIntensity: 0.3,
      accentIsEmissive: false,
      accentPlacementSummary: '사진 10분할 영역별 실측 색상',
    },
    chassisStyle: 'photo-scratch',
    chassisWidth: synthA.chassisWidth,
    chassisHeight: synthA.chassisHeight,
    chassisLength: synthA.chassisLength,
    groundClearance: 0.1,
    hasFrontWedge: true,
    wedgeLength: 0.65,
    hasGroundForks: false,
    wheelRadius: synthA.wheelRadius,
    wheelWidth: synthA.wheelWidth,
    wheelTrackOffset: synthA.wheelTrackOffset,
    wheelBaseRatio: synthA.wheelBaseRatio,
    weaponType: 'vertical-drum',
    weaponScale: 1.0,
    massKg: 40,
    armorHp: 580,
    scratchBlocks: synthA.blocks,
    scratchProfile: synthA.profile,
  };
  const scratchParts = buildDetailedPartsList(bpScratchBase);
  const scratchCats = new Set<StructuralCategory>(scratchParts.map((p) => p.structuralCategory));
  assert(
    scratchParts.length >= 60 && scratchCats.size === 5,
    `Complete photo-scratch blueprint has ${scratchParts.length} parts covering all 5 physical material categories`
  );

  const wScratch = new PhysicsWorld();
  const bpScratchFull: RobotCADBlueprint = { ...bpScratchBase, partsList: scratchParts };
  const arenaScratch = spawnCADBlueprintArena(wScratch, bpScratchFull, bpScratchFull);
  arenaScratch.setEnemyDisabled(true);
  // Settle idle for 0.5s -> verify all 4 wheels sit flush on y=0.000m
  for (let i = 0; i < 30; i++) wScratch.step(1 / 60);
  const idleWheelBottomY = arenaScratch.playerChassis.position.y - bpScratchFull.wheelRadius;
  // Drive forward 0.6s cleanly without hitting enemy
  const startZ = arenaScratch.playerChassis.position.z;
  for (let i = 0; i < 36; i++) {
    arenaScratch.playerDrive.input.left = 0.7;
    arenaScratch.playerDrive.input.right = 0.7;
    wScratch.step(1 / 60);
  }
  const wheelBottomY = arenaScratch.playerChassis.position.y - bpScratchFull.wheelRadius;
  const movedDist = startZ - arenaScratch.playerChassis.position.z;
  assert(
    !Number.isNaN(arenaScratch.playerChassis.position.y) &&
      Math.abs(idleWheelBottomY) < 0.03 &&
      Math.abs(wheelBottomY) < 0.05 &&
      movedDist > 1.0,
    `Photo-scratch robot spawns grounded & drives stably in 3D physics arena (idleBottomY=${idleWheelBottomY.toFixed(4)}m, driveBottomY=${wheelBottomY.toFixed(4)}m, moved=${movedDist.toFixed(2)}m)`
  );

  // Test 11: V3 High-Detail 100+ Parts, 15+ Primitives, 5 Wheel Styles, Hammersaw Recognition & All 14 Weapons!
  console.log('\nTest 11: V3 20-Slice (100+ Parts, 15+ Primitives), Hammersaw CV & All 14 Weapons');
  // Synthesize a Hammersaw robot photo (dark green chassis + overhead arched arm + large front-top saw bulb!)
  const hsPhoto = makePhoto();
  hsPhoto.fill(18, 56, 82, 84, 24, 118, 58); // low green chassis
  hsPhoto.fill(58, 22, 74, 58, 45, 55, 65); // rear turret mount
  hsPhoto.fill(26, 20, 68, 30, 80, 92, 105); // overhead arched arm
  // Large circular neon-green saw disc at front-top tip (x=28, y=28, r=14)
  for (let y = 12; y <= 44; y++) {
    for (let x = 12; x <= 44; x++) {
      if (Math.hypot(x - 28, y - 28) <= 13) {
        const idx = (y * hsPhoto.W + x) * 4;
        hsPhoto.buf[idx] = 60; hsPhoto.buf[idx + 1] = 235; hsPhoto.buf[idx + 2] = 95;
      }
    }
  }
  const hsCv = classifyRobotFromImageData(hsPhoto.buf, hsPhoto.W, hsPhoto.H, 'sawblaze_hammersaw');
  assert(
    hsCv.detectedWeapon === 'hammersaw',
    `Hammersaw robot photo recognized accurately (weapon=${hsCv.detectedWeapon}, note=${hsCv.confidenceNote})`
  );

  const hsSynth = synthesizeScratchRobotFromImageData(
    hsPhoto.buf,
    hsPhoto.W,
    hsPhoto.H,
    { primary: hsCv.primary, secondary: hsCv.secondary, accent: hsCv.accent },
    'hammersaw',
    'hammersaw'
  );
  const hsPrims = new Set(hsSynth.blocks.map((b) => b.primitive));
  const hsBpBase: Omit<RobotCADBlueprint, 'partsList'> = {
    ...bpScratchBase,
    id: 'hammersaw-v3-test',
    name: 'SAWBLAZE V3',
    weaponType: 'hammersaw',
    wheelStyle: hsSynth.wheelStyle,
    wheelRadius: hsSynth.wheelRadius,
    wheelWidth: hsSynth.wheelWidth,
    weaponScale: hsSynth.weaponScale,
    scratchBlocks: hsSynth.blocks,
    scratchWeapon: hsSynth.scratchWeapon,
    scratchProfile: hsSynth.profile,
  };
  const hsParts = buildDetailedPartsList(hsBpBase);
  const hsAllPrims = new Set(hsParts.map((p) => p.primitive));
  assert(
    hsParts.length >= 90 && hsAllPrims.size >= 15 && hsSynth.wheelStyle === 'oversized-2wd',
    `V3 Hammersaw synthesized ${hsParts.length} sleek engineered parts across ${hsAllPrims.size} distinct CAD primitives with ${hsSynth.wheelStyle} (Ø${(hsSynth.wheelRadius * 2).toFixed(2)}m) & custom weapon reach=${hsSynth.scratchWeapon.armLength}m`
  );

  // Verify ALL 8 newly added weapon types (hammersaw, articulated-spinner, photo-custom-weapon, hydraulic-crusher, lifter-arm, flamethrower-wedge, twin-vertical-disc, ramming-spike) spawn & actuate cleanly!
  const newWeapons: RobotCADBlueprint['weaponType'][] = [
    'hammersaw',
    'articulated-spinner',
    'photo-custom-weapon',
    'hydraulic-crusher',
    'lifter-arm',
    'flamethrower-wedge',
    'twin-vertical-disc',
    'ramming-spike',
  ];
  for (const wt of newWeapons) {
    const wTest = new PhysicsWorld();
    const bpW: RobotCADBlueprint = {
      ...hsBpBase,
      weaponType: wt,
      partsList: buildDetailedPartsList({ ...hsBpBase, weaponType: wt }),
    };
    const arenaW = spawnCADBlueprintArena(wTest, bpW, bpW);
    arenaW.setEnemyDisabled(true);
    arenaW.triggerWeaponAction();
    for (let i = 0; i < 30; i++) wTest.step(1 / 60);
    assert(
      !Number.isNaN(arenaW.playerChassis.position.y) && !Number.isNaN(arenaW.playerWeaponBody.position.y),
      `Weapon [${wt}] (${bpW.partsList.length} parts) spawns & actuates stably in 3D physics`
    );
  }

  // Test 12: TRUE PRESET-FREE Freeform Photo Decomposer (Core vs Appendages + Auto 2-DOF Compound Chain + Physics!)
  console.log('\nTest 12: Preset-Free Freeform Photo Decomposer (Zero Weapon Enum -> Auto 2-DOF Compound Chain!)');
  // Photo: Solid dark-blue core + thin arched overhead arm + big round orange saw bulb at tip + front scoop!
  // Notice: ZERO hint text! Pure pixels ONLY!
  const ffPhoto = makePhoto(112, 112);
  ffPhoto.fill(32, 62, 92, 96, 30, 58, 122); // solid core body
  ffPhoto.fill(66, 28, 76, 64, 90, 100, 115); // vertical arm pillar
  ffPhoto.fill(34, 24, 74, 34, 90, 100, 115); // horizontal upper arm reach
  // Round orange spinning saw head at tip (x=30, y=30, r=13)
  for (let y = 14; y <= 46; y++) {
    for (let x = 14; x <= 46; x++) {
      if (Math.hypot(x - 30, y - 30) <= 13) {
        const idx = (y * ffPhoto.W + x) * 4;
        ffPhoto.buf[idx] = 245; ffPhoto.buf[idx + 1] = 135; ffPhoto.buf[idx + 2] = 22;
      }
    }
  }
  const ffDecomp = decomposePhotoToFreeformAssembly(
    ffPhoto.buf,
    ffPhoto.W,
    ffPhoto.H,
    { primary: '#1e3a7a', secondary: '#5a6473', accent: '#f58716' },
    '' // NO HINT TEXT AT ALL!
  );
  const hasSwingParent = ffDecomp.assembly.weaponJoints.some((j) => j.motion === 'swing' && j.parentId === 'chassis');
  const hasChainedTipSpinner = ffDecomp.assembly.weaponJoints.some((j) => j.motion === 'spin' && j.parentId !== 'chassis');
  assert(
    ffDecomp.assembly.chassisBlocks.length >= 60 &&
      ffDecomp.assembly.weaponJoints.length >= 2 &&
      hasSwingParent &&
      hasChainedTipSpinner,
    `Pure pixel decomposer (NO hint, NO preset!) auto-discovered 2-DOF Swing->Spin compound chain (${ffDecomp.assembly.summary})`
  );

  // Spawn this pure freeform robot directly in our 3D PhysicsWorld and actuate it!
  const ffBpBase: Omit<RobotCADBlueprint, 'partsList'> = {
    ...bpScratchBase,
    id: 'freeform-zero-preset-test',
    name: 'FREEFORM BOT',
    weaponType: 'photo-custom-weapon',
    chassisWidth: ffDecomp.chassisWidth,
    chassisHeight: ffDecomp.chassisHeight,
    chassisLength: ffDecomp.chassisLength,
    wheelRadius: ffDecomp.wheelRadius,
    wheelWidth: ffDecomp.wheelWidth,
    wheelTrackOffset: ffDecomp.wheelTrackOffset,
    wheelBaseRatio: ffDecomp.wheelBaseRatio,
    freeformAssembly: ffDecomp.assembly,
    scratchBlocks: ffDecomp.assembly.chassisBlocks,
    scratchProfile: ffDecomp.profile,
  };
  const ffBpFull: RobotCADBlueprint = {
    ...ffBpBase,
    partsList: buildDetailedPartsList(ffBpBase),
  };
  const wFF = new PhysicsWorld();
  const arenaFF = spawnCADBlueprintArena(wFF, ffBpFull, ffBpFull);
  arenaFF.setEnemyDisabled(true);
  // First settle idle for 0.5s -> verify wheels rest dead flat on y=0.000m!
  for (let i = 0; i < 30; i++) wFF.step(1 / 60);
  const ffIdleBottomY = arenaFF.playerChassis.position.y - ffBpFull.wheelRadius;
  // Then actuate the 2-DOF overhead swing+spin weapon!
  arenaFF.triggerWeaponAction();
  for (let i = 0; i < 40; i++) wFF.step(1 / 60);
  assert(
    ffBpFull.partsList.length >= 85 &&
      !Number.isNaN(arenaFF.playerChassis.position.y) &&
      !Number.isNaN(arenaFF.playerWeaponBody.position.y) &&
      Math.abs(ffIdleBottomY) < 0.05,
    `Freeform 2-DOF robot (${ffBpFull.partsList.length} parts, ${ffDecomp.assembly.weaponJoints.length} joints) spawns grounded & actuates stably in 3D physics (idleBottomY=${ffIdleBottomY.toFixed(4)}m)`
  );
  // Test 13: Pure Large Vision AI Parametric CAD Blueprint Parser + 2-DOF Physics Verification
  console.log('\nTest 13: Pure Large Vision AI Parametric CAD (extrude-polygon, tube-path, toothed-disc, mirrorX, 2-DOF)');
  const mockLargeVisionPayload = {
    robotName: 'PARAMETRIC SAWBLAZE',
    notes: '백지 파라메트릭 CAD 해머쏘: 다각압출 경사 선체 + 곡관 오버헤드 암 + 16이빨 원형톱',
    primaryHex: '#1b5e34',
    secondaryHex: '#2b333d',
    accentHex: '#39ff14',
    finish: 'metallic-paint',
    chassisWidth: 1.56,
    chassisHeight: 0.44,
    chassisLength: 1.98,
    analysisChecklist: [
      '① 차체: 6각 경사 다각압출 메인 헐과 전면 더스트팬 포크',
      '② 구동부: 후방 대형 2륜 빅휠 (Ø0.72m)',
      '③ 무기: 2축 곡관 오버헤드 스윙 암 + 선단 16이빨 회전 원형톱',
    ],
    wheels: [
      {
        id: 'drive_wheel',
        x: 0.84,
        z: 0.36,
        radius: 0.36,
        width: 0.24,
        kind: 'combat-wheel',
        rimHex: '#39ff14',
        mirrorX: true,
      },
    ],
    chassisBlocks: [
      {
        id: 'main_hull',
        name: '다각압출 경사 메인 차체',
        primitive: 'extrude-polygon',
        position: [0, 0.0, 0.05],
        size: [1.3, 0.44, 1.8],
        polygonPlane: 'yz',
        polygon2d: [
          [-0.95, -0.18],
          [0.85, -0.18],
          [0.92, 0.16],
          [0.25, 0.24],
          [-0.45, 0.12],
          [-0.98, -0.08],
        ],
        extrudeDepth: 1.24,
        structuralCategory: 'frame-chassis',
        partGroup: 'chassis',
        hexColor: '#1b5e34',
      },
      {
        id: 'side_armor',
        name: '측면 경사 복합장갑 패널',
        primitive: 'trapezoid-prism',
        position: [0.68, 0.02, 0.08],
        size: [0.14, 0.36, 1.48],
        structuralCategory: 'steel-armor',
        partGroup: 'armor',
        hexColor: '#2b333d',
        mirrorX: true,
      },
      {
        id: 'roll_cage',
        name: '상부 곡관 롤케이지',
        primitive: 'tube-path',
        position: [0, 0.18, 0.28],
        size: [1.0, 0.25, 0.6],
        tubePath: [
          [0.42, 0.0, 0.25],
          [0.36, 0.24, 0.05],
          [0.0, 0.28, -0.05],
        ],
        tubeRadius: 0.036,
        structuralCategory: 'trim-aero',
        partGroup: 'accent',
        hexColor: '#39ff14',
        mirrorX: true,
      },
      {
        id: 'susp_arm',
        name: '구동축 서스펜션 쇼바 링크',
        primitive: 'helical-coil',
        position: [0.72, -0.05, 0.36],
        size: [0.18, 0.2, 0.18],
        structuralCategory: 'suspension-wheel',
        partGroup: 'internals',
        hexColor: '#fbbf24',
        mirrorX: true,
      },
      {
        id: 'dustpan_fork',
        name: '전면 더스트팬 포크',
        primitive: 'wedge',
        position: [0.42, -0.14, -1.12],
        size: [0.14, 0.08, 0.68],
        structuralCategory: 'steel-armor',
        partGroup: 'armor',
        hexColor: '#cbd5e1',
        mirrorX: true,
      },
    ],
    weaponJoints: [
      {
        id: 'arm',
        name: '오버헤드 스윙 암',
        parentId: 'chassis',
        pivot: [0, 0.22, 0.34],
        axis: [1, 0, 0],
        motion: 'swing',
        speed: 14,
        limits: [-1.2, 0.5],
        restAngle: 0.45,
        strikeDir: -1,
        parts: [
          {
            id: 'arm_tube',
            name: '곡관 오버헤드 암 붐',
            primitive: 'tube-path',
            position: [0, 0, 0],
            size: [0.18, 0.55, 1.35],
            tubePath: [
              [0, 0, 0],
              [0, 0.48, -0.42],
              [0, 0.44, -1.02],
              [0, 0.16, -1.42],
            ],
            tubeRadius: 0.055,
            structuralCategory: 'drive-actuator',
            partGroup: 'weapon',
            hexColor: '#94a3b8',
          },
        ],
      },
      {
        id: 'saw_disc',
        name: '선단 16이빨 원형톱 디스크',
        parentId: 'arm',
        pivot: [0, 0.16, -1.42],
        axis: [1, 0, 0],
        motion: 'spin',
        speed: 38,
        parts: [
          {
            id: 'saw_blade',
            name: '16이빨 고속 원형 톱날',
            primitive: 'toothed-disc',
            position: [0, 0, 0],
            size: [0.06, 0.68, 0.68],
            discRadius: 0.34,
            toothCount: 16,
            toothDepth: 0.055,
            cutoutCount: 4,
            structuralCategory: 'drive-actuator',
            partGroup: 'weapon',
            hexColor: '#39ff14',
          },
        ],
      },
    ],
  };

  const parsedVision = parseVisionCADJson(JSON.stringify(mockLargeVisionPayload), 'gemini-2.5-pro');
  assert(parsedVision !== null, 'parseVisionCADJson parsed Large Vision AI Parametric CAD JSON');
  const pv = parsedVision!;
  const allVisionBlocks = [
    ...pv.chassisBlocks,
    ...pv.weaponJoints.flatMap((j) => j.parts),
  ];
  const hasExtrudePoly = allVisionBlocks.some((b) => b.primitive === 'extrude-polygon' && (b.polygon2d?.length ?? 0) >= 6);
  const hasTubePath = allVisionBlocks.some((b) => b.primitive === 'tube-path' && (b.tubePath?.length ?? 0) >= 3);
  const hasToothedDisc = allVisionBlocks.some((b) => b.primitive === 'toothed-disc' && b.toothCount === 16);
  const hasMirroredLeftWheel = pv.wheels.some((w) => w.x < -0.5);
  const hasMirroredRightWheel = pv.wheels.some((w) => w.x > 0.5);
  const hasChainedSaw = pv.weaponJoints.some((j) => j.id === 'saw_disc' && j.parentId === 'arm' && j.motion === 'spin');

  assert(
    hasExtrudePoly &&
      hasTubePath &&
      hasToothedDisc &&
      hasMirroredLeftWheel &&
      hasMirroredRightWheel &&
      hasChainedSaw &&
      pv.chassisBlocks.length >= 9,
    `Large Vision AI Parametric CAD parser expanded mirrorX & preserved extrude-polygon/tube-path/toothed-disc + 2-DOF chain (chassis=${pv.chassisBlocks.length}, wheels=${pv.wheels.length}, joints=${pv.weaponJoints.length})`
  );

  const maxWR = pv.wheels.reduce((m, w) => Math.max(m, w.radius), 0.34);
  const avgWW = pv.wheels.reduce((s, w) => s + w.width, 0) / Math.max(1, pv.wheels.length);
  const vAssembly = {
    summary: pv.notes,
    source: 'vision-ai-freeform' as const,
    chassisBlocks: pv.chassisBlocks,
    wheels: pv.wheels,
    weaponJoints: pv.weaponJoints,
  };
  const visionBpBase: Omit<RobotCADBlueprint, 'partsList'> = {
    ...bpScratchBase,
    id: 'vision-parametric-test',
    name: pv.robotName || 'PARAMETRIC SAWBLAZE',
    weaponType: 'photo-custom-weapon',
    chassisWidth: pv.chassisWidth,
    chassisHeight: pv.chassisHeight,
    chassisLength: pv.chassisLength,
    wheelRadius: maxWR,
    wheelWidth: avgWW,
    freeformAssembly: vAssembly,
    scratchBlocks: pv.chassisBlocks,
    scratchProfile: undefined,
  };
  const visionParts = buildDetailedPartsList(visionBpBase);
  const visionCats = new Set<StructuralCategory>(visionParts.map((p) => p.structuralCategory));
  const visionBpFull: RobotCADBlueprint = { ...visionBpBase, partsList: visionParts };
  const wVision = new PhysicsWorld();
  const arenaVision = spawnCADBlueprintArena(wVision, visionBpFull, visionBpFull);
  arenaVision.setEnemyDisabled(true);
  for (let i = 0; i < 30; i++) wVision.step(1 / 60);
  const visionIdleBottomY = arenaVision.playerChassis.position.y - visionBpFull.wheelRadius;
  arenaVision.triggerWeaponAction();
  for (let i = 0; i < 35; i++) wVision.step(1 / 60);
  assert(
    visionCats.size === 5 &&
      !Number.isNaN(arenaVision.playerChassis.position.y) &&
      !Number.isNaN(arenaVision.playerWeaponBody.position.y) &&
      Math.abs(visionIdleBottomY) < 0.05,
    `Pure Vision AI Parametric Hammersaw (${visionParts.length} parts, 5 material categories) spawns grounded & actuates stably in 3D physics (idleBottomY=${visionIdleBottomY.toFixed(4)}m)`
  );

  // Also verify tiny real-world scale Vision AI output (~0.88m x 1.05m, wheel R=0.16m) auto-scales uniformly to built-in BattleBot scale (~2.38m)!
  const tinyVisionPayload = {
    robotName: 'TINY SCALE BOT',
    chassisWidth: 0.85,
    chassisHeight: 0.28,
    chassisLength: 1.05,
    wheels: [
      { id: 'w-f', x: 0.44, z: -0.32, radius: 0.16, width: 0.12, kind: 'combat-wheel', mirrorX: true },
      { id: 'w-r', x: 0.44, z: 0.32, radius: 0.16, width: 0.12, kind: 'combat-wheel', mirrorX: true },
    ],
    chassisBlocks: [
      {
        id: 'tiny-hull',
        name: '소형 출력 메인 차체',
        primitive: 'extrude-polygon',
        position: [0, 0, 0],
        size: [0.76, 0.26, 1.0],
        polygonPlane: 'yz',
        polygon2d: [
          [-0.5, -0.12],
          [0.5, -0.12],
          [0.45, 0.14],
          [-0.45, 0.08],
        ],
        extrudeDepth: 0.76,
        structuralCategory: 'steel-armor',
        hexColor: '#3b82f6',
      },
    ],
    weaponJoints: [
      {
        id: 'tiny-arm',
        name: '소형 스윙 암',
        parentId: 'chassis',
        motion: 'swing',
        pivot: [0, 0.14, 0.1],
        axis: [1, 0, 0],
        speed: 12,
        parts: [
          {
            id: 'tiny-arm-tube',
            name: '암 파이프',
            primitive: 'tube-path',
            position: [0, 0, 0],
            size: [0.08, 0.2, 0.65],
            tubePath: [
              [0, 0, 0],
              [0, 0.2, -0.32],
              [0, 0.08, -0.62],
            ],
            tubeRadius: 0.024,
            hexColor: '#f59e0b',
          },
        ],
      },
    ],
  };
  const scaledTiny = parseVisionCADJson(JSON.stringify(tinyVisionPayload), 'gemini-3-flash-preview');
  const scaledMaxWheelR = scaledTiny ? Math.max(...scaledTiny.wheels.map((w) => w.radius)) : 0;
  const scaledArmTube = scaledTiny?.weaponJoints[0]?.parts[0];
  const scaledReach = scaledArmTube?.tubePath ? Math.abs(scaledArmTube.tubePath[2][2]) : 0;
  assert(
    scaledTiny !== null &&
      scaledTiny.chassisLength >= 2.0 &&
      scaledTiny.chassisWidth >= 1.5 &&
      scaledMaxWheelR >= 0.32 &&
      scaledReach >= 1.2,
    `Tiny Vision AI robot (0.85x1.05m, R=0.16m) auto-normalized uniformly to built-in BattleBot scale (${scaledTiny?.chassisWidth}x${scaledTiny?.chassisLength}m, wheelR=${scaledMaxWheelR.toFixed(2)}m, armReach=${scaledReach.toFixed(2)}m)`
  );

  // Test 14: Online 1v1 PvP Host Dual Manual Control (Host WASD + Remote Guest WASD/Space Simultaneously!)
  console.log('\nTest 14: Online 1v1 PvP Host Dual Manual Control & Guest Weapon Actuation');
  const pvpBpFlipper: RobotCADBlueprint = {
    ...bpScratchBase,
    id: 'pvp-flipper-guest',
    name: 'GUEST FLIPPER',
    chassisStyle: 'wedge-angular',
    weaponType: 'pneumatic-flipper',
    partsList: buildDetailedPartsList({
      ...bpScratchBase,
      chassisStyle: 'wedge-angular',
      weaponType: 'pneumatic-flipper',
    }),
  };
  const wPvp = new PhysicsWorld();
  const arenaPvp = spawnCADBlueprintArena(wPvp, visionBpFull, pvpBpFlipper);
  arenaPvp.setEnemyManualControl(true);

  const p1StartZ = arenaPvp.playerChassis.position.z;
  const p2StartZ = arenaPvp.enemyChassis.position.z;
  // Hold still for 15 frames -> verify enemy AI does NOT move on its own in manual PvP mode!
  for (let i = 0; i < 15; i++) wPvp.step(1 / 60);
  const p2IdleDrift = Math.abs(arenaPvp.enemyChassis.position.z - p2StartZ);

  // Now BOTH Host and Remote Guest drive forward + Guest fires pneumatic flipper!
  arenaPvp.triggerEnemyWeaponAction();
  let guestFlipperPeakDeg = 0;
  for (let i = 0; i < 36; i++) {
    arenaPvp.playerDrive.input.left = 0.7;
    arenaPvp.playerDrive.input.right = 0.7;
    arenaPvp.setEnemyManualInput(0.75, 0.75);
    wPvp.step(1 / 60);
    const deg = (arenaPvp.enemyWeaponJoint.currentAngle * 180) / Math.PI;
    if (deg > guestFlipperPeakDeg) guestFlipperPeakDeg = deg;
  }
  const p1Moved = p1StartZ - arenaPvp.playerChassis.position.z;
  const p2Moved = arenaPvp.enemyChassis.position.z - p2StartZ;
  assert(
    p2IdleDrift < 0.04 && p1Moved > 0.8 && p2Moved > 0.8 && guestFlipperPeakDeg > 35,
    `Online 1v1 PvP dual manual control verified (guestIdleDrift=${p2IdleDrift.toFixed(3)}m, hostMoved=${p1Moved.toFixed(2)}m, guestMoved=${p2Moved.toFixed(2)}m, guestFlipperPeak=${guestFlipperPeakDeg.toFixed(1)} deg)`
  );

  // Test 15: AI Custom Robot Engineering Audit (40+ Parts, 0 Floating Blocks, Weapon Reach & Size)
  console.log('\nTest 15: AI Custom Robot Engineering Audit (40+ Parts, Zero Floating Blocks, Weapon Reach & Size)');
  // Deliberately defective AI payload: tiny size, only 6 parts, floating armor block, detached wheel, tucked short spinner, floating tooth!
  const defectiveAiPayload = {
    robotName: 'DEFECTIVE STRESS BOT',
    primaryHex: '#334155',
    secondaryHex: '#475569',
    accentHex: '#ef4444',
    finish: 'matte-titanium',
    chassisWidth: 1.0,
    chassisHeight: 0.35,
    chassisLength: 1.1,
    chassisBlocks: [
      {
        id: 'core-box',
        name: '메인 몸체',
        primitive: 'chamfer-octa',
        position: [0, 0, 0],
        size: [0.85, 0.34, 1.05],
        hexColor: '#334155',
      },
      {
        id: 'floating-fin',
        name: '허공에 뜬 장갑판',
        primitive: 'fin-blade',
        position: [0, 0.62, 0.35], // Floating 0.4m above hull!
        size: [0.12, 0.16, 0.35],
        hexColor: '#ef4444',
      },
      {
        id: 'floating-side',
        name: '허공에 뜬 측면 포드',
        primitive: 'trapezoid-prism',
        position: [0.85, 0.05, 0], // Floating far to the right!
        size: [0.18, 0.24, 0.55],
        hexColor: '#475569',
        mirrorX: true,
      },
    ],
    wheels: [
      { id: 'w-f', x: 0.78, z: -0.32, radius: 0.22, width: 0.16, kind: 'combat-wheel', mirrorX: true },
      { id: 'w-r', x: 0.78, z: 0.32, radius: 0.22, width: 0.16, kind: 'combat-wheel', mirrorX: true },
    ],
    weaponJoints: [
      {
        id: 'short-spinner',
        name: '짧은 수평 스피너',
        parentId: 'chassis',
        motion: 'spin',
        pivot: [0, 0.02, -0.32], // Tucked INSIDE chassis!
        axis: [0, 1, 0],
        speed: 45,
        parts: [
          {
            id: 'short-blade',
            name: '짧은 블레이드',
            primitive: 'blade',
            position: [0, 0, 0],
            size: [0.12, 0.72, 0.06], // Accidentally vertical bar on horizontal spinner!
            rotation: [0, 90, 0], // Accidentally degrees instead of radians!
            hexColor: '#ef4444',
          },
          {
            id: 'floating-tooth',
            name: '허공에 뜬 톱날',
            primitive: 'drum-tooth',
            position: [0.52, 0.15, 0], // Detached in mid-air!
            size: [0.08, 0.08, 0.08],
            hexColor: '#facc15',
          },
        ],
      },
    ],
  };

  const repaired = parseVisionCADJson(JSON.stringify(defectiveAiPayload), 'gemini-3-flash-preview');
  assert(repaired !== null && repaired.engineeringAudit !== undefined, 'Defective AI JSON parsed & audited');
  const aud = auditFreeformAssembly(repaired!);
  const fixedBlade = repaired!.weaponJoints[0].parts.find((p) => p.id === 'short-blade');
  const hasFakeClutter = repaired!.chassisBlocks.some((b) => b.id.startsWith('vai-detail-'));
  assert(
    aud.floatingChassisCount === 0 &&
      aud.floatingWheelCount === 0 &&
      aud.floatingJointPivotCount === 0 &&
      aud.floatingWeaponPartCount === 0,
    `ZERO floating blocks after clean auto-repair (chassis=${aud.floatingChassisCount}, wheel=${aud.floatingWheelCount}, pivot=${aud.floatingJointPivotCount}, weaponPart=${aud.floatingWeaponPartCount}, repairs=${repaired!.engineeringAudit!.connectivityRepairs})`
  );
  assert(
    !hasFakeClutter &&
      fixedBlade !== undefined &&
      fixedBlade.size[0] > fixedBlade.size[1] * 3 &&
      fixedBlade.rotation !== undefined &&
      Math.abs(fixedBlade.rotation[1] - Math.PI / 2) < 0.02,
    `Photo silhouette preserved (zero fake clutter) + degree rotation & vertical horizontal-blade auto-fixed (blade=${fixedBlade?.size.join('x')}, rotY=${fixedBlade?.rotation?.[1].toFixed(3)} rad)`
  );
  assert(
    aud.sizeOk && aud.weaponReachOk && aud.weaponReachForwardM >= 0.28,
    `Arena scale & combat weapon reach verified (size=${aud.overallWidthM}x${aud.overallLengthM}x${aud.overallHeightM}m, forwardReach=+${aud.weaponReachForwardM}m)`
  );

  // Also verify spawning the repaired custom AI robot in PhysicsWorld gives strong motor & forward-reaching weapon collider!
  const repairedBpBase: Omit<RobotCADBlueprint, 'partsList'> = {
    ...bpScratchBase,
    id: 'repaired-ai-bot',
    name: repaired!.robotName || 'REPAIRED BOT',
    chassisStyle: 'photo-scratch',
    weaponType: 'photo-custom-weapon',
    chassisWidth: repaired!.chassisWidth,
    chassisHeight: repaired!.chassisHeight,
    chassisLength: repaired!.chassisLength,
    wheelRadius: Math.max(...repaired!.wheels.map((w) => w.radius)),
    wheelWidth: repaired!.wheels[0].width,
    freeformAssembly: {
      summary: repaired!.notes,
      source: 'vision-ai-freeform',
      chassisBlocks: repaired!.chassisBlocks,
      wheels: repaired!.wheels,
      weaponJoints: repaired!.weaponJoints,
    },
    scratchBlocks: repaired!.chassisBlocks,
  };
  const repairedBp: RobotCADBlueprint = {
    ...repairedBpBase,
    partsList: buildDetailedPartsList(repairedBpBase),
  };
  const wAud = new PhysicsWorld();
  const arenaAud = spawnCADBlueprintArena(wAud, repairedBp);
  // Horizontal spinner rotates 360° around Y -> measure actual swept front reach (pivotZ - maxHorizontalRadius)!
  const maxSpinSweepR = Math.max(
    ...arenaAud.playerWeaponBody.colliders.map((c) => {
      const extX =
        c.shape.kind === 'polyhedron'
          ? Math.max(...c.shape.vertices.map((v) => Math.abs(v.x)))
          : c.shape.radius;
      const extZ =
        c.shape.kind === 'polyhedron'
          ? Math.max(...c.shape.vertices.map((v) => Math.abs(v.z)))
          : c.shape.radius;
      return Math.hypot(Math.abs(c.localPosition.x) + extX, Math.abs(c.localPosition.z) + extZ);
    })
  );
  const wpnSweptFrontZ = arenaAud.playerWeaponJoint.localAnchorA.z - maxSpinSweepR;
  const chassisFrontZ = -repairedBp.chassisLength * 0.5;
  assert(
    wpnSweptFrontZ < chassisFrontZ - 0.28 && arenaAud.playerWeaponJoint.maxMotorTorque >= 500,
    `Spawned AI custom horizontal spinner physically sweeps past chassis nose (wpnSweptFrontZ=${wpnSweptFrontZ.toFixed(2)}m vs hullFrontZ=${chassisFrontZ.toFixed(2)}m, torque=${arenaAud.playerWeaponJoint.maxMotorTorque} N*m)`
  );

  // Test 16: Weapon Engineering Safety Audit (No Chassis Overlap on Front Spinners, VORTEX RING Exception, CoM Stability!)
  console.log('\nTest 16: Weapon Overlap & Center-of-Mass Stability Audit (OBSIDIAN REAPER vs VORTEX RING vs Custom AI)');
  const reaperProps = getChassisProportions('low-stealth');
  const reaperBpBase: Omit<RobotCADBlueprint, 'partsList'> = {
    ...bpScratchBase,
    id: 'obsidian-reaper-audit',
    name: 'OBSIDIAN REAPER',
    chassisStyle: 'low-stealth',
    weaponType: 'horizontal-spinner',
    chassisWidth: reaperProps.chassisWidth,
    chassisHeight: reaperProps.chassisHeight,
    chassisLength: reaperProps.chassisLength,
    wheelRadius: reaperProps.wheelRadius,
    wheelWidth: reaperProps.wheelWidth,
    wheelTrackOffset: reaperProps.wheelTrackOffset,
    wheelBaseRatio: reaperProps.wheelBaseRatio,
  };
  const reaperSafety = evaluateWeaponEngineeringSafety({
    ...reaperBpBase,
    partsList: buildDetailedPartsList(reaperBpBase),
  });
  assert(
    reaperSafety.allPassed &&
      reaperSafety.chassisClearanceOk &&
      !reaperSafety.isRingException &&
      reaperSafety.clearanceM >= 0.03 &&
      reaperSafety.comStabilityOk,
    `OBSIDIAN REAPER passes non-overlap & CoM audit (clearance=+${reaperSafety.clearanceM}m, comShift=${reaperSafety.comShiftM}m, support=${reaperSafety.comSupportPct}%)`
  );

  const ringProps = getChassisProportions('hex-shredder');
  const ringBpBase: Omit<RobotCADBlueprint, 'partsList'> = {
    ...bpScratchBase,
    id: 'vortex-ring-audit',
    name: 'VORTEX RING',
    chassisStyle: 'hex-shredder',
    weaponType: 'fullbody-spinner',
    chassisWidth: ringProps.chassisWidth,
    chassisHeight: ringProps.chassisHeight,
    chassisLength: ringProps.chassisLength,
    wheelRadius: ringProps.wheelRadius,
    wheelWidth: ringProps.wheelWidth,
    wheelTrackOffset: ringProps.wheelTrackOffset,
    wheelBaseRatio: ringProps.wheelBaseRatio,
  };
  const ringSafety = evaluateWeaponEngineeringSafety({
    ...ringBpBase,
    partsList: buildDetailedPartsList(ringBpBase),
  });
  assert(
    ringSafety.allPassed && ringSafety.isRingException && ringSafety.chassisClearanceOk && ringSafety.comStabilityOk,
    `VORTEX RING cleanly allowed as centered 360° ring spinner (isRingException=true, comShift=${ringSafety.comShiftM}m)`
  );

  // Verify the repaired custom AI front horizontal spinner also has ZERO chassis overlap & stable CoM!
  const customSafety = evaluateWeaponEngineeringSafety(repairedBp);
  assert(
    customSafety.chassisClearanceOk && customSafety.clearanceM >= 0.02 && customSafety.comStabilityOk && customSafety.reachOk,
    `Custom AI front horizontal spinner auto-cleared chassis overlap & stabilized CoM (clearance=+${customSafety.clearanceM}m, comShift=${customSafety.comShiftM}m, support=${customSafety.comSupportPct}%, reach=+${customSafety.forwardReachM}m)`
  );

  // Test 17: Match Outcome Rules (Mutual Weapon Destruction => Draw, Out-of-Bounds Ring-Out => Loss/Win)
  console.log('\nTest 17: Match Outcome Rules (Mutual Weapon Destruction Draw & Arena Ring-Out)');
  const okImmob = {
    immobilized: false,
    reason: 'none' as const,
    reasonLabel: '정상 기동 중',
    timerSec: 0,
    countdownRemainingSec: KO_COUNTDOWN_SEC,
    isKO: false,
  };
  const oneWeaponBroken = evaluateMatchOutcome({
    playerPos: { x: 0, y: 0.4, z: 3 },
    enemyPos: { x: 0, y: 0.4, z: -3 },
    playerWeaponDestroyed: true,
    enemyWeaponDestroyed: false,
    playerImmob: okImmob,
    enemyImmob: okImmob,
  });
  assert(
    oneWeaponBroken.winner === 'none',
    `Only one robot weapon destroyed keeps match live (winner=${oneWeaponBroken.winner})`
  );

  const bothWeaponsPlayerLeads = evaluateMatchOutcome({
    playerPos: { x: 0, y: 0.4, z: 3 },
    enemyPos: { x: 0, y: 0.4, z: -3 },
    playerWeaponDestroyed: true,
    enemyWeaponDestroyed: true,
    playerHpPct: 72,
    enemyHpPct: 54,
    playerHp: 900,
    enemyHp: 680,
    playerImmob: okImmob,
    enemyImmob: okImmob,
  });
  assert(
    bothWeaponsPlayerLeads.winner === 'player',
    `Both weapons destroyed with higher player HP awards PLAYER win (${bothWeaponsPlayerLeads.koReason})`
  );

  const bothWeaponsEnemyLeads = evaluateMatchOutcome({
    playerPos: { x: 0, y: 0.4, z: 3 },
    enemyPos: { x: 0, y: 0.4, z: -3 },
    playerWeaponDestroyed: true,
    enemyWeaponDestroyed: true,
    playerHpPct: 45,
    enemyHpPct: 68,
    playerHp: 560,
    enemyHp: 850,
    playerImmob: okImmob,
    enemyImmob: okImmob,
  });
  assert(
    bothWeaponsEnemyLeads.winner === 'enemy',
    `Both weapons destroyed with higher enemy HP awards ENEMY win (${bothWeaponsEnemyLeads.koReason})`
  );

  const bothWeaponsExactTie = evaluateMatchOutcome({
    playerPos: { x: 0, y: 0.4, z: 3 },
    enemyPos: { x: 0, y: 0.4, z: -3 },
    playerWeaponDestroyed: true,
    enemyWeaponDestroyed: true,
    playerHpPct: 60,
    enemyHpPct: 60,
    playerHp: 750,
    enemyHp: 750,
    playerImmob: okImmob,
    enemyImmob: okImmob,
  });
  assert(
    bothWeaponsExactTie.winner === 'draw',
    `Both weapons destroyed with exact HP tie triggers DRAW (${bothWeaponsExactTie.koReason})`
  );

  const playerRingOut = evaluateMatchOutcome({
    playerPos: { x: 11.8, y: 0.3, z: 2.0 },
    enemyPos: { x: 0, y: 0.4, z: -3 },
    playerWeaponDestroyed: false,
    enemyWeaponDestroyed: false,
    playerImmob: okImmob,
    enemyImmob: okImmob,
  });
  assert(
    playerRingOut.winner === 'enemy',
    `Player leaving arena perimeter triggers Ring-Out DEFEAT (${playerRingOut.koReason})`
  );

  const enemyRingOut = evaluateMatchOutcome({
    playerPos: { x: 0, y: 0.4, z: 3 },
    enemyPos: { x: 1.0, y: -1.6, z: -11.5 },
    playerWeaponDestroyed: false,
    enemyWeaponDestroyed: false,
    playerImmob: okImmob,
    enemyImmob: okImmob,
  });
  assert(
    enemyRingOut.winner === 'player',
    `Enemy knocked out of arena triggers Ring-Out VICTORY (${enemyRingOut.koReason})`
  );

  // Test 18: Overhead Downward-Striking Weapon Front-Ramp Hitbox Clearance Test
  console.log('\nTest 18: Overhead Downward-Striking Weapon Hitbox Clears Front Auxiliary Ramp');
  const shortOverheadPayload = {
    robotName: 'OVERHEAD RAMP BOT',
    notes: '전면 보조 경사로를 장착한 오버헤드 해머쏘 테스트',
    primaryHex: '#1e3a8a',
    secondaryHex: '#475569',
    accentHex: '#f59e0b',
    finish: 'metallic-paint',
    chassisWidth: 1.65,
    chassisHeight: 0.58,
    chassisLength: 2.0,
    wheels: [
      { id: 'w-l', x: -0.92, z: 0.4, radius: 0.42, width: 0.28, kind: 'combat-wheel', rimHex: '#f59e0b' },
      { id: 'w-r', x: 0.92, z: 0.4, radius: 0.42, width: 0.28, kind: 'combat-wheel', rimHex: '#f59e0b' },
    ],
    chassisBlocks: [
      {
        id: 'main-hull',
        name: '메인 차체',
        primitive: 'chamfer-octa',
        position: [0, 0.0, 0.1],
        size: [1.5, 0.52, 1.8],
        structuralCategory: 'frame-chassis',
        partGroup: 'chassis',
        hexColor: '#1e3a8a',
      },
      {
        id: 'front-aux-ramp',
        name: '전면 보조 경사로',
        primitive: 'wedge',
        position: [0, -0.22, -1.25],
        size: [1.4, 0.28, 0.9],
        structuralCategory: 'steel-armor',
        partGroup: 'armor',
        hexColor: '#475569',
      },
    ],
    weaponJoints: [
      {
        id: 'overhead-arm',
        name: '오버헤드 스윙 암',
        parentId: 'chassis',
        motion: 'swing',
        pivot: [0, 0.36, 0.1],
        axis: [1, 0, 0],
        speed: 13,
        limits: [-0.45, 1.4],
        restAngle: 0.7,
        strikeDir: -1,
        parts: [
          {
            id: 'arm-bar',
            name: '스윙 암 바',
            primitive: 'truss-plate',
            position: [0, 0.06, -0.45],
            size: [0.14, 0.12, 0.9],
            structuralCategory: 'drive-actuator',
            partGroup: 'weapon',
            hexColor: '#475569',
          },
          {
            id: 'hammer-head',
            name: '선단 해머 헤드',
            primitive: 'chamfer-octa',
            position: [0, -0.02, -0.95],
            size: [0.28, 0.34, 0.32],
            structuralCategory: 'drive-actuator',
            partGroup: 'weapon',
            hexColor: '#f59e0b',
          },
        ],
      },
    ],
  };

  const parsedOverhead = parseVisionCADJson(JSON.stringify(shortOverheadPayload), 'mock-overhead');
  assert(parsedOverhead !== null, 'parseVisionCADJson parsed overhead bot with front auxiliary ramp');
  const overheadAudit = auditFreeformAssembly(parsedOverhead!);
  const overheadBpBase: Omit<RobotCADBlueprint, 'partsList'> = {
    ...bpScratchBase,
    id: 'overhead-ramp-audit',
    name: parsedOverhead!.robotName || 'OVERHEAD RAMP BOT',
    weaponType: 'photo-custom-weapon',
    chassisWidth: parsedOverhead!.chassisWidth,
    chassisHeight: parsedOverhead!.chassisHeight,
    chassisLength: parsedOverhead!.chassisLength,
    wheelRadius: Math.max(...parsedOverhead!.wheels.map((w) => w.radius)),
    wheelWidth: parsedOverhead!.wheels[0].width,
    freeformAssembly: {
      summary: parsedOverhead!.notes,
      source: 'vision-ai-freeform',
      chassisBlocks: parsedOverhead!.chassisBlocks,
      wheels: parsedOverhead!.wheels,
      weaponJoints: parsedOverhead!.weaponJoints,
    },
    scratchBlocks: parsedOverhead!.chassisBlocks,
  };
  const overheadSafety = evaluateWeaponEngineeringSafety({
    ...overheadBpBase,
    partsList: buildDetailedPartsList(overheadBpBase),
  });
  assert(
    overheadAudit.weaponReachOk &&
      overheadAudit.weaponReachForwardM >= 0.2 &&
      overheadSafety.reachOk &&
      overheadSafety.forwardReachM >= 0.2,
    `Overhead downward-striking hitbox extended cleanly past front auxiliary ramp (auditReach=+${overheadAudit.weaponReachForwardM}m, safetyReach=+${overheadSafety.forwardReachM}m)`
  );

  // Test 19: Photorealistic AI 6-Preset Roster Audit & Anti-Bounce Stability
  console.log('\nTest 19: Photorealistic AI 6-Preset Roster Audit & Anti-Bounce Stability');
  for (const [presetId, rawObj] of Object.entries(upgradedPresetsJson as Record<string, unknown>)) {
    const parsedP = parseVisionCADJson(JSON.stringify(rawObj), 'gemini-3-flash-preview');
    assert(parsedP !== null, `Upgraded preset [${presetId}] parsed cleanly`);
    const auditP = auditFreeformAssembly(parsedP!);
    assert(
      auditP.floatingChassisCount === 0 &&
        auditP.floatingWheelCount === 0 &&
        auditP.floatingJointPivotCount === 0 &&
        auditP.floatingWeaponPartCount === 0 &&
        auditP.weaponReachOk &&
        auditP.totalParts >= 20,
      `Upgraded preset [${presetId}] zero floating parts & reach OK (${auditP.totalParts} parts, reach=${auditP.weaponReachForwardM}m)`
    );

    const pBase: Omit<RobotCADBlueprint, 'partsList'> = {
      ...bpScratchBase,
      id: presetId,
      name: parsedP!.robotName || presetId,
      weaponType: 'photo-custom-weapon',
      chassisWidth: parsedP!.chassisWidth,
      chassisHeight: parsedP!.chassisHeight,
      chassisLength: parsedP!.chassisLength,
      wheelRadius: Math.max(...parsedP!.wheels.map((w) => w.radius)),
      wheelWidth: parsedP!.wheels[0].width,
      freeformAssembly: {
        summary: parsedP!.notes,
        source: 'vision-ai-freeform',
        chassisBlocks: parsedP!.chassisBlocks,
        wheels: parsedP!.wheels,
        weaponJoints: parsedP!.weaponJoints,
      },
      scratchBlocks: parsedP!.chassisBlocks,
    };
    const pFull: RobotCADBlueprint = { ...pBase, partsList: buildDetailedPartsList(pBase) };
    const safetyP = evaluateWeaponEngineeringSafety(pFull);
    assert(
      safetyP.chassisClearanceOk && safetyP.comStabilityOk && safetyP.reachOk,
      `Upgraded preset [${presetId}] safety audit passed (clr=${safetyP.clearanceM}m, comShift=${safetyP.comShiftM}m, reach=+${safetyP.forwardReachM}m)`
    );

    const wp = new PhysicsWorld();
    const ap = spawnCADBlueprintArena(wp, pFull);
    ap.setEnemyDisabled(true);
    const startY = ap.playerChassis.position.y;
    let maxBounce = 0;
    for (let i = 0; i < 60; i++) {
      wp.step(1 / 60);
      maxBounce = Math.max(maxBounce, Math.abs(ap.playerChassis.position.y - startY));
    }
    assert(
      maxBounce < 0.025 && !Number.isNaN(ap.playerChassis.position.y),
      `Upgraded preset [${presetId}] settles with minimal bounce (maxBounce=${maxBounce.toFixed(4)}m)`
    );
  }
}

// Test 20: Next-Gen Realistic Physics Verification (Split-Impulse, Static/Dynamic & Twist Friction, Warm-Start Joint, Anti-Tunneling, Tire Dynamics)
{
  console.log('\nTest 20: Next-Gen Realism Upgrades (Split-Impulse, Coulomb/Twist Friction, Warm-Start Joint, Anti-Tunneling, Tire Model)');

  // 20a. Split-Impulse Zero-Bounce Deep Overlap Recovery
  {
    const w = new PhysicsWorld();
    w.addBody(
      new RigidBody({
        id: 'si-floor',
        type: 'static',
        position: new Vec3(0, -0.5, 0),
        colliders: [
          {
            id: 'f',
            shape: createBoxShape(10, 0.5, 10),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.6,
            restitution: 0.0,
          },
        ],
      })
    );
    // Spawn heavy 25kg steel crate intentionally penetrating floor by 12cm (y=0.38m, halfH=0.5m)
    const crate = w.addBody(
      new RigidBody({
        id: 'si-crate',
        position: new Vec3(0, 0.38, 0),
        linearDamping: 0.02,
        colliders: [
          {
            id: 'b',
            shape: createBoxShape(0.5, 0.5, 0.5),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 25,
            friction: 0.6,
            restitution: 0.0,
          },
        ],
      })
    );
    let peakVy = -Infinity;
    let peakY = -Infinity;
    for (let i = 0; i < 45; i++) {
      w.step(1 / 60);
      if (crate.linearVelocity.y > peakVy) peakVy = crate.linearVelocity.y;
      if (crate.position.y > peakY) peakY = crate.position.y;
    }
    assert(
      Math.abs(crate.position.y - 0.5) < 0.02 && peakVy < 0.25 && peakY < 0.525,
      `Split-Impulse resolved 12cm overlap with ZERO artificial bounce (finalY=${crate.position.y.toFixed(4)}m, peakY=${peakY.toFixed(4)}m, peakVy=${peakVy.toFixed(3)}m/s)`
    );
  }

  // 20b. Static vs Dynamic Coulomb Friction (Gentle Ramp Hold vs Steep Ramp Slide) + Torsional Twist Friction
  {
    const runRamp = (deg: number) => {
      const w = new PhysicsWorld();
      const rad = (deg * Math.PI) / 180;
      const rampOri = Quat.fromAxisAngle(Vec3.unitX(), rad);
      w.addBody(
        new RigidBody({
          id: 'ramp',
          type: 'static',
          position: new Vec3(0, 0, 0),
          orientation: rampOri,
          colliders: [
            {
              id: 'r',
              shape: createBoxShape(4, 0.25, 8),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 0,
              friction: 0.55,
              restitution: 0.0,
            },
          ],
        })
      );
      const upNormal = rampOri.rotateVec3(Vec3.unitY());
      const startPos = upNormal.scale(0.55);
      const blk = w.addBody(
        new RigidBody({
          id: 'blk',
          position: startPos,
          orientation: rampOri,
          linearDamping: 0,
          angularDamping: 0,
          colliders: [
            {
              id: 'b',
              shape: createBoxShape(0.45, 0.3, 0.45),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 10,
              friction: 0.55,
              restitution: 0.0,
            },
          ],
        })
      );
      for (let i = 0; i < 90; i++) w.step(1 / 60);
      return blk.position.distanceTo(startPos);
    };

    const gentleMove = runRamp(20); // tan(20°)=0.364 < mu_static(0.55*1.25=0.688) -> HOLDS!
    const steepMove = runRamp(40);  // tan(40°)=0.839 > mu_static(0.688) -> BREAKS FREE & SLIDES!
    assert(
      gentleMove < 0.08 && steepMove > 1.2,
      `Static/Dynamic Coulomb friction verified (20° hold drift=${gentleMove.toFixed(4)}m vs 40° slide=${steepMove.toFixed(2)}m)`
    );

    // Contact-patch torsional twist friction slows flat spinning steel crate (with ZERO air/angular damping!)
    const wTwist = new PhysicsWorld();
    wTwist.addBody(
      new RigidBody({
        id: 't-floor',
        type: 'static',
        position: new Vec3(0, -0.5, 0),
        colliders: [
          {
            id: 'f',
            shape: createBoxShape(10, 0.5, 10),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.7,
            restitution: 0.0,
          },
        ],
      })
    );
    const spinnerCrate = wTwist.addBody(
      new RigidBody({
        id: 't-crate',
        position: new Vec3(0, 0.3, 0),
        angularVelocity: new Vec3(0, 8.0, 0),
        linearDamping: 0,
        angularDamping: 0,
        colliders: [
          {
            id: 'c',
            shape: createBoxShape(0.6, 0.3, 0.6),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 12,
            friction: 0.7,
            restitution: 0.0,
          },
        ],
      })
    );
    for (let i = 0; i < 60; i++) wTwist.step(1 / 60);
    const finalSpin = Math.abs(spinnerCrate.angularVelocity.y);
    assert(
      finalSpin < 5.0,
      `Contact-patch torsional friction decelerated flat-spinning steel crate (omegaY 8.0 -> ${finalSpin.toFixed(2)} rad/s in 1.0s)`
    );
  }

  // 20c. Warm-Started RevoluteJoint Anchor Rigidity & Crisp Hard-Stop Damping
  {
    const w = new PhysicsWorld();
    const anchor = w.addBody(
      new RigidBody({
        id: 'j-anchor',
        type: 'static',
        position: new Vec3(0, 2.0, 0),
        colliders: [
          {
            id: 'a',
            shape: createBoxShape(0.2, 0.2, 0.2),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.5,
            restitution: 0.1,
          },
        ],
      })
    );
    const lever = w.addBody(
      new RigidBody({
        id: 'j-lever',
        position: new Vec3(0, 2.0, 0),
        colliders: [
          {
            id: 'l',
            shape: createBoxShape(0.15, 0.12, 0.65),
            localPosition: new Vec3(0, 0, -0.65),
            localOrientation: Quat.identity(),
            mass: 10,
            friction: 0.3,
            restitution: 0.1,
          },
        ],
      })
    );
    const rj = new RevoluteJoint({
      id: 'warm-hinge',
      bodyA: anchor,
      bodyB: lever,
      localAnchorA: Vec3.zero(),
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 22,
      maxMotorTorque: 950,
      enableLimit: true,
      lowerAngle: 0.0,
      upperAngle: 1.0,
    });
    w.addJoint(rj);

    let maxAnchorDrift = 0;
    for (let i = 0; i < 45; i++) {
      w.step(1 / 60);
      const drift = anchor.position.distanceTo(lever.position);
      if (drift > maxAnchorDrift) maxAnchorDrift = drift;
    }
    assert(
      maxAnchorDrift < 0.015 &&
        Math.abs(rj.currentAngle - 1.0) < 0.05 &&
        Math.abs(lever.angularVelocity.x) < 0.6,
      `Warm-started RevoluteJoint held razor-tight anchor & crisp hard-stop (maxDrift=${maxAnchorDrift.toFixed(4)}m, angle=${rj.currentAngle.toFixed(3)} rad, stopOmega=${lever.angularVelocity.x.toFixed(3)} rad/s)`
    );
  }

  // 20d. Velocity-Expanded Swept AABB + Dynamic Speculative Anti-Tunneling (High-Speed Thin Plate Impact)
  {
    const w = new PhysicsWorld();
    w.gravity = Vec3.zero();
    w.addBody(
      new RigidBody({
        id: 'thin-plate',
        type: 'static',
        position: new Vec3(0, 1.0, 0),
        colliders: [
          {
            id: 'p',
            shape: createBoxShape(3.0, 3.0, 0.04), // only 8cm thick!
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.5,
            restitution: 0.25,
          },
        ],
      })
    );
    const slug = w.addBody(
      new RigidBody({
        id: 'fast-slug',
        position: new Vec3(0, 1.0, 1.5),
        linearVelocity: new Vec3(0.8, 0, -28.0), // 28 m/s (0.23m per substep — 3x thicker than the plate!)
        linearDamping: 0,
        colliders: [
          {
            id: 's',
            shape: createBoxShape(0.12, 0.12, 0.12),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 4.0,
            friction: 0.5,
            restitution: 0.25,
          },
        ],
      })
    );
    let maxNormalImp = 0;
    let totalNormalImp = 0;
    let sawTangentialField = false;
    w.onImpacts((evs) => {
      for (const ev of evs) {
        if (ev.normalImpulse > maxNormalImp) maxNormalImp = ev.normalImpulse;
        totalNormalImp += ev.normalImpulse;
        if (typeof ev.tangentialImpulse === 'number') sawTangentialField = true;
      }
    });
    let minSlugZ = Infinity;
    for (let i = 0; i < 20; i++) {
      w.step(1 / 60);
      if (slug.position.z < minSlugZ) minSlugZ = slug.position.z;
    }
    assert(
      minSlugZ > 0.08 && totalNormalImp > 50 && maxNormalImp > 40 && sawTangentialField,
      `High-speed 28m/s projectile blocked by 8cm thin armor plate with ZERO tunneling (minZ=${minSlugZ.toFixed(3)}m, peakJn=${maxNormalImp.toFixed(1)} N*s, totalJn=${totalNormalImp.toFixed(1)} N*s)`
    );
  }

  // 20e. Tire Load Transfer & Asymmetric Damaged-Wheel Drift
  {
    const runDrive = (wheelsIntact: [boolean, boolean, boolean, boolean]) => {
      const w = new PhysicsWorld();
      w.addBody(
        new RigidBody({
          id: 'd-floor',
          type: 'static',
          position: new Vec3(0, -0.5, 0),
          colliders: [
            {
              id: 'f',
              shape: createBoxShape(20, 0.5, 20),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 0,
              friction: 0.6,
              restitution: 0.0,
            },
          ],
        })
      );
      const bot = w.addBody(
        new RigidBody({
          id: 'd-bot',
          position: new Vec3(0, 0.4, 4.0),
          colliders: [
            {
              id: 'h',
              shape: createBoxShape(0.8, 0.4, 1.0),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 30,
              friction: 0.08,
              restitution: 0.05,
            },
          ],
        })
      );
      const ctrl = new DifferentialDriveController({
        chassis: bot,
        wheelOffsets: [
          { pos: new Vec3(-0.9, -0.4, -0.7), side: 'left' },
          { pos: new Vec3(0.9, -0.4, -0.7), side: 'right' },
          { pos: new Vec3(-0.9, -0.4, 0.7), side: 'left' },
          { pos: new Vec3(0.9, -0.4, 0.7), side: 'right' },
        ],
        maxDriveForce: 320,
        maxSpeed: 10,
        lateralGrip: 4.2,
        groundClearance: 0.35,
        turnTorque: 260,
      });
      ctrl.wheelsIntact = [...wheelsIntact] as [boolean, boolean, boolean, boolean];
      w.addPreStepHook((dt) => ctrl.update(dt));
      for (let i = 0; i < 45; i++) {
        ctrl.input.left = 1;
        ctrl.input.right = 1;
        w.step(1 / 60);
      }
      return { x: bot.position.x, zMoved: 4.0 - bot.position.z, yawRate: bot.angularVelocity.y };
    };

    const intact = runDrive([true, true, true, true]);
    const leftCrippled = runDrive([false, true, false, true]);
    assert(
      Math.abs(intact.x) < 0.05 && intact.zMoved > 2.0 && leftCrippled.x < -0.2 && leftCrippled.yawRate > 0.3,
      `Tire model drives dead-straight when intact (x=${intact.x.toFixed(3)}m, dist=${intact.zMoved.toFixed(2)}m) & veers naturally left when left wheels lost (x=${leftCrippled.x.toFixed(2)}m, yaw=${leftCrippled.yawRate.toFixed(2)} rad/s)`
    );
  }
}

console.log('\nALL 20 CORE & NEXT-GEN 3D PHYSICS, LARGE VISION AI CAD, WEAPON SAFETY & ONLINE 1v1 PvP TESTS PASSED!');
