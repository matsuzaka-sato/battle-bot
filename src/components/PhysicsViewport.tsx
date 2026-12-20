import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PhysicsWorld, WorldStats } from '../physics/World';
import { Vec3 } from '../physics/math/Vec3';
import { Quat } from '../physics/math/Quat';
import {
  ColliderInstance,
  ConvexPolyhedronShape,
  createBoxShape,
  createCylinderShape,
  createSphereShape,
} from '../physics/core/Shape';
import { RigidBody } from '../physics/core/RigidBody';
import { FixedJoint } from '../physics/solver/Joints';
import { ActiveScenarioRuntime, buildScenario, ScenarioId } from '../physics/scenarios';

export type LabCommandKind =
  | 'spawn-cube'
  | 'spawn-sphere'
  | 'spawn-cylinder'
  | 'spawn-tower'
  | 'fire-cannon'
  | 'radial-blast'
  | 'trigger-action';

export interface LabCommand {
  seq: number;
  kind: LabCommandKind;
}

export interface DebugViewSettings {
  showContacts: boolean;
  showWireframe: boolean;
  showVelocity: boolean;
  showCom: boolean;
  showTrails: boolean;
  timeScale: number;
  paused: boolean;
  velocityIterations: number;
  substeps: number;
  gravityY: number;
  floorFriction: number;
  globalRestitution: number;
}

export interface EngineTelemetry {
  stats: WorldStats;
  weaponRpm: number;
  weaponEnergyJ: number;
  enemyHp: number;
  enemyMaxHp: number;
  playerSpeedMs: number;
  playerRollDeg: number;
  bodyCount: number;
  brokenJointCount: number;
  peakImpulseNs: number;
  maxSpeedMs: number;
  maxAltitudeM: number;
  keHistory: number[];
  impulseHistory: number[];
  activeKeys: string[];
  recentImpacts: { time: string; label: string; impulse: number }[];
}

