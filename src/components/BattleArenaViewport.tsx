import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PhysicsWorld, WorldStats } from '../physics/World';
import { Vec3 } from '../physics/math/Vec3';
import { RobotCADBlueprint, StructuralCategory } from '../cad/types';
import {
  buildCADRobotMeshes,
  DetachedDebrisEvent,
  RobotDamageSummary,
} from '../cad/cadMeshBuilder';
import { spawnCADBlueprintArena } from '../cad/cadPhysicsSpawner';
import {
  evaluateCombatImpactDamage,
  evaluateImmobilizationState,
  ImmobilizationState,
  KO_COUNTDOWN_SEC,
} from '../cad/combatDamage';
import { ConvexPolyhedronShape } from '../physics/core/Shape';
import {
  ArenaSnapshotPacket,
  GuestInputPacket,
  MultiplayerRoomClient,
} from '../multiplayer/roomClient';

export interface DetachedLogEntry {
  time: string;
  side: 'player' | 'enemy';
  partName: string;
  category: StructuralCategory;
}

export interface ArenaBattleTelemetry {
  stats: WorldStats;
  playerHp: number;
  playerMaxHp: number;
  enemyHp: number;
  enemyMaxHp: number;
  enemyName: string;
  playerDamage: RobotDamageSummary | null;
  enemyDamage: RobotDamageSummary | null;
  playerImmob: ImmobilizationState | null;
  enemyImmob: ImmobilizationState | null;
  koReason: string;
  detachedLogs: DetachedLogEntry[];
  weaponRpm: number;
  weaponEnergyJ: number;
  playerSpeed: number;
  activeKeys: string[];
  winner: 'none' | 'player' | 'enemy';
  recentImpacts: { time: string; label: string; impulse: number }[];
}

interface BattleArenaViewportProps {
  blueprint: RobotCADBlueprint;
  enemyBlueprint: RobotCADBlueprint | null;
  resetCounter: number;
  showContacts: boolean;
  virtualKeysRef: React.MutableRefObject<Set<string>>;
  weaponTriggerCounter: number;
  onTelemetry: (data: ArenaBattleTelemetry) => void;
  /** 'offline' (default AI), 'host' (60Hz PvP physics host), 'guest' (remote PvP synced client) */
  multiplayerMode?: 'offline' | 'host' | 'guest';
  roomClient?: MultiplayerRoomClient | null;
  matchId?: number;
  remotePlayerName?: string;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

interface FlyingDebrisPiece {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  settled: boolean;
}

function buildGenericBodyMesh(body: import('../physics/core/RigidBody').RigidBody): THREE.Group {
  const grp = new THREE.Group();
  for (const col of body.colliders) {
    let geo: THREE.BufferGeometry;
    if (col.shape.kind === 'sphere') {
      geo = new THREE.SphereGeometry(col.shape.radius, 18, 14);
    } else {
      const poly = col.shape as ConvexPolyhedronShape;
      if (poly.subType === 'box' && poly.meta.hx && poly.meta.hy && poly.meta.hz) {
        geo = new THREE.BoxGeometry(poly.meta.hx * 2, poly.meta.hy * 2, poly.meta.hz * 2);
      } else {
        const pos: number[] = [];
        for (const f of poly.faces) {
          const v0 = poly.vertices[f.indices[0]];
          for (let i = 1; i < f.indices.length - 1; i++) {
            const v1 = poly.vertices[f.indices[i]];
            const v2 = poly.vertices[f.indices[i + 1]];
            pos.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
          }
        }
        geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.computeVertexNormals();
      }
    }

    const mat = new THREE.MeshStandardMaterial({
      color: col.color ?? '#94a3b8',
      metalness: col.tag === 'floor' ? 0.25 : 0.62,
      roughness: col.tag === 'floor' ? 0.78 : 0.3,
    });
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

    const edges = new THREE.EdgesGeometry(geo, 20);
    mesh.add(
      new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: '#0f172a', transparent: true, opacity: 0.45 })
      )
    );
    grp.add(mesh);
  }
  return grp;
}

