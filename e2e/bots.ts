/* eslint-disable @typescript-eslint/no-explicit-any */
/** Runs inside the page. Plays one job in fixed time steps with a simple robot, until it is over. */
export function play([id, mode, limit, seed]: readonly [string, 'good' | 'idle' | 'wild', number, number]): any {
  const T = (window as any).__game, A = T.app, I = T.input, ui = A.s.ui; T.stop(); let r = seed; Math.random = () => (r = (r * 16807) % 2147483647) / 2147483647;
  if (id) { A.shift = null; A.start(id); } const j = A.job; let t = 0, held = false, x = 0, y = 0, st = 0, nx = 0; const real = I.update, desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(I), 'held')!;
  Object.defineProperty(I, 'held', { get: () => held, configurable: true }); I.update = () => { I.jx = x; I.jy = y; I.steer = st; };
  const toward = (a: any, b: any, k = 1): void => { const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; x = dx / l * k; y = dy / l * k; };
  const bot: Record<string, () => void> = {
    marshal: () => { st = Math.max(-1, Math.min(1, (-j.x * 0.12 - j.a) * 3)); const left = j.y - 26; ui.pressed = j.seen && (j.sp > 0.3 ? j.sp * j.sp / 3.4 > left - 0.25 : left < 1); },
    bridge: () => { const dx = j.door.x - 0.1 - j.p.x, dy = j.door.y - j.p.y, d = Math.hypot(dx, dy); toward(j.p, { x: j.door.x - 0.1, y: j.door.y }, Math.min(1, d * 0.2)); if (d < 0.3) x = y = 0; x *= j.flip; },
    bags: () => { if (!j.dock) held = j.x - 2.3 > j.sp * j.sp / 6.8; else if (j.bag && Math.abs(j.bx + 0.02 - j.cartX) < 0.05) j.tap(); },
    fuel: () => { held = j.pump.litres + j.pump.flow * 0.23 < j.orders[Math.min(2, j.i)] - 4; },
    catering: () => { held = j.h + j.v * 0.45 < j.sill; },
    toilet: () => { if (!j.on) { held = false; if (Math.abs(j.ny) < 0.2) j.tap(); } else held = j.n.p + j.n.v * 0.35 < 0.55 + Math.sin(j.t * 0.75) * 0.13; },
    engine: () => { held = !j.ws.some((w: any) => !w.gone && Math.abs(w.x - j.ex) < 5 && (w.x - j.ex) * w.dir < 2.6); },
    birds: () => { if (j.cool <= -0.1) { const d = j.ducks.filter((k: any) => k.x > j.x + 11 && k.x < j.x + 34 && Math.abs(k.y - 66) < 7).sort((a: any, b: any) => a.x - b.x)[0]; if (d) j.honk({ x: d.x - 0.5, y: 66 + (d.y - 66) * 0.2 }); } },
    suitcase: () => { const g = j.carry ? j.goals[j.leg] : j.at, p = j.p, far = g.x > 30, w0 = p.y < 42 && p.x > -16 && !(j.carry && j.leg) ? { x: -9.2, y: 48 } : g; let w = w0;
      if (j.carry && far) w = p.y < 42 ? w0 : p.x < 24 && p.y < 60 ? { x: 22, y: 62 } : p.x < 28 ? { x: 30, y: 71.5 } : g;
      if (j.carry && !far) w = p.y > 60 && p.x > 31 ? { x: 29, y: 71.5 } : p.y > 12 && p.x > -5 ? (p.y > 53 ? { x: 10, y: 50 } : { x: -9.4, y: 47 }) : p.y > 9.5 && p.x > -26 ? { x: -9.4, y: 8 } : p.x > -30 ? { x: -32.5, y: 8 } : g;
      const h = Math.atan2(w.y - p.y, w.x - p.x), m = j.movers.find((o: any) => { const dx = o.x - p.x, dy = o.y - p.y, f = dx * Math.cos(h) + dy * Math.sin(h); return f > -7 && f < 17 && Math.abs(dy * Math.cos(h) - dx * Math.sin(h)) < 5; });
      if (m) w = Math.abs(Math.cos(h)) > 0.7 ? { x: p.x + Math.sign(Math.cos(h)) * 6, y: m.y > 52 ? m.y - 6 : m.y + 6 } : { x: p.x, y: p.y };
      const a = Math.atan2(w.y - p.y, w.x - p.x) - j.a, turn = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); toward(p, w, j.carry && turn > 0.3 ? 0.45 : 0.85); },
  };
  let next = 0; const wild = (): void => { if (t < next) return; next = t + 0.2 + Math.random(); held = Math.random() < 0.55; x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; st = x; ui.pressed = held; if (Math.random() < 0.5) j.tap(Math.random() * innerWidth, Math.random() * innerHeight); };
  for (; t < limit && !j.sent; t += 1 / 60) { nx = mode === 'good' ? (bot[id]!(), 1) : mode === 'wild' ? (wild(), 1) : 0; A.update(1 / 60); }
  Object.defineProperty(I, 'held', desc); delete I.held; I.update = real; ui.pressed = false; void nx; T.draw();
  const e = document.querySelector('#report')!; return { t: +t.toFixed(1), over: j.sent, win: j.endWin, title: e.querySelector('h1')?.textContent ?? '', total: j.ledger.total, lines: j.ledger.lines.map((l: any) => `${l.text} ${l.euro}`), clock: +j.clock.left.toFixed(1) };
}
