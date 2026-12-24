/** Hand-drawn stroke lettering; the two Os are speaker cones. */
const L: Record<string, string> = {
  S: 'M83 21H38C24 21 17 27 17 36s7 14 21 14h25c14 0 21 6 21 15s-7 14-21 14H15',
  U: 'M19 10v45c0 16 12 24 31 24s31-8 31-24V10',
  B: 'M19 21h39c13 0 19 6 19 14s-6 15-19 15H19M58 50c16 0 23 6 23 15s-7 14-23 14H19V10.500',
  W: 'M10 10 30 84 50 32 70 84 90 10',
  F: 'M19 90V21h64M19 54h54',
  E: 'M84 21H19v58h65M19 50h56',
  R: 'M19 90V21h40c14 0 21 7 21 17s-7 17-21 17H19M54 55l29 35',
};
export function logoSvg(): string {
  let x = 0, out = '';
  for (const c of 'SUBWOOFER') {
    out += c === 'O'
      ? `<g transform="translate(${x} 0)"><circle class="cone" cx="50" cy="50" r="34.500"/><circle class="cap" cx="50" cy="50" r="11"/></g>`
      : `<path transform="translate(${x} 0)" d="${L[c]!}"/>`;
    x += c === 'W' ? 104 : 98;
  }
  return `<svg class="logo" viewBox="0 0 ${x} 100" role="img" aria-label="SUBWOOFER">${out}</svg>`;
}
