import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('page shell exposes every game UI integration hook', async () => {
  const html = await read('index.html');
  const requiredIds = [
    'game',
    'loading-screen',
    'loading-progress',
    'loading-status',
    'start-screen',
    'seed-input',
    'start-button',
    'hud',
    'crosshair',
    'target-label',
    'selected-label',
    'time-label',
    'seed-label',
    'status-toast',
    'hotbar',
    'controls-help',
    'inventory-panel',
    'inventory-grid',
    'craft-planks',
    'close-inventory',
    'damage-vignette',
  ];

  for (const id of requiredIds) {
    assert.match(html, new RegExp(`id=["']${id}["']`), `missing #${id}`);
  }

  assert.match(html, /<link[^>]+href=["']\.\/styles\.css["']/);
});

test('page presents the Luma Vale copy, recipe, controls, and module entry', async () => {
  const html = await read('index.html');

  assert.match(html, /<title>\s*Luma Vale\s*<\/title>/);
  assert.match(html, />\s*Luma Vale\s*</);
  assert.match(html, /1\s*Log\s*→\s*4\s*Planks/);
  assert.match(html, /WASD/);
  assert.match(html, /Inventory/);
  assert.match(
    html,
    /<script[^>]+type=["']module["'][^>]+src=["']\.\/src\/main\.js["'][^>]*><\/script>/,
  );
});

test('GameUI exports the required controller surface', async () => {
  const source = await read('src/ui.js');
  const methods = [
    'setLoading',
    'finishLoading',
    'setSeed',
    'setPointerLocked',
    'renderHotbar',
    'renderInventory',
    'setSelected',
    'setTarget',
    'setTime',
    'showToast',
    'toggleInventory',
    'flashBlocked',
  ];

  assert.match(source, /export\s+class\s+GameUI/);
  assert.match(source, /constructor\s*\(\s*\{[^}]*seed[^}]*onStart[^}]*onCraft[^}]*onSelect[^}]*\}/s);

  for (const method of methods) {
    assert.match(source, new RegExp(`\\b${method}\\s*\\(`), `missing GameUI.${method}()`);
  }

  assert.match(source, /get\s+inventoryOpen\s*\(/);
});

test('interface typography and panel radii follow the compact design constraints', async () => {
  const styles = await read('styles.css');
  const trackingValues = [...styles.matchAll(/letter-spacing:\s*([^;]+);/g)]
    .map((match) => match[1].trim());

  assert.ok(trackingValues.length > 0);
  assert.ok(trackingValues.every((value) => value === '0'), 'all letter spacing should be zero');
  assert.match(styles, /--radius-lg:\s*8px/);
  assert.match(styles, /--radius-md:\s*8px/);
  assert.match(styles, /--radius-sm:\s*8px/);
  assert.match(styles, /\.screen-layer\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.hud-chip strong\s*\{[^}]*text-overflow:\s*ellipsis/s);
});
