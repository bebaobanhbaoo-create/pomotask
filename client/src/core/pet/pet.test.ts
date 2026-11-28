import { describe, expect, it } from 'vitest';
import { CARDS, CARD_BY_ID, CARE, ECONOMY as E, PETS, PET_CARD, RARITIES, type PetId } from './config';
import { coinsAfterStarving, computeCare, foodAvailable, type CareEvent } from './care';
import { dayKey } from '../dates';
import {
  collection,
  craftCost,
  dayCoins,
  earnings,
  freeTickets,
  fusableCount,
  fuseSpend,
  initialPet,
  mergePet,
  rollPack,
  seededRng,
  setProgress,
  wallet,
  wishPick,
  type PetEvent,
  type PetState,
} from './engine';
import type { Pomodoro, Task } from '../types';

const at = (day: string, h = 10) => new Date(`${day}T${String(h).padStart(2, '0')}:00`).getTime();
const pomo = (day: string, minutes: number, i = 0, manual = false): Pomodoro => ({
  id: `${day}-${i}`,
  updatedAt: 1,
  deleted: false,
  dirty: 0,
  taskId: null,
  subtaskId: null,
  start: at(day) - minutes * 60000,
  end: at(day),
  duration: minutes * 60,
  manual,
  kind: 'countdown',
});
const task = (day: string, i = 0): Task =>
  ({ id: `t${day}${i}`, updatedAt: 1, deleted: false, dirty: 0, completed: true, completedAt: at(day), name: 'x', projectId: 'p', note: '', priority: 0, estimatedPomodoros: 0, pomodoroLength: null, dueDate: null, isToday: false, reminderAt: null, repeat: null, tagIds: [], order: 0, createdAt: 1 }) as Task;

describe('card set', () => {
  it('has 50 cards, one pet card per unlockable pet and one skin per pet', () => {
    expect(CARDS).toHaveLength(50);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(50);
    expect(Object.keys(PET_CARD).sort()).toEqual(['bong', 'kai', 'lumi', 'mochi', 'sora']);
    for (const p of PETS) expect(CARDS.filter((c) => c.pet === p.id && c.isSkin)).toHaveLength(1);
  });

  it('rarer pets have richer sets', () => {
    const epicUp = (id: string) => CARDS.filter((c) => c.pet === id && RARITIES.indexOf(c.rarity) >= 2).length;
    expect(epicUp('sora')).toBeGreaterThan(epicUp('lumi'));
    expect(epicUp('lumi')).toBeGreaterThan(epicUp('bong'));
    expect(CARD_BY_ID[PET_CARD.sora!].rarity).toBe('legendary');
    expect(CARD_BY_ID[PET_CARD.bong!].rarity).toBe('rare');
  });
});

describe('earning', () => {
  it('ignores short and manual sessions, pays the first-hour bonus and the daily goal', () => {
    expect(dayCoins(5, 0, false, 1)).toBe(0);
    // 60 min: 60 coins + 60 bonus + 2 units ×5 = 130
    expect(dayCoins(60, 0, false, 1)).toBe(130);
    expect(dayCoins(60, 3, true, 1)).toBe(130 + 9 + E.coins.dailyGoal);
    // beyond 8 h the same extra minutes are worth clearly less
    const over = dayCoins(600, 0, false, 1) - dayCoins(480, 0, false, 1);
    const under = dayCoins(480, 0, false, 1) - dayCoins(360, 0, false, 1);
    expect(over).toBeLessThan(under - 30);
  });

  it('derives coins from records and never counts a manual record', () => {
    const e = earnings({ pomodoros: [pomo('2026-11-24', 50), pomo('2026-11-25', 25, 1), pomo('2026-11-25', 999, 2, true)], tasks: [task('2026-11-25')], dailyGoalHours: 1 });
    expect(e.days).toHaveLength(2);
    expect(e.days[0].minutes).toBe(25);
    expect(e.total).toBe(dayCoins(50, 0, false, 1) + dayCoins(25, 1, false, 2));
    expect(e.streak).toBe(2);
  });

  it('counts one free ticket per day the goal was met', () => {
    const e = earnings({ pomodoros: [pomo('2026-11-24', 70), pomo('2026-11-25', 20, 1)], tasks: [], dailyGoalHours: 1 });
    expect(freeTickets(e.days)).toBe(1);
  });
});

