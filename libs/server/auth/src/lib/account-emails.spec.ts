import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServerEnv } from '@signatrak/server/core';
import {
  emailTransportFor,
  LogTransport,
  MailpitTransport,
  ResendTransport,
} from './account-emails';

const env = (over: Partial<ServerEnv>) =>
  ({
    NODE_ENV: 'development',
    EMAIL_FROM: 'SignaTrak <no-reply@signatrak.app>',
    ...over,
  }) as ServerEnv;

describe('emailTransportFor (FRD-01 Decisions)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses Resend when a key is set, Mailpit in development, else the log', () => {
    expect(emailTransportFor(env({ RESEND_API_KEY: 're_x' }))).toBeInstanceOf(ResendTransport);
    expect(emailTransportFor(env({ MAILPIT_URL: 'http://localhost:8025' }))).toBeInstanceOf(
      MailpitTransport,
    );
    expect(emailTransportFor(env({}))).toBeInstanceOf(LogTransport);
    expect(() =>
      emailTransportFor(env({ NODE_ENV: 'production', MAILPIT_URL: 'http://localhost:8025' })),
    ).toThrow(/RESEND_API_KEY/);
  });

  it("sends through Mailpit's send API", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{"ID":"1"}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    await new MailpitTransport('http://localhost:8025', 'SignaTrak <no-reply@signatrak.app>').send({
      to: 'ana@notaria.pa',
      subject: 'Tu código',
      text: 'Hola',
    });
    const [url, init] = fetch.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe('http://localhost:8025/api/v1/send');
    expect(JSON.parse(String(init.body))).toEqual({
      From: { Name: 'SignaTrak', Email: 'no-reply@signatrak.app' },
      To: [{ Email: 'ana@notaria.pa' }],
      Subject: 'Tu código',
      Text: 'Hola',
    });
  });
});
