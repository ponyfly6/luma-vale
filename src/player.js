import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import {
  DEFAULT_PLAYER_SIZE,
  collidesAt,
  playerAABB,
} from './core/collision.js';

const UP = new THREE.Vector3(0, 1, 0);
const MOVE_FORWARD = new THREE.Vector3();
const MOVE_RIGHT = new THREE.Vector3();
const MOVE_VECTOR = new THREE.Vector3();

export class FirstPersonPlayer {
  constructor(camera, world, spawn) {
    this.camera = camera;
    this.world = world;
    this.spawn = new THREE.Vector3(spawn.x, spawn.y, spawn.z);
    this.position = this.spawn.clone();
    this.velocity = new THREE.Vector3();
    this.size = { ...DEFAULT_PLAYER_SIZE };
    this.eyeHeight = 1.58;
    this.walkSpeed = 5.25;
    this.sprintSpeed = 7.1;
    this.jumpSpeed = 7.4;
    this.gravity = 22;
    this.yaw = 0;
    this.pitch = 0;
    this.grounded = false;
    this.enabled = false;
    this.keys = new Set();
    this.bobTime = 0;
    this.stepAmount = 0;

    this.camera.rotation.order = 'YXZ';
    this.syncCamera();
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.velocity.x = 0;
      this.velocity.z = 0;
    }
  }

  setKey(code, pressed) {
    if (pressed) this.keys.add(code);
    else this.keys.delete(code);
  }

  handleMouseMove(movementX, movementY) {
    if (!this.enabled) return;
    const sensitivity = 0.00215;
    this.yaw -= movementX * sensitivity;
    this.pitch -= movementY * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI * 0.495, Math.PI * 0.495);
  }

  tryJump() {
    if (!this.enabled || !this.grounded) return false;
    this.velocity.y = this.jumpSpeed;
    this.grounded = false;
    return true;
  }

  getAABB() {
    return playerAABB(this.position, this.size);
  }

  teleport(position, updateSpawn = false) {
    this.position.set(position.x, position.y, position.z);
    this.velocity.set(0, 0, 0);
    if (updateSpawn) this.spawn.copy(this.position);
    this.syncCamera();
  }

  update(delta) {
    const dt = Math.min(delta, 0.1);
    const forwardInput = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
    const rightInput = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));

    MOVE_FORWARD.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    MOVE_RIGHT.crossVectors(MOVE_FORWARD, UP);
    MOVE_VECTOR.set(0, 0, 0)
      .addScaledVector(MOVE_FORWARD, forwardInput)
      .addScaledVector(MOVE_RIGHT, rightInput);
    if (MOVE_VECTOR.lengthSq() > 1) MOVE_VECTOR.normalize();

    const running = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const speed = running ? this.sprintSpeed : this.walkSpeed;
    if (this.enabled) {
      const responsiveness = this.grounded ? 18 : 7;
      const blend = 1 - Math.exp(-responsiveness * dt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, MOVE_VECTOR.x * speed, blend);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, MOVE_VECTOR.z * speed, blend);
    } else {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }

    this.velocity.y -= this.gravity * dt;
    this.grounded = false;
    const displacement = this.velocity.clone().multiplyScalar(dt);
    const steps = Math.max(1, Math.ceil(displacement.length() / 0.12));
    const step = displacement.multiplyScalar(1 / steps);

    for (let i = 0; i < steps; i += 1) {
      this.moveAxis('x', step.x);
      this.moveAxis('z', step.z);
      this.moveAxis('y', step.y);
    }

    const boundaryMin = -this.world.halfSize - 0.5 + this.size.radius;
    const boundaryMax = this.world.halfSize - 0.5 - this.size.radius;
    this.position.x = THREE.MathUtils.clamp(this.position.x, boundaryMin, boundaryMax);
    this.position.z = THREE.MathUtils.clamp(this.position.z, boundaryMin, boundaryMax);

    if (this.position.y < -12) this.teleport(this.spawn);

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && horizontalSpeed > 0.25 && this.enabled) {
      this.bobTime += dt * (running ? 12.5 : 9.5);
      this.stepAmount = THREE.MathUtils.lerp(this.stepAmount, 1, 1 - Math.exp(-10 * dt));
    } else {
      this.stepAmount = THREE.MathUtils.lerp(this.stepAmount, 0, 1 - Math.exp(-8 * dt));
    }

    this.syncCamera();
  }

  moveAxis(axis, amount) {
    if (amount === 0) return;
    this.position[axis] += amount;
    if (!collidesAt(this.world, this.position, this.size)) return;

    this.position[axis] -= amount;
    if (axis === 'y' && amount < 0) this.grounded = true;
    this.velocity[axis] = 0;
  }

  syncCamera() {
    const bob = Math.sin(this.bobTime) * 0.035 * this.stepAmount;
    const sway = Math.cos(this.bobTime * 0.5) * 0.006 * this.stepAmount;
    this.camera.position.set(
      this.position.x,
      this.position.y + this.eyeHeight + bob,
      this.position.z,
    );
    this.camera.rotation.set(this.pitch, this.yaw, sway, 'YXZ');
    this.camera.updateMatrixWorld();
  }
}