describe('collection and wallet', () => {
  const ev = (e: Partial<PetEvent> & { kind: PetEvent['kind']; id: string }): PetEvent => ({ at: 1, ...e }) as PetEvent;
  const st = (...events: PetEvent[]): PetState => ({ events });

  it('starts with Tomi only, no cards', () => {
    const col = collection(initialPet());
    expect(col.pets).toEqual(['tomi']);
    expect(col.distinct).toBe(0);
    expect(wallet(500, 2, col)).toEqual({ coins: 500, tickets: 2 });
  });

  it('a pet card unlocks its pet; duplicates become star dust', () => {
    const col = collection(st(ev({ id: 'p1', kind: 'pack', pack: 'bronze', paid: 'coins', cards: [PET_CARD.bong!, PET_CARD.bong!, 'tomi-seed'] })));
    expect(col.pets).toContain('bong');
    expect(col.distinct).toBe(2);
    expect(col.dust).toBe(E.dust.value.rare);
    expect(wallet(500, 0, col).coins).toBe(500 - E.packs.bronze.price);
  });

  it('crafting spends dust and adds the card', () => {
    const col = collection(st(ev({ id: 'g', kind: 'grant', dust: 1000 }), ev({ id: 'c', kind: 'craft', card: PET_CARD.lumi!, dust: craftCost(PET_CARD.lumi!) })));
    expect(col.pets).toContain('lumi');
    expect(col.dust).toBe(1000 - craftCost(PET_CARD.lumi!));
    expect(craftCost(PET_CARD.lumi!)).toBe(Math.round(E.dust.craft.epic * E.dust.petCraftMult));
  });

  it('merging two devices never double counts or loses events', () => {
    const a = st(ev({ id: 'p1', kind: 'pack', pack: 'bronze', paid: 'coins', cards: ['tomi-seed'] }));
    const b = st(ev({ id: 'p1', kind: 'pack', pack: 'bronze', paid: 'coins', cards: ['tomi-seed'] }), ev({ id: 'p2', at: 2, kind: 'pack', pack: 'bronze', paid: 'coins', cards: ['tomi-water'] }));
    const m = mergePet(a, b);
    expect(m.events).toHaveLength(2);
    expect(JSON.stringify(mergePet(a, b))).toBe(JSON.stringify(mergePet(b, a)));
    expect(collection(m).distinct).toBe(2);
  });

  it('only an owned pet can be selected', () => {
    expect(collection(st(ev({ id: 's', kind: 'select', pet: 'sora' }))).activePet).toBe('tomi');
    expect(collection(st(ev({ id: 'p', kind: 'pack', pack: 'bronze', paid: 'coins', cards: [PET_CARD.sora!] }), ev({ id: 's', at: 2, kind: 'select', pet: 'sora' }))).activePet).toBe('sora');
  });
});

describe('packs', () => {
  it('a silver pack always holds a rare or better; gold an epic or better', () => {
    const col = collection(initialPet());
    for (let s = 0; s < 60; s++) {
      const silver = rollPack('silver', col, seededRng(s)).map((id) => CARD_BY_ID[id].rarity);
      expect(silver).toHaveLength(5);
      expect(silver.some((r) => RARITIES.indexOf(r) >= 1)).toBe(true);
      const gold = rollPack('gold', col, seededRng(s)).map((id) => CARD_BY_ID[id].rarity);
      expect(gold).toHaveLength(10);
      expect(gold.some((r) => RARITIES.indexOf(r) >= 2)).toBe(true);
    }
  });

  it('pity guarantees an epic and a legendary once the counters are full', () => {
    const base = collection(initialPet());
    const epicDue = { ...base, sinceEpic: E.pity.epic - 1 };
    expect(rollPack('bronze', epicDue, seededRng(3)).some((id) => RARITIES.indexOf(CARD_BY_ID[id].rarity) >= 2)).toBe(true);
    const legDue = { ...base, sinceLegendary: E.pity.legendary - 1 };
    expect(rollPack('bronze', legDue, seededRng(3)).some((id) => CARD_BY_ID[id].rarity === 'legendary')).toBe(true);
  });

  it('the same seed gives the same pack (devices replay identically)', () => {
    const col = collection(initialPet());
    expect(rollPack('silver', col, seededRng(42))).toEqual(rollPack('silver', col, seededRng(42)));
  });

  it('the wish counter grants the rarest missing pet card', () => {
    const col = collection(initialPet());
    expect(wishPick(col, 'bronze')).toBeNull();
    expect(wishPick({ ...col, wish: E.wishThreshold - 1 }, 'bronze')).toBe(PET_CARD.sora);
    const allPets = { ...col, wish: E.wishThreshold, cards: Object.fromEntries(CARDS.filter((c) => c.isPet).map((c) => [c.id, 1])) };
    expect(wishPick(allPets, 'bronze')).toBeNull();
  });
});

