import { describe, expect, it } from 'vitest';
import { appRoutes } from './app.routes';
import { SenderShell } from './sender-shell';

describe('appRoutes', () => {
  it('keeps the signer ceremony outside the sender shell and lazy', () => {
    const signing = appRoutes.find((r) => r.path === 'firmar');
    expect(signing?.loadChildren).toBeTypeOf('function');
    expect(signing?.component).toBeUndefined();
  });

  it('wraps member pages in the sender shell', () => {
    expect(appRoutes.find((r) => r.path === '')?.component).toBe(SenderShell);
  });
});
