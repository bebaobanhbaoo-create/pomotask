import { expect, test, type Page } from '@playwright/test';

async function addTask(page: Page, name: string) {
  const input = page.locator('.add-task input');
  await input.click();
  await input.fill(name);
  await input.press('Enter');
  await expect(page.locator('.task-row .name', { hasText: name })).toBeVisible();
}

/** Notes as they are stored locally, for checking that a save really landed. */
async function storedNotes(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res) => {
      const q = indexedDB.open('pomotask');
      q.onsuccess = () => res(q.result);
    });
    const rows = await new Promise<{ note?: string }[]>((r) => {
      const q = db.transaction('tasks').objectStore('tasks').getAll();
      q.onsuccess = () => r(q.result);
    });
    return rows.map((t) => t.note ?? '');
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Hôm nay' })).toBeVisible();
});

test('add, complete and uncomplete a task; data survives reload', async ({ page }) => {
  await addTask(page, 'Viết báo cáo');
  await addTask(page, 'Đọc sách');
  await expect(page.locator('.stat').nth(1)).toContainText('2');
  await page.locator('.task-row', { hasText: 'Viết báo cáo' }).getByRole('button', { name: 'Đánh dấu hoàn thành' }).click();
  await expect(page.locator('.task-row.done', { hasText: 'Viết báo cáo' })).toBeVisible();
  await expect(page.locator('.stat').nth(3)).toContainText('1');
  await page.reload();
  await expect(page.locator('.task-row.done', { hasText: 'Viết báo cáo' })).toBeVisible();
  await page.locator('.task-row.done', { hasText: 'Viết báo cáo' }).getByRole('button', { name: 'Đánh dấu chưa hoàn thành' }).click();
  await expect(page.locator('.task-row.done')).toHaveCount(0);
});

test('task detail: rename, priority, subtask, note', async ({ page }) => {
  await addTask(page, 'Nhiệm vụ A');
  await page.locator('.task-row .name', { hasText: 'Nhiệm vụ A' }).click();
  const detail = page.getByLabel('task detail');
  await detail.locator('textarea.title').fill('Nhiệm vụ B');
  await detail.locator('textarea.title').press('Enter');
  await expect(page.locator('.task-row .name', { hasText: 'Nhiệm vụ B' })).toBeVisible();
  await detail.getByRole('button', { name: 'Ưu tiên' }).click();
  await page.locator('.popover').getByText('Ưu tiên cao').click();
  await expect(page.locator('.task-row .check.p3')).toBeVisible();
  await detail.getByPlaceholder('Thêm nhiệm vụ con…').fill('Bước 1');
  await detail.getByPlaceholder('Thêm nhiệm vụ con…').press('Enter');
  await expect(page.locator('.task-row', { hasText: 'Nhiệm vụ B' })).toContainText('0/1');
  await detail.getByPlaceholder('Thêm ghi chú…').fill('ghi chú');
  await page.locator('.main-title h1').click(); // blur saves
  // Saving is asynchronous: wait for it to reach the database before reloading.
  await expect.poll(() => storedNotes(page)).toContain('ghi chú');
  await page.reload();
  await page.locator('.task-row .name', { hasText: 'Nhiệm vụ B' }).click();
  await expect(page.getByLabel('task detail').getByPlaceholder('Thêm ghi chú…')).toHaveValue('ghi chú');
});

test('timer: start, survives reload, pause; keyboard shortcuts', async ({ page }) => {
  await addTask(page, 'Tập trung');
  await page.locator('.task-row', { hasText: 'Tập trung' }).getByRole('button', { name: 'Bắt đầu tính giờ' }).click();
  await expect(page.locator('.dial .time')).toHaveText(/24:5\d/);
  await page.reload();
  await expect(page.locator('.mini-timer .ring')).toHaveText(/24:\d\d/);
  await page.keyboard.press(' '); // pause
  const paused = await page.locator('.mini-timer .ring').textContent();
  await page.waitForTimeout(1500);
  await expect(page.locator('.mini-timer .ring')).toHaveText(paused!);
  await page.keyboard.press('n');
  await expect(page.locator('.add-task input')).toBeFocused();
});

test('calendar view shows today’s task and can add for a day', async ({ page }) => {
  await addTask(page, 'Việc hôm nay');
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.locator('.settings-nav .nav-item', { hasText: 'Dự án' }).click();
  await page.locator('.set-row', { hasText: /^Lịch$/ }).getByRole('switch').click();
  await page.getByRole('button', { name: 'close' }).click();
  await page.locator('.nav-item', { hasText: 'Lịch' }).click();
  await expect(page.locator('.mg-day.today .mg-chip', { hasText: 'Việc hôm nay' })).toBeVisible();
  const add = page.locator('.cal-day-panel .add-task input');
  await add.fill('Thêm từ lịch');
  await add.press('Enter');
  await expect(page.locator('.mg-day.today .mg-chip', { hasText: 'Thêm từ lịch' })).toBeVisible();
});

