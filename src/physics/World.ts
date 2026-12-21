import { Vec3 } from './math/Vec3';
import { Quat } from './math/Quat';
import { RigidBody } from './core/RigidBody';
import { ColliderInstance } from './core/Shape';
import {
  AABB,
  computeColliderAABBInto,
  computeColliderWorldTransformInto,
} from './collision/AABB';
import {
  beginNarrowPhaseBuffer,
  createSATPolyCache,
  detectCollision,
  SATPolyCache,
} from './collision/ConvexSAT';
import { CollisionImpactEvent, ContactManifold, WorldTransform } from './collision/Contact';
import {
  ContactSolver,
  DEFAULT_SOLVER_SETTINGS,
  SolverSettings,
} from './solver/ContactSolver';
import { PhysicsJoint } from './solver/Joints';

export interface WorldStats {
  stepTimeMs: number;
  bodyCount: number;
  contactManifoldCount: number;
  contactPointCount: number;
  jointCount: number;
  brokenJointCount: number;
  totalKineticEnergy: number;
  totalRotationalEnergy: number;
  maxImpulseThisStep: number;
}

interface BroadPhaseEntry {
  colUid: number;
  body: RigidBody;
  collider: ColliderInstance;
  tf: WorldTransform;
  aabb: AABB;
  satCache: SATPolyCache;
  // Snapshot for skipping static body transform/AABB/SAT recomputation
  staticPx: number; staticPy: number; staticPz: number;
  staticQx: number; staticQy: number; staticQz: number; staticQw: number;
  staticCached: boolean;
}

/**
 * High-Performance 3D Rigid Body Physics World.
 * Pipeline per substep:
 *   1. Pre-step callbacks (motors, drive tires, AI forces)
 *   2. Integrate forces/torques + Implicit Gyroscopic step -> velocities
 *   3. Broad-phase 1D Sweep-and-Prune (SAP) Swept AABB + Narrow-phase O(1) Box/Poly 3D SAT
 *   4. Prepare Contact & Joint Constraints (Precomputed Jacobians + Warm Starting)
 *   5. Zero-GC Sequential Impulse Velocity Solver (N iterations)
 *   5b. Zero-GC Split-Impulse Pseudo-Velocity Stabilization
 *   6. In-place integrate positions & exponential-map quaternions
 *   7. Deep-overlap fallback projection & Impact event collection
 */
export class PhysicsWorld {
  public gravity: Vec3 = new Vec3(0, -9.81, 0);
  public bodies: RigidBody[] = [];
  public joints: PhysicsJoint[] = [];
  public settings: SolverSettings = { ...DEFAULT_SOLVER_SETTINGS };
  public substeps = 2;

  public lastManifolds: ContactManifold[] = [];
  public lastImpacts: CollisionImpactEvent[] = [];
  public stats: WorldStats = {
    stepTimeMs: 0,
    bodyCount: 0,
    contactManifoldCount: 0,
    contactPointCount: 0,
    jointCount: 0,
    brokenJointCount: 0,
    totalKineticEnergy: 0,
    totalRotationalEnergy: 0,
    maxImpulseThisStep: 0,
  };

  private solver = new ContactSolver();
  private preStepHooks: ((dt: number) => void)[] = [];
  private impactListeners: ((events: CollisionImpactEvent[]) => void)[] = [];

  // Persistent broad-phase SAP table & zero-alloc numeric joined-pair filter
  private bpEntries: BroadPhaseEntry[] = [];
  private bpEntryMap = new Map<ColliderInstance, BroadPhaseEntry>();
  private bpStructureDirty = true;
  private joinedPairs = new Set<number>();
  private substepStamp = 0;
  private static nextColUid = 1;

  addBody(body: RigidBody): RigidBody {
    this.bodies.push(body);
    this.bpStructureDirty = true;
    return body;
  }

