import { Vec3 } from './math/Vec3';
import { Quat } from './math/Quat';
import {
  createBoxShape,
  createCylinderShape,
  createSphereShape,
  createWedgeShape,
} from './core/Shape';
import { RigidBody } from './core/RigidBody';
import { FixedJoint, RevoluteJoint } from './solver/Joints';
import { PhysicsWorld } from './World';
import {
  DifferentialDriveController,
  SpinWeaponController,
} from './robot/BattleBotPhysics';

export type ScenarioId =
  | 'stack'
  | 'wedge'
  | 'spinner'
  | 'gyro'
  | 'arena'
  | 'flipper-lab'
  | 'ring-lab'
  | 'pendulum-lab'
  | 'sandbox-lab';

export interface ScenarioMeta {
  id: ScenarioId;
  title: string;
  subtitle: string;
  description: string;
  controlsHint: string;
}

export const SCENARIOS: ScenarioMeta[] = [
  {
    id: 'sandbox-lab',
    title: '🧪 자유 실험 샌드박스 & 발사장',
    subtitle: 'Interactive Physics Sandbox & Cannon',
    description:
      '물리 계측 실험실 바닥과 경사대 위에서 큐브·탄성구·드럼통·파괴 타워를 실시간 투하하거나 강구를 발사하고 중력·마찰·반발계수를 자유롭게 실험할 수 있습니다.',
    controlsHint: '상단 실험 도구로 물체 투하 · 강구 발사 · 충격파 테스트',
  },
  {
    id: 'flipper-lab',
    title: '6. 공압 플리퍼 사출 & 고도 측정',
    subtitle: 'Pneumatic Launcher & Parabolic Arc',
    description:
      '고토크 공압 플리퍼가 22kg 강철 더미를 수직 사출할 때의 포물선 궤적, 최고 고도(m), 낙하 착지 충격을 궤적 추적과 함께 정밀 계측합니다.',
    controlsHint: 'Space: 공압 플리퍼 발사! · 궤적 추적 ON 추천',
  },
  {
    id: 'pendulum-lab',
    title: '7. 샤르피 충격 진자(해머) 파괴 실험',
    subtitle: 'Impact Pendulum & Breakable Wall',
    description:
      '대형 강철 충격 해머(RevoluteJoint)를 내려쳐 Breakable FixedJoint로 조립된 테스트 장갑 벽면의 전단 파괴 임펄스를 측정합니다.',
    controlsHint: 'Space: 해머 타격 발사! · 슬로우 모션(0.25x)으로 파괴 관찰',
  },
  {
    id: 'ring-lab',
    title: '8. 360° 링 스피너 & 파쇄 시험장',
    subtitle: 'Full-Body Ring Spinner Shredder',
    description:
      '고관성 360° 회전 링이 주변 6개의 파괴 가능 테스트 기둥과 충돌하며 각운동량을 전달하는 과정을 검증합니다.',
    controlsHint: 'W/A/S/D: 링 스피너 이동 · Space: 회전 ON/OFF',
  },
  {
    id: 'arena',
    title: '5. 풀 배틀로봇 아레나 & 장갑 파손',
    subtitle: 'Full BattleBot + Breakable Armor',
    description:
      '4륜 차동 구동 + 고속 수평 블레이드 + Breakable FixedJoint 장갑판이 모두 결합된 종합 물리 시뮬레이션입니다. 적 AI 웨지봇과 충돌 시 실제 임펄스로 장갑이 탈락하고 스파크가 튑니다.',
    controlsHint: 'W/A/S/D: 주행 · Space: 스피너 ON/OFF',
  },
  {
    id: 'wedge',
    title: '2. 웨지(35°) 경사면 파고들기',
    subtitle: '3D SAT Wedge Scoop Physics',
    description:
      '볼록 다면체 3D SAT와 Sutherland-Hodgman 매니폴드 클리핑만으로 경사 웨지가 상대 중장갑 로봇 바닥을 파고들어 물리적으로 들어올리는지 검증합니다.',
    controlsHint: 'W/A/S/D: 웨지봇 직접 조종 · 자동 돌진 테스트 포함',
  },
  {
    id: 'spinner',
    title: '3. 고속 수평 스피너 충돌 & 반동',
    subtitle: 'Angular Momentum & Action-Reaction',
    description:
      '고관성 수평 바 블레이드가 고속 회전할 때 저장된 회전 운동에너지(½Iω²)가 충돌 순간 선운동량으로 전환되며 상대가 날아가고 자신도 반동 토크를 받는 작용-반작용을 검증합니다.',
    controlsHint: 'W/A/S/D: 주행 · Space: 블레이드 토글',
  },
  {
    id: 'gyro',
    title: '4. 수직 드럼 자이로 세차 & 어퍼컷',
    subtitle: 'Gyroscopic Precession & Drum Uppercut',
    description:
      '고속 회전하는 수직 드럼(X축 회전)이 탑재된 로봇이 A/D로 급선회할 때 오일러 방정식의 자이로 토크(-ω×L)로 기체 한쪽이 들리는 현상과 정면 어퍼컷 타격을 검증합니다.',
    controlsHint: 'A / D 길게 눌러 자이로 틸트 확인 · W로 정면 어퍼컷!',
  },
  {
    id: 'stack',
    title: '1. 강체 적층 · 반발 · 쿨롱 마찰',
    subtitle: 'Rigid Body Stacking & Stability',
    description:
      'Warm-Starting과 Sequential Impulse 솔버, 2축 쿨롱 마찰 원뿔, 구체/박스/원기둥 충돌의 기초 수치 안정성을 검증합니다.',
    controlsHint: '카메라 드래그로 회전 · 슬로우 모션으로 접촉점/법선 확인',
  },
];

