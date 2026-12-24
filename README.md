# SUBWOOFER

Drive a sound-system truck through an evacuated city at golden hour. Find each building's resonant frequency, hold the bass, hit DROP on the beat, and get out from under it.

Runs in the browser on phone (landscape, touch) and desktop. Three.js (WebGPU with WebGL2 fallback), Rapier physics and Web Audio. Every model, texture and sound is generated in code.

```bash
npm install
npm run dev
```

| | Phone | Desktop |
|---|---|---|
| Drive | left thumb steers, GAS / BRAKE | WASD or arrows |
| Bass | hold BASS | hold Space |
| Drop | DROP | E |
| Tune | vertical slider | Q / R or mouse wheel |
| Pause | top right | P |

Add `?debug=1` to the address for fps, draw calls, physics bodies and the active renderer.

`npm test` runs the unit tests, `npm run e2e` the browser smoke tests, `npm run build` makes a static site in `dist/` that deploys to Vercel as is.
