/**
 * Pet artwork: illustrated characters from `public/pets`, brought to life with
 * CSS. Every mood has its own motion (breathing, hopping, nodding while
 * eating…) plus little particles, so the same picture reads as alive.
 */
import { memo } from 'react';
import type { PetId } from '@/core/pet/config';

/** 1 = baby, 2 = young, 3 = adult, 4 = legendary. */
export type Form = 1 | 2 | 3 | 4;
export type Mood = 'idle' | 'happy' | 'focus' | 'sleep' | 'sad' | 'eat' | 'walk' | 'cheer' | 'talk';

export interface ArtProps {
  pet: PetId;
  /** Growth level 0–2 → forms 2, 3, 4. */
  stage?: 0 | 1 | 2;
  /** Exact form, overriding the growth level (cards use this). */
  form?: Form;
  mood?: Mood;
  /** Wear the legendary costume (form 4). */
  skin?: boolean;
  size?: number;
  /** Face left instead of right. */
  flip?: boolean;
  animate?: boolean;
  className?: string;
  /** Seconds of delay so a group of pets doesn't move in lockstep. */
  phase?: number;
  onClick?: () => void;
  title?: string;
}

export const formSrc = (pet: PetId, form: Form) => `./pets/${pet}-f${form}.webp`;

export function petForm(stage: 0 | 1 | 2 = 0, form?: Form, skin?: boolean): Form {
  if (form) return form;
  if (skin) return 4;
  return (stage + 2) as Form;
}

/** Small drawn extras that sell the mood. */
function Particles({ mood }: { mood: Mood }) {
  if (mood === 'sleep')
    return (
      <span className="pt zzz" aria-hidden="true">
        <i>z</i>
        <i>z</i>
        <i>z</i>
      </span>
    );
  if (mood === 'sad')
    return (
      <span className="pt drop" aria-hidden="true">
        <i />
      </span>
    );
  if (mood === 'happy' || mood === 'cheer')
    return (
      <span className="pt spark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    );
  if (mood === 'eat')
    return (
      <span className="pt crumbs" aria-hidden="true">
        <i />
        <i />
      </span>
    );
  if (mood === 'focus')
    return (
      <span className="pt sweat" aria-hidden="true">
        <i />
      </span>
    );
  return null;
}

export const PetArt = memo(function PetArt({
  pet,
  stage = 0,
  form,
  mood = 'idle',
  skin = false,
  size = 96,
  flip = false,
  animate = false,
  className,
  phase = 0,
  onClick,
  title,
}: ArtProps) {
  const src = formSrc(pet, petForm(stage, form, skin));
  const style = { width: size, height: size, ...(phase ? { ['--phase' as string]: `-${phase}s` } : {}) } as React.CSSProperties;
  const Tag = onClick ? 'button' : 'span';
  return (
    <Tag className={[className, 'pet-art', animate ? 'anim' : '', flip ? 'flip' : '', onClick ? 'tap' : ''].filter(Boolean).join(' ')} style={style} data-mood={mood} onClick={onClick} title={title} aria-label={onClick ? (title ?? pet) : undefined}>
      <img className="pet-img" src={src} alt={onClick ? '' : pet} width={size} height={size} draggable={false} />
      <Particles mood={mood} />
    </Tag>
  );
});
