// Buffs: definitions, stats sheet and the summon roll. No DOM, no three.js.
//
//   owned  = plain object { buffId: level }            (you keep it; pick: owned[id] = (owned[id]||0) + 1)
//   stats  = buildStats(owned)                          (always rebuilt from scratch, never patched)
//   offers = rollBuffs(owned, {luck, wave, rng, first}) (3 distinct offers; pass straight to ui.chooseBuff)
//
// STATS SHEET: every field, its default, meaning and unit. "x" = multiplier (1 = unchanged), "frac" = 0..1 fraction.
//  Offence
//   atkMul            1     x     ATK of both heroes. Multiplies with the two below.
//   kylaAtkMul        1     x     Kyla's ATK only.
//   gabeAtkMul        1     x     Gabe's ATK only.
//   critRate          0.08  frac  Chance that a hit crits. Clamped to 1 by buildStats.
//   critDmg           1.6   x     Damage multiplier of a critical hit (total, not bonus).
//   atkSpeed          1     x     Playback speed of normal and charged attacks.
//   skillDmgMul       1     x     Damage of Ace Serve hits and House Special ticks.
//   burstDmgMul       1     x     Damage of Aloha Serve (spike and Sunlit Sand) and Happy Hour ticks.
//   plungeMul         1     x     Damage of plunge attacks.
//   plungeRadiusMul   1     x     Radius of plunge attacks.
//   rallyMax          20    count Maximum Rally stacks.
//   rallyPerStack     0.01  frac  Damage bonus per Rally stack (0.01 = +1%).
//  Elements
//   bloomMul          1     x     FULL BLOOM damage, on top of the base 1.8x.
//   bloomRadius       3     m     FULL BLOOM blast radius (already includes the base 3 m).
//   bloomHeal         0.015 frac  Max HP healed to the active hero per FULL BLOOM.
//   soakTime          6     s     How long an enemy stays soaked by Tonic.
//   bloomChain        0     count A FULL BLOOM re-soaks up to this many other enemies in its blast (0 = off).
//  Survival
//   maxHpMul          1     x     Max HP of both heroes. On change, keep the HP percentage.
//   healMul           1     x     All healing received, whatever the source.
//   dmgTakenMul       1     x     Damage taken. Never below 0.35.
//   lifesteal         0     frac  Part of damage dealt returned as HP to the active hero. Cap one hit at 4% max HP.
//   thorns            0     x     When a hero is hit, enemies within 2.5 m take this many times that hero's ATK.
//   waveHeal          0     frac  Max HP healed to both standing heroes on wave clear.
//   secondWind        0     count Times per RUN a lethal hit leaves the hero at 40% HP, 1.5 s invulnerable. Track uses yourself.
//  Mobility
//   moveSpeed         1     x     Run and sprint speed.
//   dashCost          18    stam  Stamina per dash (absolute, bar is 100).
//   staminaRegenMul   1     x     Stamina regeneration.
//   dashTrail         0     x/s   > 0: dash and sprint leave burning sand 1.2 m wide for 2 s, ATK multiple per second (Sun).
//   dodgeNova         0     x     > 0: a perfect dodge releases a 5 m shockwave, ATK multiple, with knockback.
//  Skill and burst
//   skillCdMul        1     x     Skill cooldowns. Never below 0.4.
//   energyMul         1     x     All energy gained.
//   burstCostMul      1     x     Burst energy cost. Never below 0.5.
//   burstTimeMul      1     x     Duration of Sunlit Sand (base 6 s) and of the Happy Hour field (base 10 s).
//   burstCritical     false bool  Every burst hit is a critical hit.
//   serveBounces      5     count Enemies hit by one Ace Serve.
//   extraOrbs         0     count Extra sun orbs: each repeats Kyla's normal hits and Ace Serve at 50% damage.
//   extraFlasks       0     count Extra flasks per throw for Gabe (fan spread), each 60% damage.
//   fieldRadiusMul    1     x     Radius of House Special and Happy Hour.
//   fieldTimeMul      1     x     Duration of House Special (Happy Hour uses burstTimeMul only).
//  Swap
//   relayTime         3     s     How long Relay stays lit after a skill.
//   relayDmgMul       1     x     Damage of the relay tag attack (diving spike or flask burst).
//   relayEnergy       15    en    Energy given by a relay swap.
//   tagClone          0     x     > 0: any swap repeats the leaving hero's skill where they stood, at this fraction of its damage
//                                 (at most once every 4 s, does not touch the skill cooldown).
//  Summon
//   luck              0     pts   Pass to rollBuffs({luck}). 1 point adds about 4% to the 4-star and 2.5% to the 5-star odds.
//   rerolls           0     count Extra free rerolls per wave (added to whatever the game grants).

