import { pgEnum } from 'drizzle-orm/pg-core';
import {
  ENVELOPE_STATUSES,
  FIELD_FILLERS,
  FIELD_TYPES,
  MEMBER_ROLES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_STATUSES,
  RECIPIENT_STATUSES,
  RECIPIENT_TYPES,
  SEALING_JOB_STATUSES,
  SIGNATURE_KINDS,
  SIGNATURE_METHODS,
  SIGNER_SESSION_METHODS,
  VERIFICATION_METHODS,
} from '@signatrak/shared/domain';

export const envelopeStatus = pgEnum('envelope_status', ENVELOPE_STATUSES);
export const recipientType = pgEnum('recipient_type', RECIPIENT_TYPES);
export const recipientStatus = pgEnum('recipient_status', RECIPIENT_STATUSES);
export const verificationMethod = pgEnum('verification_method', VERIFICATION_METHODS);
export const fieldType = pgEnum('field_type', FIELD_TYPES);
export const fieldFiller = pgEnum('field_filler', FIELD_FILLERS);
export const memberRole = pgEnum('member_role', MEMBER_ROLES);
export const signatureKind = pgEnum('signature_kind', SIGNATURE_KINDS);
export const signatureMethod = pgEnum('signature_method', SIGNATURE_METHODS);
export const signerSessionMethod = pgEnum('signer_session_method', SIGNER_SESSION_METHODS);
export const sealingJobStatus = pgEnum('sealing_job_status', SEALING_JOB_STATUSES);
export const notificationStatus = pgEnum('notification_status', NOTIFICATION_STATUSES);
export const notificationChannel = pgEnum('notification_channel', NOTIFICATION_CHANNELS);
