// Ala Wai sludge monsters: same public interface as crabs.js. One skinned draw per monster (plus a shared-material outline and a goo puddle
// that only shows while it rises, sinks or melts). 20 fixed bones driven procedurally: feet are planted in WORLD space and legs stretch like goo.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMaterial } from './toon.js';

// ---------------------------------------------------------------- bone layout (names match the armature in the GLBs)
export const BONES = ['body', 'chest', 'head', 'jaw', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'legR', 'shinR', 'footR', 'legL', 'shinL', 'footL', 'belly', 'crown', 'back', 'tail'];
const B = Object.fromEntries(BONES.map((n, i) => [n, i])), NB = BONES.length;
const PARENT = [-1, 0, 1, 2, 1, 4, 5, 1, 7, 8, -1, 10, 11, -1, 13, 14, 1, 2, 1, 0]; // -1 = rig group. creature right = -X

// ---------------------------------------------------------------- types. h: height in metres, r: gameplay radius
const LIME = 0xb6ff3a, MAGENTA = 0xff4fc3;
const TYPES = {
  gloop: { h: 1.0, bright: 2.1, r: .7, lift: .15, stride: .17, rim: .5, outline: .0095, tremble: 1, wob: .011, wf: 9, soft: 1.2, glow: 1.1, hang: 1, armR: [.12, .55, .25], sway: .5, bob: .09, waddle: .1, color: 0x4a5c26, accent: LIME },
  gunkfish: { h: 1.6, r: .7, lift: .17, stride: .24, rim: .5, outline: .0095, tremble: .8, wob: .008, wf: 7, soft: .9, glow: 1.1, armR: [0, 0, 0], sway: .35, bob: .05, waddle: .12, color: 0x3f6a68, accent: LIME },
  stinkpuff: { h: 1.15, r: .65, lift: .12, stride: .36, rim: .5, outline: .0095, tremble: 1.3, wob: .010, wf: 8, soft: .75, crown: .35, glow: .9, armR: [0, 0, 0], sway: .5, bob: 0, waddle: .05, hop: .26, emissive: 0xff60d8, color: 0x6a4a7a, accent: MAGENTA },
  cartbrute: { h: 2.1, bright: 2.0, r: 1.25, lift: .24, stride: .42, rim: .35, outline: .015, tremble: .6, wob: .013, wf: 5, soft: .6, glow: 1.3, clear: .1, hang: 1, armR: [.05, .12, .12], sway: .28, bob: .05, waddle: .07, color: 0x41502a, accent: LIME },
  muckking: { h: 3.8, crown: .5, r: 2.2, lift: .42, stride: .72, rim: .4, outline: .023, tremble: .5, wob: .022, wf: 3, soft: .5, glow: 1.5, clear: .1, hang: 1, armR: [.05, .28, .2], sway: .22, bob: .035, waddle: .055, color: 0x37402c, accent: LIME },
};

