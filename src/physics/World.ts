import { Vec3 } from './math/Vec3';
import { RigidBody } from './core/RigidBody';
import {
  aabbOverlap,
  computeColliderAABB,
  computeColliderWorldTransform,
} from './collision/AABB';
import { detectCollision } from './collision/ConvexSAT';
import { CollisionImpactEvent, ContactManifold } from './collision/Contact';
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

/**
 * Main 3D Rigid Body Physics World.
 * Pipeline per substep:
 *   1. Pre-step callbacks (motors, drive tires, AI forces)
 *   2. Integrate forces/torques + Implicit Gyroscopic step -> velocities
 *   3. Broad-phase AABB + Narrow-phase 3D SAT & Sutherland-Hodgman Manifolds
 *   4. Prepare Contact & Joint Constraints (Warm Starting)
 *   5. Sequential Impulse Velocity Solver (N iterations)
 *   6. Integrate positions & exponential-map quaternions
 *   7. Position projection & Impact event collection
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

  addBody(body: RigidBody): RigidBody {
    this.bodies.push(body);
    return body;
  }

  removeBody(bodyId: string): void {
    this.bodies = this.bodies.filter((b) => b.id !== bodyId);
    this.joints = this.joints.filter(
      (j) => j.bodyA.id !== bodyId && j.bodyB.id !== bodyId
    );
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
    this.solver.clearCache();
  }

  /**
   * Advances simulation by dt seconds using substeps for high-RPM stability.
   */
  step(dt: number): void {
    const t0 = performance.now();
    const subDt = dt / Math.max(1, this.substeps);
    let maxImpulseOverall = 0;
    const allImpacts: CollisionImpactEvent[] = [];

    for (const b of this.bodies) {
      b.lastImpulseMagnitude = 0;
    }

    for (let s = 0; s < this.substeps; s++) {
      // 1. Pre-step subsystems (wheel traction, weapon spin motors, etc.)
      for (const hook of this.preStepHooks) {
        hook(subDt);
      }

      // 2. Integrate Forces & Gyroscopic Torques -> Velocities
      for (const b of this.bodies) {
        b.integrateVelocities(this.gravity, subDt);
      }

      // 3. Collision Detection (Broad-Phase AABB + Narrow-Phase 3D SAT)
      const manifolds = this.detectAllCollisions();
      this.lastManifolds = manifolds;

      // 4. Prepare Constraints (Contacts + Joints)
      this.solver.prepare(manifolds, subDt, this.settings);
      for (const j of this.joints) {
        if (!j.broken) j.prepare(subDt);
      }

      // 5. Sequential Impulse Velocity Iterations
      for (let it = 0; it < this.settings.velocityIterations; it++) {
        for (const j of this.joints) {
          if (!j.broken) j.solveVelocity();
        }
        this.solver.solveVelocityIteration();
      }

      // 6. Integrate Positions & Quaternions
      for (const b of this.bodies) {
        b.integratePosition(subDt);
      }

      // 7. Position Projection for deep overlap recovery
      for (let pit = 0; pit < this.settings.positionIterations; pit++) {
        this.solver.solvePositionProjection(this.settings.penetrationSlop);
      }

      // 8. Finalize warm cache & collect impact impulses
      const impacts = this.solver.finalizeAndCollectImpacts();
      for (const ev of impacts) {
        allImpacts.push(ev);
        if (ev.normalImpulse > maxImpulseOverall) {
          maxImpulseOverall = ev.normalImpulse;
        }
      }
    }

    this.lastImpacts = allImpacts;
    if (allImpacts.length > 0) {
      for (const listener of this.impactListeners) {
        listener(allImpacts);
      }
    }

    // Update Telemetry Stats
    let totalKE = 0;
    let totalRotKE = 0;
    for (const b of this.bodies) {
      const ke = b.getKineticEnergy();
      totalKE += ke.total;
      totalRotKE += ke.rotational;
    }

    let totalPoints = 0;
    for (const m of this.lastManifolds) totalPoints += m.points.length;

    let brokenJoints = 0;
    for (const j of this.joints) {
      if (j.broken) brokenJoints++;
    }

    this.stats = {
      stepTimeMs: performance.now() - t0,
      bodyCount: this.bodies.length,
      contactManifoldCount: this.lastManifolds.length,
      contactPointCount: totalPoints,
      jointCount: this.joints.length,
      brokenJointCount: brokenJoints,
      totalKineticEnergy: totalKE,
      totalRotationalEnergy: totalRotKE,
      maxImpulseThisStep: maxImpulseOverall,
    };
  }

  private detectAllCollisions(): ContactManifold[] {
    const manifolds: ContactManifold[] = [];

    // Precompute world transforms and AABBs for all colliders
    const entries: {
      body: RigidBody;
      collider: import('./core/Shape').ColliderInstance;
      tf: import('./collision/Contact').WorldTransform;
      aabb: import('./collision/AABB').AABB;
    }[] = [];

    for (const body of this.bodies) {
      for (const col of body.colliders) {
        const tf = computeColliderWorldTransform(body.position, body.orientation, col);
        const aabb = computeColliderAABB(col, tf);
        // Speculative broad-phase margin for fast articulated weapons (prevents floor/enemy tunneling!)
        if (col.tag === 'player-weapon' || col.tag === 'enemy-weapon') {
          const pad = 0.09;
          aabb.minX -= pad; aabb.minY -= pad; aabb.minZ -= pad;
          aabb.maxX += pad; aabb.maxY += pad; aabb.maxZ += pad;
        }
        entries.push({ body, collider: col, tf, aabb });
      }
    }

    // Build set of non-colliding body pairs connected by active joints
    const joinedPairs = new Set<string>();
    for (const j of this.joints) {
      if (j.broken) continue;
      const a = j.bodyA.id < j.bodyB.id ? j.bodyA.id : j.bodyB.id;
      const b = j.bodyA.id < j.bodyB.id ? j.bodyB.id : j.bodyA.id;
      joinedPairs.add(`${a}::${b}`);
    }

    const n = entries.length;
    for (let i = 0; i < n; i++) {
      const eA = entries[i];
      for (let j = i + 1; j < n; j++) {
        const eB = entries[j];

        // Skip same body
        if (eA.body === eB.body) continue;
        // Skip static-static
        if (eA.body.type === 'static' && eB.body.type === 'static') continue;
        // Collision group/mask filter
        if (
          (eA.body.collisionGroup & eB.body.collisionMask) === 0 ||
          (eB.body.collisionGroup & eA.body.collisionMask) === 0
        ) {
          continue;
        }
        // Skip bodies connected by an unbroken joint
        const pKey =
          eA.body.id < eB.body.id
            ? `${eA.body.id}::${eB.body.id}`
            : `${eB.body.id}::${eA.body.id}`;
        if (joinedPairs.has(pKey)) continue;

        // Broad-phase AABB overlap
        if (!aabbOverlap(eA.aabb, eB.aabb)) continue;

        // Narrow-phase 3D SAT collision
        const manifold = detectCollision(
          eA.body,
          eA.collider,
          eA.tf,
          eB.body,
          eB.collider,
          eB.tf
        );
        if (manifold && manifold.points.length > 0) {
          manifolds.push(manifold);
        }
      }
    }

    return manifolds;
  }
}
