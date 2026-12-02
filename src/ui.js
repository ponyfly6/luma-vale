const DEFAULT_SEED = 'AURORA-1847';
const DEFAULT_BLOCK_COLOR = '#83916b';
const TOAST_DURATION = 2400;
const TOAST_TONES = new Set(['default', 'success', 'warning', 'danger']);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function getBlockDef(blockDefs, type) {
  if (!blockDefs || type == null) return undefined;
  if (blockDefs instanceof Map) return blockDefs.get(type);
  if (Array.isArray(blockDefs)) return blockDefs.find((definition) => definition?.type === type);
  return blockDefs[type];
}

function blockLabel(blockDefs, type) {
  const definition = getBlockDef(blockDefs, type);
  if (definition?.label) return String(definition.label);
  if (definition?.name) return String(definition.name);

  return String(type ?? 'Empty hand')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function blockColor(blockDefs, type) {
  const definition = getBlockDef(blockDefs, type);
  const value = definition?.uiColor ?? definition?.color ?? definition?.hex;

  if (typeof value === 'number' && Number.isFinite(value)) {
    return `#${Math.trunc(value).toString(16).padStart(6, '0').slice(-6)}`;
  }

  if (typeof value === 'string' && value.trim()) {
    const color = value.trim();
    if (/^0x[\da-f]{6}$/i.test(color)) return `#${color.slice(2)}`;
    return color;
  }

  return DEFAULT_BLOCK_COLOR;
}

function numericCount(value) {
  if (value && typeof value === 'object') {
    value = value.count ?? value.quantity ?? value.amount;
  }

  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.trunc(number)) : 0;
}

function inventoryCount(inventory, type) {
  if (!inventory || type == null) return 0;

  for (const accessor of ['get', 'getCount', 'count']) {
    if (typeof inventory[accessor] === 'function') {
      const value = inventory[accessor](type);
      if (value !== undefined) return numericCount(value);
    }
  }

  const counts = inventory.counts ?? inventory;
  return numericCount(counts?.[type]);
}

function inventoryTypes(inventory) {
  if (!inventory) return [];
  if (inventory instanceof Map) return [...inventory.keys()];

  if (typeof inventory.toJSON === 'function') {
    const snapshot = inventory.toJSON();
    if (snapshot && typeof snapshot === 'object') return Object.keys(snapshot);
  }

  const counts = inventory.counts ?? inventory;
  if (!counts || typeof counts !== 'object') return [];
  return Object.keys(counts).filter((type) => typeof counts[type] !== 'function');
}

function definitionTypes(blockDefs) {
  if (!blockDefs) return [];
  if (blockDefs instanceof Map) return [...blockDefs.keys()];
  if (Array.isArray(blockDefs)) return blockDefs.map((definition) => definition?.type).filter(Boolean);
  return Object.keys(blockDefs);
}

function asPromise(value, onRejected) {
  if (value && typeof value.then === 'function') {
    Promise.resolve(value).catch(onRejected);
  }
}

