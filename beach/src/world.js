// Beach arena inspired by Ala Moana / Magic Island: sand, lagoon, breakwater, painted Waikiki + Diamond Head bands, park, sky.
// createWorld(ctx) -> { group, update(dt,time), heightAt, clampToArena, blockers, sunDir, sun, introPath, mood(k), ready:Promise }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toonMaterial } from './toon.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), C = h => new THREE.Color(h), D2R = Math.PI / 180;
const ARENA = 27, WATER_Y = -.45, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const rand = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const azel = (az, el) => V(Math.sin(az * D2R) * Math.cos(el * D2R), Math.sin(el * D2R), -Math.cos(az * D2R) * Math.cos(el * D2R)); // az 0 = -Z, + = towards +X

// ---------- layout (JS and GLSL versions must match) ----------
// signed distance to the shoreline, positive = water
function shoreD(x, z) { const a = -33.5 - Math.min(.0035 * x * x, 52) + .8 * Math.sin(x * .07 + 1) + .35 * Math.sin(x * .19) - z, b = x - 70 - 5 * Math.sin(z * .05), h = clamp(.5 + .5 * (a - b) / 10, 0, 1); return lerp(b, a, h) + 10 * h * (1 - h); }
// positive = lawn
function lawnD(x, z) { return Math.max(z - 32 - 1.5 * Math.sin(x * .11) - .8 * Math.sin(x * .37 + 2), Math.min(-x - 52 - 3 * Math.sin(z * .09), -shoreD(x, z) - 9)); }
const GL_LAYOUT = `
float shoreD(vec2 p){ float a=-33.5-min(.0035*p.x*p.x,52.)+.8*sin(p.x*.07+1.)+.35*sin(p.x*.19)-p.y, b=p.x-70.-5.*sin(p.y*.05), h=clamp(.5+.5*(a-b)/10.,0.,1.); return mix(b,a,h)+10.*h*(1.-h); }
float lawnD(vec2 p,float d){ return max(p.y-32.-1.5*sin(p.x*.11)-.8*sin(p.x*.37+2.), min(-p.x-52.-3.*sin(p.y*.09), -d-9.)); }
float swash(float x){ return 1.25+.7*sin(uTime*.62+x*.05+sin(x*.13))+.4*sin(uTime*.37+x*.11+2.); }`;
const GL_SKY = `
uniform vec3 uZen,uMid,uHor,uGlow,uSunCol,uSunV; uniform float uTime,uMood;
vec3 skyCol(vec3 d){ float h=max(d.y,0.); vec3 c=mix(uHor,uMid,smoothstep(.0,.24,h)); c=mix(c,uZen,smoothstep(.12,.8,h));
 float a=dot(normalize(d.xz+1e-5),normalize(uSunV.xz))*.5+.5; return mix(c,uGlow,pow(a,5.)*exp(-h*5.5)*.85); }`;
export function heightAt(x, z) {
  const d = shoreD(x, z), r = Math.hypot(x, z);
  let y = .035 * Math.sin(x * .31 + z * .12) + .03 * Math.sin(z * .37 - x * .17 + 1.3) + .02 * Math.sin(x * .7 + 2) * Math.sin(z * .63);
  const out = sstep(27.5, 40, r) * sstep(-7, -14, d); y += out * (.28 + .3 * Math.sin(x * .16 + 1) * Math.sin(z * .19 + .5) + .12 * Math.sin(x * .4) * Math.cos(z * .33));
  y += .35 * sstep(-1, 5, lawnD(x, z));
  if (d > -9) { const t = (d + 9) / 6.4; y = d < -2.6 ? y * (1 - t) + WATER_Y * Math.pow(t, 1.6) : Math.max(WATER_Y - (d + 2.6) * .09, -4.5); }
  return y;
}
const BREAK = [[-122, -80], [-84, -83], [-40, -86], null, [-24, -87], [18, -85], [48, -76], [66, -60], [76, -40], [74, -16], [70, 14], [72, 44], [70, 78]]; // null = channel opening

