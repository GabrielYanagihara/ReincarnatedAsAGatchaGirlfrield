// Fire ants, the third enemy set: same public interface as crabs.js. One skinned draw per ant (plus a shared-material outline).
// Walkers: 26 fixed bones, six legs on 2-bone IK with feet planted in WORLD space, sprung antennae and abdomen. The queen walks on four and
// carries her front pair as scythes. The anthill has its own 9-bone sand rig. AI lives elsewhere; it moves root and calls pose()/update().
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMaterial } from './toon.js';

// ---------------------------------------------------------------- bone layout (fixed; art/ants/build/model.py writes these indices)
const B = { body: 0, leg: 1 /* a,b x 6: L front, R front, L mid, R mid, L rear, R rear */, head: 13, mandR: 14, mandL: 15, antR: 16 /* a,b */, antL: 18, gas: 20, tail: 21, wing: 22 /* fore R, fore L, hind R, hind L */ }, NB = 26;
const M = { base: 0, mid: 1, top: 2, browR: 3, browL: 4, jaw: 5, eyeR: 6, eyeL: 7, peek: 8 }, MB = 9, MPAR = [-1, 0, 1, 1, 1, 1, 1, 1, 2];
const GROUP = [0, 1, 1, 0, 0, 1]; // alternating tripods; creature right = -X

// ---------------------------------------------------------------- types. h: height in metres, r: gameplay radius, back: body height when lying on its back (x h)
const TYPES = {
  fireant: { h: .8, r: .5, lift: .13, stride: .175, rim: .3, outline: .008, tremble: 1, lag: 1.2, glow: 1, back: .335, bob: .045, color: 0xf2481c },
  cinderant: { h: 1.3, r: .65, lift: .17, stride: .28, rim: .35, outline: .0095, tremble: .8, lag: .8, glow: 1.1, back: .3, bob: .035, color: 0xd8421c },
  soldierant: { h: 1.9, r: 1.2, lift: .26, stride: .42, rim: .3, outline: .014, tremble: .6, lag: .6, glow: 1, back: .335, bob: .035, big: true, color: 0xb8301a },
  anthill: { h: 1.9, r: 1.3, rim: .2, outline: .014, tremble: .8, glow: 1.2, big: true, mound: true, color: 0xd9a860 },
  antqueen: { h: 3.6, r: 2.1, lift: .5, stride: .72, rim: .35, outline: .022, tremble: .5, lag: .5, glow: 1.3, back: .3, bob: .02, big: true, arms: 1, color: 0x9c2018 },
};

// ---------------------------------------------------------------- pose channels
const CH = ['GY', 'BX', 'BY', 'BZ', 'PITCH', 'YAW', 'ROLL', 'SQ', 'HP', 'HY', 'HR', 'HZ', 'MO', 'AN', 'AS', 'GP', 'GC', 'GS', 'FR', 'FL', 'RX', 'RY', 'RZ', 'LX', 'LY', 'LZ', 'WG', 'SPREAD', 'CURL', 'SHAKE', 'GLOW', 'BROW', 'PEEK', 'LOOSE'];
const I = Object.fromEntries(CH.map((c, i) => [c, i])), NC = CH.length;
// GY whole ant up (x height, <0 under the sand) | BX BY BZ body offset (x height) | PITCH + nose down, YAW + to its left, ROLL | SQ + tall, - squashed
// HP head nod (+ down), HY turn, HR tilt, HZ thrust (x height) | MO mandibles open | AN antennae back(+)/forward(-), AS apart | GP abdomen raise, GC curl of its tip, GS swell
// FR FL front foot leaves the ground (0..1; on the queen they rest at 1 and -1 plants them), then R/L X outward, Y up, Z forward offsets of the raised foot (x height)
// WG wings open | SPREAD feet outward | CURL legs folded | SHAKE | GLOW emissive boost | anthill only: BROW + angry, - surprised; PEEK ant in the vent; LOOSE crumble
// key syntax "k:value", suffix: none = smooth, ! = snap (accelerate in), ~ = settle with overshoot, - = linear
const ease = { s: t => t * t * (3 - 2 * t), '!': t => t * t * t, '~': t => { const c = 1.9, u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; }, '-': t => t };
function curve(o) { const out = []; for (const c in o) { const ks = [], vs = [], es = []; for (const w of o[c].trim().split(/\s+/)) { const m = /^([\d.]+):(-?[\d.]+)([!~-]?)$/.exec(w); if (!m || !(c in I)) throw Error('pose key ' + c + ' ' + w); ks.push(+m[1]); vs.push(+m[2]); es.push(ease[m[3] || 's']); } out.push({ i: I[c], ks, vs, es }); } return out; }
const both = (f, x, y, z) => ({ FR: f, FL: f, RX: x, LX: x, RY: y, LY: y, RZ: z, LZ: z });
const NAMES = ['windup', 'strike', 'spit', 'charge', 'slam', 'burrow', 'emerge', 'stun', 'die', 'spawn'];