describe('fusing', () => {
  it('needs 10 duplicates of one rarity and never spends the last copy', () => {
    const cards: Record<string, number> = {};
    for (const c of CARDS.filter((x) => x.rarity === 'common').slice(0, 5)) cards[c.id] = 3;
    const col = { ...collection(initialPet()), cards };
    expect(fusableCount(col, 'common')).toBe(10);
    const spend = fuseSpend(col, 'common')!;
    expect(Object.values(spend).reduce((a, b) => a + b, 0)).toBe(E.fuse);
    for (const [id, n] of Object.entries(spend)) expect(n).toBeLessThanOrEqual(cards[id] - 1);
    expect(fuseSpend({ ...col, cards: { [CARDS[0].id]: 2 } }, 'common')).toBeNull();
    expect(fuseSpend(col, 'legendary')).toBeNull();
  });
});

describe('set progress', () => {
  it('counts cards per pet', () => {
    const col = collection({ events: [{ id: 'p', at: 1, kind: 'pack', pack: 'bronze', paid: 'coins', cards: ['tomi-seed', 'tomi-water'] }] });
    const tomi = setProgress(col).find((x) => x.pet === 'tomi')!;
    expect(tomi).toEqual({ pet: 'tomi', have: 2, total: 6 });
  });
});

describe('raising a pet (harsh)', () => {
  const H = 3_600_000;
  const DAY = 24 * H;
  const t0 = new Date('2026-11-01T08:00').getTime();
  const R = CARE.harsh;
  const days = (n: number) => new Set(Array.from({ length: n }, (_, i) => dayKey(t0 + i * DAY)));
  const run = (events: CareEvent[], now: number, focus = days(60)) => computeCare({ events, focusDays: focus, firstDay: dayKey(t0), now, difficulty: 'harsh' });
  const feeds = (pet: PetId, from: number, n: number, gap = H) => Array.from({ length: n }, (_, i) => ({ at: from + i * gap, kind: 'feed' as const, pet }));

  it('starts with a part-full pet that has no points', () => {
    const c = run([{ at: t0, kind: 'unlock', pet: 'tomi' }], t0).pets.tomi;
    expect(c.hunger).toBe(R.startHunger);
    expect(c.points).toBe(0);
    expect(c.level).toBe(0);
  });

  it('feeding raises points and fullness, and levels the pet up', () => {
    const need = Math.ceil(R.levelUp[1] / R.feedPoints);
    // Spread over enough days that the daily cap does not bite.
    const ev: CareEvent[] = [{ at: t0, kind: 'unlock', pet: 'tomi' }];
    for (let i = 0; i < need; i++) ev.push({ at: t0 + Math.floor(i / R.dailyFeedCap) * DAY + (i % R.dailyFeedCap) * H, kind: 'feed', pet: 'tomi' });
    const end = ev[ev.length - 1].at + 60_000;
    const c = run(ev, end).pets.tomi;
    expect(c.points).toBeGreaterThanOrEqual(R.levelUp[1]);
    expect(c.level).toBe(1);
    expect(c.hunger).toBeGreaterThan(0);
  });

  it('only the first portions of a day count for points', () => {
    const ev = [{ at: t0, kind: 'unlock' as const, pet: 'tomi' as PetId }, ...feeds('tomi', t0, R.dailyFeedCap + 4, 60_000)];
    const c = run(ev, t0 + 10 * 60_000).pets.tomi;
    expect(c.points).toBe(R.dailyFeedCap * R.feedPoints);
    expect(c.fedToday).toBe(R.dailyFeedCap + 4);
  });

  it('empties in under a day and then eats into the points', () => {
    const ev: CareEvent[] = [{ at: t0, kind: 'unlock', pet: 'tomi' }, ...feeds('tomi', t0, R.dailyFeedCap)];
    const fed = run(ev, t0 + R.dailyFeedCap * H).pets.tomi;
    const hungry = run(ev, t0 + 2 * DAY).pets.tomi;
    expect(hungry.hunger).toBe(0);
    expect(hungry.starving).toBe(true);
    expect(hungry.points).toBeLessThan(fed.points);
  });

  it('takes a form back when the pet is left alone (and never drops below the first)', () => {
    const ev: CareEvent[] = [{ at: t0, kind: 'unlock', pet: 'tomi' }];
    for (let i = 0; i < 20; i++) ev.push({ at: t0 + Math.floor(i / R.dailyFeedCap) * DAY + (i % R.dailyFeedCap) * H, kind: 'feed', pet: 'tomi' });
    const grown = run(ev, t0 + 3 * DAY).pets.tomi;
    expect(grown.level).toBe(1);
    const abandoned = run(ev, t0 + 10 * DAY, days(3)).pets.tomi;
    expect(abandoned.level).toBe(0);
    expect(abandoned.points).toBe(0);
  });

  it('an auto feeder protects the pet for three days', () => {
    const ev: CareEvent[] = [{ at: t0, kind: 'unlock', pet: 'tomi' }, ...feeds('tomi', t0, 6), { at: t0 + 6 * H, kind: 'feeder', pet: 'tomi' }];
    const inside = run(ev, t0 + 2 * DAY).pets.tomi;
    expect(inside.hunger).toBe(100);
    expect(inside.starving).toBe(false);
    const after = run(ev, t0 + 6 * DAY).pets.tomi;
    expect(after.starving).toBe(true);
  });

  it('pets that are not the active one fall behind far more slowly', () => {
    const ev: CareEvent[] = [
      { at: t0, kind: 'unlock', pet: 'tomi' },
      { at: t0, kind: 'unlock', pet: 'bong' },
      ...feeds('tomi', t0, 3),
      ...feeds('bong', t0, 3),
      { at: t0 + 4 * H, kind: 'select', pet: 'tomi' },
    ];
    const r = run(ev, t0 + 20 * H);
    expect(r.pets.bong.hunger).toBeGreaterThan(r.pets.tomi.hunger);
  });

  it('docks coins for the hours the active pet went hungry', () => {
    const starving = { '2026-11-01': 24, '2026-11-02': 12 };
    expect(coinsAfterStarving({ '2026-11-01': 100, '2026-11-02': 100, '2026-11-03': 100 }, starving, 'harsh')).toBe(Math.round(100 * 0.8 + 100 * 0.9 + 100));
    expect(coinsAfterStarving({ '2026-11-01': 100 }, starving, 'easy')).toBe(100);
  });

  it('food comes from recent sessions and spoils', () => {
    const now = t0 + 10 * DAY;
    const ends = [now - 1 * H, now - 10 * H, now - 47 * H, now - 60 * H];
    expect(foodAvailable(ends, [], now, 'harsh')).toBe(3);
    expect(foodAvailable(ends, [now - 2 * H], now, 'harsh')).toBe(2);
    expect(foodAvailable(ends, [now - 2 * H, now - 3 * H, now - 4 * H, now - 5 * H], now, 'harsh')).toBe(0);
  });

  it('easy mode drains slower, never docks coins and ignores idle days', () => {
    const ev: CareEvent[] = [{ at: t0, kind: 'unlock', pet: 'tomi' }];
    const after = (d: 'easy' | 'harsh') => computeCare({ events: ev, focusDays: new Set(), firstDay: dayKey(t0), now: t0 + 20 * H, difficulty: d }).pets.tomi;
    expect(after('easy').hunger).toBeGreaterThan(after('harsh').hunger);
    expect(CARE.easy.starvingCoinPenalty).toBe(0);
    expect(CARE.easy.noFocusDayPenalty).toBe(0);
  });
});

