// All DOM/SVG interface: HUD, menus, damage numbers, summon screen, touch controls.
//
//   const ui = createUI(ctx)      ctx.reduceFlash is read live; optional ctx.onPause() (HUD pause button), ctx.uiRoot, ctx.forceTouch
// Rules: menus (title, chooseBuff, pause, results) release pointer lock, take keyboard focus and stop keydown from reaching the
// game (keyup always passes). setHeroes / setWave / lockOn / hurtVignette may be called every frame.
// Screen coordinates are CSS pixels.
import { buffById } from './buffs.js';

const A = new URL('../assets/ui/', import.meta.url).href;
const HERO = {
  kyla: { name: 'Kyla', skill: 'Ace Serve', burst: 'Aloha Serve', role: 'Sun spiker' },
  gabe: { name: 'Gabe', skill: 'House Special', burst: 'Happy Hour', role: 'Emerald alchemist' },
};
const OTHER = { kyla: 'gabe', gabe: 'kyla' };
const RARITY = { 3: ['#5fd6e6', '#1f8fb8'], 4: ['#ff9ac2', '#c8447f'], 5: ['#ffd76a', '#f08a1c'] };

// ---------------------------------------------------------------- small helpers
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const $ = (e, s) => e.querySelector(s), $$ = (e, s) => [...e.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const clock = (t) => { t = Math.max(0, t | 0); return `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`; };
const num = (v) => Math.round(v).toLocaleString('en-US');
// Change-only writers: no DOM work when the value is the same.
const wProp = (el, name) => { let v; return (x) => { if (x !== v) { v = x; el.style.setProperty(name, x); } }; };
const wText = (el) => { let v; return (x) => { if (x !== v) { v = x; el.textContent = x; } }; };
const wCls = (el, name) => { let v; return (x) => { x = !!x; if (x !== v) { v = x; el.classList.toggle(name, x); } }; };
const q = (v, n = 240) => Math.round(clamp(v, 0, 1) * n) / n;
const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

const svg = (vb, inner, cls = '') => `<svg class="${cls}" viewBox="${vb}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ic = (inner, w = 2) => svg('0 0 48 48', inner, 'i').replace('<svg', `<svg stroke-width="${w}"`);
const F = 'fill="currentColor" fill-opacity=".25"', SOL = 'fill="currentColor" stroke="none"';
const ray = (cx, cy, a, b, n, o = 0) => { let d = ''; for (let i = 0; i < n; i++) { const t = o + i / n * Math.PI * 2; d += `M${(cx + Math.cos(t) * a).toFixed(1)} ${(cy + Math.sin(t) * a).toFixed(1)}L${(cx + Math.cos(t) * b).toFixed(1)} ${(cy + Math.sin(t) * b).toFixed(1)}`; } return `<path d="${d}"/>`; };
const ICON = {
  kylaSkill: ic(`<circle ${F} cx="33" cy="15" r="9"/><path d="M26 9.500c3 4 3.500 8 1.500 12M33 6c4 4 5 10 3 17.500"/><path d="M4 42 14 30l6 7 6-13" stroke-dasharray="3.500 4"/><path d="M4 45h40"/><path d="M9 14h9M6 20h8"/>`),
  gabeSkill: ic(`<path ${F} d="M20 5h8v9c5 2 9 7 9 13a13 13 0 0 1-26 0c0-6 4-11 9-13Z"/><path d="M17 5h14M12 26c4-3 8 3 12 0s8-3 12 0"/><path d="M24 30v7M20.500 33.500h7"/><path d="M4 44c4-3 7 1 10 0s6-3 10 0 7 1 10 0 6-3 10 0"/>`),
  kylaBurst: ic(`<circle ${F} cx="24" cy="24" r="10"/><path d="M18 17c4 4 5 9 3 16M25 14c5 5 6 12 3 19"/>${ray(24, 24, 14, 21, 8)}${ray(24, 24, 14, 17, 8, Math.PI / 8)}`),
  gabeBurst: ic(`<path ${F} d="M18 14h12v5l6 14a7 7 0 0 1-6 10H18a7 7 0 0 1-6-10l6-14Z"/><path d="M16 14h16M14 31c4-3 7 2 10 0s6-3 10 0"/><circle cx="20" cy="37" r="1.500"/><circle cx="28" cy="36" r="2"/><path d="M24 3v5M14 5l2 4M34 5l-2 4M5 22c2-1 3-1 5 0M43 22c-2-1-3-1-5 0"/>`),
  attack: ic(`<path ${F} d="M12 30c-3-6 0-9 4-6l3 4V11c0-4 5-4 5 0v9-12c0-4 5-4 5 0v13-10c0-4 5-4 5 0v13l2-5c2-3 5-2 4 2l-3 12c-1 6-5 9-11 9s-9-3-11-7Z"/>`),
  dash: ic(`<path ${F} d="m25 10 14 14-14 14v-8H12l6-6-6-6h13Z"/><path d="M4 18h5M3 24h9M4 30h5"/>`),
  jump: ic(`<path ${F} d="M24 6 37 20h-8v11h-10V20h-8Z"/><path d="M8 40c4-3 7 1 10 0s6-3 10 0 7 1 12 0"/>`),
  swap: ic(`<path d="M9 19a16 16 0 0 1 28-5l2 3M39 9v8h-8M39 29a16 16 0 0 1-28 5l-2-3M9 39v-8h8"/>`),
  pause: ic(`<path d="M18 13v22M30 13v22"/>`, 4),
  crab: ic(`<path ${F} d="M12 28c0-7 5-11 12-11s12 4 12 11-5 9-12 9-12-2-12-9Z"/><path d="M20 17v-4M28 17v-4M12 26c-5-1-8-5-8-10l4 3 3-6c3 4 3 8 1 11M36 26c5-1 8-5 8-10l-4 3-3-6c-3 4-3 8-1 11M12 34l-5 4M36 34l5 4M15 37l-3 5M33 37l3 5"/>`),
  clock: ic(`<circle ${F} cx="24" cy="25" r="16"/><path d="M24 15v10l7 4M19 4h10"/>`),
  dice: ic(`<path d="M10 19a15 15 0 0 1 27-3l3 4M40 11v9h-9M38 29a15 15 0 0 1-27 3l-3-4M8 37v-9h9"/><path ${SOL} d="M24 18q0 6 6 6-6 0-6 6 0-6-6-6 6 0 6-6Z"/>`),
};
// One five-pointed star for every rating in the game (vector, never baked into art).
const STAR = (() => { let d = ''; for (let i = 0; i < 10; i++) { const t = i * Math.PI / 5, k = i % 2 ? 5 : 10.6; d += `${i ? 'L' : 'M'}${(12 + Math.sin(t) * k).toFixed(2)} ${(12.8 - Math.cos(t) * k).toFixed(2)}`; } return `<svg class="st" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}Z"/></svg>`; })();
const starRow = (n) => `<span class="stars" role="img" aria-label="${n} star">${STAR.repeat(n)}</span>`;
// Buff paintings: assets/ui/buffs/<id>.webp for the summon cards, atlas.webp (8 x 5 cells, this order) for every small icon.
// spare3 / spare4 / spare5 stand in for a buff that has no painting yet.
const ART = 'spicyBowl plateLunch goldenHour mainCharacter serveDrills slippers coreDay shaveIce powerBank spf cannonball musubi sunburn topShelf spare3 fullSend gardenParty extraBounce splashZone lastCall seenInstantly hydrated prickly groupChat hotSand pityTimer spare4 twinSuns mimosa shaka tagTeam guaranteed plotArmor endlessSummer spare5'.split(' ');
const artId = (o) => ART.includes(o.id) ? o.id : 'spare' + o.stars, artUrl = (o) => `${A}buffs/${artId(o)}.webp`;
const thumb = (o) => { const i = ART.indexOf(artId(o)); return `<i class="th" style="background-position:${(i % 8 / 7 * 100).toFixed(2)}% ${(i / 8 | 0) * 25}%"></i>`; };
const tile = (o, cls = '', big = '') => `<span class="tile r${o.stars} ${cls}" aria-hidden="true"><span class="pic">${thumb(o)}${big}</span></span>`;
// What an owned buff gives today: the whole line if it is short, otherwise only the numbers this pick would change.
const nowText = (o, lv) => { const t = o.buff?.text; if (!lv || !t) return ''; const a = t(lv); if (a.length <= 30) return a; const n = (x) => x.match(/[+-]?\d+(?:\.\d+)?(?:%| \w+)?/g) || [], b = n(t(lv + 1)); return n(a).filter((x, i) => x !== b[i]).join(', '); };
const held = new Map(); // keeps painted images decoded, so a card never pops in
const hold = (url) => { let i = held.get(url); if (!i) { i = new Image(); i.decoding = 'async'; i.src = url; held.set(url, i); } return i.decode().catch(() => {}); };
const pipRow = (lv, max, next) => `<span class="pips" aria-hidden="true">${Array.from({ length: max }, (_, j) => `<i class="${j < lv ? 'on' : next && j === lv ? 'nx' : ''}"></i>`).join('')}${lv + (next ? 1 : 0) > max ? '<b>+</b>' : ''}</span>`;
const corner = '<svg viewBox="0 0 60 60" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round" aria-hidden="true"><path d="M1 60V21C1 9 9 1 21 1h39"/><path d="M7 38c-1-16 9-30 26-30 8 0 13 5 13 11s-5 10-10 9-7-5-5-8 6-2 6 0"/><circle cx="10" cy="46" r="1.500" fill="currentColor" stroke="none"/></svg>';
const frame = `<span class="frame" aria-hidden="true">${corner.repeat(4)}</span>`;
const divider = `<svg class="divider" viewBox="0 0 320 28" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round" aria-hidden="true"><path d="M150 21a10 10 0 0 1 20 0"/><path d="M160 6V2M150.500 10.500l-3-3M169.500 10.500l3-3M146 17l-4-1.500M174 17l4-1.500"/><path d="M188 21h128M132 21H4"/><path d="M188 21c2-8 13-9 15-3 1 4-4 6-6 3M132 21c-2-8-13-9-15-3-1 4 4 6 6 3"/><path d="M316 21l3 0M4 21H1" stroke-width="3"/></svg>`;
const waves = (n = 2) => `<svg class="wv" viewBox="0 0 240 40" preserveAspectRatio="none" aria-hidden="true">${Array.from({ length: n }, (_, k) => `<path d="M0 ${8 + k * 7}q15 -9 30 0t30 0 30 0 30 0 30 0 30 0 30 0 30 0V40H0Z"/>`).join('')}</svg>`;