// ---------- geometry helpers ----------
class Bag { // merged vertex-coloured geometry
  constructor() { this.g = []; }
  add(geo, color, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] } = {}, base) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const P = g.attributes.position, c = new Float32Array(P.count * 3), q = new THREE.Color();
    for (let i = 0; i < P.count; i += 3) { const x = (P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3, y = (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3, z = (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3; q.set(typeof color === 'function' ? color(x, y, z) : color); for (let k = 0; k < 3; k++) q.toArray(c, (i + k) * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const m = new THREE.Matrix4().compose(V(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), typeof s === 'number' ? V(s, s, s) : V(...s)); if (base) m.premultiply(base); g.applyMatrix4(m); this.g.push(g); return this;
  }
  build() { return mergeGeometries(this.g); }
}
const at = (x, z, ry = 0, dy = 0, s = 1) => new THREE.Matrix4().compose(V(x, heightAt(x, z) + dy, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(s, s, s));
const box = (w, h, d, r = .03) => Math.min(w, h, d) < .2 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), cyl = (a, b, h, n = 8, open = false) => new THREE.CylinderGeometry(a, b, h, n, 1, open);
class Tris { // raw triangle soup with normals, colours, wind weights, uv
  constructor() { this.p = []; this.n = []; this.c = []; this.w = []; this.u = []; }
  v(p, n, c, w0 = 0, w1 = 0, u = 0, v = 0) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.c.push(c.r, c.g, c.b); this.w.push(w0, w1); this.u.push(u, v); }
  build() { const g = new THREE.BufferGeometry(), a = (k, d, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(d, n)); a('position', this.p, 3); a('normal', this.n, 3); a('color', this.c, 3); a('aW', this.w, 2); a('uv', this.u, 2); return g; }
}
function palmGeo(seed, h, lean, FR = 15, LF = 15) {
  const T = new Tris(), R = rand(seed), NR = 14, NS = 8, top = V(0, 0, 0), bark = [C(0x94724f), C(0xa98660)], cr = (t, o) => o.set(lean * Math.pow(t, 1.7) + Math.sin(t * 3.1) * .22, h * t, Math.sin(t * 2.2) * .3 * (lean / 3));
  const ring = (i, k) => { const t = i / NR, c = cr(t, V(0, 0, 0)), a = k / NS * 6.2832, r = (.125 + .07 * (1 - t) + .17 * Math.pow(1 - t, 7)) * (i % 2 ? 1.07 : .95); const n = V(Math.cos(a), .15, Math.sin(a)); return [V(c.x + n.x * r, c.y, c.z + n.z * r), n, t * t]; };
  for (let i = 0; i < NR; i++) for (let k = 0; k < NS; k++) { const q = [ring(i, k), ring(i + 1, k), ring(i + 1, k + 1), ring(i, k), ring(i + 1, k + 1), ring(i, k + 1)], c = bark[i % 2]; for (const e of q) T.v(e[0], e[1], c, e[2]); }
  cr(1, top); const cols = [C(0xa6c840), C(0x5c9f34), C(0x2f7636), C(0xa8843e)], tmp = new THREE.Color(), tip = new THREE.Color(), up = V(0, 1, 0);
  for (let f = 0; f < FR; f++) {
    const q = f / (FR - 1), az = f * 2.39996 + R() * .3, L = (3.3 + R() * .9) * (h < 6 ? .85 : 1), out = V(Math.cos(az), 0, Math.sin(az)), side = V(-out.z, 0, out.x); let e = lerp(1.25, -.35, Math.pow(q, .8)) + (R() - .5) * .2; const droop = 1.25 + R() * .55;
    const S = [], N = 10, p = top.clone(); p.y -= q * .12; for (let i = 0; i <= N; i++) { const d = V(out.x * Math.cos(e), Math.sin(e), out.z * Math.cos(e)); S.push([p.clone(), d]); p.addScaledVector(d, L / N); e -= droop / N * (0.5 + i / N); }
    const base = f >= FR - 2 ? cols[3] : tmp.copy(cols[0]).lerp(cols[1], Math.min(1, q * 2)).lerp(cols[2], Math.max(0, q * 1.7 - .8)).clone(); tip.copy(base).lerp(cols[0], .45);
    const samp = t => { const x = clamp(t, 0, .9999) * N, i = x | 0, a = S[i], b = S[i + 1], k = x - i; return [a[0].clone().lerp(b[0], k), a[1].clone().lerp(b[1], k).normalize()]; };
    for (let i = 0; i < N; i++) { const a = S[i], b = S[i + 1], w0 = .055 * (1 - i / N) + .012, w1 = .055 * (1 - (i + 1) / N) + .012, n = up, W = (i / N) ** 1.5, W1 = ((i + 1) / N) ** 1.5; const A = a[0].clone().addScaledVector(side, w0), B = a[0].clone().addScaledVector(side, -w0), D = b[0].clone().addScaledVector(side, w1), E = b[0].clone().addScaledVector(side, -w1); T.v(A, n, cols[0], 1, W); T.v(B, n, cols[0], 1, W); T.v(D, n, cols[0], 1, W1); T.v(B, n, cols[0], 1, W); T.v(E, n, cols[0], 1, W1); T.v(D, n, cols[0], 1, W1); }
    for (let j = 0; j < LF; j++) for (const s of [-1, 1]) {
      const t = .07 + .93 * (j + (s > 0 ? .5 : 0)) / LF, [b, d] = samp(t), ll = 1.12 * Math.pow(Math.sin(Math.PI * (.14 + .8 * t)), .7) * (.9 + R() * .2), w = L / LF * .60, dir = side.clone().multiplyScalar(s * .86).addScaledVector(d, .42 + t * .5).add(V(0, -.28 - q * .35, 0)).normalize();
      const nup = d.clone().cross(side).multiplyScalar(1); if (nup.y < 0) nup.negate(); const n = nup.addScaledVector(side, s * .35).add(V(0, .35, 0)).addScaledVector(out, .25).normalize();
      const a = b.clone().addScaledVector(d, -w), c = b.clone().addScaledVector(d, w * .9), m = b.clone().addScaledVector(dir, ll * .55).addScaledVector(d, -w * .55).add(V(0, .03, 0)), e2 = b.clone().addScaledVector(dir, ll).add(V(0, -.13 * ll - q * .1, 0)), W = t ** 1.5, W1 = W + .35, sh = .82 + R() * .25, c0 = base.clone().multiplyScalar(sh), c1 = tip.clone().multiplyScalar(sh);
      T.v(a, n, c0, 1, W); T.v(m, n, c1, 1, W1); T.v(c, n, c0, 1, W); T.v(m, n, c1, 1, W1); T.v(e2, n, c1, 1, W1 + .15); T.v(c, n, c0, 1, W);
    }
  }
  const ico = new THREE.IcosahedronGeometry(.17, 1), P = ico.attributes.position, nut = C(0x7f9a3c); for (let i = 0; i < 5; i++) { const a = i * 1.257, o = V(top.x + Math.cos(a) * .24, top.y - .3, top.z + Math.sin(a) * .24); for (let k = 0; k < P.count; k++) { const p = V(P.getX(k), P.getY(k) * 1.2, P.getZ(k)); T.v(p.clone().add(o), p.normalize(), nut, 1); } }
  return T.build();
}
const card = (T, R, o, n, size, cell, c, w) => { // leaf card facing n
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), n.clone().add(V((R() - .5) * .9, (R() - .5) * .9, (R() - .5) * .9)).normalize()), a = R() * 6.283, X = V(Math.cos(a), Math.sin(a), 0).applyQuaternion(q), Y = V(-Math.sin(a), Math.cos(a), 0).applyQuaternion(q), k = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (const [i, j] of k) T.v(o.clone().addScaledVector(X, i * size / 2).addScaledVector(Y, j * size / 2), n, c, w, .5, (cell + .5 + i * .49) / 2, .5 + j * .49);
};
function canopyGeo(seed, blobs, { cards = 24, size = 2, cell = 0, dark, light, ymin, ymax }) {
  const T = new Tris(), R = rand(seed), mid = V(0, (ymin + ymax) / 2 - .5, 0), c = new THREE.Color();
  for (const [x, y, z, r] of blobs) for (let i = 0; i < cards; i++) {
    const t = (i + .5) / cards, el = Math.asin(lerp(-.45, 1, 1 - t)), a = i * 2.39996 + x, n = V(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)), o = V(x + n.x * r, y + n.y * r * .62, z + n.z * r), nn = n.clone().multiplyScalar(.55).add(o.clone().sub(mid).normalize().multiplyScalar(.45)).add(V(0, .25, 0)).normalize();
    c.set(dark).lerp(C(light), clamp((o.y - ymin) / (ymax - ymin) * .75 + n.y * .25 + (R() - .5) * .25, 0, 1)); card(T, R, o, nn, size * (.8 + R() * .45), cell, c, clamp(o.y / ymax, 0, 1) * .35);
  }
  return T.build();
}
function monkeypod(seed, low) { // broad umbrella crown
  const R = rand(seed), blobs = [], B = new Bag(), brown = (x, y) => y > 3.4 ? 0x6d4f3b : 0x7d5c45; for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + R() * .5, r = 4.6 + R() * 1.1; blobs.push([Math.cos(a) * r, 5.7 + R() * .8, Math.sin(a) * r, 2.1 + R() * .5]); } for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283 + R(); blobs.push([Math.cos(a) * 2.3, 7 + R() * .5, Math.sin(a) * 2.3, 2.3]); } blobs.push([0, 7.7, 0, 2.2]);
  B.add(cyl(.42, .72, 3.2, 9), brown, { p: [0, 1.5, 0] }); for (let i = 0; i < 6; i++) { const b = blobs[i], d = V(b[0] * .85, b[1] - 3, b[2] * .85), L = d.length(), q = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize())); B.add(cyl(.12, .33, L, 6), brown, { p: [d.x / 2, 2.8 + d.y / 2, d.z / 2], r: [q.x, q.y, q.z] }); }
  for (const b of blobs) B.add(new THREE.IcosahedronGeometry(b[3] * .8, 0), 0x336b3f, { p: [b[0], b[1] + .1, b[2]], s: [1, .55, 1] });
  return [canopyGeo(seed + 5, blobs, { cards: low ? 15 : 26, size: low ? 2.9 : 2.3, dark: 0x3c7f42, light: 0xbcd650, ymin: 4.4, ymax: 9 }), B.build()];
}
function rockGeo(seed, det = 1) { const g = new THREE.IcosahedronGeometry(1, det), R = rand(seed), P = g.attributes.position, map = new Map(), v = V(0, 0, 0); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const k = v.toArray().map(a => a.toFixed(3)).join(); if (!map.has(k)) map.set(k, .74 + R() * .45); v.multiplyScalar(map.get(k)); P.setXYZ(i, v.x, v.y * .78, v.z); } g.computeVertexNormals(); g.deleteAttribute('uv'); const c = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) { const y = P.getY(i), k = sstep(-.3, .8, y); c[i * 3] = lerp(.6, 1.75, k); c[i * 3 + 1] = lerp(.6, 1.5, k); c[i * 3 + 2] = lerp(.72, 1.3, k); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }

// ---------- palette: [golden hour, dusk] ----------
const PAL = { uZen: [0x2f7fdc, 0x262a78], uMid: [0x8fcdf0, 0x8c62bc], uHor: [0xffdcae, 0xff9f94], uGlow: [0xffc070, 0xff7a52], uSunCol: [0xffd890, 0xff8a5a], uCloudL: [0xfff4e2, 0xffb7a4], uCloudS: [0x93acd8, 0x6c54a0], uTint: [0xffffff, 0xa98cc8], uShal: [0x7ceadb, 0xa58fd0], uLag: [0x2cc3c2, 0x5a68b8], uDeep: [0x0d6ea6, 0x2f3a86] };

