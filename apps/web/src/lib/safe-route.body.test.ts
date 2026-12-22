// @vitest-environment node
import { expect, it, vi } from 'vitest';

import {
  BODY_CAP,
  CLAIM,
  expectResponse,
  jsonRequest,
  mocks,
  request,
} from './__fixtures__/safe-route/test-support';
import { POST as bodyPost } from './__fixtures__/safe-route/body.fixture';
import { POST as queryPost } from './__fixtures__/safe-route/query.fixture';
import { POST } from './__fixtures__/safe-route/role.fixture';
import { POST as selfPost } from './__fixtures__/safe-route/self.fixture';
import { readBytes } from './safe-route.input';

it.each([{}, { params: undefined }, { params: Promise.resolve({}) }])(
  'accepts a strict body-only POST with context %j',
  async context => {
    const response = await bodyPost(jsonRequest(), context);
    await expectResponse(response, 200);
    expect(await response.json()).toEqual({ success: true, data: 'body' });
    expect(mocks.body).toHaveBeenCalledTimes(1);
    expect(mocks.body.mock.calls[0][0]).toEqual({ params: {}, query: {}, body: { note: 'x' } });
  }
);

it('rejects an undeclared other-user id on a self route', async () => {
  const response = await selfPost(request({ body: '{"note":"x","userId":"other"}' }), {});
  await expectResponse(response, 400, 'VALIDATION_ERROR');
  expect(mocks.self).toHaveBeenCalledTimes(0);
});

it('preserves validation issue paths from the composed guard', async () => {
  const response = await POST(request({ body: '{"note":""}' }), CLAIM);
  await expectResponse(response, 400);
  expect(await response.json()).toEqual({
    success: false,
    code: 'VALIDATION_ERROR',
    error: 'Invalid input',
    issues: { 'body.note': 'too_small' },
  });
  expect(mocks.role).toHaveBeenCalledTimes(0);
});

it('copies one-byte chunks into a single growing buffer up to the exact cap', async () => {
  const cap = 10_000;
  // Reuse the source byte so retaining chunks until EOF would lose earlier values.
  const byte = new Uint8Array(1);
  let offset = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        byte[0] = offset++;
        controller.enqueue(byte);
        if (offset === cap) controller.close();
      },
    },
    { highWaterMark: 0 }
  );
  const alloc = vi.spyOn(Buffer, 'alloc');
  const concat = vi.spyOn(Buffer, 'concat');

  const bytes = await readBytes(body, cap);

  expect(bytes).toHaveLength(cap);
  expect(bytes?.every((value, index) => value === index % 256)).toBe(true);
  expect(alloc.mock.calls.map(([size]) => size)).toEqual([4096, 8192, cap]);
  expect(bytes?.buffer).toBe(alloc.mock.results.at(-1)?.value.buffer);
  expect(concat).not.toHaveBeenCalled();
});

it('decodes split JSON without allocating the default 64 KiB cap', async () => {
  const bytes = new TextEncoder().encode('{"note":"ë"}');
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 10));
      controller.enqueue(bytes.subarray(10));
      controller.close();
    },
  });
  const input = request({ body });
  const alloc = vi.spyOn(Buffer, 'alloc');
  const concat = vi.spyOn(Buffer, 'concat');

  await expectResponse(await selfPost(input, {}), 200);
  expect(mocks.self.mock.calls[0][0]).toMatchObject({ body: { note: 'ë' } });
  expect(alloc).toHaveBeenCalled();
  expect(Math.max(...alloc.mock.calls.map(([size]) => size))).toBeLessThan(65_536);
  expect(concat).not.toHaveBeenCalled();
});

it('reads a valid JSON body at exactly the byte cap and ignores media-type parameters', async () => {
  const body = '{"note":"x"}';
  expect(Buffer.byteLength(body)).toBe(BODY_CAP);

  await expectResponse(
    await bodyPost(
      request({ body, headers: { 'Content-Type': 'application/json; charset=utf-8' } }),
      {}
    ),
    200
  );
  expect(mocks.body).toHaveBeenCalledTimes(1);
});

it.each([{}, { 'Content-Length': '1' }])(
  'cancels at cap + 1 and releases the reader with headers %j',
  async headers => {
    const encode = new TextEncoder();
    const beyondCap = vi.fn(() => {
      throw new Error('read beyond capped chunk');
    });
    const cancel = vi.fn();
    let read = 0;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          read += 1;
          if (read === 1) controller.enqueue(encode.encode('{"note":"x"}'));
          else if (read === 2) controller.enqueue(encode.encode(' '));
          else beyondCap();
        },
        cancel,
      },
      { highWaterMark: 0 }
    );

    const response = await bodyPost(
      request({ body, headers: new Headers(Object.entries(headers)) }),
      {}
    );

    await expectResponse(response, 400, 'VALIDATION_ERROR');
    expect(read).toBe(2);
    expect(beyondCap).toHaveBeenCalledTimes(0);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
    expect(mocks.body).toHaveBeenCalledTimes(0);
  }
);

const validJson = '{"note":"x"}';
const validJsonBytes = new TextEncoder().encode(validJson);
const invalidUtf8 = validJsonBytes.slice();
invalidUtf8[validJson.indexOf('x')] = 0xff;

it.each([
  ['invalid UTF-8', invalidUtf8, 'application/json'],
  ['malformed JSON', '{', 'application/json'],
  ['wrong media type', validJsonBytes, 'text/plain'],
  ['missing media type', validJsonBytes, ''],
  ['empty body', null, 'application/json'],
] as const)(
  'maps %s to validation with no classifier capture',
  async (_name, body, contentType) => {
    const response = await bodyPost(
      request({ body, headers: { 'Content-Type': contentType } }),
      {}
    );
    await expectResponse(response, 400, 'VALIDATION_ERROR');
    expect(mocks.capture).toHaveBeenCalledTimes(0);
    expect(mocks.body).toHaveBeenCalledTimes(0);
    expect(mocks.values).toHaveBeenCalledTimes(0);
  }
);

it('requires the body stream to be empty on a schema-less route', async () => {
  const search = '?caseId=CASE_A';
  await expectResponse(
    await queryPost(request({ search, body: '{}' }), {}),
    400,
    'VALIDATION_ERROR'
  );
  expect(mocks.query).toHaveBeenCalledTimes(0);
  await expectResponse(await queryPost(request({ search }), {}), 200);
  expect(mocks.query).toHaveBeenCalledTimes(1);
});
