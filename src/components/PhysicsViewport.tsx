import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PhysicsWorld, WorldStats } from '../physics/World';
import { Vec3 } from '../physics/math/Vec3';
import { ColliderInstance, ConvexPolyhedronShape } from '../physics/core/Shape';
import { ActiveScenarioRuntime, buildScenario, ScenarioId } from '../physics/scenarios';

export interface DebugViewSettings {
  showContacts: boolean;
  showWireframe: boolean;
  showVelocity: boolean;
  timeScale: number;
  paused: boolean;
  velocityIterations: number;
  substeps: number;
}

export interface EngineTelemetry {
  stats: WorldStats;
  weaponRpm: number;
  weaponEnergyJ: number;
  enemyHp: number;
  enemyMaxHp: number;
  playerSpeedMs: number;
  playerRollDeg: number;
  activeKeys: string[];
  recentImpacts: { time: string; label: string; impulse: number }[];
}

interface PhysicsViewportProps {
  scenarioId: ScenarioId;
  resetCounter: number;
  stepOnceCounter: number;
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
    return new THREE.SphereGeometry(shape.radius, 20, 16);
  }

  const poly = shape as ConvexPolyhedronShape;
  if (poly.subType === 'box' && poly.meta.hx && poly.meta.hy && poly.meta.hz) {
    return new THREE.BoxGeometry(poly.meta.hx * 2, poly.meta.hy * 2, poly.meta.hz * 2);
  }

  // Exact BufferGeometry triangulated directly from ConvexPolyhedronShape faces (exact for Wedge & Cylinder!)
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

