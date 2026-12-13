import { describe, expect, it } from 'vitest';
import { devActorHeaders } from './config';

describe('devActorHeaders', () => {
  it('sends nothing without a dev actor (production)', () => {
    expect(devActorHeaders(undefined)).toEqual({});
  });
});
