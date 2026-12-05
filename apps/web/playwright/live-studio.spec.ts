import { expect, test } from '@playwright/test';

// Site shell collapse: / and /studio never expose Live/Classic forks.
// Fixture: auJzb1D-fag only.
// Marketing / keeps HomePasteForm; Studio mounts hybrid-D StudioIdeShell.

test('home is the single classic sell skin without LiveOnRamp or ?shell=', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('live-onramp')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Turn YouTube into\s*your next steps/i);
  await expect(page.getByLabel('YouTube URL')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get tasks' })).toBeVisible();
});

test('studio mounts StudioIdeShell with activity rail and Stage', async ({ page }) => {
  await page.goto('/studio');
  await expect(page.getByTestId('studio-ide-shell')).toBeVisible();
  await expect(page.getByTestId('studio-ide-shell')).toHaveAttribute('data-shell', 'hybrid-d');
  await expect(page.getByTestId('studio-activity-rail')).toBeVisible();
  await expect(page.getByTestId('studio-stage-plane')).toBeVisible();
  await expect(page.getByTestId('live-studio')).toHaveCount(0);
  await expect(page.getByTestId('studio-ide-output-tablist')).toHaveCount(0);
  await expect(page.getByTestId('studio-deploy-button')).toBeVisible();
  await expect(page.getByTestId('studio-try-sample')).toBeVisible();
});

test('pasting a URL opens StudioIdeShell with the video queued', async ({ page }) => {
  await page.route('**/api/video/pack**', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'not in this test' }) }),
  );
  await page.goto('/');
  await page.getByLabel('YouTube URL').fill('https://www.youtube.com/watch?v=auJzb1D-fag');
  await page.getByRole('button', { name: 'Get tasks' }).click();
  await expect(page).toHaveURL(/\/studio\?video=/);
  await expect(page.getByTestId('studio-ide-shell')).toBeVisible();
  await expect(page.getByTestId('studio-activity-rail')).toBeVisible();
  await expect(page.getByTestId('live-studio')).toHaveCount(0);
});

test('sample query loads StudioIdeShell without Live workspace', async ({ page }) => {
  await page.goto('/studio?sample=1');
  await expect(page.getByTestId('studio-ide-shell')).toBeVisible();
  await expect(page.getByTestId('studio-activity-rail')).toBeVisible();
  await expect(page.getByTestId('studio-sample-notice')).toContainText('not a live extraction');
  await expect(page.getByTestId('live-studio')).toHaveCount(0);
});

test('Studio has no Build-live / Verify-live claim CTAs', async ({ page }) => {
  await page.goto('/studio');
  await expect(page.getByTestId('studio-deploy-button')).toBeVisible();
  await expect(page.getByRole('button', { name: /verify live/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /generate preview/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /build live/i })).toHaveCount(0);
});

for (const width of [390, 1280]) {
  test(`collapsed Studio has no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/studio');
    await expect(page.getByTestId('studio-ide-shell')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