const COMMON = {
  windup: { BY: '0:0 .12:.03 .45:-.07~ 1:-.08', BZ: '0:0 .1:.03 .45:-.15 1:-.19', PITCH: '0:0 .12:.06 .45:-.2~ 1:-.24', HP: '0:0 .12:.1 .45:-.22~ 1:-.28', MO: '0:0 .1:-.1 .4:1~ 1:1.15', AN: '0:0 .4:.55~ 1:.65', AS: '0:0 .4:.3 1:.35', GP: '0:0 .12:-.1 .45:.22~ 1:.28', GC: '0:0 .45:.12 1:.16', SHAKE: '0:0 .45:.1 1:.6', GLOW: '0:0 1:1.2' },
  strike: { BY: '0:-.08 .12:.1 .21:-.05! .36:-.08 .6:-.02 1:0', BZ: '0:-.19 .21:.34! .36:.28 .62:.14 1:0', PITCH: '0:-.24 .12:-.1 .21:.16! .4:.1 1:0', HP: '0:-.28 .14:-.4 .21:.22! .38:.3 .5:.12 1:0', HZ: '0:0 .21:.06! .5:0 1:0', MO: '0:1.15 .17:1.25 .22:-.15! .34:.1 .42:-.1 1:0', AN: '0:.65 .21:-.35! .45:-.1 1:0', AS: '0:.35 1:0', GP: '0:.28 .21:-.12! .4:.12 1:0', GC: '0:.16 .21:-.1! .5:.1 1:0', SQ: '0:0 .18:.1 .3:-.08 .5:0 1:0', GLOW: '0:1.2 .3:.8 1:0', ...both('0:0 .06:.0 .13:.9 .21:0! 1:0', '0:0 1:0', '0:0 .13:.05 .21:0 1:0', '0:0 .13:.12 .21:0 1:0') },
  spit: { BY: '0:0 .22:.03 .32:.04 .43:-.07! .62:-.02 1:0', BZ: '0:0 .3:-.14 .43:.12! .6:.03 1:0', PITCH: '0:0 .3:-.2~ .36:-.2 .43:.12! .6:.05 1:0', HP: '0:0 .3:-.42~ .36:-.42 .43:.12! .6:.05 1:0', HZ: '0:0 .3:-.03 .43:.06! .6:0 1:0', MO: '0:0 .3:.2 .36:.3 .43:1.2! .65:.7 1:0', AN: '0:0 .3:.5~ .43:-.3! .7:.1 1:0', GP: '0:0 .3:.45~ .43:-.1! .7:.05 1:0', GS: '0:0 .3:.22 .36:.24 .44:-.1! .7:.03 1:0', SHAKE: '0:0 .3:.5 .42:.8 .48:0 1:0', GLOW: '0:0 .36:2 .5:1 1:0' },
  // ram: digs in, then runs with the head down as a plough
  charge: { BY: '0:0 .1:.02 .2:-.1~ .85:-.08 1:0', BZ: '0:0 .16:-.15 .27:.1! .85:.06 1:0', PITCH: '0:0 .16:-.12 .27:.12~ .85:.1 1:0', HP: '0:0 .14:-.3 .27:.42! .85:.38 1:0', HZ: '0:0 .27:.03! .85:.03 1:0', MO: '0:0 .14:.8~ .27:.35 .85:.35 1:0', AN: '0:0 .2:.8 .85:.8 1:0', GP: '0:0 .27:.22 .85:.2 1:0', SHAKE: '0:0 .14:.9 .26:.3 .85:.4 1:0', GLOW: '0:0 .16:1.5 .85:1.2 1:0' },
  slam: { BY: '0:0 .1:-.07 .4:.16~ .5:.18 .58:-.1! .68:-.07 1:0', BZ: '0:0 .4:-.12 .5:-.12 .58:.14! 1:0', PITCH: '0:0 .1:.1 .4:-.62~ .5:-.68 .58:.12! .7:.08 1:0', HP: '0:0 .1:.15 .4:-.1 .5:-.2 .58:.38! .72:.25 1:0', MO: '0:0 .4:1~ .52:1.15 .59:-.1! .8:.1 1:0', AN: '0:0 .4:.3 .5:.3 .58:-.4! .8:.2 1:0', GP: '0:0 .1:-.05 .4:.55 .5:.6 .58:.05! 1:0', GC: '0:0 .4:.3 .58:-.1! 1:0', SQ: '0:0 .4:.06 .58:-.14! .7:.04 1:0', SHAKE: '0:0 .4:.1 .5:.5 .58:0 1:0', GLOW: '0:0 .45:1.6 .62:1.4 1:0', ...both('0:0 .1:0 .28:1 .5:1 .58:0! 1:0', '0:0 .4:.04 1:0', '0:0 .4:.06~ .5:.08 .58:0 1:0', '0:0 .4:.05 .58:0 1:0') },
  stun: { BY: '0:0 .06:.04 .14:-.12~ .9:-.12 1:0', PITCH: '0:0 .14:.08 .9:.08 1:0', HP: '0:0 .06:-.3 .16:.3~ .9:.3 1:0', HR: '0:0 .16:.18 .9:.18 1:0', MO: '0:0 .06:1 .16:.6 .9:.6 1:0', AN: '0:0 .14:-.55~ .9:-.55 1:0', AS: '0:0 .14:.45 .9:.45 1:0', GP: '0:0 .06:.2 .16:-.3~ .9:-.3 1:0', GC: '0:0 .16:-.15 .9:-.15 1:0', SPREAD: '0:0 .14:.2 .9:.2 1:0', WG: '0:0 .14:-.5 .9:-.5 1:0', GLOW: '0:0 .14:-.7 .9:-.7 1:0' },
  die: { GY: '0:0 .24:.42 .5:.0! .58:.05 .66:0 1:0', ROLL: '0:0 .1:-.12 .5:3.14 .58:3.02 .68:3.2 .8:3.14 1:3.14', PITCH: '0:0 .12:-.25 .5:.05 1:0', SQ: '0:0 .1:-.12 .24:.12 .5:0 .55:-.16 .7:0 1:0', HP: '0:0 .12:-.4 .5:-.2 .7:-.3 1:-.3', MO: '0:0 .12:1 .6:.8 .9:.2 1:.2', AN: '0:0 .2:-.4 .7:.5~ 1:.6', AS: '0:0 .5:.3 1:.4', GP: '0:0 .2:.3 .5:-.45 .7:-.35 1:-.35', GC: '0:0 .5:-.3 1:-.3', CURL: '0:0 .2:.35 .55:.3 .85:1 1:1', GLOW: '0:0 .1:2 .5:-.5 .8:-1.2 1:-1.2' },
  burrow: { GY: '0:0 .12:.05 .3:-.14 .45:-.3 .6:-.6 1:-1.45!', SHAKE: '0:0 .15:.5 .3:1 1:1', YAW: '0:0 .3:.18 .42:-.18 .54:.18 .66:-.18 .8:.1 1:0', PITCH: '0:0 .12:-.14 .35:.2 1:.2', HP: '0:0 .2:.3 1:.35', MO: '0:0 .15:1 .25:0 .35:1 .45:0 .55:1 .65:0 1:0', AN: '0:0 .2:.7 1:.8', SPREAD: '0:0 .3:.2 1:-.3', GP: '0:0 .3:.3 1:.5', WG: '0:0 .3:-.4 1:-.6', ...both('0:0 .1:.6 .2:0 .3:.6 .4:0 .5:.6 .6:.3 1:.3', '0:0 1:0', '0:0 1:0', '0:0 1:0') },
  emerge: { GY: '0:-1.45 .18:-1 .3:-1.02 .5:.24! .7:0! .8:.03 .9:0 1:0', SQ: '0:0 .3:-.05 .48:.18 .71:-.14 .85:.05 1:0', SHAKE: '0:.4 .28:1 .48:0 1:0', PITCH: '0:.1 .3:-.3 .5:-.4 .71:.08 1:0', HP: '0:.2 .4:-.35 .55:-.3 .72:.2 1:0', MO: '0:0 .4:1~ .6:1.1 .73:-.1! 1:0', AN: '0:.7 .5:.5 .72:-.4 1:0', GP: '0:-.2 .5:-.2 .72:.35~ 1:0', CURL: '0:.3 .45:.65 .7:0 1:0', WG: '0:-.6 .4:-.4 .55:1 .75:1 1:0', GLOW: '0:1 .5:2 1:0' },
};
COMMON.spawn = { ...COMMON.emerge, GY: '0:-1.4 .1:-1 .2:-1.02 .5:.26! .7:0! .8:.03 .9:0 1:0' };