export interface ActiveScenarioRuntime {
  playerDrive?: DifferentialDriveController;
  playerWeapon?: SpinWeaponController;
  enemyDrive?: DifferentialDriveController;
  enemyBody?: RigidBody;
  playerBody?: RigidBody;
  triggerAction?: () => void;
  autoTestTimer?: number;
}

function addArenaFloorAndWalls(world: PhysicsWorld, withWalls = true): void {
  // Thick static steel floor top surface at y = 0
  world.addBody(
    new RigidBody({
      id: 'arena-floor',
      label: 'BattleBox Steel Floor',
      type: 'static',
      position: new Vec3(0, -0.5, 0),
      colliders: [
        {
          id: 'floor-deck',
          shape: createBoxShape(10, 0.5, 10),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 0,
          friction: 0.75,
          restitution: 0.15,
          tag: 'floor',
          color: '#1e293b',
        },
      ],
    })
  );

  if (!withWalls) return;

  const walls: [string, Vec3, [number, number, number]][] = [
    ['wall-n', new Vec3(0, 0.75, -10.25), [10.5, 0.75, 0.25]],
    ['wall-s', new Vec3(0, 0.75, 10.25), [10.5, 0.75, 0.25]],
    ['wall-w', new Vec3(-10.25, 0.75, 0), [0.25, 0.75, 10.0]],
    ['wall-e', new Vec3(10.25, 0.75, 0), [0.25, 0.75, 10.0]],
  ];

  for (const [id, pos, [hx, hy, hz]] of walls) {
    world.addBody(
      new RigidBody({
        id,
        label: 'Arena Perimeter Wall',
        type: 'static',
        position: pos,
        colliders: [
          {
            id: `${id}-col`,
            shape: createBoxShape(hx, hy, hz),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.4,
            restitution: 0.45,
            tag: 'wall',
            color: '#334155',
          },
        ],
      })
    );
  }
}

