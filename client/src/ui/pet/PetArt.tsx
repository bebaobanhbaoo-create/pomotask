/**
 * Pet artwork. The characters are illustrations in `public/pets` (cut out of the
 * reference sheet by scripts/pet_art.py), with small drawn overlays for mood.
 */
import type { PetId, Pose } from '@/core/pet/config';

/** 0 = hạt/trứng, 1 = dạng cơ bản, 2 = dạng giữa, 3 = dạng cuối. */
export type Form = 0 | 1 | 2 | 3;

export const formSrc = (pet: PetId, form: Form) => `./pets/${pet}-f${form}.png`;
/** Large hero portrait of the base form. */
export const heroSrc = (pet: PetId) => `./pets/${pet}.png`;

export interface ArtProps {
  pet: PetId;
  /** Growth stage 0–2 → base, middle, final form. */
  stage?: 0 | 1 | 2;
  /** Use an exact form image instead of the growth stage. */
  form?: Form;
  pose?: Pose;
  skin?: boolean;
  size?: number;
  /** Use the big hero illustration when showing the base form. */
  hero?: boolean;
  animate?: boolean;
  className?: string;
}

export function petImage({ pet, stage = 0, form, skin, hero }: Pick<ArtProps, 'pet' | 'stage' | 'form' | 'skin' | 'hero'>): string {
  if (form !== undefined) return formSrc(pet, form);
  if (skin) return formSrc(pet, 3);
  const f: Form = stage === 2 ? 3 : stage === 1 ? 2 : 1;
  return hero && f === 1 ? heroSrc(pet) : formSrc(pet, f);
}

/** Mood overlay: zzz while asleep, a sweat drop when hungry, sparkles when happy. */
function Mood({ pose, size }: { pose: Pose; size: number }) {
  if (pose === 'sleep')
    return (
      <svg className="pet-mood" viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
        <text x="70" y="26" fontSize="15" fontWeight="700" fill="#7b8398" className="z1">z</text>
        <text x="83" y="14" fontSize="11" fontWeight="700" fill="#7b8398" className="z2">z</text>
      </svg>
    );
  if (pose === 'sad')
    return (
      <svg className="pet-mood" viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
        <path d="M74 20 q5 9 0 12 a4.2 4.2 0 0 1 -5 -6 z" fill="#7cc5ea" className="drop" />
      </svg>
    );
  if (pose === 'happy')
    return (
      <svg className="pet-mood" viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
        {[
          [18, 18, 4],
          [82, 24, 3],
          [74, 10, 2.4],
        ].map(([x, y, r], i) => (
          <path
            key={i}
            className={'spark s' + i}
            d={`M${x} ${y - r * 2} l${r * 0.55} ${r * 1.45} l${r * 1.45} ${r * 0.55} l${-r * 1.45} ${r * 0.55} l${-r * 0.55} ${r * 1.45} l${-r * 0.55} ${-r * 1.45} l${-r * 1.45} ${-r * 0.55} l${r * 1.45} ${-r * 0.55} z`}
            fill="#ffd36b"
          />
        ))}
      </svg>
    );
  return null;
}

export function PetArt({ pet, stage = 0, form, pose = 'idle', skin = false, size = 96, hero = false, animate = false, className }: ArtProps) {
  const src = petImage({ pet, stage, form, skin, hero });
  return (
    <span className={(className ? className + ' ' : '') + 'pet-art' + (animate ? ' anim' : '') + (pose === 'sad' ? ' dim' : '')} style={{ width: size, height: size }}>
      <img src={src} alt={pet} width={size} height={size} draggable={false} loading="lazy" />
      <Mood pose={pose} size={size} />
    </span>
  );
}
