export interface QueueErrorLog {
  message: string;
  stack?: string;
}

/**
 * pg-boss types its `error` event as `Error`, but its workers emit a plain
 * object (`{ ...error, message, stack, queue, worker }`), which `String()`
 * prints as "[object Object]". Reads named fields only: a database error also
 * carries `detail` and `parameters`, which can hold row values.
 */
export function describeQueueError(error: unknown): QueueErrorLog {
  if (typeof error !== 'object' || error === null) return { message: String(error) };
  const fields = error as Record<string, unknown>;
  const text = (key: string) => {
    const value = fields[key];
    return typeof value === 'string' && value !== '' ? value : undefined;
  };
  const code = text('code');
  const queue = text('queue');
  // A refused connection can be an AggregateError with an empty message and only a code.
  const message = text('message') ?? 'no error message';
  const context = [code && `code ${code}`, queue && `queue ${queue}`].filter(Boolean).join(', ');
  return { message: context ? `${message} (${context})` : message, stack: text('stack') };
}
