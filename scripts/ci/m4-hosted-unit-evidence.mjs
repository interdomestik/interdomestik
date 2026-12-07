import { stripVTControlCharacters } from 'node:util';

const coverageCommand = '##[group]Run pnpm coverage:gate';
const timestampLine = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) (.*)$/u;
const packageLine = /^(packages\/domain-[a-z\d-]+) test:unit:(?: (.*))?$/u;
const runBanner =
  /^RUN\s+v\d+\.\d+\.\d+\s+\/home\/runner\/work\/interdomestik\/interdomestik\/(apps\/web|packages\/(?:shared-auth|domain-[a-z\d-]+))$/u;
const resultRow = /^[✓↓×❯] +(src\/\S+\.test\.tsx?) +\((.+)\)/u;
const positiveCases = /^✓ +src\/\S+\.test\.tsx? +\(([1-9]\d{0,6}) tests?\) \d+ms$/u;
const ambientRuntime =
  /\b(?:process|globalThis|global|window|self|navigator|Deno|Bun|Reflect|Function|require|eval|console|constructor|__proto__|fetch|dotenv|env|child_process)\b/u;
const dynamicRuntime =
  /import\s*[.(]|\.\s*(?:skip|skipIf|runIf|todo|only)\b|node:(?:os|process|vm|module|worker_threads|fs)\b|\\(?:u|x)[\da-fA-F{]/u;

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

function matchingResults(messages, selected) {
  const discovered = new Map();
  const domainRuns = new Set();
  const outputProjects = new Set();
  let serialProject;
  for (const line of messages) {
    const packageOutput = packageLine.exec(line);
    const projectPrefix = packageOutput?.[1];
    const message = packageOutput ? (packageOutput[2] ?? '').trim() : line;
    const project = projectPrefix
      ? domainRuns.has(projectPrefix)
        ? projectPrefix
        : undefined
      : serialProject;
    const matchedPath = resultRow.exec(message)?.[1];
    const path = project && matchedPath ? `${project}/${matchedPath}` : null;
    if (outputProjects.has(project)) {
      requireCoverage(!selected.has(path), `result inside Vitest test output for ${path}`);
      if (!message) outputProjects.delete(project);
      continue;
    }
    const runner = runBanner.exec(message);
    if (runner) {
      const [, announcedProject] = runner;
      if (projectPrefix === announcedProject) domainRuns.add(announcedProject);
      if (!projectPrefix)
        serialProject = announcedProject.startsWith('packages/domain-')
          ? undefined
          : announcedProject;
      continue;
    }
    if (project && /^(?:stdout|stderr) \| /u.test(message)) {
      outputProjects.add(project);
      continue;
    }
    if (!path || !selected.has(path)) continue;
    requireCoverage(!discovered.has(path), `ambiguous result for ${path}`);
    const count = positiveCases.exec(message)?.[1];
    requireCoverage(Boolean(count), `did not prove all cases ran for ${path}`);
    discovered.set(path, Number(count));
  }
  return discovered;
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
