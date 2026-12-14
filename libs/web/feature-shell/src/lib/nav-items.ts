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
}

export interface NavSection {
  id: 'envelopes' | 'organization';
  label: MessageKey | null;
  items: NavItem[];
}

const VIEW_ITEMS: Record<(typeof ENVELOPE_VIEWS)[number]['quick'], Omit<NavItem, 'id' | 'path' | 'queryParams' | 'countKey'>> = {
  needsMySignature: { label: 'envelopes.filter.needsMySignature', icon: 'pen', urgent: true },
  waitingForOthers: { label: 'envelopes.filter.waitingForOthers', icon: 'clock' },
  drafts: { label: 'envelopes.filter.drafts', icon: 'file' },
  completed: { label: 'envelopes.filter.completed', icon: 'check-circle' },
  expiredOrDeclined: { label: 'envelopes.filter.expiredOrDeclined', icon: 'alert' },
};

/**
 * The sidebar, rail and command palette destinations, by role. Configuración and
 * Marca are for the Owner and Admins (FRD-02); Desarrolladores waits for FRD-08.
 */
export function navSections(role: MemberRole | null): NavSection[] {
  const envelopes: NavItem[] = [
    { id: 'all', label: 'shell.nav.allEnvelopes', icon: 'inbox', path: '/', countKey: 'all' },
    ...ENVELOPE_VIEWS.map((v) => ({
      id: v.quick,
      path: '/',
      queryParams: { vista: v.slug },
      countKey: v.quick,
      ...VIEW_ITEMS[v.quick],
    })),
    { id: 'templates', label: 'templates.title', icon: 'layout', path: '/plantillas' },
  ];
  const organization: NavItem[] = [
    { id: 'members', label: 'org.nav.members', icon: 'users', path: '/organizacion/miembros' },
  ];
  if (role && canManageMembers(role)) {
    organization.push(
      { id: 'settings', label: 'org.nav.settings', icon: 'sliders', path: '/organizacion/configuracion' },
      { id: 'brand', label: 'org.nav.brand', icon: 'palette', path: '/organizacion/marca' },
    );
  }
  return [
    { id: 'envelopes', label: 'shell.nav.envelopes', items: envelopes },
    { id: 'organization', label: 'shell.organization', items: organization },
  ];
}

/** Which item the current address belongs to, so exactly one is marked current. */
export function currentNavId(path: string, vista: string | null): string | null {
  if (path === '/' || path === '') {
    return ENVELOPE_VIEWS.find((v) => v.slug === vista)?.quick ?? 'all';
  }
  if (path.startsWith('/sobres/')) return null;
  if (path.startsWith('/plantillas')) return 'templates';
  if (path.startsWith('/organizacion/miembros')) return 'members';
  if (path.startsWith('/organizacion/configuracion')) return 'settings';
  if (path.startsWith('/organizacion/marca')) return 'brand';
  return null;
}
