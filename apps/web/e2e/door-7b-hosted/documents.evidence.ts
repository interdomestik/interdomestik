import { actorNames, decision, resources } from './catalogue';
import { checkDocument } from './documents';
import { test } from './hosted.fixture';
import { hosted } from './hosted-origin';

for (const actor of actorNames) {
  test(`documents ${actor}`, async ({ journey }) => {
    const { documents } = hosted().plan;
    await journey(actor, async page => {
      for (const key of resources) {
        await checkDocument(page, documents[key], decision(actor, key), key);
      }
    });
  });
}
