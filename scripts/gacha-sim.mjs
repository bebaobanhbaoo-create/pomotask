// Monte Carlo simulation of the pet card economy (coins → packs → cards → pets).
// Usage: node scripts/gacha-sim.mjs [players=5000] [seed=1]
// Prints, for players focusing ~1h / 2h / 4h a day, how many days it takes to
// unlock each pet and to complete the album (P10 = lucky, P50 = typical, P90 = unlucky).

export const CONFIG = {
  coins: {
    perMinute: 1,
    // Extra coins per minute for the first minutes of each day, so light users keep up.
    firstMinutesBonus: 1,
    firstMinutes: 60,
    halfRateAfterMin: 480,
    perPomodoro: 5,
    comboEvery4: 20,
    perTask: 3,
    taskCap: 10,
    dailyGoal: 40,
    quest: 15,
    streak3: 30,
  },
  packs: {
    bronze: { price: 120, cards: 3 },
    silver: { price: 300, cards: 5, guarantee: 'rare' },
    gold: { price: 600, cards: 10, guarantee: 'epic' },
  },
  rates: { common: 0.714, rare: 0.23, epic: 0.05, legendary: 0.006 },
  // Pet cards drop less often than other cards of the same rarity (per pet, so pets differ in rarity).
  petCardWeight: { Bông: 0.6, Mochi: 0.4, Lumi: 0.5, Kai: 0.25, Sora: 0.35 },
  newCardBias: 0.25,
  pity: { epic: 15, legendary: 90 },
  dust: { value: { common: 5, rare: 20, epic: 80, legendary: 300 }, craft: { common: 40, rare: 120, epic: 600, legendary: 2400 }, petCraftMult: 1.5 },
  fuse: 10,
  // Wish stars: every pack adds stars; at the threshold the player picks any missing pet card (hard ceiling on bad luck).
  wish: { per: { bronze: 1, silver: 2, gold: 5 }, threshold: 150 },
  milestones: { 10: { pack: 'silver' }, 20: { dust: 300 }, 30: { pack: 'gold' } },
};

const R = ['common', 'rare', 'epic', 'legendary'];
// [name, petCardRarity|null, counts per rarity incl. pet card]
const SETS = [
  ['Tomi', null, [3, 2, 1, 0]],
  ['Bông', 'rare', [4, 3, 1, 0]],
  ['Mochi', 'rare', [3, 3, 2, 0]],
  ['Lumi', 'epic', [3, 3, 2, 1]],
  ['Kai', 'epic', [2, 3, 3, 1]],
  ['Sora', 'legendary', [2, 3, 3, 2]],
];
export const CARDS = [];
for (const [pet, petR, counts] of SETS) {
  counts.forEach((n, ri) => {
    for (let i = 0; i < n; i++) {
      const isPet = petR === R[ri] && i === 0;
      CARDS.push({ id: CARDS.length, pet, rarity: R[ri], isPet });
    }
  });
}
const PETS = SETS.filter((s) => s[1]).map((s) => s[0]);
const byRarity = Object.fromEntries(R.map((r) => [r, CARDS.filter((c) => c.rarity === r)]));

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rand) => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());