const POSES = { fireant: {}, cinderant: {}, soldierant: {}, antqueen: {}, anthill: {} };
POSES.fireant.strike = { ...COMMON.strike, BY: '0:-.08 .12:.2 .21:.0! .36:-.08 .6:-.02 1:0', BZ: '0:-.19 .21:.4! .36:.32 .62:.14 1:0' };
// the lantern cocks back, then whips over the head: the tip points at the hero at .43
POSES.cinderant.windup = { ...COMMON.windup, GP: '0:0 .12:.08 .45:-.4~ 1:-.48', GC: '0:0 .45:-.15 1:-.2', GS: '0:0 1:.16', GLOW: '0:0 1:2' };
POSES.cinderant.strike = { ...COMMON.strike, GP: '0:-.48 .21:.2! .4:.08 1:0', GC: '0:-.2 .3:.1 1:0', GS: '0:.16 .3:0 1:0' };
POSES.cinderant.spit = { BY: '0:0 .22:-.03 .32:-.05 .43:.05! .58:-.04 1:0', BZ: '0:0 .3:.05 .43:-.1! .6:-.03 1:0', PITCH: '0:0 .3:-.12~ .36:-.12 .43:.2! .6:.08 1:0', HP: '0:0 .3:.05 .43:.34! .6:.2 1:0', HZ: '0:0 .43:-.035! .7:0 1:0', MO: '0:0 .3:.3 .43:1! .65:.4 1:0', AN: '0:0 .3:.5 .43:.9 .7:.3 1:0', AS: '0:0 .3:.3 .7:.3 1:0', GP: '0:0 .28:-.55~ .35:-.6 .43:.06! .5:.04 .7:.02 1:0', GC: '0:0 .28:-.25 .35:-.25 .43:-.02! .6:0 1:0', GS: '0:0 .3:.2~ .37:.24 .44:-.16! .56:.05 .7:0 1:0', SHAKE: '0:0 .3:.5 .4:.9 .46:0 1:0', GLOW: '0:0 .38:3 .5:.6 1:0', SPREAD: '0:0 .3:.1 .7:.1 1:0' };
POSES.soldierant = {
  charge: { ...COMMON.charge, HP: '0:0 .14:-.35 .27:.2! .85:.17 1:0', MO: '0:0 .14:1.1~ .27:.2 .85:.2 1:0' },
};
// ---- the Fire Queen: front legs are scythes held up beside the head
POSES.antqueen = {
  windup: { BY: '0:0 .1:.02 .45:-.04 1:-.05', BZ: '0:0 .5:-.05 1:-.07', PITCH: '0:0 .45:-.08 1:-.1', YAW: '0:0 .1:.06 .5:-.4~ 1:-.48', ROLL: '0:0 .5:.05 1:.07', HP: '0:0 .45:-.1 1:-.14', HY: '0:0 .5:.25 1:.3', MO: '0:0 .4:1~ 1:1.2', AN: '0:0 .4:.4 1:.5', GP: '0:0 .5:.15 1:.2', FR: '0:0 1:0', RX: '0:0 .1:-.03 .5:.34~ 1:.4', RY: '0:0 .5:.2 1:.25', RZ: '0:0 .5:-.08 1:-.12', LX: '0:0 .5:.02 1:.02', LY: '0:0 .5:.04 1:.05', WG: '0:0 .5:.6~ 1:.8', GLOW: '0:0 1:1.6', SHAKE: '0:0 .5:.1 1:.5' },
  strike: { BY: '0:-.05 .21:-.09! .5:-.06 1:0', BZ: '0:-.07 .2:.12! .5:.07 1:0', PITCH: '0:-.1 .2:.14! .45:.1 1:0', YAW: '0:-.48 .27:.5! .4:.58 .62:.42 1:0', ROLL: '0:.07 .27:-.06! 1:0', HP: '0:-.14 .2:.14! .5:.08 1:0', HY: '0:.3 .27:-.2! 1:0', MO: '0:1.2 .18:1.25 .27:0! .6:.1 1:0', AN: '0:.5 .22:-.3! 1:0', GP: '0:.2 .25:0! 1:0', RX: '0:.4 .14:.42 .28:-.18! .45:-.2 .7:-.04 1:0', RY: '0:.25 .16:-.2! .3:-.3 .5:-.26 .75:-.05 1:0', RZ: '0:-.12 .2:.22! .32:.2 .6:.1 1:0', LX: '0:.02 .3:.1 1:0', LY: '0:.05 .3:0 1:0', WG: '0:.8 .3:1.1 .6:.5 1:0', GLOW: '0:1.6 .3:1.6 1:0' },
  slam: { ...COMMON.slam, BY: '0:0 .1:-.05 .4:.1~ .5:.12 .58:-.09! .68:-.07 1:0', BZ: '0:0 .4:-.1 .5:-.1 .58:.1! 1:0', PITCH: '0:0 .1:.08 .4:-.4~ .5:-.45 .58:.16! .7:.12 1:0', GP: '0:0 .4:.3 .5:.34 .58:.04! 1:0', GC: '0:0 .4:.12 .58:-.05! 1:0', ...both('0:0 .5:0 .58:-1! .74:-1 .92:0 1:0', '0:0 .4:.06 .58:0 1:0', '0:0 .4:.16~ .5:.2 .58:0 1:0', '0:0 .4:-.02 .58:.05! .75:.04 1:0'), WG: '0:0 .35:1.1~ .5:1.2 .6:.2! 1:0' },
  spit: { ...COMMON.spit, BY: '0:0 .3:.05~ .36:.05 .44:-.05! 1:0', PITCH: '0:0 .3:-.24~ .37:-.24 .43:.12! .7:.08 1:0', HP: '0:0 .3:-.25~ .37:-.25 .43:.14! .7:.08 1:0', GP: '0:0 .3:.25 .43:.05! 1:0', ...both('0:0 1:0', '0:0 .3:.12 .43:.16 1:0', '0:0 .3:.06 .43:-.04! 1:0', '0:0 .3:-.08 .43:-.05 1:0'), WG: '0:0 .3:.9~ .6:.9 1:0', GLOW: '0:0 .36:2.6 .5:1.4 1:0' },
  charge: { ...COMMON.charge, HP: '0:0 .14:-.2 .27:.3! .85:.26 1:0', PITCH: '0:0 .16:-.12 .27:.2~ .85:.18 1:0', ...both('0:0 1:0', '0:0 .25:.03 .85:.03 1:0', '0:0 .16:.08 .27:-.08! .85:-.08 1:0', '0:0 .16:-.1 .27:.08! .85:.08 1:0'), WG: '0:0 .27:-.3 .85:-.3 1:0' },
  stun: { ...COMMON.stun, BY: '0:0 .06:.02 .14:-.1~ .9:-.1 1:0', GP: '0:0 .06:.1 .16:-.1~ .9:-.1 1:0', ...both('0:0 .14:-1 .88:-1 1:0', '0:0 1:0', '0:0 1:0', '0:0 1:0') },
  // too big to flip: rears up, flares, then crashes onto her belly and the crown goes dark
  die: { BY: '0:0 .12:.08~ .3:.1 .5:-.15! .57:-.11 .64:-.15 1:-.15', PITCH: '0:0 .12:-.25~ .3:-.32 .5:.12! .6:.07 1:.09', ROLL: '0:0 .14:-.1 .26:.1 .36:-.06 .5:.1! 1:.12', SQ: '0:0 .3:.06 .5:-.1! .62:.03 1:0', HP: '0:0 .12:-.3 .3:-.35 .52:.34! .6:.24 .68:.32 1:.32', HR: '0:0 .3:-.1 .52:.2! 1:.22', MO: '0:0 .14:1.2 .4:1.2 .6:.6 1:.5', AN: '0:0 .3:.4 .54:-.7! 1:-.7', AS: '0:0 .54:.3 1:.3', GP: '0:0 .3:.3 .52:-.12! .6:-.06 1:-.1', SPREAD: '0:0 .4:0 .55:.35~ 1:.35', ...both('0:0 .4:0 .52:-1! 1:-1', '0:0 .3:.15 1:.1', '0:0 .3:.15 1:0', '0:0 1:0'), WG: '0:0 .12:1.2 .34:1.2 .55:-.6! 1:-.7', GLOW: '0:0 .2:2.5 .35:.2 .42:2 .5:.1 .55:1 .62:-1.2 1:-1.25', SHAKE: '0:0 .1:.6 .35:1 .5:.2 .6:0 1:0' },
};
// ---- anthill: everything is squash, stretch and brows
const MSPIT = { SQ: '0:0 .1:.04 .24:-.16~ .34:-.2 .43:.2! .54:-.1 .66:.05 .8:0 1:0', GS: '0:0 .24:.1 .36:.2 .43:-.05! .6:0 1:0', GC: '0:0 .3:-.12 .38:-.15 .43:.4! .56:.1 .7:0 1:0', MO: '0:0 .2:-.4 .38:-.5 .45:.9! .62:.6 .8:0 1:0', BROW: '0:0 .24:.7 .38:1 .44:-1! .65:-.7 1:0', PEEK: '0:0 .18:0 .32:.75~ .38:.7 .43:1.5! .44:0- 1:0', SHAKE: '0:0 .2:.5 .4:1.2 .46:.2 1:0', GLOW: '0:0 .4:2 .46:3 .7:.6 1:0', PITCH: '0:0 .3:-.06 .43:.05! 1:0' };
POSES.anthill = {
  windup: { SQ: '0:0 .4:-.14~ 1:-.18', GS: '0:0 1:.14', BROW: '0:0 .3:.8 1:1.1', MO: '0:0 1:-.4', SHAKE: '0:0 .4:.3 1:1', GLOW: '0:0 1:2', PITCH: '0:0 1:-.08' },
  strike: { SQ: '0:-.18 .21:.18! .36:-.12 .55:.04 1:0', GS: '0:.14 .3:0 1:0', BROW: '0:1.1 1:0', MO: '0:-.4 .21:1! .6:.4 1:0', PITCH: '0:-.08 .21:.22! .4:.1 1:0', GLOW: '0:2 1:0' },
  spit: MSPIT, charge: { SHAKE: '0:0 .2:1 .85:1 1:0', BROW: '0:0 .2:1 .85:1 1:0', SQ: '0:0 .27:-.1 .5:.06 .7:-.08 1:0', GLOW: '0:0 .27:1.5 1:0' },
  slam: { SQ: '0:0 .1:-.1 .45:.22~ .5:.24 .58:-.26! .7:.08 .84:-.03 1:0', BROW: '0:0 .4:1 .58:1.2 1:0', MO: '0:0 .5:-.3 .58:.8! 1:0', SHAKE: '0:0 .5:.6 .58:.4 .75:0 1:0', GLOW: '0:0 .5:1.5 1:0' },
  stun: { SQ: '0:0 .06:.08 .15:-.13~ .9:-.13 1:0', BROW: '0:0 .1:-1.1~ .9:-1.1 1:0', MO: '0:0 .12:.55 .9:.55 1:0', ROLL: '0:0 .15:.07 .9:.07 1:0', HP: '0:0 .1:1 .9:1 1:0', GLOW: '0:0 .14:-.6 .9:-.6 1:0', LOOSE: '0:0 .2:.12 .9:.12 1:0' },
  die: { SQ: '0:0 .1:.1 .22:-.05 .5:-.5! .6:-.45 1:-.72', LOOSE: '0:0 .1:.1 .5:.75! 1:1.1', GY: '0:0 .5:-.02 1:-.2', SHAKE: '0:0 .1:1.2 .45:1.4 .6:.5 1:.2', BROW: '0:0 .12:-1.2 .5:-1 1:-.6', MO: '0:0 .12:1 .5:.9 1:.2', GC: '0:0 .5:.4 1:.7', ROLL: '0:0 .15:.08 .3:-.08 .5:.05 1:.04', GLOW: '0:0 .15:3 .5:.5 .7:-1.2 1:-1.2' },
  burrow: { GY: '0:0 .2:.02 .4:-.2 .6:-.5 1:-1.2', SHAKE: '0:0 .15:1 1:1.2', SQ: '0:0 .2:-.1 1:-.05', BROW: '0:0 .2:.8 1:1', MO: '0:0 .3:-.4 1:-.4' },
  emerge: { GY: '0:-1.15 .15:-.95 .25:-.93 .5:.05! .62:0 1:0', SQ: '0:-.1 .25:-.1 .48:.22 .62:-.17 .74:.08 .86:-.03 1:0', SHAKE: '0:.6 .25:1.4 .5:.4 .7:0 1:0', BROW: '0:.6 .5:.5 .68:-.7 .84:1~ 1:0', MO: '0:-.4 .45:-.4 .56:.9~ .75:.5 1:0', GC: '0:0 .5:.3 .7:0 1:0', GLOW: '0:0 .5:2.4 1:0' },
};
POSES.anthill.spawn = POSES.anthill.emerge;
const COMPILED = {}; for (const t in TYPES) { COMPILED[t] = {}; for (const p of NAMES) COMPILED[t][p] = curve(POSES[t][p] || COMMON[p]); }
function sample(cs, k, out) { out.fill(0); for (let n = 0; n < cs.length; n++) { const c = cs[n], ks = c.ks, m = ks.length; if (k <= ks[0]) { out[c.i] = c.vs[0]; continue; } let j = 1; while (j < m && k > ks[j]) j++; if (j >= m) { out[c.i] = c.vs[m - 1]; continue; } const t = (k - ks[j - 1]) / (ks[j] - ks[j - 1]); out[c.i] = c.vs[j - 1] + (c.vs[j] - c.vs[j - 1]) * c.es[j](t); } }
/** Moment (k) at which each pose lands; identical to crabs.js. */
export const IMPACT = { strike: .21, spit: .43, slam: .58, emerge: .5, spawn: .5, charge: .27, die: .5 };

