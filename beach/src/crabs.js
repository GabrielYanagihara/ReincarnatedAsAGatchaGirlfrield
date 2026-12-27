// Crab enemies: one skinned draw per crab (plus a shared-material outline), 22 fixed bones, legs solved by 2-bone IK
// with feet planted in WORLD space. Contract: docs/GDD.md. AI lives elsewhere; it moves crab.root and calls pose()/update().
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMaterial } from './toon.js';

// ---------------------------------------------------------------- bone layout (fixed; the asset pipeline writes these indices)
const B = { body: 0, leg: 1 /* a,b x 6: L front, R front, L mid, R mid, L rear, R rear */, armR: 13 /* a,b,finger */, armL: 16, eyeR: 19, eyeL: 20, sac: 21 }, NB = 22;
const GROUP = [0, 1, 1, 0, 0, 1]; // alternating tripods
// creature right = -X = the big claw

// ---------------------------------------------------------------- types. h: height in metres, r: gameplay radius
const TYPES = {
  scuttler: { h: .95, r: .75, lift: .17, stride: .30, rim: .3, outline: .0095, tremble: 1, eyeLag: 1, click: 1, glow: .5, color: 0xf2523d },
  spitter: { h: 1.7, r: .7, lift: .2, stride: .32, rim: .5, outline: .0095, tremble: .8, eyeLag: 1.6, eyeBack: -.25, sink: .34, click: .6, color: 0x2fc4c0 },
  popper: { h: 1.15, r: .65, lift: .18, stride: .26, rim: .25, outline: .0095, tremble: 1.3, eyeLag: 1.2, click: .5, glow: 1.3, sink: .1, color: 0x8a3a2a },
  bruiser: { h: 1.95, r: 1.25, lift: .24, stride: .42, rim: .3, outline: .015, tremble: .6, eyeLag: .6, click: .5, eye: 1.7, clear: .13, glow: 1, color: 0x5a5560 },
  boss: { h: 3.4, r: 2.2, lift: .5, stride: .75, rim: .35, outline: .023, tremble: .5, eyeLag: .5, click: .4, glow: 2.4, color: 0x7a2440 },
};

