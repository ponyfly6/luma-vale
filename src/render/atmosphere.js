import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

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

export class Atmosphere {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.phase = 0.36;
    this.disposed = false;
    this._previousBackground = scene.background;
    this._previousFog = scene.fog;

    this.skyColor = new THREE.Color();
    this.fogColor = new THREE.Color();
    this._hemiSkyColor = new THREE.Color();
    this._hemiGroundColor = new THREE.Color();
    this._warmSun = new THREE.Color(0xffb27a);
    this._daySun = new THREE.Color(0xfff3d0);

    this.hemisphereLight = new THREE.HemisphereLight(0xccecff, 0x4f5847, 0.9);
    this.hemisphereLight.name = 'atmosphere-hemisphere';
    this.scene.add(this.hemisphereLight);

    this.directionalLight = new THREE.DirectionalLight(0xfff0c4, 1.35);
    this.directionalLight.name = 'atmosphere-sunlight';
    this.directionalLight.castShadow = true;
    this.directionalLight.shadow.mapSize.set(1024, 1024);
    this.directionalLight.shadow.camera.near = 1;
    this.directionalLight.shadow.camera.far = 190;
    this.directionalLight.shadow.bias = -0.00045;
    this.directionalLight.shadow.normalBias = 0.035;
    this.directionalLight.target.position.set(0, 0, 0);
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

    this.fog = new THREE.Fog(0xa9c5ca, 26, 100);
    this.scene.fog = this.fog;
    this.scene.background = this.skyColor;
    this.resizeShadowBounds(56);
    this.update(0);
  }

  resizeShadowBounds(size) {
    const worldSize = Number.isFinite(Number(size)) ? Math.max(16, Number(size)) : 56;
    const extent = THREE.MathUtils.clamp(worldSize * 0.62, 18, 72);
    const camera = this.directionalLight.shadow.camera;
    camera.left = -extent;
    camera.right = extent;
    camera.top = extent;
    camera.bottom = -extent;
    camera.updateProjectionMatrix();
    this.fog.far = Math.max(82, worldSize * 1.7);
    this.fog.near = Math.max(18, this.fog.far * 0.28);
  }

  update(delta = 0) {
    if (this.disposed) {
      const phase = this.phase;
      const label = 'Night';
      return { phase, label };
    }

    const elapsed = Number.isFinite(delta) ? Math.max(0, delta) : 0;
    this.phase = (this.phase + elapsed / DAY_LENGTH_SECONDS) % 1;
    const phase = this.phase;
    const solarAngle = phase * TAU - Math.PI / 2;
    const solarHeight = Math.sin(solarAngle);
    const daylight = THREE.MathUtils.smoothstep(solarHeight, -0.16, 0.22);
    const horizonWarmth = 1 - THREE.MathUtils.smoothstep(Math.abs(solarHeight), 0.05, 0.48);
    const radius = 88;

    this.sun.position.set(
      Math.cos(solarAngle) * radius,
      solarHeight * radius,
      Math.cos(solarAngle + 0.65) * radius * 0.28,
    );
    this.moon.position.copy(this.sun.position).multiplyScalar(-1);
    this.sun.visible = solarHeight > -0.2;
    this.moon.visible = solarHeight < 0.32;

    this.directionalLight.position.copy(this.sun.position).multiplyScalar(0.62);
    this.directionalLight.intensity = 0.025 + daylight * 1.42;
    this.directionalLight.color.copy(this._daySun).lerp(this._warmSun, horizonWarmth * 0.82);
    this.hemisphereLight.intensity = 0.2 + daylight * 0.82;

    interpolatePalette(phase, 'sky', this.skyColor);
    interpolatePalette(phase, 'fog', this.fogColor);
    interpolatePalette(phase, 'hemiSky', this._hemiSkyColor);
    interpolatePalette(phase, 'hemiGround', this._hemiGroundColor);
    this.hemisphereLight.color.copy(this._hemiSkyColor);
    this.hemisphereLight.groundColor.copy(this._hemiGroundColor);
    this.fog.color.copy(this.fogColor);
    this.starMaterial.opacity = THREE.MathUtils.smoothstep(1 - daylight, 0.35, 0.9) * 0.92;
    this.stars.rotation.y += elapsed * 0.006;
    this.renderer?.setClearColor?.(this.skyColor, 1);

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
    this.scene.remove(
      this.hemisphereLight,
      this.directionalLight,
      this.directionalLight.target,
      this.sun,
      this.moon,
      this.stars,
    );
    this.celestialGeometry.dispose();
    this.sunMaterial.dispose();
    this.moonMaterial.dispose();
    this.starGeometry.dispose();
    this.starMaterial.dispose();
    if (this.scene.fog === this.fog) this.scene.fog = this._previousFog;
    if (this.scene.background === this.skyColor) this.scene.background = this._previousBackground;
  }
}
