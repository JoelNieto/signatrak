import { expect, test, type Page } from '@playwright/test';

// FRD-09, in a real browser and without the APIs: GraphQL and REST are faked.
const LETTER = { width: 612, height: 792 };
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64',
);
const BLUE = 'rgb(28, 77, 191)';
const style = {
  colour: 'blue',
  bold: true,
  italic: false,
  size: 14,
  align: 'center',
  font: 'sans',
};
const field = {
  id: 'f1',
  documentId: 'd1',
  recipientId: 'r1',
  type: 'text',
  page: 1,
  x: 72,
  y: 100,
  width: 200,
  height: 30,
  required: true,
  label: 'Cargo',
  placeholder: null,
  maxLength: null,
  style: null as typeof style | null,
  options: null,
};

const ME = {
  id: 'o',
  name: 'Ana Duarte',
  email: 'duena@ejemplo.com',
  twoFactorEnabled: false,
  activeOrganizationId: 'o1',
  organizations: [{ id: 'o1', name: 'Inmobiliaria Ejemplo', role: 'owner' }],
};
const DRAFT = {
  id: 'e1',
  title: 'Contrato laboral',
  status: 'draft',
  senderId: 'o',
  routingEnabled: false,
  expiryDays: 30,
  reminderEnabled: false,
  reminderIntervalDays: 3,
  allowedActions: [],
  documents: [
    {
      id: 'd1',
      name: 'Contrato',
      order: 1,
      pageCount: 1,
      pages: [LETTER],
      hasExistingSignatures: false,
    },
  ],
  recipients: [
    {
      id: 'r1',
      type: 'signer',
      name: 'Juan Ríos',
      email: 'j@correo.com',
      routingOrder: 1,
      verificationMethod: 'email',
      status: 'pending',
      colour: 'a',
    },
  ],
  fields: [
    field,
    { ...field, id: 'f2', type: 'name', label: null, y: 200 },
    { ...field, id: 'f3', type: 'signature', label: null, y: 300, height: 57 },
  ],
  senderFields: [],
  sendIssues: [],
  auditTrail: [],
};

interface SavedField {
  id: string;
  style: typeof style | null;
}

async function fakeEditor(page: Page): Promise<SavedField[][]> {
  const saves: SavedField[][] = [];
  await page.route('**/page.png', (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
  await page.route('**/graphql', (route) => {
    const body = route.request().postData() ?? '';
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    if (body.includes('mutation UpsertFields')) {
      const { variables } = route.request().postDataJSON() as {
        variables: { fields: SavedField[] };
      };
      saves.push(variables.fields);
      return reply({ upsertFields: variables.fields.map((f) => ({ id: f.id })) });
    }
    if (body.includes('query EnvelopeWorkspace')) return reply({ envelope: DRAFT });
    if (body.includes('query PageImage')) return reply({ pageImageUrl: '/page.png' });
    if (body.includes('query Me')) return reply({ me: ME });
    return route.fulfill({ json: { data: null, errors: [{ message: 'not faked' }] } });
  });
  return saves;
}

test('the sender styles a field, sees it on the page and undoes it (FR-09-001..008)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const saves = await fakeEditor(page);
  await page.goto('/sobres/e1/editar?paso=campos');

  await page.getByRole('button', { name: /^Cargo/ }).click();
  const panel = page.locator('[data-field-style]');
  await panel.getByText('Azul', { exact: true }).click();
  await panel.getByRole('button', { name: 'Negrita' }).click();
  await panel.getByLabel('Tamaño').selectOption('14');
  await panel.getByLabel('Alineación').selectOption('center');

  const shown = page.locator('st-field-text').first();
  await expect(shown).toHaveCSS('color', BLUE);
  await expect(shown).toHaveCSS('font-weight', '700');
  await expect(shown).toHaveCSS('text-align', 'center');
  await expect.poll(() => saves.at(-1)?.[0].style).toEqual(style);

  await panel.getByRole('button', { name: 'Aplicar a todos los campos de texto' }).click();
  await expect(panel.getByRole('status')).toHaveText('Estilo aplicado a 2 campos.');
  await expect(page.locator('st-field-text').nth(1)).toHaveCSS('color', BLUE);
  // AC-09-08: one undo returns the other field and leaves this one styled.
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.locator('st-field-text').nth(1)).not.toHaveCSS('color', BLUE);
  await expect(shown).toHaveCSS('color', BLUE);

  // AC-09-04
  await page.getByRole('button', { name: /^Firma —/ }).click();
  await expect(panel).toHaveCount(0);
});