// ---------------------------------------------------------------- procedural stand-ins (only used when a GLB is missing)
const V = (x, y, z) => new THREE.Vector3(x, y, z), YUP = V(0, 1, 0);
const DEF = { // x height: head centre + radii, thorax radii, abdomen centre + radii
  fireant: { by: .4, hc: [0, .52, .36], hr: [.23, .2, .2], tr: [.12, .12, .19], gc: [0, .66, -.5], gr: [.2, .19, .28], leg: .52 },
  cinderant: { by: .42, hc: [0, .5, .3], hr: [.13, .13, .16], tr: [.09, .11, .17], gc: [0, .8, -.22], gr: [.2, .2, .22], leg: .42 },
  soldierant: { by: .44, hc: [0, .55, .42], hr: [.32, .24, .24], tr: [.18, .18, .24], gc: [0, .6, -.46], gr: [.18, .16, .24], leg: .5 },
  antqueen: { by: .46, hc: [0, .74, .26], hr: [.15, .15, .14], tr: [.12, .18, .15], gc: [0, .42, -.5], gr: [.24, .22, .4], leg: .46 },
};
function painter() {
  const parts = [], C = (g, c, b, m) => { g = g.index ? g.toNonIndexed() : g; if (m) g.applyMatrix4(m); const n = g.attributes.position.count, col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); c = new THREE.Color(c); for (let i = 0; i < n; i++) { c.toArray(col, i * 3); si[i * 4] = b; sw[i * 4] = 1; } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.deleteAttribute('uv'); parts.push(g); };
  return { parts, ball: (p, r, c, b) => C(new THREE.SphereGeometry(1, 16, 12), c, b, new THREE.Matrix4().compose(V(...p), new THREE.Quaternion(), V(...r))), limb: (a, b, r1, r2, c, bone) => { a = V(...a); b = V(...b); const d = b.clone().sub(a), l = d.length(); C(new THREE.CylinderGeometry(r2, r1, l, 7), c, bone, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), new THREE.Quaternion().setFromUnitVectors(YUP, d.normalize()), V(1, 1, 1))); } };
}
function standIn(type) {
  const T = TYPES[type], S = T.h, g = painter(), dark = 0x2c2426, hot = 0xffb52e, s = p => p.map(x => x * S);
  if (T.mound) {
    const rig = { mound: true, joints: [[0, 0, 0], s([0, .3, 0]), s([0, .75, 0]), s([-.17, .66, .33]), s([.17, .66, .33]), s([0, .33, .5]), s([-.17, .55, .36]), s([.17, .55, .36]), s([0, .8, 0])], muzzle: s([0, 1.04, 0]) };
    [[.7, .5, 0, .3, 0], [.5, .33, .3, .7, 1], [.33, .2, .7, 1, 2]].forEach(([a, b, y0, y1, k]) => g.limb(s([0, y0, 0]), s([0, y1, 0]), a * S, b * S, T.color, k));
    for (const j of [M.eyeR, M.eyeL]) { const p = rig.joints[j]; g.ball(p, s([.09, .07, .05]), 0x3a1d14, M.mid); g.ball([p[0], p[1], p[2] + .04 * S], s([.045, .045, .03]), hot, j); } g.ball(rig.joints[5], s([.16, .06, .06]), 0x3a1d14, M.jaw); g.ball(s([0, 1, 0]), s([.16, .03, .16]), hot, M.top);
    return { rig, geometry: mergeGeometries(g.parts), map: null, emissiveMap: null };
  }
  const D = DEF[type], by = D.by, hp = [0, by + (D.hc[1] - by) * .35, D.tr[2] * .8], gp = [0, by + .02, -D.tr[2] * .9], rig = { body: s([0, by, 0]), head: s(hp), mand: [], ant: [], gas: s(gp), tail: s([0, gp[1] + (D.gc[1] - gp[1]) * .3, gp[2] + (D.gc[2] - gp[2]) * .3]), wings: [], legs: [] };
  g.ball(rig.body, s(D.tr), T.color, 0); g.ball(s(D.hc), s(D.hr), T.color, B.head); g.limb(rig.body, s(D.hc), .06 * S, .06 * S, dark, B.head); g.limb(rig.gas, s(D.gc), .05 * S, .07 * S, dark, B.gas); g.ball(s(D.gc), s(D.gr), type === 'cinderant' ? hot : T.color, B.tail); g.ball(s([0, D.gc[1], D.gc[2]]), s([D.gr[0] * 1.02, D.gr[1] * 1.02, D.gr[2] * .12]), hot, B.tail);
  for (const x of [-1, 1]) { const j = x < 0 ? 0 : 1, m = [x * D.hr[0] * .6, D.hc[1] - D.hr[1] * .4, D.hc[2] + D.hr[2] * .6], a = [x * D.hr[0] * .4, D.hc[1] + D.hr[1] * .7, D.hc[2] + D.hr[2] * .3], e = [x * D.hr[0] * 1.1, a[1] + .16, a[2] + .02], len = D.hr[0] * .9;
    g.ball(s([x * D.hr[0] * .6, D.hc[1] + D.hr[1] * .25, D.hc[2] + D.hr[2] * .62]), s([D.hr[0] * .26, D.hr[1] * .26, D.hr[2] * .26]), hot, B.head); const mid = [m[0] * 1.35, m[1] - .02, m[2] + len * .6]; g.limb(s(m), s(mid), .035 * S, .035 * S, dark, B.mandR + j); g.limb(s(mid), s([m[0] * .4, m[1] - .03, m[2] + len]), .035 * S, .004 * S, dark, B.mandR + j);
    g.limb(s(a), s(e), .013 * S, .013 * S, dark, B.antR + j * 2); g.limb(s(e), s([e[0] * 1.2, e[1] + .03, e[2] + .2]), .013 * S, .02 * S, dark, B.antR + 1 + j * 2); rig.mand.push(s(m)); rig.ant.push([s(a), s(e)]); }
  for (let i = 0; i < 6; i++) { const x = i % 2 ? -1 : 1, a = [.75, 0, -.7][i >> 1], c = Math.cos(a), z = Math.sin(a), L = D.leg, h = [x * D.tr[0] * .6, by - D.tr[1] * .4, D.tr[2] * .7 * z], k = [x * L * .62 * c, by + .1, L * .62 * z], f = [x * L * c, 0, L * 1.05 * z]; if (T.arms && i < 2) { k[2] = .25; k[1] = by + .2; f[2] = .42; f[1] = by; } g.limb(s(h), s(k), .035 * S, .03 * S, dark, 1 + i * 2); g.limb(s(k), s(f), .032 * S, .008 * S, dark, 2 + i * 2); rig.legs.push([s(h), s(k), s(f), T.arms && i < 2 ? s([x * .24, 0, .42]) : s(f)]); }
  if (T.arms) for (let i = 0; i < 4; i++) { const x = i % 2 ? 1 : -1, p = [x * .06, by + .14, i < 2 ? -.02 : -.08]; rig.wings.push(s(p)); g.ball(s([x * (i < 2 ? .28 : .2), by + (i < 2 ? .26 : .1), -.36]), s([.13, .05, .3]), 0xff8a2a, B.wing + i); }
  rig.muzzle = { bone: type === 'cinderant' ? 'tail' : 'head', p: type === 'cinderant' ? s([0, D.gc[1] + D.gr[1], D.gc[2] + D.gr[2]]) : s([0, D.hc[1] - D.hr[1] * .4, D.hc[2] + D.hr[2] * 1.25]) };
  return { rig, geometry: mergeGeometries(g.parts), map: null, emissiveMap: null };
}

