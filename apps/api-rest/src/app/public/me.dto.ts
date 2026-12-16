import { ApiProperty } from '@nestjs/swagger';
import { API_KEY_MODES, API_SCOPES } from '@signatrak/shared/domain';

export class MeSendAsDto {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ example: 'Ana Pérez' }) name!: string;
}

/** `GET /v1/me`: what the key is, for setup checks (FRD-08 "Endpoints"). */
export class MeDto {
  @ApiProperty({ example: 'api_key' }) object!: 'api_key';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Integración RR. HH.' }) name!: string;
  @ApiProperty({ enum: API_KEY_MODES }) mode!: string;
  @ApiProperty({ description: 'true para claves de producción (stk_live_)' }) livemode!: boolean;
  @ApiProperty({ example: 'Ab3dE6gH' }) prefix!: string;
  @ApiProperty({ enum: API_SCOPES, isArray: true }) scopes!: string[];
  @ApiProperty({ format: 'uuid' }) organizationId!: string;
  @ApiProperty({ type: MeSendAsDto, description: 'Miembro en cuyo nombre envía la clave (D2)' })
  sendAs!: MeSendAsDto;
}
