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
import { buildBattleBoxArena } from './buildBattleBoxArena';
import {
  playHeavyHammerSlam,
  playMetalClang,
  playPartDetach,
  playPneumaticFlip,
  playSawGrind,
  unlockCombatAudio,
} from '../audio/combatAudio';
import {
  evaluateCombatImpactDamage,
  evaluateImmobilizationState,
  evaluateMatchOutcome,
  ImmobilizationState,
  KO_COUNTDOWN_SEC,
  MatchOutcome,
} from '../cad/combatDamage';
import { ConvexPolyhedronShape } from '../physics/core/Shape';
import {
  ArenaCombatPacket,
  ArenaHudPacket,
  ArenaPosePacket,
  ArenaSnapshotPacket,
  CompactRobotPose,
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
  weaponTipRpm?: number;
  weaponTipEnergyJ?: number;
  playerSpeed: number;
  activeKeys: string[];
  winner: MatchOutcome;
  recentImpacts: { time: string; label: string; impulse: number }[];
  /** Smoothed fair input delay applied to Host to match Guest baseline one-way latency (ms) */
  fairDelayMs?: number;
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
        // Ignore OS key-repeat events so holding W or Space never floods WebSocket or toggles spinners!
        if (e.repeat) return;
        if (k === ' ') triggerWeaponRef.current();
        const wasDown = keysRef.current.has(k);
        keysRef.current.add(k);
        if (!wasDown) flushGuestInputRef.current();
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
    controls.enableZoom = true;
    controls.zoomSpeed = 1.2;
    controls.minDistance = 2.5;
    controls.maxDistance = 34.0;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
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

    const battleBox = buildBattleBoxArena();
    scene.add(battleBox.group);
    let impactFlash = 0;
    let camShake = 0;

    // 1. Spawn BOTH Player CAD Robot AND Rival Enemy CAD Robot into our 3D PhysicsWorld!
    // In 'host' mode, Host runs authoritative 60Hz physics.
    // In 'guest' mode, Guest runs local 60Hz Client-Side Prediction (CSP) on its own robot (enemyChassis)
    // and smoothly reconciles against Host's compact authoritative pose stream for 0ms responsive driving!
    const world = new PhysicsWorld();
    const activeEnemyBp = enemyBlueprint ?? blueprint;
    const arena = spawnCADBlueprintArena(
      world,
      multiplayerMode === 'guest' ? activeEnemyBp : blueprint,
      multiplayerMode === 'guest' ? blueprint : activeEnemyBp
    );
    if (multiplayerMode === 'host' || multiplayerMode === 'guest') {
      arena.setEnemyManualControl(true);
    }

    let guestWeaponTriggerSeq = 0;
    let guestInputSeq = 0;
    let lastGuestInputSeq = 0;
    let guestInputDirty = false;
    let lastHandledGuestTriggerSeq = 0;
    let remoteGuestLeft = 0;
    let remoteGuestRight = 0;
    let latestSnapshot: ArenaSnapshotPacket | null = null;
    let latestPose: ArenaPosePacket | null = null;
    let latestPoseSeq = -1;
    let latestPoseRecvMs = 0;
    let latestCombat: ArenaCombatPacket | null = null;
    let latestHud: ArenaHudPacket | null = null;
    let guestReconcilePending: ArenaPosePacket | null = null;
    let guestLocalWeaponDisabled = false;
    let guestLocalActuatorActiveUntil = 0;

    // Spike-resistant fair input delay equalizer on Host:
    // Matches Guest's smoothed baseline one-way latency (capped at 95ms) while ignoring ping spikes!
    let hasGuestPingSample = false;
    let guestBaselineOneWayMs = 0;
    let hostMatchResultReported = false;
    const hostDriveQueue: { executeAt: number; left: number; right: number }[] = [];
    const hostWeaponQueue: number[] = [];
    let lastQueuedHostLeft = 0;
    let lastQueuedHostRight = 0;
    let effectiveHostLeft = 0;
    let effectiveHostRight = 0;

    if (multiplayerMode === 'guest') {
      triggerWeaponRef.current = () => {
        guestWeaponTriggerSeq++;
        flushGuestInputRef.current();
        // Immediate 0ms local weapon actuation prediction on Guest!
        if (!guestLocalWeaponDisabled) {
          arena.triggerEnemyWeaponAction();
          guestLocalActuatorActiveUntil = performance.now() + 420;
        }
      };
    } else if (multiplayerMode === 'host') {
      triggerWeaponRef.current = () => {
        const delay = guestBaselineOneWayMs;
        if (delay >= 8) {
          hostWeaponQueue.push(performance.now() + delay);
        } else {
          arena.triggerWeaponAction();
        }
      };
    } else {
      triggerWeaponRef.current = arena.triggerWeaponAction;
    }

    if (multiplayerMode === 'host' && roomClientRef.current) {
      roomClientRef.current.setCallbacks({
        onGuestInput: (pkt: GuestInputPacket) => {
          remoteGuestLeft = Math.max(-1, Math.min(1, pkt.left));
          remoteGuestRight = Math.max(-1, Math.min(1, pkt.right));
          if (typeof pkt.inputSeq === 'number' && pkt.inputSeq > lastGuestInputSeq) {
            lastGuestInputSeq = pkt.inputSeq;
          }
          if (typeof pkt.pingMs === 'number' && Number.isFinite(pkt.pingMs) && pkt.pingMs > 0) {
            // Compute Guest's baseline one-way delay while strictly filtering out sudden ping spikes!
            const rawOneWay = Math.max(0, Math.min(120, pkt.pingMs * 0.5));
            if (!hasGuestPingSample) {
              guestBaselineOneWayMs = Math.min(95, rawOneWay);
              hasGuestPingSample = true;
            } else {
              const delta = rawOneWay - guestBaselineOneWayMs;
              if (delta > 20) {
                // Spike rejection: never chase sudden latency spikes!
                guestBaselineOneWayMs = Math.min(95, guestBaselineOneWayMs + 2.0);
              } else {
                guestBaselineOneWayMs = Math.max(
                  0,
                  Math.min(95, guestBaselineOneWayMs + delta * 0.08)
                );
              }
            }
          }
          if (pkt.weaponTriggerSeq > lastHandledGuestTriggerSeq) {
            lastHandledGuestTriggerSeq = pkt.weaponTriggerSeq;
            arena.triggerEnemyWeaponAction();
          }
          guestInputDirty = true;
        },
      });
    } else if (multiplayerMode === 'guest' && roomClientRef.current) {
      roomClientRef.current.setCallbacks({
        onArenaPose: (pose: ArenaPosePacket) => {
          if (pose.matchId !== matchId) return;
          if (pose.seq <= latestPoseSeq) return;
          latestPoseSeq = pose.seq;
          latestPose = pose;
          latestPoseRecvMs = performance.now();
          guestReconcilePending = pose;
        },
        onArenaCombat: (combat: ArenaCombatPacket) => {
          if (combat.matchId !== matchId) return;
          latestCombat = combat;
        },
        onArenaHud: (hud: ArenaHudPacket) => {
          if (hud.matchId !== matchId) return;
          latestHud = hud;
        },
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
    let detachmentEventCounter = 0;

    const spawnDetachedDebris = (events: DetachedDebrisEvent[], side: 'player' | 'enemy') => {
      if (events.length > 0) playPartDetach();
      if (events.length > 0) detachmentEventCounter++;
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
    const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    const sparkMatA = new THREE.MeshBasicMaterial({ color: '#fde047' });
    const sparkMatB = new THREE.MeshBasicMaterial({ color: '#f97316' });
    const sparkMatC = new THREE.MeshBasicMaterial({ color: '#ffffff' });

    // Impact Shockwave Rings + Dynamic Impact Flash PointLight
    const shockGroup = new THREE.Group();
    scene.add(shockGroup);
    const shockGeo = new THREE.RingGeometry(0.18, 0.42, 24);
    const shockMat = new THREE.MeshBasicMaterial({
      color: '#fb923c',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const shockwaves: { mesh: THREE.Mesh; life: number; maxLife: number }[] = [];
    const impactLight = new THREE.PointLight('#fb923c', 0, 9.5, 2);
    scene.add(impactLight);
    let camFovKick = 0;
    let hitStopTimer = 0;

    // Progressive HP-Based Smoke System (80% -> 60% -> 40% -> 30% intensifies!)
    const smokeGroup = new THREE.Group();
    scene.add(smokeGroup);
    const smokeGeo = new THREE.SphereGeometry(0.15, 7, 7);
    const smokeMats = [
      new THREE.MeshBasicMaterial({ color: '#94a3b8', transparent: true, opacity: 0.34, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: '#64748b', transparent: true, opacity: 0.5, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: '#334155', transparent: true, opacity: 0.68, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: '#0f172a', transparent: true, opacity: 0.84, depthWrite: false }),
    ];
    const emberMat = new THREE.MeshBasicMaterial({ color: '#f97316', transparent: true, opacity: 0.85, depthWrite: false });
    interface SmokePuff {
      mesh: THREE.Mesh;
      vel: THREE.Vector3;
      life: number;
      maxLife: number;
      baseScale: number;
    }
    const smokePuffs: SmokePuff[] = [];
    let pSmokeCd = 0;
    let eSmokeCd = 0;

    const debugGroup = new THREE.Group();
    scene.add(debugGroup);
    const contactGeo = new THREE.SphereGeometry(0.06, 8, 8);
    const contactMat = new THREE.MeshBasicMaterial({ color: '#22c55e' });
    const normalMat = new THREE.LineBasicMaterial({ color: '#facc15' });

    const recentImpacts: { time: string; label: string; impulse: number }[] = [];
    let matchWinner: MatchOutcome = 'none';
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
      // In Guest mode, Host is 100% authoritative for damage, armor detachment & KO!
      if (multiplayerMode === 'guest') return;
      for (const ev of events) {
        const tagA = ev.colliderA.tag ?? '';
        const tagB = ev.colliderB.tag ?? '';

        const pTipOmega = arena.getWeaponTipOmega();
        const pSpinSpeed =
          pTipOmega > 0
            ? pTipOmega
            : getRelWeaponSpinSpeed(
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
        const pHammerRatio = arena.getOverheadPowerRatio('player');
        const eHammerRatio = arena.getOverheadPowerRatio('enemy');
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
          playerWeaponIsOverheadStrike: arena.isPlayerOverheadStrike,
          enemyWeaponIsOverheadStrike: arena.isEnemyOverheadStrike,
          playerOverheadPowerRatio: pHammerRatio,
          enemyOverheadPowerRatio: eHammerRatio,
        });

        if (combatEval.reason === 'none') continue;
        if (combatEval.reason === 'weapon') {
          if (tagA === 'player-weapon' || tagB === 'player-weapon') {
            arena.absorbCompoundImpact('player', ev.normalImpulse);
          }
          if (tagA === 'enemy-weapon' || tagB === 'enemy-weapon') {
            arena.absorbCompoundImpact('enemy', ev.normalImpulse);
          }
        }

        // Visual metallic sparks ONLY on real weapon hits, high-speed slams, or heavy landing shocks
        const count = Math.min(24, Math.max(6, Math.floor(ev.normalImpulse / 5)));
        for (let i = 0; i < count; i++) {
          const mat = i % 4 === 0 ? sparkMatC : i % 2 === 0 ? sparkMatA : sparkMatB;
          const m = new THREE.Mesh(sparkGeo, mat);
          m.position.set(ev.point.x, ev.point.y, ev.point.z);
          sparkGroup.add(m);
          sparks.push({
            mesh: m,
            vel: new THREE.Vector3(
              (Math.random() - 0.5) * 14 + ev.normal.x * 4,
              Math.random() * 9 + 2.5,
              (Math.random() - 0.5) * 14 + ev.normal.z * 4
            ),
            life: 0.4 + Math.random() * 0.28,
          });
        }

        if (combatEval.reason === 'weapon' || ev.normalImpulse > 28) {
          impactFlash = Math.min(1.0, impactFlash + Math.min(0.95, ev.normalImpulse / 55));
          camShake = Math.min(0.34, camShake + Math.min(0.24, ev.normalImpulse / 165));
          camFovKick = Math.min(3.8, camFovKick + Math.min(2.6, ev.normalImpulse / 28));
          impactLight.position.set(ev.point.x, Math.max(0.35, ev.point.y + 0.25), ev.point.z);
          impactLight.intensity = Math.min(12, 3.5 + ev.normalImpulse * 0.14);

          if (shockwaves.length < 8) {
            const sw = new THREE.Mesh(shockGeo, shockMat);
            sw.position.set(ev.point.x, Math.max(0.05, ev.point.y), ev.point.z);
            sw.rotation.x = -Math.PI / 2;
            shockGroup.add(sw);
            shockwaves.push({ mesh: sw, life: 0.24, maxLife: 0.24 });
          }
          if (multiplayerMode === 'offline' && combatEval.reason === 'weapon' && ev.normalImpulse > 48) {
            hitStopTimer = Math.max(hitStopTimer, 0.038);
          }
        }

        // Realistic Web Audio Combat Sound Effects
        const sndIntensity = Math.min(1.0, Math.max(0.25, ev.normalImpulse / 75));
        if (combatEval.reason === 'weapon') {
          const isPlayerHit = tagA === 'player-weapon' || tagB === 'player-weapon';
          const isEnemyHit = tagA === 'enemy-weapon' || tagB === 'enemy-weapon';
          const activeWt = isPlayerHit ? blueprint.weaponType : activeEnemyBp.weaponType;
          const isHammerHit =
            (isPlayerHit && pHammerRatio >= 0.8) ||
            (isEnemyHit && eHammerRatio >= 0.8);
          const isSawHit =
            activeWt === 'vertical-saw' ||
            activeWt === 'horizontal-spinner' ||
            activeWt === 'vertical-drum' ||
            activeWt === 'fullbody-spinner' ||
            activeWt === 'twin-vertical-disc' ||
            activeWt === 'hammersaw' ||
            activeWt === 'articulated-spinner';
          if (isHammerHit) {
            playHeavyHammerSlam(sndIntensity);
          }
          if (isSawHit) {
            playSawGrind(sndIntensity);
          }
          playMetalClang(sndIntensity * 0.9);
        } else if (ev.normalImpulse >= 18) {
          playMetalClang(sndIntensity * 0.65);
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
    let lastGuestKeepaliveMs = 0;
    let lastCombatDetachCounter = -1;
    let lastCombatWinner: MatchOutcome = 'none';
    let lastCombatWpnMask = 0;
    let lastBroadcastWinner: MatchOutcome = 'none';
    const guestMirroredDetachedP1 = new Set<string>();
    const guestMirroredDetachedP2 = new Set<string>();
    const tmpTargetPos = new THREE.Vector3();
    const tmpTargetQuat = new THREE.Quaternion();
    const tmpDeltaQuat = new THREE.Quaternion();
    const tmpRefQuat = new THREE.Quaternion();
    const tmpHostQuat = new THREE.Quaternion();
    const tmpCurQuat = new THREE.Quaternion();
    const tmpAxis = new THREE.Vector3();

    interface GuestHistorySample {
      ts: number;
      inputSeq: number;
      px: number;
      py: number;
      pz: number;
      qx: number;
      qy: number;
      qz: number;
      qw: number;
      vx: number;
      vy: number;
      vz: number;
    }
    const guestHistory: GuestHistorySample[] = [];
    let guestAccumulator = 0;

    const r3 = (n: number) => Math.round(n * 1000) / 1000;
    const packCompactPose = (
      chassis: import('../physics/core/RigidBody').RigidBody,
      weapon: import('../physics/core/RigidBody').RigidBody,
      wL: number,
      wR: number,
      wA: number
    ): CompactRobotPose => [
      r3(chassis.position.x),
      r3(chassis.position.y),
      r3(chassis.position.z),
      r3(chassis.orientation.x),
      r3(chassis.orientation.y),
      r3(chassis.orientation.z),
      r3(chassis.orientation.w),
      r3(chassis.linearVelocity.x),
      r3(chassis.linearVelocity.y),
      r3(chassis.linearVelocity.z),
      r3(chassis.angularVelocity.x),
      r3(chassis.angularVelocity.y),
      r3(chassis.angularVelocity.z),
      r3(weapon.position.x),
      r3(weapon.position.y),
      r3(weapon.position.z),
      r3(weapon.orientation.x),
      r3(weapon.orientation.y),
      r3(weapon.orientation.z),
      r3(weapon.orientation.w),
      r3(wL),
      r3(wR),
      r3(wA),
    ];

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

    // Immediate zero-lag Guest input sender (fires instantly on key press/release, never floods on idle!)
    flushGuestInputRef.current = () => {
      if (multiplayerMode !== 'guest' || !roomClientRef.current) return;
      const { left, right } = computeLocalDrive();
      const keySig = `${left.toFixed(2)}|${right.toFixed(2)}|${guestWeaponTriggerSeq}`;
      if (keySig === lastSentGuestKeySig) return;
      lastSentGuestKeySig = keySig;
      guestInputSeq++;
      lastGuestKeepaliveMs = performance.now();
      roomClientRef.current.sendGuestInput(
        {
          inputSeq: guestInputSeq,
          left,
          right,
          weaponTriggerSeq: guestWeaponTriggerSeq,
          pingMs: roomClientRef.current.lastPingMs,
        },
        true
      );
    };

    // Reusable 60Hz Authoritative Physics Step + Priority-1 Pose/Combat + Priority-2 Low-Freq Logs
    // Driven by an UNTHROTTLED Blob Web Worker in 'host' mode so switching to the Guest tab NEVER freezes Host physics!
    let simTickCount = 0;
    const stepAuthoritativePhysics = (stepDt: number) => {
      const { left: localLeft, right: localRight } = computeLocalDrive();
      if (multiplayerMode === 'host') {
        const nowMs = performance.now();
        // Queue Host drive changes with spike-filtered fair delay matching Guest's baseline one-way latency!
        if (localLeft !== lastQueuedHostLeft || localRight !== lastQueuedHostRight) {
          lastQueuedHostLeft = localLeft;
          lastQueuedHostRight = localRight;
          const delayMs = guestBaselineOneWayMs >= 8 ? guestBaselineOneWayMs : 0;
          hostDriveQueue.push({
            executeAt: nowMs + delayMs,
            left: localLeft,
            right: localRight,
          });
          if (hostDriveQueue.length > 32) hostDriveQueue.shift();
        }
        while (hostDriveQueue.length > 0 && hostDriveQueue[0].executeAt <= nowMs) {
          const item = hostDriveQueue.shift()!;
          effectiveHostLeft = item.left;
          effectiveHostRight = item.right;
        }
        while (hostWeaponQueue.length > 0 && hostWeaponQueue[0] <= nowMs) {
          hostWeaponQueue.shift();
          arena.triggerWeaponAction();
        }
        arena.playerDrive.input.left = effectiveHostLeft;
        arena.playerDrive.input.right = effectiveHostRight;

        if (matchWinner === 'none') {
          arena.setEnemyManualInput(remoteGuestLeft, remoteGuestRight);
        } else {
          arena.setEnemyManualInput(0, 0);
        }
      } else {
        arena.playerDrive.input.left = localLeft;
        arena.playerDrive.input.right = localRight;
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

        const outcome = evaluateMatchOutcome({
          playerPos: arena.playerChassis.position,
          enemyPos: arena.enemyChassis.position,
          playerWeaponDestroyed: playerWeaponDisabled || pSumLive.weaponDestroyed,
          enemyWeaponDestroyed: enemyWeaponDisabled || eSumLive.weaponDestroyed,
          playerHpPct: Math.max(0, 100 - pSumLive.destructionPct),
          enemyHpPct: Math.max(0, 100 - eSumLive.destructionPct),
          playerHp: pSumLive.hpRemaining,
          enemyHp: eSumLive.hpRemaining,
          playerImmob,
          enemyImmob,
        });

        if (outcome.winner !== 'none') {
          matchWinner = outcome.winner;
          koReason = outcome.koReason;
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
        const tipOmega = arena.getWeaponTipOmega();
        builtPlayer.weaponTipRotor.rotation.x += tipOmega > 0 ? tipOmega * stepDt : 0.58;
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

      // === PRIORITY-1 REALTIME POSE & LOCALIZED DAMAGE/DETACHMENT vs PRIORITY-2 DEFERRED LOGS ===
      simTickCount++;
      if (multiplayerMode === 'host' && roomClientRef.current) {
        // Priority 1A: Ultra-compact 30Hz Pose Packet (+ immediate turnaround on Guest input)
        if (simTickCount % 2 === 0 || guestInputDirty) {
          guestInputDirty = false;
          snapshotSeq++;
          roomClientRef.current.sendArenaPose({
            seq: snapshotSeq,
            matchId,
            ackInputSeq: lastGuestInputSeq,
            h: packCompactPose(
              arena.playerChassis,
              arena.playerWeaponBody,
              wheelAngleL,
              wheelAngleR,
              arena.playerWeaponJoint.currentAngle
            ),
            g: packCompactPose(
              arena.enemyChassis,
              arena.enemyWeaponBody,
              enemyWheelL,
              enemyWheelR,
              arena.enemyWeaponJoint.currentAngle
            ),
          });
        }

        // Priority 1B: Instant ultra-lean combat damage/detachment/winner packet (ZERO heavy log strings!)
        const wpnMask = (playerWeaponDisabled ? 1 : 0) | (enemyWeaponDisabled ? 2 : 0);
        const combatUrgent =
          detachmentEventCounter !== lastCombatDetachCounter ||
          matchWinner !== lastCombatWinner ||
          wpnMask !== lastCombatWpnMask;
        if (combatUrgent) {
          lastCombatDetachCounter = detachmentEventCounter;
          lastCombatWinner = matchWinner;
          lastCombatWpnMask = wpnMask;
          roomClientRef.current.sendArenaCombat({
            matchId,
            hDet: builtPlayer.parts.filter((p) => p.detached).map((p) => p.id),
            gDet: builtEnemy.parts.filter((p) => p.detached).map((p) => p.id),
            hHp: Math.round(arena.playerChassis.hp),
            hMaxHp: Math.round(arena.playerChassis.maxHp),
            gHp: Math.round(arena.enemyChassis.hp),
            gMaxHp: Math.round(arena.enemyChassis.maxHp),
            hWpnDead: playerWeaponDisabled,
            gWpnDead: enemyWeaponDisabled,
            winner: matchWinner,
            koReason,
          });
        }

        // Record online victory on server once per match!
        if (!hostMatchResultReported && (matchWinner === 'player' || matchWinner === 'enemy')) {
          hostMatchResultReported = true;
          roomClientRef.current.sendMatchResult(
            matchId,
            matchWinner === 'player' ? 'host' : 'guest'
          );
        }

        // Priority 2: Deferred low-frequency (~2Hz = every 500ms) detailed HUD & combat logs
        // Drops gracefully if socket buffer has backlog so logs NEVER delay steering or weapon hits!
        const hudFinal = matchWinner !== lastBroadcastWinner;
        if (simTickCount % 30 === 0 || hudFinal) {
          lastBroadcastWinner = matchWinner;
          const pDmgNet = builtPlayer.getDamageSummary();
          const eDmgNet = builtEnemy.getDamageSummary();
          roomClientRef.current.sendArenaHud({
            matchId,
            host: {
              detachedIds: builtPlayer.parts.filter((p) => p.detached).map((p) => p.id),
              hp: pDmgNet.hpRemaining,
              maxHp: pDmgNet.hpMax,
              speed: r3(arena.playerChassis.linearVelocity.length()),
              weaponRpm: Math.round(arena.getWeaponActiveRpm()),
              weaponEnergyJ: Math.round(arena.getWeaponEnergyJ()),
              weaponTipRpm: arena.getWeaponTipRpm(),
              weaponTipEnergyJ: arena.getWeaponTipEnergyJ(),
              damage: pDmgNet,
              immob: playerImmob,
            },
            guest: {
              detachedIds: builtEnemy.parts.filter((p) => p.detached).map((p) => p.id),
              hp: eDmgNet.hpRemaining,
              maxHp: eDmgNet.hpMax,
              speed: r3(arena.enemyChassis.linearVelocity.length()),
              weaponRpm: Math.round(arena.getEnemyWeaponActiveRpm()),
              weaponEnergyJ: Math.round(arena.getEnemyWeaponEnergyJ()),
              weaponTipRpm: arena.getEnemyWeaponTipRpm(),
              weaponTipEnergyJ: arena.getEnemyWeaponTipEnergyJ(),
              damage: eDmgNet,
              immob: enemyImmob,
            },
            winner: matchWinner,
            koReason,
            detachedLogs: [...detachedLogs],
            recentImpacts: [...recentImpacts],
          });
        }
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
        // === ONLINE 1v1 PvP GUEST CLIENT: 0ms Client-Side Prediction (CSP) + Historical Reconciliation ===
        const { left: localLeft, right: localRight } = computeLocalDrive();
        const keySig = `${localLeft.toFixed(2)}|${localRight.toFixed(2)}|${guestWeaponTriggerSeq}`;
        const isMovingInput = Math.abs(localLeft) > 0.01 || Math.abs(localRight) > 0.01;
        const keepaliveIntervalMs = isMovingInput ? 100 : 400;

        if (roomClientRef.current) {
          if (keySig !== lastSentGuestKeySig) {
            lastSentGuestKeySig = keySig;
            guestInputSeq++;
            lastGuestKeepaliveMs = now;
            roomClientRef.current.sendGuestInput(
              {
                inputSeq: guestInputSeq,
                left: localLeft,
                right: localRight,
                weaponTriggerSeq: guestWeaponTriggerSeq,
                pingMs: roomClientRef.current.lastPingMs,
              },
              true
            );
          } else if (now - lastGuestKeepaliveMs >= keepaliveIntervalMs) {
            lastGuestKeepaliveMs = now;
            roomClientRef.current.sendGuestInput(
              {
                inputSeq: guestInputSeq,
                left: localLeft,
                right: localRight,
                weaponTriggerSeq: guestWeaponTriggerSeq,
                pingMs: roomClientRef.current.lastPingMs,
              },
              false
            );
          }
        }

        // 1A. Priority-1 Combat/Detachment/Outcome updates (instant localized part break-off without waiting for logs!)
        const mirrorDetachedList = (ids: string[], target: 'player' | 'enemy') => {
          const seen = target === 'player' ? guestMirroredDetachedP2 : guestMirroredDetachedP1;
          const mesh = target === 'player' ? builtPlayer : builtEnemy;
          for (const pid of ids) {
            if (!seen.has(pid)) {
              seen.add(pid);
              const ev = mesh.detachPartById(pid);
              if (ev) {
                spawnDetachedDebris([ev], target);
                for (let k = 0; k < 6; k++) {
                  const m = new THREE.Mesh(sparkGeo, k % 2 === 0 ? sparkMatA : sparkMatB);
                  m.position.copy(ev.worldPos);
                  sparkGroup.add(m);
                  sparks.push({
                    mesh: m,
                    vel: new THREE.Vector3(
                      (Math.random() - 0.5) * 9,
                      Math.random() * 6 + 2,
                      (Math.random() - 0.5) * 9
                    ),
                    life: 0.4,
                  });
                }
              }
            }
          }
        };

        if (latestCombat) {
          mirrorDetachedList(latestCombat.gDet, 'player');
          mirrorDetachedList(latestCombat.hDet, 'enemy');
          if (latestCombat.gWpnDead && !guestLocalWeaponDisabled) {
            guestLocalWeaponDisabled = true;
            disableDestroyedWeaponPhysics('enemy');
          }
          if (latestCombat.winner !== 'none') {
            matchWinner =
              latestCombat.winner === 'player'
                ? 'enemy'
                : latestCombat.winner === 'enemy'
                ? 'player'
                : 'draw';
            koReason = latestCombat.koReason;
          }
        }

        // 1B. Priority-2 Deferred HUD/Damage/Logs updates (2Hz — OK if delayed!)
        const activeHud = latestHud;
        if (activeHud) {
          const myHud = activeHud.guest;
          const oppHud = activeHud.host;

          if (myHud.damage) {
            arena.enemyDrive.wheelsIntact = [...myHud.damage.wheelsIntact];
            arena.enemyDrive.powerAlive = myHud.damage.byCategory['frame-chassis'].hpPct > 0;
            if (myHud.damage.weaponDestroyed && !guestLocalWeaponDisabled) {
              guestLocalWeaponDisabled = true;
              disableDestroyedWeaponPhysics('enemy');
            }
          }

          mirrorDetachedList(myHud.detachedIds, 'player');
          mirrorDetachedList(oppHud.detachedIds, 'enemy');

          if (matchWinner === 'none' && activeHud.winner !== 'none') {
            matchWinner =
              activeHud.winner === 'player'
                ? 'enemy'
                : activeHud.winner === 'enemy'
                ? 'player'
                : 'draw';
            koReason = activeHud.koReason;
          }
        }

        // 2. Reconcile Guest's local predicted physics body against Host's newly arrived compact pose!
        if (guestReconcilePending) {
          const hg = guestReconcilePending.g;
          guestReconcilePending = null;

          const rttMs = Math.min(340, Math.max(20, roomClientRef.current?.lastPingMs ?? 60));
          const halfRttSec = Math.min(0.15, (rttMs * 0.5) / 1000);
          const matchTargetTs = now - rttMs;

          // Find historical predicted state matching Host's authoritative timestamp (prevents rubber-banding!)
          let refSample: GuestHistorySample | null = null;
          let bestDiff = Infinity;
          for (let i = guestHistory.length - 1; i >= 0; i--) {
            const s = guestHistory[i];
            const d = Math.abs(s.ts - matchTargetTs);
            if (d < bestDiff) {
              bestDiff = d;
              refSample = s;
            } else if (s.ts < matchTargetTs - 80) {
              break;
            }
          }

          const refPx = refSample ? refSample.px : arena.enemyChassis.position.x;
          const refPy = refSample ? refSample.py : arena.enemyChassis.position.y;
          const refPz = refSample ? refSample.pz : arena.enemyChassis.position.z;
          const refVx = refSample ? refSample.vx : arena.enemyChassis.linearVelocity.x;
          const refVy = refSample ? refSample.vy : arena.enemyChassis.linearVelocity.y;
          const refVz = refSample ? refSample.vz : arena.enemyChassis.linearVelocity.z;

          const errX = hg[0] - refPx;
          const errY = hg[1] - refPy;
          const errZ = hg[2] - refPz;
          const errDist = Math.hypot(errX, errY, errZ);
          const velErr = Math.hypot(hg[7] - refVx, hg[8] - refVy, hg[9] - refVz);
          const hostUpY = 1 - 2 * (hg[3] * hg[3] + hg[5] * hg[5]);
          const localUpY = arena.enemyChassis.orientation.rotateVec3(Vec3.unitY()).y;

          const severeShock =
            errDist > 1.35 ||
            Math.abs(errY) > 0.3 ||
            velErr > 3.6 ||
            Math.abs(hostUpY - localUpY) > 0.24;

          tmpHostQuat.set(hg[3], hg[4], hg[5], hg[6]).normalize();
          tmpCurQuat.set(
            arena.enemyChassis.orientation.x,
            arena.enemyChassis.orientation.y,
            arena.enemyChassis.orientation.z,
            arena.enemyChassis.orientation.w
          );

          if (severeShock) {
            // Major hit / flipper launch / heavy wall collision: snap smoothly to Host's authoritative trajectory!
            const blend = errDist > 2.4 ? 0.9 : 0.58;
            const extX = hg[0] + hg[7] * halfRttSec;
            const extY = Math.max(0.16, hg[1] + hg[8] * halfRttSec);
            const extZ = hg[2] + hg[9] * halfRttSec;
            const dx = (extX - arena.enemyChassis.position.x) * blend;
            const dy = (extY - arena.enemyChassis.position.y) * blend;
            const dz = (extZ - arena.enemyChassis.position.z) * blend;
            arena.enemyChassis.position.x += dx;
            arena.enemyChassis.position.y += dy;
            arena.enemyChassis.position.z += dz;
            arena.enemyWeaponBody.position.x += dx;
            arena.enemyWeaponBody.position.y += dy;
            arena.enemyWeaponBody.position.z += dz;
            arena.enemyChassis.linearVelocity.x += (hg[7] - arena.enemyChassis.linearVelocity.x) * 0.65;
            arena.enemyChassis.linearVelocity.y += (hg[8] - arena.enemyChassis.linearVelocity.y) * 0.65;
            arena.enemyChassis.linearVelocity.z += (hg[9] - arena.enemyChassis.linearVelocity.z) * 0.65;
            arena.enemyChassis.angularVelocity.x += (hg[10] - arena.enemyChassis.angularVelocity.x) * 0.55;
            arena.enemyChassis.angularVelocity.y += (hg[11] - arena.enemyChassis.angularVelocity.y) * 0.55;
            arena.enemyChassis.angularVelocity.z += (hg[12] - arena.enemyChassis.angularVelocity.z) * 0.55;
            tmpCurQuat.slerp(tmpHostQuat, blend).normalize();
            arena.enemyChassis.orientation.x = tmpCurQuat.x;
            arena.enemyChassis.orientation.y = tmpCurQuat.y;
            arena.enemyChassis.orientation.z = tmpCurQuat.z;
            arena.enemyChassis.orientation.w = tmpCurQuat.w;
            // Reset history so next frame compares against the reconciled post-impact state
            guestHistory.length = 0;
          } else if (!isMovingInput && Math.hypot(hg[7], hg[9]) < 0.18 && arena.enemyChassis.linearVelocity.length() < 0.3) {
            // Stationary convergence -> zero steady-state offset!
            const dx = (hg[0] - arena.enemyChassis.position.x) * 0.22;
            const dy = (hg[1] - arena.enemyChassis.position.y) * 0.22;
            const dz = (hg[2] - arena.enemyChassis.position.z) * 0.22;
            arena.enemyChassis.position.x += dx;
            arena.enemyChassis.position.y += dy;
            arena.enemyChassis.position.z += dz;
            arena.enemyWeaponBody.position.x += dx;
            arena.enemyWeaponBody.position.y += dy;
            arena.enemyWeaponBody.position.z += dz;
            tmpCurQuat.slerp(tmpHostQuat, 0.22).normalize();
            arena.enemyChassis.orientation.x = tmpCurQuat.x;
            arena.enemyChassis.orientation.y = tmpCurQuat.y;
            arena.enemyChassis.orientation.z = tmpCurQuat.z;
            arena.enemyChassis.orientation.w = tmpCurQuat.w;
          } else if (errDist > 0.04) {
            // Smooth historical drift correction (keeps W/A/S/D feeling 0ms instant with zero snap-back!)
            const corr = errDist > 0.5 ? 0.2 : 0.11;
            const dx = errX * corr;
            const dy = errY * corr;
            const dz = errZ * corr;
            arena.enemyChassis.position.x += dx;
            arena.enemyChassis.position.y += dy;
            arena.enemyChassis.position.z += dz;
            arena.enemyWeaponBody.position.x += dx;
            arena.enemyWeaponBody.position.y += dy;
            arena.enemyWeaponBody.position.z += dz;
            arena.enemyChassis.linearVelocity.x += (hg[7] - refVx) * 0.12;
            arena.enemyChassis.linearVelocity.z += (hg[9] - refVz) * 0.12;
            if (refSample) {
              tmpRefQuat.set(refSample.qx, refSample.qy, refSample.qz, refSample.qw).normalize();
              tmpDeltaQuat.copy(tmpHostQuat).multiply(tmpRefQuat.invert()).normalize();
              tmpTargetQuat.copy(tmpDeltaQuat).multiply(tmpCurQuat).normalize();
              tmpCurQuat.slerp(tmpTargetQuat, 0.14).normalize();
              arena.enemyChassis.orientation.x = tmpCurQuat.x;
              arena.enemyChassis.orientation.y = tmpCurQuat.y;
              arena.enemyChassis.orientation.z = tmpCurQuat.z;
              arena.enemyChassis.orientation.w = tmpCurQuat.w;
            }
          }
        }

        // 3. Sync Host's robot body in Guest's local world using dead-reckoning so collisions stay physical!
        if (latestPose) {
          const hh = latestPose.h;
          const ageSec = Math.min(0.085, Math.max(0, (now - latestPoseRecvMs) / 1000));
          const oppPx = hh[0] + hh[7] * ageSec;
          const oppPy = Math.max(0.14, hh[1] + hh[8] * ageSec);
          const oppPz = hh[2] + hh[9] * ageSec;

          tmpTargetQuat.set(hh[3], hh[4], hh[5], hh[6]).normalize();
          const avMag = Math.hypot(hh[10], hh[11], hh[12]);
          if (avMag > 0.02 && ageSec > 0) {
            tmpAxis.set(hh[10] / avMag, hh[11] / avMag, hh[12] / avMag);
            tmpDeltaQuat.setFromAxisAngle(tmpAxis, avMag * ageSec);
            tmpTargetQuat.premultiply(tmpDeltaQuat).normalize();
          }

          arena.playerChassis.position.set(oppPx, oppPy, oppPz);
          arena.playerChassis.orientation.x = tmpTargetQuat.x;
          arena.playerChassis.orientation.y = tmpTargetQuat.y;
          arena.playerChassis.orientation.z = tmpTargetQuat.z;
          arena.playerChassis.orientation.w = tmpTargetQuat.w;
          arena.playerChassis.linearVelocity.set(hh[7], hh[8], hh[9]);
          arena.playerChassis.angularVelocity.set(hh[10], hh[11], hh[12]);
          arena.playerWeaponBody.position.set(
            hh[13] + hh[7] * ageSec,
            hh[14] + hh[8] * ageSec,
            hh[15] + hh[9] * ageSec
          );
          arena.playerWeaponBody.orientation.x = hh[16];
          arena.playerWeaponBody.orientation.y = hh[17];
          arena.playerWeaponBody.orientation.z = hh[18];
          arena.playerWeaponBody.orientation.w = hh[19];
          arena.playerWeaponBody.linearVelocity.set(hh[7], hh[8], hh[9]);
          arena.playerDrive.input.left = 0;
          arena.playerDrive.input.right = 0;

          // Smoothly render Host's robot mesh (builtEnemy) at 60fps with dead-reckoning!
          const oppAlpha = 1 - Math.exp(-28 * rawDt);
          tmpTargetPos.set(oppPx, oppPy, oppPz);
          if (builtEnemy.chassisGroup.position.distanceTo(tmpTargetPos) > 2.2) {
            builtEnemy.chassisGroup.position.copy(tmpTargetPos);
            builtEnemy.chassisGroup.quaternion.copy(tmpTargetQuat);
          } else {
            builtEnemy.chassisGroup.position.lerp(tmpTargetPos, oppAlpha);
            builtEnemy.chassisGroup.quaternion.slerp(tmpTargetQuat, oppAlpha);
          }

          tmpTargetPos.set(hh[13] + hh[7] * ageSec, hh[14] + hh[8] * ageSec, hh[15] + hh[9] * ageSec);
          tmpTargetQuat.set(hh[16], hh[17], hh[18], hh[19]).normalize();
          if (builtEnemy.weaponGroup.position.distanceTo(tmpTargetPos) > 2.2) {
            builtEnemy.weaponGroup.position.copy(tmpTargetPos);
            builtEnemy.weaponGroup.quaternion.copy(tmpTargetQuat);
          } else {
            builtEnemy.weaponGroup.position.lerp(tmpTargetPos, oppAlpha);
            builtEnemy.weaponGroup.quaternion.slerp(tmpTargetQuat, oppAlpha);
          }
          builtEnemy.setWheelAngles(hh[20], hh[21]);
          if (activeEnemyBp.weaponType === 'pneumatic-flipper') {
            builtEnemy.updateFlipperPistons(Math.max(0, hh[22]));
          }
          const oppWpnDead = activeHud?.host.damage?.weaponDestroyed ?? false;
          if (builtEnemy.weaponTipRotor && !oppWpnDead) {
            builtEnemy.weaponTipRotor.rotation.x += 0.58;
          }
          builtEnemy.updateFreeformJoints(rawDt, !oppWpnDead, true);
        }

        // 4. Step Guest's own local 60Hz predicted robot (0ms instant response to W/A/S/D & Space!)
        if (matchWinner === 'none') {
          arena.setEnemyManualInput(localLeft, localRight);
        } else {
          arena.setEnemyManualInput(0, 0);
        }

        guestAccumulator += rawDt;
        let gSteps = 0;
        while (guestAccumulator >= FIXED_DT && gSteps < 3) {
          world.step(FIXED_DT);
          guestAccumulator -= FIXED_DT;
          gSteps++;

          // Spin Guest's 4 wheels locally at 60Hz
          const gFwd = arena.enemyChassis.orientation.rotateVec3(new Vec3(0, 0, -1));
          const gvFwd = arena.enemyChassis.linearVelocity.dot(gFwd);
          const gYaw = arena.enemyChassis.angularVelocity.y;
          const gHalfTrack = blueprint.chassisWidth * 0.55;
          enemyWheelL -= ((gvFwd - gYaw * gHalfTrack) / Math.max(0.15, blueprint.wheelRadius)) * FIXED_DT;
          enemyWheelR -= ((gvFwd + gYaw * gHalfTrack) / Math.max(0.15, blueprint.wheelRadius)) * FIXED_DT;

          guestHistory.push({
            ts: now,
            inputSeq: guestInputSeq,
            px: arena.enemyChassis.position.x,
            py: arena.enemyChassis.position.y,
            pz: arena.enemyChassis.position.z,
            qx: arena.enemyChassis.orientation.x,
            qy: arena.enemyChassis.orientation.y,
            qz: arena.enemyChassis.orientation.z,
            qw: arena.enemyChassis.orientation.w,
            vx: arena.enemyChassis.linearVelocity.x,
            vy: arena.enemyChassis.linearVelocity.y,
            vz: arena.enemyChassis.linearVelocity.z,
          });
          if (guestHistory.length > 90) guestHistory.shift();
        }

        // Render Guest's own predicted robot directly at 60fps (0ms input latency!)
        builtPlayer.chassisGroup.position.set(
          arena.enemyChassis.position.x,
          arena.enemyChassis.position.y,
          arena.enemyChassis.position.z
        );
        builtPlayer.chassisGroup.quaternion.set(
          arena.enemyChassis.orientation.x,
          arena.enemyChassis.orientation.y,
          arena.enemyChassis.orientation.z,
          arena.enemyChassis.orientation.w
        );
        builtPlayer.weaponGroup.position.set(
          arena.enemyWeaponBody.position.x,
          arena.enemyWeaponBody.position.y,
          arena.enemyWeaponBody.position.z
        );
        builtPlayer.weaponGroup.quaternion.set(
          arena.enemyWeaponBody.orientation.x,
          arena.enemyWeaponBody.orientation.y,
          arena.enemyWeaponBody.orientation.z,
          arena.enemyWeaponBody.orientation.w
        );
        builtPlayer.setWheelAngles(enemyWheelL, enemyWheelR);
        if (blueprint.weaponType === 'pneumatic-flipper') {
          const visualFlipAngle =
            now < guestLocalActuatorActiveUntil || !latestPose
              ? Math.max(0, arena.enemyWeaponJoint.currentAngle)
              : Math.max(0, arena.enemyWeaponJoint.currentAngle, latestPose.g[22] * 0.85);
          builtPlayer.updateFlipperPistons(visualFlipAngle);
        }
        if (builtPlayer.weaponTipRotor && !guestLocalWeaponDisabled) {
          builtPlayer.weaponTipRotor.rotation.x += 0.58;
        }
        builtPlayer.updateFreeformJoints(rawDt, !guestLocalWeaponDisabled, true);

        // Legacy fallback if connected to an older server/host sending full arena_snapshot
        if (!latestPose && latestSnapshot) {
          const snap = latestSnapshot;
          const mySnap = snap.guest;
          const oppSnap = snap.host;
          const lerpAlpha = 1 - Math.exp(-26 * rawDt);
          tmpTargetPos.set(mySnap.pos[0], mySnap.pos[1], mySnap.pos[2]);
          tmpTargetQuat.set(mySnap.quat[0], mySnap.quat[1], mySnap.quat[2], mySnap.quat[3]);
          builtPlayer.chassisGroup.position.lerp(tmpTargetPos, lerpAlpha);
          builtPlayer.chassisGroup.quaternion.slerp(tmpTargetQuat, lerpAlpha);
          tmpTargetPos.set(oppSnap.pos[0], oppSnap.pos[1], oppSnap.pos[2]);
          tmpTargetQuat.set(oppSnap.quat[0], oppSnap.quat[1], oppSnap.quat[2], oppSnap.quat[3]);
          builtEnemy.chassisGroup.position.lerp(tmpTargetPos, lerpAlpha);
          builtEnemy.chassisGroup.quaternion.slerp(tmpTargetQuat, lerpAlpha);
        }
      } else if (multiplayerMode === 'offline') {
        // === OFFLINE MODE: Standard requestAnimationFrame accumulator (with brief 38ms hit-stop on massive hits!) ===
        if (hitStopTimer > 0) {
          hitStopTimer = Math.max(0, hitStopTimer - rawDt);
        } else {
          accumulator += rawDt;
          let steps = 0;
          while (accumulator >= FIXED_DT && steps < 4) {
            stepAuthoritativePhysics(FIXED_DT);
            accumulator -= FIXED_DT;
            steps++;
          }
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

      // Progressive Smoke Plumes at 80% / 60% / 40% / 30% HP
      const emitSmokeForRobot = (
        pos: THREE.Vector3,
        hpPct: number,
        cdRef: 'p' | 'e'
      ) => {
        if (hpPct > 80) return;
        const stage = hpPct <= 30 ? 3 : hpPct <= 40 ? 2 : hpPct <= 60 ? 1 : 0;
        const intervals = [0.18, 0.1, 0.055, 0.026];
        if (cdRef === 'p') {
          pSmokeCd -= rawDt;
          if (pSmokeCd > 0) return;
          pSmokeCd = intervals[stage];
        } else {
          eSmokeCd -= rawDt;
          if (eSmokeCd > 0) return;
          eSmokeCd = intervals[stage];
        }
        const isEmber = stage === 3 && Math.random() < 0.24;
        const m = new THREE.Mesh(smokeGeo, isEmber ? emberMat : smokeMats[stage]);
        m.position.set(
          pos.x + (Math.random() - 0.5) * 0.45,
          Math.max(0.25, pos.y + 0.25),
          pos.z + (Math.random() - 0.5) * 0.45
        );
        smokeGroup.add(m);
        const maxLife = 0.75 + stage * 0.22;
        smokePuffs.push({
          mesh: m,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * (0.4 + stage * 0.25),
            1.1 + stage * 0.55 + Math.random() * 0.45,
            (Math.random() - 0.5) * (0.4 + stage * 0.25)
          ),
          life: maxLife,
          maxLife,
          baseScale: isEmber ? 0.35 : 0.75 + stage * 0.42,
        });
      };

      let pHpPctNow = 100;
      let eHpPctNow = 100;
      if (multiplayerMode === 'guest' && (latestHud || latestSnapshot)) {
        const hs = latestHud ?? latestSnapshot!;
        pHpPctNow = (hs.guest.hp / Math.max(1, hs.guest.maxHp)) * 100;
        eHpPctNow = (hs.host.hp / Math.max(1, hs.host.maxHp)) * 100;
      } else {
        const pSumSmoke = builtPlayer.getDamageSummary();
        const eSumSmoke = builtEnemy.getDamageSummary();
        pHpPctNow = (pSumSmoke.hpRemaining / Math.max(1, pSumSmoke.hpMax)) * 100;
        eHpPctNow = (eSumSmoke.hpRemaining / Math.max(1, eSumSmoke.hpMax)) * 100;
      }
      emitSmokeForRobot(builtPlayer.chassisGroup.position, pHpPctNow, 'p');
      emitSmokeForRobot(builtEnemy.chassisGroup.position, eHpPctNow, 'e');

      for (let i = smokePuffs.length - 1; i >= 0; i--) {
        const pf = smokePuffs[i];
        pf.life -= rawDt;
        if (pf.life <= 0) {
          smokeGroup.remove(pf.mesh);
          smokePuffs.splice(i, 1);
          continue;
        }
        const ageRatio = 1 - pf.life / pf.maxLife;
        pf.mesh.position.addScaledVector(pf.vel, rawDt);
        pf.mesh.scale.setScalar(pf.baseScale * (0.65 + ageRatio * 1.9));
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

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.life -= rawDt;
        if (sw.life <= 0) {
          shockGroup.remove(sw.mesh);
          shockwaves.splice(i, 1);
          continue;
        }
        const t = 1 - sw.life / sw.maxLife;
        sw.mesh.scale.setScalar(0.5 + t * 5.2);
      }

      battleBox.update(rawDt, impactFlash);
      impactFlash = Math.max(0, impactFlash - rawDt * 3.2);
      camShake = Math.max(0, camShake - rawDt * 1.1);
      impactLight.intensity = Math.max(0, impactLight.intensity - rawDt * 58);
      if (camFovKick > 0.01 || Math.abs(camera.fov - 45) > 0.02) {
        camFovKick = Math.max(0, camFovKick - rawDt * 14);
        camera.fov = 45 + camFovKick;
        camera.updateProjectionMatrix();
      }

      // Keep screen center smoothly locked onto the local player's robot
      // (translation-only follow: never forces heading/direction — user can freely orbit 360°!)
      const robotPos = builtPlayer.chassisGroup.position;
      desiredCamTarget.set(
        robotPos.x + (camShake > 0.005 ? (Math.random() - 0.5) * camShake : 0),
        Math.max(0.3, Math.min(2.8, robotPos.y + 0.15)) +
          (camShake > 0.005 ? (Math.random() - 0.5) * camShake * 0.7 : 0),
        robotPos.z + (camShake > 0.005 ? (Math.random() - 0.5) * camShake : 0)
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

        if (multiplayerMode === 'guest' && (latestHud || latestSnapshot)) {
          const hudSrc = latestHud ?? latestSnapshot!;
          const flippedLogs: DetachedLogEntry[] = hudSrc.detachedLogs.map((l) => ({
            ...l,
            side: l.side === 'player' ? 'enemy' : 'player',
          }));
          onTelemetryRef.current({
            stats: world.stats,
            playerHp: hudSrc.guest.hp,
            playerMaxHp: hudSrc.guest.maxHp,
            enemyHp: hudSrc.host.hp,
            enemyMaxHp: hudSrc.host.maxHp,
            enemyName: oppDisplayName,
            playerDamage: hudSrc.guest.damage,
            enemyDamage: hudSrc.host.damage,
            playerImmob: hudSrc.guest.immob,
            enemyImmob: hudSrc.host.immob,
            koReason: hudSrc.koReason,
            detachedLogs: flippedLogs,
            weaponRpm: Math.max(hudSrc.guest.weaponRpm, arena.getEnemyWeaponActiveRpm()),
            weaponEnergyJ: hudSrc.guest.weaponEnergyJ,
            weaponTipRpm: hudSrc.guest.weaponTipRpm ?? arena.getEnemyWeaponTipRpm(),
            weaponTipEnergyJ: hudSrc.guest.weaponTipEnergyJ ?? arena.getEnemyWeaponTipEnergyJ(),
            playerSpeed: arena.enemyChassis.linearVelocity.length(),
            activeKeys: mergedKeys,
            winner: matchWinner,
            recentImpacts: hudSrc.recentImpacts,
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
            weaponTipRpm: arena.getWeaponTipRpm(),
            weaponTipEnergyJ: arena.getWeaponTipEnergyJ(),
            playerSpeed: arena.playerChassis.linearVelocity.length(),
            activeKeys: mergedKeys,
            winner: matchWinner,
            recentImpacts: [...recentImpacts],
            fairDelayMs: multiplayerMode === 'host' ? Math.round(guestBaselineOneWayMs) : 0,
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
      sparkMatC.dispose();
      shockGeo.dispose();
      shockMat.dispose();
      smokeGeo.dispose();
      for (const sm of smokeMats) sm.dispose();
      emberMat.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      normalMat.dispose();
      battleBox.dispose();
      builtPlayer.dispose();
      builtEnemy.dispose();
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [blueprint, enemyBlueprint, resetCounter, virtualKeysRef, multiplayerMode, matchId, remotePlayerName]);

  return (
    <div
      ref={mountRef}
      className="w-full h-full"
      onPointerDown={() => unlockCombatAudio()}
      onKeyDown={(e) => {
        unlockCombatAudio();
        if (e.code === 'Space' && blueprint.weaponType === 'pneumatic-flipper') {
          playPneumaticFlip();
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
};