// ---------------------------------------------------------------- outline material (shared per type)
function outlineMaterial(width) { const m = new THREE.MeshBasicMaterial({ color: 0x2a100c, side: THREE.BackSide }); m.onBeforeCompile = s => { s.uniforms.uW = { value: width }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uW;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed+=normalize(normal)*uW;'); }; m.customProgramCacheKey = () => 'crabOutline'; return m; }

// ---------------------------------------------------------------- scratch
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), eul = new THREE.Euler(), tmpC = new THREE.Color();
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const RED = new THREE.Color(0xff3a12), TONIC = new THREE.Color(0x7cffb2), WARM = new THREE.Color(0xffe2b0), GREEN = [.42, 1.12, .66];
let blobGeo, blobMat;

// ---------------------------------------------------------------- shared shell: material, flash, tint, dissolve, pose crossfade
class Creature {
  constructor(type, A, low, ctx, nb) {
    this.ctx = ctx; const T = this.T = TYPES[type]; this.R = A.rig; this.A = A; this.type = type; this.radius = T.r; this.height = T.h; this.low = low;
    this.root = new THREE.Group(); this.root.name = 'ant_' + type; this.rigGroup = new THREE.Group(); this.root.add(this.rigGroup);
    this.bones = []; for (let i = 0; i < nb; i++) this.bones.push(new THREE.Bone());
    this.muzzle = new THREE.Object3D(); this.P = new Float32Array(NC); this.Q = new Float32Array(NC); this.F = new Float32Array(NC);
  }
  put(i, p, parent, pp) { this.bones[i].position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]); (parent < 0 ? this.rigGroup : this.bones[parent]).add(this.bones[i]); }
  skin() {
    const { A, T, low } = this; this.skeleton = new THREE.Skeleton(this.bones, A.inverses);
    this.mat = toonMaterial({ map: A.map, vertexColors: !A.map, emissiveMap: A.emissiveMap, emissive: A.emissiveMap ? 0xffffff : 0x000000, emissiveIntensity: T.glow, rim: T.rim, color: 0xffffff }); this.u = this.mat.userData.u;
    const mk = m => { const s = new THREE.SkinnedMesh(A.geometry, m); s.bind(this.skeleton, A.identity); s.boundingSphere = A.sphere; this.rigGroup.add(s); return s; };
    this.mesh = mk(this.mat); this.mesh.castShadow = !low; this.mesh.receiveShadow = !low;
    this.outline = !low || T.big ? mk(A.outline) : null; if (this.outline) this.outline.userData.outline = true;
    if (low) { blobGeo ||= new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2); blobMat ||= new THREE.MeshBasicMaterial({ color: 0x5a3426, transparent: true, opacity: .32, depthWrite: false }); this.blob = new THREE.Mesh(blobGeo, blobMat); this.blob.position.y = .02; this.blob.scale.set(T.r * 1.1, 1, T.r * 1.3); this.root.add(this.blob); }
    this.reset();
  }
  reset() {
    this.name = 'none'; this.k = 0; this.blend = 1; this.P.fill(0); this.Q.fill(0); this.F.fill(0); this.time = Math.random() * 20; this.planted = false; this.start();
    this.flashT = 0; this.flashD = 1; this.soak = this.enrage = this.dis = 0; this.u.uFlash.value.w = 0; this.u.uTint.value.set(1, 1, 1, 0); this.u.uDissolve.value = 0; this.look(); this.root.visible = true; this.mesh.visible = true; this.mesh.castShadow = !this.low; if (this.outline) this.outline.visible = true; if (this.blob) this.blob.visible = true; this.rigGroup.position.set(0, 0, 0); return this;
  }
  /** k in 0..1. Call every frame while the state lasts; a change of name crossfades from whatever was on screen. Unknown names mean none. */
  pose(name, k = 0) { if (!(name in COMPILED[this.type])) name = 'none'; if (name !== this.name) { const up = name === 'spawn' || name === 'emerge'; this.F.set(this.P); this.blend = up ? 1 : 0; this.name = name; if (up) this.planted = false; } this.k = clamp(+k || 0, 0, 1); }
  flash(hex = 0xffffff, sec = .1) { const c = tmpC.set(hex); this.flashA = (this.type === 'antqueen' ? .3 : .55) * (this.ctx.reduceFlash ? .5 : 1); this.u.uFlash.value.set(c.r, c.g, c.b, this.flashA); this.flashT = this.flashD = Math.max(.001, sec); }
  setSoak(k) { if (k === this.soak) return; this.soak = k; this.look(); }
  setEnrage(k) { if (k === this.enrage) return; this.enrage = k; this.look(); }
  look() { const s = this.soak, e = this.enrage * (1 - s * .6), t = this.u.uTint.value; if (s >= e) t.set(GREEN[0], GREEN[1], GREEN[2], s * .6); else t.set(1.35, .7, .42, e * .45); this.u.uRimColor.value.copy(WARM).lerp(RED, this.enrage).lerp(TONIC, s * .85); }
  dissolve(k) { this.dis = clamp(k, 0, 1); this.u.uDissolve.value = this.dis; const on = this.dis < .04; if (this.outline) this.outline.visible = on; this.mesh.visible = this.dis < .995; this.mesh.castShadow = !this.low && this.dis < .5; if (this.blob) this.blob.visible = this.dis < .5; }
  dispose() { this.root.removeFromParent(); if (!this.pool.includes(this)) this.pool.push(this); }
  advance(dt) { const { P, Q, F } = this; if (this.name === 'none') Q.fill(0); else sample(COMPILED[this.type][this.name], this.k, Q); if (this.blend < 1) { this.blend = Math.min(1, this.blend + dt / .09); const w = ease.s(this.blend); for (let i = 0; i < NC; i++) P[i] = F[i] + (Q[i] - F[i]) * w; } else P.set(Q); }
  shade(dt) {
    const t = this.time, T = this.T, P = this.P, pulse = .5 + .5 * Math.sin(t * 9), en = this.enrage;
    if (this.A.emissiveMap) this.mat.emissiveIntensity = T.glow * Math.max(0, 1 + P[I.GLOW] * .55 + en * (.6 + pulse * .8) + Math.sin(t * 3) * .12) * (1 - this.soak * .3); else if (en > 0) this.mat.emissive.copy(RED).multiplyScalar(.12 * en); else this.mat.emissive.setRGB(0, 0, 0);
    this.u.uRim.value = T.rim + en * (1.4 + pulse * 1.1) + this.soak * (.9 + .25 * Math.sin(t * 4)); if (this.flashT > 0) { this.flashT -= dt; this.u.uFlash.value.w = this.flashT > 0 ? this.flashA * Math.min(1, this.flashT / this.flashD * 1.6) : 0; }
  }
}

