import { BLOCK_DEFS } from '../core/blocks.js';

function hexToRgb(hex) {
  const clean = String(hex ?? '#68a84f').replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

export class MiniMapRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas?.getContext?.('2d') ?? null;
    this.terrainCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this.terrainCtx = this.terrainCanvas?.getContext?.('2d') ?? null;
    this.worldSize = 0;
    this.halfSize = 0;
    this.imageData = null;
    this.visible = true;
    this.elapsed = 0;
  }

  setVisible(visible) {
    this.visible = Boolean(visible);
    if (this.canvas?.parentElement) {
      this.canvas.parentElement.classList.toggle('is-hidden', !this.visible);
    }
  }

  rebuildTerrain(world) {
    if (!this.terrainCanvas || !this.terrainCtx || !world) return;
    this.worldSize = world.size;
    this.halfSize = world.halfSize;
    this.terrainCanvas.width = world.size;
    this.terrainCanvas.height = world.size;
    this.imageData = this.terrainCtx.createImageData(world.size, world.size);

    for (let z = -world.halfSize; z < world.halfSize; z += 1) {
      for (let x = -world.halfSize; x < world.halfSize; x += 1) {
        this._paintCell(world, x, z);
      }
    }

    this.terrainCtx.putImageData(this.imageData, 0, 0);
  }

  updateCell(world, x, z) {
    if (!this.imageData || !this.terrainCtx || !world || !world.inBounds(x, z)) return;
    this._paintCell(world, x, z);
    this.terrainCtx.putImageData(this.imageData, 0, 0);
  }

  _paintCell(world, x, z) {
    const px = x + world.halfSize;
    const pz = z + world.halfSize;
    const offset = (pz * world.size + px) * 4;
    const summary = world.getColumnSummary?.(x, z);
    const type = summary?.type;
    const y = summary?.y ?? 0;

    if (!type) {
      this.imageData.data[offset] = 15;
      this.imageData.data[offset + 1] = 28;
      this.imageData.data[offset + 2] = 44;
      this.imageData.data[offset + 3] = 255;
      return;
    }

    const base = hexToRgb(BLOCK_DEFS[type]?.color ?? '#68a84f');
    let shade = 0;
    if (type === 'water') {
      const floorY = world.getSurfaceY(x, z, { includeWater: false });
      const depth = Math.max(0, world.waterLevel - floorY);
      shade = -Math.min(42, depth * 7);
    } else {
      const northY = world.inBounds(x, z - 1) ? (world.getColumnSummary?.(x, z - 1)?.y ?? y) : y;
      const westY = world.inBounds(x - 1, z) ? (world.getColumnSummary?.(x - 1, z)?.y ?? y) : y;
      const slope = (y - northY) * 10 + (y - westY) * 8;
      const altitude = ((y - world.waterLevel) / Math.max(1, world.maxHeight - world.waterLevel)) * 28;
      shade = Math.max(-36, Math.min(44, slope + altitude));
    }

    this.imageData.data[offset] = clampByte(base[0] + shade);
    this.imageData.data[offset + 1] = clampByte(base[1] + shade);
    this.imageData.data[offset + 2] = clampByte(base[2] + shade);
    this.imageData.data[offset + 3] = 255;
  }

  render(delta, { player, creatures = [], lanterns = [] } = {}) {
    if (!this.visible || !this.ctx || !this.canvas || !this.terrainCanvas || !this.worldSize) return;
    this.elapsed += delta;
    if (this.elapsed < 0.05) return;
    this.elapsed = 0;

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.terrainCanvas, 0, 0, w, h);

    const scaleX = w / this.worldSize;
    const scaleZ = h / this.worldSize;
    const toMapX = (wx) => (wx + this.halfSize + 0.5) * scaleX;
    const toMapY = (wz) => (wz + this.halfSize + 0.5) * scaleZ;

    // Lantern / shrine markers
    ctx.fillStyle = '#ffd479';
    for (let i = 0; i < lanterns.length; i += 1) {
      const pos = lanterns[i];
      if (pos.type && pos.type !== 'lantern') continue;
      const mx = toMapX(pos.x);
      const my = toMapY(pos.z);
      ctx.beginPath();
      ctx.arc(mx, my, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Mossling markers
    ctx.fillStyle = '#d9ff77';
    for (const creature of creatures) {
      const pos = creature?.root?.position;
      if (!pos) continue;
      ctx.fillRect(toMapX(pos.x) - 1.5, toMapY(pos.z) - 1.5, 3, 3);
    }

    // Player arrow
    if (player?.position) {
      const px = toMapX(player.position.x);
      const py = toMapY(player.position.z);
      const heading = Math.atan2(-Math.sin(player.yaw), -Math.cos(player.yaw));

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(heading);
      ctx.fillStyle = '#fff9e9';
      ctx.strokeStyle = '#090c09';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(4.5, 4.5);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4.5, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}
