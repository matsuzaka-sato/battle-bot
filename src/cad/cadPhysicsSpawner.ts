import { Vec3 } from '../physics/math/Vec3';
import { Quat } from '../physics/math/Quat';
import {
  createBoxShape,
  createCylinderShape,
  createWedgeShape,
} from '../physics/core/Shape';
import { RigidBody } from '../physics/core/RigidBody';
import { FixedJoint, RevoluteJoint } from '../physics/solver/Joints';
import { PhysicsWorld } from '../physics/World';
import {
  DifferentialDriveController,
  SpinWeaponController,
} from '../physics/robot/BattleBotPhysics';
import { FreeformWeaponJointSpec, RobotCADBlueprint } from './types';
import { measureBlockBounds } from './visionAiAnalyzer';

function buildFreeformWeaponColliders(
  joints: FreeformWeaponJointSpec[],
  rootJ: FreeformWeaponJointSpec,
  tag: string,
  idPrefix: string,
  fallbackColor: string,
  wheelRadius: number,
  weaponScale: number = 1.0
) {
  interface CandidateCollider {
    id: string;
    hx: number;
    hy: number;
    hz: number;
    cx: number;
    cy: number;
    cz: number;
    reachDist: number;
    color: string;
  }
  const candidates: CandidateCollider[] = [];
  // Ensure weapon colliders do not spawn buried beneath the steel floor (y = 0 in world => -(wheelRadius + pivotY) locally)
  const minAllowedLocalY = -(wheelRadius + rootJ.pivot[1]) + 0.03;

  const collect = (jSpec: FreeformWeaponJointSpec, offset: Vec3) => {
    for (let i = 0; i < jSpec.parts.length; i++) {
      const p = jSpec.parts[i];
      const bb = measureBlockBounds(p);
      const cx = (offset.x + (bb.minX + bb.maxX) * 0.5) * weaponScale;
      let cy = (offset.y + (bb.minY + bb.maxY) * 0.5) * weaponScale;
      const cz = (offset.z + (bb.minZ + bb.maxZ) * 0.5) * weaponScale;
      const hx = Math.max(0.07, Math.min(1.25, (bb.maxX - bb.minX) * 0.5 * weaponScale));
      const hy = Math.max(0.07, Math.min(0.5, (bb.maxY - bb.minY) * 0.5 * weaponScale));
      const hz = Math.max(0.07, Math.min(1.45, (bb.maxZ - bb.minZ) * 0.5 * weaponScale));
      if (cy - hy < minAllowedLocalY) {
        cy = minAllowedLocalY + hy;
      }
      candidates.push({
        id: `${idPrefix}-${jSpec.id}-${i}`,
        hx,
        hy,
        hz,
        cx,
        cy,
        cz,
        reachDist: Math.hypot(cx, cy, cz) + Math.max(hx, hy, hz),
        color: p.hexColor,
      });
    }
    for (const child of joints) {
      if (child.parentId === jSpec.id) {
        collect(
          child,
          new Vec3(offset.x + child.pivot[0], offset.y + child.pivot[1], offset.z + child.pivot[2])
        );
      }
    }
  };
  collect(rootJ, Vec3.zero());

  // Always keep the farthest-reaching striking parts (up to 6 colliders) so the physics hitbox matches the exact visual tip!
  candidates.sort((a, b) => b.reachDist - a.reachDist);
  const picked = candidates.slice(0, 6);
  const perMass = picked.length > 0 ? Math.max(0.55, 4.6 / picked.length) : 4.6;

  const colliders = picked.map((c) => ({
    id: c.id,
    shape: createBoxShape(c.hx, c.hy, c.hz),
    localPosition: new Vec3(c.cx, c.cy, c.cz),
    localOrientation: Quat.identity(),
    mass: perMass,
    friction: 0.3,
    restitution: 0.48,
    tag,
    color: c.color,
  }));

  if (colliders.length === 0) {
    colliders.push({
      id: `${idPrefix}-default`,
      shape: createBoxShape(0.24, 0.22, 0.52),
      localPosition: new Vec3(0, 0, -0.52),
      localOrientation: Quat.identity(),
      mass: 5.5,
      friction: 0.35,
      restitution: 0.46,
      tag,
      color: fallbackColor,
    });
  }
  return colliders;
}

export interface SpawnedCADArena {
  playerChassis: RigidBody;
  playerWeaponBody: RigidBody;
  playerWeaponJoint: RevoluteJoint;
  playerDrive: DifferentialDriveController;
  playerSpinner?: SpinWeaponController;
  triggerWeaponAction: () => void;
  getWeaponActiveRpm: () => number;
  getWeaponEnergyJ: () => number;
  getWeaponTipRpm: () => number | undefined;
  getWeaponTipEnergyJ: () => number | undefined;
  getWeaponTipOmega: () => number;
  getOverheadPowerRatio: (side: 'player' | 'enemy') => number;
  isPlayerOverheadStrike: boolean;
  isEnemyOverheadStrike: boolean;
  absorbCompoundImpact: (side: 'player' | 'enemy', impulse: number) => void;
  enemyChassis: RigidBody;
  enemyWeaponBody: RigidBody;
  enemyWeaponJoint: RevoluteJoint;
  enemyDrive: DifferentialDriveController;
  enemySpinner?: SpinWeaponController;
  /** Disables enemy AI once immobilized / K.O. */
  setEnemyDisabled: (disabled: boolean) => void;
  /** Switches enemy robot from AI to remote PvP Guest manual control */
  setEnemyManualControl: (enabled: boolean) => void;
  /** Feeds Guest's left/right tank drive inputs [-1..1] in Online PvP Host mode */
  setEnemyManualInput: (left: number, right: number) => void;
  /** Fires Guest's weapon action (Space / Button) in Online PvP Host mode */
  triggerEnemyWeaponAction: () => void;
  getEnemyWeaponActiveRpm: () => number;
  getEnemyWeaponEnergyJ: () => number;
  getEnemyWeaponTipRpm: () => number | undefined;
  getEnemyWeaponTipEnergyJ: () => number | undefined;
}

/**
 * Spawns the modular CAD Blueprint directly into our custom 3D PhysicsWorld:
 * - Chassis + Front Wedge + Ground Forks = exact Compound RigidBody resting at y = wheelRadius (wheels touch y=0!)
 * - Separated Weapon (Flipper / Horizontal Spinner / Vertical Drum / Saw / 360° Ring / Overhead Hammer) = independent RigidBody
 * - Optional enemy CAD Blueprint spawns a matching articulated rival BattleBot for full CAD-vs-CAD part destruction!
 */
