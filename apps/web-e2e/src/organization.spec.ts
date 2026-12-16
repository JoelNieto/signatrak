import { expect, test, type Page } from '@playwright/test';

// Runs without the APIs: GraphQL and the invitation endpoints are faked.
const ME = {
  data: {
    me: {
      id: 'o',
      name: 'Ana Duarte',
      email: 'duena@ejemplo.com',
      twoFactorEnabled: false,
      activeOrganizationId: 'o1',
      organizations: [{ id: 'o1', name: 'Inmobiliaria Ejemplo', role: 'owner' }],
    },
  },
};
const MEMBERS = [
  {
    userId: 'o',
    name: 'Ana Duarte',
    email: 'duena@ejemplo.com',
    role: 'owner',
    twoFactorEnabled: true,
    lastSignInAt: '2026-12-13T15:00:00.000Z',
    joinedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    userId: 'm',
    name: 'Luis Castillo',
    email: 'miembro@ejemplo.com',
    role: 'member',
    twoFactorEnabled: false,
    lastSignInAt: null,
    joinedAt: '2026-12-02T00:00:00.000Z',
  },
];

async function fakeGraphql(page: Page, invited: string[][]) {
  await page.route('**/graphql', (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('query Members'))
      return route.fulfill({ json: { data: { members: MEMBERS } } });
    // After Members: "query Members" also contains "query Me".
    if (body.includes('query Me')) return route.fulfill({ json: ME });
    if (body.includes('query Invitations')) {
      return route.fulfill({ json: { data: { invitations: [] } } });
    }
    if (body.includes('mutation InviteMembers')) {
      const { variables } = route.request().postDataJSON() as {
        variables: { input: { emails: string[] } };
      };
      invited.push(variables.input.emails);
      return route.fulfill({
        json: {
          data: {
            inviteMembers: {
              invited: variables.input.emails.filter((e) => e !== 'miembro@ejemplo.com'),
              alreadyMember: variables.input.emails.filter((e) => e === 'miembro@ejemplo.com'),
              alreadyInvited: [],
            },
          },
        },
      });
    }
    return route.fulfill({ json: { data: null, errors: [{ message: 'not faked' }] } });
  });
}

test('FR-02-001, FR-02-005: the Owner invites colleagues from Miembros', async ({ page }) => {
  const invited: string[][] = [];
  await fakeGraphql(page, invited);
  await page.goto('/');
  // The sidebar on a desktop; on a phone the same link sits in the Más sheet.
  await page.locator('[data-nav="members"]').first().dispatchEvent('click');
  await expect(page).toHaveURL(/\/organizacion\/miembros$/);
  await expect(page.locator('h1')).toHaveText('Miembros');
  await expect(page.locator('[data-members] li')).toHaveCount(2);

  await page.getByRole('button', { name: 'Invitar miembros' }).click();
  await page.getByLabel('Correos').fill('ana@cliente.com\nmiembro@ejemplo.com');
  await page.getByRole('button', { name: 'Enviar invitaciones' }).click();
  await expect(page.locator('[data-notice]')).toContainText('Enviamos 1 invitaciones');
  await expect(page.locator('[data-notice]')).toContainText(
    'miembro@ejemplo.com ya es miembro de la organización.',
  );
  expect(invited).toEqual([['ana@cliente.com', 'miembro@ejemplo.com']]);
});

