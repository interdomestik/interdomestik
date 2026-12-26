import type { Page } from '@playwright/test';
import { expect } from '../fixtures/auth.fixture';

type UploadFile = Readonly<{ name: string; mimeType: string; buffer: Buffer }>;

/** The visible step of the member's upload page; a cached copy of the page may stay in the DOM. */
export const uploadStep = (page: Page, step: 'choose' | 'check') =>
  page.getByTestId(`member-upload-${step}`).filter({ visible: true });

/** Step 1: chooses the file and goes to the check. Nothing is sent. */
export async function chooseMemberFile(page: Page, file: UploadFile): Promise<void> {
  const choose = uploadStep(page, 'choose');
  await expect(choose).toBeVisible();
  await choose.locator('input[type="file"]').setInputFiles(file);
  await expect(choose.getByTestId('member-upload-chosen')).toContainText(file.name);
  await choose.getByTestId('member-upload-to-check').click();
  await expect(uploadStep(page, 'check').getByTestId('member-upload-facts')).toContainText(
    file.name
  );
}

/** Step 2: sends once and waits for the confirmation page, which reads the stored document. */
export async function sendMemberFile(page: Page, fileName: string): Promise<void> {
  await uploadStep(page, 'check').getByTestId('member-upload-send').click();
  await expectMemberFileReceived(page, fileName);
}

export async function expectMemberFileReceived(page: Page, fileName: string): Promise<void> {
  const received = page.getByTestId('member-upload-received').filter({ visible: true });
  await expect(received).toBeVisible({ timeout: 30_000 });
  await expect(received.getByTestId('member-upload-document')).toHaveText(fileName);
}

export async function uploadMemberFile(page: Page, file: UploadFile): Promise<void> {
  await chooseMemberFile(page, file);
  await sendMemberFile(page, file.name);
}
