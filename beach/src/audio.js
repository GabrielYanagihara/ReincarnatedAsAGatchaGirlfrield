// Audio engine. Plain WebAudio, no dependencies.
//
//   const audio = createAudio();
//   addEventListener('pointerdown', () => audio.unlock(), { once: true });   // must be called from a user gesture
//   audio.play('hit_sun', { vol: 1, pitch: 1, pan: -0.3 })   // -> handle { stop(fadeSec) } or null; loops also take { dur }
//   audio.voice('kyla', 'burst')                              // -> seconds the bark lasts, 0 if it was skipped
//   audio.music('title' | 'battle1' | 'battle2' | 'boss' | 'buff' | 'off')
//   audio.duck(0.7)  audio.duck(0)                            // hold music down (0..1) and let it back up
//   audio.setMuted(true)  audio.setVolume({ master, music, sfx, voice })   // each 0..1, any subset
//   audio.stop('waves_loop', 0.5)                             // fade out every instance of a name
//
// Sounds: see SFX below. 'waves_loop' runs until stopped, 'mist_loop' lasts 9 s (or opts.dur) unless stopped.
// 'wave_clear' and 'defeat' are musical stingers: they start on the beat over the ducked music.
// Voice lines, for 'kyla' and 'gabe': attack heavy skill burst swap hurt low down revive clear boss buff dodge title victory record.
// voice('both','title') has them split the title call.
// Barks never overlap: a higher-priority line cuts a lower one, anything else is dropped. Call freely.

const BASE = new URL('../assets/audio/', import.meta.url).href;

