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
  await expect(page.getByTestId('studio-ide-shell')).toHaveAttribute('data-shell', 'hybrid-d');
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const width of [390, 599]) {
  test(`mobile Source/Conversation/Deliverables tabs expose a single shell at ${width}px`, async ({ page }) => {
    await openStudio(page, width);
    await expect(page.getByTestId('studio-ide-shell')).toBeVisible();
    const tabs = page.getByRole('tablist', { name: 'Studio views' });
    await expect(tabs).toBeVisible();
    await tabs.getByRole('tab', { name: 'Source' }).click();
    await expect(page.getByTestId('studio-ide-video-pane')).toBeVisible();
    await tabs.getByRole('tab', { name: 'Conversation' }).click();
    await expect(page.getByTestId('studio-ide-chat-pane')).toBeVisible();
    await tabs.getByRole('tab', { name: 'Deliverables' }).click();
    await expect(page.getByTestId('studio-ide-output-pane')).toBeVisible();
    await expect(page.getByTestId('studio-mobile-activity')).toBeVisible();
    await expectNoOverflow(page);
  });
}

test('activity rail switches Tools and exposes Stage on desktop', async ({ page }) => {
  await openStudio(page, 1280);
  await expect(page.getByTestId('studio-activity-rail')).toBeVisible();
  await expect(page.getByTestId('studio-stage-plane')).toBeVisible();
  await page.getByTestId('studio-activity-tools').click();
  await expect(page.getByTestId('studio-ide-shell')).toHaveAttribute('data-activity', 'tools');
  await expect(page.getByTestId('studio-ide-output-pane')).toBeVisible();
  await page.getByTestId('studio-activity-agents').click();
  await expect(page.getByTestId('studio-ide-shell')).toHaveAttribute('data-activity', 'agents');
  await expect(page.getByTestId('studio-ide-chat-pane')).toBeVisible();
  await expectNoOverflow(page);
});

for (const width of [720, 900, 1280, 1440]) {
  test(`Studio keeps Stage and context rail reachable at ${width}px`, async ({ page }) => {
    await openStudio(page, width);
    await expect(page.getByTestId('studio-ide-shell')).toHaveAttribute('data-shell', 'hybrid-d');
    await expect(page.getByTestId('studio-ide-video-pane')).toBeVisible();
    if (width >= 680) {
      await expect(page.getByTestId('studio-activity-rail')).toBeVisible();
      await expect(page.getByTestId('studio-context-rail')).toBeVisible();
    }
    await expectNoOverflow(page);
  });
}

for (const width of [390, 800]) {
  test(`source player keeps its 16:9 frame without an embed at ${width}px`, async ({ page }) => {
    await openStudio(page, width);
    if (width < 680) {
      await page.getByRole('tab', { name: 'Source' }).click();
    }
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
