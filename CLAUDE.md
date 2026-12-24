# SUBWOOFER

3D browser game for phone and desktop: drive a sound-system truck through an evacuated city at golden hour and bring buildings down with bass.

## Commands
- `npm run dev` start the dev server
- `npm run build` typecheck and build to `dist/` (static, deployable on Vercel)
- `npm test` unit tests (Vitest)
- `npm run e2e` smoke tests (Playwright, 844x390 touch and 1440x900)

URL switches: `?debug=1` overlay (fps, draw calls, bodies, renderer), `?q=low|medium|high`, `?seed=123`, `?webgl=1` force the WebGL2 fallback, `?test` expose `window.__sub` for tests.

## Rules
- Free tools only. No paid APIs, subscriptions or paid assets.
- Everything must work by touch; buttons at least 56 px, respect safe areas, no accidental zoom or scroll.
- Original name, code, models and art. Generate geometry, textures and sound in code. List any CC0 asset in `CREDITS.md`.
- No people in the city. Empty streets and evacuation signs.
- All gameplay tuning lives in `src/config.ts`.
- Beat timing uses the AudioContext clock, never frame time. Audio starts only after a tap.
- Physics runs on a fixed step with interpolated rendering. Pool everything; allocate nothing large while playing.
- Active physics chunks: max 120 on phone, 400 on desktop. Settled chunks become static rubble that never blocks every route.
- Headless fps says nothing about phones. Never claim phone performance that was not measured on a phone; ask for the `?debug=1` numbers.
- Not now: multiplayer, online leaderboard, more cities.

## Structure
- `src/config.ts` tuning, `src/main.ts` boot and screens, `src/game.ts` one run
- `src/logic/` pure, unit-tested rules: resonance, beat, tempo, scoring, run (timer, goal, landmark), quality
- `src/core/` maths, storage (localStorage in try/catch), settings; `e2e/` Playwright tests
- `src/render/` stage, atmosphere (sun, sky, fog), post, chase camera
- `src/world/` seeded layout (pure data), facades, city, ground, props
- `src/destruction/` chunk plan and pool, collapse logic, GPU particles
- `src/truck/`, `src/audio/`, `src/input/`, `src/ui/`

## Good to know
- Coordinates: Y up, the avenue runs along -Z into the sun, the truck faces -Z.
- WebGPU allows 8 vertex buffers per mesh, so instance data is packed into vec4 attributes. Per-building state lives in uniform arrays indexed by building id (`buildingState.ts`).
- Buildings and their chunks share one material (`massMaterial.ts`): every instance knows its place in the original block, so chunks continue the facade they were cut from.
- `positionNode` runs after instancing: `positionLocal` is already in world space there.
- Particle rings upload only new ranges. Call `destruction.flush()` right before a draw, never without one.
- Generated textures are painted once and shared by every city; `Game.dispose()` frees the rest. Check `renderer.info.memory` stays flat across restarts.
- Low and Medium use lighter models (`Model.lite`) and skip shadows of small fixtures. `ResolutionGovernor` lowers render scale first; if that is not enough, the next visit starts one preset lower (`device` in storage).
- The landmark ignores shockwaves and debris; only `RunState.hitLandmark` fells it.