export function buildScenario(world: PhysicsWorld, id: ScenarioId): ActiveScenarioRuntime {
  world.clear();
  world.gravity = new Vec3(0, -9.81, 0);
  world.substeps = 2;

  const runtime: ActiveScenarioRuntime = {};

  if (id === 'flipper-lab') {
    addArenaFloorAndWalls(world, true);
    world.substeps = 3;

    // Static Test Rig Base (bolted to lab floor)
    const rigBase = world.addBody(
      new RigidBody({
        id: 'flipper-rig-base',
        label: 'Pneumatic Launcher Rig',
        type: 'static',
        position: new Vec3(0, 0.35, 1.0),
        colliders: [
          {
            id: 'rig-base-col',
            shape: createBoxShape(1.2, 0.35, 1.1),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.5,
            restitution: 0.1,
            tag: 'rig',
            color: '#1e293b',
          },
        ],
      })
    );

    // High-power Pneumatic Flipper Arm
    const flipperArm = world.addBody(
      new RigidBody({
        id: 'lab-flipper-arm',
        label: 'CO2 Pneumatic Arm',
        position: new Vec3(0, 0.72, 1.55),
        linearDamping: 0.05,
        angularDamping: 0.12,
        colliders: [
          {
            id: 'flipper-plate',
            shape: createBoxShape(0.85, 0.08, 1.15),
            localPosition: new Vec3(0, 0, -1.15),
            localOrientation: Quat.identity(),
            mass: 7.5,
            friction: 0.4,
            restitution: 0.35,
            tag: 'weapon',
            color: '#06b6d4',
          },
        ],
      })
    );

    const flipJoint = new RevoluteJoint({
      id: 'joint-lab-flipper',
      bodyA: rigBase,
      bodyB: flipperArm,
      localAnchorA: new Vec3(0, 0.37, 0.55),
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: true,
      motorSpeed: -4,
      maxMotorTorque: 320,
      enableLimit: true,
      lowerAngle: 0.0,
      upperAngle: 1.15,
    });
    world.addJoint(flipJoint);

    // 22kg Instrumented Crash Dummy sitting cleanly on top of the flipper arm
    const dummy = world.addBody(
      new RigidBody({
        id: 'crash-dummy',
        label: '22kg Test Dummy',
        position: new Vec3(0, 1.32, 0.35),
        linearDamping: 0.04,
        angularDamping: 0.08,
        colliders: [
          {
            id: 'dummy-col',
            shape: createBoxShape(0.62, 0.42, 0.62),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 22,
            friction: 0.45,
            restitution: 0.25,
            tag: 'enemy',
            color: '#f97316',
          },
        ],
      })
    );

    // Visual Altitude Ruler Posts (1m, 2m, 3m, 4m calibration bands on side!)
    for (let h = 1; h <= 4; h++) {
      world.addBody(
        new RigidBody({
          id: `alt-marker-${h}`,
          label: `${h}m Altitude Marker`,
          type: 'static',
          position: new Vec3(-3.2, h - 0.5, 0.35),
          colliders: [
            {
              id: `alt-m-${h}`,
              shape: createBoxShape(0.12, 0.49, 0.12),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 0,
              friction: 0.5,
              restitution: 0.1,
              tag: 'marker',
              color: h % 2 === 0 ? '#facc15' : '#334155',
            },
          ],
        })
      );
    }

    let fireTimer = 0.28; // Auto-fire once shortly after load so user immediately sees launch!
    let autoDone = false;
    world.addPreStepHook((dt) => {
      if (!autoDone) {
        fireTimer -= dt;
        if (fireTimer <= 0) {
          autoDone = true;
          fireTimer = 0.24;
        }
        return;
      }
      if (fireTimer > 0) {
        fireTimer -= dt;
        flipJoint.motorSpeed = 16.5;
        flipJoint.maxMotorTorque = 1800;
      } else {
        flipJoint.motorSpeed = -4.0;
        flipJoint.maxMotorTorque = 240;
      }
    });

    runtime.playerBody = dummy;
    runtime.enemyBody = dummy;
    runtime.triggerAction = () => {
      autoDone = true;
      fireTimer = 0.24;
    };
    return runtime;
  }

  if (id === 'pendulum-lab') {
    addArenaFloorAndWalls(world, true);
    world.substeps = 3;

    // Overhead Impact Gantry Pillar (static frame)
    const gantry = world.addBody(
      new RigidBody({
        id: 'pendulum-gantry',
        label: 'Charpy Impact Gantry',
        type: 'static',
        position: new Vec3(0, 3.4, 2.2),
        colliders: [
          {
            id: 'gantry-top',
            shape: createBoxShape(2.2, 0.22, 0.28),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.5,
            restitution: 0.1,
            tag: 'rig',
            color: '#334155',
          },
          {
            id: 'gantry-leg-l',
            shape: createBoxShape(0.18, 1.7, 0.22),
            localPosition: new Vec3(-2.0, -1.7, 0),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.5,
            restitution: 0.1,
            tag: 'rig',
            color: '#1e293b',
          },
          {
            id: 'gantry-leg-r',
            shape: createBoxShape(0.18, 1.7, 0.22),
            localPosition: new Vec3(2.0, -1.7, 0),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.5,
            restitution: 0.1,
            tag: 'rig',
            color: '#1e293b',
          },
        ],
      })
    );

    // Swinging Heavy Steel Impact Hammer
    const hammer = world.addBody(
      new RigidBody({
        id: 'charpy-hammer',
        label: '45kg Impact Pendulum Hammer',
        position: new Vec3(0, 3.4, 2.2),
        angularVelocity: new Vec3(-6.2, 0, 0),
        linearDamping: 0.02,
        angularDamping: 0.04,
        colliders: [
          {
            id: 'hammer-shaft',
            shape: createBoxShape(0.12, 1.25, 0.12),
            localPosition: new Vec3(0, -1.25, 0),
            localOrientation: Quat.identity(),
            mass: 8,
            friction: 0.3,
            restitution: 0.4,
            tag: 'weapon',
            color: '#94a3b8',
          },
          {
            id: 'hammer-head',
            shape: createBoxShape(0.55, 0.42, 0.45),
            localPosition: new Vec3(0, -2.55, 0),
            localOrientation: Quat.identity(),
            mass: 37,
            friction: 0.3,
            restitution: 0.55,
            tag: 'weapon',
            color: '#ef4444',
          },
        ],
      })
    );

    const pendJoint = new RevoluteJoint({
      id: 'joint-charpy-pendulum',
      bodyA: gantry,
      bodyB: hammer,
      localAnchorA: Vec3.zero(),
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitX(),
      localAxisB: Vec3.unitX(),
      enableMotor: false,
      motorSpeed: 0,
      maxMotorTorque: 0,
    });
    world.addJoint(pendJoint);

    // Breakable 3x3 Destructible Armor Wall connected with shearable FixedJoints!
    const wallBlocks: RigidBody[] = [];
    for (let row = 0; row < 3; row++) {
      for (let col = -1; col <= 1; col++) {
        const blk = world.addBody(
          new RigidBody({
            id: `wall-blk-${row}-${col + 1}`,
            label: `Armor Block R${row + 1}C${col + 2}`,
            position: new Vec3(col * 0.76, 0.38 + row * 0.76, 0.45),
            colliders: [
              {
                id: `wb-${row}-${col + 1}`,
                shape: createBoxShape(0.36, 0.36, 0.34),
                localPosition: Vec3.zero(),
                localOrientation: Quat.identity(),
                mass: 4.5,
                friction: 0.65,
                restitution: 0.2,
                tag: 'armor',
                color: (row + col) % 2 === 0 ? '#3b82f6' : '#0284c7',
              },
            ],
          })
        );
        wallBlocks.push(blk);
      }
    }
    // Weld neighbors with Breakable FixedJoints (shear at 24 N*s!)
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const cur = wallBlocks[r * 3 + c];
        if (c < 2) {
          const right = wallBlocks[r * 3 + c + 1];
          world.addJoint(
            new FixedJoint({
              id: `weld-h-${r}-${c}`,
              bodyA: cur,
              bodyB: right,
              localAnchorA: new Vec3(0.38, 0, 0),
              localAnchorB: new Vec3(-0.38, 0, 0),
              breakImpulse: 24,
            })
          );
        }
        if (r < 2) {
          const up = wallBlocks[(r + 1) * 3 + c];
          world.addJoint(
            new FixedJoint({
              id: `weld-v-${r}-${c}`,
              bodyA: cur,
              bodyB: up,
              localAnchorA: new Vec3(0, 0.38, 0),
              localAnchorB: new Vec3(0, -0.38, 0),
              breakImpulse: 24,
            })
          );
        }
      }
    }

    let swingTimer = 0;
    world.addPreStepHook((dt) => {
      if (swingTimer > 0) {
        swingTimer -= dt;
        pendJoint.enableMotor = true;
        pendJoint.motorSpeed = -12;
        pendJoint.maxMotorTorque = 1600;
      } else {
        pendJoint.enableMotor = false;
      }
    });

    runtime.playerBody = hammer;
    runtime.enemyBody = wallBlocks[4];
    runtime.triggerAction = () => {
      swingTimer = 0.25;
    };
    return runtime;
  }

  if (id === 'ring-lab') {
    addArenaFloorAndWalls(world, true);
    world.substeps = 3;
    const GROUP_PLAYER = 0x0002;
    const GROUP_ENEMY = 0x0004;
    const GROUP_ENV = 0x0001;

    const core = world.addBody(
      new RigidBody({
        id: 'ring-core',
        label: '360° Ring Core Chassis',
        position: new Vec3(0, 0.42, 0),
        linearDamping: 0.15,
        angularDamping: 0.4,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'rc-body',
            shape: createCylinderShape(0.85, 0.72, 'y', 12),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 32,
            friction: 0.2,
            restitution: 0.1,
            tag: 'chassis',
            color: '#4c1d95',
          },
        ],
      })
    );

    const ringCols = [];
    const ringR = 1.32;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ringCols.push({
        id: `ring-seg-${i}`,
        shape: createBoxShape(0.55, 0.14, 0.22),
        localPosition: new Vec3(Math.sin(a) * ringR, 0, Math.cos(a) * ringR),
        localOrientation: Quat.fromAxisAngle(Vec3.unitY(), a),
        mass: 2.2,
        friction: 0.22,
        restitution: 0.55,
        tag: 'weapon',
        color: i % 2 === 0 ? '#e879f9' : '#c026d3',
      });
    }
    const ringBody = world.addBody(
      new RigidBody({
        id: 'ring-spinner',
        label: '360° Titanium Ring',
        position: new Vec3(0, 0.45, 0),
        angularVelocity: new Vec3(0, 40, 0),
        inertiaScale: 2.2,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: ringCols,
      })
    );

    const ringJoint = new RevoluteJoint({
      id: 'joint-ring',
      bodyA: core,
      bodyB: ringBody,
      localAnchorA: new Vec3(0, 0.03, 0),
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitY(),
      localAxisB: Vec3.unitY(),
      enableMotor: true,
      motorSpeed: 40,
      maxMotorTorque: 320,
    });
    world.addJoint(ringJoint);

    // 6 surrounding test targets to smash!
    let lastTarget: RigidBody | undefined;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const dist = 3.2;
      lastTarget = world.addBody(
        new RigidBody({
          id: `ring-target-${i}`,
          label: `Test Pillar #${i + 1}`,
          position: new Vec3(Math.sin(a) * dist, 0.55, Math.cos(a) * dist),
          colliders: [
            {
              id: `rt-${i}`,
              shape: createBoxShape(0.38, 0.55, 0.38),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 7,
              friction: 0.55,
              restitution: 0.35,
              tag: 'enemy',
              color: '#f59e0b',
            },
          ],
        })
      );
    }

    const drive = new DifferentialDriveController({
      chassis: core,
      wheelOffsets: [
        { pos: new Vec3(-0.7, -0.36, -0.4), side: 'left' },
        { pos: new Vec3(0.7, -0.36, -0.4), side: 'right' },
        { pos: new Vec3(-0.7, -0.36, 0.4), side: 'left' },
        { pos: new Vec3(0.7, -0.36, 0.4), side: 'right' },
      ],
      maxDriveForce: 260,
      maxSpeed: 10,
      lateralGrip: 5.0,
      groundClearance: 0.22,
    });
    const weapon = new SpinWeaponController({
      chassis: core,
      weaponBody: ringBody,
      joint: ringJoint,
      targetOmega: 40,
      maxTorque: 320,
      gyroCoupling: 0.1,
    });
    world.addPreStepHook((dt) => {
      drive.update(dt);
      weapon.update(dt);
    });

    runtime.playerDrive = drive;
    runtime.playerWeapon = weapon;
    runtime.playerBody = core;
    runtime.enemyBody = lastTarget;
    return runtime;
  }

  if (id === 'sandbox-lab') {
    addArenaFloorAndWalls(world, true);

    // Static Lab Ramp + Crash Barrier + Starter Bowling Pyramid so lab feels immediately alive!
    world.addBody(
      new RigidBody({
        id: 'lab-ramp',
        label: 'Test Calibration Ramp (25°)',
        type: 'static',
        position: new Vec3(-4.2, 0.55, -2.5),
        colliders: [
          {
            id: 'ramp-c',
            shape: createWedgeShape(2.0, 0.55, 2.2),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 0,
            friction: 0.35,
            restitution: 0.15,
            tag: 'rig',
            color: '#475569',
          },
        ],
      })
    );

    // Starter 3-2-1 Steel Block Pyramid at center
    let idx = 0;
    for (let row = 0; row < 3; row++) {
      const count = 3 - row;
      for (let c = 0; c < count; c++) {
        const x = (c - (count - 1) * 0.5) * 0.92;
        const y = 0.44 + row * 0.88;
        world.addBody(
          new RigidBody({
            id: `sb-pyr-${idx++}`,
            label: `Lab Block #${idx}`,
            position: new Vec3(x, y, -1.5),
            colliders: [
              {
                id: `sb-pc-${idx}`,
                shape: createBoxShape(0.42, 0.42, 0.42),
                localPosition: Vec3.zero(),
                localOrientation: Quat.identity(),
                mass: 5,
                friction: 0.6,
                restitution: 0.25,
                tag: 'crate',
                color: row === 2 ? '#f59e0b' : row === 1 ? '#0ea5e9' : '#3b82f6',
              },
            ],
          })
        );
      }
    }

    // Starter test bouncy sphere rolling down the ramp
    const roller = world.addBody(
      new RigidBody({
        id: 'sb-roller',
        label: 'Lab Test Sphere',
        position: new Vec3(-4.2, 2.4, -3.5),
        colliders: [
          {
            id: 'sb-rc',
            shape: createSphereShape(0.48),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 8,
            friction: 0.35,
            restitution: 0.65,
            tag: 'sphere',
            color: '#10b981',
          },
        ],
      })
    );
    runtime.playerBody = roller;
    return runtime;
  }

  if (id === 'stack') {
    addArenaFloorAndWalls(world, true);

    // 5-high box stack
    for (let i = 0; i < 5; i++) {
      world.addBody(
        new RigidBody({
          id: `box-${i}`,
          label: `Steel Crate #${i + 1}`,
          position: new Vec3(-2.5, 0.52 + i * 1.02, 0),
          colliders: [
            {
              id: `box-${i}-c`,
              shape: createBoxShape(0.5, 0.5, 0.5),
              localPosition: Vec3.zero(),
              localOrientation: Quat.identity(),
              mass: 5,
              friction: 0.65,
              restitution: 0.1,
              tag: 'crate',
              color: i % 2 === 0 ? '#3b82f6' : '#0ea5e9',
            },
          ],
        })
      );
    }

    // Bouncing heavy steel sphere + rolling cylinder + wedge drop
    world.addBody(
      new RigidBody({
        id: 'sphere-drop',
        label: 'Heavy Sphere (e=0.75)',
        position: new Vec3(1.5, 4.5, 0),
        linearVelocity: new Vec3(-1.8, 0, 0),
        colliders: [
          {
            id: 'sphere-c',
            shape: createSphereShape(0.65),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 12,
            friction: 0.4,
            restitution: 0.75,
            tag: 'sphere',
            color: '#f59e0b',
          },
        ],
      })
    );

    world.addBody(
      new RigidBody({
        id: 'cyl-drop',
        label: 'Drum Cylinder',
        position: new Vec3(3.5, 2.5, 1.0),
        angularVelocity: new Vec3(0, 0, 6),
        colliders: [
          {
            id: 'cyl-c',
            shape: createCylinderShape(0.6, 0.8, 'x', 12),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 8,
            friction: 0.7,
            restitution: 0.3,
            tag: 'cylinder',
            color: '#10b981',
          },
        ],
      })
    );

    return runtime;
  }

  if (id === 'wedge') {
    addArenaFloorAndWalls(world, true);

    // Player WedgeBot (Compound Body: Chassis + 35-deg Front Wedge!)
    const wedgeBot = world.addBody(
      new RigidBody({
        id: 'player-wedgebot',
        label: 'AR500 WedgeBot',
        position: new Vec3(0, 0.42, 4.5),
        linearVelocity: new Vec3(0, 0, -6.5), // initial charge to demonstrate scoop!
        linearDamping: 0.15,
        angularDamping: 0.4,
        colliders: [
          {
            id: 'chassis',
            shape: createBoxShape(1.1, 0.35, 1.2),
            localPosition: new Vec3(0, 0, 0.2),
            localOrientation: Quat.identity(),
            mass: 28,
            friction: 0.25,
            restitution: 0.1,
            tag: 'chassis',
            color: '#334155',
          },
          {
            id: 'front-wedge',
            shape: createWedgeShape(1.15, 0.36, 0.95),
            localPosition: new Vec3(0, -0.02, -1.95),
            localOrientation: Quat.identity(),
            mass: 12,
            friction: 0.12, // low-friction titanium ramp so opponent slides up cleanly!
            restitution: 0.05,
            tag: 'wedge',
            color: '#f59e0b',
          },
        ],
      })
    );

    // Target Heavy Brick Opponent
    const targetBot = world.addBody(
      new RigidBody({
        id: 'target-brick',
        label: 'Target Brick Bot (22kg)',
        position: new Vec3(0, 0.48, -1.5),
        linearDamping: 0.2,
        angularDamping: 0.3,
        colliders: [
          {
            id: 'brick-body',
            shape: createBoxShape(1.05, 0.45, 1.3),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 22,
            friction: 0.45,
            restitution: 0.1,
            tag: 'enemy',
            color: '#dc2626',
          },
        ],
      })
    );

    const drive = new DifferentialDriveController({
      chassis: wedgeBot,
      wheelOffsets: [
        { pos: new Vec3(-1.1, -0.35, -0.5), side: 'left' },
        { pos: new Vec3(1.1, -0.35, -0.5), side: 'right' },
        { pos: new Vec3(-1.1, -0.35, 0.9), side: 'left' },
        { pos: new Vec3(1.1, -0.35, 0.9), side: 'right' },
      ],
      maxDriveForce: 220,
      maxSpeed: 10,
      lateralGrip: 4.5,
      groundClearance: 0.22,
    });

    world.addPreStepHook((dt) => drive.update(dt));
    runtime.playerDrive = drive;
    runtime.playerBody = wedgeBot;
    runtime.enemyBody = targetBot;
    return runtime;
  }

  if (id === 'spinner' || id === 'arena') {
    addArenaFloorAndWalls(world, true);

    const GROUP_PLAYER = 0x0002;
    const GROUP_ENEMY = 0x0004;
    const GROUP_ENV = 0x0001;

    // Player Horizontal Bar Spinner Bot (Tombstone physics!)
    const playerChassis = world.addBody(
      new RigidBody({
        id: 'player-chassis',
        label: 'Tomb-Breaker Chassis',
        position: new Vec3(0, 0.48, 4.2),
        linearDamping: 0.15,
        angularDamping: 0.45,
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'hull',
            shape: createBoxShape(1.05, 0.35, 1.35),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 32,
            friction: 0.35,
            restitution: 0.15,
            tag: 'chassis',
            color: '#1e293b',
          },
          {
            id: 'spinner-mount',
            shape: createBoxShape(0.35, 0.22, 0.55),
            localPosition: new Vec3(0, 0, -1.65),
            localOrientation: Quat.identity(),
            mass: 4,
            friction: 0.35,
            restitution: 0.2,
            tag: 'chassis',
            color: '#475569',
          },
        ],
      })
    );

    // High-Inertia Horizontal Bar Blade connected via RevoluteJoint
    const spinnerBlade = world.addBody(
      new RigidBody({
        id: 'player-blade',
        label: 'S7 Steel Horizontal Blade (10kg)',
        position: new Vec3(0, 0.52, 2.0),
        angularVelocity: new Vec3(0, 38, 0), // pre-spun to ~360 RPM!
        linearDamping: 0.05,
        angularDamping: 0.02,
        inertiaScale: 1.8, // heavy tip-weighted combat bar
        collisionGroup: GROUP_PLAYER,
        collisionMask: GROUP_ENV | GROUP_ENEMY,
        colliders: [
          {
            id: 'blade-bar',
            shape: createBoxShape(1.55, 0.14, 0.24),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 10,
            friction: 0.25,
            restitution: 0.72, // energetic steel-on-steel elastic transfer!
            tag: 'weapon',
            color: '#ef4444',
          },
        ],
      })
    );

    const bladeJoint = new RevoluteJoint({
      id: 'joint-blade',
      bodyA: playerChassis,
      bodyB: spinnerBlade,
      localAnchorA: new Vec3(0, 0.04, -2.2),
      localAnchorB: Vec3.zero(),
      localAxisA: Vec3.unitY(),
      localAxisB: Vec3.unitY(),
      enableMotor: true,
      motorSpeed: 42,
      maxMotorTorque: 180,
    });
    world.addJoint(bladeJoint);

    // Enemy BattleBot (with detachable side armor plates via Breakable FixedJoints!)
    const enemyChassis = world.addBody(
      new RigidBody({
        id: 'enemy-chassis',
        label: 'Crimson Viper (Enemy)',
        position: new Vec3(0.2, 0.48, -3.5),
        linearDamping: 0.18,
        angularDamping: 0.4,
        collisionGroup: GROUP_ENEMY,
        collisionMask: GROUP_ENV | GROUP_PLAYER,
        colliders: [
          {
            id: 'enemy-hull',
            shape: createBoxShape(1.1, 0.38, 1.35),
            localPosition: Vec3.zero(),
            localOrientation: Quat.identity(),
            mass: 26,
            friction: 0.4,
            restitution: 0.25,
            tag: 'enemy',
            color: '#7f1d1d',
          },
          {
            id: 'enemy-wedge',
            shape: createWedgeShape(1.1, 0.35, 0.7),
            localPosition: new Vec3(0, -0.03, 1.95),
            localOrientation: Quat.fromAxisAngle(Vec3.unitY(), Math.PI),
            mass: 6,
            friction: 0.2,
            restitution: 0.2,
            tag: 'enemy',
            color: '#dc2626',
          },
        ],
      })
    );
    enemyChassis.hp = 500;
    enemyChassis.maxHp = 500;

    // Detachable Left & Right Armor Skirts on Enemy (Breakable FixedJoint!)
    if (id === 'arena') {
      const sides: [string, number][] = [
        ['enemy-armor-l', -1.28],
        ['enemy-armor-r', 1.28],
      ];
      for (const [armorId, xOff] of sides) {
        const armorBody = world.addBody(
          new RigidBody({
            id: armorId,
            label: 'Breakable Titanium Skirt',
            position: new Vec3(0.2 + xOff, 0.48, -3.5),
            collisionGroup: GROUP_ENEMY,
            collisionMask: GROUP_ENV | GROUP_PLAYER,
            colliders: [
              {
                id: `${armorId}-c`,
                shape: createBoxShape(0.14, 0.34, 1.25),
                localPosition: Vec3.zero(),
                localOrientation: Quat.identity(),
                mass: 3.5,
                friction: 0.4,
                restitution: 0.4,
                tag: 'armor',
                color: '#f59e0b',
              },
            ],
          })
        );

        world.addJoint(
          new FixedJoint({
            id: `joint-${armorId}`,
            bodyA: enemyChassis,
            bodyB: armorBody,
            localAnchorA: new Vec3(xOff, 0, 0),
            localAnchorB: Vec3.zero(),
            breakImpulse: 75, // Shears off cleanly when hit by high-speed spinner!
          })
        );
      }
    }

    const playerDrive = new DifferentialDriveController({
      chassis: playerChassis,
      wheelOffsets: [
        { pos: new Vec3(-1.05, -0.35, -0.7), side: 'left' },
        { pos: new Vec3(1.05, -0.35, -0.7), side: 'right' },
        { pos: new Vec3(-1.05, -0.35, 0.8), side: 'left' },
        { pos: new Vec3(1.05, -0.35, 0.8), side: 'right' },
      ],
      maxDriveForce: 260,
      maxSpeed: 11,
      lateralGrip: 4.5,
      groundClearance: 0.25,
    });

    const playerWeapon = new SpinWeaponController({
      chassis: playerChassis,
      weaponBody: spinnerBlade,
      joint: bladeJoint,
      targetOmega: 44,
      maxTorque: 180,
      gyroCoupling: 0.35,
    });

    const enemyDrive = new DifferentialDriveController({
      chassis: enemyChassis,
      wheelOffsets: [
        { pos: new Vec3(-1.05, -0.35, -0.7), side: 'left' },
        { pos: new Vec3(1.05, -0.35, -0.7), side: 'right' },
        { pos: new Vec3(-1.05, -0.35, 0.7), side: 'left' },
        { pos: new Vec3(1.05, -0.35, 0.7), side: 'right' },
      ],
      maxDriveForce: 170,
      maxSpeed: 8,
      lateralGrip: 4.0,
      groundClearance: 0.25,
    });

    world.addPreStepHook((dt) => {
      playerDrive.update(dt);
      playerWeapon.update(dt);

      // Simple physical AI pursuit in Arena mode
      if (id === 'arena' && enemyChassis.hp > 0) {
        const toPlayer = playerChassis.position.sub(enemyChassis.position);
        toPlayer.y = 0;
        const dist = toPlayer.length();
        if (dist > 0.5) {
          toPlayer.normalizeMut();
          const enemyFwd = enemyChassis.orientation.rotateVec3(new Vec3(0, 0, -1));
          const enemyRight = enemyChassis.orientation.rotateVec3(Vec3.unitX());
          const fwdDot = enemyFwd.dot(toPlayer);
          const rightDot = enemyRight.dot(toPlayer);

          // Enemy's wedge is on +Z, so steer +Z toward player (or drive -fwd)
          const throttle = -Math.sign(fwdDot) * 0.55;
          const steer = Math.max(-0.7, Math.min(0.7, -rightDot * 1.4));
          enemyDrive.input.left = Math.max(-1, Math.min(1, throttle + steer));
          enemyDrive.input.right = Math.max(-1, Math.min(1, throttle - steer));
        }
        enemyDrive.update(dt);
      }
    });

    runtime.playerDrive = playerDrive;
    runtime.playerWeapon = playerWeapon;
    runtime.enemyDrive = enemyDrive;
    runtime.playerBody = playerChassis;
    runtime.enemyBody = enemyChassis;
    return runtime;
  }

  // 'gyro' Scenario: Vertical Drum Spinner Gyroscopic Precession & Uppercut
  addArenaFloorAndWalls(world, true);

  const GROUP_PLAYER = 0x0002;
  const GROUP_ENEMY = 0x0004;
  const GROUP_ENV = 0x0001;

  const drumChassis = world.addBody(
    new RigidBody({
      id: 'gyro-chassis',
      label: 'Minotaur DrumBot Chassis',
      position: new Vec3(0, 0.5, 3.5),
      linearDamping: 0.15,
      angularDamping: 0.35,
      collisionGroup: GROUP_PLAYER,
      collisionMask: GROUP_ENV | GROUP_ENEMY,
      colliders: [
        {
          id: 'drum-hull',
          shape: createBoxShape(1.0, 0.36, 1.2),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 26,
          friction: 0.35,
          restitution: 0.15,
          tag: 'chassis',
          color: '#1e3a8a',
        },
      ],
    })
  );

  // Heavy High-RPM Vertical Drum (rotates around X axis -> turning around Y generates massive Roll gyro torque!)
  const drumRotor = world.addBody(
    new RigidBody({
      id: 'gyro-drum',
      label: 'Vertical Drum Rotor (12kg, High Gyro)',
      position: new Vec3(0, 0.52, 1.7),
      angularVelocity: new Vec3(55, 0, 0), // spins upward on front face!
      linearDamping: 0.05,
      angularDamping: 0.01,
      inertiaScale: 3.0, // heavy steel drum for clear gyroscopic precession
      collisionGroup: GROUP_PLAYER,
      collisionMask: GROUP_ENV | GROUP_ENEMY,
      colliders: [
        {
          id: 'drum-cyl',
          shape: createCylinderShape(0.48, 0.78, 'x', 10),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 12,
          friction: 0.65, // high bite for uppercut launch!
          restitution: 0.55,
          tag: 'weapon',
          color: '#eab308',
        },
      ],
    })
  );

  const drumJoint = new RevoluteJoint({
    id: 'joint-drum',
    bodyA: drumChassis,
    bodyB: drumRotor,
    localAnchorA: new Vec3(0, 0.02, -1.8),
    localAnchorB: Vec3.zero(),
    localAxisA: Vec3.unitX(),
    localAxisB: Vec3.unitX(),
    enableMotor: true,
    motorSpeed: 55, // front face moves UP (+Y) for uppercut!
    maxMotorTorque: 220,
  });
  world.addJoint(drumJoint);

  // Target Opponent to uppercut
  const target = world.addBody(
    new RigidBody({
      id: 'gyro-target',
      label: 'Target Bot (Uppercut Dummy)',
      position: new Vec3(0, 0.45, -2.5),
      collisionGroup: GROUP_ENEMY,
      collisionMask: GROUP_ENV | GROUP_PLAYER,
      colliders: [
        {
          id: 'target-c',
          shape: createBoxShape(1.0, 0.42, 1.2),
          localPosition: Vec3.zero(),
          localOrientation: Quat.identity(),
          mass: 20,
          friction: 0.45,
          restitution: 0.25,
          tag: 'enemy',
          color: '#dc2626',
        },
      ],
    })
  );

  const drive = new DifferentialDriveController({
    chassis: drumChassis,
    wheelOffsets: [
      { pos: new Vec3(-1.0, -0.36, -0.6), side: 'left' },
      { pos: new Vec3(1.0, -0.36, -0.6), side: 'right' },
      { pos: new Vec3(-1.0, -0.36, 0.7), side: 'left' },
      { pos: new Vec3(1.0, -0.36, 0.7), side: 'right' },
    ],
    maxDriveForce: 240,
    maxSpeed: 10,
    lateralGrip: 4.5,
    groundClearance: 0.25,
  });

  const weapon = new SpinWeaponController({
    chassis: drumChassis,
    weaponBody: drumRotor,
    joint: drumJoint,
    targetOmega: 55,
    maxTorque: 220,
    gyroCoupling: 1.0, // 100% real gyro precession! Press A/D to see wheel lift!
  });

  world.addPreStepHook((dt) => {
    drive.update(dt);
    weapon.update(dt);
  });

  runtime.playerDrive = drive;
  runtime.playerWeapon = weapon;
  runtime.playerBody = drumChassis;
  runtime.enemyBody = target;
  return runtime;
}