// ---------------------------------------------------------------- pose channels
const CH = ['GY', 'BY', 'BZ', 'BX', 'PITCH', 'YAW', 'ROLL', 'SQ', 'RU', 'RO', 'RE', 'RC', 'LU', 'LO', 'LE', 'LC', 'EYE', 'EYES', 'SPREAD', 'CURL', 'SAC', 'SHAKE', 'GLOW'];
const I = Object.fromEntries(CH.map((c, i) => [c, i])), NC = CH.length;
// GY whole crab up (x height, <0 = under the sand) | BY BZ BX body offset (x height) | PITCH + = nose down, YAW + = to its left, ROLL | SQ + tall, - squashed
// R/L claw (R is the big one): U raise, O outward, E extend/lift forearm, C open pincer | EYE stalks back(+)/forward(-) | EYES eye scale
// SPREAD feet outward | CURL legs lifted and folded | SAC inflate | SHAKE | GLOW emissive boost
// key syntax "k:value", value suffix: none = smooth, ! = snap (accelerate in), ~ = settle with overshoot, - = linear
const ease = { s: t => t * t * (3 - 2 * t), '!': t => t * t * t, '~': t => { const c = 1.9, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; }, '-': t => t };
function curve(o) { const out = []; for (const c in o) { const ks = [], vs = [], es = []; for (const w of o[c].trim().split(/\s+/)) { const m = /^([\d.]+):(-?[\d.]+)([!~-]?)$/.exec(w); if (!m) throw Error('pose key ' + w); ks.push(+m[1]); vs.push(+m[2]); es.push(ease[m[3] || 's']); } out.push({ i: I[c], ks, vs, es }); } return out; }
const both = (u, o, e, c) => ({ RU: u, RO: o, RE: e, RC: c, LU: u, LO: o, LE: e, LC: c });
const COMMON = {
  stun: { BY: '0:0 .06:.05 .14:-.13~ .9:-.13 1:0', PITCH: '0:0 .14:.16 .9:.16 1:0', RU: '0:0 .06:.7 .16:-.38~ .9:-.38 1:0', LU: '0:0 .06:.7 .18:-.38~ .9:-.38 1:0', RO: '0:0 .16:.35 .9:.35 1:0', LO: '0:0 .16:.35 .9:.35 1:0', RC: '0:0 .16:.45 .9:.45 1:0', LC: '0:0 .16:.45 .9:.45 1:0', EYE: '0:0 .14:.75~ .9:.75 1:0', SPREAD: '0:0 .14:.22 .9:.22 1:0' },
  die: { GY: '0:0 .24:.42 .5:.0! .58:.05 .66:0 1:0', ROLL: '0:0 .1:-.12 .5:3.14 .58:3.02 .68:3.2 .8:3.14 1:3.14', PITCH: '0:0 .12:-.25 .5:.1 .7:-.12 1:-.12', SQ: '0:0 .1:-.12 .24:.14 .5:0 .55:-.2 .7:0 1:0', CURL: '0:0 .2:.35 .55:.3 .85:1 1:1', RU: '0:0 .2:.8 .55:-.2 .7:.32~ 1:.26', LU: '0:0 .2:.8 .55:-.2 .72:.32~ 1:.26', RO: '0:0 .3:.7 .7:.5 1:.3', LO: '0:0 .3:.7 .7:.5 1:.3', RC: '0:0 .2:1 .7:.6 1:.05', LC: '0:0 .2:1 .7:.6 1:.05', EYE: '0:0 .2:-.4 .7:.7~ 1:.8' },
  burrow: { GY: '0:0 .12:.06 .3:-.16 .45:-.3 .6:-.62 1:-1.35!', SHAKE: '0:0 .15:.5 .3:1 1:1', YAW: '0:0 .3:.18 .42:-.18 .54:.18 .66:-.18 .8:.1 1:0', PITCH: '0:0 .12:-.14 .35:.12 1:.05', SPREAD: '0:0 .3:.2 1:-.3', RU: '0:0 .2:.35 .5:.9 1:1.1', LU: '0:0 .2:.35 .5:.9 1:1.1', RC: '0:0 .2:.8 .6:.2 1:0', LC: '0:0 .2:.8 .6:.2 1:0', EYE: '0:0 .5:0 1:.5' },
  emerge: { GY: '0:-1.35 .18:-.95 .3:-1 .55:.3! .75:0! .84:.03 .92:0 1:0', SQ: '0:0 .3:-.05 .5:.2 .75:-.16 .88:.06 1:0', SHAKE: '0:.4 .28:1 .5:0 1:0', PITCH: '0:.1 .3:.12 .55:-.3 .76:.1 1:0', CURL: '0:.3 .5:.75 .75:0 1:0', ...both('0:1.1 .3:1.1 .6:1 .8:-.12 1:0', '0:0 .4:0 .6:.7 .82:.2 1:0', '0:0 .55:.4 .8:0 1:0', '0:0 .35:0 .55:1 .8:1 .9:-.1 1:0'), EYE: '0:.4 .5:.4 .75:-.4 1:0' },
};
COMMON.spawn = { ...COMMON.emerge, GY: '0:-1.3 .1:-.95 .2:-1 .5:.34! .75:0! .84:.03 .92:0 1:0' };
const clawWind = { BY: '0:0 .12:.03 .42:-.1 1:-.12', BZ: '0:0 .1:.03 .45:-.16 1:-.2', PITCH: '0:0 .12:.06 .45:-.24~ 1:-.28', YAW: '0:0 .45:.24 1:.28', RU: '0:0 .1:-.15 .42:.95~ 1:1.05', RO: '0:0 .42:.45 1:.55', RE: '0:0 .42:.35 1:.4', RC: '0:0 .35:1~ 1:1', LU: '0:0 .45:.5 1:.55', LO: '0:0 .45:.5 1:.55', LC: '0:0 .4:.7 1:.8', EYE: '0:0 .4:.32 1:.36', SHAKE: '0:0 .45:.1 1:.55' };
const clawHit = { BY: '0:-.12 .2:-.04! .36:-.1 .6:-.04 1:0', BZ: '0:-.2 .2:.42! .34:.34 .6:.24 1:0', PITCH: '0:-.28 .2:.24! .4:.16 1:0', YAW: '0:.28 .2:-.42! .4:-.34 1:0', RU: '0:1.05 .2:.08! .4:.0 1:0', RO: '0:.55 .2:-.4! .4:-.3 1:0', RE: '0:.4 .2:-.12! .45:-.05 1:0', RC: '0:1 .16:1 .22:-.12! .34:.06 1:0', LU: '0:.55 .22:-.15! 1:0', LO: '0:.55 .25:.5 1:0', LC: '0:.8 .25:.8 .4:0 1:0', EYE: '0:.36 .2:-.4! .4:-.2 1:0', SQ: '0:0 .2:.1 .32:-.08 .5:0 1:0' };
const POSES = {
  scuttler: { windup: clawWind, strike: clawHit },
  spitter: {
    windup: { BY: '0:0 .12:-.05 .5:.08~ 1:.1', BZ: '0:0 .5:-.1 1:-.14', PITCH: '0:0 .12:.08 .5:-.3~ 1:-.36', SAC: '0:0 .5:.55~ .75:.7 1:1', ...both('0:0 .5:.35 1:.45', '0:0 .5:.6~ 1:.7', '0:0 1:.15', '0:0 .5:.5 1:.7'), EYE: '0:0 .5:.4 1:.5', SHAKE: '0:0 .6:.12 1:.6', SQ: '0:0 .5:.08 1:.1' },
    spit: { BY: '0:0 .22:.09 .34:.1 .42:-.06! .6:-.02 1:0', BZ: '0:0 .3:-.14 .42:.2! .56:.04 1:0', PITCH: '0:0 .3:-.36~ .36:-.36 .43:.3! .6:.12 1:0', SAC: '0:0 .3:1 .36:1 .44:-.25! .7:.1 1:0', ...both('0:0 .3:.45 .43:-.2! 1:0', '0:0 .3:.7 .43:.25! 1:0', '0:0 .3:.15 .5:0 1:0', '0:0 .3:.7 .44:.1 1:0'), EYE: '0:0 .3:.5 .43:-.55! .7:.15 1:0', SQ: '0:0 .3:.1 .44:-.13! .7:.04 1:0' },
    strike: { ...clawHit, YAW: '0:0 1:0', LU: clawHit.RU, LO: clawHit.RO, LC: clawHit.RC },
  },
  popper: {
    windup: { BY: '0:0 .3:-.08 1:-.05', SQ: '0:0 .3:-.14 1:.1', GLOW: '0:0 1:1', SAC: '0:0 1:.5', SHAKE: '0:0 1:.8', ...both('0:0 .5:.9~ 1:1', '0:0 .5:.6 1:.7', '0:0 1:.3', '0:0 .3:1 .5:0 .7:1 1:0') },
    charge: { BY: '0:0 .1:-.1 .3:.03 1:.1', SQ: '0:0 .1:-.16 .25:.06 1:.1', SAC: '0:0 .14:.35~ .3:.2 .44:.6~ .56:.42 .7:.85~ .8:.7 .92:1.2~ 1:1.5', GLOW: '0:0 .14:1 .3:.35 .44:1.5 .56:.6 .7:2.2 .8:1.2 .9:3.2 1:5', SHAKE: '0:0 .3:.3 .7:.9 1:1.7', PITCH: '0:0 .2:-.15 1:-.1', SPREAD: '0:0 .3:.12 1:.18', ...both('0:0 .15:1~ 1:1.15', '0:0 .15:.7 1:.8', '0:0 .2:.4 1:.5', '0:0 .15:1 .3:.1 .45:1 .6:.1 .75:1 .9:0 1:1'), EYES: '0:0 .3:.12 1:.45' },
    strike: { ...clawHit, YAW: '0:0 1:0', LU: clawHit.RU, LO: clawHit.RO, LC: clawHit.RC },
  },
  bruiser: {
    windup: { ...clawWind, YAW: '0:0 .45:.14 1:.16', BY: '0:0 .12:.02 .45:-.07 1:-.08' },
    strike: { ...clawHit, BZ: '0:-.2 .2:.24! .4:.2 1:0', RU: '0:1.05 .2:-.1! .4:-.06 1:0' },
    // shell ram: digs in, then head down behind the shell while it runs
    charge: { BY: '0:0 .1:.03 .2:-.14~ .85:-.12 1:0', BZ: '0:0 .16:-.16 .26:.12! .85:.08 1:0', PITCH: '0:0 .16:-.18 .27:.3~ .85:.28 1:0', RU: '0:0 .2:.1 .3:.35 .85:.35 1:0', RO: '0:0 .25:-.3 .85:-.3 1:0', LU: '0:0 .25:.3 .85:.3 1:0', LO: '0:0 .25:-.35 .85:-.35 1:0', EYE: '0:0 .2:.6 .85:.6 1:0', SHAKE: '0:0 .14:.8 .26:.35 .85:.45 1:0', SQ: '0:0 .16:-.08 .28:.03 1:0' },
    slam: { BY: '0:0 .1:-.08 .4:.2~ .5:.22 .58:-.12! .68:-.09 1:0', BZ: '0:0 .4:-.14 .5:-.14 .58:.16! 1:0', PITCH: '0:0 .1:.12 .4:-.5~ .5:-.54 .58:.17! .7:.12 1:0', SQ: '0:0 .4:.1 .58:-.17! .7:.04 1:0', RU: '0:0 .1:-.2 .4:1.45~ .5:1.55 .58:-.22! .75:-.14 1:0', RO: '0:0 .4:.1 .58:-.12! 1:0', RE: '0:0 .4:.3 .58:0! 1:0', RC: '0:0 .4:.8 .5:.8 .58:0! 1:0', LU: '0:0 .4:1.1 .5:1.2 .58:-.2! 1:0', LO: '0:0 .4:.5 .58:.25 1:0', LC: '0:0 .4:.8 .58:.1 1:0', EYE: '0:0 .4:.4 .58:-.5! 1:0', SHAKE: '0:0 .4:.1 .5:.5 .58:0 1:0' },
  },
};
POSES.boss = {
  // sweep: the colossal claw winds far out, then scythes across the front low to the sand
  windup: { BY: '0:0 .1:.03 .45:-.05 1:-.06', PITCH: '0:0 .45:-.06 1:-.08', YAW: '0:0 .1:.05 .5:-.38~ 1:-.46', ROLL: '0:0 .5:.07 1:.09', BZ: '0:0 .5:-.06 1:-.08', RU: '0:0 .1:.12 .5:-.35~ 1:-.4', RO: '0:0 .1:-.1 .5:.95~ 1:1.1', RE: '0:0 .5:-.25 1:-.3', RC: '0:0 .4:1~ 1:1', LU: '0:0 .5:-.3 1:-.35', LO: '0:0 .5:-.2 1:-.2', LC: '0:0 .5:.8 1:.8', GLOW: '0:0 1:1.2', SHAKE: '0:0 .5:.1 1:.5' },
  strike: { BY: '0:-.06 .22:-.1! .5:-.07 1:0', PITCH: '0:-.08 .2:.1! .45:.08 1:0', YAW: '0:-.46 .28:.55! .4:.62 .6:.45 1:0', ROLL: '0:.09 .28:-.07! 1:0', BZ: '0:-.08 .2:.1! .5:.05 1:0', RU: '0:-.4 .16:-1.35! .45:-1.3 .7:-.7 1:0', RO: '0:1.1 .28:-.35! .45:-.42 1:0', RE: '0:-.3 .2:-.35 .5:-.3 1:0', RC: '0:1 .24:1 .34:0! .7:.1 1:0', LU: '0:-.35 .3:.1 1:0', LO: '0:-.2 .3:.4 1:0', LC: '0:.8 .5:.5 1:0', GLOW: '0:1.2 .3:1.2 1:0' },
  slam: { ...POSES.bruiser.slam, BY: '0:0 .1:-.06 .4:.14~ .5:.16 .58:-.12! .68:-.09 1:0', PITCH: '0:0 .1:.1 .4:-.38~ .5:-.42 .58:.18! .7:.13 1:0', RU: '0:0 .1:-.2 .4:.5~ .5:.56 .58:-1.5! .75:-1.42 1:0', RO: '0:0 .4:.1 .58:-.05! .75:-.05 1:0', RE: '0:0 .4:.2 .58:-.5! .75:-.45 1:0', RC: '0:0 .4:1 .5:1 .58:.1! 1:0', LU: '0:0 .4:.4 .5:.45 .58:-.9! .75:-.8 1:0', LO: '0:0 .4:.3 .58:.1 1:0', GLOW: '0:0 .45:1.4 .6:1.4 1:0' },
  spit: { BY: '0:0 .3:.08~ .38:.08 .46:-.08! 1:0', BZ: '0:0 .3:-.08 .46:.1! 1:0', PITCH: '0:0 .3:-.3~ .38:-.3 .46:.18! .8:.12 1:0', SAC: '0:0 .3:1 .38:1 .47:-.2! 1:0', ...both('0:0 .3:.1 .46:-.5! 1:0', '0:0 .3:.45 .46:.5 1:0', '0:0 1:0', '0:0 .3:1 .5:.6 1:0'), EYE: '0:0 .3:.4 .46:-.4! 1:0', GLOW: '0:0 .35:1.5 1:0', SHAKE: '0:0 .3:.4 .4:.6 .5:0 1:0' },
  // too big to flip: rears up, sways, then crashes down on its belly
  die: { BY: '0:0 .12:.1~ .3:.12 .5:-.17! .57:-.12 .64:-.17 1:-.17', PITCH: '0:0 .12:-.3~ .3:-.34 .5:.14! .6:.08 1:.1', ROLL: '0:0 .14:-.12 .26:.12 .36:-.08 .5:.13! 1:.15', SQ: '0:0 .3:.08 .5:-.14! .62:.03 .72:-.03 1:-.03', SPREAD: '0:0 .4:0 .55:.35~ 1:.35', RU: '0:0 .14:.35 .34:.4 .54:-1.5! .62:-1.35 .7:-1.5 1:-1.5', LU: '0:0 .14:.3 .3:.3 .5:-1! 1:-1.05', RO: '0:0 .3:.2 .54:.3 1:.3', LO: '0:0 .3:.4 .5:.3 1:.3', RE: '0:0 .54:-.35 1:-.35', RC: '0:0 .14:1 .4:1 .6:.5 .9:.15 1:.15', LC: '0:0 .14:1 .4:1 .6:.4 1:.2', GLOW: '0:0 .2:2.5 .35:.2 .42:2 .5:.1 .55:1 .62:-1.2 1:-1.25', SHAKE: '0:0 .1:.6 .35:1 .5:.2 .6:0 1:0' },
  charge: { ...POSES.bruiser.charge, RU: '0:0 .2:-.7 .85:-.75 1:0', RE: '0:0 .25:-.2 .85:-.2 1:0', LU: '0:0 .25:-.4 .85:-.4 1:0' },
  stun: { ...COMMON.stun, RU: '0:0 .06:.2 .16:-1.1~ .9:-1.1 1:0', LU: '0:0 .06:.2 .18:-.9~ .9:-.9 1:0', RE: '0:0 .16:-.5 .9:-.5 1:0' },
};
POSES.spitter.slam = POSES.scuttler.slam = POSES.popper.slam = POSES.bruiser.slam;
POSES.spitter.charge = POSES.scuttler.charge = POSES.bruiser.charge;
POSES.scuttler.spit = POSES.popper.spit = POSES.bruiser.spit = POSES.spitter.spit;
const COMPILED = {}; for (const t in TYPES) { COMPILED[t] = {}; for (const p of ['windup', 'strike', 'spit', 'charge', 'slam', 'burrow', 'emerge', 'stun', 'die', 'spawn']) COMPILED[t][p] = curve(POSES[t][p] || COMMON[p]); }
function sample(cs, k, out) { out.fill(0); for (let n = 0; n < cs.length; n++) { const c = cs[n], ks = c.ks, m = ks.length; if (k <= ks[0]) { out[c.i] = c.vs[0]; continue; } let j = 1; while (j < m && k > ks[j]) j++; if (j >= m) { out[c.i] = c.vs[m - 1]; continue; } const t = (k - ks[j - 1]) / (ks[j] - ks[j - 1]); out[c.i] = c.vs[j - 1] + (c.vs[j] - c.vs[j - 1]) * c.es[j](t); } }
/** Moment (k) at which each pose lands; use for damage, sparks and shakes. */
export const IMPACT = { strike: .21, spit: .43, slam: .58, emerge: .5, spawn: .5, charge: .27, die: .5 };

