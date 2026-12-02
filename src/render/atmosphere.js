import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

import { createRng } from '../core/random.js';
import { SkyFlock } from './creature.js';

const CLOUD_SPAN = 220;
const SHADOW_EXTENT = 36;
const DAY_LENGTH_SECONDS = 150;
const TAU = Math.PI * 2;
const SKY_STOPS = [
  { phase: 0, sky: 0x071326, fog: 0x0b1930, hemiSky: 0x526287, hemiGround: 0x171a25 },
  { phase: 0.19, sky: 0x111f3b, fog: 0x25304a, hemiSky: 0x69789a, hemiGround: 0x2d2930 },
  { phase: 0.25, sky: 0xed9b70, fog: 0xc67e69, hemiSky: 0xffc49b, hemiGround: 0x5e493f },
  { phase: 0.34, sky: 0x74b8dc, fog: 0xa9c5ca, hemiSky: 0xc9ebff, hemiGround: 0x5c674f },
  { phase: 0.64, sky: 0x6eb5df, fog: 0xa4c4ca, hemiSky: 0xc8e9ff, hemiGround: 0x5a654d },
  { phase: 0.75, sky: 0xd67878, fog: 0xa76b70, hemiSky: 0xffb58e, hemiGround: 0x59413f },
  { phase: 0.82, sky: 0x121d39, fog: 0x242b42, hemiSky: 0x657293, hemiGround: 0x292731 },
  { phase: 1, sky: 0x071326, fog: 0x0b1930, hemiSky: 0x526287, hemiGround: 0x171a25 },
].map((stop) => ({
  ...stop,
  sky: new THREE.Color(stop.sky),
  fog: new THREE.Color(stop.fog),
  hemiSky: new THREE.Color(stop.hemiSky),
  hemiGround: new THREE.Color(stop.hemiGround),
}));

function interpolatePalette(phase, key, target) {
  let upperIndex = SKY_STOPS.findIndex((stop) => phase <= stop.phase);
  if (upperIndex <= 0) upperIndex = 1;
  const lower = SKY_STOPS[upperIndex - 1];
  const upper = SKY_STOPS[upperIndex];
  const span = Math.max(0.0001, upper.phase - lower.phase);
  const amount = THREE.MathUtils.smoothstep((phase - lower.phase) / span, 0, 1);
  return target.copy(lower[key]).lerp(upper[key], amount);
}