// ---------------------------------------------------------------- the living sand mound
class Mound extends Creature {
  constructor(type, A, low, ctx) { super(type, A, low, ctx, MB); const J = this.R.joints; for (let i = 0; i < MB; i++) this.put(i, J[i], MPAR[i], MPAR[i] < 0 ? [0, 0, 0] : J[MPAR[i]]); this.home = this.bones.map(b => b.position.clone()); const m = this.R.muzzle, t = J[M.top]; this.muzzle.position.set(m[0] - t[0], m[1] - t[1], m[2] - t[2]); this.bones[M.top].add(this.muzzle); this.skin(); }
  start() { this.blinkAt = this.time + 1 + Math.random() * 3; }
  update(dt) {
    this.time += dt; this.advance(dt); const { P, T, bones: b, home: h } = this, H = T.h, t = this.time, calm = this.name === 'none' ? 1 : 0, sh = P[I.SHAKE] * T.tremble, stun = P[I.HP], br = Math.sin(t * 1.9);
    this.rigGroup.position.y = P[I.GY] * H; const sx = sh ? Math.sin(t * 67) * .008 * sh * H : 0, sz = sh ? Math.cos(t * 79) * .008 * sh * H : 0;
    const sq = P[I.SQ] + br * .012, L = P[I.LOOSE];
    b[M.base].scale.set(1 - sq * .35 + L * .3, 1 + sq * .75, 1 - sq * .35 + L * .3); b[M.base].position.set(sx * .4, 0, sz * .4);
    const m = b[M.mid]; m.position.copy(h[M.mid]).x += sx; m.position.z += sz; const g = 1 + P[I.GS] + Math.sin(t * 1.9 - .5) * .012; m.scale.set(g, 1 + sq * .5, g); eul.set(P[I.PITCH] + Math.sin(t * 1.1) * .012, 0, P[I.ROLL] + Math.sin(t * .8) * .018 + stun * Math.sin(t * 5) * .06, 'XYZ'); m.quaternion.setFromEuler(eul);
    const o = b[M.top], gc = 1 + P[I.GC] + Math.sin(t * 1.9 - 1) * .02; o.scale.set(gc, 1 + sq * .4 - L * .25, gc); eul.set(P[I.PITCH] * .8, 0, P[I.ROLL] * .8 + Math.sin(t * .8 - .6) * .02 + stun * Math.sin(t * 5 - .8) * .06, 'XYZ'); o.quaternion.setFromEuler(eul);
    if (t > this.blinkAt) { if (t > this.blinkAt + .16) this.blinkAt = t + 1.5 + Math.random() * 4; } const lid = calm && t > this.blinkAt ? .15 : 1, br0 = P[I.BROW] + calm * Math.sin(t * .7) * .18;
    for (let j = 0; j < 2; j++) { const s = j ? 1 : -1, w = b[M.browR + j]; w.position.copy(h[M.browR + j]).y -= br0 * .022 * H; w.position.x -= s * br0 * .008 * H; eul.set(0, 0, s * br0 * .26); w.quaternion.setFromEuler(eul); const e = b[M.eyeR + j], look = calm * Math.sin(t * .6) * .012 * H; e.position.copy(h[M.eyeR + j]).x += look + stun * Math.sin(t * 7 + j * 2.4) * .02 * H; e.position.y += stun * Math.cos(t * 7 + j * 2.4) * .015 * H; const es = 1 + Math.max(0, -br0) * .25; e.scale.set(es, es * lid, 1); }
    const jaw = b[M.jaw], mo = P[I.MO] + calm * Math.max(0, Math.sin(t * .9)) * .1; jaw.position.copy(h[M.jaw]).y -= mo * .035 * H; jaw.scale.set(1 - mo * .12, 1 + mo * .45, 1);
    const pk = b[M.peek], pe = P[I.PEEK]; pk.scale.setScalar(pe > .02 ? 1 : .001); pk.position.copy(h[M.peek]).y += (pe - .35) * .4 * H; eul.set(-.15, Math.sin(t * 17) * .2, Math.sin(t * 23) * .08); pk.quaternion.setFromEuler(eul);
    this.shade(dt);
  }
}

