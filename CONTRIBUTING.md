# Contributing to Luma Vale

Thanks for helping improve Luma Vale.

## Development Setup

1. Fork and clone the repository.
2. Start the game with `npm run serve`.
3. Open <http://localhost:8000> in a desktop browser.

There is no build step and no package installation is required.

## Before Opening a Pull Request

Run both verification commands:

```bash
npm test
npm run test:browser
```

Keep reusable rules in `src/core/`, DOM behavior in `src/ui.js`, and Three.js-specific code in `src/render/`. Use deterministic seeds for world-generation tests and include a seed when reporting terrain or collision bugs.

Pull requests should describe the behavior change, list the verification performed, and include before/after screenshots for visual changes. Keep unrelated refactors separate.
