// NOT PROVED HERE: typed S06 continuation, S04 request and eligibility, revision, or RPT-16.
// MK's country entry cannot submit a neutral-host saved draft. The rest of MK uses a fixture case.
import { test } from '@playwright/test';
import { withArta } from './arta-case.fixture';
import { assignAndReviewPhotos, finishMessageWalk } from './arta-office.fixture';
import { walkEvidenceRequests } from './arta-requests.fixture';
import { walkHelpNow } from './arta-start.fixture';

test.use({ trace: 'off' });

test('Arta walks from Help Now to evidence, requests and a case message', async ({
  browser,
}, info) => {
  // One case per market, one worker per walk. Allow two minutes including fixture cleanup.
  test.setTimeout(120_000);
  await withArta(browser, info, async arta => {
    const claim = await test.step('S06: leave anonymously, then take the member entry', () =>
      walkHelpNow(arta));
    await test.step('S01: assign the case, open three photos and reread the internal note', () =>
      assignAndReviewPhotos(arta, claim));
    await test.step('S02: read the reply and separately upload, acknowledge and fulfill', () =>
      walkEvidenceRequests(arta, claim));
    await test.step('S04: reread the case message, its read time and the open case', () =>
      finishMessageWalk(arta, claim));
  });
});
