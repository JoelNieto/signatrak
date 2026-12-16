import { canManageMembers, type MemberRole } from '@signatrak/shared/domain';
import type { MessageKey } from '@signatrak/shared/i18n';
import type { IconName } from '@signatrak/web/ui';
import { ENVELOPE_VIEWS, type EnvelopeCounts } from '@signatrak/web/data-access';

export interface NavItem {
  /** Unique; also the count's key for envelope views. */
  id: string;
  label: MessageKey;
  icon: IconName;
  path: string;
  queryParams?: Record<string, string>;
  /** Envelope views show how many envelopes they hold. */
  countKey?: keyof Omit<EnvelopeCounts, '__typename'>;
  /** Highlighted count: the view asks something of this member. */
  urgent?: boolean;
  /** How the count is read out; defaults to "{n} sobres". */
  countLabel?: MessageKey;
}

export interface NavSection {
  id: 'envelopes' | 'organization';
  label: MessageKey | null;
  items: NavItem[];
}

/** The envelope views, as tabs on the Sobres page and entries in the command palette. */
const VIEW_ITEMS: Record<
  (typeof ENVELOPE_VIEWS)[number]['quick'],
  Omit<NavItem, 'id' | 'path' | 'queryParams' | 'countKey'>
> = {
  needsMySignature: { label: 'envelopes.filter.needsMySignature', icon: 'pen', urgent: true },
  waitingForOthers: { label: 'envelopes.filter.waitingForOthers', icon: 'clock' },
  drafts: { label: 'envelopes.filter.drafts', icon: 'file' },
  completed: { label: 'envelopes.filter.completed', icon: 'check-circle' },
  expiredOrDeclined: { label: 'envelopes.filter.expiredOrDeclined', icon: 'alert' },
};

/** Each envelope view (FR-03-061) as a destination: the palette's "Ir a" lists them. */
export function envelopeViewItems(): NavItem[] {
  return ENVELOPE_VIEWS.map((v) => ({
    id: v.quick,
    path: '/',
    queryParams: { vista: v.slug },
    countKey: v.quick,
    ...VIEW_ITEMS[v.quick],
  }));
}

/**
 * The sidebar, rail and Más sheet destinations, by role. One "Sobres" entry:
 * its views are tabs on the page (FR-03-061), and its count is what waits for
 * this member's signature. Configuración y marca is for the Owner and Admins
 * (FRD-02), and so is Desarrolladores (FRD-08 API keys).
 */
export function navSections(role: MemberRole | null): NavSection[] {
  const envelopes: NavItem[] = [
    {
      id: 'envelopes',
      label: 'envelopes.title',
      icon: 'inbox',
      path: '/',
      countKey: 'needsMySignature',
      countLabel: 'shell.nav.needsMySignatureCount',
      urgent: true,
    },
    { id: 'templates', label: 'templates.title', icon: 'layout', path: '/plantillas' },
  ];
  const organization: NavItem[] = [
    { id: 'members', label: 'org.nav.members', icon: 'users', path: '/organizacion/miembros' },
  ];
  if (role && canManageMembers(role)) {
    organization.push({
      id: 'settings',
      label: 'org.nav.settingsAndBrand',
      icon: 'sliders',
      path: '/organizacion/configuracion',
    });
    organization.push({
      id: 'developers',
      label: 'org.nav.developers',
      icon: 'code',
      path: '/organizacion/desarrolladores',
    });
  }
  return [
    { id: 'envelopes', label: null, items: envelopes },
    { id: 'organization', label: 'shell.organization', items: organization },
  ];
}

/** Which item the current address belongs to, so exactly one is marked current. */
export function currentNavId(path: string): string | null {
  // The views are tabs on the Sobres page, so every one of them is "Sobres".
  if (path === '/' || path === '' || path.startsWith('/sobres/')) return 'envelopes';
  if (path.startsWith('/plantillas')) return 'templates';
  if (path.startsWith('/organizacion/miembros')) return 'members';
  if (path.startsWith('/organizacion/configuracion')) return 'settings';
  if (path.startsWith('/organizacion/marca')) return 'settings';
  if (path.startsWith('/organizacion/desarrolladores')) return 'developers';
  return null;
}
