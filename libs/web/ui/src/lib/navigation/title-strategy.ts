import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { TitleStrategy, type RouterStateSnapshot } from '@angular/router';
import { isMessageKey, translate } from '@signatrak/shared/i18n';

/**
 * Every route names its page with a message key in `title`; the tab reads
 * "Sobres · SignaTrak" (audit finding A1). Routes without a title show the brand.
 */
@Injectable({ providedIn: 'root' })
export class SignaTrakTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.title.setTitle(pageTitle(this.buildTitle(snapshot)));
  }
}

export function pageTitle(key: string | undefined): string {
  if (!key) return 'SignaTrak';
  const page = isMessageKey(key) ? translate(key) : key;
  return translate('title.suffix', { pagina: page });
}
