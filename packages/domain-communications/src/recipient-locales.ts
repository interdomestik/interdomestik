/** The languages a mail is written in; dependency-free so templates can use it. */
export const recipientLocales = ['sq', 'en', 'sr', 'mk', 'de'] as const;
export type RecipientLocale = (typeof recipientLocales)[number];