const isTouchDevice = () => matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches);

// ================================================================ createUI
export function createUI(ctx = {}) {
  if (![...document.styleSheets].some((s) => (s.href || '').includes('ui.css')) && !document.querySelector('link[href*="ui.css"]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('./ui.css', import.meta.url).href; document.head.append(l);
  }
  const root = h(`<div class="ui">
    <canvas class="fx" aria-hidden="true"></canvas><div class="vig" aria-hidden="true"></div><div class="low" aria-hidden="true"></div>
    <div class="lock" aria-hidden="true">${svg('0 0 60 60', '<path d="M30 3q2.500 7 0 11-2.500-4 0-11ZM57 30q-7 2.500-11 0 4-2.500 11 0ZM30 57q-2.500-7 0-11 2.500 4 0 11ZM3 30q7-2.500 11 0-4 2.500-11 0Z" fill="currentColor"/><path d="M18 10a23 23 0 0 1 5-2M37 8a23 23 0 0 1 5 2M50 18a23 23 0 0 1 2 5M52 37a23 23 0 0 1-2 5M42 50a23 23 0 0 1-5 2M23 52a23 23 0 0 1-5-2M10 42a23 23 0 0 1-2-5M8 23a23 23 0 0 1 2-5" stroke-width="2"/>')}</div>
    <div class="stam" aria-hidden="true"><svg viewBox="0 0 40 100" fill="none" stroke-linecap="round"><path class="b" d="M8 6A62 62 0 0 1 8 94"/><path class="f" pathLength="100" d="M8 94A62 62 0 0 0 8 6"/></svg></div>
    <div class="hud" hidden></div><div class="mid" aria-live="polite"></div><div class="toasts" role="status"></div><div class="cut" aria-hidden="true"></div><div class="letter" aria-hidden="true"><i></i><i></i><div class="area"></div></div>
    <div class="menus"></div></div>`);
  (ctx.uiRoot || document.body).append(root);
  let touch = ctx.forceTouch ?? isTouchDevice(), onInput = null, hudOn = false, U = 16, W = innerWidth, H = innerHeight;
  const reduced = () => ctx.reduceFlash || matchMedia('(prefers-reduced-motion: reduce)').matches;

  function layout() {
    W = innerWidth; H = innerHeight;
    const portrait = W < H * .9, compact = !portrait && H < 520;
    const k = portrait ? clamp(W / 420, .82, 1.7) : compact ? clamp(H / 560, .64, .8) : clamp(Math.min(W / 1280, H / 720), .72, 2.4);
    U = 16 * k; document.documentElement.style.fontSize = U + 'px';
    root.classList.toggle('portrait', portrait); root.classList.toggle('compact', compact); root.classList.toggle('touch', touch);
    sizeFx();
  }

  // -------------------------------------------------------------- floating numbers (one canvas, pre-rendered glyphs)
  const cv = $(root, '.fx'), g = cv.getContext('2d'); let dpr = 1;
  const PAL = {
    sun: ['#fff6c9', '#ffb01f', '#6e2300'], tonic: ['#eaffdf', '#3be39a', '#063f31'], bloom: ['#fff0f6', '#ff6fae', '#5c0d38'],
    phys: ['#ffffff', '#efe3cf', '#2c2150'], heal: ['#efffd2', '#7be858', '#17491c'], hurt: ['#ffd9cc', '#ff4a3d', '#4d0711'],
  };
  const EM = 56, CH = '0123456789+-'; let atlas = {}, words = new Map(), adv = {};
  function glyph(text, font, [a, b, s], sw) {
    const c = document.createElement('canvas'), x = c.getContext('2d'), P = EM * dpr; x.font = font.replace('$', P);
    const w = x.measureText(text).width, pad = P * .3; c.width = Math.ceil(w + pad * 2 + P * .15); c.height = Math.ceil(P * 1.5);
    x.font = font.replace('$', P); x.textBaseline = 'alphabetic'; x.lineJoin = 'round';
    x.setTransform(1, 0, -.12, 1, pad + P * .13, P * 1.1);
    x.strokeStyle = s; x.lineWidth = P * sw; x.globalAlpha = .92; x.strokeText(text, 0, 0); x.globalAlpha = 1;
    const gr = x.createLinearGradient(0, -P * .72, 0, 0); gr.addColorStop(.1, a); gr.addColorStop(.85, b); x.fillStyle = gr; x.fillText(text, 0, 0);
    c.adv = w / P; c.pad = pad / P; return c;
  }
  const NUMF = '900 $px "DM UI", Arial, sans-serif', DISF = 'italic 900 $px "Fraunces UI", Georgia, serif';
  function buildAtlas() { atlas = {}; words.clear(); for (const k in PAL) { atlas[k] = {}; for (const c of CH) atlas[k][c] = glyph(c, NUMF, PAL[k], .2); } }
  function sizeFx() { const d = Math.min(devicePixelRatio || 1, 2); cv.width = W * d; cv.height = H * d; if (d !== dpr || !atlas.sun) { dpr = d; buildAtlas(); } wake(); }
  const N = 60, pool = Array.from({ length: N }, () => ({ on: false, x: 0, y: 0, vx: 0, t: 0, life: 1, size: 1, s: '', set: null, crit: false, word: null }));
  let head = 0, live = 0, raf = 0, last = 0, bars = null, dirty = false;
  function spawn() { const n = pool[head]; head = (head + 1) % N; if (!n.on) live++; n.on = true; n.t = 0; n.word = null; wake(); return n; }
  function wake() { if (!raf && (live || bars?.length || dirty)) { last = performance.now(); raf = requestAnimationFrame(frameFx); } }
  function frameFx(now) {
    raf = 0; const dt = Math.min(.05, (now - last) / 1000); last = now;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, cv.width, cv.height); dirty = false;
    if (bars?.length) { drawBars(); dirty = true; }
    for (let i = 0; i < N; i++) {
      const n = pool[(head + i) % N]; if (!n.on) continue;
      n.t += dt; const k = n.t / n.life; if (k >= 1) { n.on = false; live--; dirty = true; continue; }
      // Pop: overshoot down to size, hold, then drift and fade.
      const p = Math.min(1, n.t / (n.crit ? .16 : .11)), pop = n.crit ? 1 + (1 - p) * (1 - p) * 1.25 - Math.sin(p * Math.PI) * .12 : 1 + (1 - p) * .75;
      const px = n.size * pop * (k > .72 ? 1 - (k - .72) * .5 : 1), rise = U * (n.word ? 1.1 : 1.9) * (k * k * .55 + k * .45);
      g.globalAlpha = Math.min(1, n.t / .04) * (k > .66 ? 1 - (k - .66) / .34 : 1);
      let x = (n.x + n.vx * k) * dpr; const y = (n.y - rise) * dpr, sc = px / EM;
      if (n.word) { g.drawImage(n.word, x - n.word.width * sc / 2, y - n.word.height * sc / 2, n.word.width * sc, n.word.height * sc); continue; }
      let w = 0; for (let j = 0; j < n.s.length; j++) w += n.set[n.s[j]].adv; x -= w * px * dpr / 2;
      for (let j = 0; j < n.s.length; j++) { const c = n.set[n.s[j]]; g.drawImage(c, x - c.pad * px * dpr, y - c.height * sc * .55, c.width * sc, c.height * sc); x += c.adv * px * dpr * .97; }
    }
    if (live || dirty) raf = requestAnimationFrame(frameFx);
  }
  function drawBars() {
    g.scale(dpr, dpr);
    for (const b of bars) {
      const w = b.w || U * 3.2, y = b.y, x = b.x - w / 2, hh = Math.max(4, U * .3);
      g.fillStyle = 'rgba(24,17,58,.72)'; g.beginPath(); g.roundRect(x - 1.5, y - 1.5, w + 3, hh + 3, hh); g.fill();
      if (b.k > 0) { g.fillStyle = b.soak > 0 ? '#4be3a0' : '#ff7a5c'; g.beginPath(); g.roundRect(x, y, Math.max(hh, w * b.k), hh, hh); g.fill(); }
      if (b.armor > 0) { g.fillStyle = '#fff3d6'; g.beginPath(); g.roundRect(x, y - hh * .9, w * b.armor, hh * .5, hh); g.fill(); }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  // -------------------------------------------------------------- HUD
  const hud = $(root, '.hud');
  const cdBtn = (p, key) => `<button type="button" class="sk ${p}" data-p="${p}"><span class="halo"></span><span class="disc"><span class="liq">${waves(2)}</span><span class="ico"></span><span class="cd"></span></span><svg class="ring" viewBox="0 0 100 100" fill="none"><circle class="b" cx="50" cy="50" r="47"/><circle class="f" pathLength="100" cx="50" cy="50" r="47" transform="rotate(-90 50 50)"/></svg><b class="n"></b><kbd>${key}</kbd></button>`;
  const member = (id, key) => `<button type="button" class="pm ${id}" data-p="swap" data-who="${id}" aria-label="Swap to ${HERO[id].name}">
      <span class="inf"><span class="nm">${HERO[id].name}</span><span class="bar"><i class="hp"></i><i class="sh"></i></span></span>
      <span class="por"><img src="${A}${id}.webp" alt="" draggable="false"><span class="cd"></span>
      <svg viewBox="0 0 100 100" fill="none"><circle class="b" cx="50" cy="50" r="46"/><circle class="f" pathLength="100" cx="50" cy="50" r="46" transform="rotate(-90 50 50)"/><circle class="r" pathLength="100" cx="50" cy="50" r="46" transform="rotate(-90 50 50)"/></svg></span>
      <kbd>${key}</kbd><span class="relay">Relay</span></button>`;
  hud.append(...[
    `<div class="wave"><div class="emb">${svg('0 0 80 80', `<circle cx="40" cy="40" r="25" fill="var(--ink)" stroke-width="1.500"/>${ray(40, 40, 29, 36, 12)}${ray(40, 40, 29, 32, 12, Math.PI / 12)}<circle class="f" pathLength="100" cx="40" cy="40" r="25" stroke-width="3.500" transform="rotate(-90 40 40)"/>`).replace('<svg', '<svg stroke-width="1.500"')}<b></b></div>
      <div class="wi"><span class="t1"></span><span class="t2"><span>${ICON.crab}<b class="k"></b></span><span>${ICON.clock}<b class="c"></b></span></span></div></div>`,
    `<div class="own" aria-label="Buffs this run"></div>`,
    `<div class="bossbar" hidden><span class="nm"></span><span class="bar"><i class="gh"></i><i class="hp"></i><i class="tk"></i></span></div>`,
    `<div class="party">${member('kyla', 1)}${member('gabe', 2)}</div>`,
    `<div class="combo"><b></b><span>hits</span></div>`,
    `<div class="vit"><span class="rally">${svg('0 0 24 24', `<circle cx="12" cy="12" r="4.500" fill="currentColor"/>${ray(12, 12, 7.5, 10.5, 8)}`).replace('<svg', '<svg stroke-width="2"')}Rally <b></b></span><span class="bar"><i class="gh"></i><i class="hp"></i><i class="sh"></i></span><span class="v" role="img" aria-label="Health"></span></div>`,
    `<div class="acts">${cdBtn('skill', 'E')}${cdBtn('burst', 'Q')}
      <button type="button" class="tb attack" data-p="attack" aria-label="Attack">${ICON.attack}</button><button type="button" class="tb dash" data-p="dash" aria-label="Dash">${ICON.dash}</button><button type="button" class="tb jump" data-p="jump" aria-label="Jump">${ICON.jump}</button><button type="button" class="tb swp" data-p="swap" aria-label="Swap hero">${ICON.swap}</button></div>`,
    `<button type="button" class="pz" aria-label="Pause">${ICON.pause}</button>`,
  ].map(h));
  // maker's credit: on every screen, so any screenshot or recording carries the handle
  const link = (cls, href, label, svgIn, text = '') => `<a class="${cls}" href="${href}" target="_blank" rel="noopener" aria-label="${label}" title="${label}">${svg('0 0 24 24', svgIn).replace('<svg', '<svg stroke-width="2"')}${text}</a>`;
  const credit = h(`<div class="credit"><span>Made with AI by <b>Gabriel MY</b></span>${link('ig', 'https://www.instagram.com/gabrielmy/', 'Instagram: @gabrielmy', '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.200"/><circle cx="17.300" cy="6.700" r=".6" fill="currentColor"/>', '<b>@gabrielmy</b>')}${link('li', 'https://www.linkedin.com/in/gabrielyanagihara/', 'LinkedIn: Gabriel Yanagihara', '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7.500 10.500V17M7.500 7.300v.1M11.500 17v-6.500M11.500 13.500c0-3.800 5-3.800 5 0V17"/>')}${link('web', 'https://www.gabrielyanagihara.com/', 'Website: gabrielyanagihara.com', '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5.500 5.500 5.500 12.500 0 18M12 3c-5.500 5.500-5.500 12.500 0 18"/>')}</div>`);
  credit.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a) { a.blur(); ctx.onLeave?.(); } }); root.append(credit);
  hud.prepend(h('<div class="tz"><div class="lz"></div><div class="sz"><div class="stick"><i></i></div></div></div>'));

  const E = { skill: $(hud, '.sk.skill'), burst: $(hud, '.sk.burst'), vit: $(hud, '.vit'), acts: $(hud, '.acts') };
  const mk = (id) => { const e = $(hud, '.pm.' + id); return { hp: wProp($(e, '.hp'), '--k'), sh: wProp($(e, '.sh'), '--k'), en: wProp($(e, '.f'), 'stroke-dashoffset'), cd: wProp($(e, '.cd'), '--k'), re: wProp($(e, '.r'), 'stroke-dashoffset'), act: wCls(e, 'act'), down: wCls(e, 'down'), full: wCls(e, 'full'), lit: wCls(e, 'lit'), low: wCls(e, 'lo') }; };
  const P = { kyla: mk('kyla'), gabe: mk('gabe') };
  const V = {
    hp: wProp($(E.vit, '.hp'), '--k'), gh: wProp($(E.vit, '.gh'), '--k'), sh: wProp($(E.vit, '.sh'), '--k'), tx: wText($(E.vit, '.v')), lo: wCls(E.vit, 'lo'), rn: wText($(E.vit, '.rally b')), ron: wCls($(E.vit, '.rally'), 'on'),
    scd: wProp($(E.skill, '.cd'), '--k'), sn: wText($(E.skill, '.n')), srdy: wCls(E.skill, 'ready'), sring: wProp($(E.skill, '.f'), 'stroke-dashoffset'),
    bcd: wProp($(E.burst, '.cd'), '--k'), bn: wText($(E.burst, '.n')), brdy: wCls(E.burst, 'ready'), bring: wProp($(E.burst, '.f'), 'stroke-dashoffset'), bl: wProp($(E.burst, '.liq'), '--k'),
    stam: wProp($(root, '.stam .f'), 'stroke-dashoffset'), ston: wCls($(root, '.stam'), 'on'), stlo: wCls($(root, '.stam'), 'lo'),
  };
  let active = null;
  const cdText = (s) => s <= .04 ? '' : s < 10 ? s.toFixed(1) : String(Math.ceil(s));
  function setHeroes(o) {
    const a = o[o.active]; if (!a) return;
    if (o.active !== active) {
      active = o.active; root.classList.toggle('is-gabe', active === 'gabe'); const H0 = HERO[active];
      $(E.skill, '.ico').innerHTML = ICON[active + 'Skill']; $(E.burst, '.ico').innerHTML = ICON[active + 'Burst'];
      E.skill.setAttribute('aria-label', `Skill: ${H0.skill}`); E.burst.setAttribute('aria-label', `Burst: ${H0.burst}`); replay(E.acts, 'swapin'); replay(E.vit, 'swapin');
    }
    for (const id in P) {
      const p = P[id], s = o[id]; if (!s) continue; const isA = id === active, k = q(s.hp / s.max), en = clamp(s.energy / s.cost, 0, 1);
      p.hp(k); p.sh(q((s.shield || 0) / s.max)); p.en(100 - Math.round(en * 100)); p.act(isA); p.down(s.down); p.full(en >= 1 && s.burstCd <= 0 && !s.down); p.low(k < .3 && !s.down);
      p.cd(isA ? 0 : q(o.swapCd || 0, 60)); const lit = !isA && !s.down && o.relay > 0 && (!o.relayFor || o.relayFor === id); p.lit(lit); if (lit) p.re(100 - Math.round(o.relay * 100));
    }
    const k = q(a.hp / a.max, 480); V.hp(k); V.gh(k); V.sh(q((a.shield || 0) / a.max)); V.lo(k < .3);
    V.tx(`${Math.ceil(a.hp)}${a.shield > 0 ? '  +' + Math.ceil(a.shield) : ''}  /  ${Math.round(a.max)}`);
    V.ron(active === 'kyla' && o.rally > 0); if (o.rally > 0) V.rn('x' + o.rally);
    const sk = a.skillMax ? a.skillCd / a.skillMax : 0; V.scd(q(sk, 120)); V.sring(Math.round(q(sk, 100) * 100)); V.sn(cdText(a.skillCd)); V.srdy(a.skillCd <= 0);
    const en = clamp(a.energy / a.cost, 0, 1); V.bl(q(en, 100)); V.bring(100 - Math.round(en * 100)); V.bcd(q(a.burstMax ? a.burstCd / a.burstMax : 0, 120)); V.bn(cdText(a.burstCd)); V.brdy(en >= 1 && a.burstCd <= 0);
    const st = o.stamina ?? 1; V.stam(100 - Math.round(st * 100)); V.ston(hudOn && o.staminaShow); V.stlo(st < .25);
  }
  const wv = $(hud, '.wave'), bs = $(hud, '.bossbar');
  const WV = { n: wText($(wv, '.emb b')), t: wText($(wv, '.t1')), k: wText($(wv, '.k')), c: wText($(wv, '.c')), f: wProp($(wv, '.f'), 'stroke-dashoffset'), bn: wText($(bs, '.nm')), bh: wProp($(bs, '.hp'), '--k'), bg: wProp($(bs, '.gh'), '--k'), bon: wCls(hud, 'hasboss'), ben: wCls(bs, 'rage') };
  function setWave(o) {
    WV.n(String(o.n)); WV.t(o.left > 0 ? `${o.left} ${o.unit || 'crab'}${o.left === 1 ? '' : 's'} left` : 'Wave clear'); WV.k(String(o.kills ?? 0)); WV.c(clock(o.time || 0));
    WV.f(Math.round(100 * clamp(o.total ? o.left / o.total : 0, 0, 1)));
    const b = o.boss; WV.bon(b); if (bs.hidden === !!b) bs.hidden = !b;
    if (b) { const k = q(b.hp / b.max, 600); WV.bn(b.name); WV.bh(k); WV.bg(k); WV.ben(k <= .4); }
  }
  const normBuffs = (list) => Array.isArray(list) ? list.map((x) => ({ b: x.buff || (x.icon ? x : buffById(x.id)), level: x.level || x.lvl || 1 })).filter((x) => x.b) : Object.entries(list || {}).map(([id, level]) => ({ b: buffById(id), level })).filter((x) => x.b && x.level);
  const chip = ({ b, level }) => `<span class="chip r${b.stars}" title="${esc(b.name)}, level ${level}">${thumb(b)}${level > 1 ? `<b>${level}</b>` : ''}</span>`;
  const byRank = (a, b) => b.b.stars - a.b.stars || b.level - a.level; // rarity first, then level
  let owned = [];
  function ownedBuffs(list) {
    owned = normBuffs(list).sort(byRank); const cap = 9, el = $(hud, '.own');
    el.innerHTML = owned.slice(0, cap).map(chip).join('') + (owned.length > cap ? `<span class="chip more">+${owned.length - cap}</span>` : '');
  }
  const cmb = $(hud, '.combo'), cmbN = $(cmb, 'b'); let comboV = 0;
  function combo(n) {
    if (n === comboV) return; const up = n > comboV; comboV = n; cmb.classList.toggle('on', n > 1); if (n < 2) return;
    cmbN.textContent = n; cmb.classList.toggle('hot', n >= 50); if (up) cmbN.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 160, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  const lk = $(root, '.lock'), lkOn = wCls(lk, 'on'), vig = wProp($(root, '.vig'), 'opacity');

  // -------------------------------------------------------------- banners, toasts, cut-in, letterbox
  const mid = $(root, '.mid');
  function banner(html, cls, sec) { mid.replaceChildren(h(`<div class="ban ${cls}" style="--t:${sec}s">${html}</div>`)); const el = mid.firstChild; setTimeout(() => el.remove(), sec * 1000); }
  function toast(text) { const box = $(root, '.toasts'), t = h(`<div class="toast">${esc(text)}</div>`); while (box.children.length > 2) box.firstChild.remove(); box.append(t); setTimeout(() => t.classList.add('out'), 2200); setTimeout(() => t.remove(), 2600); }
  let cutT = 0;
  function burstCutIn(who, seconds = 1) { for (const n of pool) if (n.on) { n.on = false; live--; }
    let l = ''; for (let i = 0; i < 26; i++) { const y = Math.random() * 100, w = .15 + Math.random() * 1.1, x = Math.random() * 120, len = 50 + Math.random() * 130; l += `<path d="M${x} ${y}L${x + len} ${y - w / 2}v${w}Z"/>`; }
    const c = $(root, '.cut'), n = HERO[who];
    c.className = `cut ${who}${reduced() ? ' calm' : ''}`; c.style.setProperty('--t', seconds + 's');
    c.innerHTML = `<div class="edge"></div><div class="slab"><svg class="lines" viewBox="0 0 200 100" preserveAspectRatio="none">${l}</svg><img src="${A}${who}_cut.webp" alt=""></div><div class="nm"><span>${n.name}</span><b>${n.burst}</b></div>`;
    void c.offsetWidth; c.classList.add('on'); clearTimeout(cutT); cutT = setTimeout(() => { c.className = 'cut'; c.innerHTML = ''; }, seconds * 1000 + 40);
  }
  const letter = $(root, '.letter');
  let skipEl = null;
  function intro(show, { onSkip } = {}) {
    letter.classList.toggle('on', !!show); skipEl?.remove(); skipEl = null;
    if (show) {
      const a = $(letter, '.area'); a.innerHTML = `${divider}<b>Ala Moana Beach</b><span>Golden hour, low tide, too many crabs</span>`; replay(a, 'go');
      if (onSkip) { skipEl = h(`<button type="button" class="skip">Skip</button>`); skipEl.onclick = () => onSkip(); root.append(skipEl); }
    }
  }

  // -------------------------------------------------------------- menus: focus, keyboard, gamepad
  const menus = $(root, '.menus'), stack = [];
  const focusables = (el) => $$(el, 'button,input,[tabindex="0"]').filter((e) => !e.disabled && e.offsetParent && !e.closest('[hidden]') && !(e.type === 'radio' && !e.checked));
  function step(el, dx, dy) {
    const list = focusables(el); if (!list.length) return; const cur = document.activeElement;
    if (!list.includes(cur)) { ($(el, '[data-first]') || list[0]).focus(); return; }
    const a = cur.getBoundingClientRect(), ax = a.x + a.width / 2, ay = a.y + a.height / 2; let best = null, bd = 1e9;
    for (const e of list) { if (e === cur) continue; const r = e.getBoundingClientRect(), x = r.x + r.width / 2 - ax, y = r.y + r.height / 2 - ay, f = x * dx + y * dy; if (f < 6) continue; const d = f + Math.abs(x * dy) * 1.2 + Math.abs(y * dx) * 2.5; if (d < bd) { bd = d; best = e; } }
    best?.focus();
  }
  function openMenu(el, { onKey, onBack, onTab, move, ok } = {}) {
    if (document.pointerLockElement) document.exitPointerLock?.();
    const m = { el, onKey, onBack, onTab, move, ok, prev: document.activeElement }; stack.push(m); menus.append(el); root.classList.add('inmenu'); pad.start();
    m.close = (ms = 260) => { const i = stack.indexOf(m); if (i < 0) return; stack.splice(i, 1); if (!stack.length) root.classList.remove('inmenu'); el.classList.add('bye'); el.inert = true; setTimeout(() => el.remove(), ms); m.prev?.isConnected && m.prev !== document.body ? m.prev.focus?.({ preventScroll: true }) : document.activeElement?.blur?.(); };
    return m;
  }
  const DIR = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const top = () => stack[stack.length - 1];
  function onKeydown(e) {
    const m = top(); if (!m) return; e.stopPropagation();
    if (m.onKey?.(e)) { e.preventDefault(); return; }
    if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) m.onBack?.(); return; }
    const d = DIR[e.key], t = document.activeElement;
    if (d && !((t?.type === 'range' || t?.type === 'radio') && d[0])) { e.preventDefault(); (m.move || ((x, y) => step(m.el, x, y)))(d[0], d[1]); return; }
    if (e.key === 'Tab') { const l = focusables(m.el); if (!l.length) { e.preventDefault(); return; } const i = l.indexOf(t); if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === l.length - 1)) { e.preventDefault(); l[e.shiftKey ? (i <= 0 ? l.length - 1 : i - 1) : 0].focus(); } }
  }
  addEventListener('keydown', onKeydown, true);
  const pad = (() => {
    let id = 0, prev = null, rep = 0;
    const tick = () => {
      id = 0; const m = top(); if (!m) { prev = null; return; } id = requestAnimationFrame(tick);
      const p = [...(navigator.getGamepads?.() || [])].find(Boolean); if (!p) return;
      const b = (i) => !!p.buttons[i]?.pressed, x = b(15) || p.axes[0] > .6 ? 1 : b(14) || p.axes[0] < -.6 ? -1 : 0, y = b(13) || p.axes[1] > .6 ? 1 : b(12) || p.axes[1] < -.6 ? -1 : 0, now = { x, y, a: b(0), b: b(1), s: b(9), y3: b(3), l: b(4), r: b(5) };
      if (!prev) { prev = now; return; } const t = performance.now();
      if ((x || y) && (x !== prev.x || y !== prev.y || t > rep)) { rep = t + (x !== prev.x || y !== prev.y ? 380 : 130); const f = document.activeElement; if (f?.type === 'range' && x) { f[x > 0 ? 'stepUp' : 'stepDown'](); f.dispatchEvent(new Event('input', { bubbles: true })); } else (m.move || ((u, v) => step(m.el, u, v)))(x, y); }
      if (now.a && !prev.a) m.ok ? m.ok() : (focusables(m.el).includes(document.activeElement) ? document.activeElement : $(m.el, '[data-first]'))?.click();
      if ((now.b && !prev.b) || (now.s && !prev.s && m.el.classList.contains('pause'))) m.onBack?.();
      if (now.l && !prev.l) m.onTab?.(-1); if (now.r && !prev.r) m.onTab?.(1); // shoulder buttons turn the pause pages
      if (now.y3 && !prev.y3) $(m.el, '.reroll')?.click(); prev = now;
    };
    return { start() { prev = null; if (!id) id = requestAnimationFrame(tick); } };
  })();

  // -------------------------------------------------------------- loading and title
  let loadEl = null, titleM = null;
  function loading(k, tip) {
    if (k >= 1) { const l = loadEl; loadEl = null; if (l) { l.classList.add('bye'); setTimeout(() => l.remove(), 400); } return; }
    if (!loadEl) { loadEl = h(`<div class="load" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100"><div class="sky"><div class="sun">${svg('0 0 120 120', `<circle cx="60" cy="60" r="26" fill="currentColor" stroke="none"/>${ray(60, 60, 34, 50, 16)}${ray(60, 60, 34, 41, 16, Math.PI / 16)}`).replace('<svg', '<svg stroke-width="2.500"')}</div><div class="sea">${waves(1)}${waves(1)}${waves(1)}</div></div><b></b><p></p></div>`); menus.append(loadEl); }
    loadEl.style.setProperty('--k', k); $(loadEl, 'b').textContent = Math.round(k * 100) + '%'; loadEl.setAttribute('aria-valuenow', Math.round(k * 100)); if (tip != null) { const p = $(loadEl, 'p'); if (p.textContent !== tip) p.textContent = tip; }
  }
  // Paints the HUD, call-outs, card screen and burst portraits once under the loading cover, so the browser never stops to paint them mid-fight.
  async function prewarm(cards) {
    if (!loadEl || !cards?.length) return; const wait = (ms) => new Promise((r) => setTimeout(r, ms)), cover = loadEl; cover.classList.add('cover');
    await Promise.race([Promise.all([...[3, 4, 5].flatMap((n) => [`${A}card_${n}.webp`, `${A}tile_${n}.webp`]), `${A}buffs/atlas.webp`, ...cards.map(artUrl)].map(hold)), wait(4000)]);
    const wasOn = hudOn; let m; try { api.hud(true); combo(12); api.waveBanner(1); toast('Ready');
    for (const e of ['phys', 'sun', 'tonic', 'bloom', 'heal', 'hurt']) api.damage(W / 2, H / 2, { value: 123, element: e, crit: e === 'sun' });
    ['FULL BLOOM', 'PERFECT DODGE', 'SHELL BREAK', 'RELAY'].forEach((w, i) => api.reaction(W / 2, H * (.2 + i * .18), w)); await wait(200);
    burstCutIn('kyla', .25); await wait(300); burstCutIn('gabe', .25); await wait(300);
    m = chooseBuff(cards, { reroll: 1 }); await wait(1300); m.close(); m = null; await wait(300);
    } finally { m?.close(); combo(0); mid.replaceChildren(); $(root, '.toasts').replaceChildren(); for (const n of pool) if (n.on) { n.on = false; live--; } api.hud(wasOn); cover.classList.remove('cover'); }
    (async () => { for (const id of ART) { if (!id.startsWith('spare')) await hold(`${A}buffs/${id}.webp`); await wait(60); } })(); // the other paintings, one at a time while the title shows
  }
  function title({ onStart, best } = {}) {
    loading(1); titleM?.close(0);
    const el = h(`<div class="menu title"><picture><source media="(max-aspect-ratio: 9/10)" srcset="${A}key_v.webp"><img class="keyart" src="${A}key_h.webp" alt="Kyla and Gabe on a terrace above the clouds"></picture><div class="shade"></div>
      <div class="tl"><h1><img src="${A}title.webp" alt="The Time I was Reincarnated As a Gatcha Girlfriend"></h1><p class="sub">${divider}<span>Endless Summer</span></p></div>
      <div class="tb0"><button type="button" class="dive" data-first><span>${touch ? 'Tap' : 'Click'} to dive in</span></button>
      ${best && best.wave ? `<p class="best">Best run: wave <b>${best.wave}</b>${best.time ? `, ${clock(best.time)}` : ''}${best.kills ? `, ${num(best.kills)} monsters` : ''}</p>` : `<p class="best">${touch ? 'Two heroes, endless monsters' : 'Two heroes, endless monsters. Headphones on.'}</p>`}</div></div>`);
    const go = () => { if (!titleM) return; const m = titleM; titleM = null; m.close(700); onStart?.(); };
    el.onclick = go; titleM = openMenu(el, { onKey: (e) => { if (['Enter', ' ', 'Spacebar'].includes(e.key) && !e.repeat) { go(); return true; } } });
    $(el, '.dive').focus({ preventScroll: true });
  }

  // -------------------------------------------------------------- summon
  let buffM = null;
  function chooseBuff(cards, { reroll = 0, onPick, onReroll } = {}) {
    buffM?.close(0);
    const el = h(`<div class="menu gacha" role="dialog" aria-modal="true" aria-label="Choose a buff"><canvas class="sky" aria-hidden="true"></canvas><div class="gh0"><h2>Pick your blessing</h2></div><div class="cards"></div>
      <div class="gf"><button type="button" class="btn reroll">${ICON.dice}<span></span><kbd>R</kbd></button><p class="hint">${touch ? 'Tap a card to keep it' : 'Click a card or press 1, 2 or 3'}</p></div></div>`);
    const box = $(el, '.cards'), rr = $(el, '.reroll'), c = $(el, '.sky'), x = c.getContext('2d'), d = Math.min(devicePixelRatio || 1, 1.5);
    c.width = W * d; c.height = H * d; x.scale(d, d);
    let left = reroll, sel = -1, ready = false, done = false, timers = [], t0 = 0, fall = .5, best = 3, parts = [], id = 0, hit = false, lastT = 0;
    const stars = Array.from({ length: 70 }, () => [Math.random() * W, Math.random() * H, .4 + Math.random() * 1.2, Math.random() * 6]);
    const later = (f, ms) => timers.push(setTimeout(f, ms));
    if (reduced()) el.classList.add('calm');
    const faces = (w) => { const who = w === 'both' ? 'Kyla and Gabe' : HERO[w].name; return `<span class="who" title="For ${who}">${w !== 'gabe' ? `<img src="${A}kyla.webp" alt="">` : ''}${w !== 'kyla' ? `<img src="${A}gabe.webp" alt="">` : ''}</span>`; };
    const cardHtml = (o, i) => {
      const lv = o.level || 0, max = o.max || 1, to = lv + 1, desc = o.desc || o.buff.text(to), now = nowText(o, lv);
      const status = lv ? `Lv ${lv}<svg class="ar" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h7M6 2.500 9.500 6 6 9.500"/></svg>${to}${to === max ? '<em>Max</em>' : ''}` : 'New';
      const say = `${i + 1}: ${o.name}, ${o.stars} star, for ${o.who === 'both' ? 'both heroes' : HERO[o.who].name}. ${lv ? `You own level ${lv}, this makes it level ${to}${to === max ? ', the maximum' : ''}` : 'New'}. ${desc}.${now ? ` Now: ${now}.` : ''}`;
      return `<button type="button" class="card r${o.stars}${lv ? ' has' : ''}" style="--i:${i}" aria-label="${esc(say)}"><span class="aura"></span><span class="in"><span class="back">${svg('0 0 120 180', `<circle cx="60" cy="90" r="17" fill="currentColor" fill-opacity=".18"/>${ray(60, 90, 23, 38, 16)}${ray(60, 90, 23, 30, 16, Math.PI / 16)}<circle cx="60" cy="90" r="45"/><path d="M8 40V18Q8 8 18 8H102Q112 8 112 18V162Q112 172 102 172H18Q8 172 8 162Z"/><path d="M20 152q10-7 20 0t20 0 20 0 20 0M20 160q10-7 20 0t20 0 20 0 20 0M20 28q10-7 20 0t20 0 20 0 20 0M20 20q10-7 20 0t20 0 20 0 20 0"/>`).replace('<svg', '<svg stroke-width="1.300"')}</span>
        <span class="face">${tile(o, 'art', `<img src="${artUrl(o)}" alt="" draggable="false" decoding="async" onerror="this.remove()">`)}</span><span class="fr"></span><span class="body">${starRow(o.stars)}<b class="cn">${esc(o.name)}</b><span class="ds">${esc(desc)}</span><span class="was">${now ? `Now: ${esc(now)}` : !lv && max > 1 ? `Stacks up to level ${max}` : ''}</span></span></span>
        <span class="plate">${touch ? '' : `<kbd>${i + 1}</kbd>`}<span class="lv">${status}</span>${pipRow(lv, max, true)}${faces(o.who)}</span></button>`;
    };
    const kids = () => $$(box, '.card');
    const mark = (i) => { sel = i; kids().forEach((e, j) => { e.classList.toggle('sel', j === i); }); box.classList.toggle('has', i >= 0); if (i >= 0) kids()[i]?.focus({ preventScroll: true }); };
    const reveal = () => { if (ready) return; hit = true; el.classList.add('deal', 'ready'); ready = true; };
    const skip = () => { if (ready) return; timers.forEach(clearTimeout); timers = []; el.classList.add('now'); reveal(); };
    function deal(list, quick) {
      cards = list; for (const o of cards) hold(artUrl(o)); best = Math.max(...cards.map((o) => o.stars)); el.style.setProperty('--best', RARITY[best][0]); el.dataset.best = best;
      ready = false; hit = false; sel = -1; box.classList.remove('has'); el.classList.remove('deal', 'ready', 'now'); box.innerHTML = cards.map((o, i) => o.stars === 5 ? `<span class="rays" style="--i:${i}"></span>` : '').join('') + cards.map(cardHtml).join(''); void box.offsetWidth;
      kids().forEach((b, i) => { b.onclick = (e) => { e.stopPropagation(); if (!ready) return skip(); pick(i); }; b.onpointerenter = () => ready && !done && (sel = i, kids().forEach((q0, j) => q0.classList.toggle('sel', j === i)), box.classList.add('has')); b.onpointerleave = () => { if (!done) { b.classList.remove('sel'); box.classList.remove('has'); } }; });
      $(rr, 'span').textContent = left > 0 ? `Reroll (${left} left)` : 'No rerolls left'; rr.disabled = left <= 0; rr.hidden = !onReroll;
      fall = reduced() ? .15 : quick ? .32 : .52; t0 = performance.now(); parts = [];
      later(() => { el.classList.add('deal'); burst(); }, fall * 1000); later(reveal, fall * 1000 + 560);
    }
    function pick(i) {
      if (done || !ready) return; done = true; mark(i); el.classList.add('picked'); kids()[i].classList.add('won');
      setTimeout(() => { buffM = null; m.close(220); timers.forEach(clearTimeout); cancelAnimationFrame(id); onPick?.(cards[i], i); }, 340);
    }
    function doReroll() {
      if (done || !ready || left <= 0) return; left--; ready = false; el.classList.remove('ready'); el.classList.add('toss');
      setTimeout(() => { el.classList.remove('toss'); const next = onReroll?.(); if (Array.isArray(next)) deal(next, true); }, 200);
    }
    function burst() {
      hit = true; const [a, b] = RARITY[best], n = reduced() ? 0 : best === 5 ? 110 : best === 4 ? 70 : 40;
      for (let i = 0; i < n; i++) { const t = Math.random() * 6.283, v = 120 + Math.random() * 620; parts.push({ x: W / 2, y: H * .44, vx: Math.cos(t) * v, vy: Math.sin(t) * v * .8, r: 1 + Math.random() * 3, l: .5 + Math.random() * .9, t: 0, c: Math.random() < .5 ? a : Math.random() < .5 ? b : '#fff' }); }
    }
    const four = (px, py, r) => { x.beginPath(); x.moveTo(px, py - r); x.quadraticCurveTo(px + r * .12, py - r * .12, px + r, py); x.quadraticCurveTo(px + r * .12, py + r * .12, px, py + r); x.quadraticCurveTo(px - r * .12, py + r * .12, px - r, py); x.quadraticCurveTo(px - r * .12, py - r * .12, px, py - r); x.fill(); };
    function draw(now) {
      if (!el.isConnected) return; id = requestAnimationFrame(draw); const t = (now - t0) / 1000, dt = Math.min(.05, (now - (lastT || now)) / 1000); lastT = now;
      x.clearRect(0, 0, W, H); x.globalCompositeOperation = 'lighter'; x.fillStyle = '#fff';
      for (const s of stars) { x.globalAlpha = .25 + .25 * Math.sin(now / 700 + s[3]); x.fillRect(s[0], s[1], s[2], s[2]); }
      const cx = W / 2, cy = H * .44, L = Math.max(W, H);
      if (!hit && t < fall + .05) {
        const k = clamp(t / fall, 0, 1), e = k * k * (1.6 - .6 * k), sx = cx + (1 - e) * W * .46, sy = cy - (1 - e) * H * .72, tx = W * .46, ty = -H * .72, m0 = Math.hypot(tx, ty), len = L * (.16 + .34 * k);
        const col = k < .45 ? '#bfe9ff' : RARITY[best][0], ex = sx + tx / m0 * len, ey = sy + ty / m0 * len, nx = -ty / m0, ny = tx / m0, w = U * (.35 + .5 * k), gr = x.createLinearGradient(sx, sy, ex, ey);
        gr.addColorStop(0, '#fff'); gr.addColorStop(.12, col); gr.addColorStop(1, col + '00'); x.globalAlpha = 1; x.fillStyle = gr; x.beginPath(); x.moveTo(sx + nx * w, sy + ny * w); x.lineTo(ex, ey); x.lineTo(sx - nx * w, sy - ny * w); x.fill();
        const gl = x.createRadialGradient(sx, sy, 0, sx, sy, U * 5); gl.addColorStop(0, '#fff'); gl.addColorStop(.2, col); gl.addColorStop(1, col + '00'); x.globalAlpha = .8; x.fillStyle = gl; x.fillRect(sx - U * 5, sy - U * 5, U * 10, U * 10); x.globalAlpha = 1; x.fillStyle = '#fff'; four(sx, sy, U * (2 + k));
        if (!reduced()) parts.push({ x: sx, y: sy, vx: (Math.random() - .5) * 90 + tx * .15, vy: (Math.random() - .5) * 90 + ty * .15, r: 1 + Math.random() * 2, l: .5, t: 0, c: col });
      } else if (t < fall + .5 && !reduced()) {
        const k = (t - fall) / .5; if (k > 0) { x.globalAlpha = (1 - k) * .9; x.strokeStyle = RARITY[best][0]; x.lineWidth = U * .5 * (1 - k) + 1; x.beginPath(); x.ellipse(cx, cy, k * W * .5 + 10, (k * W * .5 + 10) * .55, 0, 0, 7); x.stroke(); }
      }
      for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.t += dt; if (p.t > p.l) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; } p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .965; p.vy = p.vy * .965 + 60 * dt; x.globalAlpha = 1 - p.t / p.l; x.fillStyle = p.c; four(p.x, p.y, p.r * U / 6); }
      if (best === 5 && hit && !reduced() && parts.length < 60 && Math.random() < .5) parts.push({ x: Math.random() * W, y: H + 5, vx: 0, vy: -90 - Math.random() * 120, r: 1 + Math.random() * 2, l: 2.2, t: 0, c: '#ffd76a' });
      x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    }
    el.onclick = () => skip(); rr.onclick = (e) => { e.stopPropagation(); ready ? doReroll() : skip(); };
    const m = buffM = openMenu(el, {
      onKey: (e) => {
        if (e.repeat) return true; const n = '123'.indexOf(e.key);
        if (n >= 0 && e.key.length === 1) { ready ? cards[n] && pick(n) : skip(); return true; }
        if (e.key === 'r' || e.key === 'R') { ready ? doReroll() : skip(); return true; }
        if (e.key === 'Enter' || e.key === ' ') { if (!ready) skip(); else if (document.activeElement === rr) doReroll(); else if (sel >= 0) pick(sel); else mark(1); return true; }
        return false;
      },
      onBack: () => skip(),
      ok: () => { if (!ready) skip(); else if (document.activeElement === rr) doReroll(); else sel >= 0 ? pick(sel) : mark(1); },
      move: (dx, dy) => {
        if (!ready || done) return; const col = root.classList.contains('portrait'), k = col ? dy : dx, off = col ? dx : dy;
        if (k) { if (document.activeElement === rr && col && k < 0) return mark(2); if (col && k > 0 && sel === 2 && !rr.disabled) { mark(-1); return rr.focus(); } mark(sel < 0 ? 1 : clamp(sel + k, 0, cards.length - 1)); }
        else if (off > 0 && !rr.disabled && !rr.hidden) { mark(-1); rr.focus(); } else if (off < 0) mark(1);
      },
    });
    deal(cards); id = requestAnimationFrame(draw); el.tabIndex = -1; el.focus({ preventScroll: true });
    return { el, close: () => { timers.forEach(clearTimeout); cancelAnimationFrame(id); buffM = null; m.close(); }, setCards: (l) => deal(l, true) };
  }

  // -------------------------------------------------------------- pause
  const KEYS = [['Move', 'WASD', 'Left stick'], ['Look', 'Mouse', 'Right stick'], ['Attack', 'Left mouse, J', 'X'], ['Charged attack', 'Hold attack', 'Hold X'], ['Plunge', 'Attack in the air', 'X in the air'], ['Jump', 'Space', 'A'], ['Dash, hold to sprint', 'Shift, right mouse, K', 'B, RT'], ['Air dash', 'Dash in the air', 'B or RT in the air'], ['Show the mouse', 'Hold Alt', 'Menu'], ['Skill', 'E', 'Y'], ['Burst', 'Q', 'LT'], ['Swap hero', '1, 2, Tab', 'LB, RB'], ['Lock on', 'F, middle mouse', 'Right stick press'], ['Pause menu pages', 'Click a tab', 'LB, RB'], ['Mute', 'M', ''], ['Reduce flashes', 'B', '']];
  const TOUCHKEYS = [['Move', 'Drag on the left half'], ['Look', 'Drag on the right half'], ['Attack', 'Tap the big button'], ['Charged attack', 'Hold the big button'], ['Plunge', 'Jump, then attack'], ['Dash', 'Tap dash, hold to sprint'], ['Air dash', 'Jump, then dash'], ['Swap hero', 'Swap button or a portrait']];
  let pauseM = null;
  function pause({ onResume, onRestart, onTitle, settings = {}, onSetting } = {}) {
    if (pauseM) return;
    const s = { master: .8, music: .7, sfx: .8, voice: .9, quality: 'high', reduceFlash: false, sensitivity: 1, invertY: false, ...settings };
    const range = (k, label, min, max, st, pc) => `<label class="row"><span>${label}</span><input type="range" name="${k}" min="${min}" max="${max}" step="${st}" value="${s[k]}"><output data-pc="${pc ? 1 : ''}"></output></label>`;
    const sw = (k, label) => `<label class="row sw"><span>${label}</span><input type="checkbox" role="switch" name="${k}" ${s[k] ? 'checked' : ''}><i></i></label>`;
    const buffRow = ({ b, level }) => `<div class="bl r${b.stars}" role="listitem" tabindex="0">${tile(b)}<span class="bt"><b>${esc(b.name)}</b><span>${esc(b.text(level))}</span></span><span class="bs">${starRow(b.stars)}<b>Lv ${level}${level === b.max ? '<em>Max</em>' : ''}</b>${pipRow(level, b.max)}</span></div>`;
    const el = h(`<div class="menu pause" role="dialog" aria-modal="true" aria-label="Paused"><div class="panel">${frame}
      <div class="side"><h2>Paused</h2>${divider}<button type="button" class="btn go" data-first data-a="resume">Resume</button><button type="button" class="btn" data-a="restart">Restart run</button>${onTitle ? '<button type="button" class="btn" data-a="title">Quit to title</button>' : ''}</div>
      <div class="main"><div class="tabs" role="tablist"><button type="button" role="tab">Buffs${owned.length ? ` <span class="ct">${owned.length}</span>` : ''}</button><button type="button" role="tab">Settings</button><button type="button" role="tab">Controls</button></div>
      <div class="tab bfs"${owned.length ? ' role="list"' : ''}>${owned.length ? owned.map(buffRow).join('') : `<div class="empty">${tile({ id: 'spare3', stars: 3 })}<b>No buffs yet</b><p>Clear a wave and pick your first blessing. Everything you collect shows up here.</p></div>`}</div>
      <div class="tab set" hidden><div class="g">${range('master', 'Master volume', 0, 1, .05, 1)}${range('music', 'Music', 0, 1, .05, 1)}${range('sfx', 'Effects', 0, 1, .05, 1)}${range('voice', 'Voices', 0, 1, .05, 1)}</div>
        <div class="g">${range('sensitivity', 'Camera sensitivity', .2, 3, .1)}${sw('invertY', 'Invert vertical look')}${sw('reduceFlash', 'Reduce flashes')}
        <div class="row seg" role="radiogroup" aria-label="Quality"><span>Quality</span><div>${['high', 'low'].map((v) => `<label><input type="radio" name="quality" value="${v}" ${s.quality === v ? 'checked' : ''}><b>${v === 'high' ? 'High' : 'Low'}</b></label>`).join('')}</div></div></div></div>
      <div class="tab ctl" hidden>${touch ? `<table><tbody>${TOUCHKEYS.map((r) => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td></tr>`).join('')}</tbody></table>` : `<table><thead><tr><th scope="col">Action</th><th scope="col">Keyboard and mouse</th><th scope="col">Gamepad</th></tr></thead><tbody>${KEYS.map((r) => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table>`}</div></div></div></div>`);
    const out = (i) => { const o = i.nextElementSibling, v = +i.value; o.textContent = o.dataset.pc ? Math.round(v * 100) + '%' : v.toFixed(1); i.style.setProperty('--k', (v - i.min) / (i.max - i.min)); };
    $$(el, 'input[type=range]').forEach(out);
    el.addEventListener('input', (e) => { const i = e.target; if (i.type === 'range') out(i); onSetting?.(i.name, i.type === 'checkbox' ? i.checked : i.type === 'radio' ? i.value : +i.value); });
    const tabs = $$(el, '[role=tab]'), pages = $$(el, '.tab'), show = (n) => { page = n; tabs.forEach((t, i) => t.setAttribute('aria-selected', i === n)); pages.forEach((p, i) => { p.hidden = i !== n; }); more(); };
    const list = pages[0], more = () => list.classList.toggle('more', list.scrollHeight - list.scrollTop - list.clientHeight > 6); let page = 0; list.addEventListener('scroll', more, { passive: true }); requestAnimationFrame(more); show(0);
    tabs.forEach((t, i) => { t.onclick = () => show(i); });
    const close = (f) => { const m = pauseM; pauseM = null; m?.close(200); f?.(); };
    const sure = {};
    $$(el, '[data-a]').forEach((b) => { b.onclick = () => { const a = b.dataset.a; if (a === 'resume') return close(onResume); if (!sure[a]) { sure[a] = 1; b.classList.add('warn'); b.textContent = a === 'restart' ? 'Lose this run?' : 'Quit this run?'; return; } close(a === 'restart' ? onRestart : onTitle); }; });
    pauseM = openMenu(el, { onBack: () => close(onResume), onTab: (d) => { show((page + d + tabs.length) % tabs.length); tabs[page].focus({ preventScroll: true }); }, onKey: (e) => { if ((e.key === 'h' || e.key === 'H') && !e.repeat) { close(onResume); return true; } } });
    $(el, '[data-first]').focus({ preventScroll: true });
    return { close: () => close() };
  }

  // -------------------------------------------------------------- results
  let resM = null;
  function results({ wave = 1, time = 0, kills = 0, bestCombo = 0, damage = 0, buffs, best, isBest, onRetry, onTitle } = {}) {
    resM?.close(0); const list = buffs ? normBuffs(buffs).sort(byRank) : owned;
    const st = (label, v, f) => `<div><dt>${label}</dt><dd data-v="${v}" data-f="${f}">0</dd></div>`;
    const el = h(`<div class="menu results" role="dialog" aria-modal="true" aria-label="Run over"><div class="bg"></div><div class="panel">${frame}
      <div class="rh"><p>The tide wins this time</p>${divider}<div class="big"><span>Wave</span><b>${wave}</b></div>${isBest ? `<p class="pb">${STAR}New best run${STAR}</p>` : best?.wave ? `<p class="pb old">Best run: wave ${best.wave}</p>` : ''}</div>
      <div class="rm"><dl>${st('Time', time, 'c')}${st('Monsters', kills, 'n')}${st('Best combo', bestCombo, 'n')}${st('Damage', damage, 'n')}</dl>
      ${list.length ? `<div class="chips" aria-label="Buffs this run">${list.map(chip).join('')}</div>` : ''}
      <div class="ra"><button type="button" class="btn go" data-first>Run it back</button><button type="button" class="btn" data-a="t">Title screen</button></div></div></div></div>`);
    const close = (f) => { const m = resM; if (!m) return; resM = null; m.close(260); f?.(); };
    $(el, '[data-first]').onclick = () => close(onRetry); $(el, '[data-a]').onclick = () => close(onTitle);
    const opened = performance.now();
    resM = openMenu(el, { onKey: (e) => { if (performance.now() - opened < 500 && (e.key === 'Enter' || e.key === ' ')) return true; if ((e.key === 'r' || e.key === 'R') && !e.repeat) { close(onRetry); return true; } } });
    const dd = $$(el, 'dd'), t0 = performance.now(), fmt = (e, k) => { const v = +e.dataset.v * k; e.textContent = e.dataset.f === 'c' ? clock(v) : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : num(v); };
    const run = (n) => { const k = reduced() ? 1 : clamp((n - t0 - 250) / 700, 0, 1), e = 1 - (1 - k) ** 3; dd.forEach((x) => fmt(x, e)); if (k < 1 && el.isConnected) requestAnimationFrame(run); }; requestAnimationFrame(run);
    $(el, '[data-first]').focus({ preventScroll: true });
    return { close: () => close() };
  }

  // -------------------------------------------------------------- touch and HUD buttons
  const emit = (o) => onInput?.(o);
  $$(hud, '[data-p]').forEach((b) => {
    const p = b.dataset.p, who = b.dataset.who, msg = (k) => (who ? { [k]: p, who } : { [k]: p }); let id = null, via = 0;
    b.addEventListener('pointerdown', (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; via = performance.now(); try { b.setPointerCapture(id); } catch {} b.classList.add('dn'); emit(msg('press')); });
    const up = (e) => { if (e.pointerId !== id) return; id = null; b.classList.remove('dn'); emit(msg('release')); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    b.addEventListener('click', () => { if (performance.now() - via > 700 && via === 0) { emit(msg('press')); emit(msg('release')); } via = 0; });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  $(hud, '.pz').addEventListener('click', (e) => { e.currentTarget.blur(); ctx.onPause ? ctx.onPause() : emit({ press: 'pause' }); });
  const sz = $(hud, '.sz'), stick = $(sz, '.stick'), nub = $(stick, 'i'), lz = $(hud, '.lz'); let sid = null, ox = 0, oy = 0, lid = null, lx = 0, ly = 0;
  const stickMove = (e) => { const R = U * 3.4; let x = (e.clientX - ox) / R, y = (e.clientY - oy) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } nub.style.transform = `translate(${x * R * .75}px,${y * R * .75}px)`; emit({ move: l < .12 ? [0, 0] : [x, -y] }); };
  sz.addEventListener('pointerdown', (e) => { if (sid !== null) return; sid = e.pointerId; try { sz.setPointerCapture(sid); } catch {} ox = e.clientX; oy = e.clientY; stick.style.left = ox + 'px'; stick.style.top = oy + 'px'; stick.classList.add('on'); stickMove(e); });
  sz.addEventListener('pointermove', (e) => { if (e.pointerId === sid) stickMove(e); });
  const sEnd = (e) => { if (e.pointerId !== sid) return; sid = null; stick.classList.remove('on'); stick.style.left = stick.style.top = ''; nub.style.transform = ''; emit({ move: [0, 0] }); };
  sz.addEventListener('pointerup', sEnd); sz.addEventListener('pointercancel', sEnd);
  lz.addEventListener('pointerdown', (e) => { if (lid !== null) return; lid = e.pointerId; lx = e.clientX; ly = e.clientY; try { lz.setPointerCapture(lid); } catch {} });
  lz.addEventListener('pointermove', (e) => { if (e.pointerId !== lid) return; emit({ look: [e.clientX - lx, e.clientY - ly] }); lx = e.clientX; ly = e.clientY; });
  const lEnd = (e) => { if (e.pointerId === lid) lid = null; }; lz.addEventListener('pointerup', lEnd); lz.addEventListener('pointercancel', lEnd);
  // A hybrid laptop switches to touch controls on the first real touch.
  const firstTouch = (e) => { if (e.pointerType === 'touch' && !touch && ctx.forceTouch == null) { touch = true; layout(); } }; addEventListener('pointerdown', firstTouch, true);

  addEventListener('resize', layout); layout();
  document.fonts?.load('900 40px "DM UI"').then(() => document.fonts.load('italic 900 40px "Fraunces UI"')).then(buildAtlas).catch(() => {});
  for (const f of ['kyla_cut', 'gabe_cut']) { const i = new Image(); i.src = `${A}${f}.webp`; i.decode?.().catch(() => {}); }

  const api = {
    prewarm,
    el: root, get isTouch() { return touch; }, get menuOpen() { return stack.length > 0; },
    title, loading, intro, setHeroes, setWave, combo, toast, burstCutIn, chooseBuff, pause, ownedBuffs, results,
    hud(show) { hudOn = !!show; hud.hidden = false; hud.classList.toggle('on', hudOn); hud.inert = !hudOn; if (!hudOn) { V.ston(false); lkOn(false); } },
    waveBanner(n, { boss, title } = {}) { banner(boss ? `<small>Wave ${n}</small><b>${esc(typeof boss === 'string' ? boss : boss.name || 'The Big Pinch')}</b>${divider}` : title ? `<small>Wave ${n}</small><b>${esc(title)}</b>${divider}` : `<b>Wave ${n}</b>${divider}`, boss ? 'boss' : '', boss ? 2.6 : 1.9); },
    waveClear(n) { banner(`<b>Wave ${n} cleared</b>${divider}`, 'clear', 1.7); },
    damage(x, y, { value, crit = false, element = 'phys' } = {}) {
      if (!Number.isFinite(value) || !(x > -80 && x < W + 80 && y > -80 && y < H + 80)) return; const n = spawn(), heal = element === 'heal';
      n.set = atlas[element] || atlas.phys; n.s = (heal ? '+' : element === 'hurt' ? '-' : '') + Math.max(0, Math.round(value)); n.crit = crit; n.life = crit ? 1.05 : heal ? .95 : .78; n.size = U * (crit ? 2.5 : element === 'bloom' ? 2.1 : heal || element === 'hurt' ? 1.5 : 1.65);
      n.x = x + (Math.random() - .5) * U * 2.6; n.y = y + (Math.random() - .5) * U * 1.6; n.vx = (Math.random() - .5) * U * 1.4;
    },
    reaction(x, y, text, element = 'bloom') { const key = element + text; let w = words.get(key); if (!w) words.set(key, w = glyph(text, DISF, PAL[element] || PAL.bloom, .17)); for (let k = 0; k < 4; k++) { const hit = pool.find(o => o.on && o.word && o.t < .55 && Math.abs(o.x - x) < U * 11 && Math.abs(o.y - y) < U * 2); if (!hit) break; if (hit.word === w) return; y = hit.y - U * 2.1; } const n = spawn(); n.word = w; n.crit = true; n.life = 1.05; n.size = U * 1.75; n.x = x; n.y = y; n.vx = 0; },
    enemyBars(list) { bars = list; dirty = true; wake(); },
    lockOn(x, y, show) { lkOn(show && hudOn); if (show) lk.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; },
    hurtVignette(k) { vig(String(q(k, 40) * (ctx.reduceFlash ? .5 : 1))); },
    lowHp(b) { root.classList.toggle('lowhp', !!b); },
    touchControls(o = {}) { onInput = o.onInput || null; layout(); return { setTouch(b) { touch = b; layout(); } }; },
    dispose() { removeEventListener('keydown', onKeydown, true); removeEventListener('resize', layout); removeEventListener('pointerdown', firstTouch, true); cancelAnimationFrame(raf); root.remove(); },
  };
  return api;
}
