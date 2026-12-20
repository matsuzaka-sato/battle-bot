import { Vec3 } from '../math/Vec3';
import { Quat } from '../math/Quat';
import {
  createBoxShape,
  createCylinderShape,
  createWedgeShape,
} from '../core/Shape';
import { RigidBody } from '../core/RigidBody';
import { FixedJoint, RevoluteJoint } from '../solver/Joints';
import { PhysicsWorld } from '../World';
import {
  DifferentialDriveController,
  SpinWeaponController,
} from './BattleBotPhysics';
import { BotBlueprint } from '../../ai3d/types';

export interface SpawnedBattleArena {
  playerChassis: RigidBody;
  playerWeaponBody?: RigidBody;
  playerWeaponJoint?: RevoluteJoint;
  playerDrive: DifferentialDriveController;
  playerSpinner?: SpinWeaponController;
  /** Activates pneumatic flipper launch / spinner overdrive burst on Space key */
  triggerWeaponAction: () => void;
  getWeaponActiveRpm: () => number;
  getWeaponEnergyJ: () => number;
  enemyChassis: RigidBody;
  enemyWeaponBody: RigidBody;
  enemyDrive: DifferentialDriveController;
  enemySpinner: SpinWeaponController;
}

/**
 * Spawns the AI-reconstructed 3D BotBlueprint (.glb) inside our custom 3D PhysicsWorld!
 * - Player chassis collider matches the EXACT 3D GLB bounding box (bottom flush at y = 0)
 * - Low hull floor friction (0.06) + high-torque 4WD DifferentialDriveController guarantees crisp WASD driving!
 * - Weapon action (Space) delivers real 3D physical launch/knockback impulses directly from the robot's front zone!
 */
