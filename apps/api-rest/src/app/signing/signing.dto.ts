import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBase64, IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  FIELD_ALIGNS,
  FIELD_COLOURS,
  FIELD_FONTS,
  FIELD_TYPES,
  SIGNATURE_FONTS,
  SIGNATURE_KINDS,
  SIGNATURE_METHODS,
  SIGNING_LINK_PROBLEMS,
  VERIFICATION_METHODS,
  type SignatureMethod,
} from '@signatrak/shared/domain';

/** FR-02-030, FR-02-031 */
export class SignerBrandingDto {
  @ApiProperty({ type: String, nullable: true, description: '#rrggbb with 3:1 contrast on white' })
  colour!: string | null;
  @ApiProperty({ type: String, nullable: true }) logoUrl!: string | null;
}

export class LinkSummaryDto {
  @ApiProperty({ enum: ['ready', 'unavailable'] }) state!: 'ready' | 'unavailable';

  @ApiPropertyOptional({
    enum: SIGNING_LINK_PROBLEMS,
    description: 'When unavailable: which sign.link.* message to show (FR-04-003)',
  })
  problem?: string;

  @ApiPropertyOptional({
    description: 'Values for the sign.link.* message: remitente, motivo, fecha',
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  params?: Record<string, unknown>;

  @ApiPropertyOptional() senderName?: string;
  @ApiPropertyOptional() organizationName?: string;
  @ApiPropertyOptional({
    type: () => SignerBrandingDto,
    description: 'FR-02-030, FR-02-031: logo (short-lived URL) and colour for the header',
  })
  branding?: SignerBrandingDto;
  @ApiPropertyOptional() envelopeTitle?: string;
  @ApiPropertyOptional({ enum: VERIFICATION_METHODS }) channel?: string;

  @ApiPropertyOptional({ description: 'Masked email or phone the code goes to (FR-04-002)' })
  destination?: string;

  @ApiPropertyOptional({ description: 'An active session cookie came with the request' })
  verified?: boolean;

  @ApiPropertyOptional({ description: 'BR-04-03: seconds until verification is allowed again' })
  lockedForSeconds?: number;
}

export class CodeSentDto {
  @ApiProperty({ enum: VERIFICATION_METHODS }) channel!: string;
  @ApiProperty() destination!: string;
  @ApiProperty({ description: 'BR-04-02: when a new code can be requested' })
  resendInSeconds!: number;
}

export class VerifyCodeDto {
  @ApiProperty({ example: '123456', description: '6 digits; spaces and dashes are ignored' })
  @IsString()
  @MaxLength(20)
  code!: string;
}

export class VerifiedDto {
  @ApiProperty({ description: 'The session is in the HttpOnly cookie, never in the body' })
  verified!: true;
}

export class MemberSigningStartDto {
  @ApiProperty({ description: 'The member’s signing link token: open /firmar/{token}' })
  token!: string;

  @ApiProperty({ description: 'False when a code is still needed (SMS verification)' })
  verified!: boolean;
}

export class ConsentedDto {
  @ApiProperty() consented!: true;
}

export class PageSizeViewDto {
  @ApiProperty({ description: 'PDF points' }) width!: number;
  @ApiProperty({ description: 'PDF points' }) height!: number;
}

export class SignerDocumentDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() order!: number;
  @ApiProperty({ type: [PageSizeViewDto] }) pages!: PageSizeViewDto[];
}

/** FRD-09: how a value looks on the page and in the sealed PDF. */
export class FieldStyleDto {
  @ApiProperty({ enum: FIELD_COLOURS }) colour!: string;
  @ApiProperty() bold!: boolean;
  @ApiProperty() italic!: boolean;
  @ApiProperty({ type: Number, nullable: true, description: 'Points; null: Automático' })
  size!: number | null;
  @ApiProperty({ enum: FIELD_ALIGNS }) align!: string;
  @ApiProperty({ enum: FIELD_FONTS }) font!: string;
}

export class SignerFieldDto {
  @ApiProperty() id!: string;
  @ApiProperty() documentId!: string;
  @ApiProperty({ enum: FIELD_TYPES }) type!: string;
  @ApiProperty({ description: '1-based' }) page!: number;
  @ApiProperty({ description: 'PDF points from the top-left corner' }) x!: number;
  @ApiProperty() y!: number;
  @ApiProperty() width!: number;
  @ApiProperty() height!: number;
  @ApiProperty() required!: boolean;
  @ApiProperty({ type: String, nullable: true }) label!: string | null;
  @ApiProperty({ type: String, nullable: true }) placeholder!: string | null;
  @ApiProperty({ type: Number, nullable: true }) maxLength!: number | null;
  @ApiProperty({ type: FieldStyleDto, nullable: true, description: 'Null: the default style' })
  style!: FieldStyleDto | null;
  @ApiProperty({
    type: [String],
    nullable: true,
    description: 'Lista: the options to pick from (FR-04-034)',
  })
  options!: string[] | null;
  @ApiProperty({ type: String, nullable: true }) value!: string | null;
  @ApiProperty() filled!: boolean;
  @ApiProperty({ type: String, nullable: true }) adoptedSignatureId!: string | null;
}

/** FR-05-056: a value the sender filled, printed on the page; not a field. */
export class SenderValueDto {
  @ApiProperty() documentId!: string;
  @ApiProperty({ description: '1-based' }) page!: number;
  @ApiProperty({ description: 'PDF points from the top-left corner' }) x!: number;
  @ApiProperty() y!: number;
  @ApiProperty() width!: number;
  @ApiProperty() height!: number;
  @ApiProperty() label!: string;
  @ApiProperty({ description: 'As printed: dd/mm/aaaa, es-PA separators (FR-05-057)' })
  text!: string;
  @ApiProperty() multiline!: boolean;
  @ApiProperty({ type: FieldStyleDto, nullable: true, description: 'Null: the default style' })
  style!: FieldStyleDto | null;
}

/** FR-04-025: a field completed by a signer who already finished, as it will print. */
export class CompletedFieldDto {
  @ApiProperty() documentId!: string;
  @ApiProperty({ description: '1-based' }) page!: number;
  @ApiProperty({ description: 'PDF points from the top-left corner' }) x!: number;
  @ApiProperty() y!: number;
  @ApiProperty() width!: number;
  @ApiProperty() height!: number;
  @ApiProperty({ enum: ['text', 'check', 'image'] }) kind!: string;
  @ApiProperty({ type: FieldStyleDto, nullable: true, description: 'Null: the default style' })
  style!: FieldStyleDto | null;
  @ApiProperty({ type: String, nullable: true }) text!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Short-lived URL of the PNG' })
  imageUrl!: string | null;
  @ApiProperty({ description: 'Shown as "Completado por {nombre}"' }) signerName!: string;
}

export class AdoptedSignatureDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: SIGNATURE_KINDS }) kind!: string;
  @ApiProperty({ enum: SIGNATURE_METHODS }) method!: string;
  @ApiProperty({ type: String, nullable: true }) font!: string | null;
  @ApiProperty({ type: String, nullable: true }) typedText!: string | null;
  @ApiProperty({ description: 'Short-lived URL of the PNG' }) imageUrl!: string;
}