export class GameUI {
  constructor({
    seed = DEFAULT_SEED,
    onStart,
    onCraft,
    onSelect,
    onCraftRecipe,
    onEquipMaterial,
    onRandomSeed,
    onToggleSound,
    onToggleCreative,
    onCycleTime,
    onResetWorld,
    onSensitivityChange,
    onWorldSizeChange,
  } = {}) {
    const byId = (id) => document.getElementById(id);

    this.elements = {
      loadingScreen: byId('loading-screen'),
      loadingProgress: byId('loading-progress'),
      loadingStatus: byId('loading-status'),
      startScreen: byId('start-screen'),
      startKicker: byId('start-kicker'),
      startIntro: byId('start-intro'),
      seedInput: byId('seed-input'),
      randomSeedButton: byId('random-seed'),
      worldSizeGroup: byId('world-size-group'),
      seedHelp: byId('seed-help'),
      startButton: byId('start-button'),
      toggleSound: byId('toggle-sound'),
      toggleCreative: byId('toggle-creative'),
      cycleTime: byId('cycle-time'),
      resetWorld: byId('reset-world'),
      sensitivitySlider: byId('sensitivity-slider'),
      sensitivityValue: byId('sensitivity-value'),
      seedLabel: byId('seed-label'),
      compassLabel: byId('compass-label'),
      flightBadge: byId('flight-badge'),
      timeLabel: byId('time-label'),
      targetLabel: byId('target-label'),
      selectedLabel: byId('selected-label'),
      statusToast: byId('status-toast'),
      crosshair: byId('crosshair'),
      hotbar: byId('hotbar'),
      inventoryPanel: byId('inventory-panel'),
      inventoryGrid: byId('inventory-grid'),
      craftButton: byId('craft-planks'),
      recipeAvailability: byId('recipe-availability'),
      extraRecipes: byId('extra-recipes'),
      closeInventory: byId('close-inventory'),
      damageVignette: byId('damage-vignette'),
    };

    this.onStart = typeof onStart === 'function' ? onStart : null;
    this.onCraft = typeof onCraft === 'function' ? onCraft : null;
    this.onSelect = typeof onSelect === 'function' ? onSelect : null;
    this.onCraftRecipe = typeof onCraftRecipe === 'function' ? onCraftRecipe : null;
    this.onEquipMaterial = typeof onEquipMaterial === 'function' ? onEquipMaterial : null;
    this.onRandomSeed = typeof onRandomSeed === 'function' ? onRandomSeed : null;
    this.onToggleSound = typeof onToggleSound === 'function' ? onToggleSound : null;
    this.onToggleCreative = typeof onToggleCreative === 'function' ? onToggleCreative : null;
    this.onCycleTime = typeof onCycleTime === 'function' ? onCycleTime : null;
    this.onResetWorld = typeof onResetWorld === 'function' ? onResetWorld : null;
    this.onSensitivityChange = typeof onSensitivityChange === 'function' ? onSensitivityChange : null;
    this.onWorldSizeChange = typeof onWorldSizeChange === 'function' ? onWorldSizeChange : null;

    this._inventoryOpen = false;
    this._hasStarted = false;
    this._pointerLocked = false;
    this._creativeMode = false;
    this._hotbarTypes = [];
    this._swatchUrls = {};
    this._inventory = null;
    this._blockDefs = {};
    this._selectedIndex = -1;
    this._toastTimer = 0;
    this._flashTimer = 0;

    this._startCopy = {
      kicker: this.elements.startKicker?.textContent ?? 'A pocket wilderness',
      intro:
        this.elements.startIntro?.textContent?.trim() ??
        'Gather, build, and wander through a lantern-bright valley shaped by your hands.',
      button: this.elements.startButton?.textContent ?? 'Enter the vale',
    };

    this.setSeed(seed);
    this._wireEvents();
  }

