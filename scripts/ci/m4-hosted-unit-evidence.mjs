import { stripVTControlCharacters } from 'node:util';

const coverageCommand = '##[group]Run pnpm coverage:gate';
const timestampLine = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) (.*)$/u;
const packageLine = /^(packages\/domain-[a-z\d-]+) test:unit:(?: (.*))?$/u;
const workspaceScope = /^Scope: (?:[1-9]\d* of [1-9]\d*|all [1-9]\d*) workspace projects$/u;
const runBanner =
  /^RUN\s+v\d+\.\d+\.\d+\s+\/home\/runner\/work\/interdomestik\/interdomestik\/(apps\/web|packages\/(?:shared-auth|domain-[a-z\d-]+))$/u;
const resultRow = /^[✓↓×❯] +(src\/\S+\.test\.tsx?) +\((.+)\)/u;
const positiveCases = /^✓ +src\/\S+\.test\.tsx? +\(([1-9]\d{0,6}) tests?\) \d+ms$/u;
const ambientRuntime =
  /\b(?:process|globalThis|global|window|self|navigator|Deno|Bun|Reflect|Function|require|eval|console|constructor|__proto__|fetch|dotenv|env|child_process)\b/u;
const dynamicRuntime = /import\s*[.(]|\.\s*(?:skip|skipIf|runIf|todo|only)\b|\\[ux][\da-fA-F{]/u;
const directBuiltin = /node:(?:os|process|vm|module|worker_threads|fs)\b/u;
const ambientModule =
  /["'](?:node:)?(?:os|fs|process|vm|module|worker_threads|child_process|inspector|cluster)(?:\/[^"']*)?["']/u;

function requireCoverage(condition, reason) {
  if (!condition) throw new Error(`Coverage Gate ${reason}`);
}

function parsedCoverageRange(step) {
  const start = Date.parse(step?.started_at);
  const stop = Date.parse(step?.completed_at);
  requireCoverage(
    step?.name === 'Coverage Gate' &&
      step.status === 'completed' &&
      step.conclusion === 'success' &&
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(stop) &&
      stop >= start,
    'successful step and timestamps unavailable'
  );
  // The Jobs API timestamps are rounded to seconds, while the log has fractional seconds.
  return { start, stopExclusive: stop + 1000 };
}

function coverageMessages(step, log) {
  const { start, stopExclusive } = parsedCoverageRange(step);
  requireCoverage(typeof log === 'string' && log.length > 0, 'job log unavailable');
  const messages = [];
  let section = 'before';
  for (const row of log.split(/\r?\n/u)) {
    const line = timestampLine.exec(row);
    if (!line) continue;
    const at = Date.parse(line[1]);
    requireCoverage(
      Number.isFinite(at) && new Date(at).toISOString().slice(0, 19) === line[1].slice(0, 19),
      'job log has an invalid timestamp'
    );
    if (at < start || at >= stopExclusive) continue;
    const message = stripVTControlCharacters(line[2]).trim();
    if (message === coverageCommand) {
      requireCoverage(section === 'before', 'duplicate command section');
      section = 'coverage';
    } else if (section === 'coverage' && message.startsWith('##[group]Run ')) {
      section = 'after';
    } else if (section === 'coverage') {
      messages.push(message);
    }
  }
  requireCoverage(section !== 'before' && messages.length > 0, 'command section unavailable');
  return messages;
}

function outputLine(line, state) {
  const packageOutput = state.workspaceStarted ? packageLine.exec(line) : null;
  if (!packageOutput) return { stream: 'serial', message: line, project: state.serialProject };
  const [, stream, message] = packageOutput;
  return {
    stream,
    message: (message ?? '').trim(),
    project: state.domainRuns.has(stream) ? stream : undefined,
  };
}

function recordLaunch(line, state) {
  if (!workspaceScope.test(line)) return false;
  requireCoverage(!state.workspaceStarted, 'duplicate pnpm workspace scope');
  state.workspaceStarted = true;
  state.serialProject = undefined;
  return true;
}

function recordResult({ stream, message, project }, selected, state) {
  const matchedPath = resultRow.exec(message)?.[1];
  const path = project && matchedPath ? `${project}/${matchedPath}` : null;
  if (state.ambiguousStreams.has(stream)) {
    requireCoverage(!selected.has(path), `result after ambiguous Vitest test output for ${path}`);
    return;
  }
  const runner = runBanner.exec(message);
  if (runner) {
    recordProject(runner[1], stream, state);
    return;
  }
  if (project && /^(?:stdout|stderr) \| /u.test(message)) {
    state.ambiguousStreams.add(stream);
    return;
  }
  if (!path || !selected.has(path)) return;
  requireCoverage(!state.discovered.has(path), `ambiguous result for ${path}`);
  const count = positiveCases.exec(message)?.[1];
  requireCoverage(Boolean(count), `did not prove all cases ran for ${path}`);
  state.discovered.set(path, Number(count));
}

function recordProject(project, stream, state) {
  if (stream === project) state.domainRuns.add(stream);
  if (!state.workspaceStarted && !project.startsWith('packages/domain-'))
    state.serialProject = project;
}

function matchingResults(messages, selected) {
  const state = {
    discovered: new Map(),
    domainRuns: new Set(),
    ambiguousStreams: new Set(),
    serialProject: undefined,
    workspaceStarted: false,
  };
  for (const line of messages) {
    if (!recordLaunch(line, state)) recordResult(outputLine(line, state), selected, state);
  }
  return state.discovered;
}

export function proveHostedUnitFiles(files, step, log, readBlob) {
  const selected = new Set();
  for (const { path, blob } of files) {
    requireCoverage(!selected.has(path), `duplicate candidate ${path}`);
    selected.add(path);
    const source = readBlob(blob);
    requireCoverage(
      typeof source === 'string' &&
        source.trim() !== '' &&
        !source.includes('\uFFFD') &&
        !ambientRuntime.test(source) &&
        !dynamicRuntime.test(source) &&
        !directBuiltin.test(source) &&
        !ambientModule.test(source),
      `cannot establish an environment-independent test body for ${path}`
    );
  }
  const discovered = matchingResults(coverageMessages(step, log), selected);
  return files.map(file => {
    const tests = discovered.get(file.path);
    requireCoverage(tests > 0, `did not prove a test run for ${file.path}`);
    return { ...file, tests };
  });
}
