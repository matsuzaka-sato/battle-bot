import { Vec3 } from '../math/Vec3';
import { Quat } from '../math/Quat';
import { RigidBody } from '../core/RigidBody';
import { ColliderInstance } from '../core/Shape';

export interface WorldTransform {
  position: Vec3;
  orientation: Quat;
}

export interface ContactPoint {
  /** Contact point in world coordinates */
  position: Vec3;
  /** Local contact point on body A (for warm-starting matching) */
  localA: Vec3;
  /** Local contact point on body B */
  localB: Vec3;
  /** Penetration depth (> 0 means overlapping) */
  penetration: number;
  /** Cached accumulated normal impulse (for warm starting) */
  normalImpulse: number;
  /** Cached accumulated tangent impulses */
  tangentImpulse1: number;
  tangentImpulse2: number;
}

export interface ContactManifold {
  /** Unique pair key: bodyA.id|colA.id::bodyB.id|colB.id */
  key: string;
  /** Fast numeric pair ID for zero-allocation warm cache & deterministic solve ordering */
  pairId?: number;
  bodyA: RigidBody;
  bodyB: RigidBody;
  colliderA: ColliderInstance;
  colliderB: ColliderInstance;
  /** Contact normal pointing from body A toward body B */
  normal: Vec3;
  /** Combined friction coefficient sqrt(muA * muB) */
  friction: number;
  /** Combined restitution coefficient max(eA, eB) */
  restitution: number;
  points: ContactPoint[];
}

export interface CollisionImpactEvent {
  bodyA: RigidBody;
  bodyB: RigidBody;
  colliderA: ColliderInstance;
  colliderB: ColliderInstance;
  point: Vec3;
  normal: Vec3;
  /** Normal impulse magnitude in N*s */
  normalImpulse: number;
  /** Tangential shear/friction impulse magnitude in N*s (measures spinner slicing / grinding force) */
  tangentialImpulse?: number;
  /** Relative approach speed along normal in m/s */
  impactSpeed: number;
}
