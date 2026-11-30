/**
 * The taskbar companion runs in its own Electron window on the #pet route and
 * talks to the main process over IPC. These tests stand in for that bridge.
 */
import { expect, test } from '@playwright/test';

test('taskbar pet: the thought bubble waits for the cursor', async ({ page }) => {
  // The stage talks to Electron over IPC; stand in for it before the app boots.
  await page.addInitScript(() => {
    let send: ((s: unknown) => void) | null = null;
    (window as unknown as { pomotaskDesktop: unknown }).pomotaskDesktop = {
      onPetState: (cb: (s: unknown) => void) => { send = cb; },
      petReady: () => send?.({
        pets: [{ id: 'tomi', stage: 0, skin: false, hungry: false, lead: true }],
        bg: 1, phase: 'work', running: true, display: '18:42', task: 'Viết báo cáo quý 4', bar: 46,
      }),
      petInteractive: () => undefined,
      petAction: () => undefined,
    };
  });
  await page.goto('/#pet');
  const pet = page.locator('.pet-art').first();
  await expect(pet).toBeVisible();

  // At rest the taskbar stays clear: a pet, and nothing else.
  await expect(page.locator('.tb-think')).toHaveCount(0);

  await pet.hover();
  await expect(page.locator('.tb-think')).toContainText('18:42');
  await expect(page.locator('.tb-think')).toContainText('Viết báo cáo quý 4');

  // Moving onto the bubble keeps it up, so it does not flee the cursor.
  await page.locator('.tb-think').hover();
  await expect(page.locator('.tb-think')).toBeVisible();

  // Away from both, it goes again.
  await page.mouse.move(2, 2);
  await expect(page.locator('.tb-think')).toHaveCount(0);
});
