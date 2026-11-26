import { describe, expect, it } from 'vitest';
import { CARDS, CARD_BY_ID, ECONOMY as E, PETS, PET_CARD, RARITIES } from './config';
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

  it('feeding fills hunger and it drains over time', () => {
    const now = Date.now();
    const col = collection(st(ev({ id: 'f', at: now - 5 * 3_600_000, kind: 'feed', pet: 'tomi' })), now);
    expect(col.care.tomi.hunger).toBe(100 - 5 * E.hungerPerHour);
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