  removeBody(bodyId: string): void {
    this.bodies = this.bodies.filter((b) => b.id !== bodyId);
    this.joints = this.joints.filter(
      (j) => j.bodyA.id !== bodyId && j.bodyB.id !== bodyId
    );
    this.bpStructureDirty = true;
  }

  addJoint(joint: PhysicsJoint): PhysicsJoint {
    this.joints.push(joint);
    return joint;
  }

  addPreStepHook(fn: (dt: number) => void): void {
    this.preStepHooks.push(fn);
  }

  onImpacts(listener: (events: CollisionImpactEvent[]) => void): void {
    this.impactListeners.push(listener);
  }

  clear(): void {
    this.bodies = [];
    this.joints = [];
    this.preStepHooks = [];
    this.impactListeners = [];
    this.lastManifolds = [];
    this.lastImpacts = [];
    this.bpEntries = [];
    this.bpEntryMap.clear();
    this.bpStructureDirty = true;
    this.joinedPairs.clear();
    this.solver.clearCache();
  }

  private syncBroadPhaseEntries(): void {
    // Check if any body gained/lost colliders dynamically
    let totalCols = 0;
    for (let i = 0; i < this.bodies.length; i++) {
      totalCols += this.bodies[i].colliders.length;
    }
    if (!this.bpStructureDirty && totalCols === this.bpEntries.length) return;
    this.bpStructureDirty = false;

    const nextEntries: BroadPhaseEntry[] = [];
    const alive = new Set<ColliderInstance>();

    for (let bi = 0; bi < this.bodies.length; bi++) {
      const body = this.bodies[bi];
      const cols = body.colliders;
      for (let ci = 0; ci < cols.length; ci++) {
        const col = cols[ci];
        alive.add(col);
        let entry = this.bpEntryMap.get(col);
        if (!entry || entry.body !== body) {
          entry = {
            colUid: PhysicsWorld.nextColUid++,
            body,
            collider: col,
            tf: { position: new Vec3(), orientation: new Quat() },
            aabb: { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 },
            satCache: createSATPolyCache(),
            staticPx: NaN, staticPy: NaN, staticPz: NaN,
            staticQx: NaN, staticQy: NaN, staticQz: NaN, staticQw: NaN,
            staticCached: false,
          };
          this.bpEntryMap.set(col, entry);
        }
        nextEntries.push(entry);
      }
    }

    if (this.bpEntryMap.size > alive.size) {
      for (const k of this.bpEntryMap.keys()) {
        if (!alive.has(k)) this.bpEntryMap.delete(k);
      }
    }
    this.bpEntries = nextEntries;
  }