test('FR-02-002: someone without an account joins from the invitation link', async ({ page }) => {
  let accepted: unknown = null;
  await page.route('**/v1/invitations/tok_e2e_abcdefghijklmnopqrstu', (route) =>
    route.fulfill({
      json: {
        organizationName: 'Inmobiliaria Ejemplo',
        email: 'ana@cliente.com',
        accountExists: false,
      },
    }),
  );
  await page.route('**/v1/invitations/tok_e2e_abcdefghijklmnopqrstu/accept', (route) => {
    accepted = route.request().postDataJSON();
    return route.fulfill({ json: { organizationId: 'o1' } });
  });
  await fakeGraphql(page, []);
  await page.goto('/invitacion/tok_e2e_abcdefghijklmnopqrstu');
  await expect(page.locator('h1')).toHaveText('Únete a la organización');
  await expect(page.getByText('Te invitaron a unirte a Inmobiliaria Ejemplo')).toBeVisible();
  await page.getByLabel('Tu nombre').fill('Ana Pérez');
  await page.getByLabel('Contraseña').fill('una frase larga y segura');
  await page.getByRole('button', { name: 'Crear cuenta y unirme' }).click();
  await expect(page.locator('[data-member-name]')).toHaveText('Ana Duarte');
  expect(accepted).toEqual({ name: 'Ana Pérez', password: 'una frase larga y segura' });
});

test('FR-08-001, FR-08-002: the Owner creates an API key and sees it once', async ({ page }) => {
  let created: unknown = null;
  const key = {
    id: 'k1',
    name: 'Sistema de RR. HH.',
    mode: 'test',
    prefix: 'Ab3dE6gH',
    scopes: ['templates_read', 'envelopes_write'],
    sendAs: { userId: 'o', name: 'Ana Duarte', active: true },
    createdBy: { userId: 'o', name: 'Ana Duarte' },
    createdAt: '2026-12-16T15:00:00.000Z',
    lastUsedAt: null,
    revokedAt: null,
  };
  let keys: (typeof key)[] = [];
  await page.route('**/graphql', (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('query Members')) {
      return route.fulfill({ json: { data: { members: MEMBERS } } });
    }
    if (body.includes('query ApiKeys')) return route.fulfill({ json: { data: { apiKeys: keys } } });
    if (body.includes('query IntegrationEvents')) {
      return route.fulfill({ json: { data: { integrationEvents: [] } } });
    }
    if (body.includes('query Webhooks')) return route.fulfill({ json: { data: { webhooks: [] } } });
    if (body.includes('mutation CreateApiKey')) {
      created = (route.request().postDataJSON() as { variables: unknown }).variables;
      keys = [key];
      return route.fulfill({
        json: {
          data: {
            createApiKey: {
              secret: 'stk_test_Ab3dE6gH_0123456789abcdefghijABCDEFGHIJ0123456789abc',
              key: { id: 'k1', prefix: 'Ab3dE6gH' },
            },
          },
        },
      });
    }
    if (body.includes('query Me')) return route.fulfill({ json: ME });
    return route.fulfill({ json: { data: null, errors: [{ message: 'not faked' }] } });
  });
  await page.goto('/organizacion/desarrolladores');
  await expect(page.locator('h1')).toHaveText('Desarrolladores');
  await page.locator('[data-create-key]').click();
  await page.locator('#st-key-name').fill('Sistema de RR. HH.');
  await page.getByLabel('Leer plantillas').check();
  await page.getByLabel('Crear y gestionar sobres').check();
  await page.locator('form').getByRole('button', { name: 'Crear clave' }).click();
  await expect(page.locator('[data-secret]')).toHaveValue(/^stk_test_Ab3dE6gH_/);
  await page.getByRole('button', { name: 'Ya la guardé' }).click();
  await expect(page.locator('[data-api-keys] li')).toHaveCount(1);
  await expect(page.locator('[data-api-keys]')).toContainText('stk_test_Ab3dE6gH_…');
  expect(created).toEqual({
    input: {
      name: 'Sistema de RR. HH.',
      mode: 'test',
      scopes: ['templates_read', 'envelopes_write'],
      sendAsUserId: 'o',
    },
  });
});

