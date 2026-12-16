import { expect, test } from '@playwright/test';

// The guides are static files; the API reference is faked so the test runs without the REST API.
test.describe('developer docs (FR-08-069..073)', () => {
  test('FR-08-073: the guides open without an account and link to each other', async ({ page }) => {
    await page.goto('/docs');
    await expect(page).toHaveURL(/\/docs\/primeros-pasos$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Primeros pasos' })).toBeVisible();
    await page.locator('[data-guide-link="modo-de-prueba"]:visible').first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Modo de prueba' })).toBeVisible();
    await expect(page.locator('[data-guide]')).toContainText('stk_test_');
  });

  test('FR-08-067: the reference renders the public OpenAPI document', async ({ page }) => {
    await page.route('**/v1/openapi.json', (route) =>
      route.fulfill({
        json: {
          openapi: '3.0.0',
          info: { title: 'API de SignaTrak', version: '1.0' },
          tags: [{ name: 'Cuenta' }],
          paths: {
            '/v1/me': {
              get: {
                tags: ['Cuenta'],
                summary: 'Ver la clave en uso',
                responses: { 200: { description: 'OK' } },
              },
            },
          },
        },
      }),
    );
    await page.goto('/docs/api');
    await expect(page.locator('[data-api-reference]')).toContainText('Ver la clave en uso', {
      timeout: 30_000,
    });
  });
});