export const PhysicsViewport: React.FC<PhysicsViewportProps> = ({
  scenarioId,
  resetCounter,
  stepOnceCounter,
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', ' '].includes(k)) {
        if (k === ' ') {
          e.preventDefault();
          if (runtimeRef.current.playerWeapon) {
            runtimeRef.current.playerWeapon.active = !runtimeRef.current.playerWeapon.active;
          }
        }
        keysRef.current.add(k);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Setup Three.js Renderer, Scene, Camera
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#060a12');

    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      200
    );
    camera.position.set(8.5, 7.5, 11.5);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0.5, 0);

    // Lighting
    scene.add(new THREE.AmbientLight('#cbd5e1', 0.65));
    scene.add(new THREE.HemisphereLight('#f8fafc', '#1e293b', 0.55));
    const dirLight = new THREE.DirectionalLight('#ffffff', 1.35);
    dirLight.position.set(10, 18, 12);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.left = -14;
    dirLight.shadow.camera.right = 14;
    dirLight.shadow.camera.top = 14;
    dirLight.shadow.camera.bottom = -14;
    scene.add(dirLight);

    // Arena Grid Overlay
    const grid = new THREE.GridHelper(20, 20, '#334155', '#1e293b');
    grid.position.y = 0.01;
    scene.add(grid);

    // 2. Initialize Pure 3D Physics World & Scenario
    const world = new PhysicsWorld();
    worldRef.current = world;
    const runtime = buildScenario(world, scenarioId);
    runtimeRef.current = runtime;

    // 3. Create Visual Meshes synced 1:1 to RigidBodies & Compound Colliders
    const bodyGroups = new Map<string, THREE.Group>();
    const materialList: THREE.MeshStandardMaterial[] = [];

    for (const body of world.bodies) {
      const grp = new THREE.Group();
      for (const col of body.colliders) {
        const geo = createGeometryFromCollider(col);
        const mat = new THREE.MeshStandardMaterial({
          color: col.color ?? '#94a3b8',
          metalness: col.tag === 'floor' ? 0.25 : 0.65,
          roughness: col.tag === 'floor' ? 0.75 : 0.3,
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

        // Subtle dark edge lines so rotation and wedge slopes are crystal clear
        const edges = new THREE.EdgesGeometry(geo, 18);
        const line = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: '#0f172a', transparent: true, opacity: 0.55 })
        );
        mesh.add(line);

        grp.add(mesh);
      }
      scene.add(grp);
      bodyGroups.set(body.id, grp);
    }

    // 4. Debug Visual Layers (Contacts, Normals, Velocities, Sparks)
    const debugGroup = new THREE.Group();
    scene.add(debugGroup);

    const sparkGroup = new THREE.Group();
    scene.add(sparkGroup);
    const sparks: SparkParticle[] = [];
    const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    const sparkMatA = new THREE.MeshBasicMaterial({ color: '#fde047' });
    const sparkMatB = new THREE.MeshBasicMaterial({ color: '#f97316' });

    const recentImpacts: { time: string; label: string; impulse: number }[] = [];

    // Listen to real physics impact impulses -> spawn physical sparks + apply HP damage!
    world.onImpacts((events) => {
      for (const ev of events) {
        const involvesFloor =
          ev.colliderA.tag === 'floor' || ev.colliderB.tag === 'floor';
        if (involvesFloor && ev.normalImpulse < 60) continue;

        if (ev.normalImpulse > 18) {
          // Spawn real sparks flying outward from exact 3D SAT contact point
          const count = Math.min(12, Math.floor(ev.normalImpulse / 10));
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

          // Apply damage to enemy on high-impulse weapon impact
          const isWeaponHit =
            ev.colliderA.tag === 'weapon' || ev.colliderB.tag === 'weapon';
          if (isWeaponHit && runtime.enemyBody) {
            if (ev.bodyA === runtime.enemyBody || ev.bodyB === runtime.enemyBody) {
              const dmg = Math.round(ev.normalImpulse * 0.65);
              runtime.enemyBody.hp = Math.max(0, runtime.enemyBody.hp - dmg);
            }
          }

          if (ev.normalImpulse > 25) {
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
            if (recentImpacts.length > 6) recentImpacts.pop();
          }
        }
      }
    });

    // Resize handling
    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // 5. Fixed-Timestep Simulation + Render Loop
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const FIXED_DT = 1 / 60;
    let frameCount = 0;

    const contactSphereGeo = new THREE.SphereGeometry(0.06, 8, 8);
    const contactMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });
    const normalMat = new THREE.LineBasicMaterial({ color: '#facc15' });
    const velMat = new THREE.LineBasicMaterial({ color: '#38bdf8' });

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const rawDt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const dbg = debugRef.current;
      world.settings.velocityIterations = dbg.velocityIterations;
      world.substeps = dbg.substeps;

      // Update Drive Input from Keyboard
      if (runtime.playerDrive) {
        const keys = keysRef.current;
        let throttle = 0;
        let steer = 0;
        if (keys.has('w')) throttle += 1;
        if (keys.has('s')) throttle -= 1;
        if (keys.has('a')) steer -= 1;
        if (keys.has('d')) steer += 1;

        runtime.playerDrive.input.left = Math.max(-1, Math.min(1, throttle + steer * 0.9));
        runtime.playerDrive.input.right = Math.max(-1, Math.min(1, throttle - steer * 0.9));
      }

      // Single-step trigger when paused
      const shouldStepOnce = processedStepOnceRef.current !== latestStepOnceRef.current;
      if (shouldStepOnce) {
        processedStepOnceRef.current = latestStepOnceRef.current;
      }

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

      // Sync RigidBody transforms -> Three.js meshes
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
      }

      // Toggle Wireframe mode
      for (const mat of materialList) {
        mat.wireframe = dbg.showWireframe;
      }

      // Update Sparks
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

      // Rebuild Debug Geometry (Contacts / Normals / Velocities)
      while (debugGroup.children.length > 0) {
        const child = debugGroup.children.pop()!;
        if ((child as THREE.Line).geometry && (child as THREE.Line).geometry !== contactSphereGeo) {
          (child as THREE.Line).geometry.dispose();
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
          if (vLen < 0.1) continue;
          const end = b.position.addScaled(b.linearVelocity, 0.35);
          const vGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(b.position.x, b.position.y, b.position.z),
            new THREE.Vector3(end.x, end.y, end.z),
          ]);
          debugGroup.add(new THREE.Line(vGeo, velMat));
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Emit Telemetry at ~15Hz
      frameCount++;
      if (frameCount % 4 === 0) {
        let playerRollDeg = 0;
        let playerSpeedMs = 0;
        if (runtime.playerBody) {
          playerSpeedMs = runtime.playerBody.linearVelocity.length();
          const rightWorld = runtime.playerBody.orientation.rotateVec3(Vec3.unitX());
          playerRollDeg = Math.asin(Math.max(-1, Math.min(1, rightWorld.y))) * (180 / Math.PI);
        }

        onTelemetryRef.current({
          stats: world.stats,
          weaponRpm: runtime.playerWeapon ? runtime.playerWeapon.getRPM() : 0,
          weaponEnergyJ: runtime.playerWeapon ? runtime.playerWeapon.getSpinEnergy() : 0,
          enemyHp: runtime.enemyBody ? runtime.enemyBody.hp : 0,
          enemyMaxHp: runtime.enemyBody ? runtime.enemyBody.maxHp : 500,
          playerSpeedMs,
          playerRollDeg,
          activeKeys: Array.from(keysRef.current),
          recentImpacts: [...recentImpacts],
        });
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, [scenarioId, resetCounter]);

  return <div ref={mountRef} className="w-full h-full" />;
};
