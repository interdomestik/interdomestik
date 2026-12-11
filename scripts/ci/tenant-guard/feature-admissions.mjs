import { VEHICLE_EVIDENCE_CONTRACTS } from './vehicle-evidence-admissions.mjs';
import { WP08_PAYMENT_CONTRACTS } from './wp08-payment-admissions.mjs';

export const FEATURE_ADMISSION_CONTRACTS = [
  ...VEHICLE_EVIDENCE_CONTRACTS,
  ...WP08_PAYMENT_CONTRACTS,
];
