import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ProblemFieldErrorDto {
  @ApiProperty({ example: 'recipients.0.email' }) path!: string;
  @ApiProperty({ example: 'invalid' }) code!: string;
  @ApiProperty({ example: 'recipients.0.email must be a string' }) message!: string;
}

/** FR-08-062: every 4xx and 5xx of the public API, as application/problem+json (RFC 9457). */
export class ProblemDetailsDto {
  @ApiProperty({ example: 'about:blank' }) type!: string;
  @ApiProperty({ example: 'Not Found' }) title!: string;
  @ApiProperty({ example: 404 }) status!: number;
  @ApiProperty({ example: 'notFound', description: 'Código estable, en inglés' }) code!: string;
  @ApiProperty({ example: 'No existe, o tu clave no tiene acceso.' }) detail!: string;
  @ApiProperty({ type: String, nullable: true, description: 'También en X-Request-Id' })
  requestId!: string | null;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) params?: Record<
    string,
    unknown
  >;
  @ApiPropertyOptional({ type: [ProblemFieldErrorDto] }) errors?: ProblemFieldErrorDto[];
}
