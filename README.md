# Neon Drift

A complete, playable 2D arcade racing game for the browser. Dodge neon traffic on an
endless highway, collect energy orbs, and survive as the grid speeds up.

Built with **Bun**, **TypeScript**, and the **HTML5 Canvas API** — no game engine,
no frontend framework, no runtime dependencies.

## Features

- **Endless highway gameplay** — traffic vehicles and energy orbs spawn dynamically
  while the road, markings, and side grid scroll past.
- **Six distinct vehicles** — sedan, sport coupe, muscle, hyper, phantom and apex
  prototypes, each with its own silhouette, lighting signature and handling stats;
  the starter car stays competitive.
- **Garage & credits economy** — races earn credits from score, distance and orbs;
  spend them in the garage to unlock vehicles. Ownership, selection and balance
  persist in a versioned save and are validated on load (corrupted or legacy data
  is migrated, never crashes).
- **Progressive difficulty** — world speed and obstacle spawn rate increase with
  distance; the current level is shown in the HUD.
- **Fair spawning** — at least one lane always stays open in the spawn zone, so the
  road can never fully block.
- **Scoring & persistence** — score from distance plus orb bonuses; the best score
  is persisted in `localStorage` and shown on the menu and HUD.
- **Full game states** — main menu, playing, paused, game over, plus garage and
  audio settings overlays, with smooth transitions and restart without refresh.
- **Procedural audio** — a Web Audio engine drone whose pitch follows speed and
  synthesised effects for UI, orbs, boosts, crashes and purchases. No audio
  files; the context is created on first user gesture and failures degrade to
  silence. Master volume, SFX, engine and mute settings persist with the save.
- **Polished neon visuals** — glowing road edges, animated lane dashes, vehicle
  underglow and tail lights, engine flame, particle trails/bursts/explosions,
  screen shake, and a vignette.
- **Performance-minded rendering** — pre-rendered glow sprites, a capped particle
  pool, delta-time simulation clamped to avoid tab-switch fast-forwards, auto-pause
  when the tab is hidden.
- **Desktop & mobile controls** — keyboard plus on-screen touch buttons on
  coarse-pointer devices; the touch pad is state-driven and only appears while
  a race is running, never over menus or the garage.
- **Responsive** — a fixed 480×800 logical playfield is scaled to any viewport
  (DPR-aware), so gameplay is identical on every screen size. Overlays query
  the letterboxed stage width (CSS container queries), so the garage stacks to
  a single scrollable column on narrow screens and keeps its two-column layout
  when there is room.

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

## Tests

The `tests/` directory holds headless-Chromium suites driven over the DevTools
protocol. Start a server (`bun run dev` or `bun run start`) and a Chromium with
remote debugging, then point the suites at it:

```sh
chromium --headless=new --no-sandbox --disable-gpu \
  --remote-debugging-port=9222 --user-data-dir=/tmp/nd-chrome &

bun run test:core     # 32 gameplay/regression checks
bun run test:garage   # 27 garage/economy/persistence checks
bun run test:audio    # 18 procedural-audio checks
bun run test:responsive  # 85 responsive-layout / touch-control checks
bun run test:shots    # writes the deliverable screenshots
bun run test:shots:responsive  # responsive before/after screenshots
```