// ---------------------------------------------------------------- pose channels
const CH = ['GY', 'BY', 'BZ', 'BX', 'PITCH', 'YAW', 'ROLL', 'SQ', 'CP', 'CY', 'CR', 'HP', 'HY', 'JAW', 'RU', 'RO', 'RW', 'RE', 'LU', 'LO', 'LW', 'LE', 'SWELL', 'SHAKE', 'GLOW', 'MELT', 'PUD', 'SPREAD', 'TUCK'];
const I = Object.fromEntries(CH.map((c, i) => [c, i])), NC = CH.length;
// GY whole monster up (x height, <0 = under the sand) | BY BZ BX hip offset (x height) | PITCH + = lean forward, YAW + = to its left, ROLL | SQ + tall, - squashed
// CP CY CR same for the chest | HP HY head | JAW open | R/L arm: U swing forward and up (3 = overhead), O outward, W sweep across the front, E elbow
// SWELL inflate | SHAKE | GLOW | MELT 0..1 collapse into the puddle | PUD puddle size | SPREAD feet apart | TUCK feet pulled up
// key syntax "k:value", suffix: none = smooth, ! = snap (accelerate in), ~ = settle with overshoot, - = linear
const ease = { s: t => t * t * (3 - 2 * t), '!': t => t * t * t, '~': t => { const c = 1.9, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; }, '-': t => t };
function curve(o) { const out = []; for (const c in o) { if (!(c in I)) throw Error('pose channel ' + c); const ks = [], vs = [], es = []; for (const w of o[c].trim().split(/\s+/)) { const m = /^([\d.]+):(-?[\d.]+)([!~-]?)$/.exec(w); if (!m) throw Error('pose key ' + w); ks.push(+m[1]); vs.push(+m[2]); es.push(ease[m[3] || 's']); } out.push({ i: I[c], ks, vs, es }); } return out; }
const arms = (u, o, w, e) => ({ RU: u, RO: o, RW: w, RE: e, LU: u, LO: o, LW: w, LE: e });
const COMMON = {
  // dizzy: slumps, arms hang, head lolls (update() adds the circling sway)
  stun: { BY: '0:0 .06:.03 .16:-.07~ .9:-.07 1:0', SQ: '0:0 .06:.08 .16:-.1~ .9:-.08 1:0', CP: '0:0 .16:.24~ .9:.24 1:0', HP: '0:0 .06:-.3 .2:.3~ .9:.3 1:0', JAW: '0:0 .16:.7 .9:.7 1:0', RU: '0:0 .06:.7 .18:.25~ .9:.25 1:0', LU: '0:0 .06:.7 .2:.25~ .9:.25 1:0', RO: '0:0 .06:.6 .18:-.1 .9:-.1 1:0', LO: '0:0 .06:.6 .2:-.1 .9:-.1 1:0', SPREAD: '0:0 .14:.25 .9:.25 1:0' },
  // throws its arms up, then loses its shape and slops down into a puddle
  die: { BY: '0:0 .16:.05 .5:-.06! 1:-.06', SQ: '0:0 .08:-.1 .22:.16 .42:.05 .5:-.12! .62:0 1:0', MELT: '0:0 .22:0 .5:.55! .58:.48 .72:.72 1:1', PUD: '0:0 .2:.15 .5:.8! .7:1~ 1:1.1', PITCH: '0:0 .2:-.22 .5:.12! 1:.1', HP: '0:0 .2:-.6 .5:.3! 1:.4', JAW: '0:0 .15:1 .6:.8 1:.4', RU: '0:0 .2:2.2~ .5:.9! 1:.5', LU: '0:0 .22:2.4~ .5:.9! 1:.5', RO: '0:0 .2:.4 .5:.9! 1:1.1', LO: '0:0 .2:.4 .5:.9! 1:1.1', GLOW: '0:0 .12:2 .3:.4 .42:1.6 .55:-.5 1:-.95', SHAKE: '0:0 .1:.8 .3:.5 .5:0 1:0' },
  burrow: { PUD: '0:0 .2:.7~ .7:1 .92:.9 1:0!', GY: '0:0 .12:.05 .3:-.14 .45:-.26 .62:-.6 1:-1.25!', SHAKE: '0:0 .15:.4 .3:.8 1:.8', YAW: '0:0 .3:.16 .42:-.16 .54:.16 .66:-.16 .8:.1 1:0', SQ: '0:0 .12:.1 .35:-.12 1:-.05', RU: '0:0 .25:.6 .6:2.4 1:3', LU: '0:0 .25:.6 .6:2.4 1:3', RO: '0:0 .3:.5 .7:.2 1:0', LO: '0:0 .3:.5 .7:.2 1:0', HP: '0:0 .5:-.3 1:-.5', JAW: '0:0 .3:.4 1:.7' },
  // bulges out of a goo puddle, arms first, leaps up tall and lands heavy at .5
  emerge: { PUD: '0:0 .12:.8~ .5:1.1 .7:.9 1:0', GY: '0:-1.2 .14:-.85 .22:-.88 .4:.2~ .5:0! .6:.02 .68:0 1:0', SQ: '0:.1 .22:-.08 .38:.26 .5:-.24! .66:.08~ .8:-.02 1:0', SHAKE: '0:.4 .2:.9 .4:0 1:0', ...arms('0:3 .2:2.9 .38:2.5 .5:.5! .7:.15~ 1:0', '0:0 .3:.2 .5:.75! .7:.3 1:0', '0:0 1:0', '0:0 .38:.2 .5:.4 1:0'), PITCH: '0:0 .36:-.2 .5:.2! .7:-.04 1:0', HP: '0:-.5 .38:-.45 .5:.35! .68:-.1~ 1:0', JAW: '0:.3 .36:1 .5:.2 .62:.6 .8:.6 1:0', SPREAD: '0:-.3 .4:0 .5:.3! .8:.15 1:0', TUCK: '0:.6 .36:.5 .5:0! 1:0', GLOW: '0:1.5 .5:1.5 1:0' },
};
COMMON.spawn = COMMON.emerge;
// one-two rake: right arm cocks high and back while the body coils, then rips across
const rakeWind = { BY: '0:0 .12:.02 .42:-.08 1:-.1', BZ: '0:0 .1:.03 .45:-.1 1:-.13', PITCH: '0:0 .12:.05 .45:-.12~ 1:-.15', YAW: '0:0 .45:-.24~ 1:-.28', CY: '0:0 .45:-.24~ 1:-.3', HY: '0:0 .45:.4 1:.48', SQ: '0:0 .4:-.08 1:-.1', RU: '0:0 .1:-.2 .45:.35 1:.4', RO: '0:0 .1:-.15 .45:1.65~ 1:1.8', RE: '0:0 .45:.5 1:.6', LU: '0:0 .45:.7 1:.8', LO: '0:0 .45:.35 1:.4', JAW: '0:0 .4:.6 1:1', GLOW: '0:0 1:1', SHAKE: '0:0 .45:.1 1:.5' };
const rakeHit = { BY: '0:-.1 .16:.03 .24:-.08! .6:-.04 1:0', BZ: '0:-.13 .21:.26! .4:.2 1:0', PITCH: '0:-.15 .21:.34! .45:.24 1:0', YAW: '0:-.28 .21:.4! .32:.5~ .55:.34 1:0', CY: '0:-.3 .21:.42! .32:.55~ .55:.34 1:0', HY: '0:.48 .21:-.35! 1:0', SQ: '0:-.1 .15:.14 .26:-.1 .5:.03 1:0', RU: '0:.4 .12:.9 .21:1.05! .34:.6 .6:.4 1:0', RO: '0:1.8 .21:-.15! .4:-.2 1:0', RW: '0:0 .21:.35! .36:.75 .6:.5 1:0', RE: '0:.8 .18:-.1! .4:.2 1:0', LU: '0:.8 .24:-.7! .6:-.4 1:0', LO: '0:.4 .24:.6 1:0', JAW: '0:1 .21:1 .32:0! 1:0', GLOW: '0:1 .25:1 1:0' };
const lob = { BY: '0:0 .12:-.03 .4:.05 .43:-.05! .62:-.01 1:0', BZ: '0:0 .36:-.09 .43:.12! .6:-.05~ 1:0', PITCH: '0:0 .12:.08 .36:-.24~ .39:-.24 .44:.24! .6:-.08~ 1:0', HP: '0:0 .36:-.3~ .39:-.3 .44:.2! .7:0 1:0', JAW: '0:0 .3:.2 .4:0 .44:1.3! .6:1 1:0', SWELL: '0:0 .15:.3 .36:1~ .4:1.05 .46:-.35! .62:.12~ 1:0', SQ: '0:0 .36:.08 .44:-.14! .6:.05~ 1:0', ...arms('0:0 .36:-.35 .44:.5! .7:0 1:0', '0:0 .36:.5 .44:.25! 1:0', '0:0 1:0', '0:0 1:0'), GLOW: '0:0 .4:1.8 .46:2.4 1:0', SHAKE: '0:0 .25:.1 .4:.8 .45:0 1:0' };
const bodySlam = { BY: '0:0 .12:-.08 .4:.06 .5:.08 .58:-.12! .7:-.08 1:0', BZ: '0:0 .4:-.08 .5:-.1 .58:.12! 1:0', PITCH: '0:0 .12:.1 .4:-.22~ .5:-.26 .58:.3! .7:.24 1:0', CP: '0:0 .12:.12 .4:-.24~ .5:-.28 .58:.4! .72:.34 1:0', HP: '0:0 .4:.2 .58:-.4! .75:-.3 1:0', SQ: '0:0 .12:-.1 .4:.12 .5:.14 .58:-.18! .68:.04~ 1:0', ...arms('0:0 .12:-.35 .4:2.75~ .5:2.95 .58:.95! .75:.95 1:0', '0:0 .12:.3 .4:.15 .58:-.05! 1:0', '0:0 .4:.1 .58:.2 1:0', '0:0 .12:.3 .4:.5 .5:.55 .58:.05! 1:0'), JAW: '0:0 .4:1 .6:1 1:0', GLOW: '0:0 .45:1.6 .6:1.6 1:0', SHAKE: '0:0 .4:.1 .5:.6 .58:0 1:0', SPREAD: '0:0 .4:.1 .58:.3! .8:.2 1:0' };
// lowers head and shoulders at .16-.27, then ploughs forward
const ram = { BY: '0:0 .1:.02 .2:-.09~ .85:-.08 1:0', BZ: '0:0 .16:-.13 .27:.12! .85:.09 1:0', PITCH: '0:0 .16:-.16 .27:.36! .85:.34 1:0', CP: '0:0 .16:-.1 .27:.26! .85:.24 1:0', HP: '0:0 .16:.1 .27:-.42! .85:-.4 1:0', SQ: '0:0 .16:-.12 .27:.05 1:0', ...arms('0:0 .16:-.3 .27:.75! .85:.75 1:0', '0:0 .27:.15 .85:.15 1:0', '0:0 .27:.4 .85:.4 1:0', '0:0 .16:.4 .27:1.1! .85:1.1 1:0'), SHAKE: '0:0 .14:.7 .26:.3 .85:.35 1:0', GLOW: '0:0 .16:1.2 .85:1.2 1:0', JAW: '0:0 .27:.7 .85:.7 1:0' };
const headbutt = { BY: '0:-.08 .16:.05 .24:-.06! 1:0', BZ: '0:-.16 .21:.34! .4:.2 1:0', PITCH: '0:-.28 .21:.42! .45:.1 1:0', SQ: '0:-.1 .15:.14 .23:-.16! .4:.06~ 1:0', JAW: '0:1 .19:1 .24:0! 1:0', ...arms('0:.8 .21:-.6! 1:0', '0:.6 .21:.5 1:0', '0:0 1:0', '0:0 1:0'), GLOW: '0:1 1:0' };
const crouchBack = { BY: '0:0 .4:-.06 1:-.08', BZ: '0:0 .45:-.13~ 1:-.16', PITCH: '0:0 .45:-.24~ 1:-.28', SQ: '0:0 .4:-.08 1:-.1', JAW: '0:0 .5:.8 1:1', ...arms('0:0 .45:.7~ 1:.8', '0:0 .45:.6 1:.6', '0:0 1:0', '0:0 1:0'), SHAKE: '0:0 1:.5', GLOW: '0:0 1:1' };
const POSES = {
  gloop: { windup: rakeWind, strike: rakeHit, spit: lob, slam: bodySlam, charge: ram },
  gunkfish: { windup: crouchBack, strike: headbutt, spit: lob, slam: { ...bodySlam, BY: '0:0 .12:-.08 .4:.26 .5:.28 .58:-.12! 1:0', GY: '0:0 .14:0 .45:.2 .5:.2 .58:0! 1:0', TUCK: '0:0 .4:.4 .58:0! 1:0' }, charge: ram },
  stinkpuff: {
    windup: crouchBack, strike: headbutt, spit: lob, slam: { ...bodySlam, GY: '0:0 .14:0 .45:.45 .5:.45 .58:0! 1:0', TUCK: '0:0 .4:.5 .58:0! 1:0' },
    // the whole range is the fuse: three pumps, each bigger and brighter
    charge: { BY: '0:0 .08:-.04 .3:.03 .6:.07 1:.16', SQ: '0:0 .08:-.16 .18:.1 .3:-.05 .4:-.1 .48:.1 .58:-.06 .66:-.1 .74:.08 .82:-.04 1:.03', SWELL: '0:0 .08:-.06 .18:.35~ .3:.22 .4:.18 .48:.62~ .6:.48 .66:.45 .76:.95~ .85:.85 .93:1.25 1:1.55', GLOW: '0:0 .16:1.3 .3:.4 .46:2 .6:.8 .74:3 .84:1.6 .92:3.6 1:5.5', SHAKE: '0:0 .3:.25 .7:.8 1:1.7', PITCH: '0:0 .2:-.12 1:-.16', JAW: '0:0 .2:.3 1:1', SPREAD: '0:0 .3:.15 1:.35', ...arms('0:0 .2:.4 1:.7', '0:0 .2:.5 1:.9', '0:0 1:0', '0:0 1:0') },
  },
  cartbrute: { windup: { ...rakeWind, YAW: '0:0 .45:-.18~ 1:-.22', BZ: '0:0 .45:-.06 1:-.08' }, strike: { ...rakeHit, BZ: '0:-.08 .21:.16! .4:.12 1:0', YAW: '0:-.22 .21:.22! .32:.28~ 1:0' }, spit: lob, slam: bodySlam, charge: ram },
  muckking: {
    // sweep: the right arm winds far out and back at shoulder height, then scythes across the whole front
    windup: { BY: '0:0 .1:.01 .45:-.04 1:-.05', BZ: '0:0 .5:-.04 1:-.05', PITCH: '0:0 .45:.04 1:.06', YAW: '0:0 .1:.08 .5:-.34~ 1:-.42', CY: '0:0 .1:.06 .5:-.42~ 1:-.5', CR: '0:0 .5:.08 1:.1', HY: '0:0 .5:.6 1:.7', RU: '0:0 .5:.3 1:.35', RO: '0:0 .1:-.1 .5:1.0~ 1:1.1', RW: '0:0 .5:-.45~ 1:-.55', RE: '0:0 .5:.2 1:.25', LU: '0:0 .5:.5 1:.55', LO: '0:0 .5:.2 1:.2', LE: '0:0 .5:.6 1:.6', JAW: '0:0 .4:.7 1:1', GLOW: '0:0 1:1.4', SHAKE: '0:0 .5:.1 1:.5', SPREAD: '0:0 .5:.15 1:.2' },
    strike: { BY: '0:-.05 .21:-.08! .5:-.05 1:0', BZ: '0:-.05 .21:.07! .5:.04 1:0', PITCH: '0:.06 .21:.18! .45:.12 1:0', YAW: '0:-.42 .21:.24! .34:.46 .6:.32 1:0', CY: '0:-.5 .21:.3! .34:.56 .6:.36 1:0', CR: '0:.1 .21:-.08! 1:0', HY: '0:.7 .21:-.1! .5:-.3 1:0', RU: '0:.35 .21:.55! .5:.5 1:0', RO: '0:1.1 .21:.68 .4:.4 1:0', RW: '0:-.55 .21:.7! .36:1.35 .6:.9 1:0', RE: '0:.25 .18:-.05! .4:.35 1:0', LU: '0:.55 .3:-.4 .6:-.3 1:0', LO: '0:.2 .3:.5 1:0', LE: '0:.6 .3:.2 1:0', JAW: '0:1 .4:.8 1:0', GLOW: '0:1.4 .3:1.4 1:0', SPREAD: '0:.2 .6:.2 1:0' },
    slam: bodySlam, spit: { ...lob, ...arms('0:0 .36:-.4 .44:.55! .7:.1 1:0', '0:0 .36:.55 .44:.4 1:0', '0:0 1:0', '0:0 .36:.3 1:0') }, charge: ram,
    // too big to go quickly: staggers, core flares, knees go, then the whole mass slumps
    die: { ...COMMON.die, ROLL: '0:0 .12:-.1 .26:.1 .38:-.05 .5:0 1:0', MELT: '0:0 .3:.04 .5:.5! .57:.44 .75:.72 1:1', BY: '0:0 .2:-.02 .5:-.08! 1:-.06', RU: '0:0 .18:1.2~ .34:.6 .5:.9! 1:.5', LU: '0:0 .14:.8 .32:1.7~ .5:.9! 1:.5', GLOW: '0:0 .12:2.6 .2:.2 .28:3 .36:.6 .46:4 .56:-.2 1:-.95' },
  },
};
// heavy ones heave themselves out instead of leaping
for (const t of ['cartbrute', 'muckking']) for (const n of ['spawn', 'emerge']) POSES[t][n] = { ...COMMON.emerge, GY: t === 'muckking' ? '0:-1.2 .14:-.8 .22:-.82 .42:.05~ .5:0! .6:.01 .68:0 1:0' : '0:-1.2 .14:-.8 .22:-.82 .42:.09~ .5:0! .6:.01 .68:0 1:0' };
const COMPILED = {}; for (const t in TYPES) { COMPILED[t] = {}; for (const p of ['windup', 'strike', 'spit', 'charge', 'slam', 'burrow', 'emerge', 'stun', 'die', 'spawn']) COMPILED[t][p] = curve(POSES[t][p] || COMMON[p]); }
function sample(cs, k, out) { out.fill(0); for (let n = 0; n < cs.length; n++) { const c = cs[n], ks = c.ks, m = ks.length; if (k <= ks[0]) { out[c.i] = c.vs[0]; continue; } let j = 1; while (j < m && k > ks[j]) j++; if (j >= m) { out[c.i] = c.vs[m - 1]; continue; } const t = (k - ks[j - 1]) / (ks[j] - ks[j - 1]); out[c.i] = c.vs[j - 1] + (c.vs[j] - c.vs[j - 1]) * c.es[j](t); } }
/** Moment (k) at which each pose lands; same numbers as crabs.js. */
export const IMPACT = { strike: .21, spit: .43, slam: .58, emerge: .5, spawn: .5, charge: .27, die: .5 };

