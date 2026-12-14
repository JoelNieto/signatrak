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
  // Sidebar on a desktop; on a phone, Miembros is under the Más tab.
  const more = page.locator('[data-tab="more"]');
  if (await more.isVisible()) await more.click();
  await page.locator('[data-nav="members"]:visible').click();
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