interface PhysicsViewportProps {
  scenarioId: ScenarioId;
  resetCounter: number;
  stepOnceCounter: number;
  labCommand?: LabCommand | null;
  debug: DebugViewSettings;
  onTelemetry: (data: EngineTelemetry) => void;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

function createGeometryFromCollider(col: ColliderInstance): THREE.BufferGeometry {
  const shape = col.shape;
  if (shape.kind === 'sphere') {
    return new THREE.SphereGeometry(shape.radius, 22, 18);
  }

  const poly = shape as ConvexPolyhedronShape;
  if (poly.subType === 'box' && poly.meta.hx && poly.meta.hy && poly.meta.hz) {
    return new THREE.BoxGeometry(poly.meta.hx * 2, poly.meta.hy * 2, poly.meta.hz * 2);
  }

  const positions: number[] = [];
  for (const face of poly.faces) {
    const v0 = poly.vertices[face.indices[0]];
    for (let i = 1; i < face.indices.length - 1; i++) {
      const v1 = poly.vertices[face.indices[i]];
      const v2 = poly.vertices[face.indices[i + 1]];
      positions.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildBodyVisualGroup(
  body: RigidBody,
  materialList: THREE.MeshStandardMaterial[],
  wireframe: boolean
): THREE.Group {
  const grp = new THREE.Group();
  for (const col of body.colliders) {
    const geo = createGeometryFromCollider(col);
    const mat = new THREE.MeshStandardMaterial({
      color: col.color ?? '#94a3b8',
      metalness: col.tag === 'floor' ? 0.25 : 0.65,
      roughness: col.tag === 'floor' ? 0.72 : 0.28,
      wireframe,
    });
    materialList.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(col.localPosition.x, col.localPosition.y, col.localPosition.z);
    mesh.quaternion.set(
      col.localOrientation.x,
      col.localOrientation.y,
      col.localOrientation.z,
      col.localOrientation.w
    );
    mesh.castShadow = body.type !== 'static';
    mesh.receiveShadow = true;

    const edges = new THREE.EdgesGeometry(geo, 18);
    const line = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: '#0f172a', transparent: true, opacity: 0.5 })
    );
    mesh.add(line);

    grp.add(mesh);
  }
  grp.position.set(body.position.x, body.position.y, body.position.z);
  grp.quaternion.set(
    body.orientation.x,
    body.orientation.y,
    body.orientation.z,
    body.orientation.w
  );
  return grp;
}

export const PhysicsViewport: React.FC<PhysicsViewportProps> = ({
  scenarioId,
  resetCounter,
  stepOnceCounter,
  labCommand = null,
  debug,
  onTelemetry,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const debugRef = useRef(debug);
  debugRef.current = debug;

  const onTelemetryRef = useRef(onTelemetry);
  onTelemetryRef.current = onTelemetry;

  const worldRef = useRef<PhysicsWorld | null>(null);
  const runtimeRef = useRef<ActiveScenarioRuntime>({});
  const keysRef = useRef<Set<string>>(new Set());
  const latestStepOnceRef = useRef(stepOnceCounter);
  latestStepOnceRef.current = stepOnceCounter;
  const processedStepOnceRef = useRef(stepOnceCounter);

  const latestCmdRef = useRef<LabCommand | null>(labCommand);
  latestCmdRef.current = labCommand;
  const processedCmdSeqRef = useRef<number>(labCommand?.seq ?? 0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (
        [
          'w',
          'a',
          's',
          'd',
          'q',
          'e',
          'shift',
          ' ',
          'arrowup',
          'arrowdown',
          'arrowleft',
          'arrowright',
        ].includes(k)
      ) {
        if (k === ' ' || k.startsWith('arrow')) {
          e.preventDefault();
        }
        if (k === ' ' && !e.repeat) {
          if (runtimeRef.current.triggerAction) {
            runtimeRef.current.triggerAction();
          } else if (runtimeRef.current.playerWeapon) {
            runtimeRef.current.playerWeapon.active = !runtimeRef.current.playerWeapon.active;
          }
        }
        keysRef.current.add(k);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    const onBlur = () => {
      keysRef.current.clear();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Setup High-Tech Robotics Physics Lab Renderer & PBR Environment
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#080d18');

    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      200
    );
    camera.position.set(8.8, 7.6, 11.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0.7, 0);

    // Crisp Laboratory Overhead Studio Lighting
    scene.add(new THREE.AmbientLight('#cbd5e1', 0.6));
    scene.add(new THREE.HemisphereLight('#f8fafc', '#1e293b', 0.65));
    const dirLight = new THREE.DirectionalLight('#ffffff', 1.45);
    dirLight.position.set(10, 20, 12);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.left = -14;
    dirLight.shadow.camera.right = 14;
    dirLight.shadow.camera.top = 14;
    dirLight.shadow.camera.bottom = -14;
    scene.add(dirLight);

    // Laboratory Calibration Grid + Safety Perimeter Zone + Metric Axis Crosshair
    const grid = new THREE.GridHelper(20, 20, '#38bdf8', '#1e293b');
    grid.position.y = 0.012;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    scene.add(grid);

    const centerTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(2.35, 2.48, 48),
      new THREE.MeshBasicMaterial({ color: '#0ea5e9', side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
    );
    centerTargetRing.rotation.x = -Math.PI / 2;
    centerTargetRing.position.y = 0.015;
    scene.add(centerTargetRing);

    const outerHazardRing = new THREE.Mesh(
      new THREE.RingGeometry(6.8, 6.95, 64),
      new THREE.MeshBasicMaterial({ color: '#f59e0b', side: THREE.DoubleSide, transparent: true, opacity: 0.35 })
    );
    outerHazardRing.rotation.x = -Math.PI / 2;
    outerHazardRing.position.y = 0.014;
    scene.add(outerHazardRing);

    const axesHelper = new THREE.AxesHelper(1.6);
    axesHelper.position.set(-8.8, 0.03, 8.8);
    scene.add(axesHelper);

    // 2. Initialize Pure 3D Physics World & Scenario
    const world = new PhysicsWorld();
    worldRef.current = world;
    const runtime = buildScenario(world, scenarioId);
    runtimeRef.current = runtime;

    // 3. Visual Mesh Registry (supports dynamic live spawning!)
    const bodyGroups = new Map<string, THREE.Group>();
    const materialList: THREE.MeshStandardMaterial[] = [];

    const registerBodyMesh = (body: RigidBody) => {
      if (bodyGroups.has(body.id)) return;
      const grp = buildBodyVisualGroup(body, materialList, debugRef.current.showWireframe);
      scene.add(grp);
      bodyGroups.set(body.id, grp);
    };

    for (const body of world.bodies) {
      registerBodyMesh(body);
    }

    // 4. Debug Visual Layers (Contacts, Normals, Velocities, CoM Crosshairs, Motion Trails, Sparks)
    const debugGroup = new THREE.Group();
    scene.add(debugGroup);

    const trailGroup = new THREE.Group();
    scene.add(trailGroup);
    const trailBuffers = new Map<string, THREE.Vector3[]>();

    const sparkGroup = new THREE.Group();
    scene.add(sparkGroup);
    const sparks: SparkParticle[] = [];
    const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    const sparkMatA = new THREE.MeshBasicMaterial({ color: '#fde047' });
    const sparkMatB = new THREE.MeshBasicMaterial({ color: '#f97316' });

    const recentImpacts: { time: string; label: string; impulse: number }[] = [];
    const keHistory: number[] = Array(60).fill(0);
    const impulseHistory: number[] = Array(60).fill(0);
    let peakImpulseNs = 0;
    let frameImpulsePeak = 0;
    let maxSpeedMs = 0;
    let maxAltitudeM = 0;
    let spawnCounter = 0;

    const spawnBurstSparks = (x: number, y: number, z: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(sparkGeo, i % 2 === 0 ? sparkMatA : sparkMatB);
        m.position.set(x, y, z);
        sparkGroup.add(m);
        sparks.push({
          mesh: m,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * 11,
            Math.random() * 7 + 2,
            (Math.random() - 0.5) * 11
          ),
          life: 0.35 + Math.random() * 0.25,
        });
      }
    };

    const executeLabCommand = (kind: LabCommandKind) => {
      const dbg = debugRef.current;
      const rOffX = (Math.random() - 0.5) * 2.2;
      const rOffZ = (Math.random() - 0.5) * 2.2;

      if (kind === 'trigger-action') {
        if (runtime.triggerAction) {
          runtime.triggerAction();
        } else if (runtime.playerWeapon) {
          runtime.playerWeapon.active = !runtime.playerWeapon.active;
        }
        return;
      }

      if (kind === 'spawn-cube') {
        spawnCounter++;
        const b = world.addBody(
          new RigidBody({
            id: `lab-cube-${spawnCounter}`,
            label: `Test Cube #${spawnCounter} (5kg)`,
            position: new Vec3(rOffX, 5.2, rOffZ),
            angularVelocity: new Vec3(Math.random() * 2, Math.random() * 2, Math.random() * 2),
            colliders: [
              {
                id: `lc-${spawnCounter}`,
                shape: createBoxShape(0.45, 0.45, 0.45),
                localPosition: Vec3.zero(),
                localOrientation: Quat.identity(),
                mass: 5,
                friction: 0.6,
                restitution: dbg.globalRestitution,
                tag: 'crate',
                color: '#38bdf8',
              },
            ],
          })
        );
        registerBodyMesh(b);
      } else if (kind === 'spawn-sphere') {
        spawnCounter++;
        const b = world.addBody(
          new RigidBody({
            id: `lab-sphere-${spawnCounter}`,
            label: `Bouncy Ball #${spawnCounter} (8kg)`,
            position: new Vec3(rOffX, 5.8, rOffZ),
            linearVelocity: new Vec3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3),
            colliders: [
              {
                id: `ls-${spawnCounter}`,
                shape: createSphereShape(0.52),
                localPosition: Vec3.zero(),
                localOrientation: Quat.identity(),
                mass: 8,
                friction: 0.35,
                restitution: Math.max(0.75, dbg.globalRestitution),
                tag: 'sphere',
                color: '#f59e0b',
              },
            ],
          })
        );
        registerBodyMesh(b);
      } else if (kind === 'spawn-cylinder') {
        spawnCounter++;
        const b = world.addBody(
          new RigidBody({
            id: `lab-cyl-${spawnCounter}`,
            label: `Steel Drum #${spawnCounter} (9kg)`,
            position: new Vec3(rOffX, 4.8, rOffZ),
            angularVelocity: new Vec3(0, 0, 5),
            colliders: [
              {
                id: `lcyl-${spawnCounter}`,
                shape: createCylinderShape(0.5, 0.85, 'x', 14),
                localPosition: Vec3.zero(),
                localOrientation: Quat.identity(),
                mass: 9,
                friction: 0.65,
                restitution: dbg.globalRestitution,
                tag: 'cylinder',
                color: '#10b981',
              },
            ],
          })
        );
        registerBodyMesh(b);
      } else if (kind === 'spawn-tower') {
        const bx = (Math.random() - 0.5) * 3.6;
        const bz = (Math.random() - 0.5) * 3.6;
        const prevBodies: RigidBody[] = [];
        for (let i = 0; i < 5; i++) {
          spawnCounter++;
          const blk = world.addBody(
            new RigidBody({
              id: `lab-tower-${spawnCounter}`,
              label: `Tower Block #${i + 1}`,
              position: new Vec3(bx, 0.42 + i * 0.84, bz),
              colliders: [
                {
                  id: `lt-${spawnCounter}`,
                  shape: createBoxShape(0.42, 0.41, 0.42),
                  localPosition: Vec3.zero(),
                  localOrientation: Quat.identity(),
                  mass: 4.5,
                  friction: 0.65,
                  restitution: 0.15,
                  tag: 'armor',
                  color: i % 2 === 0 ? '#6366f1' : '#a855f7',
                },
              ],
            })
          );
          registerBodyMesh(blk);
          if (i > 0) {
            world.addJoint(
              new FixedJoint({
                id: `lab-tw-weld-${spawnCounter}`,
                bodyA: prevBodies[i - 1],
                bodyB: blk,
                localAnchorA: new Vec3(0, 0.42, 0),
                localAnchorB: new Vec3(0, -0.42, 0),
                breakImpulse: 22,
              })
            );
          }
          prevBodies.push(blk);
        }
      } else if (kind === 'fire-cannon') {
        spawnCounter++;
        const dir = new THREE.Vector3();
        camera.getWorldDirection(dir).normalize();
        const startPos = camera.position.clone().addScaledVector(dir, 1.8);
        const speed = 22;
        const b = world.addBody(
          new RigidBody({
            id: `lab-cannon-${spawnCounter}`,
            label: `16kg Steel Cannonball #${spawnCounter}`,
            position: new Vec3(startPos.x, Math.max(0.6, startPos.y), startPos.z),
            linearVelocity: new Vec3(dir.x * speed, dir.y * speed + 1.2, dir.z * speed),
            colliders: [
              {
                id: `lcan-${spawnCounter}`,
                shape: createSphereShape(0.42),
                localPosition: Vec3.zero(),
                localOrientation: Quat.identity(),
                mass: 16,
                friction: 0.3,
                restitution: 0.6,
                tag: 'weapon',
                color: '#ef4444',
              },
            ],
          })
        );
        registerBodyMesh(b);
        spawnBurstSparks(startPos.x, Math.max(0.6, startPos.y), startPos.z, 10);
      } else if (kind === 'radial-blast') {
        spawnBurstSparks(0, 0.7, 0, 26);
        for (const b of world.bodies) {
          if (b.type !== 'dynamic') continue;
          const dx = b.position.x;
          const dy = b.position.y + 0.6;
          const dz = b.position.z;
          const dist = Math.max(0.75, Math.hypot(dx, dy, dz));
          const strength = Math.min(260, 420 / dist);
          b.applyImpulse(
            new Vec3((dx / dist) * strength, (0.75 + dy / dist) * strength * 0.85, (dz / dist) * strength),
            b.position
          );
        }
      }
    };

    // Listen to real physics impact impulses -> spawn physical sparks + log peak impulses!
    world.onImpacts((events) => {
      for (const ev of events) {
        if (ev.normalImpulse > frameImpulsePeak) frameImpulsePeak = ev.normalImpulse;
        if (ev.normalImpulse > peakImpulseNs) peakImpulseNs = ev.normalImpulse;

        const involvesFloor =
          ev.colliderA.tag === 'floor' || ev.colliderB.tag === 'floor';
        if (involvesFloor && ev.normalImpulse < 48) continue;

        if (ev.normalImpulse > 16) {
          const count = Math.min(14, Math.floor(ev.normalImpulse / 9));
          for (let i = 0; i < count; i++) {
            const m = new THREE.Mesh(sparkGeo, i % 2 === 0 ? sparkMatA : sparkMatB);
            m.position.set(ev.point.x, ev.point.y, ev.point.z);
            sparkGroup.add(m);
            sparks.push({
              mesh: m,
              vel: new THREE.Vector3(
                (Math.random() - 0.5) * 9 + ev.normal.x * 3,
                Math.random() * 6 + 2,
                (Math.random() - 0.5) * 9 + ev.normal.z * 3
              ),
              life: 0.35 + Math.random() * 0.25,
            });
          }

          const isWeaponHit =
            ev.colliderA.tag === 'weapon' || ev.colliderB.tag === 'weapon';
          if (isWeaponHit && runtime.enemyBody) {
            if (ev.bodyA === runtime.enemyBody || ev.bodyB === runtime.enemyBody) {
              const dmg = Math.round(ev.normalImpulse * 0.65);
              runtime.enemyBody.hp = Math.max(0, runtime.enemyBody.hp - dmg);
            }
          }

          if (ev.normalImpulse > 22) {
            const now = new Date();
            const ts = `${now.getMinutes().toString().padStart(2, '0')}:${now
              .getSeconds()
              .toString()
              .padStart(2, '0')}`;
            recentImpacts.unshift({
              time: ts,
              label: `${ev.bodyA.label} ↔ ${ev.bodyB.label}`,
              impulse: Math.round(ev.normalImpulse),
            });
            if (recentImpacts.length > 8) recentImpacts.pop();
          }
        }
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // 5. Fixed-Timestep Simulation + Lab Instrumentation Loop
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const FIXED_DT = 1 / 60;
    let frameCount = 0;

    const contactSphereGeo = new THREE.SphereGeometry(0.06, 8, 8);
    const comSphereGeo = new THREE.SphereGeometry(0.09, 10, 10);
    const contactMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });
    const normalMat = new THREE.LineBasicMaterial({ color: '#facc15' });
    const velMat = new THREE.LineBasicMaterial({ color: '#38bdf8' });
    const comMat = new THREE.MeshBasicMaterial({ color: '#ec4899' });
    const comPlumbMat = new THREE.LineBasicMaterial({ color: '#f472b6', transparent: true, opacity: 0.75 });
    const trailMat = new THREE.LineBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.85 });

    const camFwd = new THREE.Vector3();
    const camRight = new THREE.Vector3();
    const camMove = new THREE.Vector3();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const rawDt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Smooth Free-Cam Pan / Fly with W/A/S/D (+ Q/E vertical, Shift 2x boost) — works even while paused!
      const keys = keysRef.current;
      let moveF = 0;
      let moveR = 0;
      let moveY = 0;
      if (keys.has('w')) moveF += 1;
      if (keys.has('s')) moveF -= 1;
      if (keys.has('d')) moveR += 1;
      if (keys.has('a')) moveR -= 1;
      if (keys.has('e')) moveY += 1;
      if (keys.has('q')) moveY -= 1;

      if (moveF !== 0 || moveR !== 0 || moveY !== 0) {
        camera.getWorldDirection(camFwd);
        camFwd.y = 0;
        if (camFwd.lengthSq() < 1e-6) {
          camFwd.set(0, 0, -1);
        } else {
          camFwd.normalize();
        }
        camRight.crossVectors(camFwd, THREE.Object3D.DEFAULT_UP).normalize();

        const camDist = camera.position.distanceTo(controls.target);
        const baseSpeed = Math.max(6.5, Math.min(22, camDist * 0.85));
        const speed = baseSpeed * (keys.has('shift') ? 2.0 : 1.0) * rawDt;

        camMove.set(0, 0, 0);
        if (moveF !== 0) camMove.addScaledVector(camFwd, moveF);
        if (moveR !== 0) camMove.addScaledVector(camRight, moveR);
        if (camMove.lengthSq() > 1e-6) camMove.normalize().multiplyScalar(speed);
        if (moveY !== 0) camMove.y = moveY * speed * 0.75;

        // Keep camera & target cleanly above the lab floor
        if (controls.target.y + camMove.y < 0.1) {
          camMove.y = Math.max(0, 0.1 - controls.target.y);
        }
        if (camera.position.y + camMove.y < 0.45) {
          camMove.y = Math.max(0, 0.45 - camera.position.y);
        }

        camera.position.add(camMove);
        controls.target.add(camMove);
      }

      const dbg = debugRef.current;
      world.settings.velocityIterations = dbg.velocityIterations;
      world.substeps = dbg.substeps;
      world.gravity.set(0, dbg.gravityY, 0);

      // Apply live floor friction & dynamic body restitution sliders smoothly
      for (const b of world.bodies) {
        if (b.id === 'arena-floor') {
          for (const col of b.colliders) col.friction = dbg.floorFriction;
        } else if (b.type === 'dynamic' && (b.id.startsWith('lab-') || b.id.startsWith('sb-') || b.id.startsWith('box-'))) {
          for (const col of b.colliders) col.restitution = dbg.globalRestitution;
        }
      }

      // Process live lab spawner / cannon / blast commands
      if (latestCmdRef.current && latestCmdRef.current.seq !== processedCmdSeqRef.current) {
        processedCmdSeqRef.current = latestCmdRef.current.seq;
        executeLabCommand(latestCmdRef.current.kind);
      }

      // Arrow keys drive test robots in scenarios with a differential drive while WASD freely moves the camera!
      if (runtime.playerDrive) {
        let throttle = 0;
        let steer = 0;
        if (keys.has('arrowup')) throttle += 1;
        if (keys.has('arrowdown')) throttle -= 1;
        if (keys.has('arrowleft')) steer -= 1;
        if (keys.has('arrowright')) steer += 1;

        runtime.playerDrive.input.left = Math.max(-1, Math.min(1, throttle + steer * 0.9));
        runtime.playerDrive.input.right = Math.max(-1, Math.min(1, throttle - steer * 0.9));
      }

      const shouldStepOnce = processedStepOnceRef.current !== latestStepOnceRef.current;
      if (shouldStepOnce) {
        processedStepOnceRef.current = latestStepOnceRef.current;
      }

      frameImpulsePeak = 0;
      if (!dbg.paused) {
        accumulator += rawDt * dbg.timeScale;
        let steps = 0;
        while (accumulator >= FIXED_DT && steps < 4) {
          world.step(FIXED_DT);
          accumulator -= FIXED_DT;
          steps++;
        }
      } else if (shouldStepOnce) {
        world.step(FIXED_DT);
      }

      // Sync RigidBodies -> Meshes & track peak telemetry + motion trails
      for (const body of world.bodies) {
        const grp = bodyGroups.get(body.id);
        if (!grp) continue;
        grp.position.set(body.position.x, body.position.y, body.position.z);
        grp.quaternion.set(
          body.orientation.x,
          body.orientation.y,
          body.orientation.z,
          body.orientation.w
        );

        if (body.type === 'dynamic') {
          const spd = body.linearVelocity.length();
          if (spd > maxSpeedMs) maxSpeedMs = spd;
          if (body.position.y > maxAltitudeM) maxAltitudeM = body.position.y;

          if (dbg.showTrails && frameCount % 2 === 0 && spd > 0.25) {
            let pts = trailBuffers.get(body.id);
            if (!pts) {
              pts = [];
              trailBuffers.set(body.id, pts);
            }
            pts.push(new THREE.Vector3(body.position.x, body.position.y, body.position.z));
            if (pts.length > 48) pts.shift();
          }
        }
      }

      for (const mat of materialList) {
        mat.wireframe = dbg.showWireframe;
      }

      // Sparks physics
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life -= rawDt;
        if (sp.life <= 0) {
          sparkGroup.remove(sp.mesh);
          sparks.splice(i, 1);
          continue;
        }
        sp.vel.y -= 18 * rawDt;
        sp.mesh.position.addScaledVector(sp.vel, rawDt);
        const s = Math.max(0.1, sp.life * 2.2);
        sp.mesh.scale.set(s, s, s);
      }

