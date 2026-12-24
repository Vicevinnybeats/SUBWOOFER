# DON'T DROP THE PLANE!

A 3D browser game for phones. Ten small jobs around one very big plane. All of them can go wrong.

Pick a job from the menu, or play a full turnaround: marshal, bags, fuel, toilet truck and pushback on one bill.

| Job | What you do |
| --- | --- |
| Pushback | Steer the tug, keep the wings |
| Marshal | Slide to line up the nose, hold STOP |
| Jet bridge | Steer the wobbly bridge to the door, gently |
| Bags | Hold to drive up, then tap to stack suitcases |
| Fuel | Hold to pump, let go just before the line |
| Catering | Hold and release to keep the lift level |
| Toilet truck | Tap to connect, then hold the pressure in the green |
| Engine start | Hold for power, let go when someone walks past |
| Bird patrol | Tap near ducks to honk them away |
| Lost suitcase | Drive fast, corner gently |

## Pushback controls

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
