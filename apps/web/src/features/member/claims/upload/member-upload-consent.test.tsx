import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { button, copy, fileField, mocks, open, page, pdf } from './member-upload.test-support';

const confirmed = () => mocks.confirm.mock.calls[0][0];
const NO_CONSENT = { aiExtractionConsentGranted: false, aiExtractionConsentLocale: 'sq' };

async function sendChosen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(button(copy.check));
  await user.click(button(copy.send));
  await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
}

// AI reading of documents is outside the pilot (DIRECTION.md): the form asks no consent for it.
describe('what the member decides about a document', () => {
  it('asks no consent, shows none in the check and sends the refusal', async () => {
    page();
    const user = userEvent.setup();
    await user.upload(fileField(), pdf());
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText(copy.kindLegal));
    await user.click(button(copy.check));
    const facts = screen.getByTestId('member-upload-facts');
    expect(facts).toHaveTextContent(copy.kindLegal);
    expect(facts).not.toHaveTextContent(/inteligjenc/i);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    expect(confirmed()).toMatchObject({ ...NO_CONSENT, category: 'legal' });
  });

  it('keeps file and kind on the way back from the check', async () => {
    page();
    const user = userEvent.setup();
    await user.upload(fileField(), pdf());
    await user.click(screen.getByLabelText(copy.kindLegal));
    await user.click(button(copy.check));
    await user.click(button(copy.title));
    expect(screen.getByTestId('member-upload-chosen')).toHaveTextContent('preventivi.pdf');
    expect(screen.getByLabelText(copy.kindLegal)).toBeChecked();
    await sendChosen(user);
    expect(confirmed()).toMatchObject({ ...NO_CONSENT, category: 'legal' });
  });
});

describe('files that the signed route must carry', () => {
  it('names an Office file without a type of its own', async () => {
    page();
    const user = userEvent.setup();
    await user.upload(fileField(), new File(['dummy'], 'evidence.docx', { type: '' }));
    await sendChosen(user);
    expect(confirmed()).toMatchObject({
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      originalName: 'evidence.docx',
    });
  });

  it('links a file above the body limit of the server to the request', async () => {
    page(open);
    const user = userEvent.setup();
    const file = pdf();
    Object.defineProperty(file, 'size', { value: 6 * 1024 * 1024 });
    await user.upload(fileField(), file);
    await sendChosen(user);
    expect(mocks.generate).toHaveBeenCalledWith(
      'claim-1',
      'preventivi.pdf',
      'application/pdf',
      file.size,
      'request-1',
      'application/pdf'
    );
    expect(confirmed()).toMatchObject({ informationRequestId: 'request-1' });
  });
});