// ---------------------------------------------------------------- walkers
class Ant extends Creature {
  constructor(type, A, low, ctx) {
    super(type, A, low, ctx, NB); const T = this.T, R = this.R, O = [0, 0, 0], bd = R.body;
    this.put(0, bd, -1, O); this.put(B.head, R.head, 0, bd); R.mand.forEach((p, j) => this.put(B.mandR + j, p, B.head, R.head)); R.ant.forEach((p, j) => { this.put(B.antR + j * 2, p[0], B.head, R.head); this.put(B.antR + 1 + j * 2, p[1], B.antR + j * 2, p[0]); });
    this.put(B.gas, R.gas, 0, bd); this.put(B.tail, R.tail, B.gas, R.gas); for (let j = 0; j < 4; j++) this.put(B.wing + j, R.wings[j] || bd, 0, bd);
    const c0 = V(...bd); this.legs = R.legs.map((L, i) => { this.put(1 + i * 2, L[0], 0, bd); this.put(2 + i * 2, L[1], 1 + i * 2, L[0]); const h = V(...L[0]).sub(c0), k = V(...L[1]).sub(c0), f = V(...L[2]).sub(c0), a = k.distanceTo(h), c = f.distanceTo(k), d = f.clone().sub(h).normalize(), pole = k.clone().sub(h); pole.addScaledVector(d, -pole.dot(d)).normalize(); return { i, h, f, a, c, pole, u: k.clone().sub(h).normalize(), l: f.clone().sub(k).normalize(), home: V(...(L[3] || L[2])), wx: 0, wz: 0, sx: 0, sz: 0, t: -1, dur: .16, y: 0, arm: !!T.arms && i < 2 }; });
    const mz = R.muzzle, at = mz.bone === 'tail' ? R.tail : R.head; this.muzzle.position.set(mz.p[0] - at[0], mz.p[1] - at[1], mz.p[2] - at[2]); this.bones[B[mz.bone]].add(this.muzzle);
    this.headHome = this.bones[B.head].position.clone(); this.skin();
  }
  start() { this.phase = Math.random(); this.vx = this.vz = 0; this.move = 0; this.lastActive = -2; this.ax = this.az = this.dax = this.daz = this.gx = this.gz = this.dgx = this.dgz = 0; this.lastBY = this.lastBZ = 0; this.clickAt = this.time + 1 + Math.random() * 3; this.clickT = 1; }
  update(dt, speed = 0, dir = 0) {
    const T = this.T, H = T.h, P = this.P, R = this.R, b = this.bones; this.time += dt; const t = this.time; this.advance(dt);
    const dying = this.name === 'die', stunned = this.name === 'stun', buried = P[I.GY] < -.02, calm = this.name === 'none' ? 1 : 0;
    // movement, smoothed
    const a = Math.min(1, dt * 12), lvx = Math.sin(dir) * speed, lvz = Math.cos(dir) * speed; this.vx += (lvx - this.vx) * a; this.vz += (lvz - this.vz) * a;
    const v = Math.hypot(this.vx, this.vz), freq = v < .12 ? 0 : clamp(v / (4 * T.stride), .9, 7); this.phase = (this.phase + dt * freq) % 1; const ph = this.phase * Math.PI * 2, mv = clamp(v / 1.5, 0, 1); this.move = mv;
    // thorax
    const body = b[0], sh = P[I.SHAKE] * T.tremble, br = Math.sin(t * 2.1) * .01 * (1 - mv), shx = sh ? Math.sin(t * 71) * .01 * sh * H : 0, shz = sh ? Math.cos(t * 83) * .008 * sh * H : 0, flip = T.arms ? 0 : clamp(P[I.ROLL] / 3.1, 0, 1);
    this.rigGroup.position.y = P[I.GY] * H + (dying ? flip * (T.back * H - R.body[1]) : 0);
    const bob = (Math.abs(Math.sin(ph)) - .5) * T.bob * H * mv;
    body.position.set(R.body[0] + P[I.BX] * H + shx + (stunned ? Math.sin(t * 5) * .02 * H : 0), R.body[1] + (P[I.BY] + br) * H + bob, R.body[2] + P[I.BZ] * H + shz);
    eul.set(P[I.PITCH] + this.vz * .012 + Math.cos(ph * 2) * .02 * mv + (stunned ? Math.sin(t * 4.1) * .05 : 0), P[I.YAW] + Math.sin(ph) * .06 * mv, P[I.ROLL] - this.vx * .02 + Math.sin(ph) * .045 * mv + (stunned ? Math.cos(t * 5) * .07 : 0), 'YXZ'); body.quaternion.setFromEuler(eul);
    const sq = P[I.SQ]; body.scale.set(1 - sq * .5, 1 + sq, 1 - sq * .5);
    this.feet(dt, v, freq, P, dying || buried);
    // springs: antennae and abdomen are dragged by acceleration and turning
    if (dt > 0) {
      const by = P[I.BY] + bob / H, iz = clamp(((P[I.BZ] - this.lastBZ) * 1.2 + (by - this.lastBY)) / dt, -4, 4); this.lastBY = by; this.lastBZ = P[I.BZ]; const h = Math.min(dt, .033);
      const tx = clamp(-this.vz * .05 - iz * .1, -.7, .7) * T.lag, tz = clamp(this.vx * .07, -.5, .5) * T.lag; this.dax += ((tx - this.ax) * 190 - this.dax * 12) * h; this.daz += ((tz - this.az) * 190 - this.daz * 12) * h; this.ax += this.dax * h; this.az += this.daz * h;
      const ux = clamp(-iz * .07 + this.vz * .02, -.4, .4) * T.lag, uz = clamp(this.vx * .06, -.35, .35) * T.lag; this.dgx += ((ux - this.gx) * 120 - this.dgx * 9) * h; this.dgz += ((uz - this.gz) * 120 - this.dgz * 9) * h; this.gx += this.dgx * h; this.gz += this.dgz * h;
    }
    // head: looks about when calm, steadies against the walk
    const hd = b[B.head]; hd.position.copy(this.headHome); hd.position.z += P[I.HZ] * H; eul.set(P[I.HP] + Math.sin(t * 1.7) * .03 - Math.cos(ph * 2 - .5) * .035 * mv + (stunned ? Math.sin(t * 4.6) * .1 : 0), P[I.HY] + calm * Math.sin(t * .9) * .14 * (1 - mv) - Math.sin(ph) * .05 * mv, P[I.HR] + calm * Math.sin(t * .63 + 1) * .06 + (stunned ? Math.sin(t * 5.3) * .12 : 0), 'YXZ'); hd.quaternion.setFromEuler(eul);
    if (calm && t > this.clickAt) { this.clickAt = t + .9 + Math.random() * 3; this.clickT = 0; } if (this.clickT < 1) this.clickT = Math.min(1, this.clickT + dt / .45);
    const click = this.clickT < 1 ? Math.max(0, Math.sin(this.clickT * Math.PI * 4)) : 0, open = P[I.MO] * .62 + click * .3 + Math.sin(t * 2.3) * .03 + mv * .06;
    for (let j = 0; j < 2; j++) {
      const s = j ? 1 : -1; eul.set(0, s * open, 0); b[B.mandR + j].quaternion.setFromEuler(eul);
      const n = b[B.antR + j * 2], w = Math.sin(t * 3.1 + j * 2.1) * .09 + Math.sin(t * 7.3 + j) * .04, st = stunned ? Math.sin(t * 8 + j * 2) * .25 : 0; eul.set(-P[I.AN] * .8 + this.ax + w, 0, -s * P[I.AS] * .8 + this.az + st - s * mv * .06, 'YXZ'); n.quaternion.setFromEuler(eul);
      eul.set(-P[I.AN] * .5 + this.ax * 1.5 + Math.sin(t * 3.1 + j * 2.1 - .8) * .16 + st * .6, s * Math.sin(t * 2.2 + j) * .12, this.az * 1.3, 'YXZ'); b[B.antR + 1 + j * 2].quaternion.setFromEuler(eul);
    }
    // abdomen: two joints
    const gp = P[I.GP] + Math.sin(t * 1.9) * .035 + Math.sin(ph * 2) * .05 * mv + this.gx, gz = this.gz - Math.sin(ph) * .07 * mv; eul.set(gp * .55, gz * .6 - P[I.YAW] * .25, stunned ? Math.sin(t * 5) * .06 : 0, 'YXZ'); b[B.gas].quaternion.setFromEuler(eul); eul.set(gp * .45 + P[I.GC] + this.gx * .5, gz * .8 - P[I.YAW] * .2, 0, 'YXZ'); b[B.tail].quaternion.setFromEuler(eul);
    const gs = 1 + P[I.GS] + Math.sin(t * 2.1 - .5) * .018; b[B.tail].scale.setScalar(gs);
    if (R.wings.length) for (let j = 0; j < 4; j++) { const s = j % 2 ? 1 : -1, hind = j > 1 ? .7 : 1, fl = Math.sin(t * (P[I.WG] > .5 ? 34 : 2.4) + j * .5) * (P[I.WG] > .5 ? .09 : .05) + (this.enrage && P[I.WG] <= .5 ? Math.sin(t * 40 + j) * .04 : 0); eul.set(P[I.WG] * .12 * hind + this.gx * .4, s * -(P[I.WG] * .55 * hind + fl * .4), s * (P[I.WG] * .4 * hind + fl), 'YXZ'); b[B.wing + j].quaternion.setFromEuler(eul); }
    this.shade(dt);
  }
  feet(dt, v, freq, P, free) {
    const T = this.T, H = T.h, root = this.root, q = root.quaternion, sc = root.scale.x || 1, yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)), cs = Math.cos(yaw), sn = Math.sin(yaw), px = root.position.x, pz = root.position.z;
    const wvx = (this.vx * cs + this.vz * sn), wvz = (-this.vx * sn + this.vz * cs), spread = 1 + P[I.SPREAD], half = freq ? .5 / freq : .2, thr = T.stride * .55;
    if (!this.planted || Math.abs(px - this.rx) + Math.abs(pz - this.rz) > 1.6) { for (const L of this.legs) this.snap(L, spread * sc, cs, sn, px, pz); this.planted = true; } this.rx = px; this.rz = pz;
    const active = freq ? (this.phase < .5 ? 0 : 1) : -1; if (active !== this.lastActive) { this.lastActive = active; if (active >= 0) for (const L of this.legs) if (GROUP[L.i] === active) this.lift(L, half * .94); }
    if (!freq && dt > 0) { let up = -1; for (const L of this.legs) if (L.t >= 0) up = GROUP[L.i]; for (const L of this.legs) { if (L.t >= 0 || (up >= 0 && up !== GROUP[L.i])) continue; const x = L.home.x * spread * sc, z = L.home.z * spread * sc, dx = px + x * cs + z * sn - L.wx, dz = pz - x * sn + z * cs - L.wz; if (dx * dx + dz * dz > thr * thr * (up >= 0 ? .16 : 1)) { up = GROUP[L.i]; this.lift(L, .17); } } }
    const body = this.bones[0], curl = P[I.CURL], inv = q1.copy(body.quaternion).invert(), gy = this.rigGroup.position.y;
    for (const L of this.legs) {
      const i = L.i, w = i < 2 ? clamp((L.arm ? 1 : 0) + P[i ? I.FR : I.FL], 0, 1) : 0;
      if (L.arm && w > .98) { this.snap(L, spread * sc, cs, sn, px, pz); }
      else if (L.t >= 0) { L.t += dt / L.dur; const e = Math.min(1, L.t), lead = freq ? (1 - e) * L.dur + half * .5 : 0, x = L.home.x * spread * sc, z = L.home.z * spread * sc; let ox = wvx * lead, oz = wvz * lead; const m = Math.hypot(ox, oz), mx = T.stride * 1.35 + v * (1 - e) * L.dur; if (m > mx) { ox *= mx / m; oz *= mx / m; }
        const tx = px + x * cs + z * sn + ox, tz = pz - x * sn + z * cs + oz, s = e * e * (3 - 2 * e); L.wx = L.sx + (tx - L.sx) * s; L.wz = L.sz + (tz - L.sz) * s; L.y = Math.sin(Math.PI * Math.pow(e, .85)) * T.lift * (freq ? 1 : .7); if (e >= 1) { L.t = -1; L.y = 0; } }
      // world -> rig space
      const x = (L.wx - px) / sc, z = (L.wz - pz) / sc; v1.set(x * cs - z * sn, L.y + (free ? 0 : -gy), x * sn + z * cs); if (free) { v1.x = L.home.x * spread; v1.z = L.home.z * spread; }
      v1.sub(body.position).applyQuaternion(inv).divide(body.scale);
      if (free && P[I.ROLL] > .5) v1.copy(L.f); // on its back: legs belong to the body
      else if (free && this.name === 'die' && !T.arms) v1.lerp(v2.copy(L.f), clamp(P[I.GY] * 6 + P[I.ROLL], 0, 1));
      if (w > 0) { const o = i ? I.RX : I.LX, s = i ? -1 : 1, sway = L.arm ? Math.sin(this.time * 1.8 + i * 1.7) * .012 + Math.sin(this.phase * Math.PI * 2 + i * Math.PI) * .02 * this.move : 0; v2.copy(L.f); if (!L.arm) { v2.y += .22 * H; v2.z += .1 * H; v2.x *= .75; } v2.x += s * P[o] * H; v2.y += (P[o + 1] + sway) * H; v2.z += (P[o + 2] + sway * .6) * H; v1.lerp(v2, w); }
      if (curl > 0) { v2.copy(L.f); v2.x *= .5 + .1 * Math.sin(this.time * 7 + i); v2.z *= .6; v2.y *= .6; v1.lerp(v2, curl); }
      this.ik(L, v1);
    }
  }
  snap(L, s, cs, sn, px, pz) { const x = L.home.x * s, z = L.home.z * s; L.wx = px + x * cs + z * sn; L.wz = pz - x * sn + z * cs; L.t = -1; L.y = 0; }
  lift(L, dur) { L.t = 0; L.dur = dur; L.sx = L.wx; L.sz = L.wz; }
  ik(L, target) {
    const d = v2.copy(target).sub(L.h); let D = d.length(); d.divideScalar(D || 1); D = clamp(D, Math.abs(L.a - L.c) + .01, (L.a + L.c) * .998);
    const n = v3.copy(L.pole).addScaledVector(d, -L.pole.dot(d)); n.normalize(); const ca = clamp((L.a * L.a + D * D - L.c * L.c) / (2 * L.a * D), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const up = v4.copy(d).multiplyScalar(ca).addScaledVector(n, sa); q2.setFromUnitVectors(L.u, up); this.bones[1 + L.i * 2].quaternion.copy(q2);
    d.multiplyScalar(D).addScaledVector(up, -L.a).normalize(); q3.setFromUnitVectors(L.l, d); this.bones[2 + L.i * 2].quaternion.copy(q2).invert().multiply(q3);
  }
}

