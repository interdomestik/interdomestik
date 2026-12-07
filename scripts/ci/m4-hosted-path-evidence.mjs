import { needsFullForPaths } from './m4-hosted-jobs.mjs';

const RAW_HEADER =
  /^:(000000|100644|100755|120000|160000) (000000|100644|100755|120000|160000) ([0-9a-f]{40}) ([0-9a-f]{40}) ([ADMT]|[CR](?:0[0-9]{2}|100))$/u;
const ZERO = '0'.repeat(40);
const regularUnitPath =
  /^(?:apps\/web|packages\/(?:domain-[a-z\d-]+|shared-auth))\/src\/(?:[^/]+\/)*[^/]+\.test\.tsx?$/u;
const fixtureDirectory = /(?:^|\/)(?:fixtures?|__fixtures__|test-helpers?)\//iu;
const fixtureName = /(?:^|[.-])fixtures?(?:[.-]|$)/iu;
const otherTestLane = /(?:^|[./-])(?:integration|rls|e2e|smoke|browser)(?:[./-]|$)/iu;

function tokensOf(raw) {
  if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.at(-1) !== 0) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
    return text.slice(0, -1).split('\0');
  } catch {
    return null;
  }
}

function validPath(path) {
  return (
    typeof path === 'string' &&
    !/[\p{Cc}\\]/u.test(path) &&
    path.split('/').every(part => part !== '' && part !== '.' && part !== '..')
  );
}

function validRecord(status, beforeMode, afterMode, beforeOid, afterOid) {
  const beforeExists = beforeMode !== '000000';
  const afterExists = afterMode !== '000000';
  if (beforeExists === (beforeOid === ZERO) || afterExists === (afterOid === ZERO)) return false;
  if (status === 'A') return !beforeExists && afterExists;
  if (status === 'D') return beforeExists && !afterExists;
  if (!beforeExists || !afterExists) return false;
  if (status === 'T') return beforeMode !== afterMode;
  if (status === 'M') return beforeMode !== afterMode || beforeOid !== afterOid;
  return true;
}

function* records(tokens) {
  const seen = new Set();
  for (let index = 0; index < tokens.length;) {
    const match = RAW_HEADER.exec(tokens[index++]);
    if (!match) throw new Error('invalid raw Git diff header');
    const [, beforeMode, afterMode, beforeOid, afterOid, code] = match;
    const status = code[0];
    const beforePath = tokens[index++];
    const paired = status === 'C' || status === 'R';
    const afterPath = paired ? tokens[index++] : beforePath;
    if (
      !validPath(beforePath) ||
      !validPath(afterPath) ||
      (paired && beforePath === afterPath) ||
      !validRecord(status, beforeMode, afterMode, beforeOid, afterOid) ||
      seen.has(afterPath)
    ) {
      throw new Error('invalid raw Git diff record');
    }
    seen.add(afterPath);
    yield { status, beforeMode, afterMode, beforePath, afterPath, afterOid };
  }
}

function isProtected(file) {
  return (
    needsFullForPaths([file]) ||
    fixtureDirectory.test(file) ||
    fixtureName.test(file.split('/').at(-1))
  );
}

function isNewUnitTest({ status, afterMode, afterPath }) {
  return (
    status === 'A' &&
    afterMode === '100644' &&
    regularUnitPath.test(afterPath) &&
    !otherTestLane.test(afterPath) &&
    !isProtected(afterPath.replace(/\.test(?=\.tsx?$)/u, ''))
  );
}

// Missing or divergent evidence selects the normal full gate.
export function addedUnitCandidates(headDiff, testedDiff) {
  const tokens = tokensOf(headDiff);
  if (!tokens || !Buffer.isBuffer(testedDiff) || !headDiff.equals(testedDiff)) return null;
  const unitTests = [];
  try {
    for (const record of records(tokens)) {
      const { status, beforeMode, afterMode, beforePath, afterPath, afterOid } = record;
      if (isNewUnitTest(record)) {
        unitTests.push({ path: afterPath, blob: afterOid });
        continue;
      }
      if (
        status === 'T' ||
        (status === 'M' && beforeMode !== afterMode) ||
        isProtected(beforePath) ||
        isProtected(afterPath)
      ) {
        return null;
      }
    }
  } catch {
    return null;
  }
  return unitTests;
}
