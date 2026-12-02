import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const HOST = '127.0.0.1';
const HTTP_PORT = 8127;
const DEBUG_PORT = 9327;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const HEADED = process.env.LUMA_HEADED === '1';
const errors = [];

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, timeout = 20_000, label = 'condition') {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeout) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

class DevToolsClient {
  constructor(url) {
    this.nextId = 1;
    this.pending = new Map();
    this.events = new Map();
    this.opened = new Promise((resolve, reject) => {
      this.socket = new WebSocket(url);
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
      this.socket.addEventListener('message', ({ data }) => this.onMessage(JSON.parse(data)));
    });
  }

  onMessage(message) {
    if (message.id) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
      return;
    }
    for (const listener of this.events.get(message.method) ?? []) listener(message.params);
  }

  on(method, listener) {
    const listeners = this.events.get(method) ?? [];
    listeners.push(listener);
    this.events.set(method, listeners);
  }

  async send(method, params = {}) {
    await this.opened;
    const id = this.nextId++;
    const result = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.socket.send(JSON.stringify({ id, method, params }));
    return result;
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  }

  close() {
    this.socket.close();
  }
}

const server = spawn('python3', ['-m', 'http.server', String(HTTP_PORT), '--bind', HOST], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'pipe'],
});

let chrome;
let profile;
let client;

