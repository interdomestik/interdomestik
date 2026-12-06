import type { TestProject } from 'vitest/node';
import { openScratchFixture } from '../../../../database/test/pg16/scratch-database';
import {
  type PeriodsTemplate,
  withPeriodsTemplate,
} from '../../../../database/test/wp07-membership-periods.fixture';

declare module 'vitest' {
  export interface ProvidedContext {
    priorPaidCommandTemplate: PeriodsTemplate;
  }
}

export default async function setup(project: TestProject) {
  const template = await openScratchFixture<PeriodsTemplate>(withPeriodsTemplate);
  project.provide('priorPaidCommandTemplate', template.fixture);
  return template.dispose;
}
