import { expect, test, type Page } from '@playwright/test';

// Runs without the APIs: Better Auth's endpoints and GraphQL `me` are faked.
const ME = {
  data: {
    me: {
      id: 'u1',
      name: 'Ana Duarte',
      email: 'duena@ejemplo.com',
      twoFactorEnabled: false,
      activeOrganizationId: 'o1',
      organizations: [{ id: 'o1', name: 'Inmobiliaria Ejemplo', role: 'owner' }],
    },
  },
};
const UNAUTHENTICATED = {
  data: null,
  errors: [{ message: 'Unauthorized', extensions: { code: 'UNAUTHENTICATED' } }],
};

async function fakeApis(page: Page) {
  let signedIn = false;
  await page.route('**/graphql', (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('query Me')) {
      return route.fulfill({ json: signedIn ? ME : UNAUTHENTICATED });
    }
    return route.fulfill({ json: { data: null, errors: [{ message: 'not faked' }] } });
  });
  await page.route('**/v1/auth/sign-in/email', async (route) => {
    const { password } = route.request().postDataJSON() as { password: string };
    if (password !== 'una frase larga y segura') {
      return route.fulfill({ status: 401, json: { code: 'INVALID_EMAIL_OR_PASSWORD' } });
    }
    signedIn = true;
    return route.fulfill({ json: { redirect: false, token: 't' } });
  });
  await page.route('**/v1/auth/sign-out', (route) => {
    signedIn = false;
    return route.fulfill({ json: { success: true } });
  });
}

test('FR-01-012: the app sends a signed-out visitor to sign in, then back', async ({ page }) => {
  await fakeApis(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/iniciar-sesion/);
  await expect(page.locator('h1')).toHaveText('Inicia sesión');

  await page.getByLabel('Correo de trabajo').fill('duena@ejemplo.com');
  await page.getByLabel('Contraseña').fill('equivocada');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('alert')).toHaveText('Correo o contraseña incorrectos.');

  await page.getByLabel('Contraseña').fill('una frase larga y segura');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.locator('[data-member-name]')).toHaveText('Ana Duarte');

  // The sidebar's account menu holds Cerrar sesión.
  await page.locator('[data-account-menu]').click();
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/iniciar-sesion$/);
});

test('FR-01-001: "Crear cuenta" asks for the terms before calling the API', async ({ page }) => {
  await page.goto('/crear-cuenta');
  await expect(page.locator('h1')).toHaveText('Crea tu cuenta');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Acepta los términos para continuar.')).toBeVisible();
});
