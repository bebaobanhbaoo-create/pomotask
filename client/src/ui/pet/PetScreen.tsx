/** Thú ảo: pet care, card album, pack shop and the pack-opening reveal. */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Coins, Gift, Lock, Monitor, Sparkles, Star, Utensils, Wand2 } from 'lucide-react';
import { CARDS, CARD_BY_ID, ECONOMY as E, PACK_LABEL, PETS, PET_BY_ID, RARITIES, RARITY_LABEL, SKIN_CARD, type CardDef, type PackKind, type PetId, type Rarity } from '@/core/pet/config';
import { craftCost, earnings, fusableCount, hasSkin, setProgress } from '@/core/pet/engine';
import { closeModal, toast } from '@/app/ui';
import { settings, updateSettings, useData, useSettings } from '@/data/store';
import { isDesktop } from '@/platform/bridge';
import { buyFeeder, careRules, closeOpening, craft, feed, fuse, openPack, selectPet, setSkin, usePet } from '@/pet/petStore';
import { t } from '@/i18n';
import { Modal } from '../common';
import { PetArt, type Form } from './PetArt';

/** Card art stages 0–3 map onto the four drawn forms. */
const cardForm = (c: CardDef): Form => Math.min(4, Math.max(1, c.art.stage + 1)) as Form;
import './pet.css';

const DUST_PACK: Partial<Record<PackKind, number>> = { bronze: 100, silver: 300 };

/** Show or hide one pet on the Windows taskbar. */
async function toggleTaskbarPet(pet: PetId) {
  const cur = settings().taskbarPets;
  const next = cur.includes(pet) ? cur.filter((x) => x !== pet) : [...cur, pet].slice(-4);
  await updateSettings({ taskbarPets: next });
}

export function PetModal() {
  const [tab, setTab] = useState<'pet' | 'album' | 'shop'>('pet');
  const opening = usePet((s) => s.opening);
  return (
    <Modal title={t('pet')} onClose={closeModal} wide>
      <div className="pet-screen">
        <Purse />
        <div className="segmented pet-tabs">
          <button className={tab === 'pet' ? 'on' : ''} onClick={() => setTab('pet')}>{t('pet_tab')}</button>
          <button className={tab === 'album' ? 'on' : ''} onClick={() => setTab('album')}>{t('album_tab')}</button>
          <button className={tab === 'shop' ? 'on' : ''} onClick={() => setTab('shop')}>{t('shop_tab')}</button>
        </div>
        {tab === 'pet' && <PetTab />}
        {tab === 'album' && <AlbumTab />}
        {tab === 'shop' && <ShopTab />}
      </div>
      {opening && <PackReveal />}
    </Modal>
  );
}

