/**
 * Each signer gets a distinct colour in the field editor (FR-03-021). Stored as a
 * slot name, not a hex value, so the web app maps slots to design-system colours.
 */
export const SIGNER_COLOUR_SLOTS = [
  'signer-1',
  'signer-2',
  'signer-3',
  'signer-4',
  'signer-5',
  'signer-6',
  'signer-7',
  'signer-8',
] as const;
export type SignerColour = (typeof SIGNER_COLOUR_SLOTS)[number];

/** First slot not in use; wraps around past eight signers. */
export function nextSignerColour(used: readonly (string | null)[]): SignerColour {
  const free = SIGNER_COLOUR_SLOTS.find((slot) => !used.includes(slot));
  return free ?? SIGNER_COLOUR_SLOTS[used.length % SIGNER_COLOUR_SLOTS.length];
}
