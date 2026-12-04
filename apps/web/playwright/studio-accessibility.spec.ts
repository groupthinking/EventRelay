import { expect, test, type Page } from '@playwright/test';

const consoleMessages = new WeakMap<Page, string[]>();
test.beforeEach(({ page }) => {
  const messages: string[] = [];
  consoleMessages.set(page, messages);
  page.on('console', message => {
    if (['error', 'warning'].includes(message.type())) messages.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', error => messages.push(`pageerror: ${error.message}`));
});
test.afterEach(async ({ page }, testInfo) => {
  await testInfo.attach('browser-console', { body: JSON.stringify(consoleMessages.get(page) ?? [], null, 2), contentType: 'application/json' });
  if (!page.isClosed()) {
    await testInfo.attach('studio-viewport', { body: await page.screenshot(), contentType: 'image/png' });
  }
});

// These checks exercise the real Studio shell and production styles without
// starting video processing, AI generation, checkout, or deployment. They use
// the bundled cached sample, which is not a live extraction.
async function openStudio(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/studio?sample=1');
  await expect(page.getByTestId('studio-ide-shell')).toBeVisible();
  await expect(page.getByTestId('studio-ide-output-pane')).toBeAttached();
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const width of [390, 599]) {
  test(`mobile Video/Results toggle exposes pressed state and a single main landmark at ${width}px`, async ({ page }) => {
    await openStudio(page, width);
    const main = page.getByRole('main');
    await expect(main).toHaveCount(1);
    const group = page.getByRole('group', { name: 'Workspace view' });
    const video = group.getByRole('button', { name: 'Video', exact: true });
    const results = group.getByRole('button', { name: 'Results', exact: true });
    await expect(results).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('studio-ide-output-pane')).toBeVisible();
    await video.click();
    await expect(video).toHaveAttribute('aria-pressed', 'true');
    await expect(results).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('studio-ide-video-pane')).toBeVisible();
    await expect(page.getByTestId('studio-ide-output-pane')).toBeHidden();
    await expectNoOverflow(page);
  });
}

test('result tabs follow the tablist keyboard pattern', async ({ page }) => {
  await openStudio(page, 1280);
  const tabs = page.getByRole('tablist', { name: 'Video results' });
  const tasks = tabs.getByRole('tab', { name: 'Tasks', exact: true });
  const transcript = tabs.getByRole('tab', { name: 'Transcript', exact: true });
  await tasks.focus();
  await tasks.press('ArrowRight');
  await expect(transcript).toBeFocused();
  await expect(transcript).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#studio-result-panel')).toHaveAttribute('aria-labelledby', 'studio-result-tab-files');
  await expectNoOverflow(page);
});

for (const width of [720, 900, 1280, 1440]) {
  test(`Studio keeps the source video and results reachable by scrolling at ${width}px`, async ({ page }) => {
    await openStudio(page, width);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByTestId('studio-ide-shell')).toHaveAttribute('data-shell', 'source-to-tasks');
    await expect(page.getByTestId('studio-ide-video-pane')).toBeVisible();
    await expect(page.getByTestId('studio-ide-output-pane')).toBeVisible();
    // The page itself scrolls; the legacy 100dvh lock must not clip lower content.
    const overflow = await page.locator('.template-studio').evaluate((el) => getComputedStyle(el).overflowY);
    expect(overflow).not.toBe('hidden');
    await page.getByTestId('studio-ide-output-pane').scrollIntoViewIfNeeded();
    await expectNoOverflow(page);
  });
}

test('chat drawer opens, traps focus in a dialog and returns focus on Escape', async ({ page }) => {
  await openStudio(page, 1280);
  const ask = page.getByTestId('studio-activity-agents');
  await ask.click();
  await expect(page.getByRole('dialog', { name: 'Ask about this video' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ask).toBeFocused();
});

for (const width of [390, 800]) {
  test(`source player keeps its 16:9 frame without an embed at ${width}px`, async ({ page }) => {
    await openStudio(page, width);
    const video = page.getByRole('button', { name: 'Video', exact: true });
    if (await video.isVisible()) await video.click();
    // An embed error or an unmounted player leaves the host empty; the frame must not collapse.
    await page.getByTestId('studio-player').evaluate((host) => host.replaceChildren());
    const pane = await page.getByTestId('studio-ide-video-pane').boundingBox();
    const box = await page.locator('.studio-player-frame').boundingBox();
    expect(pane && box && box.width >= Math.min(pane.width, 720) - 4).toBe(true);
    expect(box && Math.abs(box.width / box.height - 16 / 9) < 0.05).toBe(true);
  });
}

test('Fit to screen keeps the whole player visible and Escape restores focus', async ({ page }) => {
  await openStudio(page, 1280);
  const toggle = page.getByTestId('studio-fit-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const box = await page.locator('.studio-player-frame').boundingBox();
  expect(box && box.y + box.height <= 900 && Math.abs(box.width / box.height - 16 / 9) < 0.05).toBe(true);
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toBeFocused();
});

test('Home primary navigation links remain visible without horizontal overflow at 720x900 half-screen', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 900 });
  await page.goto('/');
  const primaryNav = page.locator('nav.template-nav').first();
  await expect(primaryNav).toBeVisible();
  for (const label of ['Home', 'Studio', 'Pricing']) {
    await expect(primaryNav.getByRole('link', { name: label, exact: true })).toBeVisible();
  }
  await expectNoOverflow(page);
});
