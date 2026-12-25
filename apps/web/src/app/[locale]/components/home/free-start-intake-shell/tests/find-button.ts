import { screen, waitFor } from '@testing-library/react';

/**
 * Waits for a button by its text and only then asks for its role. The first query by role and name in
 * a file loads the accessibility tree and takes 1.0 to 1.4 s on a slow machine (5.2 s on a shared
 * core), while the button stands in the page after 40 to 270 ms. Inside a wait of one second that one
 * query uses up the whole wait, and the test reports a missing button that is there.
 */
export async function findButton(name: string): Promise<HTMLElement> {
  await waitFor(() => screen.getAllByText(name, { selector: 'button, button *' }), {
    timeout: 5_000,
  });
  return screen.getByRole('button', { name });
}
