import { expect, test, type Page } from '@playwright/test';

// Runs without the APIs: the link summary is faked so the signer page renders on
// its own (XR-08: 360 px wide).
test.use({ viewport: { width: 360, height: 740 } });

const token = 'token-de-prueba';

function fakeSummary(page: Page, status: number, body: unknown) {
  return page.route(`**/v1/signing/${token}`, (route) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }),
  );
}

test('signer link opens the ceremony page in Spanish', async ({ page }) => {
  await fakeSummary(page, 200, {
    state: 'ready',
    senderName: 'Ana Pérez',
    organizationName: 'Notaría Central',
    envelopeTitle: 'Contrato de arrendamiento',
    channel: 'email',
    destination: 'j***@correo.com',
    verified: false,
    lockedForSeconds: 0,
  });

  await page.goto(`/firmar/${token}`);
  // FR-04-002: the welcome sentence is the heading, so the title is read once.
  await expect(page.locator('h1')).toHaveText(
    'Ana Pérez de Notaría Central le envió «Contrato de arrendamiento» para firmar.',
  );
  await expect(page.getByText('Firma segura con SignaTrak')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-PA');
});

test('an unusable link explains why (BR-04-13)', async ({ page }) => {
  await fakeSummary(page, 200, { state: 'unavailable', problem: 'invalid', params: {} });

  await page.goto(`/firmar/${token}`);
  await expect(page.locator('h1')).toHaveText('Enlace no disponible');
  await expect(page.getByText('Este enlace no es válido.')).toBeVisible();
});
