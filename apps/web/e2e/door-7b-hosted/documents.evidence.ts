import { actorNames, decision, resources } from './catalogue';
import { checkDocument } from './documents';
import { test } from './hosted.fixture';
import { hosted } from './hosted-origin';

for (const actor of actorNames) {
  test(`documents ${actor}`, async ({ journey }) => {
    const { documents } = hosted().plan;
    await journey(actor, page =>
      resources.reduce<Promise<void>>(async (previous, key) => {
        await previous;
        await checkDocument(page, documents[key], decision(actor, key), key);
      }, Promise.resolve())
    );
  });
}
