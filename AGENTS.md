# Repository Guidelines

## Project Structure & Module Organization

Luma Vale is a static browser voxel sandbox built with native ES modules and Three.js from a CDN; there is no compilation or bundling step.

- `index.html` and `styles.css` define the application shell, HUD, and responsive presentation.
- `src/main.js`, `src/player.js`, and `src/ui.js` coordinate gameplay, input, and DOM state.
- `src/core/` contains deterministic, browser/Node-compatible world, block, inventory, random, and collision logic.
- `src/render/` owns Three.js terrain, atmosphere, and creature rendering.
- `tests/` contains Node unit and contract tests plus the browser smoke test.
- `docs/` stores the curated README preview; `artifacts/` contains ignored browser-test screenshots.

Keep reusable game rules in `src/core/` and isolate DOM or Three.js dependencies in the UI, player, and render modules.

## Build, Test, and Development Commands

- `npm run serve` starts a static server at `http://localhost:8000`.
- `npm test` runs all `node:test` unit and source-contract tests.
- `npm run test:browser` launches the end-to-end Chrome smoke test, including movement, block editing, crafting, responsive layout, and WebGL output.
- `LUMA_HEADED=1 npm run test:browser` keeps Chrome visible while debugging the smoke test.

The browser test expects Google Chrome at the macOS application path. Initial game loads also need network access for the pinned Three.js CDN module.

## Coding Style & Naming Conventions

Use two-space indentation, single quotes, semicolons, and trailing commas in multiline JavaScript. Follow existing ES module syntax. Name variables and functions with `camelCase`, classes with `PascalCase`, constants with `UPPER_SNAKE_CASE`, and files with lowercase kebab-case where multiple words are needed. No formatter or linter is configured, so match surrounding code and keep changes focused.

## Testing Guidelines

Use Node's built-in `node:test` framework and strict assertions. Name focused suites `*.test.js`; reserve `.mjs` for executable browser harnesses. Add deterministic seeds for world-generation cases and test observable contracts for UI or renderer changes. Run both test commands before submitting player-facing changes.

## Commit & Pull Request Guidelines

This checkout has no Git history, so no project-specific commit pattern can be inferred. Use concise, imperative subjects such as `Fix collision at world boundary`. Pull requests should explain behavior changes, include reproduction steps or a seed, list test commands run, link relevant issues, and attach before/after screenshots for visual changes. Keep unrelated refactors in separate changes.
