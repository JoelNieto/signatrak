import { describe, expect, it } from 'vitest';
import { queryKeys } from './query-keys';

describe('queryKeys', () => {
  it('nests every envelope key under the envelopes prefix so one invalidate covers all', () => {
    const prefix = queryKeys.envelopes.all;
    expect(queryKeys.envelopes.list({ quick: 'drafts' }, 2).slice(0, prefix.length)).toEqual(
      prefix,
    );
    expect(queryKeys.envelopes.detail('e1').slice(0, prefix.length)).toEqual(prefix);
  });

  it('separates lists from details', () => {
    expect(queryKeys.envelopes.list({}, 1)).toEqual(['envelopes', 'list', {}, 1]);
    expect(queryKeys.envelopes.detail('e1')).toEqual(['envelopes', 'detail', 'e1']);
  });
});
