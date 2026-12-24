# DON'T DROP THE PLANE!

3D browser game: ground crew at an airport. Vite, TypeScript (strict), Three.js, Web Audio, static site.

## Commands
- `npm run dev`, `npm run build` (type check + build), `npm test` (Vitest), `npm run e2e -- --trace off` (Playwright, 390x844 touch and 1440x900)

## Structure
- `src/config.ts`: every tuning value. Tune here, nowhere else.
- `src/logic/`: pure rules, no Three.js, unit-tested. `tow` (plane, bar, runaway, chocks), `geom` (shapes, gaps), `level` (layout, collision outlines), `score` (near misses, clock, pay), `stories` (all jokes and prices), `autopilot` (tests only, proves each flight can be finished)
- `src/game.ts`: one round: modes push, runaway, held, crash, leaving, report; crash physics; camera
- `src/app.ts`: menu, picking jobs, the five-job turnaround, best pay in localStorage
- `src/jobs/`: one class per job on the shared base in `job.ts` (camera, clock, win/fail, slow motion, cleanup); `driving.ts` marshal, bridge, birds, suitcase; `service.ts` bags, fuel, catering, toilet, engine; `index.ts` the list. Their rules live in `logic/jobs.ts`, their jokes next to the job. Pushback itself stays in `game.ts`; jobs borrow its plane and surroundings through `game.park()`.
- `e2e/bots.ts`: a robot per job. A new job needs one, to prove it can be won. `?job=fuel` opens a job directly.
- `src/world/`: `kit` (modelling helper), `models`, `airport` (ground, light, ducks, flying bits)
- `src/input.ts`, `src/ui.ts`, `src/audio.ts`, `src/main.ts` (start, quality, debug)
- Sides, as at a real airport: the plane's left (+x on the stand) has the passenger door, jet bridge and toilet truck; its right (-x) has bags, catering and fuel. Bags, fuel, catering and bridge set `flip = -1` in `job.ts` to mirror themselves.
- Ground plan: x right, y away from the terminal, metres. In 3D that is (x, height, -y). The plane's origin is its main wheels. The visual models must match the outlines in `logic/level.ts`.
- `?test` exposes `window.__game` for the browser tests.

## Rules
- Work one phase at a time. After each: run, check, commit, push, deploy, say what to test, and STOP until the user says go.
- If phase 1 is not fun, change the core. Do not add features to save it.
- Free tools only. No paid APIs or assets. CC0 or open licences go in CREDITS.md.
- Phone first: portrait, one thumb, buttons at least 56 px, safe areas, no zoom or scroll. Also works with mouse and keyboard.
- Original names, models and art. No real airlines. Nobody gets hurt.
- Reduced motion: no shake, no slow motion.
- First load under 5 MB. Never claim phone performance that was not measured: ask for the `?debug=1` numbers.
- No multiplayer, accounts or leaderboard.

## Phases
1. Fun test: pushback only (built)
2. Jobs and menu, asked for by the user: ten jobs to choose from plus a turnaround of five in a row (built, waiting for the user's verdict). Not built: jobs that run at the same time
3. Several stands, money, upgrades, more aircraft, saving
4. Weather, de-icing, events, night shift
5. Sound, polish, settings, phone fixes
