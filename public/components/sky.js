// Sky band (SPECS 4.2): GNSS satellites drifting behind the header, and a
// wash that follows the local clock. Decorative only: aria-hidden, no data,
// hidden under reduced motion, and paused when Settings turns it off.

import { $ } from '../dom.js';
import { cc } from '../cc.js';

const NS = 'http://www.w3.org/2000/svg';

// Pixel satellites, one per constellation, each with its PRN.
const SATS = [
  { prn: 'G07', system: 'GPS', top: 4, dur: 64, delay: 0, w: 66, h: 15,
    paths: {"g": "M0 0h3v3h-3zM6 0h3v3h-3zM12 0h3v3h-3zM18 0h3v3h-3zM27 0h3v3h-3zM30 0h3v3h-3zM33 0h3v3h-3zM36 0h3v3h-3zM42 0h3v3h-3zM48 0h3v3h-3zM54 0h3v3h-3zM60 0h3v3h-3zM3 3h3v3h-3zM9 3h3v3h-3zM15 3h3v3h-3zM21 3h3v3h-3zM24 3h3v3h-3zM27 3h3v3h-3zM30 3h3v3h-3zM33 3h3v3h-3zM36 3h3v3h-3zM39 3h3v3h-3zM45 3h3v3h-3zM51 3h3v3h-3zM57 3h3v3h-3zM63 3h3v3h-3zM0 6h3v3h-3zM6 6h3v3h-3zM12 6h3v3h-3zM18 6h3v3h-3zM27 6h3v3h-3zM30 6h3v3h-3zM33 6h3v3h-3zM36 6h3v3h-3zM42 6h3v3h-3zM48 6h3v3h-3zM54 6h3v3h-3zM60 6h3v3h-3zM27 9h3v3h-3zM36 9h3v3h-3zM30 12h3v3h-3zM33 12h3v3h-3z", "b": "M30 9h3v3h-3zM33 9h3v3h-3z"} },
  { prn: 'E11', system: 'Galileo', top: 44, dur: 50, delay: -22, w: 51, h: 18,
    paths: {"b": "M0 0h3v3h-3zM3 0h3v3h-3zM6 0h3v3h-3zM9 0h3v3h-3zM12 0h3v3h-3zM15 0h3v3h-3zM33 0h3v3h-3zM36 0h3v3h-3zM39 0h3v3h-3zM42 0h3v3h-3zM45 0h3v3h-3zM48 0h3v3h-3zM0 3h3v3h-3zM6 3h3v3h-3zM12 3h3v3h-3zM36 3h3v3h-3zM42 3h3v3h-3zM48 3h3v3h-3zM0 6h3v3h-3zM3 6h3v3h-3zM6 6h3v3h-3zM9 6h3v3h-3zM12 6h3v3h-3zM15 6h3v3h-3zM33 6h3v3h-3zM36 6h3v3h-3zM39 6h3v3h-3zM42 6h3v3h-3zM45 6h3v3h-3zM48 6h3v3h-3zM0 9h3v3h-3zM6 9h3v3h-3zM12 9h3v3h-3zM36 9h3v3h-3zM42 9h3v3h-3zM48 9h3v3h-3zM0 12h3v3h-3zM3 12h3v3h-3zM6 12h3v3h-3zM9 12h3v3h-3zM12 12h3v3h-3zM15 12h3v3h-3zM33 12h3v3h-3zM36 12h3v3h-3zM39 12h3v3h-3zM42 12h3v3h-3zM45 12h3v3h-3zM48 12h3v3h-3z", "l": "M3 3h3v3h-3zM9 3h3v3h-3zM15 3h3v3h-3zM33 3h3v3h-3zM39 3h3v3h-3zM45 3h3v3h-3zM3 9h3v3h-3zM9 9h3v3h-3zM15 9h3v3h-3zM33 9h3v3h-3zM39 9h3v3h-3zM45 9h3v3h-3zM24 15h3v3h-3z", "g": "M21 3h3v3h-3zM24 3h3v3h-3zM27 3h3v3h-3zM18 6h3v3h-3zM21 6h3v3h-3zM24 6h3v3h-3zM27 6h3v3h-3zM30 6h3v3h-3zM21 9h3v3h-3zM24 9h3v3h-3zM27 9h3v3h-3zM21 12h3v3h-3zM24 12h3v3h-3zM27 12h3v3h-3zM21 15h3v3h-3zM27 15h3v3h-3z"} },
  { prn: 'R14', system: 'GLONASS', top: 24, dur: 84, delay: -48, w: 51, h: 18,
    paths: {"g": "M15 0h3v3h-3zM18 0h3v3h-3zM21 0h3v3h-3zM24 0h3v3h-3zM27 0h3v3h-3zM30 0h3v3h-3zM33 0h3v3h-3zM3 3h3v3h-3zM9 3h3v3h-3zM12 3h3v3h-3zM15 3h3v3h-3zM18 3h3v3h-3zM21 3h3v3h-3zM24 3h3v3h-3zM27 3h3v3h-3zM30 3h3v3h-3zM33 3h3v3h-3zM36 3h3v3h-3zM39 3h3v3h-3zM45 3h3v3h-3zM0 6h3v3h-3zM6 6h3v3h-3zM12 6h3v3h-3zM15 6h3v3h-3zM21 6h3v3h-3zM27 6h3v3h-3zM33 6h3v3h-3zM36 6h3v3h-3zM42 6h3v3h-3zM48 6h3v3h-3zM3 9h3v3h-3zM9 9h3v3h-3zM12 9h3v3h-3zM15 9h3v3h-3zM18 9h3v3h-3zM21 9h3v3h-3zM24 9h3v3h-3zM27 9h3v3h-3zM30 9h3v3h-3zM33 9h3v3h-3zM36 9h3v3h-3zM39 9h3v3h-3zM45 9h3v3h-3zM15 12h3v3h-3zM18 12h3v3h-3zM21 12h3v3h-3zM24 12h3v3h-3zM27 12h3v3h-3zM30 12h3v3h-3zM33 12h3v3h-3zM24 15h3v3h-3z", "b": "M18 6h3v3h-3zM24 6h3v3h-3zM30 6h3v3h-3z"} },
  { prn: 'C20', system: 'BeiDou', top: 50, dur: 100, delay: -70, w: 45, h: 21,
    paths: {"g": "M12 0h3v3h-3zM15 0h3v3h-3zM9 3h3v3h-3zM18 3h3v3h-3zM12 6h3v3h-3zM15 6h3v3h-3zM15 9h3v3h-3zM12 12h3v3h-3zM15 12h3v3h-3zM18 12h3v3h-3zM21 12h3v3h-3zM24 12h3v3h-3zM27 12h3v3h-3zM12 15h3v3h-3zM15 15h3v3h-3zM18 15h3v3h-3zM21 15h3v3h-3zM24 15h3v3h-3zM27 15h3v3h-3zM12 18h3v3h-3zM15 18h3v3h-3zM18 18h3v3h-3zM21 18h3v3h-3zM24 18h3v3h-3zM27 18h3v3h-3z", "b": "M0 12h3v3h-3zM3 12h3v3h-3zM6 12h3v3h-3zM9 12h3v3h-3zM30 12h3v3h-3zM33 12h3v3h-3zM36 12h3v3h-3zM39 12h3v3h-3zM0 15h3v3h-3zM6 15h3v3h-3zM9 15h3v3h-3zM30 15h3v3h-3zM33 15h3v3h-3zM39 15h3v3h-3zM0 18h3v3h-3zM3 18h3v3h-3zM6 18h3v3h-3zM9 18h3v3h-3zM30 18h3v3h-3zM33 18h3v3h-3zM36 18h3v3h-3zM39 18h3v3h-3z", "l": "M3 15h3v3h-3zM36 15h3v3h-3z"} },
];