test('iPhone layout like the original app: project list → list with back, timer button, strict mode, timeline', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'vi-VN' });
  const page = await ctx.newPage();
  await page.goto('/');
  // Home = project list, no tab bar.
  await expect(page.locator('.sidebar.home')).toBeVisible();
  await expect(page.locator('.tabbar')).toHaveCount(0);
  await page.locator('.sidebar.home .nav-item', { hasText: 'Hôm nay' }).click();
  await expect(page.locator('.main-title h1')).toHaveText('Hôm nay');
  // Stats as HH:MM clocks.
  await expect(page.locator('.stat .clock').first()).toHaveText(/HHMM00:00/);
  // Add a task with a subtask, expand it inline.
  const input = page.locator('.add-task input');
  await input.fill('Đọc sách');
  await input.press('Enter');
  await page.locator('.task-row .name', { hasText: 'Đọc sách' }).click();
  await page.getByPlaceholder('Thêm nhiệm vụ con…').fill('Chương 1');
  await page.getByPlaceholder('Thêm nhiệm vụ con…').press('Enter');
  await page.locator('.detail .back-btn').click();
  await page.locator('.task-row', { hasText: 'Đọc sách' }).getByRole('button', { name: 'Mở rộng' }).click();
  await expect(page.locator('.sub-row', { hasText: 'Chương 1' })).toBeVisible();
  // Round timer button → timer screen with the original toolbar.
  await page.locator('.timer-fab').click();
  await expect(page.locator('.dial.thin')).toBeVisible();
  await page.locator('.timer-tools').getByText('Nghiêm ngặt').click();
  await expect(page.getByRole('radio', { name: /Cấm thoát ứng dụng/ })).toBeVisible();
  await page.getByRole('radio', { name: /Cấm thoát ứng dụng/ }).click();
  await page.locator('.modal').getByRole('button', { name: 'OK' }).click();
  await expect(page.locator('.timer-tools button.on')).toContainText('Nghiêm ngặt');
  await page.getByRole('button', { name: 'collapse' }).click();
  // Back to home, open the report from the header.
  await page.locator('.main-title').getByRole('button', { name: 'Quay lại' }).click();
  await expect(page.locator('.sidebar.home')).toBeVisible();
  await page.getByRole('button', { name: 'Báo cáo' }).click();
  await expect(page.getByText('Tổng thời gian tập trung', { exact: true })).toBeVisible();
  await ctx.close();
});

test('command palette (Ctrl+K) and keyboard navigation', async ({ page }) => {
  await addTask(page, 'Một');
  await addTask(page, 'Hai');
  await page.locator('.main-title h1').click();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByLabel('task detail')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.type('hai');
  await expect(page.locator('.pal-item.on')).toContainText('Hai');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('task detail').locator('textarea.title')).toHaveValue('Hai');
});

test('calendar day timeline (Events)', async ({ page }) => {
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.locator('.settings-nav .nav-item', { hasText: 'Dự án' }).click();
  await page.locator('.set-row', { hasText: /^Lịch$/ }).getByRole('switch').click();
  await page.getByRole('button', { name: 'close' }).click();
  await page.locator('.nav-item', { hasText: 'Lịch' }).click();
  await page.locator('.segmented').getByText('Ngày').click();
  await expect(page.locator('.week-strip .ws-day')).toHaveCount(7);
  await expect(page.locator('.tl-head')).toContainText('Đã lên lịch');
  await expect(page.locator('.tl-head')).toContainText('Đã hoàn thành');
});

