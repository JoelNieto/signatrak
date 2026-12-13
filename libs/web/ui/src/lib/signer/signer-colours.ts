/**
 * Signer colours in the field editor (FR-03-021). The design system has no
 * dedicated signer palette yet, so slots cycle through four status hues that do
 * not read as alarms; every field also shows the signer's number, so colour is
 * never the only cue. Seal gold is reserved for certification.
 */
export interface SignerTone {
  /** Field outline and number badge. */
  border: string;
  fill: string;
  text: string;
  badge: string;
}

const TONES: SignerTone[] = [
  {
    border: 'border-brand',
    fill: 'bg-brand-subtle',
    text: 'text-brand',
    badge: 'bg-brand text-on-brand',
  },
  {
    border: 'border-info',
    fill: 'bg-info-subtle',
    text: 'text-info',
    badge: 'bg-info text-surface',
  },
  {
    border: 'border-success',
    fill: 'bg-success-subtle',
    text: 'text-success',
    badge: 'bg-success text-surface',
  },
  {
    border: 'border-warning',
    fill: 'bg-warning-subtle',
    text: 'text-warning',
    badge: 'bg-warning text-surface',
  },
];

/** `colour` is the slot the API assigned ("signer-3"); null falls back to the first tone. */
export function signerTone(colour: string | null | undefined): SignerTone {
  const n = Number(/^signer-(\d+)$/.exec(colour ?? '')?.[1] ?? 1);
  return TONES[(n - 1) % TONES.length];
}