// ---------------------------------------------------------------- default joints, x height (used by the stand-ins; the GLBs bring their own in rigs.json)
const V = (x, y, z) => new THREE.Vector3(x, y, z), YUP = V(0, 1, 0);
const J = (o) => { const mir = p => [-p[0], p[1], p[2]]; return { body: o.body, chest: o.chest, head: o.head, jaw: o.jaw, armR: o.arm[0], foreR: o.arm[1], handR: o.arm[2], tipR: o.arm[3], armL: mir(o.arm[0]), foreL: mir(o.arm[1]), handL: mir(o.arm[2]), tipL: mir(o.arm[3]), legR: o.leg[0], shinR: o.leg[1], footR: o.leg[2], legL: mir(o.leg[0]), shinL: mir(o.leg[1]), footL: mir(o.leg[2]), belly: o.belly || o.chest, crown: o.crown, back: o.back || o.chest, tail: o.tail || o.body, muzzle: o.muzzle }; };
const JOINTS = {
  gloop: J({ body: [0, .3, 0], chest: [0, .42, 0], head: [0, .56, 0], jaw: [0, .54, .12], arm: [[-.26, .5, 0], [-.42, .36, .02], [-.54, .22, .05], [-.58, .1, .06]], leg: [[-.13, .26, 0], [-.14, .15, .01], [-.15, .06, 0]], crown: [0, .86, 0], muzzle: [0, .55, .3] }),
  gunkfish: J({ body: [0, .28, 0], chest: [0, .42, 0], head: [0, .58, 0], jaw: [0, .5, .1], arm: [[-.2, .45, .02], [-.28, .42, .03], [-.34, .4, .04], [-.4, .38, .04]], leg: [[-.1, .24, 0], [-.11, .13, .01], [-.12, .05, 0]], belly: [0, .42, .12], crown: [0, .84, 0], tail: [0, .4, -.2], muzzle: [0, .56, .26] }),
  stinkpuff: J({ body: [0, .3, 0], chest: [0, .5, 0], head: [0, .55, .1], jaw: [0, .46, .3], arm: [[-.36, .5, 0], [-.42, .5, 0], [-.48, .5, 0], [-.54, .5, 0]], leg: [[-.15, .2, 0], [-.16, .12, .01], [-.17, .05, 0]], crown: [0, .88, 0], tail: [0, .5, -.38], muzzle: [0, .5, .44] }),
  cartbrute: J({ body: [0, .34, -.04], chest: [0, .52, 0], head: [0, .62, .2], jaw: [0, .57, .26], arm: [[-.32, .66, .02], [-.44, .42, .03], [-.48, .2, .08], [-.48, .06, .1]], leg: [[-.15, .28, -.04], [-.17, .16, -.02], [-.18, .05, -.04]], crown: [0, .74, .16], back: [0, .8, -.16], muzzle: [0, .6, .36] }),
  muckking: J({ body: [0, .36, 0], chest: [0, .54, 0], head: [0, .74, .06], jaw: [0, .7, .1], arm: [[-.26, .68, 0], [-.38, .46, .01], [-.44, .26, .05], [-.46, .1, .06]], leg: [[-.13, .32, 0], [-.15, .18, .02], [-.16, .05, 0]], belly: [0, .52, .14], crown: [0, .85, .04], back: [0, .7, -.12], muzzle: [0, .7, .2] }),
};
function standIn(type) {
  const T = TYPES[type], S = T.h, D = JOINTS[type], rig = {}; for (const k in D) rig[k] = D[k].map(v => v * S);
  const col = new THREE.Color(T.color), dark = col.clone().multiplyScalar(.5), hot = new THREE.Color(T.accent), parts = [];
  const add = (g, c, bone, p, s, q) => { g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(new THREE.Matrix4().compose(V(...p), q || new THREE.Quaternion(), V(...s))); const n = g.attributes.position.count, C = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), go = new Float32Array(n).fill(1); for (let i = 0; i < n; i++) { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b; si[i * 4] = B[bone]; sw[i * 4] = 1; } g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setAttribute('_goo', new THREE.BufferAttribute(go, 1)); g.deleteAttribute('uv'); parts.push(g); };
  const ball = (c, bone, p, r) => add(new THREE.SphereGeometry(1, 16, 12), c, bone, p, Array.isArray(r) ? r : [r, r, r]);
  const limb = (a, b, r1, r2, c, bone) => { const A = V(...rig[a]), E = V(...rig[b]), d = E.clone().sub(A), l = d.length(); add(new THREE.CylinderGeometry(r2, r1, l, 10), c, bone, A.add(E).multiplyScalar(.5).toArray(), [1, 1, 1], new THREE.Quaternion().setFromUnitVectors(YUP, d.normalize())); ball(c, bone, rig[a], r1); };
  const big = type === 'cartbrute' || type === 'muckking', w = { gloop: .28, gunkfish: .24, stinkpuff: .4, cartbrute: .34, muckking: .28 }[type] * S, t = (big ? .1 : type === 'gunkfish' ? .04 : .06) * S;
  if (type === 'stinkpuff') { ball(col, 'chest', rig.chest, w); for (let i = 0; i < 40; i++) { const y = 1 - 2 * (i + .5) / 40, a = i * 2.4, r = Math.sqrt(1 - y * y), n = V(Math.cos(a) * r, y, Math.sin(a) * r); if (n.z > .7) continue; add(new THREE.ConeGeometry(.05 * S, .12 * S, 6), dark, 'chest', n.clone().multiplyScalar(w * 1.08).add(V(...rig.chest)).toArray(), [1, 1, 1], new THREE.Quaternion().setFromUnitVectors(YUP, n)); } }
  else { ball(col, 'body', rig.body, [w * .85, S * .16, w * .75]); ball(col, 'chest', rig.chest, [w, S * .2, w * .8]); ball(col, 'head', rig.head, type === 'gloop' ? [w, S * .3, w * .9] : [w * .7, S * (type === 'gunkfish' ? .3 : .14), w * .7]); }
  add(new THREE.ConeGeometry(.08 * S, .2 * S, 8), type === 'muckking' ? new THREE.Color(0xff7a2a) : dark, 'crown', [rig.crown[0], rig.crown[1] + .06 * S, rig.crown[2]], [1, 1, 1]);
  for (const s of ['R', 'L']) { limb('arm' + s, 'fore' + s, t, t, col, 'arm' + s); limb('fore' + s, 'hand' + s, t, t * 1.1, col, 'fore' + s); ball(dark, 'hand' + s, rig['hand' + s], t * 1.5); limb('leg' + s, 'shin' + s, t * 1.2, t, col, 'leg' + s); limb('shin' + s, 'foot' + s, t, t, col, 'shin' + s); ball(dark, 'foot' + s, [rig['foot' + s][0], .035 * S, rig['foot' + s][2] + .03 * S], [t * 1.4, .035 * S, t * 1.9]); const x = s === 'R' ? -1 : 1; ball(hot, 'head', [x * w * .35, rig.muzzle[1] + .1 * S, rig.muzzle[2] * .8], .05 * S); }
  ball(hot, 'head', rig.muzzle, [.09 * S, .03 * S, .03 * S]); if (big) ball(hot, 'chest', [0, rig.chest[1], rig.chest[2] + w * .75], .08 * S);
  return { rig, geometry: mergeGeometries(parts), map: null, emissiveMap: null };
}