// ---------------------------------------------------------------- procedural stand-in body (also the fallback if a GLB is missing)
const V = (x, y, z) => new THREE.Vector3(x, y, z), YUP = V(0, 1, 0);
function standIn(type) {
  const T = TYPES[type], S = T.h, big = type === 'boss' || type === 'bruiser', col = new THREE.Color(T.color), dark = col.clone().multiplyScalar(.45), pale = new THREE.Color(0xffe3b5);
  const bodyY = S * (big ? .5 : .52), rx = S * (big ? .48 : .62), ry = S * (big ? .4 : .26), rz = S * (big ? .42 : .45), parts = [];
  const add = (g, c, b, m) => { g = g.index ? g.toNonIndexed() : g; if (m) g.applyMatrix4(m); const n = g.attributes.position.count, C = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b; si[i * 4] = b; sw[i * 4] = 1; } g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.deleteAttribute('uv'); parts.push(g); };
  const limb = (a, b, r1, r2, c, bone) => { const d = b.clone().sub(a), l = d.length(); add(new THREE.CylinderGeometry(r2, r1, l, 8), c, bone, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), new THREE.Quaternion().setFromUnitVectors(YUP, d.normalize()), V(1, 1, 1))); add(new THREE.SphereGeometry(r1, 8, 6), c, bone, new THREE.Matrix4().setPosition(a)); };
  const rig = { h: S, body: [0, bodyY, 0], legs: [], arms: [], eyes: [], sac: [0, bodyY + ry * .6, -rz * .3], muzzle: [0, bodyY, rz * 1.05] };
  add(new THREE.SphereGeometry(1, 24, 16), col, 0, new THREE.Matrix4().compose(V(0, bodyY, 0), new THREE.Quaternion(), V(rx, ry, rz)));
  if (type === 'spitter' || type === 'popper') add(new THREE.SphereGeometry(S * .3, 16, 12), type === 'popper' ? new THREE.Color(0xff8a2a) : new THREE.Color(0xbff6f0), B.sac, new THREE.Matrix4().setPosition(...rig.sac));
  for (let i = 0; i < 6; i++) { const s = i % 2 ? -1 : 1, a = [.62, 0, -.62][i >> 1], c = Math.cos(a), z = Math.sin(a), h = V(s * rx * .8 * c, bodyY - ry * .2, rz * .8 * z), k = V(s * (rx + S * .22) * c, bodyY + S * .12, (rz + S * .25) * z), f = V(s * (rx + S * .42) * c, 0, (rz + S * .5) * z); limb(h, k, S * .06, S * .05, col, 1 + i * 2); limb(k, f, S * .05, S * .012, dark, 2 + i * 2); rig.legs.push([h.toArray(), k.toArray(), f.toArray()]); }
  for (let j = 0; j < 2; j++) { const s = j ? 1 : -1, z = (!j && big) ? 1.9 : 1, b0 = j ? B.armL : B.armR, sh = V(s * rx * .7, bodyY, rz * .6), e = V(s * rx * 1.15, bodyY + S * .04, rz * 1.2), g = e.clone().add(V(-s * S * .04, S * .05, S * .14 * z)), t = e.clone().add(V(-s * S * .1, 0, S * .42 * z)); limb(sh, e, S * .06, S * .06, col, b0); limb(e, t, S * .11 * z, S * .01, col, b0 + 1); limb(g, t.clone().add(V(0, S * .14 * z, 0)), S * .06 * z, S * .01, pale, b0 + 2); rig.arms.push({ s: sh.toArray(), e: e.toArray(), g: g.toArray(), t: t.toArray(), t: t.toArray(), axis: [1, 0, 0], close: .5, openA: .15, rest: [0, 0, 0, 0] }); }
  for (let j = 0; j < 2; j++) { const s = j ? 1 : -1, a = V(s * rx * .25, bodyY + ry * .7, rz * .7), t = V(s * rx * .3, S * (type === 'spitter' ? 1 : .92), rz * .85); limb(a, t, S * .03, S * .025, dark, B.eyeR + j); add(new THREE.SphereGeometry(S * .07, 10, 8), pale, B.eyeR + j, new THREE.Matrix4().setPosition(t)); rig.eyes.push(a.toArray()); }
  const geometry = mergeGeometries(parts); return { rig, geometry, map: null, emissiveMap: null };
}