// Fixed star positions (% across, px down) for the night sky.
const STARS = [[6, 8], [14, 30], [23, 12], [31, 52], [38, 22], [47, 6], [55, 40], [63, 18], [71, 56], [78, 10], [86, 34], [93, 20]];

function satellite(s) {
  const wrap = document.createElement('div');
  wrap.className = 'sat';
  wrap.style.top = `${s.top}px`;
  wrap.style.animationDuration = `${s.dur}s`;
  wrap.style.animationDelay = `${s.delay}s`;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', s.w);
  svg.setAttribute('height', s.h);
  svg.setAttribute('viewBox', `0 0 ${s.w} ${s.h}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  for (const [tone, d] of Object.entries(s.paths)) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', `px-${tone}`);
    svg.append(p);
  }
  const prn = document.createElement('span');
  prn.className = 'sat-prn';
  prn.textContent = s.prn;
  wrap.title = `${s.system} ${s.prn}`;
  wrap.append(svg, prn);
  return wrap;
}

/** dawn 05–08, day 08–17, dusk 17–19, night 19–05 (local clock). */
export function skyPhase(hour) {
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 19) return 'dusk';
  return 'night';
}

function tick() {
  const sky = $('#sky');
  const phase = skyPhase(new Date().getHours());
  for (const p of ['dawn', 'day', 'dusk', 'night']) sky.classList.toggle(p, p === phase);
}

export function initSky() {
  const sky = $('#sky');
  for (const [x, y] of STARS) {
    const star = document.createElement('span');
    star.className = 'star';
    star.style.left = `${x}%`;
    star.style.top = `${y}px`;
    sky.append(star);
  }
  for (const s of SATS) sky.append(satellite(s));
  tick();
  setInterval(tick, 60_000);
  cc.settings.get().then((r) => setSkyMotion(r.settings.skyMotion)).catch(() => {});
}

/** Settings: "Move the satellites in the header". Off pauses them where they are. */
export function setSkyMotion(on) {
  $('#sky').classList.toggle('still', on === false);
}