  /**
   * Advances simulation by dt seconds using substeps for high-RPM stability.
   */
  step(dt: number): void {
    const t0 = performance.now();
    const subCount = this.substeps > 1 ? this.substeps : 1;
    const subDt = dt / subCount;
    let maxImpulseOverall = 0;
    const allImpacts: CollisionImpactEvent[] = [];

    const bodies = this.bodies;
    const bodyLen = bodies.length;
    for (let i = 0; i < bodyLen; i++) {
      bodies[i].lastImpulseMagnitude = 0;
    }

    const joints = this.joints;
    const jointLen = joints.length;
    const hooks = this.preStepHooks;
    const hookLen = hooks.length;
    const velIters = this.settings.velocityIterations;
    const posIters = this.settings.positionIterations;
    const slop = this.settings.penetrationSlop;

    for (let s = 0; s < subCount; s++) {
      // 1. Pre-step subsystems (wheel traction, weapon spin motors, etc.)
      for (let hi = 0; hi < hookLen; hi++) {
        hooks[hi](subDt);
      }

      // 2. Integrate Forces & Gyroscopic Torques -> Velocities
      for (let bi = 0; bi < bodyLen; bi++) {
        bodies[bi].integrateVelocities(this.gravity, subDt);
      }

      // 3. Collision Detection (1D SAP Swept AABB + Cached O(1) Box/Poly 3D SAT)
      const manifolds = this.detectAllCollisions(subDt);
      this.lastManifolds = manifolds;

      // 4. Prepare Constraints (Contacts + Joints with Precomputed Jacobians & Warm Starting)
      this.solver.prepare(manifolds, subDt, this.settings);
      for (let ji = 0; ji < jointLen; ji++) {
        const j = joints[ji];
        if (!j.broken) j.prepare(subDt);
      }

      // 5. Zero-GC Sequential Impulse Velocity Iterations (with adaptive early convergence!)
      for (let it = 0; it < velIters; it++) {
        let maxDelta = 0;
        for (let ji = 0; ji < jointLen; ji++) {
          const j = joints[ji];
          if (!j.broken) {
            const jd = j.solveVelocity();
            if (jd > maxDelta) maxDelta = jd;
          }
        }
        const cd = this.solver.solveVelocityIteration();
        if (cd > maxDelta) maxDelta = cd;
        if (it >= 4 && maxDelta < 1e-4) break;
      }

      // 5b. Zero-GC Split-Impulse Pseudo-Velocity Penetration Solver (zero artificial bounce!)
      for (let pit = 0; pit < posIters; pit++) {
        this.solver.solvePseudoVelocityIteration();
      }

      // 6. In-place Integrate Positions & Quaternions (applies v + v_pseudo and discards v_pseudo)
      for (let bi = 0; bi < bodyLen; bi++) {
        bodies[bi].integratePosition(subDt);
      }

      // 7. Gentle deep-overlap safety net for extreme multi-body pileups (> 4 * slop only)
      this.solver.solvePositionProjection(slop);

      // 8. Finalize warm cache & collect impact impulses
      const prevCount = allImpacts.length;
      this.solver.finalizeAndCollectImpacts(allImpacts);
      for (let ei = prevCount; ei < allImpacts.length; ei++) {
        const imp = allImpacts[ei].normalImpulse;
        if (imp > maxImpulseOverall) maxImpulseOverall = imp;
      }
    }

    this.lastImpacts = allImpacts;
    if (allImpacts.length > 0) {
      const listeners = this.impactListeners;
      for (let li = 0; li < listeners.length; li++) {
        listeners[li](allImpacts);
      }
    }

    // Update Telemetry Stats (inline, zero allocations!)
    let totalKE = 0;
    let totalRotKE = 0;
    for (let bi = 0; bi < bodyLen; bi++) {
      const b = bodies[bi];
      if (b.type !== 'dynamic') continue;
      const lv = b.linearVelocity;
      const av = b.angularVelocity;
      const I = b.worldInertia.m;
      const lin = 0.5 * b.mass * (lv.x * lv.x + lv.y * lv.y + lv.z * lv.z);
      const rot = 0.5 * (
        av.x * (I[0] * av.x + I[1] * av.y + I[2] * av.z) +
        av.y * (I[3] * av.x + I[4] * av.y + I[5] * av.z) +
        av.z * (I[6] * av.x + I[7] * av.y + I[8] * av.z)
      );
      totalKE += lin + rot;
      totalRotKE += rot;
    }

    let totalPoints = 0;
    const lm = this.lastManifolds;
    for (let mi = 0; mi < lm.length; mi++) totalPoints += lm[mi].points.length;

    let brokenJoints = 0;
    for (let ji = 0; ji < jointLen; ji++) {
      if (joints[ji].broken) brokenJoints++;
    }

    this.stats.stepTimeMs = performance.now() - t0;
    this.stats.bodyCount = bodyLen;
    this.stats.contactManifoldCount = lm.length;
    this.stats.contactPointCount = totalPoints;
    this.stats.jointCount = jointLen;
    this.stats.brokenJointCount = brokenJoints;
    this.stats.totalKineticEnergy = totalKE;
    this.stats.totalRotationalEnergy = totalRotKE;
    this.stats.maxImpulseThisStep = maxImpulseOverall;
  }