// ---------------------------------------------------------------- materials: toon shading plus a travelling goo ripple (attribute _goo masks out hard junk)
const WOB_HEAD = '#include <common>\nattribute float _goo; uniform float uTime,uWob,uWF; float gooW(vec3 p){return sin(p.y*uWF-uTime*3.1+p.x*uWF*.6)*.6+sin(p.z*uWF*1.3+uTime*2.3+p.y*uWF*.5)*.4;}';
function gooMaterial(o, U) { const m = toonMaterial(o), base = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { base(s, r); Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', WOB_HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed+=normal*gooW(position)*uWob*_goo;'); }; m.customProgramCacheKey = () => 'sludge1'; return m; }
function outlineMaterial(width, U) { const m = new THREE.MeshBasicMaterial({ color: 0x1a1420, side: THREE.BackSide }); m.onBeforeCompile = s => { s.uniforms.uW = { value: width }; Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', WOB_HEAD + 'uniform float uW;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed+=normalize(normal)*(uW+gooW(position)*uWob*_goo);'); }; m.customProgramCacheKey = () => 'sludgeOutline1'; return m; }
const PUD = {}; // puddle geometry is shared, material per accent colour
function puddle(accent) {
  PUD.geo ||= (() => { const g = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2); return g; })();
  return PUD[accent] ||= new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uT: { value: 0 }, uA: { value: new THREE.Color(accent) } },
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vP; uniform float uT; uniform vec3 uA; void main(){ float a=atan(vP.y,vP.x),r=length(vP); float e=.8+.09*sin(a*3.+uT*.8)+.06*sin(a*7.-uT*1.3)+.03*sin(a*12.+uT); if(r>e) discard; float edge=smoothstep(e-.13,e-.05,r); float bub=0.; for(int i=0;i<4;i++){ float f=float(i),k=fract(uT*.45+f*.27); vec2 c0=vec2(sin(f*2.4+floor(uT*.45+f*.27)*1.7),cos(f*3.1+floor(uT*.45+f*.27)*2.3))*.5; float d=abs(length(vP-c0)-k*.13); bub+=smoothstep(.022,.0,d)*(1.-k); } vec3 c=mix(vec3(.010,.013,.010),vec3(.028,.040,.012),r); c=mix(c,uA*.42,edge*.85)+uA*bub*.25; gl_FragColor=vec4(c,.93);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` });
}

// ---------------------------------------------------------------- scratch
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qBody = new THREE.Quaternion(), qChest = new THREE.Quaternion(), qBodyI = new THREE.Quaternion(), eul = new THREE.Euler(), tmpC = new THREE.Color();
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const HOT = new THREE.Color(0xff2f7a), TONIC = new THREE.Color(0x9dffd0), WARM = new THREE.Color(0xffe2b0);
let blobGeo, blobMat;
class Spring { constructor(k, c) { this.k = k; this.c = c; this.x = this.v = 0; } step(target, h) { this.v += ((target - this.x) * this.k - this.v * this.c) * h; this.x += this.v * h; return this.x; } zero() { this.x = this.v = 0; } }

class Sludge {
  constructor(type, A, low, ctx) {
    this.ctx = ctx; const T = this.T = TYPES[type], R = this.R = A.rig; this.A = A; this.type = type; this.radius = T.r; this.height = T.h; this.low = low;
    this.root = new THREE.Group(); this.root.name = 'sludge_' + type; this.rigGroup = new THREE.Group(); this.root.add(this.rigGroup);
    const b = this.bones = BONES.map(n => { const o = new THREE.Bone(); o.name = n; return o; });
    this.rest = BONES.map((n, i) => { const p = i === B.belly && type === 'gunkfish' ? B.head : PARENT[i], v = V(...R[n]); if (p >= 0) v.sub(V(...R[BONES[p]])); b[i].position.copy(v); (p < 0 ? this.rigGroup : b[p]).add(b[i]); return v; });
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(R.muzzle[0] - R.head[0], R.muzzle[1] - R.head[1], R.muzzle[2] - R.head[2]); b[B.head].add(this.muzzle);
    const P = n => V(...R[n]);
    this.legs = ['R', 'L'].map((s, i) => { const o = i ? B.legL : B.legR, h = P('leg' + s), k = P('shin' + s), f = P('foot' + s); return { i, o, hip: h.clone().sub(P('body')), a: k.distanceTo(h), c: f.distanceTo(k), u: k.clone().sub(h).normalize(), l: f.clone().sub(k).normalize(), A: k.clone().sub(h), C: f.clone().sub(k), ank: f.y, home: V(f.x, 0, f.z), wx: 0, wz: 0, sx: 0, sz: 0, y: 0, t: -1, dur: .16, off: T.hop ? 0 : i * .5, swing: false, toe: 0 }; });
    this.arms = ['R', 'L'].map((s, i) => { const o = i ? B.armL : B.armR; return { o, s: i ? 1 : -1, S: P('arm' + s).sub(P('chest')), E: P('fore' + s).sub(P('arm' + s)), H: P('hand' + s).sub(P('fore' + s)), T: P('tip' + s).sub(P('hand' + s)), hang: new THREE.Quaternion(), hangI: new THREE.Quaternion() }; }); if (T.hang) for (const M of this.arms) { M.hang.setFromUnitVectors(M.E.clone().normalize(), V(M.s * .22, -1, .04).normalize()); M.hangI.copy(M.hang).invert(); } // arm channels work from a hanging arm, whatever the bind pose was
    this.skeleton = new THREE.Skeleton(b, A.inverses);
    this.mat = gooMaterial({ map: A.map, vertexColors: !A.map, emissiveMap: A.emissiveMap, emissive: A.emissiveMap ? T.emissive || 0xa8ff30 : 0x000000, emissiveIntensity: T.glow, rim: T.rim, rimColor: 0xeaf7c0, shade: 0xb4a8d8, color: 0xffffff }, A.U); this.mat.color.setScalar(A.map ? T.bright || 1.75 : 1); this.u = this.mat.userData.u; this.u.uDisColor.value.set(1.2, 2.6, .3); if (T.accent === MAGENTA) this.u.uDisColor.value.set(3, .7, 2.2);
    const mk = m => { const s = new THREE.SkinnedMesh(A.geometry, m); s.bind(this.skeleton, A.identity); s.boundingSphere = A.sphere; s.frustumCulled = true; this.rigGroup.add(s); return s; };
    this.mesh = mk(this.mat); this.mesh.castShadow = !low; this.mesh.receiveShadow = !low; this.big = type === 'muckking' || type === 'cartbrute';
    this.outline = (!low || this.big) ? mk(A.outline) : null; if (this.outline) this.outline.userData.outline = true;
    this.pud = new THREE.Mesh(PUD.geo, A.pud); this.pud.position.y = .035; this.pud.visible = false; this.pud.renderOrder = 1; this.root.add(this.pud);
    if (low) { blobGeo ||= new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2); blobMat ||= new THREE.MeshBasicMaterial({ color: 0x4a3030, transparent: true, opacity: .34, depthWrite: false }); this.blob = new THREE.Mesh(blobGeo, blobMat); this.blob.position.y = .02; this.blob.scale.set(T.r * .85, 1, T.r * .75); this.root.add(this.blob); }
    this.P = new Float32Array(NC); this.Q = new Float32Array(NC); this.F = new Float32Array(NC);
    // jiggle: fore-aft lean, side lean, squash, and a slower one for dangling bits
    this.sx = new Spring(150, 11); this.sz = new Spring(150, 11); this.sy = new Spring(230, 12); this.dx = new Spring(70, 6); this.dz = new Spring(70, 6); this.springs = [this.sx, this.sz, this.sy, this.dx, this.dz];
    this.reset();
  }
  reset() {
    this.name = 'none'; this.k = 0; this.blend = 1; this.P.fill(0); this.Q.fill(0); this.F.fill(0); this.time = Math.random() * 20; this.phase = Math.random(); this.vx = this.vz = 0; this.planted = false; this.lastBY = this.lastBZ = this.lastYaw = 0; this.lvx = this.lvz = 0; for (const s of this.springs) s.zero();
    this.flashT = 0; this.flashD = 1; this.flashA = 0; this.soak = this.enrage = this.dis = 0; this.u.uFlash.value.w = 0; this.u.uTint.value.set(1, 1, 1, 0); this.u.uDissolve.value = 0; this.look(); this.root.visible = true; this.mesh.visible = true; this.mesh.castShadow = !this.low; if (this.outline) this.outline.visible = true; if (this.blob) this.blob.visible = true; this.pud.visible = false; this.rigGroup.position.set(0, 0, 0); this.rigGroup.scale.set(1, 1, 1); this.bones[B.chest].scale.setScalar(1); return this;
  }
  /** k in 0..1. Call every frame while the state lasts; a change of name crossfades from whatever was on screen. */
  pose(name, k = 0) { if (name !== 'none' && !COMPILED[this.type][name]) name = 'none'; if (name !== this.name) { this.F.set(this.P); const rise = name === 'spawn' || name === 'emerge'; this.blend = rise ? 1 : 0; this.name = name; if (rise) this.planted = false; } this.k = clamp(k, 0, 1); }
  flash(hex = 0xffffff, sec = .1) { tmpC.set(hex); this.flashA = (this.type === 'muckking' ? .3 : .55) * (this.ctx.reduceFlash ? .5 : 1); this.u.uFlash.value.set(tmpC.r, tmpC.g, tmpC.b, this.flashA); this.flashT = this.flashD = Math.max(.001, sec); }
  setSoak(k) { if (k === this.soak) return; this.soak = k; this.look(); }
  setEnrage(k) { if (k === this.enrage) return; this.enrage = k; this.look(); }
  look() { const s = this.soak, e = this.enrage * (1 - s * .6), t = this.u.uTint.value; if (s >= e) t.set(.62, 1.7, 1.25, s * .6); else t.set(1.7, .6, .95, e * .5); this.u.uRimColor.value.copy(WARM).lerp(HOT, this.enrage).lerp(TONIC, s * .85); }
  dissolve(k) { this.dis = clamp(k, 0, 1); this.u.uDissolve.value = this.dis; const on = this.dis < .04; if (this.outline) this.outline.visible = on; this.mesh.visible = this.dis < .995; this.mesh.castShadow = !this.low && this.dis < .5; if (this.blob) this.blob.visible = this.dis < .5; if (this.dis > 0) this.pudSize(); }
  dispose() { this.root.removeFromParent(); this.pool.push(this); }
  pudSize() { const p = this.P[I.PUD] * (1 - this.dis * this.dis), v = p > .02; this.pud.visible = v; if (v) this.pud.scale.setScalar(p * this.T.r * 1.3); }

  update(dt, speed = 0, dir = 0) {
    const T = this.T, H = T.h, P = this.P, Q = this.Q, R = this.R, b = this.bones, rest = this.rest; this.time += dt; const t = this.time; if (this.A.U.uTime.value < performance.now() / 1000) this.A.U.uTime.value = this.A.pud.uniforms.uT.value = performance.now() / 1000 % 1000;
    if (this.name === 'none') Q.fill(0); else sample(COMPILED[this.type][this.name], this.k, Q);
    if (this.blend < 1) { this.blend = Math.min(1, this.blend + dt / .1); const w = ease.s(this.blend); for (let i = 0; i < NC; i++) P[i] = this.F[i] + (Q[i] - this.F[i]) * w; } else P.set(Q);
    const dying = this.name === 'die', stunned = this.name === 'stun', buried = P[I.GY] < -.02, calm = this.name === 'none';
    // movement, smoothed. During a ram the AI moves the root itself, so read the real speed as well
    const root = this.root, q = root.quaternion, yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)), cs = Math.cos(yaw), sn = Math.sin(yaw), px = root.position.x, pz = root.position.z;
    let gx = Math.sin(dir) * speed, gz = Math.cos(dir) * speed; if (dt > 1e-5 && this.name === 'charge' && this.planted) { const dx = (px - this.rx) / dt, dz = (pz - this.rz) / dt; if (dx * dx + dz * dz < 1600) { gx = dx * cs - dz * sn; gz = dx * sn + dz * cs; } }
    const a = Math.min(1, dt * 12); this.vx += (gx - this.vx) * a; this.vz += (gz - this.vz) * a;
    const v = Math.hypot(this.vx, this.vz), freq = v < .12 ? 0 : clamp(v / (4 * T.stride), T.hop ? 1.7 : .9, T.hop ? 3 : 5.4), mv = clamp(v / (1 + H * .35), 0, 1); this.phase = (this.phase + dt * freq) % 1; const ph = this.phase * Math.PI * 2;
    // springs: driven by acceleration of the body, in units of height
    const hopT = T.hop && freq ? clamp(this.phase / .62, 0, 1) : 0, hopY = T.hop ? Math.sin(hopT * Math.PI) * T.hop * mv : 0, bob = (Math.abs(Math.sin(ph)) - .5) * T.bob * mv, by = P[I.BY] + P[I.GY] + bob + hopY;
    if (dt > 0) { const n = Math.min(4, Math.ceil(dt / .012)), h = Math.min(dt, .05) / n, vy = clamp((by - this.lastBY) / dt, -6, 6), vz = clamp((P[I.BZ] - this.lastBZ) / dt + this.vz / H * .5, -6, 6), vx = clamp(this.vx / H * .5, -6, 6), yv = clamp(Math.atan2(Math.sin(yaw - this.lastYaw), Math.cos(yaw - this.lastYaw)) / dt, -6, 6); this.lastBY = by; this.lastBZ = P[I.BZ]; this.lastYaw = yaw; for (let i = 0; i < n; i++) { this.sx.step(-vz * .09, h); this.sz.step(vx * .09 + yv * .02, h); this.sy.step(clamp(vy * .07, -.3, .3), h); this.dx.step(-vz * .13 - vy * .07, h); this.dz.step(vx * .13 + yv * .05, h); } }
    const soft = T.soft, jx = clamp(this.sx.x, -.35, .35) * soft, jz = clamp(this.sz.x, -.35, .35) * soft, jy = clamp(this.sy.x, -.22, .22) * soft, wx = clamp(this.dx.x, -.7, .7) * soft, wz = clamp(this.dz.x, -.7, .7) * soft;
    // whole rig: sink, melt
    const sh = P[I.SHAKE] * T.tremble, shx = sh ? Math.sin(t * 71) * .011 * sh * H : 0, shz = sh ? Math.cos(t * 83) * .009 * sh * H : 0, melt = clamp(P[I.MELT], 0, 1);
    this.rigGroup.position.y = P[I.GY] * H; this.rigGroup.scale.set(1 + melt * .42, 1 - melt * .93, 1 + melt * .42);
    // hips
    const body = b[0], br = Math.sin(t * 2.2), idle = 1 - mv, lean = clamp(this.vz * .035, -.16, .22) * (T.lean || 1), strut = Math.sin(ph) * T.waddle * mv * (T.hop ? 0 : 1);
    body.position.set(R.body[0] + P[I.BX] * H + shx + strut * .28 * H * .5 + (stunned ? Math.sin(t * 5) * .03 * H : 0), R.body[1] + (P[I.BY] + br * .006 * idle + bob + hopY) * H, R.body[2] + P[I.BZ] * H + shz);
    eul.set(P[I.PITCH] + lean + (stunned ? Math.sin(t * 4.1) * .06 : 0), P[I.YAW] + Math.sin(ph) * .09 * mv * (T.hop ? 0 : 1), P[I.ROLL] + strut - clamp(this.vx * .03, -.15, .15) + (stunned ? Math.cos(t * 5) * .08 : 0), 'YXZ'); body.quaternion.setFromEuler(eul); qBody.copy(body.quaternion);
    const hopSq = T.hop && freq ? (this.phase < .62 ? Math.sin(hopT * Math.PI) * .09 : -Math.sin((this.phase - .62) / .38 * Math.PI) * .15) * mv : 0, sq = clamp(P[I.SQ] + jy + br * .018 * idle + hopSq, -.5, .5); body.scale.set(1 - sq * .5, 1 + sq, 1 - sq * .5);
    // chest, head, jaw
    const chest = b[B.chest]; eul.set(P[I.CP] + jx * .5 + br * .02 * idle, P[I.CY] - Math.sin(ph) * .16 * mv * (T.hop ? 0 : 1) + (calm ? Math.sin(t * .9) * .05 * idle : 0), P[I.CR] + jz * .5 - strut * .6, 'YXZ'); chest.quaternion.setFromEuler(eul); qChest.copy(qBody).multiply(chest.quaternion);
    const sw = P[I.SWELL]; if (T.hop) chest.scale.setScalar(1 + sw * .23); // stinkpuff inflates as a whole
    eul.set(P[I.HP] - lean * .6 + jx * .8 + (calm ? Math.sin(t * 1.6) * .03 : 0), P[I.HY] + (calm ? Math.sin(t * .7) * .12 * idle : 0) + (stunned ? Math.sin(t * 5 + 1) * .2 : 0), jz * .8 + (stunned ? Math.sin(t * 5) * .2 : Math.sin(t * 1.1) * .03) + strut * .5, 'YXZ'); b[B.head].quaternion.setFromEuler(eul);
    eul.set(P[I.JAW] * (T.jaw || .42) + (calm ? Math.max(0, Math.sin(t * 1.3)) * .05 : 0) + Math.abs(jy) * .8, 0, 0); b[B.jaw].quaternion.setFromEuler(eul);
    // dangling parts
    eul.set(wx * .9 * (T.crown || 1) + Math.sin(t * 2.1) * .04, 0, wz * .9 * (T.crown || 1) + Math.sin(t * 1.7) * .05, 'YXZ'); b[B.crown].quaternion.setFromEuler(eul); eul.set(wx * .35, 0, wz * .35, 'YXZ'); b[B.back].quaternion.setFromEuler(eul); eul.set(wx * .8, Math.sin(ph) * .35 * mv + Math.sin(t * 2.6) * .1 - wz, 0, 'YXZ'); b[B.tail].quaternion.setFromEuler(eul);
    const be = 1 + (T.hop ? 0 : sw * (T.swell || .3)) + br * .015 - jy * .5; b[B.belly].scale.set(be, 1 + (be - 1) * .8, be);
    // arms
    const run = this.name === 'charge' ? mv : 0;
    for (let j = 0; j < 2; j++) {
      const M = this.arms[j], c = j ? I.LU : I.RU, s = M.s, sw2 = Math.sin(ph + (j ? 0 : Math.PI)) * T.sway * mv * (T.hop ? .3 : 1);
      const up = P[c] + T.armR[0] + sw2 + Math.sin(t * 1.8 + j * 2) * .04 - wx * .25 + run * Math.sin(ph + j * Math.PI) * .3, out = P[c + 1] + T.armR[1] + Math.sin(t * 1.5 + j) * .04 + Math.max(0, -jy) * .6 + (T.hop ? hopY * 1.6 : 0), sweep = P[c + 2], el = P[c + 3] + T.armR[2] + Math.max(0, sw2) * .5 - wx * .3;
      eul.set(-up, -s * sweep, s * out, 'YXZ'); q2.setFromEuler(eul).multiply(M.hang); eul.set(-el, 0, wz * .3, 'YXZ'); q3.setFromEuler(eul).multiply(M.hang).premultiply(M.hangI); eul.set(wx * .5 - P[c + 3] * .15, 0, wz * .5 + s * Math.sin(t * 1.8 + j * 2 - .8) * .06, 'YXZ'); qa.setFromEuler(eul).multiply(M.hang).premultiply(M.hangI);
      if (!buried && !dying) { // knuckles meet the sand instead of sinking into it
        v1.copy(M.T).applyQuaternion(qa).add(M.H).applyQuaternion(q3).add(M.E).applyQuaternion(q2); const reach = Math.hypot(v1.y, v1.z); v2.copy(M.S).add(v1).applyQuaternion(chest.quaternion).add(rest[B.chest]); v2.y *= body.scale.y; v2.applyQuaternion(qBody); const under = H * (T.clear || .06) - (body.position.y + v2.y + P[I.GY] * H);
        if (under > 0 && reach > .01) { qb.setFromAxisAngle(XAX, -Math.asin(clamp(under / reach, 0, .95)) * 1.05); q2.premultiply(qb); }
      }
      b[M.o].quaternion.copy(q2); b[M.o + 1].quaternion.copy(q3); b[M.o + 2].quaternion.copy(qa);
    }
    this.feet(dt, v, freq, P, dying || buried || P[I.TUCK] > .01 || P[I.GY] > .02, yaw, cs, sn, px, pz, hopY);
    // look
    const pulse = .5 + .5 * Math.sin(t * 9), en = this.enrage; if (this.A.emissiveMap) this.mat.emissiveIntensity = T.glow * Math.max(0, 1 + P[I.GLOW] * .55 + en * (.5 + pulse * .6) + Math.sin(t * 2.6) * .14);
    else { this.mat.emissive.set(T.accent).multiplyScalar(Math.max(0, P[I.GLOW]) * .1); }
    this.u.uRim.value = T.rim + en * (1.2 + pulse) + this.soak * (.9 + .25 * Math.sin(t * 4)); if (this.flashT > 0) { this.flashT -= dt; this.u.uFlash.value.w = this.flashT > 0 ? this.flashA * Math.min(1, this.flashT / this.flashD * 1.6) : 0; }
    this.pudSize();
  }

  feet(dt, v, freq, P, free, yaw, cs, sn, px, pz, hopY) {
    const T = this.T, sc = this.root.scale.x || 1, wvx = this.vx * cs + this.vz * sn, wvz = -this.vx * sn + this.vz * cs, spread = 1 + P[I.SPREAD], duty = T.hop ? .62 : .5, swingT = freq ? duty / freq : .2, stance = freq ? (1 - duty) / freq : 0, reachMax = T.stride * 1.5;
    if (!this.planted || Math.abs(px - this.rx) + Math.abs(pz - this.rz) > 1.6) { for (const L of this.legs) { const x = L.home.x * spread * sc, z = L.home.z * sc; L.wx = px + x * cs + z * sn; L.wz = pz - x * sn + z * cs; L.t = -1; L.y = 0; L.toe = 0; } this.planted = true; } this.rx = px; this.rz = pz;
    if (freq) for (const L of this.legs) { const p = (this.phase + L.off) % 1, sw = p < duty; if (sw && !L.swing) this.lift(L, swingT * .96); L.swing = sw; } else { let busy = false; for (const L of this.legs) { L.swing = false; if (L.t >= 0) busy = true; }
      if (!busy && dt > 0) { let best = null, bd = T.stride * .3; for (const L of this.legs) { const x = L.home.x * spread * sc, z = L.home.z * sc, d = Math.hypot(px + x * cs + z * sn - L.wx, pz - x * sn + z * cs - L.wz); if (d > bd) { bd = d; best = L; } } if (best) this.lift(best, .2); } }
    const body = this.bones[0], gy = this.rigGroup.position.y, tuck = P[I.TUCK], H = T.h; qBodyI.copy(qBody).invert();
    for (const L of this.legs) {
      const hx = L.home.x * spread * sc, hz = L.home.z * sc, bx = px + hx * cs + hz * sn, bz = pz - hx * sn + hz * cs;
      if (L.t >= 0) { L.t += dt / L.dur; const e = Math.min(1, L.t), lead = freq ? (1 - e) * L.dur + stance * .5 : 0; let ox = wvx * lead, oz = wvz * lead; const m = Math.hypot(ox, oz), mx = reachMax + v * (1 - e) * L.dur; if (m > mx) { ox *= mx / m; oz *= mx / m; }
        const s = e * e * (3 - 2 * e); L.wx = L.sx + (bx + ox - L.sx) * s; L.wz = L.sz + (bz + oz - L.sz) * s; L.y = Math.sin(Math.PI * Math.pow(e, .8)) * T.lift * (freq ? 1 : .6); L.toe = Math.sin(e * Math.PI * 2) * -.45 * clamp(v, 0, 1); if (e >= 1) { L.t = -1; L.y = 0; L.toe = 0; } }
      let x = (L.wx - px) / sc, z = (L.wz - pz) / sc; const m = Math.hypot(x * cs - z * sn - hx / sc, x * sn + z * cs - hz / sc), far = reachMax * 1.15; v1.set(x * cs - z * sn, L.y + hopY * H * .8, x * sn + z * cs); if (m > far) { const f = far / m; v1.x = hx / sc + (v1.x - hx / sc) * f; v1.z = hz / sc + (v1.z - hz / sc) * f; }
      if (free) { v1.x = L.home.x * spread; v1.z = L.home.z; v1.y = 0; L.wx = bx; L.wz = bz; L.t = -1; } else v1.y -= gy;
      v1.y += L.ank + tuck * R_UP * H;
      // hip follows the body, then two-bone IK that stretches and squashes like goo
      const bone = this.bones[L.o]; v4.copy(L.hip).multiply(body.scale).applyQuaternion(qBody).add(body.position); bone.position.copy(v4); const d = v2.copy(v1).sub(v4), D0 = d.length() || 1e-4, full = L.a + L.c; d.divideScalar(D0);
      const st = clamp(D0 > full * .985 ? D0 / (full * .985) : D0 < full * .8 ? D0 / (full * .8) : 1, .35, 2.2), la = L.a * st, lc = L.c * st, D = clamp(D0, Math.abs(la - lc) + .002, (la + lc) * .999);
      const n = v3.set(L.home.x * .35, 0, 1).applyQuaternion(qBody); n.addScaledVector(d, -n.dot(d)).normalize(); const ca = clamp((la * la + D * D - lc * lc) / (2 * la * D), -1, 1), sa = Math.sqrt(1 - ca * ca); v4.copy(d).multiplyScalar(ca).addScaledVector(n, sa); q2.setFromUnitVectors(L.u, v4); bone.quaternion.copy(q2);
      d.multiplyScalar(D).addScaledVector(v4, -la).normalize(); q3.setFromUnitVectors(L.l, d); const shin = this.bones[L.o + 1], foot = this.bones[L.o + 2]; shin.position.copy(L.A).multiplyScalar(st); shin.quaternion.copy(q2).invert().multiply(q3); foot.position.copy(L.C).multiplyScalar(st);
      eul.set(L.toe + tuck * .5, P[I.YAW] * .2, 0, 'YXZ'); foot.quaternion.copy(q3).invert().multiply(qa.setFromEuler(eul));
    }
  }
  lift(L, dur) { L.t = 0; L.dur = dur; L.sx = L.wx; L.sz = L.wz; }
}
const XAX = V(1, 0, 0), R_UP = .12;

// ---------------------------------------------------------------- loading
export async function loadSludge(ctx) {
  const base = new URL('../assets/sludge/', import.meta.url).href, low = ctx.quality === 'low', assets = {}, pools = {};
  let rigs = {}; try { const r = await fetch(base + 'rigs.json'); if (r.ok) rigs = await r.json(); else console.warn('sludge rigs.json missing, using stand-ins'); } catch (e) { console.warn('sludge rigs', e); }
  await Promise.all(Object.keys(TYPES).map(async type => {
    const T = TYPES[type]; let A; if (rigs[type]) try {
      const g = await ctx.gltf.loadAsync(base + rigs[type].file); let m; g.scene.traverse(o => { if (o.isMesh) m ||= o; }); const geo = m.geometry, map = m.skeleton?.bones.map(o => B[o.name]);
      if (map) { const si = geo.attributes.skinIndex, out = new Uint8Array(si.count * 4); for (let i = 0; i < si.count; i++) for (let j = 0; j < 4; j++) out[i * 4 + j] = map[si.getComponent(i, j)] ?? 0; geo.setAttribute('skinIndex', new THREE.BufferAttribute(out, 4)); }
      if (!geo.attributes._goo) geo.setAttribute('_goo', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(1), 1));
      A = { rig: rigs[type].joints, geometry: geo, map: m.material.map, emissiveMap: m.material.emissiveMap }; if (A.map) A.map.anisotropy = 4;
    } catch (e) { console.warn('sludge asset', type, e); }
    A ||= standIn(type); A.inverses = BONES.map(n => new THREE.Matrix4().makeTranslation(-A.rig[n][0], -A.rig[n][1], -A.rig[n][2])); A.identity = new THREE.Matrix4(); A.sphere = new THREE.Sphere(V(0, T.h * .5, 0), T.h * 1.9);
    A.U = { uTime: { value: 0 }, uWob: { value: T.wob }, uWF: { value: T.wf } }; A.outline = outlineMaterial(T.outline, A.U); A.pud = puddle(T.accent);
    if (ctx.renderer) { if (A.map) ctx.renderer.initTexture(A.map); if (A.emissiveMap) ctx.renderer.initTexture(A.emissiveMap); }
    assets[type] = A; pools[type] = [];
  }));
  return {
    types: Object.keys(TYPES), impact: IMPACT, info: type => ({ radius: TYPES[type].r, height: TYPES[type].h, triangles: (assets[type].geometry.index?.count ?? assets[type].geometry.attributes.position.count) / 3 }),
    /** dispose() returns a monster to its pool; create() reuses it. */
    create(type) { const p = pools[type]; if (!p) throw Error('unknown sludge ' + type); const c = p.pop(); if (c) { c.root.scale.setScalar(1); c.root.rotation.set(0, 0, 0); return c.reset(); } const n = new Sludge(type, assets[type], low, ctx); n.pool = p; return n; },
  };
}