  _wireEvents() {
    const {
      startButton,
      seedInput,
      randomSeedButton,
      worldSizeGroup,
      craftButton,
      closeInventory,
      hotbar,
      inventoryGrid,
      extraRecipes,
      toggleSound,
      toggleCreative,
      cycleTime,
      resetWorld,
      sensitivitySlider,
    } = this.elements;

    startButton?.addEventListener('click', () => {
      const requestedSeed = seedInput?.value?.trim() || this.seed || DEFAULT_SEED;
      this.setSeed(requestedSeed);
      this._hasStarted = true;

      if (!this.onStart) {
        this.showToast('The vale is still waking up.', 'warning');
        return;
      }

      try {
        asPromise(this.onStart(this.seed), (error) => this._reportCallbackError(error, 'Could not enter the vale.'));
      } catch (error) {
        this._reportCallbackError(error, 'Could not enter the vale.');
      }
    });

    seedInput?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      startButton?.click();
    });

    randomSeedButton?.addEventListener('click', () => {
      const generated = this.onRandomSeed?.();
      if (generated) {
        this.setSeed(generated);
        this.elements.seedInput?.focus();
      }
    });

    worldSizeGroup?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-world-size]');
      if (!button) return;
      const size = Number(button.dataset.worldSize);
      if (![64, 96, 128].includes(size)) return;
      this.setWorldSize(size);
      this.onWorldSizeChange?.(size);
    });

    craftButton?.addEventListener('click', () => {
      if (!this.onCraft) {
        this.showToast('Crafting is unavailable right now.', 'warning');
        return;
      }

      try {
        asPromise(this.onCraft(), (error) => this._reportCallbackError(error, 'Crafting failed.'));
      } catch (error) {
        this._reportCallbackError(error, 'Crafting failed.');
      }
    });

    extraRecipes?.addEventListener('click', (event) => {
      const button = event.target?.closest?.('[data-recipe-id]');
      if (!button || button.disabled) return;
      const recipeId = button.dataset.recipeId;
      if (recipeId) this.onCraftRecipe?.(recipeId);
    });

    inventoryGrid?.addEventListener('click', (event) => {
      const item = event.target?.closest?.('[data-block-type]');
      if (!item || !inventoryGrid.contains(item)) return;
      const type = item.dataset.blockType;
      if (type) this.onEquipMaterial?.(type);
    });

    closeInventory?.addEventListener('click', () => this.toggleInventory(false));

    hotbar?.addEventListener('click', (event) => {
      const slot = event.target?.closest?.('[data-hotbar-index]');
      if (!slot || !hotbar.contains(slot)) return;

      const index = Number(slot.dataset.hotbarIndex);
      if (!Number.isInteger(index)) return;
      this._selectHotbar(index, true);
    });

    toggleSound?.addEventListener('click', () => this.onToggleSound?.());
    toggleCreative?.addEventListener('click', () => this.onToggleCreative?.());
    cycleTime?.addEventListener('click', () => this.onCycleTime?.());
    resetWorld?.addEventListener('click', () => this.onResetWorld?.());
    sensitivitySlider?.addEventListener('input', (event) => {
      const value = Number(event.target.value);
      if (this.elements.sensitivityValue) {
        this.elements.sensitivityValue.textContent = `${value.toFixed(1)}×`;
      }
      this.onSensitivityChange?.(value);
    });
  }

  _applySwatch(element, blockDefs, type) {
    element.style.setProperty('--block-color', blockColor(blockDefs, type));
    const url = this._swatchUrls[type];
    if (url) {
      element.style.setProperty('--block-texture', `url("${url}")`);
      element.classList.add('has-texture');
    } else {
      element.classList.remove('has-texture');
    }
  }

  setSwatchUrls(urls) {
    this._swatchUrls = urls ?? {};
  }

  syncSettings({ muted = false, creativeMode = false, sensitivity = 1, worldSize = 96 } = {}) {
    this._creativeMode = Boolean(creativeMode);
    if (this.elements.toggleSound) {
      this.elements.toggleSound.textContent = muted ? 'Sound · Off' : 'Sound · On';
      this.elements.toggleSound.setAttribute('aria-pressed', muted ? 'false' : 'true');
    }
    if (this.elements.toggleCreative) {
      this.elements.toggleCreative.textContent = creativeMode ? 'Mode · Creative' : 'Mode · Explore';
      this.elements.toggleCreative.setAttribute('aria-pressed', creativeMode ? 'true' : 'false');
    }
    if (this.elements.sensitivitySlider) {
      this.elements.sensitivitySlider.value = String(sensitivity);
    }
    if (this.elements.sensitivityValue) {
      this.elements.sensitivityValue.textContent = `${Number(sensitivity).toFixed(1)}×`;
    }
    this.setWorldSize(worldSize);
  }

  setWorldSize(size) {
    this.elements.worldSizeGroup?.querySelectorAll('[data-world-size]').forEach((button) => {
      const active = Number(button.dataset.worldSize) === Number(size);
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  setCompass(info, flying = false) {
    if (this.elements.compassLabel && info) {
      const text = `${info.cardinal} · ${info.x}, ${info.y}, ${info.z}`;
      if (this.elements.compassLabel.textContent !== text) {
        this.elements.compassLabel.textContent = text;
      }
    }
    this.elements.flightBadge?.classList.toggle('is-active', Boolean(flying));
  }

  setUnderwater(underwater) {
    document.body.classList.toggle('is-underwater', Boolean(underwater));
  }

  setHudHidden(hidden) {
    document.body.classList.toggle('hud-hidden', Boolean(hidden));
  }

  _reportCallbackError(error, message) {
    console.error(error);
    this.showToast(message, 'danger');
  }

  setLoading(progress, message) {
    let percentage = Number(progress);
    if (!Number.isFinite(percentage)) percentage = 0;
    if (percentage >= 0 && percentage <= 1) percentage *= 100;
    percentage = clamp(percentage, 0, 100);

    const { loadingScreen, loadingProgress, loadingStatus } = this.elements;
    if (loadingScreen) loadingScreen.hidden = false;
    loadingScreen?.classList.remove('is-finished');
    loadingScreen?.setAttribute('aria-hidden', 'false');
    loadingScreen?.setAttribute('aria-busy', percentage < 100 ? 'true' : 'false');

    if (loadingProgress) {
      loadingProgress.style.setProperty('--loading-progress', `${percentage}%`);
      loadingProgress.setAttribute('aria-valuenow', String(Math.round(percentage)));
    }

    if (loadingStatus && message != null) {
      loadingStatus.textContent = String(message);
    }
  }

  finishLoading() {
    this.setLoading(100, 'The vale is ready.');
    this.elements.loadingScreen?.classList.add('is-finished');
    this.elements.loadingScreen?.setAttribute('aria-hidden', 'true');
    if (this.elements.loadingScreen) this.elements.loadingScreen.hidden = true;
  }

  setSeed(seed) {
    const value = String(seed ?? '').trim() || DEFAULT_SEED;
    this.seed = value;

    if (this.elements.seedInput) this.elements.seedInput.value = value;
    if (this.elements.seedLabel) this.elements.seedLabel.textContent = `Seed · ${value}`;
  }

  setPointerLocked(locked) {
    this._pointerLocked = Boolean(locked);

    if (this._pointerLocked) {
      this._hasStarted = true;
      if (this._inventoryOpen) this.toggleInventory(false);
      this._hideStartScreen();
      return;
    }

    if (!this._hasStarted) {
      this._showStartScreen(false);
      return;
    }

    if (this._inventoryOpen) {
      this._hideStartScreen();
      return;
    }

    this._showStartScreen(true);
  }

  selectHotbarIndex(index) {
    if (!this._hotbarTypes.length) return;
    const safeIndex = clamp(Number(index) || 0, 0, this._hotbarTypes.length - 1);
    this._selectHotbar(safeIndex, false);
  }

  renderHotbar(types, inventory, selectedIndex, blockDefs) {
    const hotbar = this.elements.hotbar;
    if (!hotbar) return;

    this._hotbarTypes = Array.from(types ?? []);
    this._inventory = inventory ?? null;
    this._blockDefs = blockDefs ?? {};

    const requestedIndex = Number(selectedIndex);
    this._selectedIndex = Number.isInteger(requestedIndex) ? requestedIndex : 0;

    const fragment = document.createDocumentFragment();

    this._hotbarTypes.forEach((type, index) => {
      const label = blockLabel(this._blockDefs, type);
      const count = inventoryCount(this._inventory, type);
      const displayCount = this._creativeMode ? '∞' : String(count);
      const isEmpty = !this._creativeMode && count === 0;
      const selected = index === this._selectedIndex;
      const slot = document.createElement('button');
      const number = document.createElement('span');
      const swatch = document.createElement('span');
      const countLabel = document.createElement('span');
      const name = document.createElement('span');

      slot.type = 'button';
      slot.className = 'hotbar-slot';
      slot.classList.toggle('is-selected', selected);
      slot.classList.toggle('is-empty', isEmpty);
      slot.dataset.hotbarIndex = String(index);
      slot.dataset.index = String(index);
      slot.dataset.blockType = String(type);
      slot.setAttribute('aria-pressed', selected ? 'true' : 'false');
      slot.setAttribute('aria-label', `Select ${label}; ${displayCount} available`);
      slot.title = `${index + 1} · ${label} · ${displayCount} available`;

      number.className = 'slot-number';
      number.textContent = String(index + 1);
      number.setAttribute('aria-hidden', 'true');

      swatch.className = 'block-swatch';
      this._applySwatch(swatch, this._blockDefs, type);
      swatch.setAttribute('aria-hidden', 'true');

      countLabel.className = 'slot-count';
      countLabel.textContent = displayCount;
      countLabel.setAttribute('aria-hidden', 'true');

      name.className = 'slot-label';
      name.textContent = label;
      name.setAttribute('aria-hidden', 'true');

      slot.append(number, swatch, countLabel, name);
      fragment.append(slot);
    });

    hotbar.replaceChildren(fragment);

    if (this._hotbarTypes.length > 0) {
      const safeIndex = clamp(this._selectedIndex, 0, this._hotbarTypes.length - 1);
      this._selectHotbar(safeIndex, false);
    } else {
      this._selectedIndex = -1;
      this.setSelected(null, 'Empty hand');
    }
  }

  renderInventory(inventory, blockDefs, recipes = []) {
    const grid = this.elements.inventoryGrid;
    if (!grid) return;

    this._inventory = inventory ?? null;
    this._blockDefs = blockDefs ?? this._blockDefs ?? {};

    const types = [...new Set([...definitionTypes(this._blockDefs), ...inventoryTypes(this._inventory)])]
      .filter((type) => type !== 'water');
    const carriedTypes = this._creativeMode
      ? types
      : types.filter((type) => inventoryCount(this._inventory, type) > 0);
    const fragment = document.createDocumentFragment();

    if (carriedTypes.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'inventory-empty';
      empty.textContent = 'Your pack is ready for the first find.';
      fragment.append(empty);
    } else {
      carriedTypes.forEach((type) => {
        const label = blockLabel(this._blockDefs, type);
        const count = inventoryCount(this._inventory, type);
        const item = document.createElement('button');
        const swatch = document.createElement('span');
        const name = document.createElement('span');
        const countLabel = document.createElement('span');

        item.type = 'button';
        item.className = 'inventory-item';
        item.dataset.blockType = String(type);
        item.setAttribute('role', 'listitem');
        item.setAttribute('aria-label', `${label}, ${this._creativeMode ? 'unlimited' : count}. Click to equip`);

        swatch.className = 'block-swatch';
        this._applySwatch(swatch, this._blockDefs, type);
        swatch.setAttribute('aria-hidden', 'true');

        name.className = 'inventory-item__name';
        name.textContent = label;
        name.setAttribute('aria-hidden', 'true');

        countLabel.className = 'inventory-item__count';
        countLabel.textContent = this._creativeMode ? '∞' : `×${count}`;
        countLabel.setAttribute('aria-hidden', 'true');

        item.append(swatch, name, countLabel);
        fragment.append(item);
      });
    }

    grid.replaceChildren(fragment);

    const logType =
      types.find((type) => blockLabel(this._blockDefs, type).toLowerCase() === 'log') ??
      types.find((type) => String(type).toLowerCase().includes('log')) ??
      'log';
    const logCount = inventoryCount(this._inventory, logType);

    if (this.elements.craftButton) {
      this.elements.craftButton.disabled = logCount < 1;
      this.elements.craftButton.setAttribute(
        'aria-label',
        logCount > 0 ? `Craft four Planks from one Log; ${logCount} available` : 'Craft four Planks; requires one Log',
      );
    }

    if (this.elements.recipeAvailability) {
      this.elements.recipeAvailability.textContent =
        logCount > 0
          ? `${logCount} ${logCount === 1 ? 'Log' : 'Logs'} available to craft.`
          : 'Collect a Log to craft.';
    }

    this._renderExtraRecipes(recipes);
  }

  _renderExtraRecipes(recipes) {
    const container = this.elements.extraRecipes;
    if (!container) return;

    const extras = (recipes ?? []).filter((recipe) => recipe.id !== 'planks');
    if (extras.length === 0) {
      container.replaceChildren();
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const recipe of extras) {
      const canCraft = typeof this._inventory?.canCraft === 'function'
        ? this._inventory.canCraft(recipe.id)
        : false;
      const card = document.createElement('div');
      card.className = 'recipe-mini';

      const top = document.createElement('div');
      top.className = 'recipe-mini__top';

      const info = document.createElement('div');
      info.className = 'recipe-mini__info';

      const swatch = document.createElement('span');
      swatch.className = 'block-swatch';
      this._applySwatch(swatch, this._blockDefs, recipe.output.type);
      swatch.setAttribute('aria-hidden', 'true');

      const copy = document.createElement('div');
      const title = document.createElement('p');
      title.className = 'recipe-mini__title';
      title.textContent = recipe.title;

      const summary = document.createElement('p');
      summary.className = 'recipe-mini__summary';
      summary.textContent = recipe.summary;

      copy.append(title, summary);
      info.append(swatch, copy);

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'craft-button recipe-mini__button';
      button.dataset.recipeId = recipe.id;
      button.disabled = !canCraft;
      button.textContent = 'Craft';
      button.setAttribute('aria-label', `Craft ${recipe.title}: ${recipe.summary}`);

      top.append(info, button);
      card.append(top);
      fragment.append(card);
    }

    container.replaceChildren(fragment);
  }

  setSelected(type, label) {
    const displayLabel = label || blockLabel(this._blockDefs, type);
    if (this.elements.selectedLabel) {
      this.elements.selectedLabel.textContent = `Equipped · ${displayLabel}`;
      this.elements.selectedLabel.dataset.blockType = type == null ? '' : String(type);
    }
  }

  setTarget(text = '') {
    const value = String(text ?? '').trim();
    const target = this.elements.targetLabel;
    if (!target) return;

    target.textContent = value;
    target.classList.toggle('is-visible', Boolean(value));
    target.setAttribute('aria-hidden', value ? 'false' : 'true');
  }

  setTime(label) {
    const text = String(label ?? '—');
    if (this.elements.timeLabel && this.elements.timeLabel.textContent !== text) {
      this.elements.timeLabel.textContent = text;
    }
  }

  showToast(message, tone = 'default') {
    const toast = this.elements.statusToast;
    if (!toast) return;

    window.clearTimeout(this._toastTimer);
    const safeTone = TOAST_TONES.has(tone) ? tone : 'default';
    toast.textContent = String(message ?? '');
    toast.dataset.tone = safeTone;
    toast.classList.remove('is-visible');

    if (!message) return;

    void toast.offsetWidth;
    toast.classList.add('is-visible');
    this._toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), TOAST_DURATION);
  }

  toggleInventory(force) {
    const next = typeof force === 'boolean' ? force : !this._inventoryOpen;
    if (next === this._inventoryOpen) return this._inventoryOpen;

    this._inventoryOpen = next;
    const panel = this.elements.inventoryPanel;
    panel?.classList.toggle('is-open', next);
    panel?.setAttribute('aria-hidden', next ? 'false' : 'true');
    document.body.classList.toggle('inventory-open', next);

    if (next) {
      this._hideStartScreen();
      if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
        document.exitPointerLock();
      }
      window.requestAnimationFrame(() => panel?.focus({ preventScroll: true }));
    } else if (this._hasStarted && !this._pointerLocked) {
      this._showStartScreen(true);
      window.requestAnimationFrame(() => this.elements.startButton?.focus({ preventScroll: true }));
    }

    return this._inventoryOpen;
  }

  get inventoryOpen() {
    return this._inventoryOpen;
  }

  flashBlocked() {
    const { damageVignette, crosshair } = this.elements;
    window.clearTimeout(this._flashTimer);
    damageVignette?.classList.remove('is-flashing');
    crosshair?.classList.remove('is-blocked');

    if (damageVignette) void damageVignette.offsetWidth;
    damageVignette?.classList.add('is-flashing');
    crosshair?.classList.add('is-blocked');

    this._flashTimer = window.setTimeout(() => {
      damageVignette?.classList.remove('is-flashing');
      crosshair?.classList.remove('is-blocked');
    }, 380);
  }

  _selectHotbar(index, notify) {
    if (index < 0 || index >= this._hotbarTypes.length) return;

    this._selectedIndex = index;
    const type = this._hotbarTypes[index];
    const label = blockLabel(this._blockDefs, type);

    this.elements.hotbar?.querySelectorAll('[data-hotbar-index]').forEach((slot) => {
      const selected = Number(slot.dataset.hotbarIndex) === index;
      slot.classList.toggle('is-selected', selected);
      slot.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });

    this.setSelected(type, label);

    if (notify && this.onSelect) {
      try {
        asPromise(this.onSelect(index, type), (error) => this._reportCallbackError(error, 'Could not select that block.'));
      } catch (error) {
        this._reportCallbackError(error, 'Could not select that block.');
      }
    }
  }

  _hideStartScreen() {
    this.elements.startScreen?.classList.add('is-hidden');
    this.elements.startScreen?.setAttribute('aria-hidden', 'true');
  }

  _showStartScreen(paused) {
    const { startScreen, startKicker, startIntro, startButton } = this.elements;
    startScreen?.classList.toggle('is-paused', paused);
    startScreen?.classList.remove('is-hidden');
    startScreen?.setAttribute('aria-hidden', 'false');

    if (startKicker) startKicker.textContent = paused ? 'Vale paused' : this._startCopy.kicker;
    if (startIntro) {
      startIntro.textContent = paused
        ? 'Adjust your settings or return whenever you are ready.'
        : this._startCopy.intro;
    }
    if (startButton) startButton.textContent = paused ? 'Return to the vale' : this._startCopy.button;
  }
}