export function defaultStats() {
  return {
    atkMul: 1, kylaAtkMul: 1, gabeAtkMul: 1, critRate: .08, critDmg: 1.6, atkSpeed: 1, skillDmgMul: 1, burstDmgMul: 1,
    plungeMul: 1, plungeRadiusMul: 1, rallyMax: 20, rallyPerStack: .01,
    bloomMul: 1, bloomRadius: 3, bloomHeal: .015, soakTime: 6, bloomChain: 0,
    maxHpMul: 1, healMul: 1, dmgTakenMul: 1, lifesteal: 0, thorns: 0, waveHeal: 0, secondWind: 0,
    moveSpeed: 1, dashCost: 18, staminaRegenMul: 1, dashTrail: 0, dodgeNova: 0,
    skillCdMul: 1, energyMul: 1, burstCostMul: 1, burstTimeMul: 1, burstCritical: false,
    serveBounces: 5, extraOrbs: 0, extraFlasks: 0, fieldRadiusMul: 1, fieldTimeMul: 1,
    relayTime: 3, relayDmgMul: 1, relayEnergy: 15, tagClone: 0, luck: 0, rerolls: 0,
  };
}

// Icons: 48x48 line art in currentColor; class "f" marks the soft fill layer.
const S = (inner) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const f = 'fill="currentColor" fill-opacity=".22"', solid = 'fill="currentColor" stroke="none"';
const spark = (x, y, r) => `<path ${solid} d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z"/>`;
const rays = (cx, cy, a, b, n, o = 0) => { let d = ''; for (let i = 0; i < n; i++) { const t = o + i / n * Math.PI * 2; d += `M${(cx + Math.cos(t) * a).toFixed(1)} ${(cy + Math.sin(t) * a).toFixed(1)}L${(cx + Math.cos(t) * b).toFixed(1)} ${(cy + Math.sin(t) * b).toFixed(1)}`; } return `<path d="${d}"/>`; };
const petals = (cx, cy, r, w, n = 5) => { let s = ''; for (let i = 0; i < n; i++) s += `<path ${f} transform="rotate(${i * 360 / n} ${cx} ${cy})" d="M${cx} ${cy}C${cx - w} ${cy - r * .45} ${cx - w * .8} ${cy - r} ${cx} ${cy - r * .9}C${cx + w * .8} ${cy - r} ${cx + w} ${cy - r * .45} ${cx} ${cy}Z"/>`; return s; };

const pct = (v) => `${Math.round(v * 1e4) / 100}%`;

