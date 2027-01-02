import { readFileSync, writeFileSync } from 'node:fs';

export const alias = 'staging.interdomestik.com';
const projectId = 'prj_ordinary';
const teamId = 'team_ordinary';
export const hosts = Object.fromEntries(
  ['a', 'b', 'c'].map(id => [id, `interdomestik-web-${id}-ecohub.vercel.app`])
);
const commit = id => id.repeat(40);
const idForHost = host => Object.keys(hosts).find(id => hosts[id] === host);
const providerState = new URL('./provider.json', import.meta.url);
const preimage = new URL('./preimage.json', import.meta.url);
const fixtureEnabled = process.env.TEST_PROVIDER_STATE === '1';

function assignFixtureAlias(state, url, init) {
  const id = idForHost(url.pathname.split('/')[3]);
  if (!id || JSON.parse(init.body).alias !== alias) throw new Error('invalid fixture POST');
  const receipt = JSON.parse(readFileSync(preimage, 'utf8'));
  state.writes.push({ id, movement: receipt.movement ?? null });
  if (state.driftOnRetry && state.writes.length === 1) {
    state.live = 'c';
    writeFileSync(providerState, JSON.stringify(state));
    return new Response('deployment not READY', { status: 400 });
  }
  state.live = id;
  writeFileSync(providerState, JSON.stringify(state));
  if (state.lostReply && state.writes.length === 1) throw new Error('POST response lost');
  return Response.json({});
}

if (fixtureEnabled && process.argv[2] === '--fixture-health') {
  const state = JSON.parse(readFileSync(providerState, 'utf8'));
  const { hostname } = new URL(process.argv[3]);
  const id = hostname === alias ? state.live : idForHost(hostname);
  if (!id) throw new Error('unexpected fixture health request');
  const body = { status: 'healthy', build: { commitSha: commit(id) } };
  process.stdout.write(`${JSON.stringify(body)}\n__INTERDOMESTIK_HEALTH_STATUS__:200`);
} else if (fixtureEnabled) {
  globalThis.fetch = (request, init) => {
    const url = new URL(request);
    const state = JSON.parse(readFileSync(providerState, 'utf8'));
    if (
      url.hostname === 'api.vercel.com' &&
      init.headers?.authorization !== `Bearer ${process.env.VERCEL_TOKEN}`
    ) {
      throw new Error('provider request did not use the runner token');
    }
    if (url.hostname === 'api.vercel.com' && init.method === 'POST') {
      return assignFixtureAlias(state, url, init);
    }
    if (url.hostname === 'api.vercel.com' && url.searchParams.get('teamId') === teamId) {
      if (url.pathname === `/v4/aliases/${alias}`) {
        if (state.lookupFails) return new Response('unavailable', { status: 503 });
        return Response.json({ alias, deploymentId: `dpl_${state.live}`, projectId });
      }
      const id = url.pathname.split('dpl_')[1];
      if (hosts[id]) return Response.json({ id: `dpl_${id}`, projectId, teamId, url: hosts[id] });
    }
    const id = idForHost(url.hostname);
    if (id && url.pathname === '/.well-known/interdomestik-release-attestation.json') {
      return Response.json({
        environment: 'staging',
        commitSha: commit(id),
        sourceImageDigest: `sha256:${'1'.repeat(64)}`,
        vercelOutputDigest: `sha256:${'2'.repeat(64)}`,
      });
    }
    throw new Error(`unexpected fixture request ${url}`);
  };
}