export class SignerProgressDto {
  @ApiProperty({ type: [String], description: 'Guide order: required first (FR-04-023)' })
  order!: string[];
  @ApiProperty() total!: number;
  @ApiProperty() completed!: number;
  @ApiProperty({ type: String, nullable: true }) next!: string | null;
  @ApiProperty({ description: '"Finalizar firma" is available (FR-04-040)' }) canFinish!: boolean;
}

export class SignerIdentityDto {
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ description: 'FR-04-031' }) defaultInitials!: string;
}

export class AdoptedSignaturesDto {
  @ApiProperty({ type: AdoptedSignatureDto, nullable: true })
  signature!: AdoptedSignatureDto | null;
  @ApiProperty({ type: AdoptedSignatureDto, nullable: true })
  initials!: AdoptedSignatureDto | null;
}

export class SavedSignatureDto {
  @ApiProperty({ description: 'Short-lived URL of the PNG' }) imageUrl!: string;
}

export class SavedSignaturesDto {
  @ApiProperty({ type: SavedSignatureDto, nullable: true })
  signature!: SavedSignatureDto | null;
  @ApiProperty({ type: SavedSignatureDto, nullable: true })
  initials!: SavedSignatureDto | null;
}

export class AutoFillPreviewDto {
  @ApiProperty({ description: 'Nombre' }) name!: string;
  @ApiProperty({ description: 'Fecha de firma, dd/mm/aaaa (BR-04-12)' }) dateSigned!: string;
}

