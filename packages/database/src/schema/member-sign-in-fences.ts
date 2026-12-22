import { pgTable, text } from 'drizzle-orm/pg-core';

// SQL owns the deferred FK so the reservation can precede the new user in one transaction.
export const memberSignInFences = pgTable('member_sign_in_fences', {
  userId: text('user_id').primaryKey(),
}).enableRLS();
