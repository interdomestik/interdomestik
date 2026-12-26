import { fireEvent, render, screen } from '@testing-library/react';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { inspect } from 'node:util';
import { createElement } from 'react';
import { Toaster } from 'sonner';
import { describe, expect, it, vi } from 'vitest';
import { hoisted, policyRequest } from './route.test-support';

const PRIVATE_TEXT =
  /private-policy|internal\/example-path|fake-token-fixture|FAKE_TOKEN|TokenSecret|nested-private-detail|password=x/;

function failure(name = 'Error', fields: Record<string, unknown> = {}) {
  const error = new Error('private-policy.pdf /internal/example-path fake-token-fixture', {
    cause: new Error('nested-private-detail'),
  });
  return Object.assign(error, { name }, fields);
}

/** What drizzle throws for a refused statement: the query in the text, the SQLSTATE in the cause. */
function databaseFailure() {
  return new DrizzleQueryError(
    'insert private-policy.pdf',
    ['fake-token-fixture'],
    failure('PostgresError', { code: '23505' })
  );
}

function silenceLog() {
  return vi.spyOn(console, 'error').mockImplementation(() => {});
}

describe('POST /api/policies/analyze, internal failures', () => {
  it.each([
    {
      name: 'a returned storage failure',
      error: failure('StorageApiError', { status: 503, statusCode: 'private-policy' }),
      logged: { stage: 'storage', kind: 'transient', name: 'StorageApiError', status: 503 },
      fail: (error: Error) => hoisted.upload.mockResolvedValueOnce({ error }),
    },
    {
      name: 'a thrown storage failure',
      error: failure('TypeError', { cause: failure('Error', { code: 'ECONNREFUSED' }) }),
      logged: {
        stage: 'storage',
        kind: 'transient',
        name: 'TypeError',
        code: 'ECONNREFUSED',
      },
      fail: (error: Error) => hoisted.upload.mockRejectedValueOnce(error),
    },
    {
      name: 'a database failure',
      error: databaseFailure(),
      logged: {
        stage: 'queue',
        kind: 'unknown',
        name: 'PostgresError',
        code: '23505',
      },
      fail: (error: Error) => hoisted.returning.mockRejectedValueOnce(error),
    },
    {
      name: 'an error whose fields look like labels',
      error: failure('TokenSecret', { code: 'FAKE_TOKEN_FIXTURE', status: 'private-policy' }),
      logged: { stage: 'queue', kind: 'unknown', name: 'Error' },
      fail: (error: Error) => hoisted.returning.mockRejectedValueOnce(error),
    },
    {
      name: 'a session lookup failure',
      error: failure(),
      logged: { stage: 'admission', kind: 'unknown', name: 'Error' },
      fail: (error: Error) => hoisted.getSession.mockRejectedValueOnce(error),
    },
  ])('answers $name with the fixed text and logs labels only', async ({ error, logged, fail }) => {
    const log = silenceLog();
    fail(error);

    const { POST } = await import('./route');
    const response = await POST(policyRequest());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Server error' });
    expect(log.mock.calls).toEqual([
      ['[policy-upload] Internal failure', { ...logged, requestId: expect.any(String) }],
    ]);
    expect(inspect(log.mock.calls, { depth: 5 })).not.toMatch(PRIVATE_TEXT);
    expect(hoisted.captureException).toHaveBeenCalledExactlyOnceWith(error);
    expect(hoisted.inngestSend).not.toHaveBeenCalled();
  });

  it('still answers and logs when the error refuses to be read', async () => {
    const log = silenceLog();
    hoisted.returning.mockImplementationOnce(() => {
      throw Object.defineProperty(new Error('private-policy'), 'status', {
        get: () => {
          throw new Error('private-policy');
        },
      });
    });

    const { POST } = await import('./route');
    const response = await POST(policyRequest());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Server error' });
    expect(log.mock.calls.map(call => call[1])).toEqual([
      { stage: 'queue', kind: 'unknown', name: 'UnknownError', requestId: expect.any(String) },
    ]);
  });

  it.each([true, false])(
    'names the run of a failed dispatch (status write succeeds: %s)',
    async persist => {
      const log = silenceLog();
      hoisted.inngestSend.mockRejectedValueOnce(failure('Error', { status: 401 }));
      if (!persist) hoisted.where.mockRejectedValueOnce(databaseFailure());

      const { POST } = await import('./route');
      const response = await POST(policyRequest());

      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({ error: 'Server error' });
      const runId = hoisted.inngestSend.mock.calls[0]?.[0].data.runId;
      expect(runId).toEqual(expect.any(String));
      expect(hoisted.set).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          status: 'failed',
          errorCode: 'policy_extract_dispatch_failed',
          errorMessage: 'Server error',
        })
      );
      const run = { runId, requestId: expect.any(String) };
      const dispatch = { stage: 'dispatch', kind: 'auth', name: 'Error', status: 401, ...run };
      const status = {
        stage: 'dispatch-status',
        kind: 'unknown',
        name: 'PostgresError',
        code: '23505',
        ...run,
      };
      expect(log.mock.calls.map(call => call[1])).toEqual(
        persist ? [dispatch] : [dispatch, status]
      );
      expect(inspect(log.mock.calls, { depth: 5 })).not.toMatch(PRIVATE_TEXT);
    }
  );

  it.each([
    ['storage', 'storage offline password=x', hoisted.upload],
    ['queue write', 'database internal/queue-policy-document.sql', hoisted.returning],
    ['dispatch', 'provider failed for private-dispatch.pdf', hoisted.inngestSend],
  ])(
    'shows only the actual POST failure response in the upload page for %s',
    async (_stage, message, dependency) => {
      silenceLog();
      dependency.mockRejectedValueOnce(new Error(message));
      const { POST } = await import('./route');
      const { PolicyUploadV2Page } =
        await import('@/features/member/policies/components/PolicyUploadV2Page');
      const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
        expect(url).toBe('/api/policies/analyze');
        expect(options?.method).toBe('POST');
        const request = policyRequest();
        vi.mocked(request.formData).mockResolvedValue(options?.body as FormData);
        return POST(request);
      });

      render(createElement(PolicyUploadV2Page), {
        wrapper: ({ children }) => createElement('div', null, children, createElement(Toaster)),
      });
      fireEvent.change(screen.getByLabelText('Policy File'), {
        target: { files: [new File(['policy'], 'policy.pdf', { type: 'application/pdf' })] },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Analyze Policy' }));

      const toast = await screen.findByRole('listitem');
      expect(toast.textContent).toBe('Server error');
      expect(screen.queryByText(message, { exact: false })).not.toBeInTheDocument();
      expect(fetch).toHaveBeenCalledOnce();
    },
    10000
  );
});
