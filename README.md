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

A gamepad works too: left stick steers, triggers drive, A holds bass, X drops, right stick tunes, Start pauses.

## A run

Four minutes. Bring down 40% of the district, or wake the Obelisk (at 60% of the target) and fell it with three perfect drops. You lose when time runs out, the truck is wrecked, or a large chunk lands on it: watch for the warning shadows. Chains, perfect drops and near misses pay the most.

## Your own beat

Settings > Use my beat loads an MP3 or WAV. It is read in the browser and never leaves the device. BPM and first beat are suggested automatically; correct them by typing, tapping or touching the waveform. Files are not kept after a reload, but their tempo is.

With Bluetooth headphones, run Settings > Calibrate once so drops are judged by what you hear.

Add `?debug=1` to the address for fps, draw calls, physics bodies and the active renderer.

`npm test` runs the unit tests, `npm run e2e` the browser smoke tests, `npm run build` makes a static site in `dist/` that deploys to Vercel as is.
