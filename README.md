# DON'T DROP THE PLANE!

A 3D browser game for phones. Push a very big plane backwards with a very small tug, and try to keep the wings.

**Status: phase 1, the fun test.** One stand, one small jet, pushback only.

## Play

| | Phone or mouse | Keyboard |
| --- | --- | --- |
| Push back | Hold | W or Up (Shift: full power) |
| Steer the tug | Slide left or right | A/D or Left/Right |
| Push harder | Slide up | Shift |
| Brake, pull forward | Slide down | S or Down |
| Big button | Tap | Space |

The tail goes the way you slide. Too sharp and too fast snaps the tow bar.

Add `?debug=1` for fps, draw calls and triangles, `?q=low`, `?q=medium` or `?q=high` to force a quality level.

## Run

```bash
npm install
npm run dev
```

`npm test` runs the rules tests, `npm run e2e` the browser tests, `npm run build` makes the static site in `dist/`.