function simulatePlayer(rand, avgHours, cfg, maxDays = 400) {
  const C = cfg;
  const own = new Uint16Array(CARDS.length); // copies
  let coins = 0, dust = 0, wish = 0, sinceEpic = 0, sinceLeg = 0, streak = 0, packs = 0;
  const pets = { Tomi: 0 };
  const milestonesDone = new Set();
  let complete = null;
  // Each player has their own habit level (some focus more than the profile, some less).
  const habit = avgHours * Math.exp(0.25 * gauss(rand));
  const goalHours = Math.min(avgHours, 4);
  const distinct = () => own.reduce((a, n) => a + (n > 0), 0);

  const pick = (rarity) => {
    const pool = byRarity[rarity];
    const missing = pool.filter((c) => !own[c.id]);
    const from = missing.length && rand() < C.newCardBias ? missing : pool;
    const w = from.map((c) => (c.isPet ? C.petCardWeight[c.pet] : 1));
    let x = rand() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < from.length; i++) if ((x -= w[i]) <= 0) return from[i];
    return from[from.length - 1];
  };
  const rollRarity = (min) => {
    let x = rand(), r = 'common';
    if (x < C.rates.legendary) r = 'legendary';
    else if (x < C.rates.legendary + C.rates.epic) r = 'epic';
    else if (x < C.rates.legendary + C.rates.epic + C.rates.rare) r = 'rare';
    return R.indexOf(r) < R.indexOf(min) ? min : r;
  };
  const gain = (card, day) => {
    own[card.id]++;
    if (card.isPet && pets[card.pet] === undefined) pets[card.pet] = day;
  };
  const openPack = (kind, day) => {
    const p = C.packs[kind];
    packs++;
    wish += C.wish.per[kind];
    if (wish >= C.wish.threshold) {
      const want = CARDS.filter((c) => c.isPet && !own[c.id]).sort((a, b) => R.indexOf(b.rarity) - R.indexOf(a.rarity))[0];
      if (want) {
        wish -= C.wish.threshold;
        gain(want, day);
      }
    }
    const weight = kind === 'gold' ? 2 : 1;
    sinceEpic += weight;
    sinceLeg += weight;
    const out = [];
    for (let i = 0; i < p.cards; i++) out.push(rollRarity('common'));
    if (p.guarantee && !out.some((r) => R.indexOf(r) >= R.indexOf(p.guarantee))) out[0] = p.guarantee;
    if (sinceLeg >= C.pity.legendary && !out.includes('legendary')) out[0] = 'legendary';
    else if (sinceEpic >= C.pity.epic && !out.some((r) => r === 'epic' || r === 'legendary')) out[0] = 'epic';
    if (out.includes('legendary')) sinceLeg = 0;
    if (out.some((r) => r === 'epic' || r === 'legendary')) sinceEpic = 0;
    for (const r of out) gain(pick(r), day);
  };
  const tidy = (day) => {
    // Fuse duplicates (5 → 1 of next rarity), keep 1 copy of everything; legendary dups → dust.
    for (let ri = 0; ri < 3; ri++) {
      const r = R[ri];
      let dups = byRarity[r].reduce((a, c) => a + Math.max(0, own[c.id] - 1), 0);
      while (dups >= C.fuse) {
        let need = C.fuse;
        for (const c of byRarity[r]) while (need && own[c.id] > 1) { own[c.id]--; need--; }
        dups -= C.fuse;
        gain(pick(R[ri + 1]), day);
      }
    }
    for (const c of byRarity.legendary) while (own[c.id] > 1) { own[c.id]--; dust += C.dust.value.legendary; }
    // Craft: the cheapest missing pet card first, then the cheapest missing card.
    for (;;) {
      const missing = CARDS.filter((c) => !own[c.id]);
      if (!missing.length) break;
      const cost = (c) => C.dust.craft[c.rarity] * (c.isPet ? C.dust.petCraftMult : 1);
      const petsMissing = missing.filter((c) => c.isPet).sort((a, b) => cost(a) - cost(b));
      const target = petsMissing[0] ?? missing.sort((a, b) => cost(a) - cost(b))[0];
      if (dust < cost(target)) break;
      dust -= cost(target);
      gain(target, day);
    }
    const n = distinct();
    for (const [k, m] of Object.entries(C.milestones)) {
      if (n >= +k && !milestonesDone.has(k)) {
        milestonesDone.add(k);
        if (m.pack) openPack(m.pack, day);
        if (m.dust) dust += m.dust;
      }
    }
  };

  // Starter: Tomi's cards are not given; Tomi the pet is.
  for (let day = 1; day <= maxDays; day++) {
    const off = rand() < 0.12; // days off happen
    const hours = off ? 0 : Math.max(0, habit * (1 + 0.35 * gauss(rand)));
    const minutes = Math.round(hours * 60);
    if (minutes >= 10) {
      const pomos = Math.floor(minutes / 25);
      const base = Math.min(minutes, C.coins.halfRateAfterMin) + Math.max(0, minutes - C.coins.halfRateAfterMin) * 0.5;
      coins += base * C.coins.perMinute + Math.min(minutes, C.coins.firstMinutes) * C.coins.firstMinutesBonus + pomos * C.coins.perPomodoro + Math.floor(pomos / 4) * C.coins.comboEvery4;
      coins += Math.min(C.coins.taskCap, Math.round(pomos * (0.6 + rand() * 0.8))) * C.coins.perTask;
      const quests = [0.8, 0.6, 0.4].filter((p) => rand() < p * Math.min(1, hours / 2)).length;
      coins += quests * C.coins.quest;
      streak++;
      if (streak === 3) coins += C.coins.streak3;
      if (hours >= goalHours) {
        coins += C.coins.dailyGoal;
        openPack('bronze', day); // free ticket
      }
      if (streak % 7 === 0) openPack('silver', day);
      if (streak % 30 === 0) openPack('gold', day);
    } else streak = 0;
    // Spend: silver packs while possible, then bronze.
    while (coins >= C.packs.silver.price) { coins -= C.packs.silver.price; openPack('silver', day); }
    while (coins >= C.packs.bronze.price * 2) { coins -= C.packs.bronze.price; openPack('bronze', day); }
    tidy(day);
    if (!complete && distinct() === CARDS.length) { complete = day; break; }
  }
  return { pets, complete, packs, days: complete ?? maxDays };
}

export function run(players = 5000, seed = 1, cfg = CONFIG) {
  const rand = rng(seed);
  const out = {};
  for (const h of [1, 2, 4]) {
    const res = Array.from({ length: players }, () => simulatePlayer(rand, h, cfg));
    const pct = (xs, p) => {
      const s = xs.map((x) => x ?? Infinity).sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor(p * s.length))];
    };
    const row = {};
    for (const pet of [...PETS]) {
      const d = res.map((r) => r.pets[pet]);
      row[pet] = [pct(d, 0.1), pct(d, 0.5), pct(d, 0.9)];
    }
    const c = res.map((r) => r.complete);
    row['Đủ album'] = [pct(c, 0.1), pct(c, 0.5), pct(c, 0.9)];
    row['Gói/ngày'] = [Math.round((res.reduce((a, r) => a + r.packs / r.days, 0) / res.length) * 10) / 10, '', ''];
    out[h + 'h/ngày'] = row;
  }
  return out;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('gacha-sim.mjs')) {
  const players = +(process.argv[2] ?? 5000), seed = +(process.argv[3] ?? 1);
  console.log(`${CARDS.length} cards · ${players} players per profile · values = days (P10 lucky / P50 typical / P90 unlucky)\n`);
  for (const [profile, row] of Object.entries(run(players, seed))) {
    console.log(profile);
    for (const [k, [a, b, c]] of Object.entries(row)) console.log(`  ${k.padEnd(9)} ${String(a).padStart(4)} / ${String(b).padStart(4)} / ${String(c).padStart(4)}`);
  }
}
