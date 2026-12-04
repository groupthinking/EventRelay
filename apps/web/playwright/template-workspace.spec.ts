import { test, expect } from '@playwright/test';

// UI checks use the real application; they do not synthesize AI responses or
// start paid processing. Live extraction quality remains a separate evaluation.
for (const width of [390, 1280]) {
  test(`OpenAI template Home, Pricing and Studio are usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    // Site shell collapse: single Home sell skin.
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: /Turn YouTube into\s*your next steps/i })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--uvai-on-accent').trim())).not.toBe('');
    await page.getByLabel('YouTube URL').fill('unsupported-source');
    await page.getByRole('button', { name: 'Get tasks' }).click();
    await expect(page.locator('#home-youtube-url-error')).toHaveText('Need a valid YouTube URL.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`home-${width}.png`), fullPage: true });

    await page.goto('/pricing');
    await expect(page.getByRole('heading', { name: 'Know what unlocks before you pay.' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`pricing-${width}.png`), fullPage: true });

    await page.goto('/studio?sample=1');
    await expect(page.getByTestId('studio-ide-shell')).toHaveAttribute('data-shell', 'source-to-tasks');
    await expect(page.getByLabel('YouTube URL', { exact: true })).toHaveValue('https://www.youtube.com/watch?v=auJzb1D-fag');
    await expect(page.getByTestId('studio-sample-notice')).toContainText('not a live extraction');
    const video = page.getByTestId('studio-ide-video-pane');
    const results = page.getByTestId('studio-ide-output-pane');
    if (width < 600) {
      await page.getByRole('button', { name: 'Results', exact: true }).click();
      await expect(results).toBeVisible();
      await expect(video).toBeHidden();
      await page.getByRole('button', { name: 'Video', exact: true }).click();
      await expect(video).toBeVisible();
    } else {
      await expect(video).toBeVisible();
      await expect(results).toBeVisible();
    }
    if (width < 600) await page.getByRole('button', { name: 'Results', exact: true }).click();
    await page.getByRole('button', { name: 'Ask about this video' }).click();
    await expect(page.getByTestId('studio-ide-chat-pane')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('studio-ide-chat-pane')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`studio-${width}.png`), fullPage: true });
  });
}