describe('two devices that both spent the same thing', () => {
  const ev = (e: Partial<PetEvent> & { kind: PetEvent['kind']; id: string }): PetEvent => ({ at: 1, ...e }) as PetEvent;
  const st = (...events: PetEvent[]): PetState => ({ events });
  const dup = (card: string, n: number) => st(...Array.from({ length: n }, (_, i) => ev({ id: `p${i}`, at: i + 1, kind: 'pack', pack: 'bronze', paid: 'coins', cards: [card] })));

  it('never lets star dust go negative when both devices crafted', () => {
    const base = st(ev({ id: 'g', kind: 'grant', dust: 600 }));
    const a = { events: [...base.events, ev({ id: 'c1', at: 2, kind: 'craft', card: 'tomi-seed', dust: 600 })] };
    const b = { events: [...base.events, ev({ id: 'c2', at: 3, kind: 'craft', card: 'tomi-water', dust: 600 })] };
    const col = collection(mergePet(a, b));
    expect(col.dust).toBe(0);
    expect(col.dust).toBeGreaterThanOrEqual(0);
  });

  it('never lets the wish counter go negative when both devices spent it', () => {
    const a = ev({ id: 'w1', at: 2, kind: 'pack', pack: 'bronze', paid: 'coins', cards: ['tomi-seed'], wishPick: PET_CARD.bong });
    const b = ev({ id: 'w2', at: 3, kind: 'pack', pack: 'bronze', paid: 'coins', cards: ['tomi-water'], wishPick: PET_CARD.mochi });
    const col = collection(mergePet(st(a), st(b)));
    expect(col.wish).toBeGreaterThanOrEqual(0);
  });

  it('does not hand out a free card when the same duplicates are fused twice', () => {
    const cardId = CARDS.find((c) => c.rarity === 'common')!.id;
    const base = dup(cardId, 11); // one copy to keep, ten to spend
    const spend = { [cardId]: 10 };
    const a = { events: [...base.events, ev({ id: 'f1', at: 50, kind: 'fuse', spent: spend, got: 'tomi-warrior' })] };
    const b = { events: [...base.events, ev({ id: 'f2', at: 51, kind: 'fuse', spent: spend, got: 'tomi-cheer' })] };
    const col = collection(mergePet(a, b));
    // Only the fuse the duplicates could pay for counts.
    expect(col.cards['tomi-warrior'] ?? 0).toBe(1);
    expect(col.cards['tomi-cheer'] ?? 0).toBe(0);
    expect(col.cards[cardId]).toBe(1);
  });

  it('a fuse naming cards that are not there pays out nothing', () => {
    const col = collection(st(ev({ id: 'f', kind: 'fuse', spent: { 'tomi-seed': 10 }, got: 'tomi-general' })));
    expect(col.cards['tomi-general']).toBeUndefined();
    expect(col.distinct).toBe(0);
  });

  it('a dust-paid pack costs its listed price', () => {
    const col = collection(st(ev({ id: 'g', kind: 'grant', dust: 500 }), ev({ id: 'p', at: 2, kind: 'pack', pack: 'silver', paid: 'dust', cards: ['tomi-seed'] })));
    expect(col.dust).toBe(500 - 300);
  });
});

describe('wish counter', () => {
  it('skips a pet card the pack itself just produced', () => {
    const col = { ...collection(initialPet()), wish: E.wishThreshold };
    expect(wishPick(col, 'bronze', [])).toBe(PET_CARD.sora);
    expect(wishPick(col, 'bronze', [PET_CARD.sora!])).toBe(PET_CARD.lumi);
  });
});

describe('care replay', () => {
  it('keeps events from a device whose clock runs ahead', () => {
    const now = new Date('2026-11-10T10:00').getTime();
    const ahead = now + 3 * 3_600_000;
    const r = computeCare({ events: [{ at: ahead, kind: 'unlock', pet: 'tomi' }, { at: ahead, kind: 'feed', pet: 'tomi' }], focusDays: new Set(), now, difficulty: 'harsh' });
    expect(r.pets.tomi).toBeDefined();
    expect(r.pets.tomi.points).toBe(CARE.harsh.feedPoints);
  });
});