test('FR-08-040, FR-08-041, FR-08-046: an Admin adds a webhook, sees its secret once and replays a delivery', async ({
  page,
}) => {
  let created: unknown = null;
  let replayed: unknown = null;
  const hook = {
    id: 'w1',
    url: 'https://rrhh.empresa.com.pa/signatrak',
    description: 'Contratos de RRHH',
    events: ['envelope.completed', 'recipient.declined'],
    modes: ['test'],
    status: 'active',
    failingSince: null,
    lastSuccessAt: '2026-12-16T15:05:00.000Z',
    disabledAt: null,
    previousSecretExpiresAt: null,
    createdAt: '2026-12-16T15:00:00.000Z',
  };
  const delivery = {
    id: 'd1',
    eventId: 'e1',
    type: 'envelope.completed',
    livemode: false,
    status: 'failed',
    attempts: 9,
    lastStatus: 500,
    lastError: 'boom',
    lastDurationMs: 120,
    nextAttemptAt: null,
    deliveredAt: null,
    createdAt: '2026-12-16T15:10:00.000Z',
  };
  let hooks: (typeof hook)[] = [];
  await page.route('**/graphql', (route) => {
    const body = route.request().postData() ?? '';
    const variables = () => (route.request().postDataJSON() as { variables: unknown }).variables;
    if (body.includes('query Members'))
      return route.fulfill({ json: { data: { members: MEMBERS } } });
    if (body.includes('query ApiKeys')) return route.fulfill({ json: { data: { apiKeys: [] } } });
    if (body.includes('query IntegrationEvents')) {
      return route.fulfill({ json: { data: { integrationEvents: [] } } });
    }
    if (body.includes('query Webhooks'))
      return route.fulfill({ json: { data: { webhooks: hooks } } });
    if (body.includes('query WebhookDeliveries')) {
      return route.fulfill({
        json: { data: { webhookDeliveries: { items: [delivery], nextCursor: null } } },
      });
    }
    if (body.includes('mutation CreateWebhook')) {
      created = variables();
      hooks = [hook];
      return route.fulfill({
        json: {
          data: {
            createWebhook: {
              secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSwabcdefghijk=',
              webhook: { id: 'w1' },
            },
          },
        },
      });
    }
    if (body.includes('mutation ReplayWebhookDelivery')) {
      replayed = variables();
      return route.fulfill({ json: { data: { replayWebhookDelivery: { id: 'd2' } } } });
    }
    if (body.includes('query Me')) return route.fulfill({ json: ME });
    return route.fulfill({ json: { data: null, errors: [{ message: 'not faked' }] } });
  });
  await page.goto('/organizacion/desarrolladores');
  await expect(page.locator('[data-webhooks]')).toContainText('Aún no hay webhooks.');
  await page.locator('[data-create-webhook]').click();
  await page.locator('#st-hook-url').fill('https://rrhh.empresa.com.pa/signatrak');
  await page.locator('#st-hook-description').fill('Contratos de RRHH');
  await page.locator('[data-all-events]').uncheck();
  await page.getByLabel(/envelope\.completed/).check();
  await page.getByLabel(/recipient\.declined/).check();
  await page.locator('[data-webhook-form]').getByLabel('Producción').uncheck();
  await page.getByRole('button', { name: 'Guardar webhook' }).click();
  await expect(page.locator('[data-webhook-secret]')).toHaveValue(/^whsec_/);
  await page.getByRole('button', { name: 'Ya la guardé' }).click();
  expect(created).toEqual({
    input: {
      url: 'https://rrhh.empresa.com.pa/signatrak',
      description: 'Contratos de RRHH',
      events: ['recipient.declined', 'envelope.completed'],
      modes: ['test'],
    },
  });

  await expect(page.locator('[data-webhook-url]')).toHaveText(
    'https://rrhh.empresa.com.pa/signatrak',
  );
  await expect(page.locator('[data-webhook-status]')).toHaveText('Activo');
  await page.locator('[data-webhook-deliveries]').click();
  await expect(page.locator('[data-delivery-status]')).toHaveText('Falló');
  await expect(page.locator('[data-delivery-log]')).toContainText('HTTP 500');
  await page.locator('[data-replay]').click();
  await expect.poll(() => replayed).toEqual({ webhookId: 'w1', deliveryId: 'd1' });
});
