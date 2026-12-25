import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import claims from '@/messages/sq/claims.json';
import { button, copy, fileField, mocks, open, page, pdf } from './member-upload.test-support';

const consent = () => screen.getByLabelText(claims.claims.detail.evidenceUpload.aiConsent);
const confirmed = () => mocks.confirm.mock.calls[0][0];

async function sendChosen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(button(copy.check));
  await user.click(button(copy.send));
  await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
}

describe('what the member decides about a document', () => {
  it('is off until the member allows it, and is sent as shown in the check', async () => {
    page();
    const user = userEvent.setup();
    await user.upload(fileField(), pdf());
    expect(consent()).not.toBeChecked();
    await user.click(consent());
    await user.click(screen.getByLabelText(copy.kindLegal));
    await user.click(button(copy.check));
    const facts = screen.getByTestId('member-upload-facts');
    expect(facts).toHaveTextContent(copy.aiYes);
    expect(facts).toHaveTextContent(copy.kindLegal);
    await user.click(button(copy.send));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    expect(confirmed()).toMatchObject({
      aiExtractionConsentGranted: true,
      aiExtractionConsentLocale: 'sq',
      category: 'legal',
    });
  });

  it('does not carry a consent over to another file', async () => {
    page();
    const user = userEvent.setup();
    await user.upload(fileField(), pdf());
    await user.click(consent());
    await user.upload(fileField(), new File(['two'], 'two.pdf', { type: 'application/pdf' }));
    expect(consent()).not.toBeChecked();
    await sendChosen(user);
    expect(confirmed()).toMatchObject({
      aiExtractionConsentGranted: false,
      originalName: 'two.pdf',
    });
  });

  it('keeps file, kind and consent on the way back from the check', async () => {
    page();
    const user = userEvent.setup();
    await user.upload(fileField(), pdf());
    await user.click(consent());
    await user.click(button(copy.check));
    await user.click(button(copy.title));
    expect(screen.getByTestId('member-upload-chosen')).toHaveTextContent('preventivi.pdf');
    expect(consent()).toBeChecked();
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
