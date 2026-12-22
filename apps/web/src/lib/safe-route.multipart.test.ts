// @vitest-environment node
import { ROLES } from '@interdomestik/shared-auth';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { expectResponse, mocks, request } from './__fixtures__/safe-route/test-support';
import {
  ENVELOPE_LIMIT,
  FILE_LIMIT,
  form,
  post,
  POST,
  SEARCH,
  unread,
} from './__fixtures__/safe-route/multipart.fixture';
import { defineRoute } from './safe-route';
import { ActionDefinitionError } from './safe-action.schema';

it.each([true, false])(
  'accepts either order with fileFirst=%s and preserves the reply',
  async fileFirst => {
    const data = form(fileFirst);
    data.append('informationRequestId', 'f4c0339a-1569-4ba7-93d0-c029bc91cfd4');
    data.append('aiExtractionConsentGranted', 'true');
    const response = await post(data);
    await expectResponse(response, 200);
    expect(await response.json()).toEqual({
      success: true,
      fileId: 'created',
      storagePath: 'fixture',
    });
    expect(mocks.body.mock.calls[0][0]).toEqual({
      claimId: 'CLAIM_A',
      branch: 'office',
      branchId: 'branch-a',
      body: {
        category: 'evidence',
        locale: 'sq',
        file: expect.any(File),
        aiExtractionConsentGranted: true,
        informationRequestId: data.get('informationRequestId'),
      },
    });
    expect(mocks.values).not.toHaveBeenCalled();
  }
);

it('uses the external selector alone and rejects a conflicting body ID', async () => {
  const data = form();
  data.delete('claimId');
  data.set('category', 'legal');
  await expectResponse(await post(data), 200);
  data.append('claimId', 'OTHER');
  await expectResponse(await post(data), 409, 'CONFLICT');
  expect(mocks.body).toHaveBeenCalledTimes(1);
  expect(mocks.values.mock.calls[0][0].metadata.subject.id).toBe('CLAIM_A');
});

it.each([
  'file',
  'locale',
  'claimId',
  'informationRequestId',
  'category',
  'aiExtractionConsentGranted',
])('rejects duplicate %s even when identical', async key => {
  const data = form();
  data.set('aiExtractionConsentGranted', 'false');
  data.set('informationRequestId', 'f4c0339a-1569-4ba7-93d0-c029bc91cfd4');
  data.append(key, data.get(key)!);
  await expectResponse(await post(data), 400, 'VALIDATION_ERROR');
  expect(mocks.body).not.toHaveBeenCalled();
});

it.each([
  ['tenantId', 'other'],
  ['userId', 'other'],
  ['role', ROLES.member],
  ['branchId', 'other'],
  ['storagePath', 'path'],
  ['$ACTION_injected', 'value'],
  ['__proto__', 'x'],
  ['other', 'x'],
  ['category', 'admin'],
  ['locale', 'xx'],
  ['informationRequestId', 'invalid'],
  ['aiExtractionConsentGranted', 'yes'],
  ['file', 'text'],
  ['locale', new File(['en'], 'locale')],
  ['other', new File(['extra'], 'file.pdf')],
  ['file', null],
  ['category', null],
  ['locale', null],
] as const)('refuses missing, unknown or ill-typed %s', async (key, value) => {
  const data = form();
  if (value === null) data.delete(key);
  else data.set(key, value);
  await expectResponse(await post(data), 400, 'VALIDATION_ERROR');
  expect(mocks.body).not.toHaveBeenCalled();
  expect(mocks.values.mock.calls[0][0].metadata.code).toBe('VALIDATION_ERROR');
});

it.each([
  ['../test.pdf', 'application/pdf', '%PDF-'],
  ['dir/test.pdf', 'application/pdf', '%PDF-'],
  ['.pdf', 'application/pdf', '%PDF-'],
  ['test.exe', 'application/pdf', '%PDF-'],
  ['test.pdf', 'text/plain', '%PDF-'],
  ['test.pdf', 'application/pdf', 'not a PDF'],
  ['test.pdf', 'application/pdf', ''],
])('refuses filename, MIME or content mismatch for %s (%s)', async (name, type, content) => {
  await expectResponse(await post(form(true, new File([content], name, { type }))), 400);
  expect(mocks.body).not.toHaveBeenCalled();
});

function pdf(size: number) {
  return new File(['%PDF-', new Uint8Array(size - 5)], 'size.pdf', { type: 'application/pdf' });
}

it('accepts exactly 4 MiB and localizes the next file byte from the form', async () => {
  await expectResponse(await post(form(true, pdf(FILE_LIMIT))), 200);
  const over = await post(form(false, pdf(FILE_LIMIT + 1)));
  await expectResponse(over, 413);
  expect(await over.json()).toEqual({ error: expect.stringMatching(/^Skedari .*4 MB/u) });
  expect(mocks.body).toHaveBeenCalledTimes(1);
  expect(mocks.values.mock.calls[0][0].metadata.code).toBe('PAYLOAD_TOO_LARGE');
});

