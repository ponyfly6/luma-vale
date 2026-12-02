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

const COYOTE_TIME = 0.11;
const JUMP_BUFFER_TIME = 0.12;
const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const BASE_FOV_BY_CAMERA = new WeakMap();

export class FirstPersonPlayer {
  constructor(camera, world, spawn, callbacks = {}) {
    this.camera = camera;
    // A new world reuses the same camera, possibly mid-sprint or mid-flight.
    this.baseFov = BASE_FOV_BY_CAMERA.get(camera) ?? (camera.fov || 72);
    BASE_FOV_BY_CAMERA.set(camera, this.baseFov);
    this.smoothedFov = camera.fov || this.baseFov;
    this.world = world;
    this.callbacks = callbacks;
    this.spawn = new THREE.Vector3(spawn.x, spawn.y, spawn.z);
    this.position = this.spawn.clone();
    this.velocity = new THREE.Vector3();
    this.size = { ...DEFAULT_PLAYER_SIZE };
    this.eyeHeight = 1.58;
    this.walkSpeed = 5.25;
    this.sprintSpeed = 7.1;
    this.swimSpeed = 3.5;
    this.flySpeed = 12.5;
    this.flyVerticalSpeed = 9.0;
    this.jumpSpeed = 7.4;
    this.gravity = 22;
    this.sensitivity = 1;
    this.yaw = 0;
    this.pitch = 0;
    this.bank = 0;
    this.grounded = false;
    this.inWater = false;
    this.underwater = false;
    this.creativeMode = false;
    this.flying = false;
    this.enabled = false;
    this.keys = new Set();
    this.bobTime = 0;
    this.stepAmount = 0;
    this.stepDistance = 0;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;

    this.camera.rotation.order = 'YXZ';
    this.syncCamera();
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.velocity.x = 0;
      this.velocity.z = 0;
      if (this.flying) this.velocity.y = 0;
    }
  }

  setSensitivity(multiplier) {
    if (Number.isFinite(Number(multiplier))) {
      this.sensitivity = THREE.MathUtils.clamp(Number(multiplier), 0.35, 2.2);
    }
  }

  setCreativeMode(enabled) {
    this.creativeMode = Boolean(enabled);
  }

  toggleFlight(force = !this.flying) {
    if (this.flying === Boolean(force)) return this.flying;
    this.flying = Boolean(force);
    if (this.flying) {
      this.velocity.y = 0;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
    }
    return this.flying;
  }

  setKey(code, pressed) {
    if (pressed) this.keys.add(code);
    else this.keys.delete(code);
  }

  handleMouseMove(movementX, movementY) {
    if (!this.enabled) return;
    const scale = 0.00215 * this.sensitivity;
    this.yaw -= movementX * scale;
    this.pitch -= movementY * scale;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -Math.PI * 0.495, Math.PI * 0.495);
  }

  tryJump() {
    if (!this.enabled) return false;
    if (this.flying) return false;
    if (this.inWater) {
      this.velocity.y = Math.max(this.velocity.y, 4.1);
      return true;
    }
    if (this.grounded || this.coyoteTimer > 0) {
      this.velocity.y = this.jumpSpeed;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.callbacks.onJump?.();
      return true;
    }
    this.jumpBufferTimer = JUMP_BUFFER_TIME;
    return false;
  }

  getAABB() {
    return playerAABB(this.position, this.size);
  }

  getCompassInfo() {
    const bearing = THREE.MathUtils.euclideanModulo(-this.yaw * 180 / Math.PI, 360);
    return {
      x: Math.round(this.position.x),
      y: Math.round(this.position.y),
      z: Math.round(this.position.z),
      headingDeg: Math.round(bearing) % 360,
      cardinal: COMPASS_POINTS[Math.round(bearing / 45) % 8],
    };
  }

  getGroundBlockType() {
    const x = Math.round(this.position.x);
    const y = Math.round(this.position.y - 0.55);
    const z = Math.round(this.position.z);
    return this.world.get(x, y, z) ?? 'grass';
  }

  teleport(position, updateSpawn = false) {
    this.position.set(position.x, position.y, position.z);
    this.velocity.set(0, 0, 0);
    if (updateSpawn) this.spawn.copy(this.position);
    this.syncCamera();
  }

  _sampleWaterState() {
    const x = Math.round(this.position.x);
    const z = Math.round(this.position.z);
    const feetBlock = this.world.get(x, Math.round(this.position.y + 0.15), z);
    const torsoBlock = this.world.get(x, Math.round(this.position.y + 0.85), z);
    const eyeBlock = this.world.get(x, Math.round(this.position.y + this.eyeHeight - 0.05), z);
    return {
      inWater: feetBlock === 'water' || torsoBlock === 'water',
      underwater: eyeBlock === 'water',
    };
  }

  update(delta) {
    const dt = Math.min(delta, 0.1);
    const wasGrounded = this.grounded;
    const wasInWater = this.inWater;
    const preFallVelocity = this.velocity.y;

    const waterState = this._sampleWaterState();
    this.inWater = waterState.inWater;
    this.underwater = waterState.underwater;
    if (this.inWater !== wasInWater) {
      this.callbacks.onWaterChange?.(this.inWater);
    }

    const forwardInput = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
    const rightInput = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));

    MOVE_FORWARD.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    MOVE_RIGHT.crossVectors(MOVE_FORWARD, UP);
    MOVE_VECTOR.set(0, 0, 0)
      .addScaledVector(MOVE_FORWARD, forwardInput)
      .addScaledVector(MOVE_RIGHT, rightInput);
    if (MOVE_VECTOR.lengthSq() > 1) MOVE_VECTOR.normalize();

    const shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const holdingDescend = this.enabled && this.flying && shift;
    const running = this.enabled && !this.flying && !this.inWater && shift;
    const holdingSpace = this.keys.has('Space');
    let speed = running ? this.sprintSpeed : this.walkSpeed;
    if (this.flying) speed = this.flySpeed;
    else if (this.inWater) speed = this.swimSpeed;

    if (this.enabled) {
      const responsiveness = this.flying ? 12 : this.inWater ? 8 : this.grounded ? 18 : 7;
      const blend = 1 - Math.exp(-responsiveness * dt);
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, MOVE_VECTOR.x * speed, blend);
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, MOVE_VECTOR.z * speed, blend);
    } else {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }

    if (this.flying) {
      const verticalInput = Number(holdingSpace) - Number(holdingDescend);
      const targetY = this.enabled ? verticalInput * this.flyVerticalSpeed : 0;
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, targetY, 1 - Math.exp(-12 * dt));
    } else if (this.inWater) {
      if (this.enabled && holdingSpace) {
        this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, 3.6, 1 - Math.exp(-9 * dt));
      } else {
        this.velocity.y -= this.gravity * 0.22 * dt;
        this.velocity.y = Math.max(this.velocity.y, -2.6);
      }
      this.velocity.y *= Math.exp(-2.8 * dt);
    } else {
      this.velocity.y -= this.gravity * dt;
    }

    this.grounded = false;
    const displacement = this.velocity.clone().multiplyScalar(dt);
    const steps = Math.max(1, Math.ceil(displacement.length() / 0.12));
    const step = displacement.multiplyScalar(1 / steps);

    let pushingShore = false;
    for (let i = 0; i < steps; i += 1) {
      const blockedX = this.moveAxis('x', step.x);
      const blockedZ = this.moveAxis('z', step.z);
      if ((blockedX && step.x * MOVE_VECTOR.x > 0) || (blockedZ && step.z * MOVE_VECTOR.z > 0)) {
        pushingShore = true;
      }
      this.moveAxis('y', step.y, holdingDescend);
    }
    if (this.enabled && !this.flying && holdingSpace && pushingShore) {
      // Carry the stroke past the waterline so it clears a one-block beach lip.
      const { x, y, z } = this.position;
      if (this.inWater || this.world.get(Math.round(x), Math.round(y - 0.55), Math.round(z)) === 'water') {
        this.velocity.y = Math.max(this.velocity.y, 5.8);
      }
    }
    const maxY = (this.world.maxHeight ?? 36) + 28;
    if (this.flying && this.position.y >= maxY) {
      this.position.y = maxY;
      this.velocity.y = Math.min(this.velocity.y, 0);
    }

    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
      if (!wasGrounded && !this.inWater && preFallVelocity < -4.2) {
        this.callbacks.onLand?.(this.getGroundBlockType());
      }
      if ((this.jumpBufferTimer > 0 || holdingSpace) && this.enabled && !this.flying) {
        this.tryJump();
      }
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    const boundaryMin = -this.world.halfSize - 0.5 + this.size.radius;
    const boundaryMax = this.world.halfSize - 0.5 - this.size.radius;
    this.position.x = THREE.MathUtils.clamp(this.position.x, boundaryMin, boundaryMax);
    this.position.z = THREE.MathUtils.clamp(this.position.z, boundaryMin, boundaryMax);

    if (this.position.y < -12) this.teleport(this.spawn);

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && horizontalSpeed > 0.25 && this.enabled && !this.flying) {
      this.bobTime += dt * (running ? 12.5 : 9.5);
      this.stepAmount = THREE.MathUtils.lerp(this.stepAmount, 1, 1 - Math.exp(-10 * dt));
      this.stepDistance += horizontalSpeed * dt;
      const stride = running ? 2.15 : 1.75;
      if (this.stepDistance >= stride) {
        this.stepDistance = 0;
        this.callbacks.onStep?.(this.inWater ? 'water' : this.getGroundBlockType());
      }
    } else {
      this.stepAmount = THREE.MathUtils.lerp(this.stepAmount, 0, 1 - Math.exp(-8 * dt));
      if (!this.grounded) this.stepDistance = 0;
    }

    const fastFlight = this.flying && horizontalSpeed > this.flySpeed * 0.65;
    const sprinting = running && this.grounded && horizontalSpeed > this.walkSpeed;
    let targetFov = this.baseFov;
    if (this.underwater) targetFov -= 4;
    else if (fastFlight) targetFov += 9;
    else if (sprinting) targetFov += 5.5;

    const cameraBlend = 1 - Math.exp(-8 * dt);
    const nextFov = THREE.MathUtils.lerp(this.smoothedFov, targetFov, cameraBlend);
    this.smoothedFov = nextFov;
    if (Math.abs(this.camera.fov - nextFov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
    const lateralSpeed = this.velocity.x * MOVE_RIGHT.x + this.velocity.z * MOVE_RIGHT.z;
    const targetBank = this.flying ? -0.045 * lateralSpeed / this.flySpeed : 0;
    this.bank = THREE.MathUtils.lerp(this.bank, targetBank, cameraBlend);
    this.syncCamera();
  }

  moveAxis(axis, amount, holdingDescend = false) {
    if (amount === 0) return false;
    this.position[axis] += amount;
    if (!collidesAt(this.world, this.position, this.size)) return false;

    this.position[axis] -= amount;
    if (axis === 'y' && amount < 0) {
      if (holdingDescend) this.flying = false;
      this.grounded = !this.flying;
    }
    this.velocity[axis] = 0;
    return true;
  }

  syncCamera() {
    const bob = Math.sin(this.bobTime) * 0.035 * this.stepAmount;
    const sway = Math.cos(this.bobTime * 0.5) * 0.006 * this.stepAmount;
    this.camera.position.set(
      this.position.x,
      this.position.y + this.eyeHeight + bob,
      this.position.z,
    );
    this.camera.rotation.set(this.pitch, this.yaw, sway + this.bank, 'YXZ');
    this.camera.updateMatrixWorld();
  }
}