try {
  await waitFor(async () => (await fetch(`http://${HOST}:${HTTP_PORT}/`)).ok, 8_000, 'static server');
  profile = await mkdtemp(join(tmpdir(), 'luma-vale-chrome-'));
  chrome = spawn(CHROME, [
    ...(HEADED ? [] : ['--headless=new']),
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-dev-shm-usage',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--window-size=1440,900',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const target = await waitFor(async () => {
    const response = await fetch(`http://${HOST}:${DEBUG_PORT}/json`);
    const pages = await response.json();
    return pages.find((page) => page.type === 'page');
  }, 12_000, 'Chrome DevTools');

  client = new DevToolsClient(target.webSocketDebuggerUrl);
  client.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    errors.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
  });
  client.on('Log.entryAdded', ({ entry }) => {
    if (entry.level === 'error') errors.push(`${entry.text} ${entry.url ?? ''}`.trim());
  });
  client.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') errors.push(args.map((arg) => arg.value ?? arg.description).join(' '));
  });

  await Promise.all([
    client.send('Page.enable'),
    client.send('Runtime.enable'),
    client.send('Log.enable'),
  ]);
  await client.send('Page.navigate', { url: `http://${HOST}:${HTTP_PORT}/?seed=AURORA-1847` });

  const ready = await waitFor(
    () => client.evaluate(`({ ready: document.body?.dataset.ready, error: document.body?.dataset.error })`)
      .then((state) => state?.error ? Promise.reject(new Error(state.error)) : state?.ready === 'true'),
    25_000,
    'game readiness',
  );
  assert.equal(ready, true);
  await waitFor(
    () => client.evaluate(`getComputedStyle(document.querySelector('#loading-screen')).visibility === 'hidden'`),
    3_000,
    'loading transition',
  );

  const state = await client.evaluate(`(() => {
    const game = globalThis.__LUMA_VALE__;
    const counts = game.world.getBlockCounts();
    return {
      title: document.title,
      canvasCount: document.querySelectorAll('#game canvas').length,
      hotbarSlots: document.querySelectorAll('#hotbar [data-hotbar-index]').length,
      seed: game.seed,
      blocks: game.world.blocks.size,
      materials: ['grass', 'dirt', 'stone', 'sand', 'water', 'log', 'leaves']
        .every((type) => counts[type] > 0),
      rendererCalls: game.renderer.info.render.calls,
      creatureParts: game.creature.group?.children?.length ?? 0,
      skyLabel: document.querySelector('#time-label')?.textContent ?? '',
    };
  })()`);

  assert.equal(state.title, 'Luma Vale');
  assert.equal(state.canvasCount, 1);
  assert.ok(state.hotbarSlots >= 5);
  assert.equal(state.seed, 'AURORA-1847');
  assert.ok(state.blocks > 5_000);
  assert.equal(state.materials, true);
  assert.ok(state.rendererCalls > 0);
  assert.ok(state.creatureParts >= 4);
  assert.match(state.skyLabel, /(Dawn|Day|Dusk|Night)/);

  await client.evaluate(`(() => {
    const input = document.querySelector('#seed-input');
    input.value = '';
    input.focus();
  })()`);
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'e',
    code: 'KeyE',
    text: 'e',
    unmodifiedText: 'e',
    windowsVirtualKeyCode: 69,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'e',
    code: 'KeyE',
    windowsVirtualKeyCode: 69,
  });
  const editableShortcut = await client.evaluate(`({
    value: document.querySelector('#seed-input').value,
    inventoryOpen: __LUMA_VALE__.ui.inventoryOpen,
    startVisible: !document.querySelector('#start-screen').classList.contains('is-hidden'),
  })`);
  assert.deepEqual(editableShortcut, { value: 'e', inventoryOpen: false, startVisible: true });
  await client.evaluate(`(() => {
    const input = document.querySelector('#seed-input');
    input.value = 'AURORA-1847';
    input.blur();
  })()`);

  const crafting = await client.evaluate(`(() => {
    const game = globalThis.__LUMA_VALE__;
    const before = game.inventory.get('planks');
    game.inventory.add('log', 1);
    game.craftPlanks();
    return {
      gained: game.inventory.get('planks') - before,
      logs: game.inventory.get('log'),
    };
  })()`);
  assert.deepEqual(crafting, { gained: 4, logs: 0 });

  await mkdir(join(ROOT, 'artifacts'), { recursive: true });
  const startScreenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(
    join(ROOT, 'artifacts', 'luma-vale-start.png'),
    Buffer.from(startScreenshot.data, 'base64'),
  );

  await client.send('Page.bringToFront');
  await client.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const startButton = await client.evaluate(`(() => {
    const rect = document.querySelector('#start-button').getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: startButton.x,
    y: startButton.y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: startButton.x,
    y: startButton.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  const pointerAttempt = await client.evaluate(`({
    gameStarted: __LUMA_VALE__.started,
    uiStarted: __LUMA_VALE__.ui._hasStarted,
    pointerElement: document.pointerLockElement?.id ?? null,
  })`);
  assert.equal(pointerAttempt.gameStarted, true);
  assert.equal(pointerAttempt.uiStarted, true);

  let pointerLockGranted = false;
  try {
    pointerLockGranted = await waitFor(
      () => client.evaluate(`document.pointerLockElement === document.querySelector('#world-canvas')`),
      1_200,
      'pointer lock',
    );
  } catch {
    // Headless Chrome on macOS does not grant pointer lock. Enable the same game state
    // after verifying the trusted click reached the requestPointerLock integration.
    await client.evaluate(`(() => {
      __LUMA_VALE__.player.setEnabled(true);
      __LUMA_VALE__.ui.setPointerLocked(true);
    })()`);
  }

  const lookStart = await client.evaluate(`({
    yaw: __LUMA_VALE__.player.yaw,
    pitch: __LUMA_VALE__.player.pitch,
  })`);
  if (pointerLockGranted) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: 760,
      y: 430,
      button: 'none',
      buttons: 0,
      pointerType: 'mouse',
    });
    await waitFor(
      () => client.evaluate(`Math.abs(__LUMA_VALE__.player.yaw - ${lookStart.yaw}) > 0.002
        || Math.abs(__LUMA_VALE__.player.pitch - ${lookStart.pitch}) > 0.002`),
      2_000,
      'pointer-lock mouse look',
    );
  }

  for (const [code, key, expected] of [['Digit2', '2', 1], ['Digit1', '1', 0]]) {
    const keyCode = Number(key) + 48;
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
    });
    await client.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
    });
    await waitFor(
      () => client.evaluate(`__LUMA_VALE__.selectedIndex === ${expected}`),
      1_000,
      `${code} hotbar selection`,
    );
  }

  const movementStart = await client.evaluate(`({
    x: __LUMA_VALE__.player.position.x,
    y: __LUMA_VALE__.player.position.y,
    z: __LUMA_VALE__.player.position.z,
  })`);
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'w',
    code: 'KeyW',
    windowsVirtualKeyCode: 87,
  });
  await waitFor(
    () => client.evaluate(`Math.hypot(
      __LUMA_VALE__.player.position.x - ${movementStart.x},
      __LUMA_VALE__.player.position.z - ${movementStart.z}
    ) > 0.12`),
    3_000,
    'WASD movement',
  );
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'w',
    code: 'KeyW',
    windowsVirtualKeyCode: 87,
  });

  await waitFor(() => client.evaluate(`__LUMA_VALE__.player.grounded`), 2_000, 'grounded player');
  const jumpStart = await client.evaluate(`__LUMA_VALE__.player.position.y`);
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: ' ',
    code: 'Space',
    windowsVirtualKeyCode: 32,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: ' ',
    code: 'Space',
    windowsVirtualKeyCode: 32,
  });
  await waitFor(
    () => client.evaluate(`__LUMA_VALE__.player.position.y > ${jumpStart + 0.08}`),
    2_000,
    'jump response',
  );
  await waitFor(() => client.evaluate(`__LUMA_VALE__.player.grounded`), 3_000, 'landing after jump');

  const editStart = await client.evaluate(`(() => {
    const game = __LUMA_VALE__;
    game.player.pitch = -0.38;
    game.player.syncCamera();
    return {
      blocks: game.world.blocks.size,
      grass: game.inventory.get('grass'),
      x: innerWidth / 2,
      y: innerHeight / 2,
    };
  })()`);
  await waitFor(() => client.evaluate(`Boolean(__LUMA_VALE__.currentTarget)`), 2_000, 'raycast target');

  if (pointerLockGranted) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: editStart.x,
      y: editStart.y,
      button: 'right',
      buttons: 2,
      clickCount: 1,
    });
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: editStart.x,
      y: editStart.y,
      button: 'right',
      buttons: 0,
      clickCount: 1,
    });
  } else {
    await client.evaluate(`__LUMA_VALE__.placeTarget()`);
  }
  await waitFor(
    () => client.evaluate(`__LUMA_VALE__.world.blocks.size === ${editStart.blocks + 1}`),
    2_000,
    'right-click placement',
  );
  await waitFor(() => client.evaluate(`Boolean(__LUMA_VALE__.currentTarget)`), 2_000, 'placed block target');

  if (pointerLockGranted) {
    await client.evaluate(`__LUMA_VALE__.selectSlot(1)`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await client.send('Input.dispatchMouseEvent', {
        type, x: editStart.x, y: editStart.y, button: 'middle',
        buttons: type === 'mousePressed' ? 4 : 0, clickCount: 1,
      });
    }
    assert.equal(await client.evaluate(`__LUMA_VALE__.selectedIndex`), 0);
  }

  if (pointerLockGranted) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: editStart.x,
      y: editStart.y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: editStart.x,
      y: editStart.y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  } else {
    await client.evaluate(`__LUMA_VALE__.mineTarget()`);
  }
  await waitFor(
    () => client.evaluate(`__LUMA_VALE__.world.blocks.size === ${editStart.blocks}`),
    2_000,
    'left-click mining',
  );
  const blockEditing = await client.evaluate(`({
    placed: true,
    mined: __LUMA_VALE__.world.blocks.size === ${editStart.blocks},
    grassRestored: __LUMA_VALE__.inventory.get('grass') === ${editStart.grass},
  })`);
  assert.equal(blockEditing.placed, true);
  assert.equal(blockEditing.mined, true);
  assert.equal(blockEditing.grassRestored, true);

  const canvasPixels = await client.evaluate(`(() => {
    const source = document.querySelector('#world-canvas');
    const sample = document.createElement('canvas');
    sample.width = 64;
    sample.height = 40;
    const context = sample.getContext('2d', { willReadFrequently: true });
    __LUMA_VALE__.renderer.render(__LUMA_VALE__.scene, __LUMA_VALE__.camera);
    context.drawImage(source, 0, 0, sample.width, sample.height);
    const data = context.getImageData(0, 0, sample.width, sample.height).data;
    const colors = new Set();
    let visible = 0;
    for (let index = 0; index < data.length; index += 16) {
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      colors.add(
        ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
      );
      if (r + g + b > 24) visible += 1;
    }
    return { uniqueColors: colors.size, visible };
  })()`);
  const gameplayScreenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(
    join(ROOT, 'artifacts', 'luma-vale-gameplay.png'),
    Buffer.from(gameplayScreenshot.data, 'base64'),
  );
  assert.ok(canvasPixels.uniqueColors > 16, `expected varied canvas pixels, got ${canvasPixels.uniqueColors}`);
  assert.ok(canvasPixels.visible > 300, `expected a nonblank canvas, got ${canvasPixels.visible} visible samples`);

  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await waitFor(() => client.evaluate(`window.innerWidth === 390 && window.innerHeight === 844`), 2_000, 'mobile viewport');
  await client.evaluate(`window.dispatchEvent(new Event('resize'))`);
  await waitFor(
    () => client.evaluate(`document.querySelector('#world-canvas').getBoundingClientRect().width === 390`),
    2_000,
    'mobile canvas resize',
  );
  const mobile = await client.evaluate(`(() => {
    const selectors = ['#world-canvas', '.hud-chip--seed', '.hud-chip--time', '#hotbar', '#selected-label'];
    const boxes = selectors.map((selector) => {
      const element = document.querySelector(selector);
      if (!element) return { selector, fits: false, missing: true };
      const rect = element.getBoundingClientRect();
      return {
        selector,
        fits: rect.left >= -1 && rect.top >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1,
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
      };
    });
    const boxesFit = boxes.every((box) => box.fits);
    const source = document.querySelector('#world-canvas');
    const sample = document.createElement('canvas');
    sample.width = 48;
    sample.height = 72;
    const context = sample.getContext('2d', { willReadFrequently: true });
    __LUMA_VALE__.renderer.render(__LUMA_VALE__.scene, __LUMA_VALE__.camera);
    context.drawImage(source, 0, 0, sample.width, sample.height);
    const data = context.getImageData(0, 0, sample.width, sample.height).data;
    const colors = new Set();
    for (let index = 0; index < data.length; index += 16) {
      colors.add(((data[index] >> 4) << 8) | ((data[index + 1] >> 4) << 4) | (data[index + 2] >> 4));
    }
    return {
      boxesFit,
      boxes,
      noPageOverflow: document.documentElement.scrollWidth <= innerWidth,
      uniqueColors: colors.size,
      width: innerWidth,
      height: innerHeight,
    };
  })()`);
  assert.equal(mobile.boxesFit, true);
  assert.equal(mobile.noPageOverflow, true);
  assert.ok(mobile.uniqueColors > 12);

  const mobileScreenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(
    join(ROOT, 'artifacts', 'luma-vale-mobile.png'),
    Buffer.from(mobileScreenshot.data, 'base64'),
  );

  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'e',
    code: 'KeyE',
    windowsVirtualKeyCode: 69,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'e',
    code: 'KeyE',
    windowsVirtualKeyCode: 69,
  });
  await waitFor(
    () => client.evaluate(`(() => {
      const rect = document.querySelector('#inventory-panel').getBoundingClientRect();
      return __LUMA_VALE__.ui.inventoryOpen && rect.right <= innerWidth + 1;
    })()`),
    2_000,
    'inventory opening',
  );
  const inventoryPanel = await client.evaluate(`(() => {
    const rect = document.querySelector('#inventory-panel').getBoundingClientRect();
    return {
    open: document.querySelector('#inventory-panel').classList.contains('is-open'),
    items: document.querySelectorAll('#inventory-grid .inventory-item').length,
    craftButtonPresent: Boolean(document.querySelector('#craft-planks')),
    rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: innerWidth, height: innerHeight },
    fitsViewport: (() => {
      return rect.left >= -1 && rect.top >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1;
    })(),
    };
  })()`);
  assert.equal(inventoryPanel.open, true);
  assert.ok(inventoryPanel.items >= 5);
  assert.equal(inventoryPanel.craftButtonPresent, true);
  assert.equal(inventoryPanel.fitsViewport, true);
  const inventoryScreenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(
    join(ROOT, 'artifacts', 'luma-vale-inventory-mobile.png'),
    Buffer.from(inventoryScreenshot.data, 'base64'),
  );

  const dynamicSystems = await client.evaluate(`(() => {
    const game = __LUMA_VALE__;
    const creatureStart = game.creature.root.position.clone();
    const skyBefore = game.atmosphere.skyColor.getHex();
    const intensityBefore = game.atmosphere.directionalLight.intensity;
    for (let index = 0; index < 180; index += 1) {
      game.creature.update(0.1, { x: 999, y: 999, z: 999 });
    }
    const cycle = game.atmosphere.update(55);
    return {
      creatureMoved: creatureStart.distanceTo(game.creature.root.position),
      skyChanged: skyBefore !== game.atmosphere.skyColor.getHex(),
      lightChanged: Math.abs(intensityBefore - game.atmosphere.directionalLight.intensity),
      cycleLabel: cycle.label,
    };
  })()`);
  assert.ok(dynamicSystems.creatureMoved > 0.2);
  assert.equal(dynamicSystems.skyChanged, true);
  assert.ok(dynamicSystems.lightChanged > 0.1);
  assert.match(dynamicSystems.cycleLabel, /(Dawn|Day|Dusk|Night)/);

  await client.evaluate(`(() => {
    const game = __LUMA_VALE__;
    game.ui.toggleInventory(false);
    game.ui._hasStarted = false;
    game.ui.setPointerLocked(false);
    game.ui.setSeed('A-SEED-WITH-THIRTY-TWO-CHARACTERS');
  })()`);
  await waitFor(
    () => client.evaluate(`getComputedStyle(document.querySelector('#inventory-panel')).opacity === '0'`),
    2_000,
    'inventory closing transition',
  );
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 568,
    height: 320,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await waitFor(() => client.evaluate(`window.innerWidth === 568 && window.innerHeight === 320`), 2_000, 'short landscape viewport');
  await client.evaluate(`window.dispatchEvent(new Event('resize'))`);
  const shortLayout = await client.evaluate(`(() => {
    const screen = document.querySelector('#start-screen');
    const button = document.querySelector('#start-button');
    const seed = document.querySelector('.hud-chip--seed').getBoundingClientRect();
    const time = document.querySelector('.hud-chip--time').getBoundingClientRect();
    button.scrollIntoView({ block: 'center' });
    const buttonRect = button.getBoundingClientRect();
    return {
      overflowY: getComputedStyle(screen).overflowY,
      scrollable: screen.scrollHeight > screen.clientHeight,
      buttonReachable: buttonRect.top >= 0 && buttonRect.bottom <= innerHeight,
      chipsSeparated: seed.right <= time.left,
      noPageOverflow: document.documentElement.scrollWidth <= innerWidth,
    };
  })()`);
  assert.match(shortLayout.overflowY, /(auto|scroll)/);
  assert.equal(shortLayout.scrollable, true);
  assert.equal(shortLayout.buttonReachable, true);
  assert.equal(shortLayout.chipsSeparated, true);
  assert.equal(shortLayout.noPageOverflow, true);

  const landscapeScreenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(
    join(ROOT, 'artifacts', 'luma-vale-landscape.png'),
    Buffer.from(landscapeScreenshot.data, 'base64'),
  );

  assert.deepEqual(errors, []);
  console.log('Browser smoke passed', {
    ...state,
    canvasPixels,
    pointerLockGranted,
    blockEditing,
    mobile,
    inventoryPanel,
    dynamicSystems,
    shortLayout,
  });
} finally {
  client?.close();
  server.kill('SIGTERM');
  if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const closed = once(chrome, 'close');
    chrome.kill('SIGTERM');
    await closed;
  }
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
