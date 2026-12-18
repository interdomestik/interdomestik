import { W3D_GET_CONTRACTS } from './c1-admissions-document-w3d.mjs';
import { VEHICLE_EVIDENCE_CONTRACTS } from './vehicle-evidence-admissions.mjs';
import { WP08_PAYMENT_CONTRACTS } from './wp08-payment-admissions.mjs';

export const FEATURE_ADMISSION_CONTRACTS = [
  ...VEHICLE_EVIDENCE_CONTRACTS,
  ...WP08_PAYMENT_CONTRACTS,
  ...W3D_GET_CONTRACTS,
];