test('JSON: import a plan with preview (no duplicates on re-import), export contains it', async ({ page }) => {
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Nhập lịch');
  await page.keyboard.press('Enter');
  const plan = JSON.stringify({
    format: 'pomotask',
    version: 1,
    tasks: [{ title: 'Lên lịch bởi AI', project: 'Kế hoạch', due: 'today', start: '09:00', pomodoros: 3, subtasks: ['Phần 1'] }],
  });
  const box = page.getByPlaceholder('Dán JSON vào đây…');
  await box.fill(plan);
  await page.getByRole('button', { name: 'Kiểm tra' }).click();
  await expect(page.locator('.import-preview')).toContainText('1 nhiệm vụ mới');
  await expect(page.locator('.import-preview')).toContainText('Dự án mới: Kế hoạch');
  await page.getByRole('button', { name: 'Nhập', exact: true }).click();
  await expect(page.locator('.import-preview')).toHaveCount(0);
  await box.fill(plan);
  await page.getByRole('button', { name: 'Kiểm tra' }).click();
  await expect(page.locator('.import-preview')).toContainText('1 nhiệm vụ được cập nhật');
  const exported = await page.evaluate(async () => (await import('/src/data/exchange.ts')).exportAll());
  const task = exported.tasks.find((x: { title: string }) => x.title === 'Lên lịch bởi AI');
  expect(task).toMatchObject({ project: 'Kế hoạch', start: '09:00', pomodoros: 3, subtasks: [{ title: 'Phần 1' }] });
  await page.keyboard.press('Escape');
  await expect(page.locator('.task-row .name', { hasText: 'Lên lịch bởi AI' })).toBeVisible();
});

test('pets: open a pack and collect a card into the album', async ({ page }) => {
  // Focus records are what pay for packs, so record one long session first.
  await page.evaluate(async () => {
    const { addPomodoro } = await import('/src/data/actions.ts');
    const now = Date.now();
    await addPomodoro({ taskId: null, subtaskId: null, start: now - 3600e3, end: now, duration: 3600, manual: false, kind: 'countdown' }, 'e2e-focus');
  });
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Thú ảo');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Tomi' })).toBeVisible();
  await page.getByRole('button', { name: 'Cửa hàng' }).click();
  await page.locator('.pack-card').first().getByRole('button').first().click();
  await expect(page.locator('.flip-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Lật hết' }).click();
  await expect(page.locator('.flip-card.open')).toHaveCount(3);
  await page.getByRole('button', { name: 'Xong' }).click();
  await page.getByRole('button', { name: 'Album' }).click();
  await expect(page.locator('.card-tile:not(.missing)')).toHaveCount(3);
  await expect(page.locator('.album-head .chips button').first()).toContainText('3/50');
});

test('iPhone: screens opened from the project list sit above it, not behind', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'vi-VN' });
  const page = await ctx.newPage();
  await page.goto('/');
  await expect(page.locator('.phone-home .nav-item', { hasText: 'Hôm nay' })).toBeVisible();

  /** What the user's finger would actually reach in the middle of the screen. */
  const topmost = () =>
    page.evaluate(() => {
      const el = document.elementFromPoint(Math.round(innerWidth / 2), Math.round(innerHeight / 2));
      return { inScreen: !!el?.closest('.modal, .screen'), text: (el?.textContent ?? '').slice(0, 30) };
    });

  await page.getByRole('button', { name: 'Báo cáo' }).click();
  await expect(page.locator('.screen')).toBeVisible();
  expect((await topmost()).inScreen).toBe(true);
  await page.locator('.screen .close').click();

  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await expect(page.locator('.modal')).toBeVisible();
  expect((await topmost()).inScreen).toBe(true);
  await page.getByRole('button', { name: 'close' }).click();

  await page.locator('.header').getByRole('button', { name: 'Thêm' }).click();
  await page.locator('.popover.sheet').getByText('Thú ảo', { exact: true }).click();
  await expect(page.locator('.pet-screen')).toBeVisible();
  expect((await topmost()).inScreen).toBe(true);
  // Everything on the pet screen has to fit the phone's width.
  const wide = await page.evaluate(() => {
    const vw = innerWidth;
    return [...document.querySelectorAll('.pet-screen *')].filter((e) => e.getBoundingClientRect().right > vw + 1.5).map((e) => (e.textContent ?? '').slice(0, 20));
  });
  expect(wide).toEqual([]);
  await ctx.close();
});