export function createWorld(ctx) {
  const { scene, camera, renderer } = ctx, low = ctx.quality === 'low', group = new THREE.Group(); group.name = 'world'; scene.add(group);
  if (camera) { camera.far = Math.max(camera.far, 1600); camera.updateProjectionMatrix(); }
  const sunDir = azel(84, 41), sunV = azel(41, 8.5), U = { uTime: { value: 0 }, uMood: { value: 0 }, uSunV: { value: sunV }, uWind: { value: 1 } }, pal = []; for (const k in PAL) { U[k] = { value: C(PAL[k][0]) }; pal.push([U[k].value, C(PAL[k][0]), C(PAL[k][1])]); }
  // textures
  const jobs = [], TL = new THREE.TextureLoader(), aniso = low ? 4 : renderer?.capabilities?.getMaxAnisotropy?.() ?? 8;
  const tex = (n, srgb, rep) => { let t; jobs.push(new Promise(ok => { t = TL.load(new URL('../assets/world/' + n + '.webp', import.meta.url).href, ok, undefined, () => { console.warn('world texture missing', n); ok(); }); })); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t; };
  const tSand = tex('sand', 0, 1), tWat = tex('water', 0, 1), tLeaf = tex('leaves', 0), tDH = tex('diamondhead', 1), tWk = tex('waikiki', 1), tKo = tex('koolau', 1), tTw = tex('towers', 1), tCl = tex('clouds', 0), tCi = tex('cirrus', 0), tLi = tex('lights', 0), tT2 = tex('towers2', 1), tL2 = tex('lights2', 0), tL3 = tex('lights3', 0);
  for (const [t, v] of [[tSand, 'uSand'], [tWat, 'uWat'], [tDH, 'uDH'], [tWk, 'uWk'], [tLi, 'uLi'], [tL2, 'uL2'], [tL3, 'uL3']]) U[v] = { value: t };
  const pick = (...k) => Object.fromEntries(k.map(n => [n, U[n]])), SKY = pick('uZen', 'uMid', 'uHor', 'uGlow', 'uSunCol', 'uSunV', 'uTime', 'uMood');
  const OUT = `\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n`;
  const add = (g, m, { name = '', cast = false, recv = false, order = 0, cull = true } = {}) => { const o = new THREE.Mesh(g, m); o.name = name; o.castShadow = cast; o.receiveShadow = recv; o.renderOrder = order; o.frustumCulled = cull; o.matrixAutoUpdate = false; group.add(o); return o; };

  // ---------- light ----------
  const sun = new THREE.DirectionalLight(0xffe2b4, 2.3); sun.position.copy(sunDir).multiplyScalar(80); sun.target.position.set(0, 0, 0); group.add(sun, sun.target); sun.castShadow = true; sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048); Object.assign(sun.shadow.camera, { left: -33, right: 33, top: 27, bottom: -27, near: 20, far: 140 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .07; sun.shadow.radius = 2.5;
  const hemi = new THREE.HemisphereLight(0xcfe2ff, 0xf3c48f, 1.35); group.add(hemi); scene.fog = new THREE.Fog(0xffdcae, 70, 900); if (renderer) renderer.shadowMap.enabled = true;
  const LP = [[sun.color, C(0xffe2b4), C(0xffc09c)], [hemi.color, C(0xe6ebff), C(0xaeaaf4)], [hemi.groundColor, C(0xf3c48f), C(0xcf98a4)], [scene.fog.color, C(0xf6dcb8), C(0xe39ab0)]];

  // ---------- sky ----------
  add(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: SKY, vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }`,
    fragmentShader: GL_SKY + `varying vec3 vD; void main(){ vec3 d=normalize(vD); vec3 c=skyCol(d); float s=max(dot(d,uSunV),0.); c+=uSunCol*(pow(s,18.)*.16+pow(s,140.)*.35+pow(s,1400.)*.7); c=mix(c,uSunCol*2.2+.5*(1.-uMood),smoothstep(.99905,.99930,s)); gl_FragColor=vec4(c,1.); ${OUT} }` }), { name: 'sky', cull: false, order: 5 });
  { // clouds: curved cards on the unit sphere, slowly rotating
    const RECT = CLOUDS, geos = [], cg = (az, el, w, [x0, y0, x1, y1], W, H, flip, op) => { const h = w * (y1 - y0) / (x1 - x0), nx = 8, ny = 4, P = [], uv = [], I = [], A = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx, v = j / ny; P.push(...azel(az + (u - .5) * w / Math.cos((el + h * .3) * D2R), el + v * h).toArray()); const uu = flip ? 1 - u : u; uv.push(lerp(x0, x1, uu) / W, 1 - lerp(y1, y0, v) / H); A.push(op, v); if (i < nx && j < ny) { const a = j * (nx + 1) + i; I.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aA', new THREE.Float32BufferAttribute(A, 2)); g.setIndex(I); return g; };
    const mk = (list, t, W, H, rects, order, name, thin) => add(mergeGeometries(list.map(([az, el, w, k, f, o = 1]) => cg(az, el, w, rects[k], W, H, f, o))), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...SKY, ...pick('uCloudL', 'uCloudS'), tC: { value: t }, uSpd: { value: thin ? .0011 : .0019 } }, vertexShader: `attribute vec2 aA; varying vec2 vU,vA; varying vec3 vD; uniform float uTime,uSpd; void main(){ vU=uv; vA=aA; float a=uTime*uSpd,c=cos(a),s=sin(a); vD=vec3(c*position.x-s*position.z,position.y,s*position.x+c*position.z); vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*vD,1.); gl_Position=p.xyww; }`,
      fragmentShader: GL_SKY + `uniform sampler2D tC; uniform vec3 uCloudL,uCloudS; varying vec2 vU,vA; varying vec3 vD; void main(){ vec4 t=texture2D(tC,vU); vec3 d=normalize(vD); float s=pow(max(dot(d,uSunV),0.),6.); ${thin ? `vec3 c=mix(uCloudL,uGlow,.25+s*.4)*1.04; float a=t.a*vA.x;` : `float L=smoothstep(.44,.95,t.r); vec3 c=mix(mix(uCloudS,uHor,(1.-vA.y)*.42),uCloudL,L); c=mix(c,uGlow*1.12,s*(.25+.5*L)); float hz=exp(-max(d.y,0.)*11.); c=mix(c,skyCol(d),hz*.62); float a=t.a*vA.x;`} if(a<.004) discard; gl_FragColor=vec4(c,a); ${OUT} }` }), { name, cull: false, order });
    mk([[-20, 34, 74, 0, 0, .55], [70, 42, 80, 1, 0, .5], [165, 36, 84, 0, 1, .5], [-110, 44, 78, 1, 1, .45]], tCi, 1536, 1024, [[20, 40, 1516, 470], [20, 520, 1516, 980]], -10, 'cirrus', true);
    mk([[-48, 5, 34, 1, 0], [-15, 9, 21, 3, 1, .95], [8, 4, 25, 5, 0], [27, 14, 13, 4, 0, .95], [62, 3, 26, 0, 1], [46, 2, 24, 3, 0, .9], [92, 4, 34, 1, 1], [118, 8, 24, 5, 0], [146, 7, 26, 0, 0], [172, 13, 30, 1, 0], [205, 9, 34, 5, 1], [232, 8, 26, 0, 1], [254, 6, 34, 1, 1], [282, 5, 26, 2, 0], [-2, 22, 15, 4, 1, .9], [-66, 21, 20, 2, 1, .95], [104, 24, 18, 4, 0, .9], [222, 26, 22, 3, 0, .9], [300, 12, 22, 3, 1, .9]], tCl, 1536, 1024, RECT, -9, 'clouds', false);
  }

  // ---------- painted horizon bands ----------
  const bandMat = (t, lm, ch) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...SKY, ...pick('uTint'), uLM: { value: lm ? U[lm].value : null }, tP: { value: t } }, vertexShader: `attribute vec3 aH; varying vec2 vU; varying vec3 vH; varying vec3 vW; void main(){ vU=uv; vH=aH; vW=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: GL_SKY + `uniform sampler2D tP,uLM; uniform vec3 uTint; varying vec2 vU; varying vec3 vH; varying vec3 vW; void main(){ vec4 t=texture2D(tP,vU); float fw=vH.z<.005?vH.z:mix(max(.09,vH.z),vH.z,smoothstep(.10,.24,vU.y)); float a=t.a*smoothstep(0.,fw,vU.x)*smoothstep(1.,1.-fw,vU.x); if(a<.01) discard; vec3 c=t.rgb*uTint; vec3 h=skyCol(normalize(vec3(vW.x,8.,vW.z))); float hz=clamp(vH.x+.30*exp(-vH.y*7.),0.,1.); c=mix(c,h,hz*(1.+.12*uMood)); ${ch ? `float l=${ch === 'dh' ? 'smoothstep(.10,.075,vU.y)*smoothstep(.38,.7,t.r)*.8' : 'texture2D(uLM,vU).r'}; float tw=.85+.15*sin(uTime*1.7+vU.x*900.+vU.y*300.); c=mix(c,vec3(2.0,1.12,.42),l*tw*smoothstep(.2,1.,uMood)*.9);` : ''} gl_FragColor=vec4(c,a); ${OUT} }` });
  const BW = { wk: [-58, -9, 440], dh: [-14, 33, 480] }, aspect = 718 / 2172;
  const band = (az0, az1, R, { ys = 1, flip = 0, haze = .1, y0 = WATER_Y, fade = .012 } = {}) => { const n = 28, H = (az1 - az0) * D2R * R * aspect * ys, P = [], uv = [], A = [], I = []; for (let i = 0; i <= n; i++) for (const v of [0, 1]) { const u = i / n, d = azel(lerp(az0, az1, u), 0); P.push(d.x * R, y0 + v * H, d.z * R); uv.push(flip ? 1 - u : u, v); A.push(haze, v, fade); if (i < n && !v) { const a = i * 2; I.push(a, a + 2, a + 3, a, a + 3, a + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aH', new THREE.Float32BufferAttribute(A, 3)); g.setIndex(I); return g; };
  add(mergeGeometries([band(66, 132, 640, { ys: .36, haze: .62, flip: 1, fade: .22 }), band(206, 304, 620, { ys: .42, haze: .42, flip: 1, fade: .16 }), band(108, 170, 620, { ys: .5, haze: .45, fade: .16 }), band(143, 218, 560, { ys: .62, haze: .2, fade: .1 })]), bandMat(tKo), { name: 'mountains', order: -7 });
  add(band(...BW.dh, { haze: .1, fade: .004 }), bandMat(tDH, null, 'dh'), { name: 'diamondhead', order: -6 });
  const F = { fade: .03 }; add(mergeGeometries([band(148, 178, 500, { haze: .22, ...F }), band(208, 236, 510, { haze: .26, ...F }), band(268, 306, 500, { haze: .26, flip: 1, ...F })]), bandMat(tTw, 'uL3', 'r'), { name: 'towers', order: -5.5 });
  add(mergeGeometries([band(110, 154, 505, { haze: .3, ...F }), band(171, 214, 470, { haze: .13, flip: 1, ...F }), band(229, 275, 480, { haze: .2, ...F })]), bandMat(tT2, 'uL2', 'r'), { name: 'city', order: -5 });
  add(band(...BW.wk, { haze: .06 }), bandMat(tWk, 'uLi', 'r'), { name: 'waikiki', order: -4 });

  // ---------- terrain ----------
  const shade = []; let terrain; // shade: [x,z,radius,strength] soft baked shade under trees outside the shadow map
  { const line = (a, b, stop0, stop1) => { const s = low ? 1.5 : 1, o = []; for (let x = -36; x <= 36.01; x += s) o.push(x); let st = s, x = 36; while (x < b) { st *= stop1; x = Math.min(b, x + st); o.push(x); } st = s; x = -36; while (x > a) { st *= stop0; x = Math.max(a, x - st); o.unshift(x); } return o; }, X = line(-560, 90, low ? 1.13 : 1.07, 1.05), Z = line(-112, 560, 1.05, low ? 1.13 : 1.045), P = [], I = [], nx = X.length;
    for (let j = 0; j < Z.length; j++) for (let i = 0; i < nx; i++) { P.push(X[i], heightAt(X[i], Z[j]), Z[j]); if (i < nx - 1 && j < Z.length - 1) { const a = j * nx + i; I.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff }); m.onBeforeCompile = s => { Object.assign(s.uniforms, SKY, pick('uSand', 'uWat')); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; attribute float aS; varying float vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=position; vS=aS;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying float vS; uniform sampler2D uSand,uWat;` + GL_SKY + GL_LAYOUT + `\nvec3 gN; float gWet,gFilm;\n#define HX(h) vec3(h)`)
        .replace('#include <color_fragment>', `
vec2 P=vWP.xz; float dS=shoreD(P), vd=length(cameraPosition-vWP), nearK=1./(1.+vd*vd*.0009);
vec3 s1=texture2D(uSand,P/7.3).rgb, s2=texture2D(uSand,mat2(.80,.60,-.60,.80)*P/19.7+.37).rgb; float mac=texture2D(uSand,P/83.+.2).b*.6+texture2D(uSand,mat2(.6,-.8,.8,.6)*P/171.).b*.4;
float hgt=s1.b*.62+s2.b*.38;
vec3 col=mix(vec3(.93,.655,.355),vec3(1.05,.835,.505),smoothstep(.10,.80,mix(.52,hgt,.35+.65*nearK))); col=mix(col,vec3(1.08,.88,.58),smoothstep(.45,.75,mac)*.5); col*=mix(vec3(1.),vec3(.95,.915,.90),smoothstep(.55,.3,mac));
float sw=swash(P.x), wetN=(s2.b-.5)*.9; gWet=smoothstep(-5.2,-2.9,dS+wetN); gFilm=smoothstep(-2.9,-1.7,dS+wetN*.4);
col=mix(col,vec3(.62,.40,.225),gWet*.66); col=mix(col,vec3(.45,.30,.20),gFilm*.45);
float foamMark=smoothstep(.10,.0,abs(dS+3.0+.35*sin(P.x*.21)+.2*sin(P.x*.63)+wetN*.7))*.35; col=mix(col,vec3(1.,.93,.82),foamMark*(1.-gFilm));
float lw=lawnD(P,dS)+(s2.b-.5)*2.6+(s1.b-.5)*1.; float grass=smoothstep(-.15,.35,lw);
vec3 gc=mix(vec3(.105,.235,.045),vec3(.27,.43,.085),smoothstep(.25,.75,s2.b*.5+mac*.5)); gc=mix(gc,vec3(.40,.47,.12),smoothstep(.55,.8,texture2D(uSand,P/41.).b)*.45); gc*=.86+.28*s1.b;
col=mix(col,vec3(.52,.36,.17),smoothstep(-1.2,-.1,lw)*.45*(1.-grass)); col=mix(col,gc,grass);
vec2 nn=(s1.rg-.5)*.72*nearK+(s2.rg-.5)*.50; nn*=(1.-gFilm*.8)*mix(1.,.5,grass); gN=normalize(vec3(nn.x,1.,nn.y));
diffuseColor.rgb=col;`)
        .replace('#include <normal_fragment_maps>', `vec3 wN=normalize(inverseTransformDirection(normal,viewMatrix)+vec3(gN.x,0.,gN.z)); normal=normalize((viewMatrix*vec4(wN,0.)).xyz);`)
        .replace('#include <opaque_fragment>', `
float litK=saturate(dot(reflectedLight.directDiffuse,vec3(1.))/max(.02,dot(diffuseColor.rgb,vec3(1.)))*1.9); outgoingLight*=mix(vec3(1.0,.84,.86),vec3(1.),litK);
vec3 vv=normalize(vWP-cameraPosition); vec3 rr=reflect(vv,normalize(vec3(gN.x*.25,1.,gN.z*.25))); rr.y=abs(rr.y); float fr=pow(1.-saturate(-vv.y),3.); outgoingLight=mix(outgoingLight,mix(skyCol(rr),uHor,.45)*vec3(1.,.93,.86),gWet*(.10+.42*gFilm)*fr);
float cs=smoothstep(.58,.8,texture2D(uWat,P/210.+uTime*.0021).b*.5+texture2D(uSand,P/260.-uTime*.0012).b*.5); outgoingLight*=1.-.07*cs; outgoingLight*=mix(vec3(1.),vec3(.40,.47,.58),smoothstep(.05,.9,vS+(s2.b-.5)*.3*step(.01,vS)));
#include <opaque_fragment>`); }; m.customProgramCacheKey = () => 'worldsand1'; terrain = add(g, m, { name: 'terrain', recv: true });
  }

  // ---------- water ----------
  { const g = new THREE.CircleGeometry(1400, 72); g.rotateX(-Math.PI / 2); g.translate(0, WATER_Y, 0); const segs = BREAK.map((b, i) => b && BREAK[i + 1] ? [b, BREAK[i + 1]] : 0).filter(s => s);
    const rad = a => a.map(v => (+v).toFixed(5)).join(','), bandR = ([a, b, R]) => rad([a * D2R, b * D2R, Math.atan2((b - a) * D2R * R * aspect, R)]);
    add(g, new THREE.ShaderMaterial({ transparent: true, uniforms: { ...SKY, ...pick('uWat', 'uShal', 'uLag', 'uDeep', 'uDH', 'uWk', 'uLi', 'uTint') }, defines: low ? { LOW: 1 } : {}, vertexShader: `varying vec3 vW; void main(){ vW=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: GL_SKY + `uniform sampler2D uWat,uDH,uWk,uLi; uniform vec3 uShal,uLag,uDeep,uTint; varying vec3 vW;` + GL_LAYOUT + `
float seg(vec2 p,vec2 a,vec2 b){ vec2 q=p-a,e=b-a; return length(q-e*clamp(dot(q,e)/dot(e,e),0.,1.)); }
vec4 bandS(sampler2D t,float az,float el,vec3 r){ vec2 u=vec2((az-r.x)/(r.y-r.x),el/r.z); float k=step(0.,u.x)*step(u.x,1.)*step(u.y,1.); return textureLod(t,clamp(u,.002,.998),4.2)*k; }
void main(){ vec2 p=vW.xz; float d=shoreD(p), t=uTime; float lead=d+swash(p.x)+(texture2D(uWat,p*.21+t*.01).b-.4)*.55; if(lead<0.) discard;
 vec3 V=cameraPosition-vW; float dist=length(V); V/=dist;
 vec3 a=texture2D(uWat,p*.085+t*vec2(.011,.017)).rgb, b=texture2D(uWat,mat2(.8,.6,-.6,.8)*p*.047-t*vec2(.009,.006)).rgb;
 #ifndef LOW
 vec3 c3=texture2D(uWat,mat2(.35,.94,-.94,.35)*p*.013+t*.0035).rgb;
 #else
 vec3 c3=b;
 #endif
 vec2 n=(a.rg-.5)*.55+(b.rg-.5)*.7+(c3.rg-.5)*.6; float calm=mix(1.35,.8,smoothstep(90.,60.,length(p*vec2(.6,1.)))); n*=1./(1.+dist*.004); vec3 N=normalize(vec3(n.x*.30*calm,1.,n.y*.42*calm));
 float bw=1e3; `+ (low ? '' : segs.map(([a, b]) => `bw=min(bw,seg(p,vec2(${a.map(v => v.toFixed(1))}),vec2(${b.map(v => v.toFixed(1))})));`).join('')) + `
 // body colour: shallow turquoise, lagoon, deep channel, ocean
 float dd=d+(c3.b-.4)*9.; vec3 col=mix(uShal,uLag,smoothstep(1.,13.,dd)); col=mix(col,mix(uLag,uDeep,.62),smoothstep(12.,42.,dd)); col=mix(col,uDeep,smoothstep(38.,80.,dd)); col=mix(col,uDeep*vec3(.72,.84,.98),smoothstep(75.,240.,dd));
 col*=.90+.34*smoothstep(-.35,.45,n.y+n.x*.5);
 // caustic lace over the shallows
 float lace=min(a.b,texture2D(uWat,p*.10-t*vec2(.013,.008)+.4).b); col+=vec3(.75,1.,.85)*smoothstep(.22,.62,lace)*.34*smoothstep(26.,4.,d)*(1.-.4*uMood);
 // sky, sun and city reflection
 float ndv=max(dot(N,V),0.), F=.05+.95*pow(1.-ndv,4.); vec3 R=reflect(-V,normalize(N*vec3(1.6,1.,2.2))); R.y=sqrt(R.y*R.y+.0032); vec3 rc=skyCol(normalize(vec3(R.x,R.y*1.25+.05,R.z)));
 float az=atan(R.x,-R.z), el=atan(R.y,length(R.xz)); vec3 hz=skyCol(normalize(vec3(R.x,.02,R.z)));
 vec4 q=bandS(uDH,az,el,vec3(${bandR(BW.dh)})); rc=mix(rc,mix(q.rgb*uTint,hz,.22),q.a*.62); vec4 w=bandS(uWk,az,el,vec3(${bandR(BW.wk)})); rc=mix(rc,mix(w.rgb*uTint,hz,.12),w.a*.68);
 rc+=vec3(2.,1.1,.45)*textureLod(uLi,clamp(vec2((az+${(-BW.wk[0] * D2R).toFixed(4)})/${((BW.wk[1] - BW.wk[0]) * D2R).toFixed(4)},el/${Math.atan((BW.wk[1] - BW.wk[0]) * D2R * aspect).toFixed(4)}),0.,1.),3.).r*step(.5,w.a)*uMood*1.6;
 col=mix(col,rc,min(F,.60)*smoothstep(-1.,10.,d));
 // glitter path + star glints
 vec3 H=normalize(V+uSunV); float azs=max(dot(normalize(R.xz),normalize(uSunV.xz)),0.); float path=pow(azs,60.)*smoothstep(8.,60.,dist);
 vec3 e1=texture2D(uWat,vec2(p.x*.030+t*.004,p.y*.085-t*.012)).rgb, e2=texture2D(uWat,vec2(p.x*.0085-t*.002,p.y*.026+t*.004)).rgb; float far1=smoothstep(35.,90.,dist), far2=smoothstep(130.,300.,dist); float gv=mix(mix(a.r*.5+b.g*.5,e1.g*.6+c3.r*.4,far1),e2.g*.7+c3.g*.3,far2);
 float gl=smoothstep(.53,.62,gv); col+=uSunCol*(path*gl*1.25+path*.10); col+=mix(uSunCol,vec3(1.,.97,.9),.4)*pow(azs,5.)*smoothstep(.63,.70,gv)*.6*(1.-far2*.7);
 // long anime light streaks on open water
 float st=texture2D(uWat,vec2(p.x*.006+t*.002,p.y*.05-t*.004)).b*texture2D(uWat,vec2(p.x*.013-t*.003,p.y*.031)).b; col+=uHor*smoothstep(.16,.42,st)*.10*smoothstep(20.,90.,d)*smoothstep(60.,140.,dist);
 // foam: lapping edge, trailing lace, two rolling lines, breakwater wash
 float ns=texture2D(uWat,p*.16+t*vec2(.004,-.012)).b, edge=smoothstep(.62,.10,lead+(ns-.4)*.55); float trail=smoothstep(.34,.62,ns)*smoothstep(5.2,.5,lead);
 float ph=fract((d+2.*sin(p.x*.06+1.))/13.+t*.052), amp=smoothstep(1.,4.,d)*smoothstep(17.,8.,d); float roll=smoothstep(.10,.0,abs(ph-.5+(ns-.4)*.10))*smoothstep(.25,.5,texture2D(uWat,vec2(p.x*.017,t*.006)).b+.12)*amp;
 float back=smoothstep(.5,.0,fract(ph+.5))*amp; col+=vec3(.5,.9,.8)*back*.10;
 float wash=smoothstep(4.2,2.1,bw+(ns-.4)*3.+.5*sin(t*.8+p.x*.2))*.85; float foam=clamp(max(max(edge,trail*.62),max(roll*.85,wash)),0.,1.);
 vec3 fc=mix(vec3(1.,.985,.94),vec3(1.,.80,.82),uMood*.75); col=mix(col,fc,foam);
 float al=max(foam,mix(.30,1.,smoothstep(.0,9.,d+1.6)))*smoothstep(0.,.12,lead);
 col=mix(col,skyCol(normalize(vec3(-V.x,.015,-V.z))),smoothstep(160.,1100.,dist)*.72); gl_FragColor=vec4(col,al); ${OUT} }` }), { name: 'water', order: -8, cull: false });
  }

  // ---------- instancing + wind ----------
  const windVS = (s, inst) => { s.uniforms.uTime = U.uTime; s.uniforms.uWind = U.uWind; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aW; uniform float uTime,uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
{ ${inst ? 'vec3 ip=instanceMatrix[3].xyz;' : 'vec3 ip=vec3(0.);'} float ph=ip.x*.13+ip.z*.17, g=.6+.4*sin(uTime*.31+ph*.5); transformed.x+=aW.x*(.16+.22*sin(uTime*.95+ph))*g*uWind; transformed.z+=aW.x*.14*sin(uTime*.73+ph*1.7)*uWind;
 transformed+=aW.y*uWind*g*vec3(.10*sin(uTime*2.3+ph+position.z*1.3),.17*sin(uTime*2.9+ph+position.x*1.1+position.z*.7),.10*cos(uTime*2.1+position.x*1.3)); }`); };
  const windMat = (o, key) => { const m = toonMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o }), pre = m.onBeforeCompile; m.onBeforeCompile = s => { pre(s); windVS(s, true); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);'); }; m.customProgramCacheKey = () => 'wtoon' + key; return m; };
  const windDepth = o => { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide, ...o }); m.onBeforeCompile = s => windVS(s, true); m.customProgramCacheKey = () => 'wdepth' + (o?.map ? 1 : 0); return m; };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), one = C(0xffffff);
  const inst = (g, m, list, { cast = false, recv = false, depth, name = '' } = {}) => { if (!list.length) return; const o = new THREE.InstancedMesh(g, m, list.length); list.forEach((t, i) => { const s = t.s ?? 1; M.compose(V(t.x, t.y ?? heightAt(t.x, t.z), t.z), Q.setFromEuler(E.set(t.rx || 0, t.ry || 0, t.rz || 0, 'YXZ')), V(s * (t.sx || 1), s * (t.sy || 1), s)); o.setMatrixAt(i, M); if (t.c) o.setColorAt(i, t.c); else if (list.some(q => q.c)) o.setColorAt(i, one); }); o.castShadow = cast; o.receiveShadow = recv; if (depth) o.customDepthMaterial = depth; o.name = name; o.computeBoundingSphere(); o.boundingSphere.radius += 1; group.add(o); return o; };
  const trees = [], blockers = [], block = (x, z, r) => blockers.push({ x, z, r }), R = rand(11);

  // ---------- palms ----------
  { const mat = windMat({ rim: .05, shade: 0x86a07c }, 'palm'), dep = windDepth(), G = [[1, 8.2, 3.1], [2, 6.6, 2.0], [3, 9.8, 2.2]].map(a => palmGeo(...a, ...(low ? [12, 10] : []))), far = low ? palmGeo(4, 8.4, 1.8, 10, 7) : palmGeo(4, 8.4, 1.8, 12, 9);
    // near rim: [x,z,variant,lean heading (deg from +X towards -Z),scale]
    const near = [[30.5, -14, 0, 150, 1], [33.5, -9, 2, 120, .95], [36, -17, 1, 75, 1.05], [32.5, 9, 1, 160, 1], [31, 20, 0, 200, .95], [36, 14, 2, 100, 1], [-31.5, -11.5, 2, 50, .92], [-34.5, -6, 0, 20, 1], [-36, -17, 1, 80, 1], [-32, 13, 1, 10, 1.05], [-30, 21, 0, 330, .95], [-37, 6, 2, 60, 1], [19, 31, 2, 210, .9], [-9, 34, 0, 260, .9]];
    for (const [i, g] of G.entries()) for (const sd of [1, -1]) inst(g, mat, near.filter(n => n[2] === i && (n[0] > 0 ? 1 : -1) === sd).map(([x, z, , a, s]) => (block(x, z, .45), { x, z, ry: a * D2R, s, y: heightAt(x, z) - .1 })), { cast: true, depth: dep, name: 'palmsNear' });
    // arena palms: short, leaning a little, no cast shadow (shade.js draws the shade straight under the crown where it heals)
    const ag = palmGeo(7, 6.1, 1.5, ...(low ? [12, 10] : [])), arena = [[-13, -7, 35, 1], [13.5, 5, 205, 1.06], [-8.5, 14.5, 330, 1.02], [10, -14.5, 120, .98]];
    inst(ag, mat, arena.map(([x, z, a, s]) => { const ry = a * D2R, L = (1.5 + Math.sin(3.1) * .22) * s; block(x, z, .3); trees.push({ x, z, sx: x + Math.cos(ry) * L, sz: z - Math.sin(ry) * L, top: 5.6 * s }); return { x, z, ry, s, y: heightAt(x, z) - .1 }; }), { name: 'palmsArena' });
    const park = [], left = []; for (let i = 0; i < (low ? 14 : 27); i++) { const x = lerp(-62, 58, R()), z = 38 + R() * 62; if (Math.abs(x) < 6 && z < 50) continue; park.push({ x, z, ry: R() * 6.28, s: .85 + R() * .5 }); } for (let i = 0; i < (low ? 9 : 17); i++) { const x = -50 - R() * 62, z = lerp(-58, 34, R()); if (shoreD(x, z) < -7) left.push({ x, z, ry: R() * 6.28, s: .85 + R() * .5 }); }
    for (const p of [...park, ...left]) shade.push([p.x - 1.5, p.z, 3.4 * p.s, .55]); inst(far, mat, park, { name: 'palmsPark' }); inst(far, mat, left, { name: 'palmsLeft' }); }
  // ---------- shade trees + shrubs ----------
  { const o = { map: tLeaf, alphaTest: .45 }, leaf = windMat({ ...o, rim: .04, shade: 0x7fa08a }, 'leaf'), dep = windDepth(o), bark = toonMaterial({ vertexColors: true, rim: .15 }), T = [monkeypod(21, low), monkeypod(33, low)], L = [[-24, 44, 1.15], [8, 50, 1.3], [34, 43, 1.1], [-46, 38, 1.2], [-52, 8, 1.15], [-58, -16, 1.1], [52, 60, 1.2], [-8, 72, 1.35], [28, 78, 1.3], [-38, 74, 1.4], [-78, 30, 1.4], [-82, -10, 1.3], [-92, -38, 1.3]];
    for (let i = 0; i < 16; i++) L.push([lerp(-130, 62, (i + R() * .6) / 16), 104 + R() * 46, 1.4 + R() * .5]); for (let i = 0; i < 6; i++) L.push([-118 - R() * 40, lerp(-66, 80, i / 5), 1.5 + R() * .4]);
    for (const [x, z, sc] of L) shade.push([x - 3, z, 7.2 * sc, 1]);
    T.forEach(([c, b], k) => { for (const f of [a => a[1] > 34, a => a[1] <= 34]) { const l = L.filter((a, i) => i % 2 === k && f(a)).map(([x, z, s]) => ({ x, z, s, ry: x * 1.7 + z, sy: .92 + (x * 7 % 3) * .05 })); inst(c, leaf, l, { name: 'canopy' }); inst(b, bark, l, { name: 'trunks' }); } });
    const sh = canopyGeo(8, [[0, .45, 0, .8], [.75, .35, .3, .6], [-.6, .35, -.35, .65]], { cards: low ? 10 : 15, size: 1.15, cell: 1, dark: 0x3c8040, light: 0xb7d863, ymin: 0, ymax: 1.1 }), S = [];
    for (let i = 0; i < (low ? 40 : 84); i++) { let x, z; if (i % 3) { x = lerp(-58, 64, R()); z = 33.5 + 1.5 * Math.sin(x * .11) + .8 * Math.sin(x * .37 + 2) + R() * 3; if (Math.abs(x) < 4) continue; } else { x = (R() < .55 ? -1 : 1) * (38 + R() * 16); z = lerp(-20, 30, R()); if (shoreD(x, z) > -8) continue; } S.push({ x, z, s: .7 + R() * .75, ry: R() * 6.28, y: heightAt(x, z) - .1 }); }
    inst(sh, leaf, S, { cast: false, name: 'shrubs' }); void dep; }
  // ---------- grass tufts ----------
  { const T = new Tris(), r = rand(5), up = V(0, 1, .2).normalize(), a = C(0x5d8c33), b = C(0xb9d25c); for (let i = 0; i < 6; i++) { const q = r() * 6.28, o = V((r() - .5) * .4, 0, (r() - .5) * .4), s = V(Math.cos(q) * .05, 0, Math.sin(q) * .05), h = .22 + r() * .2; T.v(o.clone().sub(s), up, a, 0, 0); T.v(o.clone().add(s), up, a, 0, 0); T.v(o.clone().add(V((r() - .5) * .24, h, (r() - .5) * .24)), up, b, .12, .35); }
    const L = []; let n = low ? 900 : 3100; for (let i = 0; i < n; i++) { const x = lerp(-60, 60, R()), z = 31 + Math.pow(R(), 1.7) * 34; if (lawnD(x, z) > .1) L.push({ x, z, ry: R() * 6.28, s: .8 + R() * .8 }); } inst(T.build(), windMat({ rim: 0, shade: 0xa8c4a0 }, 'grass'), L, { name: 'grass' }); }
  // ---------- lava rock ----------
  { const mat = toonMaterial({ vertexColors: true, rim: .3, rimColor: 0xffc890, shade: 0x8a7aa8 }), L = [[], [], []], cols = [C(0x3f383c), C(0x4d4343), C(0x352f36), C(0x5a4b46)]; let k = 0;
    for (let i = 0; i < BREAK.length - 1; i++) { const a = BREAK[i], b = BREAK[i + 1]; if (!a || !b) continue; const n = Math.hypot(b[0] - a[0], b[1] - a[1]), st = low ? 1.4 : .82; for (let t = 0; t < n; t += st) { const u = t / n, o = (R() + R() - 1) * 2.7, dx = (b[0] - a[0]) / n, dz = (b[1] - a[1]) / n, s = (low ? 1.35 : 1.12) * (.75 + R() * .75); L[k++ % 3].push({ x: lerp(a[0], b[0], u) - dz * o, z: lerp(a[1], b[1], u) + dx * o, y: WATER_Y + .85 - Math.abs(o) * .42 + R() * .35, s, rx: R() * 3, ry: R() * 6, rz: R(), c: cols[(R() * 4) | 0] }); } }
    for (const [x, z, n, w] of [[41, -29, 7, 3], [-44, -31, 8, 4], [47, -33, 6, 3], [-37, -34, 5, 2.5], [39, 4, 4, 1.6], [-41, 24, 5, 2]]) for (let i = 0; i < n; i++) { const px = x + (R() - .5) * w * 2, pz = z + (R() - .5) * w; L[k++ % 3].push({ x: px, z: pz, y: heightAt(px, pz) + .1, s: .4 + R() * .9, rx: R(), ry: R() * 6, c: cols[(R() * 4) | 0] }); }
    L.forEach((l, i) => inst(rockGeo(40 + i, low ? 0 : 1), mat, l, { name: 'rocks' })); }
  // ---------- props ----------
  const flames = [], lamps = [];
  { const B = new Bag(), wood = 0xb98a5c, woodD = 0x8d6544, white = 0xf6ead6, coral = 0xff7a5c, teal = 0x35b8b0, sun_ = 0xffc64a, navy = 0x2f4d7c;
    { const m = at(-21.5, -26.8, 2.75); block(-21.5, -26.8, 2.2); for (const x of [-1.1, 1.1]) for (const z of [-1, 1]) B.add(cyl(.09, .11, 2.4, 6), woodD, { p: [x, 1.05, z], r: [z * .05, 0, -x * .05] }, m); for (const s of [-1, 1]) { B.add(box(.09, 2.5, .09), wood, { p: [1.14 * s, 1.1, 0], r: [.72, 0, 0] }, m); }
      B.add(box(3, .16, 3), wood, { p: [0, 2.2, 0] }, m); B.add(box(2.1, .95, 2), 0xffd668, { p: [0, 2.75, -.35] }, m); for (const x of [-1, 1]) for (const z of [-1.3, .6]) B.add(box(.13, 1.75, .13), white, { p: [x, 3.1, z] }, m); B.add(box(2.12, .1, 2.04), white, { p: [0, 3.24, -.35] }, m); B.add(box(1.85, .7, 1.7), 0x4a5f73, { p: [0, 3.55, -.35] }, m); B.add(box(2.9, .16, 2.9), coral, { p: [0, 4.12, -.2], r: [-.09, 0, 0] }, m); B.add(box(2.6, .1, 2.6), white, { p: [0, 4.0, -.2], r: [-.09, 0, 0] }, m);
      for (const s of [-1, 1]) { B.add(box(.07, .07, 2.8), white, { p: [1.42 * s, 2.95, 0] }, m); for (const z of [-1.35, 0, 1.35]) B.add(box(.08, .8, .08), white, { p: [1.42 * s, 2.58, z] }, m); } B.add(box(.07, .07, 1), white, { p: [-.95, 2.95, 1.4], r: [0, 1.57, 0] }, m); B.add(box(.07, .07, 1), white, { p: [.95, 2.95, 1.4], r: [0, 1.57, 0] }, m);
      for (const s of [-1, 1]) B.add(box(.09, 3, .09), wood, { p: [.42 * s, 1.0, 2.25], r: [-.62, 0, 0] }, m); for (let i = 0; i < 7; i++) B.add(box(.86, .06, .16), wood, { p: [0, .15 + i * .32, 2.98 - i * .232] }, m);
      B.add(new THREE.TorusGeometry(.3, .09, 8, 18), (x, y) => Math.abs(Math.atan2(y, x)) % 1.571 > .785 ? white : coral, { p: [.55, 2.72, .72] }, m); B.add(cyl(.03, .04, 2.2, 6), white, { p: [-1.1, 5.1, -1.2] }, m); B.add(box(.9, .5, .03, .01), (x) => x > 0 ? coral : sun_, { p: [-.63, 5.9, -1.2], r: [0, .1, .05] }, m); B.add(box(.5, 1.9, .1, .05), coral, { p: [1.62, 1.2, .2], r: [0, .2, .2] }, m); }
    const umb = (x, z, a, b, ry = 0, tilt = .18) => { const m = at(x, z, ry); B.add(cyl(.035, .035, 2.5, 6), white, { p: [0, 1.15, 0], r: [tilt * .5, 0, 0] }, m); const c = new THREE.ConeGeometry(1.55, .62, 16, 2, true), f = (px, py, pz) => ((Math.atan2(pz, px) + Math.PI) / 6.2832 * 8 | 0) % 2 ? a : b; B.add(c, f, { p: [0, 2.42, .22], r: [tilt, 0, 0] }, m); const c2 = c.clone(); c2.scale(-1, 1, 1); B.add(c2, () => 0xd9a47c, { p: [0, 2.40, .22], r: [tilt, 0, 0], s: .985 }, m); };
    const towel = (x, z, ry, a, b) => { const m = at(x, z, ry, .04); for (let i = 0; i < 7; i++) B.add(box(1.0, .035, .29, .01), i % 2 ? b : a, { p: [0, 0, (i - 3) * .28] }, m); B.add(cyl(.12, .12, .8, 10), b, { p: [0, .12, -.85], r: [0, 0, 1.571] }, m); };
    const cooler = (x, z, ry, c) => { const m = at(x, z, ry); B.add(box(.75, .42, .46, .05), c, { p: [0, .22, 0] }, m); B.add(box(.79, .13, .5, .05), white, { p: [0, .48, 0] }, m); B.add(box(.5, .04, .04, .015), white, { p: [0, .62, 0] }, m); };
    const board = (x, z, ry, a, b, lean) => { const g = new THREE.SphereGeometry(1, 14, 10), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i); P.setXYZ(i, P.getX(i) * .29 * (1 - .15 * y), y * 1.35, P.getZ(i) * .055); } g.computeVertexNormals(); B.add(g, (px, py) => Math.abs(px) < .035 ? white : Math.abs(py - .35) < .16 ? b : a, { p: [0, 1.15, 0], r: [lean, 0, 0] }, at(x, z, ry)); };
    const chair = (x, z, ry, c) => { const m = at(x, z, ry); B.add(box(.62, .06, .6), c, { p: [0, .3, 0], r: [-.12, 0, 0] }, m); B.add(box(.62, .85, .06), c, { p: [0, .68, -.42], r: [-.42, 0, 0] }, m); for (const s of [-1, 1]) { B.add(box(.05, .55, .05), white, { p: [.33 * s, .22, .22], r: [.25, 0, 0] }, m); B.add(box(.05, .55, .05), white, { p: [.33 * s, .22, -.22], r: [-.25, 0, 0] }, m); B.add(box(.06, .05, .62), white, { p: [.34 * s, .52, 0] }, m); } };
    umb(33, -2, coral, white, .4); towel(31.6, -3.6, .5, 0xffe3b0, coral); towel(34.8, -3.8, .3, teal, white); cooler(32.4, .1, .7, coral); chair(35.4, .4, -1.5, teal); umb(-32.5, 1, teal, white, 2.4); towel(-31.4, 2.9, -.5, 0xfff0cf, teal); cooler(-33.6, 2.9, .2, 0x4c9fd8); chair(-34.6, -1, 1.6, sun_); umb(-14, 31, sun_, white, .9); towel(-12, 30.4, 1.2, coral, 0xffe3b0); towel(-16, 30.7, 1.9, 0x7ab8e8, white); umb(12.5, 32, coral, sun_, 2.2); cooler(10.6, 30.8, .3, teal); chair(14.6, 31, 3, coral); chair(16, 31.6, 3.4, sun_);
    { const m = at(28.6, 14.2, -1.35); for (const s of [-1, 1]) B.add(cyl(.06, .07, 1.6, 6), woodD, { p: [s * 1.5, .75, .12] }, m); B.add(box(3.4, .1, .1), wood, { p: [0, 1.42, .12] }, m); const q = [[teal, white], [sun_, coral], [coral, navy], [0xfff1d6, teal]]; q.forEach(([a, b], i) => { const o = V(-1.15 + i * .77, 0, -.12).applyMatrix4(m); board(o.x, o.z, -1.35, a, b, .13); }); block(28.6, 14.2, 1.6); }
    { const m = at(-24.6, 21.2, .7); block(-24.6, 21.2, .9); B.add(cyl(1.15, 1.25, .16, 16), 0xd8c3a2, { p: [0, .06, 0] }, m); B.add(cyl(.13, .17, 2.6, 10), teal, { p: [0, 1.3, 0] }, m); B.add(cyl(.2, .2, .12, 10), white, { p: [0, 2.62, 0] }, m); for (const a of [0, 2.09, 4.19]) { B.add(cyl(.035, .035, .55, 6), 0xd9dfe2, { p: [Math.cos(a) * .28, 2.4, Math.sin(a) * .28], r: [Math.sin(a) * 1.25, 0, -Math.cos(a) * 1.25] }, m); B.add(cyl(.11, .06, .09, 8), 0xd9dfe2, { p: [Math.cos(a) * .55, 2.27, Math.sin(a) * .55] }, m); } }
    { // outrigger canoe
      const m = at(27.6, -21.6, -.75, .3), g = new THREE.SphereGeometry(1, 26, 12), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = Math.min(P.getY(i), .25), z = P.getZ(i), k = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(x), 3))); P.setXYZ(i, x * 3.6, y * .42 * k + Math.pow(Math.abs(x), 3.2) * .55, z * .34 * (.25 + .75 * k)); } g.computeVertexNormals(); B.add(g, (x, y) => y > .07 && Math.abs(x) < 3 ? 0x7a4c30 : y > -.05 ? sun_ : 0xc4482f, {}, m);
      const f = new THREE.CapsuleGeometry(.12, 3.8, 4, 8); B.add(f, 0xc4482f, { p: [0, -.12, 1.75], r: [0, 0, 1.571] }, m); for (const x of [-1.15, 1.15]) B.add(cyl(.045, .045, 2.1, 6), wood, { p: [x, .16, .9], r: [1.42, 0, 0] }, m); for (const x of [-1.6, -.5, .6, 1.7]) B.add(box(.24, .05, .6), wood, { p: [x, .13, 0] }, m); block(27.6, -21.6, 2.6); }
    for (let i = 0; i < 12; i++) { const a = [28, 62, 100, 128, 154, 205, 232, 260, 298, 334, -4, 180][i] * D2R; if (i > 9) continue; const x = Math.sin(a) * 29.3, z = -Math.cos(a) * 29.3; if (shoreD(x, z) > -4.4) continue; const m = at(x, z, a); B.add(cyl(.045, .06, 2, 6), woodD, { p: [0, .95, 0] }, m); B.add(cyl(.16, .07, .3, 8), 0x5a3f30, { p: [0, 2.02, 0] }, m); B.add(cyl(.17, .17, .05, 8), sun_, { p: [0, 2.17, 0] }, m); flames.push([x, heightAt(x, z) + 2.14, z]); block(x, z, .3); }
    for (const [x, z] of [[-30, 38], [-4, 41], [22, 38], [44, 36], [-47, 26], [-55, -4], [-16, 58], [20, 62]]) { const m = at(x, z); B.add(cyl(.06, .1, 4.4, 6), 0x41525a, { p: [0, 2.2, 0] }, m); B.add(cyl(.2, .12, .12, 8), 0x41525a, { p: [0, 4.4, 0] }, m); lamps.push({ x, z, y: heightAt(x, z) + 4.68, s: 1 }); }
    for (const [x, z, r] of [[2, 39, .1], [30, 36.5, -.4], [-36, 34, .5]]) { const m = at(x, z, r); B.add(box(2.2, .09, .5), wood, { p: [0, .48, 0] }, m); for (const s of [-.8, .8]) B.add(box(.14, .46, .44), 0xcbbba6, { p: [s, .23, 0] }, m); }
    add(B.build(), toonMaterial({ vertexColors: true, rim: .3 }), { name: 'props', cast: true, recv: true }); }
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff2d8 }); inst(new THREE.IcosahedronGeometry(.24, 1), lampMat, lamps, { name: 'lamps' });
  { const g = new THREE.PlaneGeometry(.62, 1.05); g.translate(0, .42, 0); const ig = new THREE.InstancedBufferGeometry(); ig.index = g.index; ig.attributes = { ...g.attributes }; ig.setAttribute('aO', new THREE.InstancedBufferAttribute(new Float32Array(flames.flat()), 3)); ig.instanceCount = flames.length;
    add(ig, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: pick('uTime', 'uMood', 'uWat'), vertexShader: `attribute vec3 aO; varying vec2 vU; varying float vP; void main(){ vU=uv; vP=aO.x*1.7+aO.z; vec4 mv=viewMatrix*vec4(aO,1.); vec3 up=mat3(viewMatrix)*vec3(0.,1.,0.); mv.xyz+=vec3(position.x,0.,0.)+up*position.y; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D uWat; uniform float uTime,uMood; varying vec2 vU; varying float vP; void main(){ vec2 q=vec2(vU.x*2.-1.,vU.y); float n=texture2D(uWat,vec2(vU.x*.32+vP*.1,vU.y*.25-uTime*.55+vP)).b-.4; q.x+=n*.75*q.y+.12*sin(uTime*5.+vP+q.y*5.)*q.y; float w=.62*pow(1.-q.y,.75)*smoothstep(-.02,.2,q.y); float s=w-abs(q.x); if(s<0.) discard; vec3 c=s>.26-.12*q.y?vec3(1.5,1.25,.6):s>.1?vec3(1.5,.82,.2):vec3(1.25,.36,.10); gl_FragColor=vec4(c*mix(.95,1.7,uMood),1.); ${OUT} }` }), { name: 'flames', cull: false, order: 1 }); }
  // ---------- sailboats + birds ----------
  const boats = (() => { const B = new Bag(), tri = (a, b, c) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...b], 3)); g.computeVertexNormals(); return g; }; for (const [az, r, s, ry, c] of [[52, 190, 1.2, -.7, 0xfff2dd], [66, 260, 1.5, -1.5, 0xffb27a], [36, 300, 1.4, -.3, 0xfff2dd], [-16, 210, .9, .2, 0xffe0c0]]) { const d = azel(az, 0), m = new THREE.Matrix4().compose(V(d.x * r, WATER_Y + .2, d.z * r), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(s, s, s)); B.add(new THREE.SphereGeometry(1, 10, 6), 0xf7efe2, { s: [2.6, .55, .75] }, m); B.add(tri([-.1, .8, 0], [-2.2, 1, .2], [-.05, 7.4, 0]), c, {}, m); B.add(tri([.2, .9, 0], [2.4, .9, .2], [.1, 6.2, 0]), 0xfff6e8, {}, m); B.add(cyl(.05, .05, 7.6, 4), 0x9a7a5c, { p: [0, 3.9, 0] }, m); } return add(B.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { name: 'boats' }); })(); boats.matrixAutoUpdate = true;
  { const n = low ? 7 : 13, g = new THREE.InstancedBufferGeometry(), wing = [0, 0, .16, 0, 0, -.2, .55, 0, -.02, .55, 0, -.02, 0, 0, -.2, 1.15, 0, -.22, 0, 0, .16, .55, 0, .1, .55, 0, -.02]; const P = [...wing]; for (let i = 0; i < wing.length; i += 9) { const m = j => [-wing[i + j], wing[i + j + 1], wing[i + j + 2]]; P.push(...m(0), ...m(6), ...m(3)); } P.push(0, 0, .42, .07, 0, 0, 0, 0, -.45, 0, 0, .42, 0, 0, -.45, -.07, 0, 0); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); const o = []; for (let i = 0; i < n; i++) o.push(R() * 6.28, 34 + R() * 55, 11 + R() * 15, R()); g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(o), 4)); g.instanceCount = n;
    add(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: SKY, vertexShader: `attribute vec4 aB; uniform float uTime; varying float vS; void main(){ float a=aB.x+uTime*(.045+.03*aB.w); vec3 c=vec3(cos(a)*aB.y,aB.z+sin(uTime*.4+aB.x*3.)*1.2,sin(a)*aB.y-45.); float fl=sin(uTime*(5.+aB.w*2.)+aB.x*9.)*(.35+.65*smoothstep(-.2,.6,sin(uTime*.5+aB.x*5.))); vec3 p=position*(1.1+aB.w*.5); p.y+=abs(p.x)*fl*.55+abs(p.x)*.12; vec3 f=vec3(-sin(a),0.,cos(a)), s=vec3(f.z,0.,-f.x); vS=.5+.5*fl; gl_Position=projectionMatrix*viewMatrix*vec4(c+s*p.x+vec3(0.,p.y,0.)+f*p.z,1.); }`, fragmentShader: GL_SKY + `varying float vS; void main(){ gl_FragColor=vec4(mix(vec3(.30,.27,.36),mix(vec3(1.,.95,.88),uHor,.35),vS*.75)*mix(1.,.6,uMood),1.); ${OUT} }` }), { name: 'birds', cull: false }); }

  { const P = terrain.geometry.attributes.position, a = new Float32Array(P.count); for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); let k = 0; if (Math.hypot(x, z) > 30) for (const q of shade) { const d = Math.hypot(x - q[0], z - q[1]) / q[2]; if (d < 1.25) k = Math.max(k, q[3] * (1 - sstep(.55, 1.25, d))); } a[i] = k; } terrain.geometry.setAttribute('aS', new THREE.BufferAttribute(a, 1)); }
  // ---------- api ----------
  const lampC = [C(0xfff2d8), C(0xffc27a).multiplyScalar(2.2)];
  function mood(k) { k = clamp(k, 0, 1); U.uMood.value = k; for (const p of pal) p[0].lerpColors(p[1], p[2], k); for (const p of LP) p[0].lerpColors(p[1], p[2], k); sun.intensity = lerp(2.3, 1.7, k); hemi.intensity = lerp(1.35, 1.35, k); lampMat.color.lerpColors(lampC[0], lampC[1], sstep(.15, .7, k)); }
  function update(dt, time) { U.uTime.value = time ?? U.uTime.value + dt; const t = U.uTime.value; boats.position.y = Math.sin(t * .8) * .12; }
  function clampToArena(v, radius = 0) { const m = ARENA - radius, r = Math.hypot(v.x, v.z); if (r > m) { const k = (m + Math.min((r - m) * .5, .4)) / r; v.x *= k; v.z *= k; } return v; }
  const introPath = [{ pos: V(104, 30, -205), look: V(-8, 4, 0), t: 0 }, { pos: V(58, 13, -132), look: V(-4, 3, 0), t: 1.5 }, { pos: V(27, 5.5, -66), look: V(-4, 2.5, 4), t: 2.9 }, { pos: V(24, 5, -14), look: V(-4, 2, 2), t: 4.1 }, { pos: V(15, 4.6, 11), look: V(-5, 2.4, -14), t: 5.1 }, { pos: V(0, 2.5, 6), look: V(0, 1.5, -4), t: 6 }];
  mood(0); return { group, update, heightAt, clampToArena, blockers, trees, sunDir, sun, introPath, mood, ready: Promise.all(jobs), radius: ARENA, waterY: WATER_Y, shoreD, lawnD, uniforms: U };
}
const CLOUDS = [[15, 65, 500, 500], [500, 185, 1062, 462], [1092, 205, 1500, 460], [20, 712, 520, 842], [578, 688, 915, 848], [962, 632, 1510, 880]]; // pixel rects in clouds.webp