  private detectAllCollisions(subDt: number): ContactManifold[] {
    this.syncBroadPhaseEntries();
    beginNarrowPhaseBuffer();
    const stamp = ++this.substepStamp;
    const entries = this.bpEntries;
    const n = entries.length;
    const manifolds: ContactManifold[] = [];

    // 1. Update world transforms & velocity-expanded swept AABBs in-place (static bodies cached!)
    for (let i = 0; i < n; i++) {
      const e = entries[i];
      const body = e.body;
      const col = e.collider;

      if (body.type === 'static') {
        const bp = body.position;
        const bo = body.orientation;
        if (
          !e.staticCached ||
          bp.x !== e.staticPx || bp.y !== e.staticPy || bp.z !== e.staticPz ||
          bo.x !== e.staticQx || bo.y !== e.staticQy || bo.z !== e.staticQz || bo.w !== e.staticQw
        ) {
          computeColliderWorldTransformInto(bp, bo, col, e.tf);
          computeColliderAABBInto(col, e.tf, e.aabb);
          e.staticPx = bp.x; e.staticPy = bp.y; e.staticPz = bp.z;
          e.staticQx = bo.x; e.staticQy = bo.y; e.staticQz = bo.z; e.staticQw = bo.w;
          e.staticCached = true;
          e.satCache.stamp = -1; // invalidate SAT cache only when static body actually moved
        }
        continue;
      }

      computeColliderWorldTransformInto(body.position, body.orientation, col, e.tf);
      computeColliderAABBInto(col, e.tf, e.aabb);

      const isDynamic = body.type === 'dynamic';
      const aabb = e.aabb;
      if (isDynamic) {
        const lv = body.linearVelocity;
        let dx = lv.x * subDt * 1.15;
        let dy = lv.y * subDt * 1.15;
        let dz = lv.z * subDt * 1.15;
        if (dx > 0.8) dx = 0.8; else if (dx < -0.8) dx = -0.8;
        if (dy > 0.8) dy = 0.8; else if (dy < -0.8) dy = -0.8;
        if (dz > 0.8) dz = 0.8; else if (dz < -0.8) dz = -0.8;
        if (dx < 0) aabb.minX += dx; else aabb.maxX += dx;
        if (dy < 0) aabb.minY += dy; else aabb.maxY += dy;
        if (dz < 0) aabb.minZ += dz; else aabb.maxZ += dz;

        const av = body.angularVelocity;
        const awx = av.x < 0 ? -av.x : av.x;
        const awy = av.y < 0 ? -av.y : av.y;
        const awz = av.z < 0 ? -av.z : av.z;
        const extX = (aabb.maxX - aabb.minX) * 0.5;
        const extY = (aabb.maxY - aabb.minY) * 0.5;
        const extZ = (aabb.maxZ - aabb.minZ) * 0.5;
        const weaponPad = col.tag === 'player-weapon' || col.tag === 'enemy-weapon' ? 0.09 : 0;
        let rpx = (awy * extZ + awz * extY) * subDt * 0.65;
        let rpy = (awz * extX + awx * extZ) * subDt * 0.65;
        let rpz = (awx * extY + awy * extX) * subDt * 0.65;
        if (rpx > 0.35) rpx = 0.35;
        if (rpy > 0.35) rpy = 0.35;
        if (rpz > 0.35) rpz = 0.35;
        const padX = weaponPad > rpx ? weaponPad : rpx;
        const padY = weaponPad > rpy ? weaponPad : rpy;
        const padZ = weaponPad > rpz ? weaponPad : rpz;
        if (padX > 0.004) { aabb.minX -= padX; aabb.maxX += padX; }
        if (padY > 0.004) { aabb.minY -= padY; aabb.maxY += padY; }
        if (padZ > 0.004) { aabb.minZ -= padZ; aabb.maxZ += padZ; }
      } else if (col.tag === 'player-weapon' || col.tag === 'enemy-weapon') {
        aabb.minX -= 0.09; aabb.maxX += 0.09;
        aabb.minY -= 0.09; aabb.maxY += 0.09;
        aabb.minZ -= 0.09; aabb.maxZ += 0.09;
      }
    }

    // 2. 1D Sweep-and-Prune (SAP): Insertion sort by aabb.minX — O(N) on coherent frames!
    for (let i = 1; i < n; i++) {
      const key = entries[i];
      const keyMinX = key.aabb.minX;
      let j = i - 1;
      while (j >= 0 && entries[j].aabb.minX > keyMinX) {
        entries[j + 1] = entries[j];
        j--;
      }
      entries[j + 1] = key;
    }

    // 3. Build numeric joined-body exclusion set (ZERO string allocations!)
    const joinedPairs = this.joinedPairs;
    joinedPairs.clear();
    const joints = this.joints;
    const hasJoints = joints.length > 0;
    if (hasJoints) {
      for (let ji = 0; ji < joints.length; ji++) {
        const j = joints[ji];
        if (j.broken) continue;
        const ua = j.bodyA.uid;
        const ub = j.bodyB.uid;
        joinedPairs.add(ua < ub ? ua * 1048576 + ub : ub * 1048576 + ua);
      }
    }
    const checkJoined = joinedPairs.size > 0;

    // 4. Sweep overlapping X-intervals and run cached Narrow-Phase 3D SAT
    for (let i = 0; i < n; i++) {
      const eA = entries[i];
      const bA = eA.body;
      const aabbA = eA.aabb;
      const maxXA = aabbA.maxX;
      const minYA = aabbA.minY, maxYA = aabbA.maxY;
      const minZA = aabbA.minZ, maxZA = aabbA.maxZ;
      const isStaticA = bA.type === 'static';
      const grpA = bA.collisionGroup;
      const maskA = bA.collisionMask;
      const uidA = bA.uid;

      for (let j = i + 1; j < n; j++) {
        const eB = entries[j];
        const aabbB = eB.aabb;
        // SAP early termination: all subsequent entries have minX > maxXA!
        if (aabbB.minX > maxXA) break;

        // Inline Y and Z AABB overlap test
        if (minYA > aabbB.maxY || maxYA < aabbB.minY || minZA > aabbB.maxZ || maxZA < aabbB.minZ) {
          continue;
        }

        const bB = eB.body;
        if (bA === bB) continue;
        if (isStaticA && bB.type === 'static') continue;
        if ((grpA & bB.collisionMask) === 0 || (bB.collisionGroup & maskA) === 0) continue;

        if (checkJoined) {
          const uidB = bB.uid;
          const pKey = uidA < uidB ? uidA * 1048576 + uidB : uidB * 1048576 + uidA;
          if (joinedPairs.has(pKey)) continue;
        }

        // Canonicalize pair order by colUid so pairId, warm-starting, and SAT hysteresis are 100% SAP-invariant!
        const swap = eA.colUid > eB.colUid;
        const first = swap ? eB : eA;
        const second = swap ? eA : eB;
        const pairId = first.colUid * 1048576 + second.colUid;
        const manifold = detectCollision(
          first.body,
          first.collider,
          first.tf,
          second.body,
          second.collider,
          second.tf,
          subDt,
          first.satCache,
          second.satCache,
          first.body.type === 'static' ? 0 : stamp,
          second.body.type === 'static' ? 0 : stamp,
          pairId
        );
        if (manifold && manifold.points.length > 0) {
          manifolds.push(manifold);
        }
      }
    }

    // 5. Deterministic canonical manifold ordering (O(M) integer insertion sort by pairId):
    // Guarantees identical Gauss-Seidel solve order regardless of SAP X-axis swaps (critical for PvP CSP!).
    const mLen = manifolds.length;
    for (let i = 1; i < mLen; i++) {
      const keyM = manifolds[i];
      const keyId = keyM.pairId ?? 0;
      let j = i - 1;
      while (j >= 0 && (manifolds[j].pairId ?? 0) > keyId) {
        manifolds[j + 1] = manifolds[j];
        j--;
      }
      manifolds[j + 1] = keyM;
    }

    return manifolds;
  }
}
