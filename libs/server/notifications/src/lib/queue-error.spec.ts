import { describe, expect, it } from 'vitest';
import { describeQueueError } from './queue-error';

describe('describeQueueError', () => {
  it('reads the plain object a pg-boss worker emits', () => {
    const emitted = {
      code: '57P01',
      detail: 'Key (email)=(ana@ejemplo.com)',
      message: 'terminating connection',
      stack: 'error: terminating connection\n    at Client',
      queue: 'notifications',
      worker: 'w-1',
    };
    expect(describeQueueError(emitted)).toEqual({
      message: 'terminating connection (code 57P01, queue notifications)',
      stack: emitted.stack,
    });
  });

  it('reads an Error', () => {
    const error = new Error('boom');
    expect(describeQueueError(error)).toEqual({ message: 'boom', stack: error.stack });
  });

  it('keeps the code when the message is empty', () => {
    const error = Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' });
    expect(describeQueueError(error).message).toBe('no error message (code ECONNREFUSED)');
  });

  it('accepts values that are not errors', () => {
    expect(describeQueueError('boom')).toEqual({ message: 'boom' });
    expect(describeQueueError(undefined)).toEqual({ message: 'undefined' });
  });
});