export function spawnBlueprintBattleArena(
  world: PhysicsWorld,
  blueprint: BotBlueprint
): SpawnedBattleArena {
  world.clear();
  world.gravity = new Vec3(0, -9.81, 0);
  world.substeps = 2;

  const GROUP_ENV = 0x0001;
  const GROUP_PLAYER = 0x0002;
  const GROUP_ENEMY = 0x0004;

  // 1. Arena Floor & Perimeter Steel Walls
  world.addBody(
    new RigidBody({
      id: 'arena-floor',
      label: 'BattleBox Steel Floor',
      type: 'static',
      position: new Vec3(0, -0.5, 0),
      collisionGroup: GROUP_ENV,
      colliders: [
        {
          id: 'floor-deck',
          shape: createBoxShape(10.5, 0.5, 10.5),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 0,
          friction: 0.65,
          restitution: 0.12,
          tag: 'floor',
          color: '#1e293b',
        },
      ],
    })
  );

  const walls: [string, Vec3, [number, number, number]][] = [
    ['wall-n', new Vec3(0, 0.75, -10.75), [11.0, 0.75, 0.25]],
    ['wall-s', new Vec3(0, 0.75, 10.75), [11.0, 0.75, 0.25]],
    ['wall-w', new Vec3(-10.75, 0.75, 0), [0.25, 0.75, 10.5]],
    ['wall-e', new Vec3(10.75, 0.75, 0), [0.25, 0.75, 10.5]],
  ];
  for (const [id, pos, [hx, hy, hz]] of walls) {
    world.addBody(
      new RigidBody({
        id,
        label: 'Arena Wall',
        type: 'static',
        position: pos,
        collisionGroup: GROUP_ENV,
        colliders: [
          {
            id: `${id}-col`,
            shape: createBoxShape(hx, hy, hz),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.3,
            restitution: 0.45,
            tag: 'wall',
            color: '#334155',
          },
        ],
      })
    );
  }

  // 2. Spawn Player AI-Reconstructed 3D BattleBot (Exact GLB bounds, resting cleanly on y = 0!)
  const [w, h, l] = blueprint.chassisSize;
  const hx = w / 2;
  const hy = h / 2;
  const hz = l / 2;

  const playerChassis = world.addBody(
    new RigidBody({
      id: 'player-chassis',
      label: blueprint.name,
      position: new Vec3(0, hy + 0.02, 4.5),
      linearDamping: 0.12,
      angularDamping: 0.35,
      collisionGroup: GROUP_PLAYER,
      collisionMask: GROUP_ENV | GROUP_ENEMY,
      colliders: [
        {
          id: 'player-hull',
          shape: createBoxShape(hx * 0.92, hy, hz * 0.92),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: blueprint.massKg,
          // Low rolling hull friction so DifferentialDriveController tires drive crisply without sticking!
          friction: 0.06,
          restitution: 0.2,
          tag: 'player-chassis',
          color: blueprint.primaryColor,
        },
      ],
    })
  );
  playerChassis.hp = blueprint.armorHp;
  playerChassis.maxHp = blueprint.armorHp;

  let playerWeaponBody: RigidBody | undefined;
  let playerWeaponJoint: RevoluteJoint | undefined;
  let playerSpinner: SpinWeaponController | undefined;

  // Only create separate physical extra weapon rigid body if user opted in
  if (blueprint.attachExtraWeaponMesh) {
    if (blueprint.weaponType === 'horizontal-spinner') {
      const anchorZ = -(hz + 0.65);
      playerWeaponBody = world.addBody(
        new RigidBody({
          id: 'player-weapon',
          label: `${blueprint.name} Blade`,
          position: new Vec3(0, hy, 4.5 + anchorZ),
          angularVelocity: new Vec3(0, 42, 0),
          inertiaScale: 1.8,
          collisionGroup: GROUP_PLAYER,
          collisionMask: GROUP_ENV | GROUP_ENEMY,
          colliders: [
            {
              id: 'pw-blade',
              shape: createBoxShape(1.4, 0.12, 0.22),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 8,
              friction: 0.2,
              restitution: 0.72,
              tag: 'player-weapon',
              color: blueprint.accentColor,
            },
          ],
        })
      );
      playerWeaponJoint = new RevoluteJoint({
        id: 'joint-player-weapon',
        bodyA: playerChassis,
        bodyB: playerWeaponBody,
        localAnchorA: new Vec3(0, 0, anchorZ),
        localAnchorB: Vec3.zero(),
        localAxisA: Vec3.unitY(),
        localAxisB: Vec3.unitY(),
        enableMotor: true,
        motorSpeed: 42,
        maxMotorTorque: 180,
      });
      world.addJoint(playerWeaponJoint);
      playerSpinner = new SpinWeaponController({
        chassis: playerChassis,
        weaponBody: playerWeaponBody,
        joint: playerWeaponJoint,
        targetOmega: 42,
        maxTorque: 180,
        gyroCoupling: 0.25,
      });
    } else if (blueprint.weaponType === 'vertical-drum') {
      const anchorZ = -(hz + 0.55);
      playerWeaponBody = world.addBody(
        new RigidBody({
          id: 'player-weapon',
          label: `${blueprint.name} Drum`,
          position: new Vec3(0, hy, 4.5 + anchorZ),
          angularVelocity: new Vec3(50, 0, 0),
          inertiaScale: 2.2,
          collisionGroup: GROUP_PLAYER,
          collisionMask: GROUP_ENV | GROUP_ENEMY,
          colliders: [
            {
              id: 'pw-drum',
              shape: createCylinderShape(0.4, 0.72, 'x', 10),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 10,
              friction: 0.6,
              restitution: 0.55,
              tag: 'player-weapon',
              color: blueprint.accentColor,
            },
          ],
        })
      );
      playerWeaponJoint = new RevoluteJoint({
        id: 'joint-player-weapon',
        bodyA: playerChassis,
        bodyB: playerWeaponBody,
        localAnchorA: new Vec3(0, 0, anchorZ),
        localAnchorB: Vec3.zero(),
        localAxisA: Vec3.unitX(),
        localAxisB: Vec3.unitX(),
        enableMotor: true,
        motorSpeed: 50,
        maxMotorTorque: 200,
      });
      world.addJoint(playerWeaponJoint);
      playerSpinner = new SpinWeaponController({
        chassis: playerChassis,
        weaponBody: playerWeaponBody,
        joint: playerWeaponJoint,
        targetOmega: 50,
        maxTorque: 200,
        gyroCoupling: 0.55,
      });
    }
  }

  const playerDrive = new DifferentialDriveController({
    chassis: playerChassis,
    wheelOffsets: [
      { pos: new Vec3(-hx * 0.85, -hy, -hz * 0.55), side: 'left' },
      { pos: new Vec3(hx * 0.85, -hy, -hz * 0.55), side: 'right' },
      { pos: new Vec3(-hx * 0.85, -hy, hz * 0.55), side: 'left' },
      { pos: new Vec3(hx * 0.85, -hy, hz * 0.55), side: 'right' },
    ],
    maxDriveForce: 450,
    maxSpeed: 12.5,
    lateralGrip: 4.5,
    groundClearance: 0.55,
    turnTorque: 340,
  });

  // 3. Spawn Enemy Champion AI Bot ("CRIMSON VORTEX") with Breakable Armor Skirts
  const enemyChassis = world.addBody(
    new RigidBody({
      id: 'enemy-chassis',
      label: 'CRIMSON VORTEX (AI)',
      position: new Vec3(0.2, 0.42, -4.2),
      linearDamping: 0.14,
      angularDamping: 0.35,
      collisionGroup: GROUP_ENEMY,
      collisionMask: GROUP_ENV | GROUP_PLAYER,
      colliders: [
        {
          id: 'enemy-hull',
          shape: createBoxShape(1.1, 0.38, 1.35),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 28,
          friction: 0.08,
          restitution: 0.2,
          tag: 'enemy-chassis',
          color: '#7f1d1d',
        },
        {
          id: 'enemy-wedge',
          shape: createWedgeShape(1.08, 0.34, 0.68),
          localPosition: new Vec3(0, -0.02, 1.92),
          localOrientation: Quat.fromAxisAngle(Vec3.unitY(), Math.PI),
          mass: 6,
          friction: 0.12,
          restitution: 0.15,
          tag: 'enemy-chassis',
          color: '#dc2626',
        },
      ],
    })
  );
  enemyChassis.hp = 520;
  enemyChassis.maxHp = 520;

  const enemyWeaponBody = world.addBody(
    new RigidBody({
      id: 'enemy-weapon',
      label: 'Enemy Vortex Blade',
      position: new Vec3(0.2, 0.88, -4.2),
      angularVelocity: new Vec3(0, -28, 0),
      collisionGroup: GROUP_ENEMY,
      collisionMask: GROUP_ENV | GROUP_PLAYER,
      colliders: [
        {
          id: 'ew-blade',
          shape: createBoxShape(1.35, 0.1, 0.2),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 6,
          friction: 0.2,
          restitution: 0.65,
          tag: 'enemy-weapon',
          color: '#f97316',
        },
      ],
    })
  );

  const enemyWeaponJoint = new RevoluteJoint({
    id: 'joint-enemy-weapon',
    bodyA: enemyChassis,
    bodyB: enemyWeaponBody,
    localAnchorA: new Vec3(0, 0.46, 0),
    localAnchorB: Vec3.zero(),
    localAxisA: Vec3.unitY(),
    localAxisB: Vec3.unitY(),
    enableMotor: true,
    motorSpeed: -28,
    maxMotorTorque: 120,
  });
  world.addJoint(enemyWeaponJoint);

  // Detachable Side Armor Plates on Enemy (Breakable FixedJoints!)
  for (const [armorId, xOff] of [
    ['enemy-armor-l', -1.26],
    ['enemy-armor-r', 1.26],
  ] as [string, number][]) {
    const skirt = world.addBody(
      new RigidBody({
        id: armorId,
        label: 'Enemy Side Armor',
        position: new Vec3(0.2 + xOff, 0.42, -4.2),
        collisionGroup: GROUP_ENEMY,
        collisionMask: GROUP_ENV | GROUP_PLAYER,
        colliders: [
          {
            id: `${armorId}-c`,
            shape: createBoxShape(0.14, 0.34, 1.22),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 3.5,
            friction: 0.3,
            restitution: 0.35,
            tag: 'enemy-armor',
            color: '#f59e0b',
          },
        ],
      })
    );
    world.addJoint(
      new FixedJoint({
        id: `joint-${armorId}`,
        bodyA: enemyChassis,
        bodyB: skirt,
        localAnchorA: new Vec3(xOff, 0, 0),
        localAnchorB: Vec3.zero(),
        breakImpulse: 70,
      })
    );
  }

  const enemyDrive = new DifferentialDriveController({
    chassis: enemyChassis,
    wheelOffsets: [
      { pos: new Vec3(-1.05, -0.38, -0.7), side: 'left' },
      { pos: new Vec3(1.05, -0.38, -0.7), side: 'right' },
      { pos: new Vec3(-1.05, -0.38, 0.7), side: 'left' },
      { pos: new Vec3(1.05, -0.38, 0.7), side: 'right' },
    ],
    maxDriveForce: 260,
    maxSpeed: 8.5,
    lateralGrip: 4.0,
    groundClearance: 0.55,
    turnTorque: 180,
  });

  const enemySpinner = new SpinWeaponController({
    chassis: enemyChassis,
    weaponBody: enemyWeaponBody,
    joint: enemyWeaponJoint,
    targetOmega: -28,
    maxTorque: 120,
    gyroCoupling: 0.2,
  });

  // Built-in integrated weapon state (so even without floating extra weapon mesh, the AI GLB robot fires real physics impulses!)
  let weaponSpinOn = true;
  let flipperCooldown = 0;

  const triggerWeaponAction = () => {
    if (blueprint.weaponType === 'pneumatic-flipper') {
      if (flipperCooldown > 0) return;
      flipperCooldown = 0.6;

      // Recoil pitch impulse on player chassis (realistic pneumatic kick!)
      const rightAxis = playerChassis.orientation.rotateVec3(Vec3.unitX());
      playerChassis.applyAngularImpulse(rightAxis.scale(38));

      // Check if enemy is in front flipper zone -> launch enemy sky-high with real 3D impulse!
      const fwd = playerChassis.orientation.rotateVec3(new Vec3(0, 0, -1)).normalize();
      const toEnemy = enemyChassis.position.sub(playerChassis.position);
      const dist = toEnemy.length();
      if (dist < hz + 2.4 && toEnemy.normalize().dot(fwd) > 0.35) {
        const launch = fwd.scale(140).add(new Vec3(0, 290, 0));
        enemyChassis.applyImpulse(launch, new Vec3(0, -0.3, 0.4));
        enemyChassis.applyAngularImpulse(rightAxis.scale(-120));
        enemyChassis.hp = Math.max(0, enemyChassis.hp - 75);
      }
    } else if (playerSpinner) {
      playerSpinner.active = !playerSpinner.active;
      weaponSpinOn = playerSpinner.active;
    } else {
      weaponSpinOn = !weaponSpinOn;
      // Forward ram/spin surge impulse
      const fwd = playerChassis.orientation.rotateVec3(new Vec3(0, 0, -1)).normalize();
      playerChassis.applyImpulse(fwd.scale(140), Vec3.zero());
    }
  };

  // Integrated weapon impact boost when player's AI GLB front hits enemy!
  let impactBoostCooldown = 0;
  world.onImpacts((events) => {
    if (impactBoostCooldown > 0 || !weaponSpinOn) return;
    for (const ev of events) {
      const aIsPlayer = ev.bodyA === playerChassis;
      const bIsPlayer = ev.bodyB === playerChassis;
      const hitsEnemy =
        (aIsPlayer && ev.bodyB.id.startsWith('enemy')) ||
        (bIsPlayer && ev.bodyA.id.startsWith('enemy'));
      if (!hitsEnemy || ev.normalImpulse < 12) continue;

      const fwd = playerChassis.orientation.rotateVec3(new Vec3(0, 0, -1)).normalize();
      const targetBody = aIsPlayer ? ev.bodyB : ev.bodyA;
      const toTarget = targetBody.position.sub(playerChassis.position).normalize();
      if (toTarget.dot(fwd) > 0.25) {
        impactBoostCooldown = 0.28;
        if (blueprint.weaponType === 'horizontal-spinner') {
          const side = fwd.cross(Vec3.unitY()).normalize();
          targetBody.applyImpulse(toTarget.scale(180).addScaled(side, 120).add(new Vec3(0, 70, 0)), Vec3.zero());
          targetBody.applyAngularImpulse(new Vec3(0, 90, 0));
          enemyChassis.hp = Math.max(0, enemyChassis.hp - Math.round(40 + ev.normalImpulse * 0.4));
        } else if (blueprint.weaponType === 'vertical-drum') {
          targetBody.applyImpulse(toTarget.scale(120).add(new Vec3(0, 220, 0)), Vec3.zero());
          const rightAxis = playerChassis.orientation.rotateVec3(Vec3.unitX());
          targetBody.applyAngularImpulse(rightAxis.scale(-95));
          enemyChassis.hp = Math.max(0, enemyChassis.hp - Math.round(45 + ev.normalImpulse * 0.4));
        } else {
          enemyChassis.hp = Math.max(0, enemyChassis.hp - Math.round(25 + ev.normalImpulse * 0.35));
        }
        break;
      }
    }
  });

  world.addPreStepHook((dt) => {
    if (flipperCooldown > 0) flipperCooldown -= dt;
    if (impactBoostCooldown > 0) impactBoostCooldown -= dt;

    playerDrive.update(dt);
    playerSpinner?.update(dt);

    // Autonomous Enemy AI Combat Pursuit
    if (enemyChassis.hp > 0) {
      enemySpinner.update(dt);
      const toPlayer = playerChassis.position.sub(enemyChassis.position);
      toPlayer.y = 0;
      if (toPlayer.lengthSq() > 0.36) {
        toPlayer.normalizeMut();
        const enemyFwd = enemyChassis.orientation.rotateVec3(new Vec3(0, 0, -1));
        const enemyRight = enemyChassis.orientation.rotateVec3(Vec3.unitX());
        // Enemy wedge faces +Z
        const wedgeDir = enemyFwd.negate();
        const align = wedgeDir.dot(toPlayer);
        const side = enemyRight.dot(toPlayer);

        const throttle = align > 0.2 ? -0.65 : -0.2;
        const steer = Math.max(-0.85, Math.min(0.85, -side * 1.5));
        enemyDrive.input.left = Math.max(-1, Math.min(1, throttle + steer));
        enemyDrive.input.right = Math.max(-1, Math.min(1, throttle - steer));
      }
      enemyDrive.update(dt);
    } else {
      enemySpinner.active = false;
      enemySpinner.update(dt);
    }
  });

  return {
    playerChassis,
    playerWeaponBody,
    playerWeaponJoint,
    playerDrive,
    playerSpinner,
    triggerWeaponAction,
    getWeaponActiveRpm: () =>
      playerSpinner
        ? playerSpinner.getRPM()
        : weaponSpinOn &&
          (blueprint.weaponType === 'horizontal-spinner' ||
            blueprint.weaponType === 'vertical-drum')
        ? 420
        : 0,
    getWeaponEnergyJ: () =>
      playerSpinner
        ? playerSpinner.getSpinEnergy()
        : weaponSpinOn
        ? blueprint.weaponPower * 42
        : 0,
    enemyChassis,
    enemyWeaponBody,
    enemyDrive,
    enemySpinner,
  };
}
