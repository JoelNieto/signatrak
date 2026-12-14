import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberSession, OrganizationAdmin } from '@signatrak/web/data-access';
import { splitEmails } from './emails';
import { MembersPage } from './members.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('splitEmails (FR-02-001)', () => {
  it('accepts lines, commas and semicolons, lower-cases and drops repeats', () => {
    expect(
      splitEmails('Ana@cliente.com, luis@cliente.com\n<rosa@cliente.com>; ana@cliente.com'),
    ).toEqual(['ana@cliente.com', 'luis@cliente.com', 'rosa@cliente.com']);
    expect(splitEmails('  \n ')).toEqual([]);
  });
});

describe('members page (FR-02-010, BR-02-02)', () => {
  const people = [
    {
      userId: 'o',
      name: 'Ana Dueña',
      email: 'ana@n.pa',
      role: 'owner',
      twoFactorEnabled: true,
      lastSignInAt: null,
      joinedAt: '2026-12-01T00:00:00Z',
    },
    {
      userId: 'a',
      name: 'Beto Admin',
      email: 'beto@n.pa',
      role: 'admin',
      twoFactorEnabled: false,
      lastSignInAt: '2026-12-10T15:00:00Z',
      joinedAt: '2026-12-01T00:00:00Z',
    },
    {
      userId: 'm',
      name: 'Carla Miembro',
      email: 'carla@n.pa',
      role: 'member',
      twoFactorEnabled: false,
      lastSignInAt: null,
      joinedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const admin = {
    members: vi.fn().mockResolvedValue(people),
    invitations: vi.fn().mockResolvedValue([]),
    invite: vi.fn(),
    changeRole: vi.fn(),
    remove: vi.fn(),
  };
  let fixture: ComponentFixture<MembersPage>;

  async function render(selfId: string, role: string) {
    const member = signal({
      id: selfId,
      name: 'Yo',
      email: 'yo@n.pa',
      twoFactorEnabled: false,
      activeOrganizationId: 'org',
      organizations: [{ id: 'org', name: 'Notaría', role }],
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: OrganizationAdmin, useValue: admin },
        { provide: MemberSession, useValue: { member } },
      ],
    });
    fixture = TestBed.createComponent(MembersPage);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const rowOf = (el: HTMLElement, name: string) =>
    [...el.querySelectorAll('[data-members] li')].find((li) =>
      li.textContent?.includes(name),
    ) as HTMLElement;

  beforeAll(() => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });
  afterEach(() => vi.clearAllMocks());
  beforeEach(() => admin.members.mockResolvedValue(people));

  it('a Member sees the list without actions, and can leave', async () => {
    const el = await render('m', 'member');
    expect(el.querySelectorAll('[data-members] li')).toHaveLength(3);
    expect(el.querySelector('[data-invite]')).toBeNull();
    expect(el.querySelectorAll('[data-members] select')).toHaveLength(0);
    expect(el.textContent).toContain('Salir de la organización');
    expect(admin.invitations).not.toHaveBeenCalled();
  });

  it('AC-02-06: an Admin manages Members but not the Owner or another Admin', async () => {
    const el = await render('a', 'admin');
    expect(el.querySelector('[data-invite]')).not.toBeNull();
    expect(rowOf(el, 'Carla').querySelector('select')).not.toBeNull();
    expect(rowOf(el, 'Carla').textContent).toContain('Quitar de la organización');
    expect(rowOf(el, 'Ana Dueña').querySelector('select')).toBeNull();
    expect(rowOf(el, 'Ana Dueña').textContent).not.toContain('Quitar');
    expect(rowOf(el, 'Beto').querySelector('select')).toBeNull(); // own role
  });

  it('AC-02-08: the Owner cannot leave but can transfer to an Admin', async () => {
    const el = await render('o', 'owner');
    expect(el.textContent).not.toContain('Salir de la organización');
    expect(rowOf(el, 'Beto').textContent).toContain('Transferir propiedad');
    expect(rowOf(el, 'Carla').textContent).not.toContain('Transferir propiedad');
  });

  it('FR-02-012: removing asks who takes the envelopes, never the person leaving', async () => {
    const el = await render('o', 'owner');
    (
      [...rowOf(el, 'Carla').querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Quitar'),
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    const options = [...el.querySelectorAll('#st-handover option')].map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(options).toEqual(['o', 'a']);
    const handOver = el.querySelector<HTMLSelectElement>('#st-handover');
    if (handOver) handOver.value = 'a';
    el.querySelector('#st-handover')?.closest('form')?.dispatchEvent(new Event('submit'));
    await settle();
    expect(admin.remove).toHaveBeenCalledWith('m', 'a');
  });
});

describe('brand page (FR-02-031, FR-02-032)', () => {
  const admin = {
    organization: vi.fn().mockResolvedValue({
      id: 'org',
      name: 'Notaría',
      brandColour: null,
      logoUrl: null,
      settings: {},
    }),
    updateBranding: vi.fn(),
  };

  it('AC-02-11: a light colour is explained and not sent; the preview keeps the SignaTrak colour', async () => {
    const { BrandPage } = await import('./brand.page');
    const member = signal({
      id: 'a',
      name: 'Yo',
      email: 'yo@n.pa',
      twoFactorEnabled: false,
      activeOrganizationId: 'org',
      organizations: [{ id: 'org', name: 'Notaría', role: 'admin' }],
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: OrganizationAdmin, useValue: admin },
        { provide: MemberSession, useValue: { member } },
      ],
    });
    const fixture = TestBed.createComponent(BrandPage);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#st-br-colour');
    if (!input) throw new Error('no colour input');
    input.value = '#ffd400';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Ese color no se lee bien sobre blanco');
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    expect(admin.updateBranding).not.toHaveBeenCalled();
    const bar = el.querySelector<HTMLElement>('[data-preview] .h-2');
    // jsdom drops var(); what matters is that the refused colour is not previewed.
    expect(bar?.style.backgroundColor ?? '').not.toMatch(/ffd400|255, 212, 0/);

    input.value = '#0b3d91';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(bar?.style.backgroundColor).toMatch(/#0b3d91|rgb\(11, 61, 145\)/);
    admin.updateBranding.mockResolvedValue({ id: 'org', brandColour: '#0b3d91', logoUrl: null });
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await settle();
    expect(admin.updateBranding).toHaveBeenCalledWith('#0b3d91');
  });
});
