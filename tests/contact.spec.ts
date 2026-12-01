import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const pick = (page: Page, text: string) =>
  page.locator('label.chip, label.seg').filter({ hasText: text }).first().click();

async function fillForm(page: Page) {
  await pick(page, 'Shopify migration');
  await pick(page, 'GBP');
  await expect(page.locator('label.chip').filter({ hasText: '5k' }).first()).toContainText('£1k');
  await pick(page, '10k –');
  await page.fill('#qf-message', 'Migrating from WooCommerce with 2k products.');
  await page.fill('#qf-name', 'Test User');
  await page.fill('#qf-email', 'test@example.com');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/pages/contact-us');
});

test('quote form shows every section at once and submits', async ({ page }) => {
  let payload: Record<string, string> = {};
  await page.route('**/api/contact', async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  for (const step of ['1', '2', '3', '4'])
    await expect(page.locator(`.qf-step[data-step="${step}"]`)).toBeVisible();
  await fillForm(page);
  await page.locator('[data-qf-submit]').click();
  await expect(page.locator('[data-qf-success]')).toBeVisible();
  expect(payload).toMatchObject({
    need: 'Shopify migration',
    budget: '10k – 25k',
    currency: 'GBP',
    name: 'Test User',
    email: 'test@example.com',
  });
  expect(payload.company).toBe('');
});

test('quote form blocks empty required fields', async ({ page }) => {
  await page.locator('[data-qf-submit]').click();
  await expect(page.locator('[data-qf-error]')).toContainText('What do you need?');
  await pick(page, 'New Shopify store');
  await pick(page, 'Not sure yet');
  await page.locator('[data-qf-submit]').click();
  await expect(page.locator('[data-qf-error]')).toContainText('A few lines about your project');
  await expect(page.locator('[data-qf-success]')).toBeHidden();
});

test('quote form falls back to pre-filled email when the API fails', async ({ page }) => {
  await page.route('**/api/contact', (route) => route.fulfill({ status: 503, body: '{"ok":false}' }));
  await fillForm(page);
  await page.locator('[data-qf-submit]').click();
  const link = page.locator('[data-qf-error] a');
  await expect(link).toHaveAttribute('href', /^mailto:info@heseven\.com\?subject=Project%20enquiry/);
});

test('contact form has no accessibility violations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  const results = await new AxeBuilder({ page })
    .include('.qf-card')
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});
