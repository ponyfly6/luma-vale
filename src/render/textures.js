import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

const SIZE = 16;

function pixelHash(x, y, seed) {
  let h = Math.imul(x + 37, 0x27d4eb2d) ^ Math.imul(y + 17, 0x165667b1) ^ Math.imul(seed, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 0xffffffff;
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function hexToRgb(hex) {
  const clean = String(hex).replace('#', '');
  const number = parseInt(clean, 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

function makeCanvas(painter) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(SIZE, SIZE);
  const data = image.data;

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const [r, g, b, a = 255] = painter(x, y);
      const offset = (y * SIZE + x) * 4;
      data[offset] = clampByte(r);
      data[offset + 1] = clampByte(g);
      data[offset + 2] = clampByte(b);
      data[offset + 3] = clampByte(a);
    }
  }

  ctx.putImageData(image, 0, 0);
  return canvas;
}

function toTexture(canvas, { repeat = false } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  texture.needsUpdate = true;
  return texture;
}

function shade(rgb, delta) {
  return [rgb[0] + delta, rgb[1] + delta, rgb[2] + delta];
}

function paintGrassTop(x, y) {
  const base = hexToRgb('#74b655');
  const n = pixelHash(x, y, 11);
  const n2 = pixelHash(x >> 1, y >> 1, 29);
  const delta = (n - 0.5) * 32 + (n2 - 0.5) * 14;
  return [base[0] + delta * 0.85, base[1] + delta, base[2] + delta * 0.65, 255];
}

function paintDirt(x, y, seed = 41) {
  const base = hexToRgb('#8a5c39');
  const n = pixelHash(x, y, seed);
  const pebble = pixelHash(x, y, seed + 13);
  if (pebble > 0.92) return [124, 118, 108, 255];
  if (pebble < 0.08) return [96, 62, 37, 255];
  const delta = (n - 0.5) * 28;
  return [...shade(base, delta), 255];
}

function paintGrassSide(x, y) {
  const overhang = 3 + Math.floor(pixelHash(x, 0, 77) * 3.2);
  if (y < overhang) {
    const top = paintGrassTop(x, y);
    if (y === overhang - 1) return [top[0] - 18, top[1] - 20, top[2] - 14, 255];
    return top;
  }
  if (y === overhang) {
    const dirt = paintDirt(x, y, 47);
    return [dirt[0] - 16, dirt[1] - 14, dirt[2] - 10, 255];
  }
  return paintDirt(x, y, 47);
}

function paintStone(x, y) {
  const base = hexToRgb('#828890');
  const band = Math.sin((y + pixelHash(x >> 2, y, 103) * 2) * 0.9) * 8;
  const n = (pixelHash(x, y, 109) - 0.5) * 28;
  const crack = pixelHash(x, y, 127) < 0.06 ? -24 : 0;
  return [...shade(base, band + n + crack), 255];
}

function paintStoneBrick(x, y) {
  const mortarY = y === 0 || y === 8;
  const row = y < 8 ? 0 : 1;
  const mortarX = row === 0 ? x === 0 || x === 8 : x === 4 || x === 12;
  if (mortarX || mortarY) {
    return [92, 97, 104, 255];
  }
  const base = hexToRgb('#959ba3');
  const bevel = y === 1 || y === 9 ? 14 : y === 7 || y === 15 ? -14 : 0;
  const n = (pixelHash(x, y, 149) - 0.5) * 18;
  return [...shade(base, bevel + n), 255];
}

// Find the nearest two cobbles on a repeating, jittered 4×4 grid.
function paintCobblestone(x, y) {
  let nearest = Infinity;
  let second = Infinity;
  let rise = 0;
  let tone = 0;
  for (let row = (y >> 2) - 1; row <= (y >> 2) + 1; row += 1) {
    for (let col = (x >> 2) - 1; col <= (x >> 2) + 1; col += 1) {
      const dx = x - (col * 4 + 0.5 + 2 * pixelHash(col & 3, row & 3, 151));
      const dy = y - (row * 4 + 0.5 + 2 * pixelHash(col & 3, row & 3, 157));
      const distance = dx * dx + dy * dy;
      if (distance < nearest) {
        second = nearest;
        nearest = distance;
        rise = -dx - dy;
        tone = pixelHash(col & 3, row & 3, 163);
      } else {
        second = Math.min(second, distance);
      }
    }
  }
  const grain = (pixelHash(x, y, 167) - 0.5) * 12;
  if (second - nearest < 2.4) return shade([65, 75, 72], grain);
  const base = tone < 0.27 ? [106, 127, 92] : [126, 134, 131];
  return shade(base, rise * 6 + tone * 10 + grain);
}

function paintSnow(x, y) {
  const frost = pixelHash(x, y, 173);
  if (frost < 0.1) return [211, 231, 246];
  return shade([246, 250, 253], (frost - 0.5) * 9);
}

function paintPineLeaves(x, y) {
  const spine = (x + (y >> 2) * 3) % 8;
  const needle = (y + Math.abs(spine - 3)) % 4;
  const grain = pixelHash(x, y, 179);
  if (needle === 3 && grain < 0.76) return [0, 0, 0, 0];
  return shade(needle === 0 ? [52, 109, 76] : [29, 79, 58], grain * 16);
}

function paintFlower(x, y) {
  const dx = Math.abs(x - 8);
  const dy = Math.abs(y - 5);
  if (dx <= 1 && dy <= 1) return [255, 201, 69];
  if ((dx <= 1 && dy <= 4) || (dx <= 4 && dy <= 1) || (dx === 2 && dy === 2)) {
    return y < 5 ? [255, 158, 182] : [231, 86, 137];
  }
  if (y >= 8 && (x === 8 || (x === 7 && y >= 12))) return [57, 123, 61];
  if ((x >= 4 && x <= 7 && y - x === 6) || (x >= 9 && x <= 11 && x + y === 21)) {
    return [102, 176, 72];
  }
  return [0, 0, 0, 0];
}

function paintGlowShroom(x, y) {
  const dx = Math.abs(x - 7.5);
  if (y >= 3 && y <= 8 && dx <= Math.min(5.5, y - 1.5)) {
    if (y === 8) return [165, 250, 142];
    if (y < 7 && pixelHash(x, y, 181) < 0.2) return [210, 255, 155];
    return shade([55, 201, 167], (7 - y) * 5 - dx * 3);
  }
  if (y >= 9 && dx <= (y === 15 ? 2 : 1)) {
    return x < 8 ? [217, 244, 203] : [155, 209, 182];
  }
  return [0, 0, 0, 0];
}

function paintSand(x, y) {
  const base = hexToRgb('#dec882');
  const ripple = Math.sin((x * 0.45 + y * 0.9)) * 6;
  const grain = (pixelHash(x, y, 211) - 0.5) * 24;
  const sparkle = pixelHash(x, y, 223) > 0.94 ? 18 : 0;
  return [...shade(base, ripple + grain + sparkle), 255];
}

function paintWater(x, y) {
  const base = hexToRgb('#4998da');
  const wave = Math.sin((x + y * 0.5) * 0.8) * 12 + Math.cos((y - x * 0.3) * 0.65) * 8;
  const shimmer = pixelHash(x, y, 307) > 0.9 ? 26 : 0;
  return [base[0] + wave * 0.6 + shimmer, base[1] + wave * 0.85 + shimmer, base[2] + wave + shimmer, 225];
}

function paintLogSide(x, y) {
  const base = hexToRgb('#724c34');
  const groove = (x % 4 === 0 ? -16 : x % 4 === 2 ? 10 : 0);
  const grain = (pixelHash(x, y >> 1, 401) - 0.5) * 20;
  const knot = (x === 6 || x === 7) && (y === 9 || y === 10) ? -22 : 0;
  return [...shade(base, groove + grain + knot), 255];
}

function paintLogTop(x, y) {
  const dx = x - 7.5;
  const dy = y - 7.5;
  const dist = Math.hypot(dx, dy);
  if (dist > 6.4) return paintLogSide(x, y);
  const base = hexToRgb('#c89c68');
  const ring = Math.sin(dist * 2.35) * 18;
  const n = (pixelHash(x, y, 419) - 0.5) * 12;
  return [...shade(base, ring + n), 255];
}

function paintLeaves(x, y) {
  const n = pixelHash(x, y, 503);
  const cluster = pixelHash(x >> 1, y >> 1, 521);
  if (n < 0.19 && cluster < 0.6) {
    return [0, 0, 0, 0];
  }
  const base = hexToRgb('#64ad4d');
  const light = cluster > 0.6 ? 24 : cluster < 0.25 ? -16 : 0;
  const speckle = (n - 0.5) * 28;
  return [base[0] + light * 0.75 + speckle * 0.7, base[1] + light + speckle, base[2] + light * 0.45 + speckle * 0.5, 255];
}

function paintPlanks(x, y) {
  const base = hexToRgb('#be8d58');
  const seamY = y % 4 === 0;
  const plankRow = Math.floor(y / 4);
  const seamX = (plankRow % 2 === 0 && x === 8) || (plankRow % 2 === 1 && x === 2);
  if (seamY || seamX) return [124, 86, 48, 255];
  const grain = (pixelHash(x >> 1, y, 607) - 0.5) * 18;
  const rowTint = (plankRow - 1.5) * 5;
  const bevel = y % 4 === 1 ? 10 : y % 4 === 3 ? -8 : 0;
  return [...shade(base, grain + rowTint + bevel), 255];
}

function paintGlass(x, y) {
  const border = x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1;
  if (border) return [190, 232, 238, 220];
  const innerBorder = x === 1 || y === 1 || x === SIZE - 2 || y === SIZE - 2;
  if (innerBorder) return [165, 215, 224, 130];
  const gleam = (x + y === 6 || x + y === 7 || (x === 4 && y === 4) || (x === 11 && y === 10));
  if (gleam) return [245, 253, 255, 200];
  return [184, 232, 240, 68];
}

function paintLantern(x, y) {
  const border = x <= 1 || y <= 1 || x >= SIZE - 2 || y >= SIZE - 2;
  const cross = x === 7 || x === 8 || y === 7 || y === 8;
  if (border) {
    const n = (pixelHash(x, y, 709) - 0.5) * 14;
    return [68 + n, 52 + n, 40 + n, 255];
  }
  if (cross && (x === 7 || y === 7)) {
    return [96, 72, 48, 255];
  }
  const dx = (x - 7.5) / 6;
  const dy = (y - 7.5) / 6;
  const glow = Math.max(0, 1 - Math.hypot(dx, dy) * 0.72);
  return [255, 195 + glow * 55, 92 + glow * 105, 255];
}

function paintLanternCap(x, y) {
  const border = x <= 2 || y <= 2 || x >= SIZE - 3 || y >= SIZE - 3;
  const n = (pixelHash(x, y, 719) - 0.5) * 14;
  if (border) return [64 + n, 49 + n, 38 + n, 255];
  return [242 + n * 0.4, 190 + n * 0.4, 96 + n * 0.3, 255];
}

function paintSapling(x, y) {
  // Small centered leafy sprout with transparent background
  const stem = (x === 7 || x === 8) && y >= 8 && y <= 15;
  if (stem) return [124, 84, 48, 255];
  const dx = x - 7.5;
  const dy = y - 6.2;
  const dist = Math.hypot(dx, dy * 1.15);
  if (dist < 4.4 && pixelHash(x, y, 809) > 0.14) {
    const n = (pixelHash(x, y, 821) - 0.5) * 28;
    const bright = y < 5 ? 24 : 0;
    return [102 + bright * 0.6 + n * 0.7, 186 + bright + n, 76 + n * 0.5, 255];
  }
  return [0, 0, 0, 0];
}

export function createProceduralTexturePack() {
  const canvases = {
    grassTop: makeCanvas(paintGrassTop),
    grassSide: makeCanvas(paintGrassSide),
    dirt: makeCanvas(paintDirt),
    stone: makeCanvas(paintStone),
    stone_brick: makeCanvas(paintStoneBrick),
    sand: makeCanvas(paintSand),
    water: makeCanvas(paintWater),
    logSide: makeCanvas(paintLogSide),
    logTop: makeCanvas(paintLogTop),
    leaves: makeCanvas(paintLeaves),
    planks: makeCanvas(paintPlanks),
    glass: makeCanvas(paintGlass),
    lanternSide: makeCanvas(paintLantern),
    lanternCap: makeCanvas(paintLanternCap),
    sapling: makeCanvas(paintSapling),
    cobblestone: makeCanvas(paintCobblestone),
    snow: makeCanvas(paintSnow),
    pine_leaves: makeCanvas(paintPineLeaves),
    flower: makeCanvas(paintFlower),
    glow_shroom: makeCanvas(paintGlowShroom),
  };

  const textures = Object.fromEntries(Object.entries(canvases).map(([name, canvas]) => [
    name,
    toTexture(canvas, { repeat: name === 'water' }),
  ]));

  const swatchUrls = {
    grass: canvases.grassSide.toDataURL(),
    dirt: canvases.dirt.toDataURL(),
    stone: canvases.stone.toDataURL(),
    stone_brick: canvases.stone_brick.toDataURL(),
    sand: canvases.sand.toDataURL(),
    water: canvases.water.toDataURL(),
    log: canvases.logSide.toDataURL(),
    leaves: canvases.leaves.toDataURL(),
    planks: canvases.planks.toDataURL(),
    glass: canvases.glass.toDataURL(),
    lantern: canvases.lanternSide.toDataURL(),
    sapling: canvases.sapling.toDataURL(),
    cobblestone: canvases.cobblestone.toDataURL(),
    snow: canvases.snow.toDataURL(),
    pine_leaves: canvases.pine_leaves.toDataURL(),
    flower: canvases.flower.toDataURL(),
    glow_shroom: canvases.glow_shroom.toDataURL(),
  };

  function dispose() {
    for (const texture of Object.values(textures)) {
      texture.dispose();
    }
  }

  return { textures, swatchUrls, dispose };
}
