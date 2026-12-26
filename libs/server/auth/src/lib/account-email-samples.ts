import type { EmailSample } from '@signatrak/server/notifications';
import { translate, type MessageParams } from '@signatrak/shared/i18n';
import { renderAccountEmail, type AccountEmailKind } from './account-emails';

/** FR-07-016: every account and organization email with sample data. */
export function accountEmailSamples(origin: string): EmailSample[] {
  const organizacion = 'Notaría Central';
  const fecha = '15/12/2026, 10:30';
  const forgot = `${origin}/restablecer`;
  const params: Record<AccountEmailKind, MessageParams> = {
    verify: {
      codigo: '482913',
      enlace: `${origin}/verificar-correo?correo=ana%40ejemplo.com&codigo=482913`,
    },
    existing: { enlace: `${origin}/iniciar-sesion` },
    reset: { enlace: `${forgot}?token=ejemplo` },
    passwordChanged: { fecha, enlace: forgot },
    locked: { enlace: forgot },
    mfaChanged: { cambio: translate('email.account.mfa.enabled'), fecha, enlace: forgot },
    invitation: {
      invita: 'Luis Gómez',
      organizacion,
      rol: 'Administrador',
      enlace: `${origin}/invitacion/ejemplo`,
    },
    invitationAccepted: { persona: 'Luis Gómez', organizacion },
    roleChanged: { organizacion, rol: 'Administrador' },
    memberRemoved: { organizacion },
    ownershipTransferred: { organizacion, anterior: 'Ana Pérez', nuevo: 'Luis Gómez', fecha },
    envelopesReassigned: { persona: 'Luis Gómez', organizacion, n: 3 },
  };
  return (Object.keys(params) as AccountEmailKind[]).map((kind) => ({
    id: `account.${kind}`,
    ...renderAccountEmail({
      kind,
      to: { name: 'Ana Pérez', email: 'ana@ejemplo.com' },
      params: params[kind],
    }),
  }));
}