function Purse() {
  const { purse, col } = usePet();
  return (
    <div className="purse">
      <span title={t('coins')}><Coins size={15} /> {purse.coins.toLocaleString('vi-VN')}</span>
      <span title={t('dust')}><Sparkles size={15} /> {col.dust.toLocaleString('vi-VN')}</span>
      <span title={t('wish')}><Star size={15} /> {col.wish}/{E.wishThreshold}</span>
      {purse.tickets > 0 && <span className="ticket" title={t('tickets')}><Gift size={15} /> {purse.tickets}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- pet tab

function PetTab() {
  const { col, care, food, purse } = usePet();
  const tasks = useData((s) => s.tasks);
  const pomodoros = useData((s) => s.pomodoros);
  const active = col.activePet;
  const def = PET_BY_ID[active];
  const rules = careRules();
  const taskbarPets = useSettings().taskbarPets;
  const c = care.pets[active] ?? { hunger: 0, points: 0, level: 0 as const, starving: true, fedToday: 0, nextAt: rules.levelUp[1], loseAt: null, feederUntil: null };
  const skinOwned = hasSkin(col, active);
  const skinOn = !!col.skinOn[active] && skinOwned;
  const mood = c.starving ? 'sad' : c.hunger > 80 ? 'happy' : 'idle';
  const streak = useMemo(() => earnings({ pomodoros: Object.values(pomodoros), tasks: Object.values(tasks), dailyGoalHours: settings().dailyGoalHours }).streak, [pomodoros, tasks]);
  const span = c.nextAt !== null ? c.nextAt - (c.loseAt ?? 0) : 1;
  const grown = c.nextAt !== null ? (c.points - (c.loseAt ?? 0)) / span : 1;
  const atRisk = c.loseAt !== null && c.points - c.loseAt <= rules.feedPoints * 3;
  const capped = c.fedToday >= rules.dailyFeedCap;
  const protectedUntil = c.feederUntil && c.feederUntil > Date.now() ? c.feederUntil : null;

  return (
    <div className="pet-tab">
      <div className="pet-stage">
        <PetArt pet={active} stage={c.level} mood={mood} skin={skinOn} size={190} animate />
        <div className="pet-meta">
          <h3>{def.name} <small>{def.title}</small></h3>
          <p className="muted small">{def.personality}</p>
          <div className="bar-row">
            <span className="k">{t('hunger')}</span>
            <div className="bar"><i style={{ width: `${c.hunger}%`, background: c.starving ? '#e2574c' : c.hunger < 30 ? '#e8a33d' : '#3fb27f' }} /></div>
            <span className="v">{Math.round(c.hunger)}%{protectedUntil ? ' 🍱' : ''}</span>
          </div>
          <div className="bar-row">
            <span className="k">{def.forms[c.level]}</span>
            <div className="bar"><i style={{ width: `${Math.max(2, Math.min(100, grown * 100))}%` }} /></div>
            <span className="v">{c.nextAt !== null ? t('care_next', Math.ceil(c.nextAt - c.points)) : t('stage_max')}</span>
          </div>
          <p className="muted small">
            {t('care_points', Math.floor(c.points))}
            {c.loseAt !== null && ' · ' + t('care_lose_at', c.loseAt)}
            {' · '}
            {t('streak_days', streak)}
          </p>
          {c.starving && <p className="small warn">{t('starving', def.name, Math.round(rules.starvingCoinPenalty * 100))}</p>}
          {!c.starving && atRisk && <p className="small warn">{t('care_at_risk', def.name)}</p>}
          <div className="row-btns">
            <button
              className="btn primary"
              disabled={food < 1}
              onClick={() => void feed(active).then((e) => toast(e === 'food' ? t('no_food') : e === 'full' ? t('pet_full', def.name) : capped ? t('fed_capped') : t('fed')))}
            >
              <Utensils size={15} /> {t('feed')} ({food})
            </button>
            <button className="btn" disabled={purse.coins < E.feederCost || !!protectedUntil} onClick={() => void buyFeeder(active).then((e) => toast(e ? t('not_enough_coins') : t('feeder_bought', def.name)))}>
              <Coins size={15} /> {t('buy_feeder', E.feederCost)}
            </button>
            {skinOwned && (
              <button className={'btn' + (skinOn ? ' on' : '')} onClick={() => void setSkin(active, !skinOn)}>
                <Sparkles size={15} /> {skinOn ? t('skin_off') : t('skin_on')}
              </button>
            )}
          </div>
          <p className="muted small">{capped ? t('feed_capped_hint', rules.dailyFeedCap) : t('food_hint', rules.feedPoints, rules.dailyFeedCap - c.fedToday)}</p>
        </div>
      </div>
      <div className="set-title">{t('your_pets')}</div>
      <div className="pet-roster">
        {PETS.map((p) => {
          const owned = col.pets.includes(p.id);
          const cc = care.pets[p.id];
          const shown = taskbarPets.includes(p.id);
          return (
            <div key={p.id} className={'pet-chip' + (p.id === active ? ' on' : '') + (owned ? '' : ' locked')}>
              <button className="pick" onClick={() => (owned ? void selectPet(p.id) : toast(t('pet_locked', p.name)))} title={owned ? p.name : t('card_missing')}>
                {owned ? (
                  <PetArt pet={p.id} stage={cc?.level ?? 0} skin={!!col.skinOn[p.id]} size={56} mood={cc?.starving ? 'sad' : 'idle'} animate />
                ) : (
                  <span className="lock">
                    <Lock size={18} />
                  </span>
                )}
                <span className="nm">{owned ? p.name : '???'}</span>
              </button>
              {owned && cc && (
                <span className="mini-bar" title={t('hunger')}>
                  <i style={{ width: `${cc.hunger}%`, background: cc.starving ? '#e2574c' : cc.hunger < 30 ? '#e8a33d' : '#3fb27f' }} />
                </span>
              )}
              {owned && isDesktop() && (
                <button className={'show' + (shown ? ' on' : '')} onClick={() => void toggleTaskbarPet(p.id)} title={shown ? t('taskbar_hide_pet') : t('taskbar_show_pet')}>
                  <Monitor size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {isDesktop() && <p className="muted small">{t('taskbar_pick_hint', Math.round((rules.shownFactor - 1) * 100))}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- album

function AlbumTab() {
  const col = usePet((s) => s.col);
  const [filter, setFilter] = useState<PetId | 'all'>('all');
  const [open, setOpen] = useState<CardDef | null>(null);
  const list = CARDS.filter((c) => filter === 'all' || c.pet === filter);
  const progress = setProgress(col);
  return (
    <div className="album">
      <div className="album-head">
        <div className="chips">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>{t('all_pets')} {col.distinct}/{CARDS.length}</button>
          {PETS.map((p) => {
            const pr = progress.find((x) => x.pet === p.id)!;
            return (
              <button key={p.id} className={filter === p.id ? 'on' : ''} onClick={() => setFilter(p.id)}>
                {p.name} {pr.have}/{pr.total}
              </button>
            );
          })}
        </div>
      </div>
      <div className="card-grid">
        {list.map((c) => (
          <CardTile key={c.id} card={c} count={col.cards[c.id] ?? 0} onClick={() => setOpen(c)} />
        ))}
      </div>
      <Forge />
      {open && <CardDetail card={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Painted frame for a card: per pet and rarity, 5:7. */
export const frameSrc = (card: CardDef) => `./pets/frames/${card.pet}-${card.rarity}.webp`;

/** The frame art is optional: until it is installed, the card keeps its tinted border. */
function Frame({ card }: { card: CardDef }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return <img className="frame" src={frameSrc(card)} alt="" aria-hidden="true" onError={() => setOk(false)} />;
}

export function CardTile({ card, count, onClick, size = 'md' }: { card: CardDef; count: number; onClick?: () => void; size?: 'sm' | 'md' }) {
  const owned = count > 0;
  return (
    <button className={`card-tile r-${card.rarity} ${owned ? '' : 'missing'} ${size}`} onClick={onClick} title={owned ? card.name : t('card_missing')}>
      <span className="card-face">
        <span className="art" style={{ background: owned ? card.art.bg : undefined }}>
          {owned ? <PetArt pet={card.pet} form={cardForm(card)} mood={card.art.pose} size={size === 'sm' ? 58 : 78} /> : <span className="q">?</span>}
        </span>
        <Frame card={card} />
        {count > 1 && <span className="count">×{count}</span>}
        {card.isPet && <span className="badge pet">{t('pet_card')}</span>}
      </span>
      <span className="nm">{owned ? card.name : '???'}</span>
      <span className="rr">{RARITY_LABEL[card.rarity]}</span>
    </button>
  );
}

function CardDetail({ card, onClose }: { card: CardDef; onClose: () => void }) {
  const col = usePet((s) => s.col);
  const count = col.cards[card.id] ?? 0;
  const cost = craftCost(card.id);
  return createPortal(
    <div className="overlay dim pet-over" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`card-detail r-${card.rarity}`} role="dialog" aria-label={card.name}>
        <div className="card-face big">
          <div className="art" style={{ background: card.art.bg }}>
            {count ? <PetArt pet={card.pet} form={cardForm(card)} mood={card.art.pose} size={190} animate /> : <span className="q">?</span>}
          </div>
          <Frame card={card} />
        </div>
        <h3>{count ? card.name : '???'}</h3>
        <p className="rr">{RARITY_LABEL[card.rarity]} · {PET_BY_ID[card.pet].name}{count > 1 ? ` · ×${count}` : ''}</p>
        <p className="story">{count ? card.story : t('card_locked_story')}</p>
        {card.isPet && <p className="small">{t('pet_card_hint', PET_BY_ID[card.pet].name)}</p>}
        {card.isSkin && <p className="small">{t('skin_card_hint', PET_BY_ID[card.pet].name)}</p>}
        <div className="row-btns">
          {!count && (
            <button className="btn primary" disabled={col.dust < cost} onClick={() => void craft(card.id).then((e) => toast(e === 'dust' ? t('not_enough_dust') : e ? t('card_missing') : t('crafted', card.name)))}>
              <Wand2 size={15} /> {t('craft_for', cost)}
            </button>
          )}
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Forge() {
  const col = usePet((s) => s.col);
  const rows = RARITIES.slice(0, 3).map((r) => ({ r, n: fusableCount(col, r) }));
  return (
    <div className="forge">
      <div className="set-title">{t('forge')}</div>
      <p className="muted small">{t('forge_hint', E.fuse)}</p>
      <div className="row-btns">
        {rows.map(({ r, n }) => (
          <button key={r} className="btn" disabled={n < E.fuse} onClick={() => void fuse(r).then((ok) => toast(ok ? t('fused') : t('not_enough_dupes')))}>
            {RARITY_LABEL[r]} {n}/{E.fuse} →
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- shop

function ShopTab() {
  const { col, purse } = usePet();
  const packs: PackKind[] = ['bronze', 'silver', 'gold'];
  const buy = async (pack: PackKind, paid: 'coins' | 'ticket' | 'dust') => {
    const err = await openPack(pack, paid);
    if (err) toast(err === 'coins' ? t('not_enough_coins') : err === 'dust' ? t('not_enough_dust') : t('no_tickets'));
  };
  return (
    <div className="shop">
      {purse.tickets > 0 && (
        <div className="free-pack">
          <Gift size={18} />
          <span>{t('free_packs', purse.tickets)}</span>
          <button className="btn primary" onClick={() => void buy('bronze', 'ticket')}>{t('open_now')}</button>
        </div>
      )}
      <div className="pack-grid">
        {packs.map((p) => {
          const cfg = E.packs[p];
          return (
            <div key={p} className={'pack-card ' + p}>
              <div className="pack-art"><span>{cfg.cards}</span></div>
              <b>{PACK_LABEL[p]}</b>
              <p className="muted small">{cfg.guarantee ? t('guarantee', RARITY_LABEL[cfg.guarantee]) : t('random_cards', cfg.cards)}</p>
              <button className="btn primary" disabled={purse.coins < cfg.price} onClick={() => void buy(p, 'coins')}>
                <Coins size={15} /> {cfg.price.toLocaleString('vi-VN')}
              </button>
              {DUST_PACK[p] && (
                <button className="btn small" disabled={col.dust < DUST_PACK[p]!} onClick={() => void buy(p, 'dust')}>
                  <Sparkles size={14} /> {DUST_PACK[p]}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="set-title">{t('milestones')}</div>
      <div className="milestones">
        {E.milestones.map((m) => {
          const done = col.distinct >= m.cards;
          return (
            <div key={m.cards} className={'ms' + (done ? ' done' : '')}>
              <b>{m.cards} {t('cards_word')}</b>
              <span className="muted small">{m.reward.dust ? t('reward_dust', m.reward.dust) : m.reward.gold ? PACK_LABEL.gold : PACK_LABEL.silver}</span>
              <span className="muted small">{Math.min(col.distinct, m.cards)}/{m.cards}</span>
            </div>
          );
        })}
      </div>
      <p className="muted small">{t('earn_hint')}</p>
    </div>
  );
}

// ---------------------------------------------------------------- reveal

function PackReveal() {
  const opening = usePet((s) => s.opening)!;
  const [flipped, setFlipped] = useState<number[]>([]);
  // A pack synced from another version could name a card this build does not have.
  const all = [...opening.cards, ...(opening.wishPick ? [opening.wishPick] : [])].filter((id) => CARD_BY_ID[id]);
  useEffect(() => setFlipped([]), [opening]);
  const allOpen = flipped.length >= all.length;
  const best = all.reduce((a, id) => Math.max(a, RARITIES.indexOf(CARD_BY_ID[id].rarity)), 0);
  return createPortal(
    <div className="overlay dim reveal pet-over" onMouseDown={(e) => e.target === e.currentTarget && allOpen && closeOpening()}>
      <div className="reveal-box" role="dialog" aria-label={t('opening_pack')}>
        <h3>{PACK_LABEL[opening.pack]}</h3>
        <div className="reveal-cards">
          {all.map((id, i) => {
            const card = CARD_BY_ID[id];
            const isOpen = flipped.includes(i);
            return (
              <button
                key={i}
                className={`flip-card r-${card.rarity} ${isOpen ? 'open' : ''} ${!isOpen && RARITIES.indexOf(card.rarity) >= 2 ? 'glow' : ''}`}
                onClick={() => setFlipped((f) => (f.includes(i) ? f : [...f, i]))}
                aria-label={isOpen ? card.name : t('flip_card')}
              >
                {isOpen ? (
                  <>
                    <span className="card-face">
                      <span className="art" style={{ background: card.art.bg }}>
                        <PetArt pet={card.pet} form={cardForm(card)} mood={card.art.pose} size={76} />
                      </span>
                      <Frame card={card} />
                    </span>
                    <span className="nm">{card.name}</span>
                    <span className="rr">{RARITY_LABEL[card.rarity]}</span>
                  </>
                ) : (
                  <span className="back">?</span>
                )}
              </button>
            );
          })}
        </div>
        <div className="row-btns">
          {!allOpen && <button className="btn" onClick={() => setFlipped(all.map((_, i) => i))}>{t('flip_all')}</button>}
          {allOpen && <button className="btn primary" onClick={closeOpening}>{t('done')}</button>}
        </div>
        {opening.wishPick && allOpen && <p className="small">{t('wish_granted', CARD_BY_ID[opening.wishPick].name)}</p>}
        {allOpen && best >= 2 && <p className="small">{t('nice_pull', RARITY_LABEL[RARITIES[best] as Rarity])}</p>}
      </div>
    </div>,
    document.body,
  );
}

export const petSkinCard = SKIN_CARD;
