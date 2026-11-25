import { expect, test, type Page } from '@playwright/test';

async function addTask(page: Page, name: string) {
  const input = page.locator('.add-task input');
  await input.click();
  await input.fill(name);
  await input.press('Enter');
  await expect(page.locator('.task-row .name', { hasText: name })).toBeVisible();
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

test('iPhone layout: tab bar and drawer', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'vi-VN' });
  const page = await ctx.newPage();
  await page.goto('/');
  await expect(page.locator('.tabbar')).toBeVisible();
  await page.locator('.main-title').getByRole('button', { name: 'menu' }).click();
  await expect(page.locator('.sidebar.open')).toBeVisible();
  await page.locator('.drawer-scrim').click();
  await page.locator('.tabbar').getByRole('button', { name: 'Báo cáo' }).click();
  await expect(page.getByText('Tổng thời gian tập trung', { exact: true })).toBeVisible();
  await ctx.close();
});