// name: [gain, max voices, random pitch +-, min seconds between starts, priority 0-3]
const SFX = {
  swing: [.5, 4, .07, .05, 1], swing_big: [.65, 3, .05, .06, 1], hit_sun: [.8, 6, .06, .03, 2], hit_tonic: [.75, 6, .06, .03, 2],
  hit_heavy: [.95, 4, .05, .04, 2], crit: [.65, 3, .04, .05, 2], bloom: [.85, 4, .05, .05, 2], orb_serve: [.95, 2, .03, .05, 3],
  orb_bounce: [.75, 4, .06, .03, 2], orb_big: [1, 2, .02, .1, 3], explosion: [.95, 4, .06, .05, 3], throw: [.5, 4, .07, .05, 1],
  glass: [.6, 4, .07, .04, 1], splash: [.6, 4, .07, .05, 1], mist_loop: [.4, 2, 0, .2, 2], sand_step: [.26, 4, .1, .06, 0],
  dash: [.65, 3, .05, .06, 2], perfect_dodge: [.9, 1, 0, .2, 3], jump: [.45, 2, .06, .08, 1], land: [.5, 3, .07, .06, 1],
  plunge: [.95, 3, .04, .08, 3], swap: [.75, 2, .02, .1, 3], relay: [.7, 2, .02, .1, 3], heal: [.5, 2, .02, .25, 2],
  shield: [.65, 2, .02, .15, 2], energy: [.42, 4, .05, .04, 1], burst_ready: [.75, 1, 0, .5, 3], burst_charge: [.9, 1, 0, .3, 3],
  crab_step: [.2, 4, .14, .05, 0], crab_attack: [.6, 4, .09, .06, 1], crab_hurt: [.42, 4, .12, .05, 0], crab_die: [.6, 5, .1, .04, 1],
  spit: [.6, 4, .08, .05, 1], bubble_pop: [.5, 5, .12, .03, 1], fuse: [.55, 3, .05, .08, 2], armor_break: [1, 2, .03, .1, 3],
  boss_roar: [1, 1, .02, .5, 3], boss_slam: [1, 3, .04, .08, 3], burrow: [.7, 2, .05, .15, 2], emerge: [.85, 3, .06, .08, 2],
  telegraph: [.5, 3, .03, .08, 2], ui_hover: [.28, 2, .03, .04, 1], ui_click: [.5, 2, .02, .04, 2], ui_open: [.5, 2, .02, .1, 2],
  star_fall: [.75, 2, .02, .1, 3], card_flip: [.6, 3, .04, .05, 2], card_3: [.65, 3, 0, .05, 3], card_4: [.75, 3, 0, .05, 3],
  card_5: [.9, 2, 0, .1, 3], pick: [.8, 1, 0, .1, 3], wave_start: [.8, 1, 0, .5, 3], warning: [.75, 1, 0, .5, 3],
  waves_loop: [.3, 1, 0, 1, 3], gulls: [.22, 1, .06, 2, 0],
};
const STINGER = { wave_clear: 'waveclear', waveclear: 'waveclear', defeat: 'defeat' };
// line: [priority, seconds before the same hero may repeat it, chance]
const LINES = {
  attack: [1, 1.6, .45], heavy: [2, 1.2, .8], hurt: [2, 2.5, .8], dodge: [3, 5, 1], swap: [3, 2, .8], skill: [4, 1, 1], buff: [4, 4, 1],
  revive: [4, 4, 1], clear: [5, 4, 1], boss: [5, 10, 1], low: [5, 15, 1], burst: [6, 1, 1], down: [6, 2, 1], victory: [7, 4, 1], record: [7, 4, 1], title: [7, 2, 1],
};
const VOICE_GAP = .25, MAX_SFX = 36, LOOKAHEAD = .06, KEEP_DECODED = 3;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export function createAudio() {
  let ctx = null, man = null, muted = false, wanted = 'off', bark = null, lastBarkEnd = -9, manualDuck = 0;
  let master, limiter, musicBus, voiceDuck, burstDuck, stingDuck, sfxBus, voiceBus;
  const vol = { master: .9, music: .55, sfx: .9, voice: 1 };
  const raw = {}, buf = {}, sprite = {}, active = [], lastStart = {}, lastPick = {}, lastLine = {}, pos = {}, order = [];

  // Compressed files download straight away; decoding waits for unlock().
  const grab = f => raw[f] ??= fetch(BASE + f).then(r => { if (!r.ok) throw new Error(`${r.status} ${f}`); return r.arrayBuffer(); });
  const ready = fetch(BASE + 'manifest.json').then(r => r.ok ? r.json() : null).catch(() => null).then(m => {
    man = m; if (m) for (const f of [...Object.values(m.sprites), m.music.title.file]) grab(f).catch(() => {});
    return m;
  });

  const node = (v, out) => { const g = ctx.createGain(); g.gain.value = v; g.connect(out); return g; };
  const ramp = (p, v, tau) => { p.cancelScheduledValues(ctx.currentTime); p.setTargetAtTime(v, ctx.currentTime, tau); };

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    // Compressor catches peaks, the shaper guarantees nothing leaves above 0 dBFS. Its built-in make-up gain is undone here.
    const clip = ctx.createWaveShaper(), n = 2049, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1) * 2 - 1) * 2, a = Math.abs(x); c[i] = Math.sign(x) * (a < .8 ? a : .8 + .19 * Math.tanh((a - .8) / .19)); }
    clip.curve = c; clip.connect(ctx.destination);
    limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6; limiter.knee.value = 4; limiter.ratio.value = 14; limiter.attack.value = .002; limiter.release.value = .14;
    limiter.connect(node(.5 * .73, clip));                       // .5 because the shaper curve spans -2..2
    master = node(muted ? 0 : vol.master, limiter);
    sfxBus = node(vol.sfx, master); voiceBus = node(vol.voice, master);
    burstDuck = node(1, master); voiceDuck = node(1, burstDuck); stingDuck = node(1, voiceDuck); musicBus = node(vol.music, stingDuck);
    document.addEventListener('visibilitychange', () => { if (document.hidden) ctx.suspend(); else ctx.resume().catch(() => {}); });
    for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, () => { if (ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {}); }, { passive: true });
  }

  const decode = f => buf[f] ??= grab(f).then(b => ctx.decodeAudioData(b.slice(0)));

  // Decoders disagree about how much MP3 encoder delay to trim, so each sprite opens with a click at a known time and we measure it.
  async function loadSprite(key) {
    const b = await decode(man.sprites[key]), d = b.getChannelData(0), n = Math.min(d.length, b.sampleRate * .3 | 0);
    let m = 0; for (let i = 1; i < n; i++) if (Math.abs(d[i]) > Math.abs(d[m])) m = i;
    sprite[key] = { b, off: m / b.sampleRate - man.mark };
  }

  let unlocking;
  function unlock() {
    if (!ctx) build();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return unlocking ??= ready.then(async m => {
      if (!m) return;
      const go = k => loadSprite(k).catch(e => console.warn('audio', k, e.message));
      await go('sfx'); music(wanted, true); await Promise.all(Object.keys(m.sprites).filter(k => k !== 'sfx').map(go));
    });
  }

  // ---------- sound effects ----------
  function choose(key, n) { let i = Math.random() * n | 0; if (n > 1 && i === lastPick[key]) i = (i + 1 + (Math.random() * (n - 1) | 0)) % n; return lastPick[key] = i; }
  function kill(v, fade = .04) {
    if (v.dead) return; v.dead = true; const t = ctx.currentTime;
    v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.setTargetAtTime(0, t, fade / 3); try { v.src.stop(t + fade * 1.6); } catch { /* already over */ }
  }
  function reap() { for (let i = active.length - 1; i >= 0; i--) if (active[i].dead || active[i].end < ctx.currentTime) active.splice(i, 1); }

  function play(name, o) {
    if (!ctx || ctx.state !== 'running') return null;
    if (STINGER[name]) return sting(STINGER[name], o);
    const s = SFX[name]; if (!s) return null;
    const [gain, max, jitter, gap, pri] = s, t = ctx.currentTime;
    const loop = name === 'waves_loop' || name === 'mist_loop';
    if (t - (lastStart[name] ?? -9) < gap && !(name === 'waves_loop')) return null;
    reap(); let same = 0, oldest = null;
    for (const v of active) if (v.name === name) { same++; oldest ??= v; }
    if (name === 'waves_loop' && same) return oldest.handle;
    if (same >= max) kill(oldest);
    if (active.length >= MAX_SFX) { let low = null; for (const v of active) if (v.pri < pri && (!low || v.pri < low.pri)) low = v; if (!low) return null; kill(low); }
    lastStart[name] = t;
    const list = man?.sfx[name], sp = sprite.sfx;
    const rate = (o?.pitch ?? 1) * (1 + (Math.random() * 2 - 1) * jitter), g = ctx.createGain(), pan = clamp(o?.pan ?? 0, -1, 1);
    const level = gain * (o?.vol ?? 1) / Math.sqrt(1 + same * .5);
    let out = sfxBus; if (pan && ctx.createStereoPanner) { out = ctx.createStereoPanner(); out.pan.value = pan * .8; out.connect(sfxBus); }
    g.connect(out); g.gain.value = level;
    let src, len;
    if (list && sp) {
      const [at, d, pre] = list[choose(name, list.length)];
      src = ctx.createBufferSource(); src.buffer = sp.b; src.playbackRate.value = rate; src.connect(g);
      if (loop) {
        len = o?.dur ?? (name === 'mist_loop' ? 9 : 1e6); src.loop = true; src.loopStart = at + sp.off + pre; src.loopEnd = src.loopStart + d;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + .5);
        src.start(t, src.loopStart + Math.random() * d);
        if (len < 1e5) { g.gain.setValueAtTime(level, t + Math.max(.5, len - .8)); g.gain.linearRampToValueAtTime(0, t + Math.max(.6, len)); src.stop(t + len + .1); }
      } else { len = d / rate; src.start(t, Math.max(0, at + sp.off), d); }
    } else { if (loop || (man && sp)) { g.disconnect(); return null; } [src, len] = placeholder(name, g, t, rate); }
    const v = { name, src, g, pri, end: t + len, dead: false }; v.handle = { stop: (f = .15) => kill(v, f) };
    src.onended = () => { v.dead = true; g.disconnect(); if (out !== sfxBus) out.disconnect(); };
    active.push(v); return v.handle;
  }
  const stop = (name, fade = .3) => { if (ctx) for (const v of active) if (v.name === name) kill(v, fade); };

  // Stand-in bleeps if the sound file is missing or still decoding.
  function placeholder(name, g, t, rate) {
    let h = 7; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 997;
    const src = ctx.createOscillator(), e = ctx.createGain(), low = /hit|slam|expl|plunge|roar|land|step|break/.test(name), f = (low ? 90 : 420) * (1 + h / 997) * rate, d = low ? .16 : .1;
    src.type = low ? 'triangle' : 'sine'; src.frequency.setValueAtTime(f * (low ? 2 : 1), t); src.frequency.exponentialRampToValueAtTime(f * (low ? .5 : 1.5), t + d);
    e.gain.setValueAtTime(.35, t); e.gain.exponentialRampToValueAtTime(.001, t + d); src.connect(e); e.connect(g); src.start(t); src.stop(t + d + .02); return [src, d];
  }

  // ---------- voices ----------
  function voice(who, line) {
    const L = LINES[line]; if (!ctx || ctx.state !== 'running' || !L || !man) return 0;
    const list = man.voice[who]?.[line]; if (!list?.length) return 0;
    const [pri, cool, chance] = L, t = ctx.currentTime, key = who + line;
    if (t - (lastLine[key] ?? -99) < cool || Math.random() > chance) return 0;
    if (bark && t < bark.end) { if (pri <= bark.pri) return 0; bark.parts.forEach(p => kill(p, .06)); }
    else if (pri < 3 && t - lastBarkEnd < VOICE_GAP) return 0;
    const parts = list[choose(key, list.length)];               // [[hero, at, dur], ...]: one entry normally, two for a shared line
    if (parts.some(p => !sprite[p[0]])) return 0;
    let at = t; bark = { pri, parts: [] };
    for (const [h, from, d] of parts) {
      const src = ctx.createBufferSource(), g = node(1, voiceBus); src.buffer = sprite[h].b; src.connect(g);
      src.start(at, Math.max(0, from + sprite[h].off), d); src.onended = () => g.disconnect(); bark.parts.push({ src, g, dead: false }); at += d + .02;
    }
    bark.end = lastBarkEnd = at; lastLine[key] = t;
    if (pri > 2) { const p = voiceDuck.gain; p.cancelScheduledValues(t); p.setTargetAtTime(.5, t, .04); p.setTargetAtTime(1, at, .25); }
    return at - t;
  }

  // ---------- music ----------
  // A new loop enters on the next beat of the one playing. If the tempos match it also enters at the same beat of its bar, and a battle loop
  // resumes at the 4-bar phrase where it was left. Tempo and loop length come from the manifest, so replaced tracks need not match.
  let cur = null;
  const beatOf = n => man.music[n].beat ?? man.beat;
  function nextBeat(now, div = 1) { const b = beatOf(cur.name) / div, p = place(cur, now), n = Math.ceil(p / b - 1e-6); return [now + n * b - p, n]; }
  function place(tr, t) { const L = man.music[tr.name].len; return (((t - tr.at) + tr.from) % L + L) % L; }
  function fadeOut(tr, at, sec) {
    pos[tr.name] = place(tr, at); const p = tr.g.gain; p.cancelScheduledValues(at); p.setTargetAtTime(0, at, sec / 3); tr.src.stop(at + sec * 2);
  }
  async function music(state, force) {
    if (state !== 'off' && !['title', 'battle1', 'battle2', 'boss', 'buff'].includes(state)) return;
    if (state === wanted && !force) return; wanted = state;
    if (state === 'title') for (const k in pos) delete pos[k];
    if (!ctx || !man) return;                                    // unlock() applies it
    if (state === 'off') { if (cur) { fadeOut(cur, ctx.currentTime + .02, 1); cur = null; } return; }
    if (cur?.name === state) return;
    let b; try { b = await decode(man.music[state].file); } catch (e) { console.warn('audio', state, e.message); return; }
    if (wanted !== state || cur?.name === state) return;
    const M = man.music[state], beat = beatOf(state), now = ctx.currentTime + LOOKAHEAD, same = cur && Math.abs(beatOf(cur.name) / beat - 1) < .001;
    const [at, n] = cur ? nextBeat(now) : [now, 0], phrase = beat * 16, from = (Math.floor((pos[state] ?? 0) / phrase) * phrase + (same ? n % 4 * beat : 0)) % M.len;
    const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = b; src.loop = true; src.loopStart = M.pre; src.loopEnd = M.pre + M.len;
    src.connect(g); g.connect(musicBus); const soft = state === 'buff' || state === 'title', fin = cur ? (soft ? .9 : .12) : .4;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + fin); src.start(at, M.pre + from); src.onended = () => g.disconnect();
    if (cur) fadeOut(cur, at, soft ? 1.4 : .5);
    cur = { name: state, src, g, at, from };
    // Decoded loops are about 35 MB each: keep the last few, and warm up what the game asks for next.
    order.splice(0, order.length, ...order.filter(x => x !== state), state);
    while (order.length > KEEP_DECODED) delete buf[man.music[order.shift()].file];
    for (const f of [man.stingers.waveclear.file, man.stingers.defeat.file]) decode(f).catch(() => {});
    const next = { title: 'battle1', battle1: 'buff', battle2: 'buff', boss: 'buff' }[state]; if (next) decode(man.music[next].file).then(() => { if (!order.includes(next)) order.unshift(next); }, () => {});
    for (const k in man.music) grab(man.music[k].file).catch(() => {});
  }
  function sting(name, o) {
    const S = man?.stingers[name]; if (!S || ctx.currentTime - (lastStart[name] ?? -9) < 1) return null; lastStart[name] = ctx.currentTime;
    const h = { stopped: false, stop(f = .3) { h.stopped = true; if (h.v) kill(h.v, f); } };
    decode(S.file).then(b => {
      if (h.stopped) return; const now = ctx.currentTime + .02, at = cur ? nextBeat(now, 2)[0] : now;
      const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = b; g.gain.value = (o?.vol ?? 1) * 1.1; src.connect(g); g.connect(voiceDuckIn()); src.start(at, S.pre); src.onended = () => g.disconnect();
      h.v = { src, g, dead: false }; const p = stingDuck.gain; p.cancelScheduledValues(at); p.setTargetAtTime(.12, at, .05); p.setTargetAtTime(1, at + S.hold, .4);
    }).catch(() => {});
    return h;
  }
  // Stingers follow the music volume but skip the duck they cause.
  let stingBus; const voiceDuckIn = () => stingBus ??= node(vol.music, voiceDuck);

  return {
    unlock, play, stop, voice, music,
    duck(k) { manualDuck = clamp(+k || 0, 0, 1); if (ctx) ramp(burstDuck.gain, 1 - manualDuck * .85, manualDuck ? .05 : .3); },
    setMuted(b) { muted = !!b; if (ctx) ramp(master.gain, muted ? 0 : vol.master, .02); },
    setVolume(v) {
      for (const k in vol) if (Number.isFinite(v?.[k])) vol[k] = clamp(v[k], 0, 1);
      if (!ctx) return; if (!muted) ramp(master.gain, vol.master, .03); ramp(musicBus.gain, vol.music, .03); if (stingBus) ramp(stingBus.gain, vol.music, .03); ramp(sfxBus.gain, vol.sfx, .03); ramp(voiceBus.gain, vol.voice, .03);
    },
    get muted() { return muted; }, get volume() { return { ...vol }; }, names: [...Object.keys(SFX), 'wave_clear', 'defeat'], lines: Object.keys(LINES),
    debug: () => ({ state: ctx?.state, time: ctx?.currentTime, music: cur?.name, musicPos: cur && place(cur, ctx.currentTime),  active: active.length, decoded: Object.keys(buf), offsets: Object.fromEntries(Object.entries(sprite).map(([k, s]) => [k, s.off])), ctx, limiter, master }),
  };
}
