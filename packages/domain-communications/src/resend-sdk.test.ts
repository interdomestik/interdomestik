import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Resend SDK is deliberately not mocked here: only fetch is replaced, so an SDK upgrade
// that changes the outgoing request or the response mapping fails these tests.
const fetchStub = vi.fn<typeof fetch>();
const template = { subject: 'Due', html: '<p>Due</p>', text: 'Due' };

function respond(status: number, body: unknown) {
  fetchStub.mockResolvedValueOnce(Response.json(body, { status }));
}

function sentRequest() {
  expect(fetchStub).toHaveBeenCalledOnce();
  const [url, init] = fetchStub.mock.calls[0];
  return {
    url,
    method: init?.method,
    headers: new Headers(init?.headers),
    body: JSON.parse(String(init?.body)),
  };
}

async function send(options?: {
  idempotencyKey?: string;
  attachments?: { filename: string; content: Buffer | string }[];
}) {
  const { sendEmail } = await import('./email');
  return sendEmail('member@example.com', template, options);
}

describe('Resend SDK contract', () => {
  beforeEach(() => {
    vi.resetModules();
    fetchStub.mockReset();
    vi.stubGlobal('fetch', fetchStub);
    vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
    vi.stubEnv('PLAYWRIGHT', '0');
    vi.stubEnv('SMTP_HOST', '');
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    vi.stubEnv('RESEND_FROM_EMAIL', 'support@interdomestik.com');
    vi.stubEnv('RESEND_BASE_URL', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('sends the rendered message and returns the provider id without a key', async () => {
    respond(200, { id: 'message-1' });

    await expect(send()).resolves.toEqual({ success: true, id: 'message-1' });

    const request = sentRequest();
    expect(request.url).toBe('https://api.resend.com/emails');
    expect(request.method).toBe('POST');
    expect(request.headers.get('authorization')).toBe('Bearer re_test_key');
    expect(request.headers.get('content-type')).toBe('application/json');
    expect(request.headers.has('idempotency-key')).toBe(false);
    expect(request.body).toEqual({
      from: expect.stringContaining('support@interdomestik.com'),
      to: 'member@example.com',
      ...template,
    });
  });

  it('sends the idempotency key as a request header, never in the body', async () => {
    respond(200, { id: 'message-2' });

    await expect(send({ idempotencyKey: 'dunning/42' })).resolves.toEqual({
      success: true,
      id: 'message-2',
    });

    const request = sentRequest();
    expect(request.headers.get('idempotency-key')).toBe('dunning/42');
    expect(JSON.stringify(request.body)).not.toContain('dunning/42');
  });

  it('sends binary attachments as base64 and keeps string content unchanged', async () => {
    respond(200, { id: 'message-3' });

    await send({
      attachments: [
        { filename: 'letter.pdf', content: Buffer.from('synthetic') },
        { filename: 'note.txt', content: 'bm90ZQ==' },
      ],
    });

    expect(sentRequest().body.attachments).toEqual([
      { filename: 'letter.pdf', content: Buffer.from('synthetic').toString('base64') },
      { filename: 'note.txt', content: 'bm90ZQ==' },
    ]);
  });

  it('reports a rejected request as a failure', async () => {
    respond(422, { statusCode: 422, name: 'validation_error', message: 'Invalid `to` field.' });

    await expect(send()).resolves.toEqual({ success: false, error: 'Email delivery failed' });
    expect(fetchStub).toHaveBeenCalledOnce();
  });

  it('reports an accepted response without an id as a failure', async () => {
    respond(200, {});

    await expect(send()).resolves.toEqual({
      success: false,
      error: 'No email ID returned from Resend',
    });
  });

  it('reports a network failure as a failure without a second attempt', async () => {
    fetchStub.mockRejectedValueOnce(new TypeError('fetch failed'));

    await expect(send()).resolves.toEqual({ success: false, error: 'Email delivery failed' });
    expect(fetchStub).toHaveBeenCalledOnce();
  });
});