      // Rebuild Debug Geometry (Contacts / Normals / Velocities / CoM Crosshairs)
      while (debugGroup.children.length > 0) {
        const child = debugGroup.children.pop()!;
        const g = (child as THREE.Line).geometry;
        if (g && g !== contactSphereGeo && g !== comSphereGeo) {
          g.dispose();
        }
      }

      if (dbg.showContacts) {
        for (const m of world.lastManifolds) {
          for (const cp of m.points) {
            const dot = new THREE.Mesh(contactSphereGeo, contactMat);
            dot.position.set(cp.position.x, cp.position.y, cp.position.z);
            debugGroup.add(dot);

            const nEnd = cp.position.addScaled(m.normal, 0.55);
            const lineGeo = new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(cp.position.x, cp.position.y, cp.position.z),
              new THREE.Vector3(nEnd.x, nEnd.y, nEnd.z),
            ]);
            debugGroup.add(new THREE.Line(lineGeo, normalMat));
          }
        }
      }

      if (dbg.showVelocity) {
        for (const b of world.bodies) {
          if (b.type !== 'dynamic') continue;
          const vLen = b.linearVelocity.length();
          if (vLen < 0.12) continue;
          const end = b.position.addScaled(b.linearVelocity, 0.35);
          const vGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(b.position.x, b.position.y, b.position.z),
            new THREE.Vector3(end.x, end.y, end.z),
          ]);
          debugGroup.add(new THREE.Line(vGeo, velMat));
        }
      }

      if (dbg.showCom) {
        for (const b of world.bodies) {
          if (b.type !== 'dynamic') continue;
          const marker = new THREE.Mesh(comSphereGeo, comMat);
          marker.position.set(b.position.x, b.position.y, b.position.z);
          debugGroup.add(marker);
          const plumbGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(b.position.x, b.position.y, b.position.z),
            new THREE.Vector3(b.position.x, 0.02, b.position.z),
          ]);
          debugGroup.add(new THREE.Line(plumbGeo, comPlumbMat));
        }
      }

      // Rebuild Motion Trajectory Ribbons when showTrails enabled
      while (trailGroup.children.length > 0) {
        const ch = trailGroup.children.pop() as THREE.Line;
        ch.geometry.dispose();
      }
      if (dbg.showTrails) {
        for (const pts of trailBuffers.values()) {
          if (pts.length < 2) continue;
          const tGeo = new THREE.BufferGeometry().setFromPoints(pts);
          trailGroup.add(new THREE.Line(tGeo, trailMat));
        }
      } else if (trailBuffers.size > 0) {
        trailBuffers.clear();
      }

      controls.update();
      renderer.render(scene, camera);

      frameCount++;
      if (frameCount % 4 === 0) {
        keHistory.push(Math.round(world.stats.totalKineticEnergy));
        if (keHistory.length > 60) keHistory.shift();
        impulseHistory.push(Math.round(frameImpulsePeak));
        if (impulseHistory.length > 60) impulseHistory.shift();

        let playerRollDeg = 0;
        let playerSpeedMs = 0;
        if (runtime.playerBody) {
          playerSpeedMs = runtime.playerBody.linearVelocity.length();
          const rightWorld = runtime.playerBody.orientation.rotateVec3(Vec3.unitX());
          playerRollDeg = Math.asin(Math.max(-1, Math.min(1, rightWorld.y))) * (180 / Math.PI);
        }

        const brokenJointCount = world.joints.filter((j) => j.broken).length;

        onTelemetryRef.current({
          stats: world.stats,
          weaponRpm: runtime.playerWeapon ? runtime.playerWeapon.getRPM() : 0,
          weaponEnergyJ: runtime.playerWeapon ? runtime.playerWeapon.getSpinEnergy() : 0,
          enemyHp: runtime.enemyBody ? runtime.enemyBody.hp : 0,
          enemyMaxHp: runtime.enemyBody ? runtime.enemyBody.maxHp : 500,
          playerSpeedMs,
          playerRollDeg,
          bodyCount: world.bodies.filter((b) => b.type === 'dynamic').length,
          brokenJointCount,
          peakImpulseNs: Math.round(peakImpulseNs),
          maxSpeedMs,
          maxAltitudeM,
          keHistory: [...keHistory],
          impulseHistory: [...impulseHistory],
          activeKeys: Array.from(keysRef.current),
          recentImpacts: [...recentImpacts],
        });
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      contactSphereGeo.dispose();
      comSphereGeo.dispose();
      sparkGeo.dispose();
      contactMat.dispose();
      normalMat.dispose();
      velMat.dispose();
      comMat.dispose();
      comPlumbMat.dispose();
      trailMat.dispose();
      sparkMatA.dispose();
      sparkMatB.dispose();
      envTex.dispose();
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, [scenarioId, resetCounter]);

  return <div ref={mountRef} className="w-full h-full" />;
};
