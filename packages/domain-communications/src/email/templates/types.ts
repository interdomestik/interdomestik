export type EmailTemplate = {
  subject: string;
  html: string;
  text: string;
  /** Outside production the sender admits only the approved pilot-test addresses. */
  recipientLimit?: 'pilot_test';
};

export type TemplateOptions = {
  title: string;
  intro: string;
  details?: string[];
  ctaLabel: string;
  ctaUrl: string;
  footer?: string;
  locale?: string;
};