test('folders nest, deleting one takes everything inside, and the trash gives it back', async ({ page }) => {
  const dialog = (name: string) => page.getByRole('dialog', { name });

  // A folder, a folder inside it, and a project inside that.
  await page.getByRole('button', { name: 'Thư mục mới' }).click();
  await dialog('Thư mục mới').locator('input').first().fill('Việc công ty');
  await dialog('Thư mục mới').getByRole('button', { name: 'Lưu' }).click();
  const outer = page.locator('.nav-item', { hasText: 'Việc công ty' }).first();
  await expect(outer).toBeVisible();

  await outer.hover(); // the row's buttons only show on hover
  await outer.getByRole('button', { name: 'Thư mục con' }).click();
  await dialog('Thư mục mới').locator('input').first().fill('Báo cáo');
  await dialog('Thư mục mới').getByRole('button', { name: 'Lưu' }).click();
  const inner = page.locator('.folder-children > div > .nav-item', { hasText: 'Báo cáo' }).first();
  await expect(inner).toBeVisible();

  await page.locator('.folder-children .folder-children .nav-item', { hasText: 'Kéo dự án' }).click();
  await dialog('Dự án mới').locator('input').first().fill('Quý 4');
  await dialog('Dự án mới').getByRole('button', { name: 'Lưu' }).click();
  await expect(page.locator('.nav-item', { hasText: 'Quý 4' })).toBeVisible();
  await page.locator('.nav-item', { hasText: 'Quý 4' }).click();
  await addTask(page, 'Viết báo cáo quý 4');

  // Deleting the outer folder takes the subfolder, the project and the task.
  await outer.hover();
  await outer.getByRole('button', { name: 'Sửa thư mục' }).click();
  await dialog('Sửa thư mục').getByRole('button', { name: 'Xoá' }).click();
  await dialog('Xoá thư mục "Việc công ty"?').getByRole('button', { name: 'Xoá' }).click();
  await expect(page.locator('.nav-item', { hasText: 'Việc công ty' })).toHaveCount(0);
  await expect(page.locator('.nav-item', { hasText: 'Báo cáo' })).toHaveCount(0);
  await expect(page.locator('.nav-item', { hasText: 'Quý 4' })).toHaveCount(0);

  // Settings → Thùng rác → Khôi phục brings the whole branch back.
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.locator('.settings-nav .nav-item', { hasText: 'Thùng rác' }).click();
  const row = page.locator('.trash-row', { hasText: 'Việc công ty' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Khôi phục' }).click();
  await page.getByRole('dialog', { name: 'Cài đặt' }).getByRole('button', { name: 'close' }).click();
  await expect(page.locator('.nav-item', { hasText: 'Việc công ty' })).toBeVisible();
  await expect(page.locator('.nav-item', { hasText: 'Quý 4' })).toBeVisible();
  await page.locator('.nav-item', { hasText: 'Quý 4' }).click();
  await expect(page.locator('.task-row .name', { hasText: 'Viết báo cáo quý 4' })).toBeVisible();
});

test('personalisation: a custom colour, a folder colour, and an uploaded alarm', async ({ page }) => {
  // A colour the user mixes themselves joins the palette and stays there.
  await page.getByRole('button', { name: 'Thư mục mới' }).click();
  const dlg = page.getByRole('dialog', { name: 'Thư mục mới' });
  await dlg.locator('input.input').first().fill('Việc công ty');
  // React listens through its own value setter, so go in the way the browser would.
  await dlg.locator('.pick-color input[type=color]').evaluate((el: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    set.call(el, '#00a3a3');
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(dlg.locator('.colors button[aria-label="#00a3a3"]')).toBeVisible();
  await dlg.getByRole('button', { name: 'Lưu' }).click();

  // The folder wears it, and the palette offers it to a project next.
  await expect(page.locator('.nav-item', { hasText: 'Việc công ty' }).first().locator('svg.lucide-folder')).toHaveAttribute('stroke', '#00a3a3');
  await page.getByRole('button', { name: 'Thêm dự án' }).click();
  await expect(page.getByRole('dialog', { name: 'Dự án mới' }).locator('.colors button[aria-label="#00a3a3"]')).toBeVisible();
  await page.getByRole('dialog', { name: 'Dự án mới' }).getByRole('button', { name: 'Huỷ' }).click();

  // An uploaded sound is kept on the device and offered as an alarm.
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.locator('.settings-nav .nav-item', { hasText: 'Đồng hồ Pomodoro' }).click();
  await expect(page.getByText('Âm nền')).toHaveCount(0); // the noise feature is gone
  await page.locator('.file-btn input[type=file]').setInputFiles({
    name: 'chuong-cua-toi.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.concat([Buffer.from('RIFF$\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0@\x1f\0\0\x80>\0\0\x02\0\x10\0data\0\0\0\0', 'binary')]),
  });
  await expect(page.locator('.upload-row', { hasText: 'chuong-cua-toi' })).toBeVisible();
  await page.locator('.set-row', { hasText: 'Âm báo hết giờ tập trung' }).locator('select').selectOption({ label: 'chuong-cua-toi' });

  // It survives a reload, both the file and the choice.
  await page.reload();
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await page.locator('.settings-nav .nav-item', { hasText: 'Đồng hồ Pomodoro' }).click();
  await expect(page.locator('.upload-row', { hasText: 'chuong-cua-toi' })).toBeVisible();
  await expect(page.locator('.set-row', { hasText: 'Âm báo hết giờ tập trung' }).locator('select')).toHaveValue(/^custom:/);
});
