import type { EnvelopeStatus, RecipientStatus } from './enums';

export const SENDER_ACTIONS = [
  'edit',
  'delete',
  'send',
  'remind',
  'correctRecipient',
  'extendExpiry',
  'void',
  'duplicate',
  'download',
] as const;
export type SenderAction = (typeof SENDER_ACTIONS)[number];

/** What the sender can do in each envelope status (FRD-03 "States and transitions"). */
const ACTIONS: Record<EnvelopeStatus, readonly SenderAction[]> = {
  draft: ['edit', 'delete', 'send', 'duplicate', 'download'],
  sent: ['remind', 'correctRecipient', 'extendExpiry', 'void', 'duplicate', 'download'],
  viewed: ['remind', 'correctRecipient', 'extendExpiry', 'void', 'duplicate', 'download'],
  completed: ['duplicate', 'download'],
  declined: ['duplicate', 'download'],
  expired: ['duplicate', 'download'],
  voided: ['duplicate', 'download'],
};

export function allowedSenderActions(status: EnvelopeStatus): readonly SenderAction[] {
  return ACTIONS[status];
}

export function canSenderDo(status: EnvelopeStatus, action: SenderAction): boolean {
  return ACTIONS[status].includes(action);
}

/** A recipient can be corrected only while Pendiente, Enviado or Visto (BR-03-08). */
export function canCorrectRecipient(status: RecipientStatus): boolean {
  return status === 'pending' || status === 'sent' || status === 'viewed';
}
