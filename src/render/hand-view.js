import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

export class HandView {
  constructor(camera, voxelRenderer) {
    this.camera = camera;
    this.voxelRenderer = voxelRenderer;
    this.swingProgress = 1;
    this.bobPhase = 0;
    this.currentType = null;
    this.disposed = false;

    this.root = new THREE.Group();
    this.root.name = 'first-person-hand';
    this.geometry = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    this.fallbackMaterial = new THREE.MeshLambertMaterial({ color: 0xb88755 });
    this.mesh = new THREE.Mesh(this.geometry, this.fallbackMaterial);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 20;
    this.root.add(this.mesh);
    this.root.position.set(0.45, -0.32, -0.58);
    this.root.rotation.set(0.22, -0.62, 0.08);
    this.camera.add(this.root);
  }

  setBlock(type, hasCount = true) {
    if (this.disposed) return;
    if (type === this.currentType && this.mesh.visible === Boolean(type && hasCount)) return;
    this.currentType = type;

    if (!type || !hasCount) {
      this.mesh.visible = false;
      return;
    }

    const material = this.voxelRenderer?._makeMaterial?.(type);
    this.mesh.material = material ?? this.fallbackMaterial;
    this.mesh.visible = true;
  }

  triggerSwing() {
    this.swingProgress = 0;
  }

  update(delta, moveAmount = 0) {
    if (this.disposed || !this.mesh.visible) return;
    const dt = Math.min(Math.max(delta, 0), 0.1);
    this.bobPhase += dt * (2.2 + moveAmount * 7.2);

    if (this.swingProgress < 1) {
      this.swingProgress = Math.min(1, this.swingProgress + dt * 6.4);
    }
    const swing = Math.sin(this.swingProgress * Math.PI);
    const bobX = Math.cos(this.bobPhase * 0.5) * 0.016 * (0.2 + moveAmount);
    const bobY = Math.sin(this.bobPhase) * 0.018 * (0.25 + moveAmount);

    this.root.position.set(
      0.45 + bobX - swing * 0.08,
      -0.31 + bobY - swing * 0.06,
      -0.58 - swing * 0.09,
    );
    this.root.rotation.set(
      0.22 - swing * 0.65,
      -0.62 + swing * 0.24,
      0.08 + swing * 0.2,
    );
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.camera.remove(this.root);
    this.geometry.dispose();
    this.fallbackMaterial.dispose();
  }
}