it('keeps the file limit authoritative with an understated length inside the envelope', async () => {
  const req = request({
    body: form(true, pdf(FILE_LIMIT + 1)),
    search: SEARCH,
    headers: { 'Content-Type': '', 'Content-Length': '1' },
  });
  await expectResponse(await POST(req, {}), 413);
  expect(mocks.body).not.toHaveBeenCalled();
});

it('accepts the exact envelope with quoted boundary and accurate or absent length', async () => {
  const encoded = new Response(form(true, pdf(FILE_LIMIT)));
  const bytes = Buffer.from(await encoded.arrayBuffer());
  const boundary = encoded.headers.get('content-type')!.split('boundary=')[1];
  const end = bytes.indexOf('\r\n');
  const body = Buffer.concat([
    bytes.subarray(0, end),
    Buffer.from('\r\nX-Pad: ' + 'a'.repeat(ENVELOPE_LIMIT - bytes.length - 9)),
    bytes.subarray(end),
  ]);
  expect(body).toHaveLength(ENVELOPE_LIMIT);
  for (const length of ['', String(ENVELOPE_LIMIT)]) {
    const headers = {
      'Content-Type': 'multipart/form-data; boundary="' + boundary + '"',
      'Content-Length': length,
    };
    await expectResponse(await POST(request({ body, headers, search: SEARCH }), {}), 200);
  }
});

it.each(['', '1'])('cancels on the first excess envelope byte with length "%s"', async length => {
  const cancel = vi.fn();
  let reads = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        reads++;
        if (reads > 2) throw new Error('over-read');
        controller.enqueue(new Uint8Array(reads === 1 ? ENVELOPE_LIMIT : 1));
      },
      cancel,
    },
    { highWaterMark: 0 }
  );
  const headers = {
    'Content-Type': 'multipart/form-data; boundary=A',
    'Content-Length': length,
    'Accept-Language': 'de-DE',
  };
  const response = await POST(request({ body, search: SEARCH, headers }), {});
  await expectResponse(response, 413);
  expect(await response.json()).toEqual({ error: expect.stringMatching(/^Diese Datei .*4 MB/u) });
  expect(cancel).toHaveBeenCalledOnce();
  expect(reads).toBe(2);
  expect(mocks.body).not.toHaveBeenCalled();
});

it.each([
  [String(ENVELOPE_LIMIT + 1), 413],
  ['1e9', 400],
  ['1, 1', 400],
  ['-1', 400],
] as const)('refuses declared length %s without reading', async (length, status) => {
  const { pull, response } = unread(SEARCH, { 'Content-Length': length });
  await expectResponse(await response, status);
  expect(pull).not.toHaveBeenCalled();
  expect(mocks.body).not.toHaveBeenCalled();
});

it.each([
  '',
  'application/json',
  'multipart/form-data',
  'multipart/form-data; boundary=""',
  'multipart/form-data; boundary=a; boundary=b',
  'multipart/form-data; boundary=a b',
  'multipart/form-data; boundary=' + 'x'.repeat(71),
  'multipart/form-data; boundary=a, text/plain',
])('refuses invalid media or boundary %s before consumption', async contentType => {
  const { pull, response } = unread(SEARCH, { 'Content-Type': contentType });
  await expectResponse(await response, 415, 'UNSUPPORTED_MEDIA_TYPE');
  expect(pull).not.toHaveBeenCalled();
  expect(mocks.values.mock.calls[0][0].metadata.code).toBe('UNSUPPORTED_MEDIA_TYPE');
});

it('refuses broken framing and mismatched declared sizes within the ceiling', async () => {
  const headers = { 'Content-Type': 'multipart/form-data; boundary=abc' };
  await expectResponse(await POST(request({ body: 'broken', headers, search: SEARCH }), {}), 400);
  for (const length of ['1', '4096']) {
    const req = request({
      body: form(),
      search: SEARCH,
      headers: { 'Content-Type': '', 'Content-Length': length },
    });
    await expectResponse(await POST(req, {}), 400);
  }
  expect(mocks.body).not.toHaveBeenCalled();
});

it('keeps files and multipart limits out of JSON definitions', () => {
  const json = {
    name: 'test.json',
    method: 'POST',
    basis: { kind: 'self' },
    subject: { type: 'self' },
    handler: mocks.body,
  } as const;
  expect(() => defineRoute({ ...json, body: z.strictObject({ file: z.file() }) })).toThrow(
    ActionDefinitionError
  );
  expect(() => defineRoute({ ...json, maxBodyBytes: 1_048_576 })).not.toThrow();
  expect(() => defineRoute({ ...json, maxBodyBytes: 1_048_577 })).toThrow(ActionDefinitionError);
});
