import { Pipe, type PipeTransform } from '@angular/core';
import { translate, type MessageKey, type MessageParams } from '@signatrak/shared/i18n';

/** `{{ 'envelopes.new' | t }}` or `{{ 'send.success' | t: { n: 3 } }}` (XR-01). */
@Pipe({ name: 't' })
export class TranslatePipe implements PipeTransform {
  transform(key: MessageKey, params?: MessageParams): string {
    return translate(key, params);
  }
}
