// Test-only Playwright reporter: prints each resolved project's name, baseURL and extra headers
// as one JSON line, so scripts/ci/e2e-door-config.test.mjs can check every lane's target.
export default class DoorConfigReporter {
  onBegin(config) {
    const projects = config.projects.map(project => ({
      name: project.name,
      baseURL: project.use?.baseURL ?? null,
      extraHTTPHeaders: project.use?.extraHTTPHeaders ?? {},
    }));
    process.stdout.write(`DOOR_CONFIG_PROJECTS ${JSON.stringify(projects)}\n`);
  }

  printsToStdio() {
    return true;
  }
}