// ---------------------------------------------------------------- loading
export async function loadAnts(ctx) {
  const base = new URL('../assets/ants/', import.meta.url).href, low = ctx.quality === 'low', assets = {}, pools = {};
  let rigs = {}; try { const r = await fetch(base + 'rigs.json'); if (r.ok) rigs = await r.json(); else console.warn('ant rigs', r.status); } catch (e) { console.warn('ant rigs', e); }
  await Promise.all(Object.keys(TYPES).map(async type => {
    const T = TYPES[type]; let A; if (rigs[type]) try {
      const g = await ctx.gltf.loadAsync(base + rigs[type].file); let m; g.scene.traverse(o => { if (o.isMesh) m ||= o; });
      A = { rig: rigs[type], geometry: m.geometry, map: m.material.map, emissiveMap: m.material.emissiveMap }; if (A.map) A.map.anisotropy = 4;
    } catch (e) { console.warn('ant asset', type, e); }
    A ||= standIn(type); const R = A.rig; let at;
    if (T.mound) at = R.joints; else { at = Array(NB).fill(R.body); at[B.head] = R.head; at[B.gas] = R.gas; at[B.tail] = R.tail; R.mand.forEach((p, j) => at[B.mandR + j] = p); R.ant.forEach((p, j) => { at[B.antR + j * 2] = p[0]; at[B.antR + 1 + j * 2] = p[1]; }); R.wings.forEach((p, j) => at[B.wing + j] = p); R.legs.forEach((L, i) => { at[1 + i * 2] = L[0]; at[2 + i * 2] = L[1]; }); }
    A.inverses = at.map(p => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
    A.identity = new THREE.Matrix4(); A.sphere = new THREE.Sphere(V(0, T.h * .5, 0), T.h * 1.9); A.outline = outlineMaterial(T.outline);
    if (ctx.renderer) { if (A.map) ctx.renderer.initTexture(A.map); if (A.emissiveMap) ctx.renderer.initTexture(A.emissiveMap); }
    assets[type] = A; pools[type] = [];
  }));
  return {
    types: Object.keys(TYPES), impact: IMPACT, info: type => ({ radius: TYPES[type].r, height: TYPES[type].h, triangles: (assets[type].geometry.index?.count ?? assets[type].geometry.attributes.position.count) / 3 }),
    /** dispose() returns an ant to its pool; create() reuses it. */
    create(type) { if (!pools[type]) { console.warn('unknown ant', type); type = 'fireant'; } const p = pools[type], c = p.pop(); if (c) { c.root.scale.setScalar(1); c.root.rotation.set(0, 0, 0); return c.reset(); } const n = new (TYPES[type].mound ? Mound : Ant)(type, assets[type], low, ctx); n.pool = p; return n; },
  };
}
