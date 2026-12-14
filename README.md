# Neon Drift

A complete, playable 2D arcade racing game for the browser. Dodge neon traffic on an
endless highway, collect energy orbs, and survive as the grid speeds up.

Built with **Bun**, **TypeScript**, and the **HTML5 Canvas API** — no game engine,
no frontend framework, no runtime dependencies.

## Features

- **Endless highway gameplay** — traffic vehicles and energy orbs spawn dynamically
  while the road, markings, and side grid scroll past.
- **Progressive difficulty** — world speed and obstacle spawn rate increase with
  distance; the current level is shown in the HUD.
- **Fair spawning** — at least one lane always stays open in the spawn zone, so the
  road can never fully block.
- **Scoring & persistence** — score from distance plus orb bonuses; the best score
  is persisted in `localStorage` and shown on the menu and HUD.
- **Full game states** — main menu, playing, paused, and game over, with smooth
  overlay transitions and restart without a page refresh.
- **Polished neon visuals** — glowing road edges, animated lane dashes, vehicle
  underglow and tail lights, engine flame, particle trails/bursts/explosions,
  screen shake, and a vignette.
- **Performance-minded rendering** — pre-rendered glow sprites, a capped particle
  pool, delta-time simulation clamped to avoid tab-switch fast-forwards, auto-pause
  when the tab is hidden.
- **Desktop & mobile controls** — keyboard plus on-screen touch buttons on
  coarse-pointer devices.
- **Responsive** — a fixed 480×800 logical playfield is scaled to any viewport
  (DPR-aware), so gameplay is identical on every screen size.

## Technology stack

| Layer      | Choice                                        |
| ---------- | --------------------------------------------- |
| Runtime    | Bun                                           |
| Language   | TypeScript (strict)                           |
| Rendering  | HTML5 Canvas 2D                               |
| Server     | Bun HTTP server (`Bun.serve`)                 |
| Persistence| Browser `localStorage`                        |
| Build      | `Bun.build` bundles the frontend at server start (in-memory, no artifacts) |

## Installation

```sh
bun install
```

## Development

```sh
bun run dev
```

Starts the server at <http://localhost:3000> with `NODE_ENV=development`
(unminified bundle + sourcemaps). Frontend source changes are picked up
automatically: the server rebuilds the browser bundle on demand when any file
under `src/` changes. Set `PORT` to use a different port.

## Production

```sh
bun run start
```

Runs with `NODE_ENV=production`: the bundle is minified and cached with
`max-age=300`.

## Type checking

```sh
bun run typecheck
```

## Game controls

| Key                     | Action                  |
| ----------------------- | ----------------------- |
| `←` / `→` or `A` / `D`  | Steer left / right      |
| `↑` / `W`               | Boost (raise speed)     |
| `↓` / `S`               | Brake (lower speed)     |
| `Space` / `Enter`       | Start, pause, resume, or retry |
| `P`                     | Pause / resume          |
| `R`                     | Restart                 |

On touch devices, on-screen buttons appear for steering, boost, and brake.

## Project structure

```
neon-drift/
├── src/
│   ├── server.ts          # Bun HTTP server: static files + on-demand client bundle
│   ├── main.ts            # Frontend entry: canvas sizing, resize, visibility, boot
│   ├── styles/
│   │   └── main.css       # Neon UI: HUD, overlays, buttons, touch controls
│   └── game/
│       ├── Game.ts        # State machine, rAF loop, simulation, spawning
│       ├── Player.ts      # Player vehicle movement, clamping, hitbox
│       ├── Obstacle.ts    # Traffic vehicles (kinds, sizes, speed factors)
│       ├── Collectible.ts # Energy orbs
│       ├── Renderer.ts    # Canvas drawing, particles, screen shake, sprites
│       ├── Collision.ts   # AABB / circle-rect overlap tests
│       ├── Input.ts       # Keyboard + touch handling with cleanup
│       ├── Ui.ts          # DOM overlays and HUD updates
│       ├── config.ts      # Tuning constants and helpers
│       └── types.ts       # Shared type definitions
├── public/
│   └── index.html         # Page shell: canvas, HUD, overlays, touch controls
├── package.json
├── tsconfig.json
└── README.md
```

## Verification

The game was verified end-to-end in headless Chromium via the DevTools protocol:

- TypeScript strict type checking passes (`bun run typecheck`).
- All HTTP routes behave correctly (200 for `/`, CSS, and the bundle; 404 for
  unknown routes; 405 for non-GET).
- 32/32 automated browser checks passed, covering: menu → play → steering →
  boost → road clamping → pause/resume → orb pickup scoring → difficulty
  progression → collision → game over → restart via `Space` and `R` →
  best-score persistence across reload → responsive resize → touch controls →
  zero console/page errors.
- Sustained 60 FPS during play in both dev and production builds.

### Known limitations

- No audio (not required by the spec; would need synthesized or bundled sound).
- Touch controls are functional but basic (steer/boost/brake buttons; no swipe
  gestures).
- Best score is per-browser (`localStorage`), with no cross-device sync.