export class SignerEnvelopeDto {
  @ApiProperty() title!: string;
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
  @ApiProperty() senderName!: string;
  @ApiProperty() organizationName!: string;
  @ApiProperty({ type: SignerIdentityDto }) signer!: SignerIdentityDto;
  @ApiProperty() consented!: boolean;
  @ApiProperty({ type: [SignerDocumentDto] }) documents!: SignerDocumentDto[];
  @ApiProperty({ type: [SignerFieldDto], description: 'Only this signer’s own fields' })
  fields!: SignerFieldDto[];
  @ApiProperty({
    type: [CompletedFieldDto],
    description: 'FR-04-025, BR-04-14: what signers who already finished completed',
  })
  completedFields!: CompletedFieldDto[];
  @ApiProperty({ type: [SenderValueDto], description: 'FR-05-056: the sender’s values, read-only' })
  senderValues!: SenderValueDto[];
  @ApiProperty({ type: AdoptedSignaturesDto }) signatures!: AdoptedSignaturesDto;
  @ApiProperty({
    type: SavedSignaturesDto,
    description:
      'FR-04-033: from the member’s profile, or remembered for the email the signer verified',
  })
  savedSignatures!: SavedSignaturesDto;
  @ApiProperty({ description: 'Verified by email: "remember" works when adopting a signature' })
  canRemember!: boolean;
  @ApiProperty({ type: SignerProgressDto }) progress!: SignerProgressDto;
  @ApiProperty({ type: AutoFillPreviewDto }) preview!: AutoFillPreviewDto;
}

export class AdoptSignatureDto {
  @ApiProperty({ enum: SIGNATURE_METHODS })
  @IsIn(SIGNATURE_METHODS)
  method!: SignatureMethod;

  @ApiProperty({ description: 'PNG or JPG, base64, at most 2 MB decoded (BR-04-08)' })
  @IsBase64()
  @MaxLength(Math.ceil((2 * 1024 * 1024 * 4) / 3) + 4)
  image!: string;

  @ApiPropertyOptional({ enum: SIGNATURE_FONTS, description: 'Typed signatures' })
  @IsOptional()
  @IsIn(SIGNATURE_FONTS)
  font?: string;

  @ApiPropertyOptional({ description: 'Typed signatures: the text as typed' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  typedText?: string;

  @ApiPropertyOptional({
    description: 'Remember it for this signer’s email; ignored unless canRemember',
  })
  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}

export class FillFieldDto {
  @ApiPropertyOptional({
    description: 'Texto: the text. Casilla: "true" or "false". Firma/Iniciales: omit.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  value?: string;
}

export class FieldChangeDto {
  @ApiProperty({ type: SignerFieldDto }) field!: SignerFieldDto;
  @ApiProperty({ type: SignerProgressDto }) progress!: SignerProgressDto;
}

export class FinishResultDto {
  @ApiProperty({ description: 'Every signer has signed: the envelope is Firmado (FR-04-042)' })
  envelopeCompleted!: boolean;

  @ApiProperty({ description: 'The sealed copy can be downloaded now (FR-04-044)' })
  sealed!: boolean;
}

export class DeclineDto {
  @ApiProperty({ minLength: 5, maxLength: 500, example: 'El monto es incorrecto' })
  @IsString()
  @MaxLength(2000)
  reason!: string;
}

export class DeclinedDto {
  @ApiProperty() declined!: true;
}

/** FR-07-031: one document of the completed copy. */
export class CompletedCopyDocumentDto {
  @ApiProperty() name!: string;
  @ApiProperty({ type: Number, nullable: true }) pageCount!: number | null;
}

/** FR-07-031: who signed and when (names only, as on the certificate). */
export class CompletedCopySignerDto {
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true, description: 'dd/mm/aaaa, America/Panama' })
  signedOn!: string | null;
}

/** FR-07-031: the completed copy page, opened from the completed email for 30 days. */
export class CompletedCopyDto {
  @ApiProperty({
    enum: ['sealing', 'closed', 'ready'],
    description: 'sealing: not sealed yet; closed: past 30 days, download with a code (FR-06-051)',
  })
  state!: 'sealing' | 'closed' | 'ready';
  @ApiPropertyOptional({ description: 'dd/mm/aaaa: the last day the link opens the copy' })
  openUntil?: string;
  @ApiPropertyOptional() envelopeTitle?: string;
  @ApiPropertyOptional() organizationName?: string;
  @ApiPropertyOptional() senderName?: string;
  @ApiPropertyOptional({ type: () => SignerBrandingDto }) branding?: SignerBrandingDto;
  @ApiPropertyOptional({ description: 'dd/mm/aaaa' }) sealedOn?: string;
  @ApiPropertyOptional({ description: 'XXXX-XXXX-XXXX, for /verificar/{code}' })
  verificationCode?: string;
  @ApiPropertyOptional({ type: () => [CompletedCopyDocumentDto] })
  documents?: CompletedCopyDocumentDto[];
  @ApiPropertyOptional({ type: () => [CompletedCopySignerDto] })
  signers?: CompletedCopySignerDto[];
}