export function spawnCADBlueprintArena(
  world: PhysicsWorld,
  bp: RobotCADBlueprint,
  enemyBp?: RobotCADBlueprint
): SpawnedCADArena {
  world.clear();
  world.gravity = new Vec3(0, -9.81, 0);
  world.substeps = 3; // 180Hz internal substeps + Speculative Contacts prevent weapon tunneling!

  const GROUP_ENV = 0x0001;
  const GROUP_PLAYER = 0x0002;
  const GROUP_ENEMY = 0x0004;

  // 1. Arena Steel Deck (top at y = 0.000m) & Perimeter Walls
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
          restitution: 0.04,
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
            friction: 0.25,
            restitution: 0.18,
            tag: 'wall',
            color: '#334155',
          },
        ],
      })
    );
  }

  // 2. Player CAD Robot Chassis Compound Body (exact match to cadMeshBuilder.ts!)
  const w = bp.chassisWidth;
  const h = bp.chassisHeight;
  const l = bp.chassisLength;
  const wr = bp.wheelRadius;
  const ww = bp.wheelWidth;
  const ws = bp.weaponScale;

  // Bottom of chassis collider reaches -wr so wheels rest cleanly on y = 0.000m!
  const hullColliders =
    bp.weaponType === 'pneumatic-flipper'
      ? [
          // Open center front bay for flipper ramp + rear engine core + twin side pontoons
          {
            id: 'cad-hull',
            shape: createBoxShape(w * 0.5 + ww * 0.45, wr, l * 0.3),
            localPosition: new Vec3(0, 0, l * 0.2),
            localOrientation: Quat.identity(),
            mass: bp.massKg * 0.65,
            friction: 0.06,
            restitution: 0.05,
            tag: 'player-chassis',
            color: bp.palette.primary,
          },
          ...([-1, 1] as const).map((side) => ({
            id: side < 0 ? 'cad-pontoon-l' : 'cad-pontoon-r',
            shape: createBoxShape(w * 0.14 + ww * 0.22, wr, l * 0.5),
            localPosition: new Vec3(side * (w * 0.36 + ww * 0.22), 0, 0),
            localOrientation: Quat.identity(),
            mass: bp.massKg * 0.175,
            friction: 0.06,
            restitution: 0.05,
            tag: 'player-chassis',
            color: bp.palette.primary,
          })),
        ]
      : [
          {
            id: 'cad-hull',
            shape: createBoxShape(
              bp.weaponType === 'fullbody-spinner' ? w * 0.44 : w * 0.5 + ww * 0.45,
              wr,
              bp.weaponType === 'fullbody-spinner' ? l * 0.44 : l * 0.5
            ),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: bp.massKg,
            friction: 0.06, // low rolling friction; DifferentialDrive handles crisp tire grip!
            restitution: 0.05,
            tag: 'player-chassis',
            color: bp.palette.primary,
          },
        ];

  // Low-CG Rear Counterweight Ballast for front-heavy spinning weapons (Blade / Drum / Saw)
  // Counterbalances front overhang so CoM stays centered between all 4 wheels -> ZERO nose-dive & bouncing!
  const isFrontHeavyWeapon =
    bp.weaponType === 'horizontal-spinner' ||
    bp.weaponType === 'vertical-drum' ||
    bp.weaponType === 'vertical-saw' ||
    bp.weaponType === 'twin-vertical-disc' ||
    bp.weaponType === 'overhead-hammer' ||
    bp.weaponType === 'hammersaw' ||
    (bp.weaponType === 'photo-custom-weapon' &&
      Boolean(
        bp.freeformAssembly?.weaponJoints?.[0] &&
          (bp.freeformAssembly.weaponJoints[0].pivot[2] < -0.25 ||
            bp.freeformAssembly.weaponJoints[0].motion === 'swing')
      ));
  if (isFrontHeavyWeapon) {
    hullColliders.push({
      id: 'cad-counterweight',
      shape: createBoxShape(w * 0.36, wr * 0.28, l * 0.16),
      localPosition: new Vec3(0, -wr * 0.36, l * 0.36),
      localOrientation: Quat.identity(),
      mass: bp.weaponType === 'horizontal-spinner' ? 18 : 14,
      friction: 0.06,
      restitution: 0.08,
      tag: 'player-chassis',
      color: '#1e293b',
    });
  }

  if (bp.hasFrontWedge) {
    const wedgeH = h * 0.4;
    const wedgeLen = bp.wedgeLength * 0.72;
    const wedgeY = -wr + wedgeH * 0.5 + 0.02;
    if (bp.weaponType === 'pneumatic-flipper') {
      // Twin side pontoon wedges only — keep the center bay 100% open for opponents to ride onto the flipper lip!
      for (const side of [-1, 1]) {
        hullColliders.push({
          id: side < 0 ? 'cad-wedge-l' : 'cad-wedge-r',
          shape: createWedgeShape(w * 0.11, wedgeH * 0.5, wedgeLen * 0.5),
          localPosition: new Vec3(side * w * 0.39, wedgeY, -(l * 0.5 + wedgeLen * 0.46)),
          localOrientation: Quat.identity(),
          mass: 3,
          friction: 0.05,
          restitution: 0.08,
          tag: 'player-wedge',
          color: bp.palette.secondary,
        });
      }
    } else {
      hullColliders.push({
        id: 'cad-wedge',
        shape: createWedgeShape(w * 0.48, wedgeH * 0.5, wedgeLen * 0.5),
        localPosition: new Vec3(0, wedgeY, -(l * 0.5 + wedgeLen * 0.46)),
        localOrientation: Quat.identity(),
        mass: 6,
        friction: 0.05,
        restitution: 0.08,
        tag: 'player-wedge',
        color: bp.palette.secondary,
      });
    }
  }

  const startZ = 4.6;
  const playerChassis = world.addBody(
    new RigidBody({
      id: 'player-chassis',
      label: bp.name,
      position: new Vec3(0, wr + 0.01, startZ),
      linearDamping: 0.12,
      angularDamping: 0.35,
      collisionGroup: GROUP_PLAYER,
      collisionMask: GROUP_ENV | GROUP_ENEMY,
      colliders: hullColliders,
    })
  );
  playerChassis.hp = bp.armorHp;
  playerChassis.maxHp = bp.armorHp;

  // 3. Separated Articulated Weapon RigidBody + RevoluteJoint (matches cadMeshBuilder.ts exact hinge!)
  let weaponAnchor = new Vec3(0, 0.02, -(l * 0.5 + 0.72 * ws));
  let playerWeaponBody: RigidBody;
  let playerWeaponJoint: RevoluteJoint;
  let playerSpinner: SpinWeaponController | undefined;
  let actuatorTimer = 0;

  if (
    bp.freeformAssembly &&
    bp.freeformAssembly.weaponJoints.length > 0 &&
    bp.weaponType === 'photo-custom-weapon'
  ) {
    // === OPEN-ENDED FREEFORM PHYSICS COMPILER (BUILDS REAL RIGIDBODY & JOINT FOR ANY CUSTOM WEAPON!) ===
    const joints = bp.freeformAssembly.weaponJoints;
    const rootJ = joints[0];
    weaponAnchor = new Vec3(rootJ.pivot[0], rootJ.pivot[1], rootJ.pivot[2]);
    const ffColliders = buildFreeformWeaponColliders(
      joints,
      rootJ,
      'player-weapon',
      'pw-ff',
      bp.palette.accent,
      wr,
      ws
    );

    const axVec = new Vec3(rootJ.axis[0], rootJ.axis[1], rootJ.axis[2]);
    const jointAxis = axVec.lengthSq() > 0.01 ? axVec.normalize() : Vec3.unitX();
    const isYAxisSpin = rootJ.motion === 'spin' && Math.abs(jointAxis.y) >= 0.7;
    const spinOmega =
      rootJ.motion === 'spin'
        ? (Math.sign(rootJ.speed || 1) || 1) * Math.max(isYAxisSpin ? 54 : 44, Math.abs(rootJ.speed || 46))
        : 0;
    const spinTorque = isYAxisSpin ? 580 : 320;
    const initSpin = rootJ.motion === 'spin' ? jointAxis.scale(spinOmega) : Vec3.zero();

    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} ${rootJ.name}`,
        position: playerChassis.position.add(weaponAnchor),
        angularVelocity: initSpin,
        inertiaScale: rootJ.motion === 'spin' ? (isYAxisSpin ? 2.6 : 1.8) : 1.0,
        linearDamping: 0.05,
        angularDamping: rootJ.motion === 'spin' ? 0.008 : 0.14,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: ffColliders,
      })
    );

    if (rootJ.motion === 'spin') {
      playerWeaponJoint = new RevoluteJoint({
        id: 'joint-player-weapon',
        bodyA: playerChassis,
        bodyB: playerWeaponBody,
        localAnchorA: weaponAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: jointAxis,
        localAxisB: jointAxis,
        enableMotor: true,
        motorSpeed: spinOmega,
        maxMotorTorque: spinTorque,
      });
      world.addJoint(playerWeaponJoint);
      playerSpinner = new SpinWeaponController({
        chassis: playerChassis,
        weaponBody: playerWeaponBody,
        joint: playerWeaponJoint,
        targetOmega: spinOmega,
        maxTorque: spinTorque,
        gyroCoupling: 0.14,
      });
    } else {
      const lo = rootJ.limits ? rootJ.limits[0] : -0.5;
      const hi = rootJ.limits ? rootJ.limits[1] : 1.35;
      playerWeaponJoint = new RevoluteJoint({
        id: 'joint-player-weapon',
        bodyA: playerChassis,
        bodyB: playerWeaponBody,
        localAnchorA: weaponAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: jointAxis,
        localAxisB: jointAxis,
        enableMotor: true,
        motorSpeed: (rootJ.strikeDir ?? -1) * -4.2,
        maxMotorTorque: 260,
        enableLimit: true,
        lowerAngle: lo,
        upperAngle: hi,
      });
      world.addJoint(playerWeaponJoint);
    }
  } else if (bp.weaponType === 'pneumatic-flipper') {
    weaponAnchor = new Vec3(0, h * 0.42, l * 0.1);
    const flipperDz = l * 0.6 + 0.42 * ws;
    const flipperDy = h * 0.42 + wr - 0.085;
    const armLen = Math.hypot(flipperDz, flipperDy);
    const slopeRad = Math.atan2(flipperDy, flipperDz);
    const armW = w * 0.5 * ws;
    const slopeQuat = Quat.fromAxisAngle(Vec3.unitX(), -slopeRad);
    const lipLen = 0.24;
    const lipCenterDist = armLen + lipLen * 0.35;

    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Flipper Arm`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.06,
        angularDamping: 0.14,
        collisionGroup: GROUP_PLAYER,
        // CRITICAL: Collide with BOTH environment (floor/walls) AND enemy!
        // Prevents flipper from EVER clipping through the ground & enables real floor self-righting!
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-flipper-deck',
            shape: createBoxShape(armW * 0.5, 0.048, armLen * 0.5),
            localPosition: new Vec3(
              0,
              -0.5 * armLen * Math.sin(slopeRad),
              -0.5 * armLen * Math.cos(slopeRad)
            ),
            localOrientation: slopeQuat,
            mass: 5.5,
            friction: 0.22,
            restitution: 0.42,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
          {
            id: 'pw-flipper-lip',
            shape: createWedgeShape(armW * 0.52, 0.032, lipLen * 0.5),
            localPosition: new Vec3(
              0,
              -lipCenterDist * Math.sin(slopeRad),
              -lipCenterDist * Math.cos(slopeRad)
            ),
            localOrientation: slopeQuat,
            mass: 2.0,
            friction: 0.14,
            restitution: 0.45,
            tag: 'player-weapon',
            color: bp.palette.secondary,
          },
        ],
      })
    );

    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: -5,
      maxMotorTorque: 260,
      enableLimit: true,
      lowerAngle: 0.0,  // 0° = 100% FLUSH CLOSED between pontoons!
      upperAngle: 1.12, // 64° explosive upward pneumatic flip!
    });
    world.addJoint(playerWeaponJoint);
  } else if (bp.weaponType === 'horizontal-spinner') {
    // Extended non-overlapping horizontal spinner: 1.72m bar (half-radius 0.86m) at z = -(l/2 + 0.92m) -> +0.06m clean clearance!
    weaponAnchor = new Vec3(0, 0.02, -(l * 0.5 + 0.92 * ws));
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Blade`,
        position: playerChassis.position.add(weaponAnchor),
        angularVelocity: new Vec3(0, 62, 0),
        inertiaScale: 3.0,
        linearDamping: 0.03,
        angularDamping: 0.006,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-blade',
            shape: createBoxShape(0.86 * ws, 0.08, 0.18 * ws),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 6.5,
            friction: 0.22,
            restitution: 0.55,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitY(),
      localAxisB: Vec3.unitY(),
      enableMotor: true,
      motorSpeed: 62,
      maxMotorTorque: 640,
    });
    world.addJoint(playerWeaponJoint);
    playerSpinner = new SpinWeaponController({
      chassis: playerChassis,
      weaponBody: playerWeaponBody,
      joint: playerWeaponJoint,
      targetOmega: 62,
      maxTorque: 640,
      gyroCoupling: 0.14,
    });
  } else if (bp.weaponType === 'vertical-drum') {
    const safeDrumR = 0.32 * ws;
    weaponAnchor = new Vec3(0, Math.max(0.08, safeDrumR - wr + 0.08), -(l * 0.5 - 0.04));
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Drum`,
        position: playerChassis.position.add(weaponAnchor),
        angularVelocity: new Vec3(46, 0, 0),
        inertiaScale: 1.6,
        linearDamping: 0.04,
        angularDamping: 0.01,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-drum',
            shape: createCylinderShape(safeDrumR, w * 0.38 * ws, 'x', 10),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 5.5,
            friction: 0.35,
            restitution: 0.42,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 46,
      maxMotorTorque: 165,
    });
    world.addJoint(playerWeaponJoint);
    playerSpinner = new SpinWeaponController({
      chassis: playerChassis,
      weaponBody: playerWeaponBody,
      joint: playerWeaponJoint,
      targetOmega: 46,
      maxTorque: 165,
      gyroCoupling: 0.22,
    });
  } else if (bp.weaponType === 'vertical-saw') {
    // VIPER SAW: Large high-torque narrow circular saw disc slicing vertically between front pods
    const sawR = 0.46 * ws;
    weaponAnchor = new Vec3(0, Math.max(0.2, sawR - wr + 0.14), -(l * 0.5 - 0.05));
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Circular Saw`,
        position: playerChassis.position.add(weaponAnchor),
        angularVelocity: new Vec3(18, 0, 0),
        inertiaScale: 1.5,
        linearDamping: 0.04,
        angularDamping: 0.01,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-saw-disc',
            shape: createCylinderShape(sawR, 0.12, 'x', 12),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 5.0,
            friction: 0.4,
            restitution: 0.46,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 18,
      maxMotorTorque: 360,
    });
    world.addJoint(playerWeaponJoint);
    playerSpinner = new SpinWeaponController({
      chassis: playerChassis,
      weaponBody: playerWeaponBody,
      joint: playerWeaponJoint,
      targetOmega: 18,
      maxTorque: 360,
      gyroCoupling: 0.18,
    });
  } else if (bp.weaponType === 'fullbody-spinner') {
    // VORTEX RING: 360° Full-Body Perimeter Ring Spinner (8 overlapping segments, zero gaps, shields all wheels!)
    const ringHalfH = Math.min(0.145, Math.max(0.11, wr * 0.58));
    weaponAnchor = new Vec3(0, Math.max(0.01, ringHalfH + 0.105 - wr), 0);
    const ringR = (Math.max(w, l) * 0.56 + 0.38) * ws;
    const segLen = ringR * 0.86;
    const ringColliders = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      ringColliders.push({
        id: `pw-ring-seg-${i}`,
        shape: createBoxShape(segLen * 0.5, ringHalfH, 0.11),
        localPosition: new Vec3(Math.sin(ang) * ringR, 0, Math.cos(ang) * ringR),
        localOrientation: Quat.fromAxisAngle(Vec3.unitY(), ang),
        mass: 1.5,
        friction: 0.25,
        restitution: 0.62,
        tag: 'player-weapon',
        color: bp.palette.accent,
      });
    }
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} 360° Ring`,
        position: playerChassis.position.add(weaponAnchor),
        angularVelocity: new Vec3(0, 42, 0),
        inertiaScale: 1.5,
        linearDamping: 0.04,
        angularDamping: 0.01,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: ringColliders,
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitY(),
      localAxisB: Vec3.unitY(),
      enableMotor: true,
      motorSpeed: 42,
      maxMotorTorque: 340,
    });
    world.addJoint(playerWeaponJoint);
    playerSpinner = new SpinWeaponController({
      chassis: playerChassis,
      weaponBody: playerWeaponBody,
      joint: playerWeaponJoint,
      targetOmega: 42,
      maxTorque: 340,
      gyroCoupling: 0.08,
    });
  } else if (bp.weaponType === 'hammersaw') {
    weaponAnchor = new Vec3(0, h * 0.52, l * 0.14);
    const armLen = (l * 0.72 + 0.38) * ws;
    const sawR = Math.min(0.46 * ws, 0.56);
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Hammersaw`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.08,
        angularDamping: 0.14,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-hsaw-arm',
            shape: createBoxShape(0.14, 0.12, armLen * 0.45),
            localPosition: new Vec3(0, 0.16 * ws, -armLen * 0.48),
            localOrientation: Quat.identity(),
            mass: 2.8,
            friction: 0.35,
            restitution: 0.28,
            tag: 'player-weapon',
            color: bp.palette.secondary,
          },
          {
            id: 'pw-hsaw-disc',
            shape: createCylinderShape(sawR, 0.14, 'x'),
            localPosition: new Vec3(0, 0, -armLen),
            localOrientation: Quat.identity(),
            mass: 6.4,
            friction: 0.42,
            restitution: 0.46,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 4.5,
      maxMotorTorque: 260,
      enableLimit: true,
      lowerAngle: -0.52,
      upperAngle: 1.65,
    });
    world.addJoint(playerWeaponJoint);
  } else if (bp.weaponType === 'articulated-spinner') {
    weaponAnchor = new Vec3(0, h * 0.28, -l * 0.16);
    const armReach = (l * 0.42 + 0.54) * ws;
    const discR = Math.min(0.42 * ws, 0.5);
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Articulated Spinner`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.08,
        angularDamping: 0.15,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-aspin-disc',
            shape: createCylinderShape(discR, 0.14, 'x'),
            localPosition: new Vec3(0, -0.08, -armReach),
            localOrientation: Quat.identity(),
            mass: 6.0,
            friction: 0.36,
            restitution: 0.48,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: -4.0,
      maxMotorTorque: 260,
      enableLimit: true,
      lowerAngle: -0.1,
      upperAngle: 1.15,
    });
    world.addJoint(playerWeaponJoint);
  } else if (bp.weaponType === 'photo-custom-weapon') {
    const sw = bp.scratchWeapon;
    const armLen = (sw?.armLength ?? 1.4) * ws;
    const headR = (sw?.headRadius ?? 0.38) * ws;
    weaponAnchor = new Vec3(0, h * 0.46, 0.08);
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Custom Weapon`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.08,
        angularDamping: 0.14,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-custom-head',
            shape: createCylinderShape(headR, 0.16, 'x'),
            localPosition: new Vec3(0, 0, -armLen),
            localOrientation: Quat.identity(),
            mass: 6.2,
            friction: 0.38,
            restitution: 0.46,
            tag: 'player-weapon',
            color: sw?.tipAccentHex ?? bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 4.0,
      maxMotorTorque: 260,
      enableLimit: true,
      lowerAngle: -0.45,
      upperAngle: 1.45,
    });
    world.addJoint(playerWeaponJoint);
  } else if (bp.weaponType === 'hydraulic-crusher') {
    weaponAnchor = new Vec3(0, h * 0.5, l * 0.14);
    const beakReach = (l * 0.66 + 0.42) * ws;
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Hydraulic Crusher`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.08,
        angularDamping: 0.14,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-crusher-arm',
            shape: createBoxShape(0.18, 0.14, beakReach * 0.48),
            localPosition: new Vec3(0, 0.28 * ws, -beakReach * 0.5),
            localOrientation: Quat.identity(),
            mass: 3.5,
            friction: 0.4,
            restitution: 0.25,
            tag: 'player-weapon',
            color: bp.palette.secondary,
          },
          {
            id: 'pw-crusher-fang',
            shape: createBoxShape(0.18 * ws, 0.34 * ws, 0.24 * ws),
            localPosition: new Vec3(0, -0.18 * ws, -beakReach),
            localOrientation: Quat.identity(),
            mass: 5.5,
            friction: 0.55,
            restitution: 0.2,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 4,
      maxMotorTorque: 260,
      enableLimit: true,
      lowerAngle: -0.45,
      upperAngle: 0.95,
    });
    world.addJoint(playerWeaponJoint);
  } else if (bp.weaponType === 'lifter-arm') {
    weaponAnchor = new Vec3(0, h * 0.24, -l * 0.22);
    const armReach = (l * 0.34 + 0.56) * ws;
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Lifter Fork`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.08,
        angularDamping: 0.16,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-lifter-tine-l',
            shape: createBoxShape(0.1, 0.08, 0.42 * ws),
            localPosition: new Vec3(-w * 0.24, -0.22 - h * 0.1, -(armReach * 0.9 + 0.22 * ws)),
            localOrientation: Quat.identity(),
            mass: 3.0,
            friction: 0.35,
            restitution: 0.22,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
          {
            id: 'pw-lifter-tine-r',
            shape: createBoxShape(0.1, 0.08, 0.42 * ws),
            localPosition: new Vec3(w * 0.24, -0.22 - h * 0.1, -(armReach * 0.9 + 0.22 * ws)),
            localOrientation: Quat.identity(),
            mass: 3.0,
            friction: 0.35,
            restitution: 0.22,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: -4.5,
      maxMotorTorque: 260,
      enableLimit: true,
      lowerAngle: 0,
      upperAngle: 1.32,
    });
    world.addJoint(playerWeaponJoint);
  } else if (bp.weaponType === 'flamethrower-wedge') {
    weaponAnchor = new Vec3(0, 0.04, -(l * 0.5 + 0.14 * ws));
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Flamethrower Wedge`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.08,
        angularDamping: 0.16,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-flame-wedge',
            shape: createWedgeShape(w * 0.44, h * 0.22, 0.34 * ws),
            localPosition: new Vec3(0, -wr * 0.24, -0.14 * ws),
            localOrientation: Quat.identity(),
            mass: 5.5,
            friction: 0.18,
            restitution: 0.22,
            tag: 'player-weapon',
            color: '#f97316',
          },
          {
            id: 'pw-flame-zone',
            shape: createBoxShape(w * 0.34, 0.16, 0.42 * ws),
            localPosition: new Vec3(0, 0.08, -0.62 * ws),
            localOrientation: Quat.identity(),
            mass: 1.2,
            friction: 0.1,
            restitution: 0.1,
            tag: 'player-weapon',
            color: '#fde047',
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 0,
      maxMotorTorque: 320,
      enableLimit: true,
      lowerAngle: -0.06,
      upperAngle: 0.16,
    });
    world.addJoint(playerWeaponJoint);
  } else if (bp.weaponType === 'twin-vertical-disc') {
    const safeDiscR = Math.min(0.36 * ws, wr * 0.72);
    weaponAnchor = new Vec3(0, 0.18, -(l * 0.5 - 0.04));
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Twin Vertical Discs`,
        position: playerChassis.position.add(weaponAnchor),
        angularVelocity: new Vec3(44, 0, 0),
        inertiaScale: 1.35,
        linearDamping: 0.04,
        angularDamping: 0.01,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-tdisc-l',
            shape: createCylinderShape(safeDiscR, 0.09, 'x'),
            localPosition: new Vec3(-w * 0.24, 0, 0),
            localOrientation: Quat.identity(),
            mass: 3.4,
            friction: 0.35,
            restitution: 0.48,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
          {
            id: 'pw-tdisc-r',
            shape: createCylinderShape(safeDiscR, 0.09, 'x'),
            localPosition: new Vec3(w * 0.24, 0, 0),
            localOrientation: Quat.identity(),
            mass: 3.4,
            friction: 0.35,
            restitution: 0.48,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 44,
      maxMotorTorque: 165,
    });
    world.addJoint(playerWeaponJoint);
    playerSpinner = new SpinWeaponController({
      chassis: playerChassis,
      weaponBody: playerWeaponBody,
      joint: playerWeaponJoint,
      targetOmega: 44,
      maxTorque: 165,
      gyroCoupling: 0.16,
    });
  } else if (bp.weaponType === 'ramming-spike') {
    weaponAnchor = new Vec3(0, 0.04, -(l * 0.5 + 0.18 * ws));
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Ramming Spike`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.06,
        angularDamping: 0.14,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-spike-spear',
            shape: createBoxShape(0.18 * ws, 0.16 * ws, 0.56 * ws),
            localPosition: new Vec3(0, 0, -0.48 * ws),
            localOrientation: Quat.identity(),
            mass: 6.2,
            friction: 0.25,
            restitution: 0.52,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 0,
      maxMotorTorque: 420,
      enableLimit: true,
      lowerAngle: -0.08,
      upperAngle: 0.22,
    });
    world.addJoint(playerWeaponJoint);
  } else {
    // Overhead Battle Hammer
    weaponAnchor = new Vec3(0, h * 0.55, 0.12);
    const shaftLen = 1.65 * ws;
    playerWeaponBody = world.addBody(
      new RigidBody({
        id: 'player-weapon',
        label: `${bp.name} Hammer`,
        position: playerChassis.position.add(weaponAnchor),
        linearDamping: 0.08,
        angularDamping: 0.12,
        collisionGroup: GROUP_PLAYER,
        // Collide with BOTH floor/walls AND enemy!
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'pw-hammer-shaft',
            shape: createBoxShape(0.07, 0.07, shaftLen * 0.45),
            localPosition: new Vec3(0, 0.06, -shaftLen * 0.48),
            localOrientation: Quat.identity(),
            mass: 2.0,
            friction: 0.35,
            restitution: 0.3,
            tag: 'player-weapon',
            color: bp.palette.secondary,
          },
          {
            id: 'pw-hammer',
            shape: createBoxShape(0.22 * ws, 0.35 * ws, 0.3 * ws),
            localPosition: new Vec3(0, -0.05, -shaftLen),
            localOrientation: Quat.identity(),
            mass: 6.5,
            friction: 0.4,
            restitution: 0.5,
            tag: 'player-weapon',
            color: bp.palette.accent,
          },
        ],
      })
    );
    playerWeaponJoint = new RevoluteJoint({
      id: 'joint-player-weapon',
      bodyA: playerChassis,
      bodyB: playerWeaponBody,
      localAnchorA: weaponAnchor,
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: 4,
      maxMotorTorque: 240,
      enableLimit: true,
      lowerAngle: -0.35,
      upperAngle: 2.1, // Cocked back overhead, slams forward on Space!
    });
    world.addJoint(playerWeaponJoint);
  }

  // 4. Player 4WD Differential Drive Controller
  const wx = w * 0.5 + ww * 0.5;
  const wMotor = Math.max(0.4, Math.min(3.0, bp.weaponMotorScale ?? 1.0));
  const dMotor = Math.max(0.4, Math.min(2.5, bp.driveMotorScale ?? 1.0));
  if (playerSpinner) {
    playerSpinner.config.maxTorque = Math.round(playerSpinner.config.maxTorque * wMotor);
    playerWeaponJoint.maxMotorTorque = Math.round(playerWeaponJoint.maxMotorTorque * wMotor);
  }

  const wz = l * 0.5 * bp.wheelBaseRatio;
  const playerDrive = new DifferentialDriveController({
    chassis: playerChassis,
    wheelOffsets: [
      { pos: new Vec3(-wx, -wr, -wz), side: 'left' },
      { pos: new Vec3( wx, -wr, -wz), side: 'right' },
      { pos: new Vec3(-wx, -wr,  wz), side: 'left' },
      { pos: new Vec3( wx, -wr,  wz), side: 'right' },
    ],
    maxDriveForce: Math.round(440 * dMotor),
    maxSpeed: 12.5 * Math.min(1.35, 0.7 + dMotor * 0.3),
    lateralGrip: 4.6,
    groundClearance: 0.55,
    turnTorque: Math.round(340 * dMotor),
  });

  // 5. Enemy AI Champion Bot (Full CAD Rival Blueprint if provided, or classic Crimson Vortex!)
  let enemyChassis: RigidBody;
  let enemyWeaponBody: RigidBody;
  let enemyWeaponJoint: RevoluteJoint;
  let enemyDrive: DifferentialDriveController;
  let enemySpinner: SpinWeaponController | undefined;
  let enemyActuatorTimer = 0;
  let enemyCooldown = 0;
  let enemyDisabled = false;

  if (enemyBp) {
    const ew = enemyBp.chassisWidth;
    const eh = enemyBp.chassisHeight;
    const el = enemyBp.chassisLength;
    const ewr = enemyBp.wheelRadius;
    const eww = enemyBp.wheelWidth;
    const ews = enemyBp.weaponScale;
    const facePlayerQuat = Quat.fromAxisAngle(Vec3.unitY(), Math.PI); // faces +Z (toward player!)

    const eHullColliders =
      enemyBp.weaponType === 'pneumatic-flipper'
        ? [
            {
              id: 'enemy-hull',
              shape: createBoxShape(ew * 0.5 + eww * 0.45, ewr, el * 0.3),
              localPosition: new Vec3(0, 0, el * 0.2),
              localOrientation: Quat.identity(),
              mass: enemyBp.massKg * 0.65,
              friction: 0.06,
              restitution: 0.05,
              tag: 'enemy-chassis',
              color: enemyBp.palette.primary,
            },
            ...([-1, 1] as const).map((side) => ({
              id: side < 0 ? 'enemy-pontoon-l' : 'enemy-pontoon-r',
              shape: createBoxShape(ew * 0.14 + eww * 0.22, ewr, el * 0.5),
              localPosition: new Vec3(side * (ew * 0.36 + eww * 0.22), 0, 0),
              localOrientation: Quat.identity(),
              mass: enemyBp.massKg * 0.175,
              friction: 0.06,
              restitution: 0.05,
              tag: 'enemy-chassis',
              color: enemyBp.palette.primary,
            })),
          ]
        : [
            {
              id: 'enemy-hull',
              shape: createBoxShape(
                enemyBp.weaponType === 'fullbody-spinner' ? ew * 0.44 : ew * 0.5 + eww * 0.45,
                ewr,
                enemyBp.weaponType === 'fullbody-spinner' ? el * 0.44 : el * 0.5
              ),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: enemyBp.massKg,
              friction: 0.06,
              restitution: 0.05,
              tag: 'enemy-chassis',
              color: enemyBp.palette.primary,
            },
          ];
    if (
      enemyBp.weaponType === 'horizontal-spinner' ||
      enemyBp.weaponType === 'vertical-drum' ||
      enemyBp.weaponType === 'vertical-saw' ||
      enemyBp.weaponType === 'twin-vertical-disc' ||
      enemyBp.weaponType === 'overhead-hammer' ||
      enemyBp.weaponType === 'hammersaw' ||
      (enemyBp.weaponType === 'photo-custom-weapon' &&
        Boolean(
          enemyBp.freeformAssembly?.weaponJoints?.[0] &&
            (enemyBp.freeformAssembly.weaponJoints[0].pivot[2] < -0.25 ||
              enemyBp.freeformAssembly.weaponJoints[0].motion === 'swing')
        ))
    ) {
      eHullColliders.push({
        id: 'enemy-counterweight',
        shape: createBoxShape(ew * 0.36, ewr * 0.28, el * 0.16),
        localPosition: new Vec3(0, -ewr * 0.36, el * 0.36),
        localOrientation: Quat.identity(),
        mass: enemyBp.weaponType === 'horizontal-spinner' ? 18 : 14,
        friction: 0.06,
        restitution: 0.08,
        tag: 'enemy-chassis',
        color: '#1e293b',
      });
    }
    if (enemyBp.hasFrontWedge) {
      const wedgeH = eh * 0.4;
      const wedgeLen = enemyBp.wedgeLength * 0.72;
      if (enemyBp.weaponType === 'pneumatic-flipper') {
        for (const side of [-1, 1]) {
          eHullColliders.push({
            id: side < 0 ? 'enemy-wedge-l' : 'enemy-wedge-r',
            shape: createWedgeShape(ew * 0.11, wedgeH * 0.5, wedgeLen * 0.5),
            localPosition: new Vec3(side * ew * 0.39, -ewr + wedgeH * 0.5 + 0.02, -(el * 0.5 + wedgeLen * 0.46)),
            localOrientation: Quat.identity(),
            mass: 3,
            friction: 0.08,
            restitution: 0.1,
            tag: 'enemy-chassis',
            color: enemyBp.palette.secondary,
          });
        }
      } else {
        eHullColliders.push({
          id: 'enemy-wedge',
          shape: createWedgeShape(ew * 0.48, wedgeH * 0.5, wedgeLen * 0.5),
          localPosition: new Vec3(0, -ewr + wedgeH * 0.5 + 0.02, -(el * 0.5 + wedgeLen * 0.46)),
          localOrientation: Quat.identity(),
          mass: 6,
          friction: 0.08,
          restitution: 0.1,
          tag: 'enemy-chassis',
          color: enemyBp.palette.secondary,
        });
      }
    }

    enemyChassis = world.addBody(
      new RigidBody({
        id: 'enemy-chassis',
        label: `${enemyBp.name} (AI)`,
        position: new Vec3(0.2, ewr + 0.01, -4.4),
        orientation: facePlayerQuat,
        linearDamping: 0.12,
        angularDamping: 0.35,
        collisionGroup: GROUP_ENEMY,
        collisionMask: GROUP_ENV | GROUP_PLAYER,
        colliders: eHullColliders,
      })
    );
    enemyChassis.hp = enemyBp.armorHp;
    enemyChassis.maxHp = enemyBp.armorHp;

    // Build Enemy Separated Weapon RigidBody matching enemyBp!
    let eAnchor = new Vec3(0, 0.02, -(el * 0.5 + 0.52 * ews));
    if (enemyBp.weaponType === 'pneumatic-flipper') {
      eAnchor = new Vec3(0, eh * 0.42, el * 0.1);
      const flipperDz = el * 0.6 + 0.42 * ews;
      const flipperDy = eh * 0.42 + ewr - 0.085;
      const armLen = Math.hypot(flipperDz, flipperDy);
      const slopeRad = Math.atan2(flipperDy, flipperDz);
      const armW = ew * 0.5 * ews;
      const slopeQuat = Quat.fromAxisAngle(Vec3.unitX(), -slopeRad);
      const lipLen = 0.24;
      const lipCenterDist = armLen + lipLen * 0.35;
      enemyWeaponBody = world.addBody(
        new RigidBody({
          id: 'enemy-weapon',
          label: `${enemyBp.name} Flipper`,
          position: enemyChassis.position.add(facePlayerQuat.rotateVec3(eAnchor)),
          orientation: facePlayerQuat,
          linearDamping: 0.06,
          angularDamping: 0.14,
          collisionGroup: GROUP_ENEMY,
          collisionMask: GROUP_ENV | GROUP_PLAYER,
          colliders: [
            {
              id: 'ew-flipper',
              shape: createBoxShape(armW * 0.5, 0.048, armLen * 0.5),
              localPosition: new Vec3(0, -0.5 * armLen * Math.sin(slopeRad), -0.5 * armLen * Math.cos(slopeRad)),
              localOrientation: slopeQuat,
              mass: 6.5,
              friction: 0.22,
              restitution: 0.42,
              tag: 'enemy-weapon',
              color: enemyBp.palette.accent,
            },
            {
              id: 'ew-flipper-lip',
              shape: createWedgeShape(armW * 0.52, 0.032, lipLen * 0.5),
              localPosition: new Vec3(0, -lipCenterDist * Math.sin(slopeRad), -lipCenterDist * Math.cos(slopeRad)),
              localOrientation: slopeQuat,
              mass: 2.0,
              friction: 0.14,
              restitution: 0.45,
              tag: 'enemy-weapon',
              color: enemyBp.palette.secondary,
            },
          ],
        })
      );
      enemyWeaponJoint = new RevoluteJoint({
        id: 'joint-enemy-weapon',
        bodyA: enemyChassis,
        bodyB: enemyWeaponBody,
        localAnchorA: eAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: Vec3.unitX(),
        localAxisB: Vec3.unitX(),
        enableMotor: true,
        motorSpeed: -5,
        maxMotorTorque: 260,
        enableLimit: true,
        lowerAngle: 0.0,
        upperAngle: 1.12,
      });
    } else if (enemyBp.weaponType === 'vertical-drum' || enemyBp.weaponType === 'vertical-saw') {
      const isSaw = enemyBp.weaponType === 'vertical-saw';
      const r = isSaw ? 0.46 * ews : 0.32 * ews;
      const eOmega = isSaw ? 18 : 42;
      const eTorque = isSaw ? 360 : 150;
      eAnchor = new Vec3(
        0,
        isSaw ? Math.max(0.2, r - ewr + 0.14) : Math.max(0.08, r - ewr + 0.08),
        -(el * 0.5 - 0.04)
      );
      enemyWeaponBody = world.addBody(
        new RigidBody({
          id: 'enemy-weapon',
          label: `${enemyBp.name} Rotor`,
          position: enemyChassis.position.add(facePlayerQuat.rotateVec3(eAnchor)),
          orientation: facePlayerQuat,
          angularVelocity: facePlayerQuat.rotateVec3(new Vec3(eOmega, 0, 0)),
          inertiaScale: 1.5,
          linearDamping: 0.04,
          angularDamping: 0.01,
          collisionGroup: GROUP_ENEMY,
          collisionMask: GROUP_ENV | GROUP_PLAYER,
          colliders: [
            {
              id: 'ew-rotor',
              shape: createCylinderShape(r, isSaw ? 0.12 : ew * 0.38 * ews, 'x', 10),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 5.2,
              friction: 0.35,
              restitution: 0.42,
              tag: 'enemy-weapon',
              color: enemyBp.palette.accent,
            },
          ],
        })
      );
      enemyWeaponJoint = new RevoluteJoint({
        id: 'joint-enemy-weapon',
        bodyA: enemyChassis,
        bodyB: enemyWeaponBody,
        localAnchorA: eAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: Vec3.unitX(),
        localAxisB: Vec3.unitX(),
        enableMotor: true,
        motorSpeed: eOmega,
        maxMotorTorque: eTorque,
      });
      enemySpinner = new SpinWeaponController({
        chassis: enemyChassis,
        weaponBody: enemyWeaponBody,
        joint: enemyWeaponJoint,
        targetOmega: eOmega,
        maxTorque: eTorque,
        gyroCoupling: 0.18,
      });
    } else if (enemyBp.weaponType === 'fullbody-spinner') {
      eAnchor = new Vec3(0, -0.02, 0);
      const ringR = (Math.max(ew, el) * 0.56 + 0.38) * ews;
      const segLen = ringR * 0.86;
      const cols = [];
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4;
        cols.push({
          id: `ew-ring-${i}`,
          shape: createBoxShape(segLen * 0.5, 0.15, 0.11),
          localPosition: new Vec3(Math.sin(ang) * ringR, 0, Math.cos(ang) * ringR),
          localOrientation: Quat.fromAxisAngle(Vec3.unitY(), ang),
          mass: 1.5,
          friction: 0.25,
          restitution: 0.62,
          tag: 'enemy-weapon',
          color: enemyBp.palette.accent,
        });
      }
      enemyWeaponBody = world.addBody(
        new RigidBody({
          id: 'enemy-weapon',
          label: `${enemyBp.name} Ring`,
          position: enemyChassis.position.add(facePlayerQuat.rotateVec3(eAnchor)),
          orientation: facePlayerQuat,
          angularVelocity: new Vec3(0, -42, 0),
          inertiaScale: 1.5,
          collisionGroup: GROUP_ENEMY,
          collisionMask: GROUP_ENV | GROUP_PLAYER,
          colliders: cols,
        })
      );
      enemyWeaponJoint = new RevoluteJoint({
        id: 'joint-enemy-weapon',
        bodyA: enemyChassis,
        bodyB: enemyWeaponBody,
        localAnchorA: eAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: Vec3.unitY(),
        localAxisB: Vec3.unitY(),
        enableMotor: true,
        motorSpeed: -42,
        maxMotorTorque: 340,
      });
      enemySpinner = new SpinWeaponController({
        chassis: enemyChassis,
        weaponBody: enemyWeaponBody,
        joint: enemyWeaponJoint,
        targetOmega: -42,
        maxTorque: 340,
        gyroCoupling: 0.08,
      });
    } else if (enemyBp.weaponType === 'overhead-hammer') {
      eAnchor = new Vec3(0, eh * 0.55, 0.12);
      const shaftLen = 1.65 * ews;
      enemyWeaponBody = world.addBody(
        new RigidBody({
          id: 'enemy-weapon',
          label: `${enemyBp.name} Hammer`,
          position: enemyChassis.position.add(facePlayerQuat.rotateVec3(eAnchor)),
          orientation: facePlayerQuat,
          collisionGroup: GROUP_ENEMY,
          collisionMask: GROUP_ENV | GROUP_PLAYER,
          colliders: [
            {
              id: 'ew-hammer',
              shape: createBoxShape(0.22 * ews, 0.35 * ews, 0.3 * ews),
              localPosition: new Vec3(0, -0.05, -shaftLen),
              localOrientation: Quat.identity(),
              mass: 6.5,
              friction: 0.4,
              restitution: 0.48,
              tag: 'enemy-weapon',
              color: enemyBp.palette.accent,
            },
          ],
        })
      );
      enemyWeaponJoint = new RevoluteJoint({
        id: 'joint-enemy-weapon',
        bodyA: enemyChassis,
        bodyB: enemyWeaponBody,
        localAnchorA: eAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: Vec3.unitX(),
        localAxisB: Vec3.unitX(),
        enableMotor: true,
        motorSpeed: 4,
        maxMotorTorque: 240,
        enableLimit: true,
        lowerAngle: -0.35,
        upperAngle: 2.1,
      });
    } else if (
      enemyBp.weaponType === 'hammersaw' ||
      enemyBp.weaponType === 'photo-custom-weapon' ||
      enemyBp.weaponType === 'articulated-spinner' ||
      enemyBp.weaponType === 'hydraulic-crusher' ||
      enemyBp.weaponType === 'lifter-arm' ||
      enemyBp.weaponType === 'flamethrower-wedge' ||
      enemyBp.weaponType === 'ramming-spike'
    ) {
      const eJoints = enemyBp.freeformAssembly?.weaponJoints;
      const rootJ = eJoints?.[0];
      eAnchor = rootJ
        ? new Vec3(rootJ.pivot[0], rootJ.pivot[1], rootJ.pivot[2])
        : enemyBp.weaponType === 'lifter-arm' ||
          enemyBp.weaponType === 'articulated-spinner' ||
          enemyBp.weaponType === 'flamethrower-wedge' ||
          enemyBp.weaponType === 'ramming-spike'
        ? new Vec3(0, 0.08, -(el * 0.42))
        : new Vec3(0, eh * 0.52, el * 0.12);
      const isRootSpin = rootJ?.motion === 'spin';
      const reach =
        enemyBp.weaponType === 'hammersaw' ||
        enemyBp.weaponType === 'photo-custom-weapon' ||
        enemyBp.weaponType === 'hydraulic-crusher'
          ? 1.45 * ews
          : 0.95 * ews;
      const eWeaponColliders =
        eJoints && rootJ && enemyBp.weaponType === 'photo-custom-weapon'
          ? buildFreeformWeaponColliders(
              eJoints,
              rootJ,
              'enemy-weapon',
              'ew-ff',
              enemyBp.palette.accent,
              ewr,
              ews
            )
          : [
              {
                id: 'ew-articulated',
                shape: createBoxShape(0.28 * ews, 0.24 * ews, 0.48 * ews),
                localPosition: new Vec3(0, 0, -reach * 0.65),
                localOrientation: Quat.identity(),
                mass: 5.8,
                friction: 0.35,
                restitution: 0.42,
                tag: 'enemy-weapon',
                color: enemyBp.palette.accent,
              },
            ];
      const jAxisRaw = rootJ
        ? new Vec3(rootJ.axis[0], rootJ.axis[1], rootJ.axis[2])
        : Vec3.unitX();
      const jAxis = jAxisRaw.lengthSq() > 0.01 ? jAxisRaw.normalize() : Vec3.unitX();
      const isEYSpin = isRootSpin && Math.abs(jAxis.y) >= 0.7;
      const eSpinOmega = isRootSpin
        ? (Math.sign(rootJ?.speed || 1) || 1) * Math.max(isEYSpin ? 54 : 44, Math.abs(rootJ?.speed || 46))
        : 3.5;
      const eSpinTorque = isEYSpin ? 580 : 320;
      enemyWeaponBody = world.addBody(
        new RigidBody({
          id: 'enemy-weapon',
          label: `${enemyBp.name} Weapon`,
          position: enemyChassis.position.add(facePlayerQuat.rotateVec3(eAnchor)),
          orientation: facePlayerQuat,
          angularVelocity: isRootSpin ? facePlayerQuat.rotateVec3(jAxis.scale(eSpinOmega)) : Vec3.zero(),
          inertiaScale: isRootSpin ? (isEYSpin ? 2.6 : 1.8) : 1.0,
          collisionGroup: GROUP_ENEMY,
          collisionMask: GROUP_ENV | GROUP_PLAYER,
          colliders: eWeaponColliders,
        })
      );
      enemyWeaponJoint = new RevoluteJoint({
        id: 'joint-enemy-weapon',
        bodyA: enemyChassis,
        bodyB: enemyWeaponBody,
        localAnchorA: eAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: jAxis,
        localAxisB: jAxis,
        enableMotor: true,
        motorSpeed: eSpinOmega,
        maxMotorTorque: isRootSpin ? eSpinTorque : 260,
        enableLimit: !isRootSpin,
        lowerAngle: rootJ?.limits ? rootJ.limits[0] : -0.55,
        upperAngle: rootJ?.limits ? rootJ.limits[1] : 1.55,
      });
      if (isRootSpin) {
        enemySpinner = new SpinWeaponController({
          chassis: enemyChassis,
          weaponBody: enemyWeaponBody,
          joint: enemyWeaponJoint,
          targetOmega: eSpinOmega,
          maxTorque: eSpinTorque,
          gyroCoupling: 0.14,
        });
      }
    } else if (enemyBp.weaponType === 'twin-vertical-disc') {
      const discR = Math.min(0.42 * ews, Math.max(0.26, ewr * 0.88));
      eAnchor = new Vec3(0, 0.12, -(el * 0.5 - 0.04));
      enemyWeaponBody = world.addBody(
        new RigidBody({
          id: 'enemy-weapon',
          label: `${enemyBp.name} Twin Disc`,
          position: enemyChassis.position.add(facePlayerQuat.rotateVec3(eAnchor)),
          orientation: facePlayerQuat,
          angularVelocity: new Vec3(40, 0, 0),
          inertiaScale: 1.5,
          collisionGroup: GROUP_ENEMY,
          collisionMask: GROUP_ENV | GROUP_PLAYER,
          colliders: [
            {
              id: 'ew-tdisc',
              shape: createCylinderShape(discR, ew * 0.26, 'x', 12),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 5.5,
              friction: 0.35,
              restitution: 0.42,
              tag: 'enemy-weapon',
              color: enemyBp.palette.accent,
            },
          ],
        })
      );
      enemyWeaponJoint = new RevoluteJoint({
        id: 'joint-enemy-weapon',
        bodyA: enemyChassis,
        bodyB: enemyWeaponBody,
        localAnchorA: eAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: Vec3.unitX(),
        localAxisB: Vec3.unitX(),
        enableMotor: true,
        motorSpeed: 40,
        maxMotorTorque: 155,
      });
      enemySpinner = new SpinWeaponController({
        chassis: enemyChassis,
        weaponBody: enemyWeaponBody,
        joint: enemyWeaponJoint,
        targetOmega: 40,
        maxTorque: 155,
        gyroCoupling: 0.16,
      });
    } else {
      // horizontal-spinner (High-Torque Brushless Blade Motor + Non-Overlapping Extended Boom!)
      eAnchor = new Vec3(0, 0.02, -(el * 0.5 + 0.92 * ews));
      enemyWeaponBody = world.addBody(
        new RigidBody({
          id: 'enemy-weapon',
          label: `${enemyBp.name} Blade`,
          position: enemyChassis.position.add(facePlayerQuat.rotateVec3(eAnchor)),
          orientation: facePlayerQuat,
          angularVelocity: new Vec3(0, -62, 0),
          inertiaScale: 3.0,
          linearDamping: 0.03,
          angularDamping: 0.006,
          collisionGroup: GROUP_ENEMY,
          collisionMask: GROUP_ENV | GROUP_PLAYER,
          colliders: [
            {
              id: 'ew-blade',
              shape: createBoxShape(0.86 * ews, 0.08, 0.18 * ews),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 6.5,
              friction: 0.22,
              restitution: 0.55,
              tag: 'enemy-weapon',
              color: enemyBp.palette.accent,
            },
          ],
        })
      );
      enemyWeaponJoint = new RevoluteJoint({
        id: 'joint-enemy-weapon',
        bodyA: enemyChassis,
        bodyB: enemyWeaponBody,
        localAnchorA: eAnchor,
        localAnchorB: Vec3.zero(),
        localAxisA: Vec3.unitY(),
        localAxisB: Vec3.unitY(),
        enableMotor: true,
        motorSpeed: -62,
        maxMotorTorque: 640,
      });
      enemySpinner = new SpinWeaponController({
        chassis: enemyChassis,
        weaponBody: enemyWeaponBody,
        joint: enemyWeaponJoint,
        targetOmega: -62,
        maxTorque: 640,
        gyroCoupling: 0.14,
      });
    }
    world.addJoint(enemyWeaponJoint);

    const ewMotor = Math.max(0.4, Math.min(3.0, enemyBp.weaponMotorScale ?? 1.0));
    const edMotor = Math.max(0.4, Math.min(2.5, enemyBp.driveMotorScale ?? 1.0));
    if (enemySpinner) {
      enemySpinner.config.maxTorque = Math.round(enemySpinner.config.maxTorque * ewMotor);
      enemyWeaponJoint.maxMotorTorque = Math.round(enemyWeaponJoint.maxMotorTorque * ewMotor);
    }

    const ewx = ew * 0.5 + eww * 0.5;
    const ewz = el * 0.5 * enemyBp.wheelBaseRatio;
    enemyDrive = new DifferentialDriveController({
      chassis: enemyChassis,
      wheelOffsets: [
        { pos: new Vec3(-ewx, -ewr, -ewz), side: 'left' },
        { pos: new Vec3( ewx, -ewr, -ewz), side: 'right' },
        { pos: new Vec3(-ewx, -ewr,  ewz), side: 'left' },
        { pos: new Vec3( ewx, -ewr,  ewz), side: 'right' },
      ],
      maxDriveForce: Math.round(310 * edMotor),
      maxSpeed: 9.2 * Math.min(1.35, 0.7 + edMotor * 0.3),
      lateralGrip: 4.2,
      groundClearance: 0.55,
      turnTorque: Math.round(240 * edMotor),
    });
  } else {
    enemyChassis = world.addBody(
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

    enemyWeaponBody = world.addBody(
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

    enemyWeaponJoint = new RevoluteJoint({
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

    enemyDrive = new DifferentialDriveController({
      chassis: enemyChassis,
      wheelOffsets: [
        { pos: new Vec3(-1.05, -0.38, -0.7), side: 'left' },
        { pos: new Vec3( 1.05, -0.38, -0.7), side: 'right' },
        { pos: new Vec3(-1.05, -0.38,  0.7), side: 'left' },
        { pos: new Vec3( 1.05, -0.38,  0.7), side: 'right' },
      ],
      maxDriveForce: 260,
      maxSpeed: 8.5,
      lateralGrip: 4.0,
      groundClearance: 0.55,
      turnTorque: 200,
    });

    enemySpinner = new SpinWeaponController({
      chassis: enemyChassis,
      weaponBody: enemyWeaponBody,
      joint: enemyWeaponJoint,
      targetOmega: -28,
      maxTorque: 120,
      gyroCoupling: 0.2,
    });
  }

  let enemyManualControl = false;
  let enemyManualLeft = 0;
  let enemyManualRight = 0;
  let playerHammerDown = false;
  let enemyHammerDown = false;

  const playerRootJ = bp.freeformAssembly?.weaponJoints?.[0];
  const isPlayerOverheadToggle =
    bp.weaponType === 'overhead-hammer' ||
    bp.weaponType === 'hammersaw' ||
    (bp.weaponType === 'photo-custom-weapon' &&
      playerRootJ?.motion === 'swing' &&
      (playerRootJ?.strikeDir ?? -1) < 0);
  const isPlayerOverheadStrike =
    isPlayerOverheadToggle || bp.weaponType === 'hydraulic-crusher';

  const enemyRootJ = enemyBp?.freeformAssembly?.weaponJoints?.[0];
  const isEnemyOverheadToggle =
    enemyBp?.weaponType === 'overhead-hammer' ||
    enemyBp?.weaponType === 'hammersaw' ||
    (enemyBp?.weaponType === 'photo-custom-weapon' &&
      enemyRootJ?.motion === 'swing' &&
      (enemyRootJ?.strikeDir ?? -1) < 0);
  const isEnemyOverheadStrike =
    isEnemyOverheadToggle || enemyBp?.weaponType === 'hydraulic-crusher';

  interface TipRotorSim {
    omega: number;
    targetOmega: number;
    radius: number;
    inertia: number;
    maxTorque: number;
  }

  const createTipRotorSim = (
    targetBp: RobotCADBlueprint | undefined,
    motorScale: number
  ): TipRotorSim | null => {
    if (!targetBp) return null;
    let baseOmega = 0;
    let radius = 0.45 * targetBp.weaponScale;
    let mass = 6.2;
    let baseTorque = 180;
    if (targetBp.weaponType === 'hammersaw' || targetBp.weaponType === 'articulated-spinner') {
      baseOmega = 48;
      baseTorque = 220;
    } else if (targetBp.weaponType === 'photo-custom-weapon') {
      const tipSpin = targetBp.freeformAssembly?.weaponJoints?.find(
        (j, idx) => idx > 0 && j.motion === 'spin'
      );
      if (!tipSpin) return null;
      baseOmega = Math.max(24, Math.abs(tipSpin.speed || 44));
      radius = (targetBp.scratchWeapon?.headRadius ?? 0.4) * targetBp.weaponScale;
      baseTorque = 210;
    } else {
      return null;
    }
    const targetOmega = baseOmega * Math.min(1.55, 0.72 + 0.28 * motorScale);
    const inertia = Math.max(0.15, 0.5 * mass * radius * radius);
    return {
      omega: targetOmega * 0.85,
      targetOmega,
      radius,
      inertia,
      maxTorque: baseTorque * motorScale,
    };
  };

  const playerTipSim = createTipRotorSim(bp, wMotor);
  const enemyTipSim = createTipRotorSim(enemyBp, enemyBp?.weaponMotorScale ?? 1.0);

  const stepTipRotorSim = (sim: TipRotorSim | null, joint: RevoluteJoint, dt: number) => {
    if (!sim) return;
    if (joint.broken) {
      sim.omega = Math.max(0, sim.omega - 14 * dt);
      return;
    }
    const err = sim.targetOmega - sim.omega;
    const driveTorque = Math.max(-sim.maxTorque, Math.min(sim.maxTorque, err * 18));
    const dragTorque = 0.35 * sim.omega;
    const alpha = (driveTorque - dragTorque) / sim.inertia;
    sim.omega = Math.max(0, Math.min(sim.targetOmega * 1.15, sim.omega + alpha * dt));
  };

  // Enemy Weapon Action Handler (Online 1v1 PvP Guest Space Key / Button)
  const triggerEnemyWeaponAction = () => {
    const eType = enemyBp?.weaponType ?? 'horizontal-spinner';
    if (isEnemyOverheadToggle) {
      enemyHammerDown = !enemyHammerDown;
    } else if (
      eType === 'hammersaw' ||
      eType === 'articulated-spinner' ||
      eType === 'photo-custom-weapon' ||
      eType === 'pneumatic-flipper' ||
      eType === 'hydraulic-crusher' ||
      eType === 'lifter-arm' ||
      eType === 'flamethrower-wedge' ||
      eType === 'ramming-spike'
    ) {
      enemyActuatorTimer = eType === 'flamethrower-wedge' ? 0.55 : 0.28;
      if (eType === 'ramming-spike') {
        const eFwd = enemyChassis.orientation.rotateVec3(new Vec3(0, 0, -1));
        enemyChassis.linearVelocity.addScaledMut(eFwd, 4.8);
      }
    } else if (enemySpinner) {
      enemySpinner.active = !enemySpinner.active;
    }
  };

  // Weapon Action Handler (Space Key / Button) — 100% REAL 3D SAT Collision & Joint Torque (ZERO fake distance impulse!)
  const triggerWeaponAction = () => {
    if (isPlayerOverheadToggle) {
      playerHammerDown = !playerHammerDown;
    } else if (
      bp.weaponType === 'hammersaw' ||
      bp.weaponType === 'articulated-spinner' ||
      bp.weaponType === 'photo-custom-weapon' ||
      bp.weaponType === 'pneumatic-flipper' ||
      bp.weaponType === 'hydraulic-crusher' ||
      bp.weaponType === 'lifter-arm' ||
      bp.weaponType === 'flamethrower-wedge' ||
      bp.weaponType === 'ramming-spike'
    ) {
      actuatorTimer = bp.weaponType === 'flamethrower-wedge' ? 0.55 : 0.28;
      if (bp.weaponType === 'ramming-spike') {
        // Real pneumatic ram forward lunge burst!
        const fwd = playerChassis.orientation.rotateVec3(new Vec3(0, 0, -1));
        playerChassis.linearVelocity.addScaledMut(fwd, 4.8);
      }
    } else if (playerSpinner) {
      playerSpinner.active = !playerSpinner.active;
    }
  };

  // Pre-step simulation hook: drives, weapon actuators/spinners, enemy AI
  world.addPreStepHook((dt) => {
    playerDrive.update(dt);
    playerSpinner?.update(dt);
    stepTipRotorSim(playerTipSim, playerWeaponJoint, dt);

    if (bp.weaponType === 'pneumatic-flipper') {
      if (actuatorTimer > 0) {
        actuatorTimer -= dt;
        // High-pressure pneumatic ram torque: explosive launch!
        playerWeaponJoint.motorSpeed = 20.5;
        playerWeaponJoint.maxMotorTorque = 2800;
      } else {
        playerWeaponJoint.motorSpeed = -6.0; // Smooth hydraulic retract back to 0°
        playerWeaponJoint.maxMotorTorque = 260;
      }
    } else if (bp.weaponType === 'lifter-arm') {
      if (actuatorTimer > 0) {
        actuatorTimer -= dt;
        playerWeaponJoint.motorSpeed = 10.5;
        playerWeaponJoint.maxMotorTorque = 1350;
      } else {
        playerWeaponJoint.motorSpeed = -5.0;
        playerWeaponJoint.maxMotorTorque = 240;
      }
    } else if (bp.weaponType === 'hydraulic-crusher') {
      if (actuatorTimer > 0) {
        actuatorTimer -= dt;
        playerWeaponJoint.motorSpeed = -9.5; // 20-ton downward hydraulic beak crush!
        playerWeaponJoint.maxMotorTorque = 1600;
      } else {
        playerWeaponJoint.motorSpeed = 4.2; // Re-open jaw
        playerWeaponJoint.maxMotorTorque = 240;
      }
    } else if (bp.weaponType === 'flamethrower-wedge' || bp.weaponType === 'ramming-spike') {
      if (actuatorTimer > 0) {
        actuatorTimer -= dt;
        playerWeaponJoint.motorSpeed = 6.5;
        playerWeaponJoint.maxMotorTorque = 520;
      } else {
        playerWeaponJoint.motorSpeed = -4.0;
        playerWeaponJoint.maxMotorTorque = 280;
      }
    } else if (bp.weaponType === 'hammersaw' || bp.weaponType === 'photo-custom-weapon') {
      const rootJ = bp.freeformAssembly?.weaponJoints?.[0];
      if (rootJ && rootJ.motion === 'spin') {
        // Already driven by playerSpinner!
      } else {
        const strikeSign = rootJ?.strikeDir ?? -1;
        const strikeSpd = Math.abs(rootJ?.speed ?? 13.5);
        const activeStrike = isPlayerOverheadToggle ? playerHammerDown : actuatorTimer > 0;
        if (!isPlayerOverheadToggle && actuatorTimer > 0) actuatorTimer -= dt;
        if (activeStrike) {
          playerWeaponJoint.motorSpeed = strikeSign * strikeSpd;
          playerWeaponJoint.maxMotorTorque = 1550;
        } else {
          playerWeaponJoint.motorSpeed = -strikeSign * 5.2;
          playerWeaponJoint.maxMotorTorque = 360;
        }
      }
    } else if (bp.weaponType === 'articulated-spinner') {
      if (actuatorTimer > 0) {
        actuatorTimer -= dt;
        playerWeaponJoint.motorSpeed = 9.5; // Lift spinning disc arm upward!
        playerWeaponJoint.maxMotorTorque = 1250;
      } else {
        playerWeaponJoint.motorSpeed = -4.5;
        playerWeaponJoint.maxMotorTorque = 240;
      }
    } else if (bp.weaponType === 'overhead-hammer') {
      if (playerHammerDown) {
        playerWeaponJoint.motorSpeed = -21; // Heavy high-torque downward hammer smash & hold down!
        playerWeaponJoint.maxMotorTorque = 2600;
      } else {
        playerWeaponJoint.motorSpeed = 6.5; // Raise hammer back up on next Space press!
        playerWeaponJoint.maxMotorTorque = 360;
      }
    }
    if (!playerSpinner && wMotor !== 1.0) {
      playerWeaponJoint.maxMotorTorque = Math.round(playerWeaponJoint.maxMotorTorque * wMotor);
    }

    // Enemy AI Pursuit OR Online 1v1 PvP Remote Guest Manual Control
    if (enemyChassis.hp > 0 && !enemyDisabled) {
      enemySpinner?.update(dt);
      stepTipRotorSim(enemyTipSim, enemyWeaponJoint, dt);
      const eType = enemyBp?.weaponType ?? 'horizontal-spinner';

      if (enemyManualControl) {
        // === ONLINE 1v1 PvP: Guest's live WASD / Space inputs drive enemyChassis & enemyWeapon directly! ===
        if (eType === 'pneumatic-flipper') {
          if (enemyActuatorTimer > 0) {
            enemyActuatorTimer -= dt;
            enemyWeaponJoint.motorSpeed = 20.5;
            enemyWeaponJoint.maxMotorTorque = 2800;
          } else {
            enemyWeaponJoint.motorSpeed = -6.0;
            enemyWeaponJoint.maxMotorTorque = 260;
          }
        } else if (eType === 'lifter-arm') {
          if (enemyActuatorTimer > 0) {
            enemyActuatorTimer -= dt;
            enemyWeaponJoint.motorSpeed = 10.5;
            enemyWeaponJoint.maxMotorTorque = 1350;
          } else {
            enemyWeaponJoint.motorSpeed = -5.0;
            enemyWeaponJoint.maxMotorTorque = 240;
          }
        } else if (eType === 'hydraulic-crusher') {
          if (enemyActuatorTimer > 0) {
            enemyActuatorTimer -= dt;
            enemyWeaponJoint.motorSpeed = -9.5;
            enemyWeaponJoint.maxMotorTorque = 1600;
          } else {
            enemyWeaponJoint.motorSpeed = 4.2;
            enemyWeaponJoint.maxMotorTorque = 240;
          }
        } else if (eType === 'flamethrower-wedge' || eType === 'ramming-spike') {
          if (enemyActuatorTimer > 0) {
            enemyActuatorTimer -= dt;
            enemyWeaponJoint.motorSpeed = 6.5;
            enemyWeaponJoint.maxMotorTorque = 520;
          } else {
            enemyWeaponJoint.motorSpeed = -4.0;
            enemyWeaponJoint.maxMotorTorque = 280;
          }
        } else if (eType === 'hammersaw' || eType === 'photo-custom-weapon') {
          const rootJ = enemyBp?.freeformAssembly?.weaponJoints?.[0];
          if (!(rootJ && rootJ.motion === 'spin')) {
            const strikeSign = rootJ?.strikeDir ?? -1;
            const strikeSpd = Math.abs(rootJ?.speed ?? 13.5);
            const activeStrike = isEnemyOverheadToggle ? enemyHammerDown : enemyActuatorTimer > 0;
            if (!isEnemyOverheadToggle && enemyActuatorTimer > 0) enemyActuatorTimer -= dt;
            if (activeStrike) {
              enemyWeaponJoint.motorSpeed = strikeSign * strikeSpd;
              enemyWeaponJoint.maxMotorTorque = 1550;
            } else {
              enemyWeaponJoint.motorSpeed = -strikeSign * 5.2;
              enemyWeaponJoint.maxMotorTorque = 360;
            }
          }
        } else if (eType === 'articulated-spinner') {
          if (enemyActuatorTimer > 0) {
            enemyActuatorTimer -= dt;
            enemyWeaponJoint.motorSpeed = 9.5;
            enemyWeaponJoint.maxMotorTorque = 1250;
          } else {
            enemyWeaponJoint.motorSpeed = -4.5;
            enemyWeaponJoint.maxMotorTorque = 240;
          }
        } else if (eType === 'overhead-hammer') {
          if (enemyHammerDown) {
            enemyWeaponJoint.motorSpeed = -21;
            enemyWeaponJoint.maxMotorTorque = 2600;
          } else {
            enemyWeaponJoint.motorSpeed = 6.5;
            enemyWeaponJoint.maxMotorTorque = 360;
          }
        }
        const ewMotorLive = Math.max(0.4, Math.min(3.0, enemyBp?.weaponMotorScale ?? 1.0));
        if (!enemySpinner && ewMotorLive !== 1.0) {
          enemyWeaponJoint.maxMotorTorque = Math.round(enemyWeaponJoint.maxMotorTorque * ewMotorLive);
        }

        enemyDrive.input.left = Math.max(-1, Math.min(1, enemyManualLeft));
        enemyDrive.input.right = Math.max(-1, Math.min(1, enemyManualRight));
        enemyDrive.update(dt);
      } else {
        // === OFFLINE AI PURSUIT ===
        const toPlayer = playerChassis.position.sub(enemyChassis.position);
        const distToPlayer = Math.hypot(toPlayer.x, toPlayer.z);
        toPlayer.y = 0;

        // Enemy pneumatic flipper / overhead hammer AI trigger when close
        if (enemyBp && (enemyBp.weaponType === 'pneumatic-flipper' || enemyBp.weaponType === 'overhead-hammer')) {
          if (enemyCooldown > 0) enemyCooldown -= dt;
          if (distToPlayer < 2.8 && enemyCooldown <= 0) {
            enemyActuatorTimer = 0.22;
            enemyCooldown = 1.6;
          }
          if (enemyActuatorTimer > 0) {
            enemyActuatorTimer -= dt;
            enemyWeaponJoint.motorSpeed = enemyBp.weaponType === 'pneumatic-flipper' ? 12 : -13;
            enemyWeaponJoint.maxMotorTorque = 1100;
          } else {
            enemyWeaponJoint.motorSpeed = enemyBp.weaponType === 'pneumatic-flipper' ? -5 : 4.5;
            enemyWeaponJoint.maxMotorTorque = 200;
          }
        }

        if (toPlayer.lengthSq() > 0.36) {
          toPlayer.normalizeMut();
          const enemyFwd = enemyChassis.orientation.rotateVec3(new Vec3(0, 0, -1));
          const enemyRight = enemyChassis.orientation.rotateVec3(Vec3.unitX());
          // CAD enemy faces -Z (rotated 180 deg at spawn); legacy Crimson Vortex wedge faces +Z
          const attackDir = enemyBp ? enemyFwd : enemyFwd.negate();
          const align = attackDir.dot(toPlayer);
          const side = enemyRight.dot(toPlayer);

          const dirSign = enemyBp ? 1 : -1;
          const throttle = dirSign * (align > 0.2 ? 0.68 : 0.22);
          const steer = Math.max(-0.85, Math.min(0.85, (enemyBp ? 1 : -1) * side * 1.6));
          enemyDrive.input.left = Math.max(-1, Math.min(1, throttle + steer));
          enemyDrive.input.right = Math.max(-1, Math.min(1, throttle - steer));
        }
        enemyDrive.update(dt);
      }
    } else {
      if (enemySpinner) {
        enemySpinner.active = false;
        enemySpinner.update(dt);
      }
      enemyDrive.input.left = 0;
      enemyDrive.input.right = 0;
      enemyDrive.update(dt);
    }
  });

  const readTipStats = (
    sim: TipRotorSim | null,
    joint: RevoluteJoint
  ): { rpm: number; energyJ: number } | undefined => {
    if (!sim) return undefined;
    if (joint.broken) return { rpm: 0, energyJ: 0 };
    return {
      rpm: Math.round((sim.omega * 60) / (Math.PI * 2)),
      energyJ: Math.round(0.5 * sim.inertia * sim.omega * sim.omega),
    };
  };

  const getOverheadPowerRatio = (side: 'player' | 'enemy'): number => {
    const isOverhead = side === 'player' ? isPlayerOverheadStrike : isEnemyOverheadStrike;
    if (!isOverhead) return 0;
    const targetBp = side === 'player' ? bp : enemyBp;
    const chassis = side === 'player' ? playerChassis : enemyChassis;
    const weaponBody = side === 'player' ? playerWeaponBody : enemyWeaponBody;
    const joint = side === 'player' ? playerWeaponJoint : enemyWeaponJoint;
    if (!targetBp || joint.broken) return 0;

    // Check if the weapon is actively commanded to slam downward
    const isHammerActive =
      side === 'player'
        ? isPlayerOverheadToggle
          ? playerHammerDown
          : actuatorTimer > 0
        : isEnemyOverheadToggle
        ? enemyHammerDown
        : enemyManualControl
        ? enemyHammerDown || enemyActuatorTimer > 0
        : enemyWeaponJoint.motorSpeed < -2;
    if (!isHammerActive) return 0;

    const axisWorld = chassis.orientation.rotateVec3(joint.localAxisA).normalize();
    const relOmega = weaponBody.angularVelocity.sub(chassis.angularVelocity).dot(axisWorld);
    const wt = targetBp.weaponType;
    const rootJ = targetBp.freeformAssembly?.weaponJoints?.[0];
    let targetDownOmega = -21;
    if (wt === 'hydraulic-crusher') {
      targetDownOmega = -9.5;
    } else if (wt === 'hammersaw' || wt === 'photo-custom-weapon') {
      const strikeSign = rootJ?.strikeDir ?? -1;
      const strikeSpd = Math.abs(rootJ?.speed ?? 13.5);
      targetDownOmega = strikeSign * strikeSpd;
    }
    const dir = Math.sign(targetDownOmega) || -1;
    const speedInDir = relOmega * dir;
    const targetMag = Math.max(1, Math.abs(targetDownOmega));
    return Math.max(0, Math.min(1.5, speedInDir / targetMag));
  };

  return {
    playerChassis,
    playerWeaponBody,
    playerWeaponJoint,
    playerDrive,
    playerSpinner,
    triggerWeaponAction,
    getWeaponActiveRpm: () => (playerSpinner ? playerSpinner.getRPM() : actuatorTimer > 0 ? 320 : 0),
    getWeaponEnergyJ: () => playerWeaponBody.getKineticEnergy().rotational,
    getWeaponTipRpm: () => readTipStats(playerTipSim, playerWeaponJoint)?.rpm,
    getWeaponTipEnergyJ: () => readTipStats(playerTipSim, playerWeaponJoint)?.energyJ,
    getWeaponTipOmega: () => (playerTipSim && !playerWeaponJoint.broken ? playerTipSim.omega : 0),
    getOverheadPowerRatio,
    isPlayerOverheadStrike,
    isEnemyOverheadStrike,
    absorbCompoundImpact: (side: 'player' | 'enemy', impulse: number) => {
      const sim = side === 'player' ? playerTipSim : enemyTipSim;
      if (!sim) return;
      const loss = (impulse * sim.radius * 0.35) / sim.inertia;
      sim.omega = Math.max(6, sim.omega - Math.min(sim.omega * 0.55, loss));
    },
    enemyChassis,
    enemyWeaponBody,
    enemyWeaponJoint,
    enemyDrive,
    enemySpinner,
    setEnemyDisabled: (d: boolean) => {
      enemyDisabled = d;
    },
    setEnemyManualControl: (enabled: boolean) => {
      enemyManualControl = enabled;
      if (enabled) {
        enemyManualLeft = 0;
        enemyManualRight = 0;
        // Full PvP parity with Host's playerDrive (including driveMotorScale!) so Guest prediction matches Host 1:1
        const edMotorLive = Math.max(0.4, Math.min(2.5, enemyBp?.driveMotorScale ?? 1.0));
        enemyDrive.config.maxDriveForce = Math.round(440 * edMotorLive);
        enemyDrive.config.maxSpeed = 12.5 * Math.min(1.35, 0.7 + edMotorLive * 0.3);
        enemyDrive.config.lateralGrip = 4.6;
        enemyDrive.config.turnTorque = Math.round(340 * edMotorLive);
      }
    },
    setEnemyManualInput: (left: number, right: number) => {
      enemyManualLeft = left;
      enemyManualRight = right;
    },
    triggerEnemyWeaponAction,
    getEnemyWeaponActiveRpm: () =>
      enemySpinner ? enemySpinner.getRPM() : enemyActuatorTimer > 0 ? 320 : 0,
    getEnemyWeaponEnergyJ: () => enemyWeaponBody.getKineticEnergy().rotational,
    getEnemyWeaponTipRpm: () => readTipStats(enemyTipSim, enemyWeaponJoint)?.rpm,
    getEnemyWeaponTipEnergyJ: () => readTipStats(enemyTipSim, enemyWeaponJoint)?.energyJ,
  };
}
