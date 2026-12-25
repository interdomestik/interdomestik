import { beforeEach, describe, expect, it } from 'vitest';
import { returnFocus } from './focus-after-removal';

const byId = (id: string) => document.getElementById(id)!;
const settled = () => new Promise(resolve => setTimeout(resolve, 0));

describe('focus after a decision', () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<h1>Frame</h1><main><h1 id="title">Payments</h1><div id="row"><button id="open">Approve</button></div><button id="other">Next</button></main>';
  });

  it('returns to the control, and to the page title once its row is removed', async () => {
    returnFocus(byId('open'));
    expect(byId('open')).toHaveFocus();
    byId('row').remove();
    await settled();
    expect(byId('title')).toHaveFocus();
  });

  it('goes to the page title when the row is already gone', () => {
    const open = byId('open');
    byId('row').remove();
    returnFocus(open);
    expect(byId('title')).toHaveFocus();
  });

  it('leaves the focus alone when the person has moved on', async () => {
    returnFocus(byId('open'));
    byId('other').focus();
    byId('row').remove();
    await settled();
    expect(byId('other')).toHaveFocus();
    byId('other').blur();
    byId('other').remove();
    await settled();
    expect(document.body).toHaveFocus();
  });

  it('uses the main region on a page without a title', async () => {
    byId('title').remove();
    returnFocus(byId('open'));
    byId('row').remove();
    await settled();
    expect(document.querySelector('main')).toHaveFocus();
  });
});
