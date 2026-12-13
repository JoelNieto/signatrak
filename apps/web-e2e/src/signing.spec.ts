import { expect, test } from '@playwright/test';

// Runs without the APIs: the signer page must render on its own (XR-08: 360 px wide).
test.use({ viewport: { width: 360, height: 740 } });

test('signer link opens the ceremony page in Spanish', async ({ page }) => {
  await page.goto('/firmar/token-de-prueba');
  await expect(page.locator('h1')).toHaveText('Proceso de firma');
  await expect(page.getByText('Firma segura con SignaTrak')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-PA');
});
