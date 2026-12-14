import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree, type RouterStateSnapshot } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { MemberSession } from '@signatrak/web/data-access';
import { requireMember, TWO_FACTOR_REQUIRED_URL } from './member.guard';

function run(url: string, member: Record<string, unknown>) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      {
        provide: MemberSession,
        useValue: { check: async () => 'member', member: signal(member) },
      },
    ],
  });
  return TestBed.runInInjectionContext(() =>
    requireMember({} as never, { url } as RouterStateSnapshot),
  );
}

describe('requireMember: required two-step verification (FR-02-022)', () => {
  it('AC-02-10: a member without it only reaches the screen that turns it on', async () => {
    const result = await run('/sobres', { twoFactorRequired: true, twoFactorEnabled: false });
    expect(result).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe(TWO_FACTOR_REQUIRED_URL);
  });

  it('lets them stay on that screen, and lets everyone else through', async () => {
    expect(
      await run(TWO_FACTOR_REQUIRED_URL, { twoFactorRequired: true, twoFactorEnabled: false }),
    ).toBe(true);
    TestBed.resetTestingModule();
    expect(await run('/sobres', { twoFactorRequired: true, twoFactorEnabled: true })).toBe(true);
  });
});
