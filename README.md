# Luma Vale

Luma Vale is an original, browser-based 3D voxel sandbox built with native JavaScript modules and procedural Three.js geometry. Explore a deterministic island, gather blocks, build structures, craft planks, and watch the world move from day to night.

[Play the live demo](https://ponyfly6.github.io/luma-vale/) | [Report a bug](https://github.com/ponyfly6/luma-vale/issues)

![Luma Vale gameplay](docs/luma-vale-gameplay.png)

## Features

- Pointer-lock first-person controls with WASD movement, sprinting, gravity, jumping, and voxel collision.
- Seeded 40x40 terrain with hills, grass, dirt, stone, sand, water, trees, and reproducible worlds.
- Raycast mining and placement with player-overlap protection.
- Seven-slot hotbar, collected-block inventory, and log-to-plank crafting.
- A procedural day/night lighting cycle with sun, moon, stars, fog, and changing sky color.
- A friendly voxel mossling that wanders across valid terrain.
- Procedural geometry and materials only: no downloaded textures, fonts, audio, or game assets.
- No build step and no runtime package dependencies.

## Quick Start

```bash
git clone https://github.com/ponyfly6/luma-vale.git
cd luma-vale
python3 -m http.server 8000
```

Open <http://localhost:8000>. The demo world uses seed `AURORA-1847`.

To recreate or share another world, use the seed field or a URL such as:

```text
http://localhost:8000/?seed=MY-WORLD-SEED
```

## Controls

| Input | Action |
| --- | --- |
| Mouse | Look around |
| Middle click | Select the targeted block type in the hotbar |
| Left click | Mine the targeted block |
| Right click | Place the selected block |
| `W A S D` | Move |
| `Shift` | Sprint |
| `Space` | Jump |
| `1`-`7` | Select a hotbar slot |
| `E` | Open or close inventory |
| `C` | Craft planks when a log is available |
| `Esc` | Release the pointer |

## Development

The project is a static site. Three.js is pinned to `0.170.0` and loaded from jsDelivr.

```bash
npm run serve
npm test
npm run test:browser
```

`npm test` runs deterministic world, inventory, collision, UI, and renderer contract tests with Node's built-in test runner. The browser smoke test drives Chrome through the DevTools protocol and verifies Pointer Lock, mouse look, movement, jumping, block edits, crafting, responsive layouts, creature movement, day/night changes, and nonblank WebGL output.

### Project Structure

| Path | Responsibility |
| --- | --- |
| `src/core/` | Seeded generation, block data, inventory, and collision rules |
| `src/render/` | Instanced voxel rendering, atmosphere, and creature visuals |
| `src/main.js` | Game orchestration and block interaction |
| `src/player.js` | First-person movement and collision integration |
| `src/ui.js` | HUD, inventory, crafting, and start-screen state |
| `tests/` | Unit, contract, and browser smoke tests |

## Current Limits

- Terrain and inventory changes are session-only and reset on refresh.
- Water is decorative and non-solid; there is no swimming, combat, hunger, or health system.
- The prototype has one crafting recipe and one creature species.
- Each edit rebuilds exposed terrain instances, so rapid edits may briefly hitch on slower devices.
- The first load requires network access for the pinned Three.js CDN module.
- The browser smoke harness currently expects Google Chrome at its standard macOS application path.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## AI Disclosure

This project was created by pony with development assistance from **gpt-5.6-sol ultra**.

## License

Luma Vale is available under the [MIT License](LICENSE).