function makeStarGeometry(count = 560, radius = 92) {
  let state = 0xa341316c;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const positions = new Float32Array(count * 3);

  for (let index = 0; index < count; index += 1) {
    const y = random() * 2 - 1;
    const angle = random() * TAU;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const distance = radius * (0.86 + random() * 0.14);
    positions[index * 3] = Math.cos(angle) * ring * distance;
    positions[index * 3 + 1] = y * distance;
    positions[index * 3 + 2] = Math.sin(angle) * ring * distance;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geometry;
}

function makeOceanGeometry(worldSize) {
  // After rotation the shape's positive Y faces world -Z.
  const half = worldSize / 2;
  const outer = 360;
  const shape = new THREE.Shape();
  shape.moveTo(-outer, -outer);
  shape.lineTo(outer, -outer);
  shape.lineTo(outer, outer);
  shape.lineTo(-outer, outer);
  shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-half - 0.5, -half + 0.5);
  hole.lineTo(-half - 0.5, half + 0.5);
  hole.lineTo(half - 0.5, half + 0.5);
  hole.lineTo(half - 0.5, -half + 0.5);
  hole.closePath();
  shape.holes.push(hole);
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

function makeFireflyGeometry(worldSize, world) {
  const count = 90;
  const random = createRng('vale-fireflies');
  const basePositions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const x = (random() - 0.5) * worldSize * 0.93;
    const z = (random() - 0.5) * worldSize * 0.93;
    const surface = world?.getSurfaceY(Math.round(x), Math.round(z), { includeWater: true }) ?? 0;
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = Math.max(surface + 1.8, 9.6 + random() * 9.8);
    basePositions[i * 3 + 2] = z;
    phases[i] = random() * TAU;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(basePositions.slice(), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += 1.4;
  return { geometry, basePositions, phases };
}

export class Atmosphere {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.phase = 0.36;
    this.timePaused = false;
    this.underwater = false;
    this.elapsed = 0;
    this.nightFactor = 0;
    this.disposed = false;
    this._previousBackground = scene.background;
    this._previousFog = scene.fog;

    this.skyColor = new THREE.Color();
    this.fogColor = new THREE.Color();
    this._underwaterFogColor = new THREE.Color(0x164a6a);
    this._hemiSkyColor = new THREE.Color();
    this._hemiGroundColor = new THREE.Color();
    this._warmSun = new THREE.Color(0xffb27a);
    this._daySun = new THREE.Color(0xfff3d0);
    this._cloudColor = new THREE.Color();
    this._cloudDay = new THREE.Color(0xf6f9fc);
    this._cloudNight = new THREE.Color(0x1e2c48);
    this._cloudWarm = new THREE.Color(0xffc9a3);
    this._oceanDay = new THREE.Color(0x2a76b5);
    this._oceanNight = new THREE.Color(0x0b1f3a);
    this._defaultFogNear = 26;
    this._defaultFogFar = 100;

    this.hemisphereLight = new THREE.HemisphereLight(0xccecff, 0x4f5847, 0.9);
    this.hemisphereLight.name = 'atmosphere-hemisphere';
    this.scene.add(this.hemisphereLight);

    this.directionalLight = new THREE.DirectionalLight(0xfff0c4, 1.35);
    this.directionalLight.name = 'atmosphere-sunlight';
    this.directionalLight.castShadow = true;
    this.directionalLight.shadow.mapSize.set(2048, 2048);
    this.directionalLight.shadow.camera.near = 1;
    this.directionalLight.shadow.camera.far = 190;
    this.directionalLight.shadow.bias = -0.00038;
    this.directionalLight.shadow.normalBias = 0.03;
    this.followCamera = scene.children.find((child) => child.isPerspectiveCamera);
    this.shadowFocus = new THREE.Vector3(0, 16, 0);
    this._sunDirection = new THREE.Vector3();
    this._shadowRight = new THREE.Vector3();
    this._shadowUp = new THREE.Vector3();
    this.scene.add(this.directionalLight, this.directionalLight.target);

    if (this.renderer?.shadowMap) {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    this.celestialGeometry = new THREE.SphereGeometry(3.15, 16, 10);
    this.sunMaterial = new THREE.MeshBasicMaterial({ color: 0xfff1ad, fog: false, toneMapped: false });
    this.moonMaterial = new THREE.MeshBasicMaterial({ color: 0xdde8d7, fog: false, toneMapped: false });
    this.sun = new THREE.Mesh(this.celestialGeometry, this.sunMaterial);
    this.sun.name = 'procedural-sun';
    this.moon = new THREE.Mesh(this.celestialGeometry, this.moonMaterial);
    this.moon.name = 'procedural-moon';
    this.moon.scale.setScalar(0.72);
    this.scene.add(this.sun, this.moon);

    this.starGeometry = makeStarGeometry();
    this.starMaterial = new THREE.PointsMaterial({
      color: 0xdde8ff,
      size: 0.62,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this.stars = new THREE.Points(this.starGeometry, this.starMaterial);
    this.stars.name = 'procedural-stars';
    this.scene.add(this.stars);

    this._initOceanAndClouds();
    this._initFireflies();

    this.fog = new THREE.Fog(0xa9c5ca, 26, 100);
    this.scene.fog = this.fog;
    this.scene.background = this.skyColor;
    this._onWorldReady = ({ world }) => {
      this.resizeShadowBounds(world.size, world);
      this.setWaterLevel(world.waterLevel);
      this.flock?.dispose();
      this.flock = new SkyFlock(this.scene, world.size, world.seed);
    };
    this.scene.addEventListener('voxel-world-ready', this._onWorldReady);
    this.resizeShadowBounds(40);
    this.update(0);
  }

  _initOceanAndClouds() {
    this.oceanMaterial = new THREE.MeshLambertMaterial({
      color: 0x2a76b5,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.ocean = new THREE.Mesh(new THREE.BufferGeometry(), this.oceanMaterial);
    this.ocean.name = 'distant-ocean';
    this.ocean.position.y = 7.35;
    this.ocean.renderOrder = 1;
    this.scene.add(this.ocean);

    // Drifting procedural voxel clouds
    this.cloudGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.cloudMaterial = new THREE.MeshLambertMaterial({
      color: 0xf6f9fc,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
    const random = createRng('vale-clouds');
    this.cloudDefs = [];
    for (let i = 0; i < 18; i += 1) {
      const x = ((i % 6 + random()) / 6 - 0.5) * CLOUD_SPAN;
      const z = ((Math.floor(i / 6) + random()) / 3 - 0.5) * CLOUD_SPAN;
      const y = 37 + random() * 5;
      const sx = 7 + random() * 10;
      const sz = 4 + random() * 4;
      this.cloudDefs.push(
        { x, y, z, offset: 0, sx, sy: 1.4, sz },
        { x, y: y + 1.2, z: z + 0.7, offset: sx * 0.13, sx: sx * 0.58, sy: 1.6, sz: sz * 0.72 },
        { x, y: y + 0.3, z: z - 1.3, offset: -sx * 0.32, sx: sx * 0.52, sy: 1.1, sz: sz * 0.83 },
      );
    }
    this.clouds = new THREE.InstancedMesh(this.cloudGeometry, this.cloudMaterial, this.cloudDefs.length);
    this.clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.clouds.name = 'procedural-clouds';
    this.clouds.frustumCulled = false;
    this._cloudDummy = new THREE.Object3D();
    this._syncClouds();
    this.scene.add(this.clouds);
  }

  _initFireflies() {
    this.fireflyMaterial = new THREE.PointsMaterial({
      color: 0xffdf89,
      size: 0.34,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    this.fireflies = new THREE.Points(new THREE.BufferGeometry(), this.fireflyMaterial);
    this.fireflies.name = 'vale-fireflies';
    this.scene.add(this.fireflies);
  }

  _syncClouds() {
    if (!this.clouds) return;
    const span = CLOUD_SPAN;
    const drift = this.elapsed * 0.48;
    for (let i = 0; i < this.cloudDefs.length; i += 1) {
      const def = this.cloudDefs[i];
      const wrappedX = ((def.x + drift + span * 0.5) % span + span) % span - span * 0.5;
      this._cloudDummy.position.set(wrappedX + def.offset, def.y, def.z);
      this._cloudDummy.scale.set(def.sx, def.sy, def.sz);
      this._cloudDummy.updateMatrix();
      this.clouds.setMatrixAt(i, this._cloudDummy.matrix);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  setWaterLevel(waterLevel) {
    if (this.ocean && Number.isFinite(waterLevel)) {
      this.ocean.position.y = waterLevel + 0.35;
    }
  }

  setUnderwater(underwater) {
    this.underwater = Boolean(underwater);
  }

  setPhase(phase) {
    if (Number.isFinite(phase)) {
      this.phase = ((phase % 1) + 1) % 1;
    }
  }

  advancePeriod() {
    const stops = [0.25, 0.45, 0.74, 0.96];
    const next = stops.find((stop) => stop > this.phase + 0.03) ?? stops[0];
    this.phase = next;
    return this.update(0);
  }

  resizeShadowBounds(worldSize, world = null) {
    if (!Number.isFinite(worldSize) || worldSize <= 0) return;
    if (this.worldSize !== worldSize) {
      this.ocean.geometry.dispose();
      this.ocean.geometry = makeOceanGeometry(worldSize);
    }
    if (this.worldSize !== worldSize || world) {
      this.fireflies.geometry.dispose();
      const swarm = makeFireflyGeometry(worldSize, world);
      this.fireflies.geometry = swarm.geometry;
      this.fireflyBase = swarm.basePositions;
      this.fireflyPhases = swarm.phases;
    }
    this.worldSize = worldSize;
    const camera = this.directionalLight.shadow.camera;
    camera.left = -SHADOW_EXTENT;
    camera.right = SHADOW_EXTENT;
    camera.top = SHADOW_EXTENT;
    camera.bottom = -SHADOW_EXTENT;
    camera.updateProjectionMatrix();
    this._defaultFogFar = Math.max(115, worldSize * 1.45);
    this._defaultFogNear = this._defaultFogFar * 0.34;
    if (!this.underwater) {
      this.fog.far = this._defaultFogFar;
      this.fog.near = this._defaultFogNear;
    }
  }

  updateShadowFocus(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const light = this.directionalLight;
    this.shadowFocus.set(x, 16, z);
    const direction = this._sunDirection.copy(this.sun.position).normalize();
    const right = this._shadowRight.crossVectors(light.up, direction).normalize();
    const up = this._shadowUp.crossVectors(direction, right);
    const texel = (2 * SHADOW_EXTENT) / light.shadow.mapSize.x;
    const u = this.shadowFocus.dot(right);
    const v = this.shadowFocus.dot(up);
    // Stabilize the projection in the shadow camera's own pixel grid.
    light.target.position.copy(this.shadowFocus)
      .addScaledVector(right, Math.round(u / texel) * texel - u)
      .addScaledVector(up, Math.round(v / texel) * texel - v);
    light.position.copy(light.target.position).addScaledVector(direction, 88);
  }

  update(delta = 0) {
    if (this.disposed) {
      const phase = this.phase;
      const label = 'Night';
      return { phase, label };
    }

    const elapsed = Number.isFinite(delta) ? Math.max(0, delta) : 0;
    this.elapsed += elapsed;
    this.flock?.update(elapsed);
    if (!this.timePaused) {
      this.phase = (this.phase + elapsed / DAY_LENGTH_SECONDS) % 1;
    }
    const phase = this.phase;
    const solarAngle = phase * TAU - Math.PI / 2;
    const solarHeight = Math.sin(solarAngle);
    const daylight = THREE.MathUtils.smoothstep(solarHeight, -0.16, 0.22);
    const horizonWarmth = 1 - THREE.MathUtils.smoothstep(Math.abs(solarHeight), 0.05, 0.48);
    const radius = 88;
    this.nightFactor = 1 - daylight;

    this.sun.position.set(
      Math.cos(solarAngle) * radius,
      solarHeight * radius,
      Math.cos(solarAngle + 0.65) * radius * 0.28,
    );
    this.moon.position.copy(this.sun.position).multiplyScalar(-1);
    this.sun.visible = solarHeight > -0.2;
    this.moon.visible = solarHeight < 0.32;

    const focus = this.followCamera?.position ?? this.shadowFocus;
    this.updateShadowFocus(focus.x, focus.z);
    this.directionalLight.intensity = 0.03 + daylight * 1.42;
    this.directionalLight.color.copy(this._daySun).lerp(this._warmSun, horizonWarmth * 0.82);
    this.hemisphereLight.intensity = 0.22 + daylight * 0.82;

    interpolatePalette(phase, 'sky', this.skyColor);
    interpolatePalette(phase, 'fog', this.fogColor);
    interpolatePalette(phase, 'hemiSky', this._hemiSkyColor);
    interpolatePalette(phase, 'hemiGround', this._hemiGroundColor);
    this.hemisphereLight.color.copy(this._hemiSkyColor);
    this.hemisphereLight.groundColor.copy(this._hemiGroundColor);

    if (this.underwater) {
      this.fog.color.copy(this._underwaterFogColor);
      this.fog.near = 1.2;
      this.fog.far = 16;
      this.renderer?.setClearColor?.(this._underwaterFogColor, 1);
      this.scene.background = this._underwaterFogColor;
    } else {
      this.fog.color.copy(this.fogColor);
      this.fog.near = this._defaultFogNear;
      this.fog.far = this._defaultFogFar;
      this.renderer?.setClearColor?.(this.skyColor, 1);
      this.scene.background = this.skyColor;
    }

    // Update distant ocean, clouds, stars, and fireflies
    if (this.oceanMaterial) {
      this.oceanMaterial.color.copy(this._oceanNight).lerp(this._oceanDay, daylight);
    }
    if (this.cloudMaterial) {
      this._cloudColor.copy(this._cloudNight).lerp(this._cloudDay, daylight);
      this._cloudColor.lerp(this._cloudWarm, horizonWarmth * 0.45);
      this.cloudMaterial.color.copy(this._cloudColor);
      this._syncClouds();
    }

    this.starMaterial.opacity = THREE.MathUtils.smoothstep(1 - daylight, 0.35, 0.9) * 0.92;
    this.stars.rotation.y += elapsed * 0.006;

    if (this.fireflies) {
      const fireflyGlow = THREE.MathUtils.smoothstep(1 - daylight, 0.25, 0.8);
      this.fireflyMaterial.opacity = fireflyGlow * (0.72 + Math.sin(this.elapsed * 2.4) * 0.2);
      this.fireflies.visible = fireflyGlow > 0.01;
      if (this.fireflies.visible) {
        const attr = this.fireflies.geometry.getAttribute('position');
        for (let i = 0; i < this.fireflyPhases.length; i += 1) {
          const p = this.fireflyPhases[i];
          const bx = this.fireflyBase[i * 3];
          const by = this.fireflyBase[i * 3 + 1];
          const bz = this.fireflyBase[i * 3 + 2];
          attr.setXYZ(
            i,
            bx + Math.sin(this.elapsed * 0.55 + p) * 0.85,
            by + Math.sin(this.elapsed * 1.15 + p * 1.7) * 0.55,
            bz + Math.cos(this.elapsed * 0.5 + p * 0.8) * 0.85,
          );
        }
        attr.needsUpdate = true;
      }
    }

    let label;
    if (phase >= 0.2 && phase < 0.32) label = 'Dawn';
    else if (phase >= 0.32 && phase < 0.68) label = 'Day';
    else if (phase >= 0.68 && phase < 0.8) label = 'Dusk';
    else label = 'Night';
    return { phase, label };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.removeEventListener('voxel-world-ready', this._onWorldReady);
    this.flock?.dispose();
    this.scene.remove(
      this.hemisphereLight,
      this.directionalLight,
      this.directionalLight.target,
      this.sun,
      this.moon,
      this.stars,
      this.ocean,
      this.clouds,
      this.fireflies,
    );
    this.celestialGeometry.dispose();
    this.sunMaterial.dispose();
    this.moonMaterial.dispose();
    this.starGeometry.dispose();
    this.starMaterial.dispose();
    this.directionalLight.shadow.dispose();
    this.ocean.geometry.dispose();
    this.oceanMaterial?.dispose();
    this.cloudGeometry?.dispose();
    this.cloudMaterial?.dispose();
    this.clouds?.dispose?.();
    this.fireflies.geometry.dispose();
    this.fireflyMaterial?.dispose();
    if (this.scene.fog === this.fog) this.scene.fog = this._previousFog;
    if (this.scene.background === this.skyColor || this.scene.background === this._underwaterFogColor) {
      this.scene.background = this._previousBackground;
    }
  }
}