Environment overrides: `CDP_PORT` (default 9222), `GAME_URL` (default
http://localhost:3000/), `SHOTS`/`OUT` for screenshot output directories.

## Game controls

| Key                     | Action                  |
| ----------------------- | ----------------------- |
| `←` / `→` or `A` / `D`  | Steer left / right      |
| `↑` / `W`               | Boost (raise speed)     |
| `↓` / `S`               | Brake (lower speed)     |
| `Space` / `Enter`       | Start, pause, resume, or retry |
| `P`                     | Pause / resume          |
| `R`                     | Restart                 |
| `Esc`                   | Back (close garage / audio; resume from pause) |

In the garage, `←` / `→` (or `A` / `D`) browse vehicles. On touch devices,
on-screen buttons appear for steering, boost, and brake.

## Vehicles, garage & credits

| Vehicle      | Class      | Price  | Character                          |
| ------------ | ---------- | ------ | ---------------------------------- |
| Street Runner| Starter    | —      | Balanced all-rounder               |
| Neon GT      | Sport Coupe| 500    | Long hood, tail-light bar, quick   |
| Shadow RS    | Performance| 1,000  | Wide body, four round lamps        |
| Turbo X      | Rally      | 2,000  | Compact, agile, raised suspension  |
| Phantom      | Hypercar   | 3,500  | Low slung, glowing spine           |
| Apex One     | Supercar   | 5,000  | Wedge nose, fastest of the fleet   |

Races pay `floor(score / 70) + floor(distance_m / 50) + orbs × 2` credits, granted
once per completed run. The garage shows live previews, stat bars and the locked /
owned / selected state of every vehicle; purchases deduct credits atomically and
fail without charging when the balance is too low. The selected vehicle is what
you drive, and it survives reloads.

## Audio

All sound is synthesised at runtime with the Web Audio API — oscillators, filters
and a noise buffer, no assets. The engine drone's pitch, filter cutoff and volume
track world speed; one-shots cover UI clicks, startup, orb pickups, boosts,
crashes, purchases, unlocks, errors, pause and game over. The `AudioContext` is
only created inside a user gesture (autoplay-safe), stops on pause and game over,
and every call path is failure-guarded so audio can never interrupt gameplay.
Settings live in the Audio overlay and persist with the save.

## Project structure

```
neon-drift/
├── src/
│   ├── server.ts          # Bun HTTP server: static files + on-demand client bundle
│   ├── main.ts            # Frontend entry: canvas sizing, resize, visibility, boot
│   ├── styles/
│   │   └── main.css       # Neon UI: HUD, overlays, buttons, touch controls
│   └── game/
│       ├── Game.ts          # State machine, rAF loop, simulation, spawning
│       ├── Player.ts        # Player vehicle movement, clamping, hitbox
│       ├── Obstacle.ts      # Traffic vehicles (specs, sizes, speed factors)
│       ├── Collectible.ts   # Energy orbs
│       ├── Renderer.ts      # Canvas drawing, particles, screen shake, sprites
│       ├── VehicleRenderer.ts # Spec-driven top-down car drawing (shared)
│       ├── Vehicles.ts      # Vehicle catalog, stats, traffic picker
│       ├── Garage.ts        # Garage overlay: preview, browse, purchase
│       ├── Audio.ts         # Procedural Web Audio engine + one-shots
│       ├── Save.ts          # Versioned save: credits, ownership, prefs, migration
│       ├── Economy.ts       # Credit rewards per completed run
│       ├── Collision.ts     # AABB / circle-rect overlap tests
│       ├── Input.ts         # Keyboard + touch handling with cleanup
│       ├── Ui.ts            # DOM overlays, HUD, audio settings panel
│       ├── draw.ts          # Shared canvas helpers (rounded rects, sprites)
│       ├── config.ts        # Tuning constants and helpers
│       └── types.ts         # Shared type definitions
├── public/
│   └── index.html         # Page shell: canvas, HUD, overlays, touch controls
├── tests/
│   ├── verify-core.ts     # CDP gameplay/regression suite (32 checks)
│   ├── verify-garage.ts   # CDP garage/economy suite (27 checks)
│   ├── verify-audio.ts    # CDP procedural-audio suite (18 checks)
│   └── capture-screenshots.ts # Deliverable screenshot capture
├── package.json
├── tsconfig.json
└── README.md
```

## Verification

The game was verified end-to-end in headless Chromium via the DevTools protocol:

- TypeScript strict type checking passes (`bun run typecheck`).
- All HTTP routes behave correctly (200 for `/`, CSS, and the bundle; 404 for
  unknown routes; 405 for non-GET).
- 32/32 core browser checks passed in **both** dev and production builds, covering:
  menu → play → steering → boost → road clamping → pause/resume → orb pickup
  scoring → difficulty progression → collision → game over → restart via `Space`
  and `R` → best-score persistence across reload → responsive resize → touch
  controls → zero console/page errors.
- 27/27 garage checks: catalog browsing, locked/owned/selected states, failed
  purchase never deducting credits, purchase deducting once and auto-selecting,
  credits/selection persisting across reload, Escape closing overlays, gameplay
  keys ignored while the garage is open, pause → audio → back navigation.
- 18/18 audio checks: no `AudioContext` before a user gesture, context running
  after it, engine drone pitch reacting to speed, drone stopping on pause and
  restarting on resume, all ten one-shots firing without throwing, mute/volume/
  engine settings persisting to `localStorage` and applying live.
- Sustained 60 FPS during play in both dev and production builds.

### Known limitations

- Touch controls are functional but basic (steer/boost/brake buttons; no swipe
  gestures).
- Progress is per-browser (`localStorage`), with no cross-device sync or cloud
  save; the save format is versioned so future changes can migrate old data.
- Audio relies on the browser's Web Audio implementation; on environments
  without an audio output device the game simply runs silent.