// ---------------------------------------------------------------- outline material (shared per type)
function outlineMaterial(width) { const m = new THREE.MeshBasicMaterial({ color: 0x33160f, side: THREE.BackSide }); m.onBeforeCompile = s => { s.uniforms.uW = { value: width }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uW;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed+=normalize(normal)*uW;'); }; m.customProgramCacheKey = () => 'crabOutline'; return m; }

// ---------------------------------------------------------------- scratch
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), eul = new THREE.Euler();
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const RED = new THREE.Color(0xff3a12), TONIC = new THREE.Color(0x7cffb2), WARM = new THREE.Color(0xffe2b0), GREEN = [.42, 1.12, .66];
let blobGeo, blobMat;

class Crab {
  constructor(type, A, low, ctx) {
    this.ctx = ctx;
    const T = this.T = TYPES[type], R = this.R = A.rig; this.A = A; this.type = type; this.radius = T.r; this.height = T.h; this.low = low;
    this.root = new THREE.Group(); this.root.name = 'crab_' + type; this.rigGroup = new THREE.Group(); this.root.add(this.rigGroup);
    const b = this.bones = []; for (let i = 0; i < NB; i++) { b.push(new THREE.Bone()); b[i].matrixAutoUpdate = true; }
    const put = (i, p, parent, pp) => { b[i].position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]); (parent < 0 ? this.rigGroup : b[parent]).add(b[i]); };
    put(0, R.body, -1, [0, 0, 0]); put(B.sac, R.sac, 0, R.body); const inflate = R.shell === 'sac', base = inflate ? B.sac : 0, bp = inflate ? R.sac : R.body; // popper: the whole shell, eyes and claws ride the swelling bone
    this.legs = R.legs.map((L, i) => { put(1 + i * 2, L[0], 0, R.body); put(2 + i * 2, L[1], 1 + i * 2, L[0]); const h = V(...L[0]).sub(V(...R.body)), k = V(...L[1]).sub(V(...R.body)), f = V(...L[2]).sub(V(...R.body)); const a = k.distanceTo(h), c = f.distanceTo(k), d = f.clone().sub(h).normalize(), pole = k.clone().sub(h); pole.addScaledVector(d, -pole.dot(d)).normalize(); return { i, h, f, a, c, pole, u: k.clone().sub(h).normalize(), l: f.clone().sub(k).normalize(), home: V(...(L[3] || L[2])), wx: 0, wz: 0, sx: 0, sz: 0, t: -1, dur: .16, y: 0 }; });
    this.arms = R.arms.map((M, j) => { const o = j ? B.armL : B.armR; put(o, M.s, base, bp); put(o + 1, M.e, o, M.s); put(o + 2, M.g, o + 1, M.e); return { o, s: j ? 1 : -1, axis: V(...M.axis).normalize(), close: M.close, openA: M.openA, rest: M.rest, S: V(...M.s).sub(V(...bp)), E: V(...M.e).sub(V(...M.s)), T: V(...M.t).sub(V(...M.e)) }; });
    R.eyes.forEach((p, j) => put(B.eyeR + j, p, base, bp)); 
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(R.muzzle[0] - R.body[0], R.muzzle[1] - R.body[1], R.muzzle[2] - R.body[2]); b[0].add(this.muzzle);
    this.skeleton = new THREE.Skeleton(b, A.inverses);
    this.mat = toonMaterial({ map: A.map, vertexColors: !A.map, emissiveMap: A.emissiveMap, emissive: A.emissiveMap ? 0xffffff : 0x000000, emissiveIntensity: T.glow || 0, rim: T.rim, color: 0xffffff }); this.u = this.mat.userData.u;
    const mk = m => { const s = new THREE.SkinnedMesh(A.geometry, m); s.bind(this.skeleton, A.identity); s.boundingSphere = A.sphere; s.frustumCulled = true; this.rigGroup.add(s); return s; };
    this.mesh = mk(this.mat); this.mesh.castShadow = !low; this.mesh.receiveShadow = !low;
    this.outline = (!low || type === 'boss' || type === 'bruiser') ? mk(A.outline) : null; if (this.outline) this.outline.userData.outline = true;
    if (low) { blobGeo ||= new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2); blobMat ||= new THREE.MeshBasicMaterial({ color: 0x5a3426, transparent: true, opacity: .32, depthWrite: false }); this.blob = new THREE.Mesh(blobGeo, blobMat); this.blob.position.y = .02; this.blob.scale.set(T.r * 1.35, 1, T.r * 1.1); this.root.add(this.blob); }
    this.P = new Float32Array(NC); this.Q = new Float32Array(NC); this.F = new Float32Array(NC); this.reset();
  }
  reset() {
    this.name = 'none'; this.k = 0; this.blend = 1; this.P.fill(0); this.Q.fill(0); this.F.fill(0); this.time = Math.random() * 20; this.phase = Math.random(); this.vx = this.vz = 0; this.move = 0; this.planted = false;
    this.ex = this.ez = this.dex = this.dez = 0; this.lastBY = this.lastBZ = this.lastV = 0; this.clickAt = this.time + 1 + Math.random() * 3; this.clickT = 1; this.clickSide = 0; this.busyGroup = -1;
    this.flashT = 0; this.flashD = 1; this.soak = this.enrage = this.dis = 0; this.u.uFlash.value.w = 0; this.u.uTint.value.set(1, 1, 1, 0); this.u.uDissolve.value = 0; this.look(); this.root.visible = true; this.mesh.visible = true; this.mesh.castShadow = !this.low; if (this.outline) this.outline.visible = true; if (this.blob) this.blob.visible = true; this.rigGroup.position.set(0, 0, 0); return this;
  }
  /** k in 0..1. Call every frame while the state lasts; a change of name crossfades from whatever was on screen. */
  pose(name, k = 0) { if (name !== this.name) { this.F.set(this.P); this.blend = (name === 'spawn' || name === 'emerge') ? 1 : 0; this.name = name; if (name === 'spawn' || name === 'emerge') this.planted = false; } this.k = clamp(k, 0, 1); }
  flash(hex = 0xffffff, sec = .1) { const col = tmpC.set(hex).multiplyScalar(1); this.flashA = (this.type === 'boss' ? .3 : .55) * (this.ctx.reduceFlash ? .5 : 1); this.u.uFlash.value.set(col.r, col.g, col.b, this.flashA); this.flashT = this.flashD = Math.max(.001, sec); }
  setSoak(k) { if (k === this.soak) return; this.soak = k; this.look(); }
  setEnrage(k) { if (k === this.enrage) return; this.enrage = k; this.look(); }
  look() { const s = this.soak, e = this.enrage * (1 - s * .6), t = this.u.uTint.value; if (s >= e) t.set(GREEN[0], GREEN[1], GREEN[2], s * .6); else t.set(1.3, .62, .42, e * .45); this.u.uRimColor.value.copy(WARM).lerp(RED, this.enrage).lerp(TONIC, s * .85); }
  dissolve(k) { this.dis = clamp(k, 0, 1); this.u.uDissolve.value = this.dis; const on = this.dis < .04; if (this.outline) this.outline.visible = on; this.mesh.visible = this.dis < .995; this.mesh.castShadow = !this.low && this.dis < .5; if (this.blob) this.blob.visible = this.dis < .5; }
  dispose() { this.root.removeFromParent(); this.pool.push(this); }

  update(dt, speed = 0, dir = 0) {
    const T = this.T, H = T.h, P = this.P, Q = this.Q, root = this.root; this.time += dt; const t = this.time;
    // pose + crossfade
    if (this.name === 'none') Q.fill(0); else sample(COMPILED[this.type][this.name], this.k, Q);
    if (this.blend < 1) { this.blend = Math.min(1, this.blend + dt / .09); const w = ease.s(this.blend); for (let i = 0; i < NC; i++) P[i] = this.F[i] + (Q[i] - this.F[i]) * w; } else P.set(Q);
    const dying = this.name === 'die', stunned = this.name === 'stun', buried = P[I.GY] < -.02, calm = this.name === 'none' ? 1 : 0;
    // movement, smoothed
    const a = Math.min(1, dt * 12), lvx = Math.sin(dir) * speed, lvz = Math.cos(dir) * speed; this.vx += (lvx - this.vx) * a; this.vz += (lvz - this.vz) * a;
    const v = Math.hypot(this.vx, this.vz), A = T.stride, freq = v < .12 ? 0 : clamp(v / (4 * A), .9, 5.2); this.phase = (this.phase + dt * freq) % 1; const ph = this.phase * Math.PI * 2, mv = clamp(v / 1.5, 0, 1); this.move = mv;
    // body
    const body = this.bones[0], R = this.R, sh = P[I.SHAKE] * T.tremble, br = Math.sin(t * 2.1) * .012 * (1 - mv);
    const shx = sh ? Math.sin(t * 71) * .012 * sh * H : 0, shz = sh ? Math.cos(t * 83) * .01 * sh * H : 0;
    this.rigGroup.position.y = P[I.GY] * H + (dying ? clamp(P[I.ROLL] / 3.1, 0, 1) * (H * (1 - (T.sink || .2)) - 2 * R.body[1]) : 0); // flipped: rest on the shell
    const bob = (Math.abs(Math.sin(ph)) - .5) * .05 * H * mv;
    body.position.set(R.body[0] + P[I.BX] * H + shx + (stunned ? Math.sin(t * 5) * .03 * H : 0), R.body[1] + (P[I.BY] + br) * H + bob, R.body[2] + P[I.BZ] * H + shz);
    const lean = .05 * mv; eul.set(P[I.PITCH] + this.vz * .02 + Math.cos(ph * 2) * .02 * mv + (stunned ? Math.sin(t * 4.1) * .06 : 0), P[I.YAW] + Math.sin(ph) * .045 * mv + (calm ? Math.sin(t * .9) * .04 * (1 - mv) : 0), P[I.ROLL] - this.vx * .025 + Math.sin(ph) * lean + (stunned ? Math.cos(t * 5) * .08 : 0), 'YXZ'); body.quaternion.setFromEuler(eul);
    const sq = P[I.SQ] + Math.sin(ph * 2) * .02 * mv; body.scale.set(1 - sq * .5, 1 + sq, 1 - sq * .5);
    // feet
    this.feet(dt, v, freq, P, dying || buried);
    // claws
    if (calm && t > this.clickAt) { this.clickAt = t + (1.2 + Math.random() * 3.6) / T.click; this.clickT = 0; this.clickSide = Math.random() < .5 ? 0 : 1; } if (this.clickT < 1) this.clickT = Math.min(1, this.clickT + dt / .5);
    const ck = this.clickT < 1 ? Math.max(0, Math.sin(this.clickT * Math.PI * 4)) * (1 - this.clickT * .4) : 0;
    for (let j = 0; j < 2; j++) {
      const M = this.arms[j], c = j ? I.LU : I.RU, side = M.s, sway = Math.sin(t * 1.7 + j * 2) * .05 + Math.sin(ph + j * Math.PI) * .09 * mv, clk = j === this.clickSide ? ck : 0;
      eul.set(-(P[c] + M.rest[0] + sway + mv * .1 + clk * .16), side * (P[c + 1] + M.rest[1] + .05 * mv), 0, 'YXZ'); const ax = eul.x, ay = eul.y; q2.setFromEuler(eul);
      eul.set(-(P[c + 2] + M.rest[2] + Math.sin(t * 1.7 + j * 2 - .7) * .06 + clk * .1), side * (M.rest[3] - P[c + 1] * .15), 0, 'YXZ'); q3.setFromEuler(eul); this.bones[M.o + 1].quaternion.copy(q3);
      if (!buried && !dying) { // claws rest on the sand instead of sinking into it
        v1.copy(M.T).applyQuaternion(q3); v2.copy(M.E).add(v1).applyQuaternion(q2); const reach = v2.length(); v2.add(M.S).applyQuaternion(body.quaternion); const low = H * (T.clear || .075) - (body.position.y + v2.y + P[I.GY] * H);
        if (low > 0) { eul.set(ax - Math.asin(clamp(low / reach, 0, .95)) * 1.08, ay, 0, 'YXZ'); q2.setFromEuler(eul); }
      }
      this.bones[M.o].quaternion.copy(q2);
      this.bones[M.o + 2].quaternion.setFromAxisAngle(M.axis, fingerAngle(M, P[c + 3] + .35 + Math.sin(t * 2.3 + j) * .07 - clk * .4));
    }
    // eyestalks: springs dragged by body motion
    if (dt > 0) { const by = P[I.BY] + bob / H, iz = clamp(((P[I.BZ] - this.lastBZ) * 1.2 + (by - this.lastBY)) / dt, -4, 4); this.lastBY = by; this.lastBZ = P[I.BZ]; const h = Math.min(dt, .033), tx = clamp(-this.vz * .05 - iz * .09, -.6, .6) * T.eyeLag, tz = clamp(this.vx * .06, -.5, .5) * T.eyeLag; this.dex += ((tx - this.ex) * 190 - this.dex * 13) * h; this.dez += ((tz - this.ez) * 190 - this.dez * 13) * h; this.ex += this.dex * h; this.ez += this.dez * h; }
    const es = (T.eye || 1) * (1 + P[I.EYES]); for (let j = 0; j < 2; j++) { const e = this.bones[B.eyeR + j]; eul.set(-P[I.EYE] * .8 * (T.eyeBack && P[I.EYE] > 0 ? T.eyeBack : 1) + this.ex + Math.sin(t * 1.3 + j * 1.9) * .05, 0, this.ez + (stunned ? Math.sin(t * 6 + j * 2) * .25 : 0) + Math.sin(t * 1.1 + j * 2.4) * .04); e.quaternion.setFromEuler(eul); e.scale.setScalar(es); }
    const sac = 1 + P[I.SAC] * (this.type === 'spitter' ? .38 : .16) + Math.sin(t * 2.1 - .5) * .025; const sb = this.bones[B.sac]; sb.scale.setScalar(sac); if (this.type === 'spitter') sb.position.set(R.sac[0] - R.body[0], R.sac[1] - R.body[1] + (sac - 1) * .2, R.sac[2] - R.body[2] - (sac - 1) * .5); // swell backwards, away from the head
    // look
    const pulse = .5 + .5 * Math.sin(t * 9), en = this.enrage; if (this.A.emissiveMap) this.mat.emissiveIntensity = (T.glow || 0) * Math.max(0, 1 + P[I.GLOW] * .8 + en * (.8 + pulse * .8) + Math.sin(t * 3) * .15); else if (en > 0) this.mat.emissive.copy(RED).multiplyScalar(.12 * en); else this.mat.emissive.setRGB(0, 0, 0);
    this.u.uRim.value = T.rim + en * (1.4 + pulse * 1.1) + this.soak * (.9 + .25 * Math.sin(t * 4)); if (this.flashT > 0) { this.flashT -= dt; this.u.uFlash.value.w = this.flashT > 0 ? this.flashA * Math.min(1, this.flashT / this.flashD * 1.6) : 0; }
  }

  feet(dt, v, freq, P, free) {
    const T = this.T, root = this.root, q = root.quaternion, sc = root.scale.x || 1, yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)), cs = Math.cos(yaw), sn = Math.sin(yaw), px = root.position.x, pz = root.position.z;
    const wvx = (this.vx * cs + this.vz * sn), wvz = (-this.vx * sn + this.vz * cs), spread = 1 + P[I.SPREAD], half = freq ? .5 / freq : .2, thr = T.stride * .55;
    if (!this.planted || Math.abs(px - this.rx) + Math.abs(pz - this.rz) > 1.6) { for (const L of this.legs) { const x = L.home.x * spread * sc, z = L.home.z * spread * sc; L.wx = px + x * cs + z * sn; L.wz = pz - x * sn + z * cs; L.t = -1; L.y = 0; } this.planted = true; } this.rx = px; this.rz = pz;
    const active = freq ? (this.phase < .5 ? 0 : 1) : -1; if (active !== this.lastActive) { this.lastActive = active; if (active >= 0) for (const L of this.legs) if (GROUP[L.i] === active) this.lift(L, half * .94); }
    if (!freq && dt > 0) { let up = -1; for (const L of this.legs) if (L.t >= 0) up = GROUP[L.i]; for (const L of this.legs) { if (L.t >= 0 || (up >= 0 && up !== GROUP[L.i])) continue; const x = L.home.x * spread * sc, z = L.home.z * spread * sc, dx = px + x * cs + z * sn - L.wx, dz = pz - x * sn + z * cs - L.wz; if (dx * dx + dz * dz > thr * thr * (up >= 0 ? .16 : 1)) { up = GROUP[L.i]; this.lift(L, .17); } } }
    const body = this.bones[0], curl = P[I.CURL], inv = q1.copy(body.quaternion).invert(), gy = this.rigGroup.position.y;
    for (const L of this.legs) {
      if (L.t >= 0) { L.t += dt / L.dur; const e = Math.min(1, L.t), lead = freq ? (1 - e) * L.dur + half * .5 : 0, x = L.home.x * spread * sc, z = L.home.z * spread * sc; let ox = wvx * lead, oz = wvz * lead; const m = Math.hypot(ox, oz), mx = T.stride * 1.35 + v * (1 - e) * L.dur; if (m > mx) { ox *= mx / m; oz *= mx / m; }
        const tx = px + x * cs + z * sn + ox, tz = pz - x * sn + z * cs + oz, s = e * e * (3 - 2 * e); L.wx = L.sx + (tx - L.sx) * s; L.wz = L.sz + (tz - L.sz) * s; L.y = Math.sin(Math.PI * Math.pow(e, .85)) * T.lift * (freq ? 1 : .7); if (e >= 1) { L.t = -1; L.y = 0; } }
      // world -> rig space
      let x = (L.wx - px) / sc, z = (L.wz - pz) / sc; v1.set(x * cs - z * sn, L.y + (free ? 0 : -gy), x * sn + z * cs); if (free) { v1.x = L.home.x * spread; v1.z = L.home.z * spread; }
      v1.sub(body.position).applyQuaternion(inv).divide(body.scale);
      if (free && P[I.ROLL] > .5) v1.copy(L.f).setY(L.f.y); // airborne / on its back: legs belong to the body
      else if (free && this.name === 'die') v1.lerp(v2.copy(L.f), clamp(P[I.GY] * 6 + P[I.ROLL], 0, 1));
      if (curl > 0) { v2.copy(L.f); v2.x *= .5 + .12 * Math.sin(this.time * 7 + L.i); v2.z *= .62; v2.y *= .72; v1.lerp(v2, curl); }
      this.ik(L, v1);
    }
  }
  lift(L, dur) { L.t = 0; L.dur = dur; L.sx = L.wx; L.sz = L.wz; }
  ik(L, target) {
    const d = v2.copy(target).sub(L.h); let D = d.length(); d.divideScalar(D || 1); D = clamp(D, Math.abs(L.a - L.c) + .01, (L.a + L.c) * .998);
    const n = v3.copy(L.pole).addScaledVector(d, -L.pole.dot(d)); n.normalize(); const ca = clamp((L.a * L.a + D * D - L.c * L.c) / (2 * L.a * D), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const up = v4.copy(d).multiplyScalar(ca).addScaledVector(n, sa); q2.setFromUnitVectors(L.u, up); this.bones[1 + L.i * 2].quaternion.copy(q2);
    d.multiplyScalar(D).addScaledVector(up, -L.a).normalize(); q3.setFromUnitVectors(L.l, d); this.bones[2 + L.i * 2].quaternion.copy(q2).invert().multiply(q3);
  }
}
// open 0 = pincer shut, 1 = as wide as it goes; rest geometry sits in between
function fingerAngle(M, o) { o = clamp(o, -.1, 1.3); return M.close - (M.close + M.openA) * o; }
const tmpC = new THREE.Color();

