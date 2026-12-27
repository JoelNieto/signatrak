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

test('AC-09-11: an answer that does not fit is explained in its dialog, and a shorter one is saved', async ({
  page,
}) => {
  const field = {
    id: 'f1',
    documentId: 'd1',
    type: 'text',
    page: 1,
    x: 50,
    y: 60,
    width: 100,
    height: 20,
    required: true,
    label: 'Cargo',
    placeholder: null,
    maxLength: null,
    options: null,
    value: null as string | null,
    adoptedSignatureId: null,
    filled: false,
  };
  const progress = { order: ['f1'], total: 1, completed: 0, next: 'f1', canFinish: false };
  await fakeSummary(page, 200, {
    state: 'ready',
    senderName: 'Ana Pérez',
    organizationName: 'Notaría Central',
    envelopeTitle: 'Contrato',
    channel: 'email',
    destination: 'j***@correo.com',
    verified: true,
    lockedForSeconds: 0,
  });
  await page.route(`**/v1/signing/${token}/envelope`, (route) =>
    route.fulfill({
      json: {
        title: 'Contrato',
        message: null,
        senderName: 'Ana Pérez',
        organizationName: 'Notaría Central',
        signer: { name: 'Juan Ríos', email: 'j@correo.com', defaultInitials: 'JR' },
        consented: true,
        documents: [{ id: 'd1', name: 'Contrato', order: 1, pages: [{ width: 400, height: 300 }] }],
        fields: [field],
        senderValues: [],
        completedFields: [],
        signatures: { signature: null, initials: null },
        savedSignatures: { signature: null, initials: null },
        canRemember: false,
        progress,
        preview: { name: 'Juan Ríos', dateSigned: '27/12/2026' },
      },
    }),
  );
  await page.route(`**/v1/signing/${token}/documents/**`, (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"/>',
    }),
  );
  await page.route(`**/v1/signing/${token}/fields/f1`, (route) => {
    const { value } = route.request().postDataJSON() as { value: string };
    return value.length > 20
      ? route.fulfill({ status: 422, json: { reason: 'textDoesNotFit', params: {} } })
      : route.fulfill({
          json: {
            field: { ...field, value, filled: true },
            progress: { ...progress, completed: 1, next: null, canFinish: true },
          },
        });
  });

  await page.goto(`/firmar/${token}`);
  await page.getByRole('button', { name: /^Cargo/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Cargo').fill('Gerente general de operaciones y logística');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Su respuesta no cabe en el espacio del documento. Escríbala más corta.',
  );
  await expect(page.getByText('Su respuesta no cabe')).toHaveCount(1);
  await dialog.getByLabel('Cargo').fill('Gerente general');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('st-field-text')).toHaveText('Gerente general');
  await expect(page.getByText('Su respuesta no cabe')).toHaveCount(0);
});
