import { describe, expect, it } from 'vitest';
import { pageTitle } from './title-strategy';

describe('pageTitle', () => {
  it('names the page, then the brand', () => {
    expect(pageTitle('envelopes.title')).toBe('Sobres · SignaTrak');
    expect(pageTitle(undefined)).toBe('SignaTrak');
  });
});