// ---------------------------------------------------------------- loading
export async function loadCrabs(ctx) {
  const base = new URL('../assets/enemies/', import.meta.url).href, low = ctx.quality === 'low', assets = {}, pools = {};
  let rigs = {}; try { const r = await fetch(base + 'rigs.json'); if (r.ok) rigs = await r.json(); } catch { }
  await Promise.all(Object.keys(TYPES).map(async type => {
    let A; if (rigs[type]) try {
      const g = await ctx.gltf.loadAsync(base + rigs[type].file); let m; g.scene.traverse(o => { if (o.isMesh) m ||= o; }); m.updateWorldMatrix(true, false);
      A = { rig: rigs[type], geometry: m.geometry, map: m.material.map, emissiveMap: m.material.emissiveMap }; if (A.map) A.map.anisotropy = 4;
    } catch (e) { console.warn('crab asset', type, e); }
    A ||= standIn(type); const R = A.rig, at = { 0: R.body, [B.eyeR]: R.eyes[0], [B.eyeL]: R.eyes[1], [B.sac]: R.sac }; R.legs.forEach((L, i) => { at[1 + i * 2] = L[0]; at[2 + i * 2] = L[1]; }); R.arms.forEach((M, j) => { const o = j ? B.armL : B.armR; at[o] = M.s; at[o + 1] = M.e; at[o + 2] = M.g; });
    A.inverses = []; for (let i = 0; i < NB; i++) A.inverses.push(new THREE.Matrix4().makeTranslation(-at[i][0], -at[i][1], -at[i][2]));
    A.identity = new THREE.Matrix4(); A.sphere = new THREE.Sphere(V(0, TYPES[type].h * .5, 0), TYPES[type].h * 1.9); A.outline = outlineMaterial(TYPES[type].outline);
    if (ctx.renderer) { if (A.map) ctx.renderer.initTexture(A.map); if (A.emissiveMap) ctx.renderer.initTexture(A.emissiveMap); }
    assets[type] = A; pools[type] = [];
  }));
  return {
    types: Object.keys(TYPES), impact: IMPACT, info: type => ({ radius: TYPES[type].r, height: TYPES[type].h, triangles: (assets[type].geometry.index?.count ?? assets[type].geometry.attributes.position.count) / 3 }),
    /** dispose() returns a crab to its pool; create() reuses it. */
    create(type) { const p = pools[type]; if (!p) throw Error('unknown crab ' + type); const c = p.pop(); if (c) { c.root.scale.setScalar(1); c.root.rotation.set(0, 0, 0); return c.reset(); } const n = new Crab(type, assets[type], low, ctx); n.pool = p; return n; },
  };
}
