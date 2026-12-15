import { expect, test, type Page } from '@playwright/test';

// Runs without the APIs: GraphQL is faked.
const ME = {
  me: {
    id: 'o',
    name: 'Ana Duarte',
    email: 'duena@ejemplo.com',
    twoFactorEnabled: false,
    activeOrganizationId: 'o1',
    organizations: [{ id: 'o1', name: 'Inmobiliaria Ejemplo', role: 'owner' }],
  },
};
const ENVELOPE = {
  id: 'env-1',
  title: 'Contrato de arriendo',
  status: 'sent',
  senderId: 'o',
  canSign: false,
  lastActivityAt: '2026-12-13T15:00:00Z',
  recipients: [
    { id: 'r1', name: 'Juan Rodríguez', email: 'j@cliente.com', type: 'signer', status: 'sent' },
  ],
};
const COUNTS = {
  all: 12,
  needsMySignature: 2,
  waitingForOthers: 5,
  completed: 3,
  drafts: 1,
  expiredOrDeclined: 1,
};

async function fakeGraphql(page: Page) {
  await page.route('**/graphql', (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('query EnvelopeCounts')) {
      return route.fulfill({ json: { data: { envelopeCounts: COUNTS } } });
    }
    if (body.includes('query EnvelopeList')) {
      const { variables } = route.request().postDataJSON() as {
        variables: { filter?: { search?: string } };
      };
      const items = variables.filter?.search?.includes('arri') ? [ENVELOPE] : [];
      return route.fulfill({
        json: { data: { envelopes: { total: items.length, page: 1, pageSize: 25, items } } },
      });
    }
    if (body.includes('query TemplateList')) {
      return route.fulfill({ json: { data: { templates: [] } } });
    }
    if (body.includes('query Members')) return route.fulfill({ json: { data: { members: [] } } });
    if (body.includes('query Me')) return route.fulfill({ json: { data: ME } });
    return route.fulfill({ json: { data: null, errors: [{ message: 'not faked' }] } });
  });
}

test('the Sobres page shows each envelope view as a tab with its count and opens it', async ({
  page,
}) => {
  await fakeGraphql(page);
  await page.goto('/');
  await expect(page).toHaveTitle('Sobres · SignaTrak');
  const tab = page.locator('[data-view="needsMySignature"]');
  await expect(tab).toContainText('Requieren mi firma');
  await expect(tab.locator('[data-view-count]')).toHaveText('2');
  await expect(page.locator('[data-view="all"]')).toHaveAttribute('aria-current', 'page');
  await tab.click();
  await expect(page).toHaveURL(/\?vista=requieren-mi-firma$/);
  await expect(page.locator('h1')).toHaveText('Sobres');
  await expect(tab).toHaveAttribute('aria-current', 'page');
});

test('the sidebar has one Sobres entry, counting what waits for my signature', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Phones list the destinations in the Más sheet.');
  await fakeGraphql(page);
  await page.goto('/?vista=borradores');
  const sobres = page.locator('[data-nav="envelopes"]');
  await expect(sobres).toHaveAttribute('aria-current', 'page');
  await expect(sobres.locator('[data-nav-count]')).toHaveText('2');
  await expect(page.locator('[data-nav="needsMySignature"]')).toHaveCount(0);
});

test('Ctrl K finds an envelope and opens it', async ({ page }) => {
  await fakeGraphql(page);
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Sobres');
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: 'Buscar o ir a' });
  await expect(input).toBeFocused();
  await input.fill('arri');
  const option = page.getByRole('option', { name: /Contrato de arriendo/ });
  await expect(option).toBeVisible();
  // No page or action is called "arri", so the envelope is the first, active option.
  await expect(input).toHaveAttribute('aria-activedescendant', 'st-palette-env-env-1');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/sobres\/env-1$/);
});