export const BUFFS = [
  // ---- 3 star -------------------------------------------------------------------------------------------------
  { id: 'spicyBowl', name: 'Spicy Ahi Bowl', stars: 3, max: 5, endless: true, who: 'both',
    icon: S(`<path ${f} d="M7 25h34c0 9-7 15-17 15S7 34 7 25Z"/><path d="M11 25c0-5 4-8 8-7 2-4 9-4 11 0 4-1 7 2 7 7M18 43h12"/><path d="M19 13c-2-2 2-4 0-7M29 13c-2-2 2-4 0-7"/>`),
    text: (l) => `ATK +${10 * l}%`, apply: (s, l) => { s.atkMul += .10 * l; } },
  { id: 'plateLunch', name: 'Plate Lunch, Two Scoops', stars: 3, max: 5, endless: true, who: 'both',
    icon: S(`<rect ${f} x="5" y="18" width="38" height="22" rx="5"/><path d="M5 29h38M26 29v11"/><path d="M9 18a7 7 0 0 1 14 0M25 18a7 7 0 0 1 14 0"/><path d="M11 35h9"/>`),
    text: (l) => `Max HP +${12 * l}%`, apply: (s, l) => { s.maxHpMul += .12 * l; } },
  { id: 'goldenHour', name: 'Golden Hour Lighting', stars: 3, max: 5, endless: true, who: 'both',
    icon: S(`<path ${f} d="M12 30a12 12 0 0 1 24 0Z"/>${rays(24, 30, 16, 21, 12, 0).replace(/M[\d.]+ (3[1-9]|4\d)[\d.]*L[\d.]+ [\d.]+/g, '')}<path d="M4 30h40M10 36h28M17 42h14"/>`),
    text: (l) => `Critical chance +${6 * l}%`, apply: (s, l) => { s.critRate += .06 * l; } },
  { id: 'mainCharacter', name: 'Main Character Energy', stars: 3, max: 5, who: 'both',
    icon: S(`<path ${f} d="M8 34 5 15l11 8 8-14 8 14 11-8-3 19Z"/><path d="M9 40h30"/>${spark(24, 27, 6)}`),
    text: (l) => `Critical damage +${25 * l}%`, apply: (s, l) => { s.critDmg += .25 * l; } },
  { id: 'serveDrills', name: '6 AM Serve Drills', stars: 3, max: 5, who: 'both',
    icon: S(`<circle ${f} cx="29" cy="20" r="11"/><path d="M29 14v6l4 3M13 14H5M14 22H8M17 30h-6"/><path d="m22 38 7 5 7-5"/>`),
    text: (l) => `Attack speed +${7 * l}%`, apply: (s, l) => { s.atkSpeed += .07 * l; } },
  { id: 'slippers', name: 'Lucky Slippers', stars: 3, max: 4, who: 'both',
    icon: S(`<path ${f} d="M10 9c5-4 11 0 10 8l-2 18c-1 6-9 6-10 0L6 19c0-4 1-8 4-10Z"/><path ${f} d="M38 9c-5-4-11 0-10 8l2 18c1 6 9 6 10 0l2-16c0-4-1-8-4-10Z"/><path d="M8 24c1-5 3-8 5-9 2 2 4 5 5 9M40 24c-1-5-3-8-5-9-2 2-4 5-5 9"/>`),
    text: (l) => `Move speed +${7 * l}%`, apply: (s, l) => { s.moveSpeed += .07 * l; } },
  { id: 'coreDay', name: 'Beach Workout Arc', stars: 3, max: 4, who: 'both',
    icon: S(`<path d="M16 24h16"/><rect ${f} x="9" y="13" width="7" height="22" rx="2.5"/><rect ${f} x="32" y="13" width="7" height="22" rx="2.5"/><path d="M5 19v10M43 19v10"/>`),
    text: (l) => `Dash costs ${12 * l}% less stamina, regen +${10 * l}%`, apply: (s, l) => { s.dashCost *= 1 - .12 * l; s.staminaRegenMul += .10 * l; } },
  { id: 'shaveIce', name: 'Shave Ice Break', stars: 3, max: 5, who: 'both',
    icon: S(`<path ${f} d="M10 22a14 14 0 0 1 28 0Z"/><path d="M12 22 24 44l12-22M8 22h32M18 10l3 12M30 10l-3 12"/><path d="m33 9 6-6"/>`),
    text: (l) => `Skill cooldowns -${8 * l}%`, apply: (s, l) => { s.skillCdMul *= 1 - .08 * l; } },
  { id: 'powerBank', name: 'Borrowed Power Bank', stars: 3, max: 5, who: 'both',
    icon: S(`<rect ${f} x="12" y="8" width="24" height="35" rx="5"/><path d="M20 4h8"/><path ${solid} d="m26 14-9 13h6l-2 10 10-14h-6Z"/>`),
    text: (l) => `Energy gained +${15 * l}%`, apply: (s, l) => { s.energyMul += .15 * l; } },
  { id: 'spf', name: 'Reef-Safe SPF 100', stars: 3, max: 5, who: 'both',
    icon: S(`<path ${f} d="M15 17h18l3 23a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4Z"/><path d="M19 17V9h10v8M21 5h6"/><circle cx="24" cy="30" r="4"/>${rays(24, 30, 6.5, 9, 8)}`),
    text: (l) => `Damage taken -${7 * l}%`, apply: (s, l) => { s.dmgTakenMul *= 1 - .07 * l; } },
  { id: 'cannonball', name: 'Cannonball!', stars: 3, max: 4, who: 'both',
    icon: S(`<circle ${f} cx="24" cy="16" r="7"/><path d="M24 2v3M14 5l2 3M34 5l-2 3"/><path d="M5 38c4 0 4-4 9-4s5 4 10 4 5-4 10-4 5 4 9 4M12 28c-1-4-4-6-7-6M36 28c1-4 4-6 7-6"/><path d="M10 44h28"/>`),
    text: (l) => `Plunge damage +${35 * l}%, area +${10 * l}%`, apply: (s, l) => { s.plungeMul += .35 * l; s.plungeRadiusMul += .10 * l; } },
  { id: 'musubi', name: 'Emergency Musubi', stars: 3, max: 3, who: 'both',
    icon: S(`<rect ${f} x="6" y="15" width="36" height="20" rx="6"/><path d="M6 23c6-3 30-3 36 0M19 15v20h10V15"/><path d="M11 41h26"/>`),
    text: (l) => `Clearing a wave heals ${12 * l}% HP`, apply: (s, l) => { s.waveHeal += .12 * l; } },
  { id: 'sunburn', name: 'Sunburnt, Worth It', stars: 3, max: 5, who: 'kyla',
    icon: S(`<circle ${f} cx="24" cy="24" r="9"/>${rays(24, 24, 13, 20, 8)}${rays(24, 24, 13, 16, 8, Math.PI / 8)}<path d="M20 25c2 3 6 3 8 0"/>`),
    text: (l) => `Kyla's ATK +${16 * l}%`, apply: (s, l) => { s.kylaAtkMul += .16 * l; } },
  { id: 'topShelf', name: 'Top Shelf Only', stars: 3, max: 5, who: 'gabe',
    icon: S(`<path ${f} d="M20 6h8v9c6 3 10 8 10 15a14 14 0 0 1-28 0c0-7 4-12 10-15Z"/><path d="M17 6h14M11 28c5-3 8 3 13 0s8-3 13 0"/><circle ${solid} cx="21" cy="35" r="1.6"/><circle ${solid} cx="28" cy="37" r="1.6"/>`),
    text: (l) => `Gabe's ATK +${18 * l}%`, apply: (s, l) => { s.gabeAtkMul += .18 * l; } },
  // ---- 4 star -------------------------------------------------------------------------------------------------
  { id: 'fullSend', name: 'Full Send Bloom', stars: 4, max: 4, who: 'both',
    icon: S(`${petals(24, 24, 20, 9)}<circle ${solid} cx="24" cy="24" r="3"/>`),
    text: (l) => `Full Bloom damage +${35 * l}%`, apply: (s, l) => { s.bloomMul += .35 * l; } },
  { id: 'gardenParty', name: 'Garden Party', stars: 4, max: 3, who: 'both',
    icon: S(`${petals(17, 19, 13, 6)}${petals(34, 32, 11, 5)}<path d="M33 7c4 1 7 4 8 8M7 33c1 4 4 7 8 8"/>`),
    text: (l) => `Full Bloom area +${(.8 * l).toFixed(1)} m and re-soaks ${l} nearby ${l > 1 ? 'enemies' : 'enemy'}`, apply: (s, l) => { s.bloomRadius += .8 * l; s.bloomChain += l; s.soakTime += l; } },
  { id: 'extraBounce', name: 'One More Bounce', stars: 4, max: 3, who: 'kyla',
    icon: S(`<path d="M4 40c3-16 9-22 14 0 3-13 8-17 12 0 2-7 4-11 6-14" stroke-dasharray="3 4"/><circle ${f} cx="37" cy="15" r="8"/><path d="M4 44h40"/>`),
    text: (l) => `Ace Serve hits ${2 * l} more enemies, skill damage +${10 * l}%`, apply: (s, l) => { s.serveBounces += 2 * l; s.skillDmgMul += .10 * l; } },
  { id: 'splashZone', name: 'You Are In The Splash Zone', stars: 4, max: 3, who: 'gabe',
    icon: S(`<ellipse ${f} cx="24" cy="35" rx="19" ry="8"/><ellipse cx="24" cy="35" rx="10" ry="4"/><path ${f} d="M24 5c5 7 7 10 7 14a7 7 0 0 1-14 0c0-4 2-7 7-14Z"/><path d="M10 17v4M38 17v4"/>`),
    text: (l) => `Gabe's fields are ${20 * l}% wider`, apply: (s, l) => { s.fieldRadiusMul += .20 * l; } },
  { id: 'lastCall', name: 'Last Call (Extended)', stars: 4, max: 3, who: 'gabe',
    icon: S(`<path ${f} d="M9 9h20l-3 15a7.200 7.200 0 0 1-14 0Z"/><path d="M19 30v12M12 42h14M10 15h18"/><circle cx="36" cy="29" r="8"/><path d="M36 24v5h4"/>`),
    text: (l) => `House Special lasts ${25 * l}% longer, healing +${15 * l}%`, apply: (s, l) => { s.fieldTimeMul += .25 * l; s.healMul += .15 * l; } },
  { id: 'seenInstantly', name: 'Replied In 0.3 Seconds', stars: 4, max: 3, who: 'both',
    icon: S(`<path ${f} d="M8 8h24a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H19l-8 7v-7H8a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4Z"/><path d="M41 18a4 4 0 0 1 3 4v12a4 4 0 0 1-4 4h-1v6l-7-6h-7"/><path ${solid} d="m21 11-7 9h5l-2 6 8-9h-5Z"/>`),
    text: (l) => `Relay window +${l} s, tag attack damage +${45 * l}%`, apply: (s, l) => { s.relayTime += l; s.relayDmgMul += .45 * l; } },
  { id: 'hydrated', name: 'Stay Hydrated', stars: 4, max: 3, who: 'both',
    icon: S(`<path ${f} d="M24 43C13 34 6 28 6 19a9 9 0 0 1 18-3 9 9 0 0 1 18 3c0 9-7 15-18 24Z"/><path d="M9 24c5-3 8 3 15 0s10-3 15 0"/>`),
    text: (l) => `${pct(.015 * l)} of damage dealt returns as HP`, apply: (s, l) => { s.lifesteal += .015 * l; } },
  { id: 'prickly', name: 'Pineapple Personality', stars: 4, max: 3, who: 'both',
    icon: S(`<path ${f} d="M24 18c8 0 12 6 12 13s-5 13-12 13-12-6-12-13 4-13 12-13Z"/><path d="M15 24l16 17M12 32l10 11M20 19l15 15M33 24 17 41M36 32 26 43M28 19 13 34"/><path d="M24 18c-7-2-9-6-9-9 4 0 7 2 9 9 0-7 0-11 0-14 0 3 0 7 0 14 2-7 5-9 9-9 0 3-2 7-9 9Z"/>`),
    text: (l) => `Getting hit deals ${150 * l}% ATK back to nearby enemies`, apply: (s, l) => { s.thorns += 1.5 * l; } },
  { id: 'groupChat', name: 'Group Chat Hype', stars: 4, max: 3, who: 'both',
    icon: S(`<path ${f} d="M9 6h30a5 5 0 0 1 5 5v19a5 5 0 0 1-5 5H24l-10 8v-8H9a5 5 0 0 1-5-5V11a5 5 0 0 1 5-5Z"/><path ${solid} d="M24 11l9 9h-5v9h-8v-9h-5Z"/>`),
    text: (l) => `Rally stacks up to ${20 + 10 * l}, +${pct(.0025 * l)} more damage per stack`, apply: (s, l) => { s.rallyMax += 10 * l; s.rallyPerStack += .0025 * l; } },
  { id: 'hotSand', name: 'Hot Sand, No Slippers', stars: 4, max: 3, who: 'both',
    icon: S(`<path ${f} d="M24 5c2 8 11 11 11 21a11 11 0 0 1-22 0c0-5 3-7 5-11 1 3 2 4 4 5 0-6-1-10 2-15Z"/><path d="M24 36c-3 0-5-2-5-5s3-4 5-7c2 3 5 4 5 7s-2 5-5 5Z"/><path d="M5 43c4-2 8 2 13 0s8 2 13 0 8 2 12 0"/>`),
    text: (l) => `Dashing leaves burning sand, ${60 * l}% ATK per second`, apply: (s, l) => { s.dashTrail += .6 * l; } },
  { id: 'pityTimer', name: 'Pity Timer', stars: 4, max: 3, who: 'both',
    icon: S(`<path d="M13 5h22M13 43h22"/><path ${f} d="M16 5v8c0 5 8 7 8 11s-8 6-8 11v8h16v-8c0-5-8-7-8-11s8-6 8-11V5Z"/>${spark(24, 36, 5)}`),
    text: (l) => `Better summon odds and ${l} extra reroll${l > 1 ? 's' : ''} each wave`, apply: (s, l) => { s.luck += 1.5 * l; s.rerolls += l; } },
  // ---- 5 star -------------------------------------------------------------------------------------------------
  { id: 'twinSuns', name: 'Twin Suns', stars: 5, max: 2, who: 'kyla',
    icon: S(`<circle ${f} cx="17" cy="19" r="8"/>${rays(17, 19, 11, 15, 10)}<circle ${f} cx="34" cy="34" r="6"/>${rays(34, 34, 8.5, 11.5, 8)}`),
    text: (l) => `${l === 1 ? 'A second sun orb' : 'Two extra sun orbs'} mirror${l === 1 ? 's' : ''} Kyla's hits for 50% damage`, apply: (s, l) => { s.extraOrbs += l; } },
  { id: 'mimosa', name: 'Bottomless Mimosa', stars: 5, max: 2, who: 'gabe',
    icon: S(`<path ${f} d="M15 6h18l-2 18a7 7 0 0 1-14 0Z"/><path d="M24 31v11M16 42h16M16 14h16"/><path d="M38 20a7 7 0 0 1 0 13M10 20a7 7 0 0 0 0 13"/><circle ${solid} cx="22" cy="20" r="1.500"/><circle ${solid} cx="26" cy="24" r="1.500"/>`),
    text: (l) => `Gabe throws ${l} extra flask${l > 1 ? 's' : ''} every time`, apply: (s, l) => { s.extraFlasks += l; } },
  { id: 'shaka', name: 'Shaka Shockwave', stars: 5, max: 3, who: 'both',
    icon: S(`<path ${f} d="M16 20c0-3 4-3 4 0 0-3 4-3 4 0 0-3 4-3 4 0l2 0 5-9c2-3 6-1 5 2l-5 17c-1 5-5 8-11 8s-9-3-11-8l-5-6c-2-3 1-6 4-4l4 4Z"/><path d="M7 11c1-3 3-5 6-6M41 38c-1 3-3 5-6 6"/>`),
    text: (l) => `Perfect dodge blasts everything within 5 m for ${250 + 150 * l}% ATK`, apply: (s, l) => { s.dodgeNova = 2.5 + 1.5 * l; } },
  { id: 'tagTeam', name: 'Tag Team', stars: 5, max: 3, who: 'both',
    icon: S(`<circle ${f} cx="15" cy="16" r="6"/><circle ${f} cx="33" cy="16" r="6" stroke-dasharray="3 3"/><path ${f} d="M5 36c0-7 4-11 10-11s10 4 10 11Z"/><path d="M29 26c1-1 3-1 4-1 6 0 10 4 10 11H30" stroke-dasharray="3 3"/><path d="M14 43h20m-4-3 4 3-4 3"/>`),
    text: (l) => `Swapping leaves an echo that repeats the last skill at ${35 + 15 * l}%`, apply: (s, l) => { s.tagClone = .35 + .15 * l; } },
  { id: 'guaranteed', name: 'Guaranteed Banner', stars: 5, max: 2, who: 'both',
    icon: S(`<path ${f} d="M9 5h30v36l-15-8-15 8Z"/><path ${solid} d="m24 10 3 6.500 7 .8-5.200 4.800 1.400 7L24 25.600l-6.200 3.500 1.400-7L14 17.300l7-.8Z"/>`),
    text: (l) => `Bursts always crit, burst damage +${25 * l}%`, apply: (s, l) => { s.burstCritical = true; s.burstDmgMul += .25 * l; } },
  { id: 'plotArmor', name: 'Plot Armor', stars: 5, max: 2, who: 'both',
    icon: S(`<path ${f} d="M24 4 40 10v12c0 11-7 18-16 22C15 40 8 33 8 22V10Z"/><path d="M24 14v17M17 20l7-6 7 6M17 31h14"/>`),
    text: (l) => `Survive ${l === 1 ? 'one lethal hit' : l + ' lethal hits'} per run at 40% HP`, apply: (s, l) => { s.secondWind += l; } },
  { id: 'endlessSummer', name: 'Endless Summer', stars: 5, max: 2, who: 'both',
    icon: S(`<path d="M24 24c-4-6-7-9-11-9a9 9 0 0 0 0 18c4 0 7-3 11-9s7-9 11-9a9 9 0 0 1 0 18c-4 0-7-3-11-9Z"/><circle ${solid} cx="13" cy="24" r="3.500"/><path d="M31 25c2-2 3 1 5 0s2-1 3 0"/><path d="M24 5v5M24 38v5"/>`),
    text: (l) => `Burst fields last ${40 * l}% longer, bursts cost ${15 * l}% less`, apply: (s, l) => { s.burstTimeMul += .4 * l; s.burstCostMul *= 1 - .15 * l; } },
];

