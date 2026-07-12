# Voxel Sandbox Implementation Plan

**Goal:** Build a polished, bounded, fully playable first-person voxel sandbox that runs from a static HTTP server with no build step.

**Architecture:** Keep deterministic game rules in browser/Node-compatible ES modules, with Three.js loaded from jsDelivr for rendering. Store blocks in a compact keyed map, render only exposed blocks through one instanced mesh per material, and rebuild those meshes only after edits.

**Tech:** HTML, CSS, native JavaScript modules, Three.js CDN, Node's built-in test runner.

## Implementation

- [x] Add pure modules for seeded randomness/noise, terrain generation, inventory/crafting, and AABB collision helpers.
- [x] Write and run failing tests for deterministic terrain, required terrain materials, crafting conversion, and placement collision.
- [x] Implement the voxel renderer, raycast selection, remove/place actions, and mesh rebuilding.
- [x] Implement pointer-lock first-person controls, WASD movement, gravity, jumping, collision, and safe spawning.
- [x] Add the hotbar, inventory/crafting panel, crosshair, start screen, status feedback, controls overlay, and seed display/input.
- [x] Add a changing day/night sky and lighting rig plus a voxel creature with terrain-following wandering behavior.
- [x] Polish materials, fog, shadows, responsive layout, interaction feedback, and accessibility labels.
- [x] Run unit tests, launch a static server, perform an automated browser smoke test, inspect the rendered game, and fix runtime errors.

## Planned Files

- `index.html`, `styles.css` — application shell and HUD styling.
- `src/core/*.js` — deterministic world, inventory, and collision logic.
- `src/render/*.js` — Three.js world, creature, and atmospheric rendering.
- `src/player.js`, `src/ui.js`, `src/main.js` — input/gameplay orchestration.
- `tests/core.test.js`, `tests/browser-smoke.mjs` — logic and browser checks.
- `README.md`, `package.json` — run/test instructions and scripts.
