/**
 * The taskbar stage is a transparent Electron window: with no CSS it renders
 * as a white box sitting on the taskbar. That is exactly what happened once —
 * a rewrite of pet.css dropped the whole stage section and nothing failed, so
 * the break only showed up in a screenshot weeks later. These checks tie the
 * class names the component uses to the rules the stylesheet must carry.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = join(process.cwd(), 'src', 'ui', 'pet');
const css = readFileSync(join(here, 'pet.css'), 'utf8');
const tsx = readFileSync(join(here, 'TaskbarPet.tsx'), 'utf8');

describe('the taskbar stage stylesheet', () => {
  it('styles every class the stage renders', () => {
    const used = [...new Set([...tsx.matchAll(/\btb-[a-z-]+/g)].map((m) => m[0]))];
    expect(used.length).toBeGreaterThan(4);
    for (const cls of used) expect(css, `pet.css has no rule for .${cls}`).toContain(cls);
  });

  it('keeps the window transparent, so no white box lands on the taskbar', () => {
    expect(css).toMatch(/html\.tb-root[\s\S]{0,120}background:\s*transparent/);
  });

  it('measures the stage against the taskbar height the main process sends', () => {
    expect(tsx).toContain("'--bar'");
    expect(css).toContain('--bar');
    expect(css).toMatch(/\.tb-floor[\s\S]{0,200}var\(--bar\)/);
  });
});