const BY_ID = Object.fromEntries(BUFFS.map((b) => [b.id, b]));
export const buffById = (id) => BY_ID[id];

export function buildStats(owned = {}) {
  const s = defaultStats();
  for (const b of BUFFS) { const l = owned[b.id] || 0; if (l > 0) b.apply(s, l); }
  s.critRate = Math.min(1, s.critRate);
  s.dmgTakenMul = Math.max(.35, s.dmgTakenMul);
  s.skillCdMul = Math.max(.4, s.skillCdMul);
  s.burstCostMul = Math.max(.5, s.burstCostMul);
  return s;
}

// Offer = { buff, id, name, stars, icon, who, max, level (owned now), next, desc (text at next level) }.
export function offerOf(buff, level = 0) {
  return { buff, id: buff.id, name: buff.name, stars: buff.stars, icon: buff.icon, who: buff.who, max: buff.max, level, next: level + 1, desc: buff.text(level + 1) };
}

// first: true guarantees at least one 4-star. Waves add a little luck. Buffs at max level are skipped; if almost everything
// is maxed the "endless" stat buffs go past their max so there are always 3 offers.
export function rollBuffs(owned = {}, { luck = 0, wave = 1, rng = Math.random, first = false } = {}) {
  const l = luck + Math.min(4, (wave - 1) * .25);
  const w5 = Math.min(30, 8 + 2.5 * l), w4 = Math.min(50, 30 + 4 * l), w3 = Math.max(20, 100 - w4 - w5);
  const open = BUFFS.filter((b) => (owned[b.id] || 0) < b.max), picked = [];
  const take = (stars) => {
    const pool = open.filter((b) => b.stars === stars && !picked.includes(b));
    if (!pool.length) return false;
    // Owned buffs are a little more likely, so builds come together.
    let sum = 0; for (const b of pool) sum += owned[b.id] ? 1.5 : 1;
    let r = rng() * sum; for (const b of pool) { r -= owned[b.id] ? 1.5 : 1; if (r <= 0) { picked.push(b); return true; } }
    picked.push(pool[pool.length - 1]); return true;
  };
  while (picked.length < 3) {
    let t = rng() * (w3 + w4 + w5), stars = t < w5 ? 5 : t < w5 + w4 ? 4 : 3;
    if (first && picked.length === 2 && !picked.some((b) => b.stars >= 4)) stars = 4;
    if (take(stars) || take(3) || take(4) || take(5)) continue;
    const e = BUFFS.find((b) => b.endless && !picked.includes(b)); if (!e) break; picked.push(e);
  }
  for (let i = picked.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [picked[i], picked[j]] = [picked[j], picked[i]]; }
  return picked.map((b) => offerOf(b, owned[b.id] || 0));
}
