import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';
import { BrandPage } from './brand.page';
import { OrganizationSettingsPage } from './settings.page';

/**
 * "Configuración y marca" (audit finding N3): the organization's settings
 * (FR-02-021) and brand (FR-02-030) on one page, for the Owner and Admins.
 */
@Component({
  selector: 'st-settings-and-brand-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BrandPage, OrganizationSettingsPage, TranslatePipe],
  template: `
    <div class="page flex flex-col gap-10">
      <h1 class="text-heading-lg">{{ 'org.nav.settingsAndBrand' | t }}</h1>
      <st-organization-settings-page />
      <st-brand-page id="marca" class="scroll-mt-6" />
    </div>
  `,
})
export class SettingsAndBrandPage {}
