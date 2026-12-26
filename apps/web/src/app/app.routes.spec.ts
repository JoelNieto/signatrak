import { describe, expect, it } from 'vitest';
import { UrlSegment, UrlSegmentGroup } from '@angular/router';
import { appRoutes, AUTH_PATHS } from './app.routes';
import { senderRoutes } from './sender.routes';
import { SenderShell } from '@signatrak/web/feature-shell';

describe('appRoutes', () => {
  it('keeps the signer ceremony outside the sender shell and lazy', () => {
    const signing = appRoutes.find((r) => r.path === 'firmar');
    expect(signing?.loadChildren).toBeTypeOf('function');
    expect(signing?.component).toBeUndefined();
  });

  it('wraps member pages in the sender shell, behind the member guard (FR-01-012)', () => {
    // FR-04-052: lazy, so signers never download the shell or the data layer.
    const sender = appRoutes.find((r) => r.path === '');
    expect(sender?.loadChildren).toBeTypeOf('function');
    expect(sender?.component).toBeUndefined();
    const [shell] = senderRoutes;
    expect(shell?.component).toBe(SenderShell);
    expect(shell?.canActivate).toHaveLength(1);
    // FR-02-022: checked again on every navigation inside the shell.
    expect(shell?.canActivateChild).toHaveLength(1);
  });

  it('keeps the account screens lazy and outside the shell (FRD-01)', () => {
    const auth = appRoutes.find((r) => r.matcher);
    expect(auth?.loadChildren).toBeTypeOf('function');
    const match = (path: string) =>
      auth?.matcher?.(
        path.split('/').map((p) => new UrlSegment(p, {})),
        new UrlSegmentGroup([], {}),
        auth,
      );
    expect(match('iniciar-sesion/codigo')).toEqual({ consumed: [] });
    expect(match('sobres')).toBeNull();
    expect(AUTH_PATHS).toContain('crear-cuenta');
    expect(match('invitacion/abc')).toEqual({ consumed: [] });
  });
});