export const BattleArenaViewport: React.FC<BattleArenaViewportProps> = ({
  blueprint,
  enemyBlueprint,
  resetCounter,
  showContacts,
  virtualKeysRef,
  weaponTriggerCounter,
  onTelemetry,
  multiplayerMode = 'offline',
  roomClient = null,
  matchId = 0,
  remotePlayerName,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const triggerWeaponRef = useRef<() => void>(() => {});
  const showContactsRef = useRef(showContacts);
  showContactsRef.current = showContacts;
  const onTelemetryRef = useRef(onTelemetry);
  onTelemetryRef.current = onTelemetry;
  const roomClientRef = useRef(roomClient);
  roomClientRef.current = roomClient;
  const flushGuestInputRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (weaponTriggerCounter > 0) {
      triggerWeaponRef.current();
    }
  }, [weaponTriggerCounter]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault();
        if (k === ' ') triggerWeaponRef.current();
        keysRef.current.add(k);
        flushGuestInputRef.current();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (keysRef.current.delete(k)) {
        flushGuestInputRef.current();
      }
    };
    const onBlur = () => {
      keysRef.current.clear();
      virtualKeysRef.current.clear();
      flushGuestInputRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [virtualKeysRef]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090f1d');

    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      200
    );
    // Guest spawns at z = -4.5 facing +Z -> put Guest camera behind Guest's robot so W/A/S/D feel natural!
    camera.position.set(0, 9.8, multiplayerMode === 'guest' ? -13.8 : 13.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 4.0;
    controls.maxDistance = 28.0;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.target.set(0, 0.5, 0);

    scene.add(new THREE.AmbientLight('#ffffff', 0.7));
    scene.add(new THREE.HemisphereLight('#ffffff', '#334155', 0.75));
    const dirLight = new THREE.DirectionalLight('#ffffff', 1.6);
    dirLight.position.set(10, 20, 12);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.left = -14;
    dirLight.shadow.camera.right = 14;
    dirLight.shadow.camera.top = 14;
    dirLight.shadow.camera.bottom = -14;
    scene.add(dirLight);

    const grid = new THREE.GridHelper(21, 21, '#334155', '#1e293b');
    grid.position.y = 0.01;
    scene.add(grid);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.6, 4.85, 48),
      new THREE.MeshBasicMaterial({ color: '#dc2626', side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.015;
    scene.add(ring);

    // 1. Spawn BOTH Player CAD Robot AND Rival Enemy CAD Robot into our 3D PhysicsWorld!
    // In 'guest' mode, Host is authoritative for physics; Guest uses world only for static arena geometry.
    const world = new PhysicsWorld();
    const activeEnemyBp = enemyBlueprint ?? blueprint;
    const arena = spawnCADBlueprintArena(
      world,
      multiplayerMode === 'guest' ? activeEnemyBp : blueprint,
      multiplayerMode === 'guest' ? blueprint : activeEnemyBp
    );
    if (multiplayerMode === 'host') {
      arena.setEnemyManualControl(true);
    }

    let guestWeaponTriggerSeq = 0;
    let lastHandledGuestTriggerSeq = 0;
    let remoteGuestLeft = 0;
    let remoteGuestRight = 0;
    let latestSnapshot: ArenaSnapshotPacket | null = null;

    if (multiplayerMode === 'guest') {
      triggerWeaponRef.current = () => {
        guestWeaponTriggerSeq++;
        flushGuestInputRef.current();
      };
    } else {
      triggerWeaponRef.current = arena.triggerWeaponAction;
    }

    if (multiplayerMode === 'host' && roomClientRef.current) {
      roomClientRef.current.setCallbacks({
        onGuestInput: (pkt: GuestInputPacket) => {
          remoteGuestLeft = Math.max(-1, Math.min(1, pkt.left));
          remoteGuestRight = Math.max(-1, Math.min(1, pkt.right));
          if (pkt.weaponTriggerSeq > lastHandledGuestTriggerSeq) {
            lastHandledGuestTriggerSeq = pkt.weaponTriggerSeq;
            arena.triggerEnemyWeaponAction();
          }
        },
      });
    } else if (multiplayerMode === 'guest' && roomClientRef.current) {
      roomClientRef.current.setCallbacks({
        onArenaSnapshot: (snap: ArenaSnapshotPacket) => {
          latestSnapshot = snap;
        },
      });
    }

    // 2. Build Full Multi-Shape 57~66 Part CAD Meshes for BOTH Local Player AND Opponent!
    const builtPlayer = buildCADRobotMeshes(blueprint);
    builtPlayer.root.remove(builtPlayer.chassisGroup);
    builtPlayer.root.remove(builtPlayer.weaponGroup);
    builtPlayer.chassisGroup.position.set(0, 0, 0);
    builtPlayer.weaponGroup.position.set(0, 0, 0);

    const builtEnemy = buildCADRobotMeshes(activeEnemyBp);
    builtEnemy.root.remove(builtEnemy.chassisGroup);
    builtEnemy.root.remove(builtEnemy.weaponGroup);
    builtEnemy.chassisGroup.position.set(0, 0, 0);
    builtEnemy.weaponGroup.position.set(0, 0, 0);

    const bodyMeshes = new Map<string, THREE.Group>();
    for (const body of world.bodies) {
      let grp: THREE.Group;
      if (body.id === 'player-chassis') {
        grp = multiplayerMode === 'guest' ? builtEnemy.chassisGroup : builtPlayer.chassisGroup;
      } else if (body.id === 'player-weapon') {
        grp = multiplayerMode === 'guest' ? builtEnemy.weaponGroup : builtPlayer.weaponGroup;
      } else if (body.id === 'enemy-chassis') {
        grp = multiplayerMode === 'guest' ? builtPlayer.chassisGroup : builtEnemy.chassisGroup;
      } else if (body.id === 'enemy-weapon') {
        grp = multiplayerMode === 'guest' ? builtPlayer.weaponGroup : builtEnemy.weaponGroup;
      } else {
        grp = buildGenericBodyMesh(body);
      }
      scene.add(grp);
      bodyMeshes.set(body.id, grp);
    }

    // Position meshes immediately at initial spawn poses so frame 0 looks crisp
    for (const body of world.bodies) {
      const grp = bodyMeshes.get(body.id);
      if (!grp) continue;
      grp.position.set(body.position.x, body.position.y, body.position.z);
      grp.quaternion.set(
        body.orientation.x,
        body.orientation.y,
        body.orientation.z,
        body.orientation.w
      );
    }

    // Center initial camera target directly on the local player's robot (free 360° orbit around robot!)
    const initRobotPos = builtPlayer.chassisGroup.position;
    controls.target.set(
      initRobotPos.x,
      Math.max(0.35, initRobotPos.y + 0.15),
      initRobotPos.z
    );
    camera.position.set(
      controls.target.x,
      controls.target.y + 7.4,
      controls.target.z + (multiplayerMode === 'guest' ? -10.8 : 10.8)
    );
    controls.update();
    const desiredCamTarget = new THREE.Vector3();
    const camTargetDelta = new THREE.Vector3();

    // 3. Flying Detached 3D Debris System + Physical Sparks + Contact Debug Layer
    const debrisGroup = new THREE.Group();
    scene.add(debrisGroup);
    const debrisPieces: FlyingDebrisPiece[] = [];
    const detachedLogs: DetachedLogEntry[] = [];

    const spawnDetachedDebris = (events: DetachedDebrisEvent[], side: 'player' | 'enemy') => {
      const now = new Date();
      const ts = `${now.getMinutes().toString().padStart(2, '0')}:${now
        .getSeconds()
        .toString()
        .padStart(2, '0')}`;

      for (const ev of events) {
        ev.mesh.position.copy(ev.worldPos);
        ev.mesh.quaternion.copy(ev.worldQuat);
        debrisGroup.add(ev.mesh);
        debrisPieces.push({
          mesh: ev.mesh,
          vel: ev.linearVel,
          angVel: ev.angularVel,
          settled: false,
        });
        detachedLogs.unshift({
          time: ts,
          side,
          partName: ev.partName,
          category: ev.category,
        });
        if (detachedLogs.length > 10) detachedLogs.pop();
      }
    };

    const sparkGroup = new THREE.Group();
    scene.add(sparkGroup);
    const sparks: SparkParticle[] = [];
    const sparkGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const sparkMatA = new THREE.MeshBasicMaterial({ color: '#fde047' });
    const sparkMatB = new THREE.MeshBasicMaterial({ color: '#f97316' });

    const debugGroup = new THREE.Group();
    scene.add(debugGroup);
    const contactGeo = new THREE.SphereGeometry(0.06, 8, 8);
    const contactMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });
    const normalMat = new THREE.LineBasicMaterial({ color: '#facc15' });

    const recentImpacts: { time: string; label: string; impulse: number }[] = [];
    let matchWinner: 'none' | 'player' | 'enemy' = 'none';
    let koReason = '';
    let playerWeaponDisabled = false;
    let enemyWeaponDisabled = false;
    let playerImmob: ImmobilizationState = {
      immobilized: false,
      reason: 'none',
      reasonLabel: '정상 기동 중',
      timerSec: 0,
      countdownRemainingSec: KO_COUNTDOWN_SEC,
      isKO: false,
    };
    let enemyImmob: ImmobilizationState = {
      immobilized: false,
      reason: 'none',
      reasonLabel: '정상 기동 중',
      timerSec: 0,
      countdownRemainingSec: KO_COUNTDOWN_SEC,
      isKO: false,
    };

    const getRelWeaponSpinSpeed = (
      weaponBody: import('../physics/core/RigidBody').RigidBody,
      chassisBody: import('../physics/core/RigidBody').RigidBody,
      joint: import('../physics/solver/Joints').RevoluteJoint
    ): number => {
      if (joint.broken) return 0;
      const axisWorld = chassisBody.orientation.rotateVec3(joint.localAxisA).normalize();
      return Math.abs(
        weaponBody.angularVelocity.sub(chassisBody.angularVelocity).dot(axisWorld)
      );
    };

    const disableDestroyedWeaponPhysics = (side: 'player' | 'enemy') => {
      if (side === 'player' && !playerWeaponDisabled) {
        playerWeaponDisabled = true;
        // CRITICAL: Immediately disable weapon collider, motor, and joint -> ZERO invisible ghost blade hits!
        arena.playerWeaponBody.collisionMask = 0;
        arena.playerWeaponBody.collisionGroup = 0;
        arena.playerWeaponBody.angularVelocity.set(0, 0, 0);
        arena.playerWeaponJoint.enableMotor = false;
        arena.playerWeaponJoint.broken = true;
        if (arena.playerSpinner) arena.playerSpinner.active = false;
        const leftover = builtPlayer.purgeDestroyedWeaponParts(
          new THREE.Vector3(
            arena.playerChassis.linearVelocity.x,
            arena.playerChassis.linearVelocity.y,
            arena.playerChassis.linearVelocity.z
          )
        );
        if (leftover.length > 0) spawnDetachedDebris(leftover, 'player');
      } else if (side === 'enemy' && !enemyWeaponDisabled) {
        enemyWeaponDisabled = true;
        arena.enemyWeaponBody.collisionMask = 0;
        arena.enemyWeaponBody.collisionGroup = 0;
        arena.enemyWeaponBody.angularVelocity.set(0, 0, 0);
        arena.enemyWeaponJoint.enableMotor = false;
        arena.enemyWeaponJoint.broken = true;
        if (arena.enemySpinner) arena.enemySpinner.active = false;
        const leftover = builtEnemy.purgeDestroyedWeaponParts(
          new THREE.Vector3(
            arena.enemyChassis.linearVelocity.x,
            arena.enemyChassis.linearVelocity.y,
            arena.enemyChassis.linearVelocity.z
          )
        );
        if (leftover.length > 0) spawnDetachedDebris(leftover, 'enemy');
      }
    };

    world.onImpacts((events) => {
      for (const ev of events) {
        const tagA = ev.colliderA.tag ?? '';
        const tagB = ev.colliderB.tag ?? '';

        const pSpinSpeed = getRelWeaponSpinSpeed(
          arena.playerWeaponBody,
          arena.playerChassis,
          arena.playerWeaponJoint
        );
        const eSpinSpeed = getRelWeaponSpinSpeed(
          arena.enemyWeaponBody,
          arena.enemyChassis,
          arena.enemyWeaponJoint
        );

        // Strictly gate damage:
        // - Flipper deals 0 direct damage (causes fall/landing shock on suspension!)
        // - Spinning blades/drums/saws/rings ONLY deal damage when spinning fast (>= 12 rad/s) & intact!
        // - High-speed rams (>= 5.5 m/s) & floor/wall landing crashes (>= 4.2 m/s) deal kinetic/suspension shock!
        const combatEval = evaluateCombatImpactDamage({
          tagA,
          tagB,
          normalImpulse: ev.normalImpulse,
          impactSpeed: ev.impactSpeed,
          playerLinearSpeed: arena.playerChassis.linearVelocity.length(),
          enemyLinearSpeed: arena.enemyChassis.linearVelocity.length(),
          playerWeaponType: blueprint.weaponType,
          enemyWeaponType: activeEnemyBp.weaponType,
          playerWeaponSpinSpeed: pSpinSpeed,
          enemyWeaponSpinSpeed: eSpinSpeed,
          playerWeaponOperational: !playerWeaponDisabled,
          enemyWeaponOperational: !enemyWeaponDisabled,
        });

        if (combatEval.reason === 'none') continue;

        // Visual metallic sparks ONLY on real weapon hits, high-speed slams, or heavy landing shocks
        const count = Math.min(14, Math.max(4, Math.floor(ev.normalImpulse / 8)));
        for (let i = 0; i < count; i++) {
          const m = new THREE.Mesh(sparkGeo, i % 2 === 0 ? sparkMatA : sparkMatB);
          m.position.set(ev.point.x, ev.point.y, ev.point.z);
          sparkGroup.add(m);
          sparks.push({
            mesh: m,
            vel: new THREE.Vector3(
              (Math.random() - 0.5) * 10 + ev.normal.x * 3,
              Math.random() * 7 + 2,
              (Math.random() - 0.5) * 10 + ev.normal.z * 3
            ),
            life: 0.35 + Math.random() * 0.25,
          });
        }

        const hitPos3 = new THREE.Vector3(ev.point.x, ev.point.y, ev.point.z);
        const hitNorm3 = new THREE.Vector3(ev.normal.x, ev.normal.y, ev.normal.z);

        if (matchWinner === 'none') {
          if (combatEval.enemyLandingShockImpulse > 0) {
            const enemySuspDetached = builtEnemy.applySuspensionLandingShock({
              hitWorldPos: hitPos3,
              impulse: combatEval.enemyLandingShockImpulse,
              bodyLinearVel: new THREE.Vector3(
                arena.enemyChassis.linearVelocity.x,
                arena.enemyChassis.linearVelocity.y,
                arena.enemyChassis.linearVelocity.z
              ),
            });
            if (enemySuspDetached.length > 0) {
              spawnDetachedDebris(enemySuspDetached, 'enemy');
            }
          }

          if (combatEval.playerLandingShockImpulse > 0) {
            const playerSuspDetached = builtPlayer.applySuspensionLandingShock({
              hitWorldPos: hitPos3,
              impulse: combatEval.playerLandingShockImpulse,
              bodyLinearVel: new THREE.Vector3(
                arena.playerChassis.linearVelocity.x,
                arena.playerChassis.linearVelocity.y,
                arena.playerChassis.linearVelocity.z
              ),
            });
            if (playerSuspDetached.length > 0) {
              spawnDetachedDebris(playerSuspDetached, 'player');
            }
          }

          if (combatEval.enemyDamageImpulse > 0) {
            const enemyDetached = builtEnemy.applyLocalizedImpact({
              hitWorldPos: hitPos3,
              hitNormalWorld: hitNorm3,
              impulse: combatEval.enemyDamageImpulse,
              bodyLinearVel: new THREE.Vector3(
                arena.enemyChassis.linearVelocity.x,
                arena.enemyChassis.linearVelocity.y,
                arena.enemyChassis.linearVelocity.z
              ),
            });
            if (enemyDetached.length > 0) {
              spawnDetachedDebris(enemyDetached, 'enemy');
            }
          }

          if (combatEval.playerDamageImpulse > 0) {
            const playerDetached = builtPlayer.applyLocalizedImpact({
              hitWorldPos: hitPos3,
              hitNormalWorld: hitNorm3.clone().negate(),
              impulse: combatEval.playerDamageImpulse,
              bodyLinearVel: new THREE.Vector3(
                arena.playerChassis.linearVelocity.x,
                arena.playerChassis.linearVelocity.y,
                arena.playerChassis.linearVelocity.z
              ),
            });
            if (playerDetached.length > 0) {
              spawnDetachedDebris(playerDetached, 'player');
            }
          }

          // Sync per-wheel intact flags, core power & DESTROYED WEAPON COLLIDER SHUTDOWN!
          const pSum = builtPlayer.getDamageSummary();
          const eSum = builtEnemy.getDamageSummary();

          if (pSum.weaponDestroyed) disableDestroyedWeaponPhysics('player');
          if (eSum.weaponDestroyed) disableDestroyedWeaponPhysics('enemy');

          arena.playerDrive.wheelsIntact = [...pSum.wheelsIntact];
          arena.playerDrive.powerAlive = pSum.byCategory['frame-chassis'].hpPct > 0;
          arena.enemyDrive.wheelsIntact = [...eSum.wheelsIntact];
          arena.enemyDrive.powerAlive = eSum.byCategory['frame-chassis'].hpPct > 0;

          arena.playerChassis.hp = pSum.hpRemaining;
          arena.playerChassis.maxHp = pSum.hpMax;
          arena.enemyChassis.hp = eSum.hpRemaining;
          arena.enemyChassis.maxHp = eSum.hpMax;
        }

        if (ev.normalImpulse > 20) {
          const now = new Date();
          const ts = `${now.getMinutes().toString().padStart(2, '0')}:${now
            .getSeconds()
            .toString()
            .padStart(2, '0')}`;
          const tagLabel =
            combatEval.reason === 'weapon'
              ? '무기'
              : combatEval.reason === 'landing-shock'
              ? '추락충격'
              : '고속충돌';
          recentImpacts.unshift({
            time: ts,
            label: `[${tagLabel}] ${ev.bodyA.label} ↔ ${ev.bodyB.label}`,
            impulse: Math.round(ev.normalImpulse),
          });
          if (recentImpacts.length > 5) recentImpacts.pop();
        }
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const FIXED_DT = 1 / 60;
    let frame = 0;
    let wheelAngleL = 0;
    let wheelAngleR = 0;
    let enemyWheelL = 0;
    let enemyWheelR = 0;
    let snapshotSeq = 0;
    let lastSentGuestKeySig = '';
    const guestMirroredDetachedP1 = new Set<string>();
    const guestMirroredDetachedP2 = new Set<string>();
    const tmpTargetPos = new THREE.Vector3();
    const tmpTargetQuat = new THREE.Quaternion();

    const computeLocalDrive = () => {
      const hasKey = (k: string, alt?: string) =>
        keysRef.current.has(k) ||
        virtualKeysRef.current.has(k) ||
        (alt ? keysRef.current.has(alt) : false);

      let throttle = 0;
      let steer = 0;
      if (matchWinner === 'none') {
        if (hasKey('w', 'arrowup')) throttle += 1;
        if (hasKey('s', 'arrowdown')) throttle -= 1;
        if (hasKey('a', 'arrowleft')) steer -= 1;
        if (hasKey('d', 'arrowright')) steer += 1;
      }
      return {
        left: Math.max(-1, Math.min(1, throttle + steer)),
        right: Math.max(-1, Math.min(1, throttle - steer)),
      };
    };

    // Immediate zero-lag Guest input sender (called from keydown/keyup AND 30Hz heartbeat)
    flushGuestInputRef.current = () => {
      if (multiplayerMode !== 'guest' || !roomClientRef.current) return;
      const { left, right } = computeLocalDrive();
      const mergedKeys = Array.from(
        new Set([...keysRef.current, ...virtualKeysRef.current])
      );
      lastSentGuestKeySig = `${left.toFixed(2)}|${right.toFixed(2)}|${guestWeaponTriggerSeq}`;
      roomClientRef.current.sendGuestInput({
        left,
        right,
        weaponTriggerSeq: guestWeaponTriggerSeq,
        activeKeys: mergedKeys,
      });
    };

    // Reusable 60Hz Authoritative Physics Step + 30Hz PvP Snapshot Broadcaster
    // Driven by an UNTHROTTLED Blob Web Worker in 'host' mode so switching to the Guest tab NEVER freezes Host physics!
    let simTickCount = 0;
    const stepAuthoritativePhysics = (stepDt: number) => {
      const { left: localLeft, right: localRight } = computeLocalDrive();
      arena.playerDrive.input.left = localLeft;
      arena.playerDrive.input.right = localRight;
      if (multiplayerMode === 'host') {
        if (matchWinner === 'none') {
          arena.setEnemyManualInput(remoteGuestLeft, remoteGuestRight);
        } else {
          arena.setEnemyManualInput(0, 0);
        }
      }

      world.step(stepDt);

      // === BATTLEBOTS IMMOBILIZATION COUNT-OUT CHECK (Win when opponent CANNOT MOVE!) ===
      if (matchWinner === 'none') {
        const pSumLive = builtPlayer.getDamageSummary();
        const eSumLive = builtEnemy.getDamageSummary();
        const pUpY = arena.playerChassis.orientation.rotateVec3(Vec3.unitY()).y;
        const eUpY = arena.enemyChassis.orientation.rotateVec3(Vec3.unitY()).y;
        const pHorizSpeed = Math.hypot(
          arena.playerChassis.linearVelocity.x,
          arena.playerChassis.linearVelocity.z
        );
        const eHorizSpeed = Math.hypot(
          arena.enemyChassis.linearVelocity.x,
          arena.enemyChassis.linearVelocity.z
        );

        playerImmob = evaluateImmobilizationState({
          upY: pUpY,
          linearSpeed: pHorizSpeed,
          wheelsIntact: pSumLive.wheelsIntact,
          coreHpPct: pSumLive.byCategory['frame-chassis'].hpPct,
          prevTimerSec: playerImmob.timerSec,
          dt: stepDt,
        });
        enemyImmob = evaluateImmobilizationState({
          upY: eUpY,
          linearSpeed: eHorizSpeed,
          wheelsIntact: eSumLive.wheelsIntact,
          coreHpPct: eSumLive.byCategory['frame-chassis'].hpPct,
          prevTimerSec: enemyImmob.timerSec,
          dt: stepDt,
        });

        if (enemyImmob.isKO) {
          matchWinner = 'player';
          koReason = enemyImmob.reasonLabel;
          arena.setEnemyDisabled(true);
        } else if (playerImmob.isKO) {
          matchWinner = 'enemy';
          koReason = playerImmob.reasonLabel;
          arena.setEnemyDisabled(true);
        }
      }

      // Spin Player 4 wheels & update pistons
      const fwd = arena.playerChassis.orientation.rotateVec3(new Vec3(0, 0, -1));
      const vFwd = arena.playerChassis.linearVelocity.dot(fwd);
      const yaw = arena.playerChassis.angularVelocity.y;
      const halfTrack = blueprint.chassisWidth * 0.55;
      wheelAngleL -= ((vFwd - yaw * halfTrack) / Math.max(0.15, blueprint.wheelRadius)) * stepDt;
      wheelAngleR -= ((vFwd + yaw * halfTrack) / Math.max(0.15, blueprint.wheelRadius)) * stepDt;
      builtPlayer.setWheelAngles(wheelAngleL, wheelAngleR);
      if (blueprint.weaponType === 'pneumatic-flipper') {
        builtPlayer.updateFlipperPistons(Math.max(0, arena.playerWeaponJoint.currentAngle));
      }
      if (builtPlayer.weaponTipRotor && !playerWeaponDisabled) {
        builtPlayer.weaponTipRotor.rotation.x += 0.58;
      }
      builtPlayer.updateFreeformJoints(stepDt, !playerWeaponDisabled, true);

      // Spin Enemy 4 wheels & update enemy pistons
      const eFwd = arena.enemyChassis.orientation.rotateVec3(new Vec3(0, 0, -1));
      const evFwd = arena.enemyChassis.linearVelocity.dot(eFwd);
      const eYaw = arena.enemyChassis.angularVelocity.y;
      const eHalfTrack = activeEnemyBp.chassisWidth * 0.55;
      enemyWheelL -= ((evFwd - eYaw * eHalfTrack) / Math.max(0.15, activeEnemyBp.wheelRadius)) * stepDt;
      enemyWheelR -= ((evFwd + eYaw * eHalfTrack) / Math.max(0.15, activeEnemyBp.wheelRadius)) * stepDt;
      builtEnemy.setWheelAngles(enemyWheelL, enemyWheelR);
      if (activeEnemyBp.weaponType === 'pneumatic-flipper') {
        builtEnemy.updateFlipperPistons(Math.max(0, arena.enemyWeaponJoint.currentAngle));
      }
      if (builtEnemy.weaponTipRotor && !enemyWeaponDisabled) {
        builtEnemy.weaponTipRotor.rotation.x += 0.58;
      }
      builtEnemy.updateFreeformJoints(stepDt, !enemyWeaponDisabled, true);

      // Sync ALL RigidBodies -> Three.js Meshes
      for (const body of world.bodies) {
        const grp = bodyMeshes.get(body.id);
        if (!grp) continue;
        grp.position.set(body.position.x, body.position.y, body.position.z);
        grp.quaternion.set(
          body.orientation.x,
          body.orientation.y,
          body.orientation.z,
          body.orientation.w
        );
      }

      // Broadcast 30Hz authoritative 3D snapshot to PvP Guest (works EVEN when Host tab is in background!)
      simTickCount++;
      if (multiplayerMode === 'host' && roomClientRef.current && simTickCount % 2 === 0) {
        const pDmgNet = builtPlayer.getDamageSummary();
        const eDmgNet = builtEnemy.getDamageSummary();
        snapshotSeq++;
        roomClientRef.current.sendArenaSnapshot({
          seq: snapshotSeq,
          matchId,
          host: {
            pos: [
              arena.playerChassis.position.x,
              arena.playerChassis.position.y,
              arena.playerChassis.position.z,
            ],
            quat: [
              arena.playerChassis.orientation.x,
              arena.playerChassis.orientation.y,
              arena.playerChassis.orientation.z,
              arena.playerChassis.orientation.w,
            ],
            weaponPos: [
              arena.playerWeaponBody.position.x,
              arena.playerWeaponBody.position.y,
              arena.playerWeaponBody.position.z,
            ],
            weaponQuat: [
              arena.playerWeaponBody.orientation.x,
              arena.playerWeaponBody.orientation.y,
              arena.playerWeaponBody.orientation.z,
              arena.playerWeaponBody.orientation.w,
            ],
            wheelL: wheelAngleL,
            wheelR: wheelAngleR,
            weaponAngle: arena.playerWeaponJoint.currentAngle,
            freeformAngles: {},
            detachedIds: builtPlayer.parts.filter((p) => p.detached).map((p) => p.id),
            hp: pDmgNet.hpRemaining,
            maxHp: pDmgNet.hpMax,
            speed: arena.playerChassis.linearVelocity.length(),
            weaponRpm: arena.getWeaponActiveRpm(),
            weaponEnergyJ: arena.getWeaponEnergyJ(),
            damage: pDmgNet,
            immob: playerImmob,
          },
          guest: {
            pos: [
              arena.enemyChassis.position.x,
              arena.enemyChassis.position.y,
              arena.enemyChassis.position.z,
            ],
            quat: [
              arena.enemyChassis.orientation.x,
              arena.enemyChassis.orientation.y,
              arena.enemyChassis.orientation.z,
              arena.enemyChassis.orientation.w,
            ],
            weaponPos: [
              arena.enemyWeaponBody.position.x,
              arena.enemyWeaponBody.position.y,
              arena.enemyWeaponBody.position.z,
            ],
            weaponQuat: [
              arena.enemyWeaponBody.orientation.x,
              arena.enemyWeaponBody.orientation.y,
              arena.enemyWeaponBody.orientation.z,
              arena.enemyWeaponBody.orientation.w,
            ],
            wheelL: enemyWheelL,
            wheelR: enemyWheelR,
            weaponAngle: arena.enemyWeaponJoint.currentAngle,
            freeformAngles: {},
            detachedIds: builtEnemy.parts.filter((p) => p.detached).map((p) => p.id),
            hp: eDmgNet.hpRemaining,
            maxHp: eDmgNet.hpMax,
            speed: arena.enemyChassis.linearVelocity.length(),
            weaponRpm: arena.getEnemyWeaponActiveRpm(),
            weaponEnergyJ: arena.getEnemyWeaponEnergyJ(),
            damage: eDmgNet,
            immob: enemyImmob,
          },
          winner: matchWinner,
          koReason,
          detachedLogs: [...detachedLogs],
          recentImpacts: [...recentImpacts],
        });
      }
    };

    // Unthrottled Web Worker 60Hz ticker for Host PvP mode so background tabs NEVER stall Guest!
    let hostWorker: Worker | null = null;
    let hostWorkerUrl: string | null = null;
    let hostFallbackInterval: number | null = null;
    if (multiplayerMode === 'host') {
      try {
        const blob = new Blob(
          ['setInterval(() => postMessage(1), 16);'],
          { type: 'application/javascript' }
        );
        hostWorkerUrl = URL.createObjectURL(blob);
        hostWorker = new Worker(hostWorkerUrl);
        hostWorker.onmessage = () => {
          stepAuthoritativePhysics(FIXED_DT);
        };
      } catch {
        hostFallbackInterval = window.setInterval(() => {
          stepAuthoritativePhysics(FIXED_DT);
        }, 16);
      }
    }

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const rawDt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (multiplayerMode === 'guest') {
        // === ONLINE 1v1 PvP GUEST CLIENT: Send live controls & smoothly interpolate Host's 30Hz physics snapshot ===
        const { left: localLeft, right: localRight } = computeLocalDrive();
        const mergedKeys = Array.from(
          new Set([...keysRef.current, ...virtualKeysRef.current])
        );
        const keySig = `${localLeft.toFixed(2)}|${localRight.toFixed(2)}|${guestWeaponTriggerSeq}`;
        if (
          roomClientRef.current &&
          (keySig !== lastSentGuestKeySig || frame % 2 === 0)
        ) {
          lastSentGuestKeySig = keySig;
          roomClientRef.current.sendGuestInput({
            left: localLeft,
            right: localRight,
            weaponTriggerSeq: guestWeaponTriggerSeq,
            activeKeys: mergedKeys,
          });
        }

        if (latestSnapshot) {
          const snap = latestSnapshot;
          const mySnap = snap.guest; // Guest's own robot!
          const oppSnap = snap.host; // Host's robot!
          const lerpAlpha = Math.min(1, rawDt * 24);

          // Smoothly apply Guest's own robot pose
          tmpTargetPos.set(mySnap.pos[0], mySnap.pos[1], mySnap.pos[2]);
          tmpTargetQuat.set(mySnap.quat[0], mySnap.quat[1], mySnap.quat[2], mySnap.quat[3]);
          builtPlayer.chassisGroup.position.lerp(tmpTargetPos, lerpAlpha);
          builtPlayer.chassisGroup.quaternion.slerp(tmpTargetQuat, lerpAlpha);

          tmpTargetPos.set(mySnap.weaponPos[0], mySnap.weaponPos[1], mySnap.weaponPos[2]);
          tmpTargetQuat.set(
            mySnap.weaponQuat[0],
            mySnap.weaponQuat[1],
            mySnap.weaponQuat[2],
            mySnap.weaponQuat[3]
          );
          builtPlayer.weaponGroup.position.lerp(tmpTargetPos, lerpAlpha);
          builtPlayer.weaponGroup.quaternion.slerp(tmpTargetQuat, lerpAlpha);
          builtPlayer.setWheelAngles(mySnap.wheelL, mySnap.wheelR);
          if (blueprint.weaponType === 'pneumatic-flipper') {
            builtPlayer.updateFlipperPistons(Math.max(0, mySnap.weaponAngle));
          }
          if (builtPlayer.weaponTipRotor && !(mySnap.damage?.weaponDestroyed ?? false)) {
            builtPlayer.weaponTipRotor.rotation.x += 0.58;
          }
          builtPlayer.updateFreeformJoints(rawDt, !(mySnap.damage?.weaponDestroyed ?? false), true);

          // Smoothly apply Host's robot pose
          tmpTargetPos.set(oppSnap.pos[0], oppSnap.pos[1], oppSnap.pos[2]);
          tmpTargetQuat.set(oppSnap.quat[0], oppSnap.quat[1], oppSnap.quat[2], oppSnap.quat[3]);
          builtEnemy.chassisGroup.position.lerp(tmpTargetPos, lerpAlpha);
          builtEnemy.chassisGroup.quaternion.slerp(tmpTargetQuat, lerpAlpha);

          tmpTargetPos.set(oppSnap.weaponPos[0], oppSnap.weaponPos[1], oppSnap.weaponPos[2]);
          tmpTargetQuat.set(
            oppSnap.weaponQuat[0],
            oppSnap.weaponQuat[1],
            oppSnap.weaponQuat[2],
            oppSnap.weaponQuat[3]
          );
          builtEnemy.weaponGroup.position.lerp(tmpTargetPos, lerpAlpha);
          builtEnemy.weaponGroup.quaternion.slerp(tmpTargetQuat, lerpAlpha);
          builtEnemy.setWheelAngles(oppSnap.wheelL, oppSnap.wheelR);
          if (activeEnemyBp.weaponType === 'pneumatic-flipper') {
            builtEnemy.updateFlipperPistons(Math.max(0, oppSnap.weaponAngle));
          }
          if (builtEnemy.weaponTipRotor && !(oppSnap.damage?.weaponDestroyed ?? false)) {
            builtEnemy.weaponTipRotor.rotation.x += 0.58;
          }
          builtEnemy.updateFreeformJoints(rawDt, !(oppSnap.damage?.weaponDestroyed ?? false), true);

          // Mirror newly detached 3D armor/wheel/weapon debris on Guest with flying pieces + sparks!
          for (const pid of mySnap.detachedIds) {
            if (!guestMirroredDetachedP2.has(pid)) {
              guestMirroredDetachedP2.add(pid);
              const ev = builtPlayer.detachPartById(pid);
              if (ev) {
                spawnDetachedDebris([ev], 'player');
                for (let k = 0; k < 6; k++) {
                  const m = new THREE.Mesh(sparkGeo, k % 2 === 0 ? sparkMatA : sparkMatB);
                  m.position.copy(ev.worldPos);
                  sparkGroup.add(m);
                  sparks.push({
                    mesh: m,
                    vel: new THREE.Vector3((Math.random() - 0.5) * 9, Math.random() * 6 + 2, (Math.random() - 0.5) * 9),
                    life: 0.4,
                  });
                }
              }
            }
          }
          for (const pid of oppSnap.detachedIds) {
            if (!guestMirroredDetachedP1.has(pid)) {
              guestMirroredDetachedP1.add(pid);
              const ev = builtEnemy.detachPartById(pid);
              if (ev) {
                spawnDetachedDebris([ev], 'enemy');
                for (let k = 0; k < 6; k++) {
                  const m = new THREE.Mesh(sparkGeo, k % 2 === 0 ? sparkMatA : sparkMatB);
                  m.position.copy(ev.worldPos);
                  sparkGroup.add(m);
                  sparks.push({
                    mesh: m,
                    vel: new THREE.Vector3((Math.random() - 0.5) * 9, Math.random() * 6 + 2, (Math.random() - 0.5) * 9),
                    life: 0.4,
                  });
                }
              }
            }
          }

          // Flip Host's winner perspective to Guest's local perspective!
          matchWinner =
            snap.winner === 'player'
              ? 'enemy'
              : snap.winner === 'enemy'
              ? 'player'
              : 'none';
          koReason = snap.koReason;
        }
      } else if (multiplayerMode === 'offline') {
        // === OFFLINE MODE: Standard requestAnimationFrame accumulator ===
        accumulator += rawDt;
        let steps = 0;
        while (accumulator >= FIXED_DT && steps < 4) {
          stepAuthoritativePhysics(FIXED_DT);
          accumulator -= FIXED_DT;
          steps++;
        }
      }
      // Note: in 'host' mode, stepAuthoritativePhysics runs at unthrottled 60Hz inside hostWorker!

      // Simulate Detached 3D Debris Physics (gravity + steel floor bounce + wall bounce + tumbling!)
      for (const piece of debrisPieces) {
        if (piece.settled) continue;
        piece.vel.y -= 9.81 * rawDt;
        piece.mesh.position.addScaledVector(piece.vel, rawDt);
        piece.mesh.rotation.x += piece.angVel.x * rawDt;
        piece.mesh.rotation.y += piece.angVel.y * rawDt;
        piece.mesh.rotation.z += piece.angVel.z * rawDt;

        // Steel floor bounce at y = 0.08m
        if (piece.mesh.position.y < 0.08) {
          piece.mesh.position.y = 0.08;
          if (piece.vel.y < -0.5) {
            piece.vel.y = -piece.vel.y * 0.42;
          } else {
            piece.vel.y = 0;
          }
          piece.vel.x *= 0.82;
          piece.vel.z *= 0.82;
          piece.angVel.multiplyScalar(0.78);
          if (piece.vel.lengthSq() < 0.04 && piece.angVel.lengthSq() < 0.06) {
            piece.settled = true;
          }
        }
        // Arena perimeter wall bounce (±10.2m)
        if (Math.abs(piece.mesh.position.x) > 10.2) {
          piece.mesh.position.x = Math.sign(piece.mesh.position.x) * 10.2;
          piece.vel.x = -piece.vel.x * 0.5;
        }
        if (Math.abs(piece.mesh.position.z) > 10.2) {
          piece.mesh.position.z = Math.sign(piece.mesh.position.z) * 10.2;
          piece.vel.z = -piece.vel.z * 0.5;
        }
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
        sp.mesh.scale.setScalar(Math.max(0.1, sp.life * 2.2));
      }

      while (debugGroup.children.length > 0) {
        const ch = debugGroup.children.pop()!;
        if ((ch as THREE.Line).geometry && (ch as THREE.Line).geometry !== contactGeo) {
          (ch as THREE.Line).geometry.dispose();
        }
      }
      if (showContactsRef.current) {
        for (const m of world.lastManifolds) {
          for (const cp of m.points) {
            const dot = new THREE.Mesh(contactGeo, contactMat);
            dot.position.set(cp.position.x, cp.position.y, cp.position.z);
            debugGroup.add(dot);

            const nEnd = cp.position.addScaled(m.normal, 0.5);
            const lGeo = new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(cp.position.x, cp.position.y, cp.position.z),
              new THREE.Vector3(nEnd.x, nEnd.y, nEnd.z),
            ]);
            debugGroup.add(new THREE.Line(lGeo, normalMat));
          }
        }
      }

      // Keep screen center smoothly locked onto the local player's robot
      // (translation-only follow: never forces heading/direction — user can freely orbit 360°!)
      const robotPos = builtPlayer.chassisGroup.position;
      desiredCamTarget.set(
        robotPos.x,
        Math.max(0.3, Math.min(2.8, robotPos.y + 0.15)),
        robotPos.z
      );
      const camFollowAlpha = 1 - Math.exp(-12 * rawDt);
      camTargetDelta.copy(desiredCamTarget).sub(controls.target).multiplyScalar(camFollowAlpha);
      controls.target.add(camTargetDelta);
      camera.position.add(camTargetDelta);

      controls.update();
      renderer.render(scene, camera);

      frame++;
      if (frame % 4 === 0) {
        const mergedKeys = Array.from(
          new Set([...keysRef.current, ...virtualKeysRef.current])
        );
        const oppDisplayName = remotePlayerName
          ? `${remotePlayerName} · ${activeEnemyBp.name}`
          : activeEnemyBp.name;

        if (multiplayerMode === 'guest' && latestSnapshot) {
          const snap = latestSnapshot;
          const flippedLogs: DetachedLogEntry[] = snap.detachedLogs.map((l) => ({
            ...l,
            side: l.side === 'player' ? 'enemy' : 'player',
          }));
          onTelemetryRef.current({
            stats: world.stats,
            playerHp: snap.guest.hp,
            playerMaxHp: snap.guest.maxHp,
            enemyHp: snap.host.hp,
            enemyMaxHp: snap.host.maxHp,
            enemyName: oppDisplayName,
            playerDamage: snap.guest.damage,
            enemyDamage: snap.host.damage,
            playerImmob: snap.guest.immob,
            enemyImmob: snap.host.immob,
            koReason: snap.koReason,
            detachedLogs: flippedLogs,
            weaponRpm: snap.guest.weaponRpm,
            weaponEnergyJ: snap.guest.weaponEnergyJ,
            playerSpeed: snap.guest.speed,
            activeKeys: mergedKeys,
            winner: matchWinner,
            recentImpacts: snap.recentImpacts,
          });
        } else {
          const pDmg = builtPlayer.getDamageSummary();
          const eDmg = builtEnemy.getDamageSummary();

          onTelemetryRef.current({
            stats: world.stats,
            playerHp: pDmg.hpRemaining,
            playerMaxHp: pDmg.hpMax,
            enemyHp: eDmg.hpRemaining,
            enemyMaxHp: eDmg.hpMax,
            enemyName: oppDisplayName,
            playerDamage: pDmg,
            enemyDamage: eDmg,
            playerImmob,
            enemyImmob,
            koReason,
            detachedLogs: [...detachedLogs],
            weaponRpm: arena.getWeaponActiveRpm(),
            weaponEnergyJ: arena.getWeaponEnergyJ(),
            playerSpeed: arena.playerChassis.linearVelocity.length(),
            activeKeys: mergedKeys,
            winner: matchWinner,
            recentImpacts: [...recentImpacts],
          });
        }
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      if (hostWorker) hostWorker.terminate();
      if (hostWorkerUrl) URL.revokeObjectURL(hostWorkerUrl);
      if (hostFallbackInterval !== null) window.clearInterval(hostFallbackInterval);
      flushGuestInputRef.current = () => {};
      resizeObserver.disconnect();
      sparkGeo.dispose();
      sparkMatA.dispose();
      sparkMatB.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      normalMat.dispose();
      ring.geometry.dispose();
      (ring.material as THREE.Material).dispose();
      builtPlayer.dispose();
      builtEnemy.dispose();
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [blueprint, enemyBlueprint, resetCounter, virtualKeysRef, multiplayerMode, matchId, remotePlayerName]);

  return <div ref={mountRef} className="w-full h-full" />;
};
