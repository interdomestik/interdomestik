import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readRepoFile = relativePath => fs.readFileSync(path.join(rootDir, relativePath), 'utf8');

test('local CI parity runner mirrors required PR gate surfaces in Docker', () => {
  const compose = readRepoFile('docker-compose.yml');
  const parityScript = readRepoFile('scripts/ci-local-parity.sh');
  const packageJson = JSON.parse(readRepoFile('package.json'));
  const dockerfile = readRepoFile('docker/Dockerfile.ci-parity');
  const sonarScan = readRepoFile('scripts/sonar-scan.mjs');

  assert.equal(packageJson.scripts['ci:local:quick'], 'bash scripts/ci-local-lowdisk.sh quick');
  assert.equal(packageJson.scripts['ci:local:pr'], 'bash scripts/ci-local-lowdisk.sh pr');
  assert.equal(packageJson.scripts['ci:local:full'], 'bash scripts/ci-local-lowdisk.sh full');
  assert.equal(
    packageJson.scripts['ci:local:sonar'],
    'node scripts/run-with-dotenv.mjs bash scripts/ci-local-parity.sh sonar'
  );
  assert.equal(
    packageJson.scripts['ci:local:sonar:pr'],
    'node scripts/run-with-dotenv.mjs bash scripts/ci-local-parity.sh sonar-pr'
  );
  assert.equal(
    packageJson.scripts['ci:local:ready'],
    'node scripts/run-with-dotenv.mjs bash scripts/ci-local-parity.sh ready'
  );
  assert.equal(packageJson.scripts['ci:local:clean'], 'bash scripts/ci-local-parity.sh clean');

  assert.match(dockerfile, /FROM node:24-bookworm/);
  assert.match(dockerfile, /ARG GITLEAKS_VERSION=8\.30\.0/);
  assert.match(dockerfile, /gitleaks_\$\{GITLEAKS_VERSION\}_linux_x64\.tar\.gz/);
  assert.match(dockerfile, /install \/tmp\/gitleaks \/usr\/local\/bin\/gitleaks/);
  assert.match(dockerfile, /corepack prepare pnpm@10\.28\.2 --activate/);
  assert.match(dockerfile, /playwright@1\.60\.0 -- install-deps chromium/);
  assert.match(dockerfile, /postgresql-client/);
  assert.match(dockerfile, /ripgrep/);
  assert.match(dockerfile, /unzip/);
  assert.match(dockerfile, /\/home\/node\/\.sonar/);

  assert.match(
    compose,
    /ci-postgres:[\s\S]*image: docker\.io\/library\/postgres:17\.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7/
  );
  assert.match(compose, /ci-parity:[\s\S]*dockerfile: docker\/Dockerfile\.ci-parity/);
  assert.match(compose, /ci_local_pnpm_store:\s*\/pnpm-store/);
  assert.match(compose, /ci_local_root_node_modules:\s*\/workspace\/node_modules/);
  assert.match(compose, /ci_local_web_node_modules:\s*\/workspace\/apps\/web\/node_modules/);
  assert.match(compose, /ci_local_playwright_cache:\s*\/home\/node\/\.cache\/ms-playwright/);
  assert.match(compose, /ci_local_turbo_cache:\s*\/home\/node\/\.cache\/turbo/);
  assert.match(compose, /ci_local_sonar_cache:\s*\/home\/node\/\.sonar/);
  assert.match(
    compose,
    /\$\{CI_LOCAL_GIT_DIR:-\.git\}:\$\{CI_LOCAL_GIT_DIR:-\/workspace\/\.git\}:ro/
  );
  assert.match(
    compose,
    /\$\{CI_LOCAL_GIT_COMMON_DIR:-\.git\}:\$\{CI_LOCAL_GIT_COMMON_DIR:-\/workspace\/\.git\}:ro/
  );
  assert.match(
    compose,
    /DATABASE_URL: postgresql:\/\/postgres:postgres@ci-postgres:5432\/interdomestik_test/
  );
  assert.match(compose, /QA_MCP_CONTRACT_TIMEOUT_MS: '30000'/);
  assert.match(compose, /CI_LOCAL_PR_NUMBER: \$\{CI_LOCAL_PR_NUMBER:-\}/);
  assert.match(compose, /CI_LOCAL_BASE_REF: \$\{CI_LOCAL_BASE_REF:-origin\/main\}/);
  assert.match(compose, /CI_LOCAL_BASE_SHA: \$\{CI_LOCAL_BASE_SHA:-\}/);
  assert.match(compose, /CI_LOCAL_HEAD_SHA: \$\{CI_LOCAL_HEAD_SHA:-\}/);
  assert.match(compose, /TURBO_CACHE_DIR: \/home\/node\/\.cache\/turbo/);
  assert.match(compose, /SONAR_HOST_URL: \$\{SONAR_HOST_URL:-http:\/\/sonarqube:9000\}/);
  assert.match(compose, /SONAR_PROJECT_KEY: \$\{SONAR_PROJECT_KEY:-interdomestik\}/);
  assert.match(compose, /SONAR_TOKEN: \$\{SONAR_TOKEN:-\}/);
  assert.match(compose, /SONAR_SCANNER_FORCE_NATIVE: \$\{SONAR_SCANNER_FORCE_NATIVE:-true\}/);
  assert.match(compose, /SONAR_USER_HOME: \/home\/node\/\.sonar/);

  assert.match(parityScript, /pnpm test:ci:contracts/);
  assert.match(parityScript, /detect_pull_request_context\(\)/);
  assert.match(
    parityScript,
    /export CI_LOCAL_PR_NUMBER="\$\{CI_LOCAL_PR_NUMBER:-\$\{SONAR_PULLREQUEST_KEY\}\}"/
  );
  assert.match(parityScript, /SONAR_PULLREQUEST_KEY="\$\{CI_LOCAL_PR_NUMBER\}"/);
  assert.match(parityScript, /MODE.*sonar-pr[\s\S]*SONAR_PULLREQUEST_KEY/);
  assert.match(parityScript, /export_default_git_context\(\)/);
  assert.match(parityScript, /run_host_pr_finalizer_if_available\(\)/);
  assert.match(parityScript, /PR_FINALIZER_SKIP_CHECK_POLLING=false/);
  assert.match(parityScript, /run_validation_surface_check\(\)/);
  assert.match(parityScript, /validation-surface-policy\.mjs --event-name pull_request/);
  assert.match(parityScript, /git rev-parse --git-dir/);
  assert.doesNotMatch(parityScript, /export GIT_DIR/);
  assert.match(parityScript, /node scripts\/ci\/reviewer-preflight\.mjs/);
  assert.match(parityScript, /pnpm repo:size:check/);
  assert.match(parityScript, /pnpm exec commitlint --from/);
  assert.match(parityScript, /gitleaks git --redact --log-opts/);
  assert.match(parityScript, /run_github_edge_checks\(\)/);
  assert.match(parityScript, /pnpm check:e2e-contracts:base/);
  assert.match(parityScript, /pnpm lint:production-warnings/);
  assert.match(parityScript, /pnpm db:migrations:check-journal/);
  assert.match(parityScript, /pnpm check:e2e-quarantine-budget/);
  assert.match(parityScript, /pnpm -w lint/);
  assert.match(parityScript, /pnpm -w type-check/);
  assert.match(parityScript, /pnpm coverage:gate/);
  assert.match(parityScript, /pnpm db:migrate && pnpm db:rls:test:required/);
  assert.match(parityScript, /pnpm e2e:gate:pr/);
  assert.match(parityScript, /pnpm -s release:gate:p0:raw --baseUrl http:\/\/127\.0\.0\.1:3000/);
  assert.match(parityScript, /pnpm security:guard/);
  assert.match(parityScript, /pnpm audit --prod --audit-level=high --json/);
  assert.match(parityScript, /\| node scripts\/pnpm-audit-gate\.mjs/);
  assert.match(parityScript, /pnpm e2e:gate/);
  assert.match(parityScript, /ensure_sonar_server_ready\(\)/);
  assert.match(parityScript, /api\/system\/status/);
  assert.match(parityScript, /pnpm sonar:start/);
  assert.match(parityScript, /run_sonar_checks\(\)/);
  assert.match(parityScript, /pnpm sonar:gate/);
  assert.match(parityScript, /run_optional_sonar_pr_checks\(\)/);
  assert.match(parityScript, /Skipping Sonar PR parity because SONAR_TOKEN is not set/);
  assert.match(parityScript, /SONAR_RUN_COVERAGE.*true/);
  assert.match(parityScript, /SONAR_SCANNER_FORCE_NATIVE/);
  assert.match(parityScript, /NEXT_PUBLIC_BILLING_TEST_MODE=0/);

  assert.match(sonarScan, /SONAR_SCANNER_FORCE_NATIVE/);
  assert.match(sonarScan, /shouldUseNativeScanner/);
  assert.match(sonarScan, /resolveSonarStatusTarget\(\{ sonarHostUrl, forceNative \}\)/);
  assert.match(sonarScan, /if \(forceNative\) \{\s*process\.exit\(nativeStatus \|\| 1\);/);
});
