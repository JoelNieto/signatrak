import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, type Actor } from '@signatrak/server/core';
import { ApiKeysService, PublicApi } from '@signatrak/server/integrations';
import { MeDto } from './me.dto';

/** FRD-08 "Endpoints": `GET /v1/me` works with any scope. */
@ApiTags('Cuenta')
@PublicApi()
@Controller('me')
export class MeController {
  constructor(private readonly keys: ApiKeysService) {}

  @Get()
  @ApiOperation({
    summary: 'Ver la clave en uso',
    description:
      'Devuelve la organización, el modo, los permisos y el miembro en cuyo nombre actúa la clave. Útil para comprobar la configuración.',
  })
  @ApiOkResponse({ type: MeDto })
  async me(@CurrentActor() actor: Actor): Promise<MeDto> {
    if (actor.kind !== 'api') throw new Error('PublicApi routes always have an API actor');
    const key = await this.keys.describe(actor);
    return {
      object: 'api_key',
      id: key.id,
      name: key.name,
      mode: key.mode,
      livemode: key.mode === 'live',
      prefix: key.prefix,
      scopes: key.scopes,
      organizationId: actor.organizationId,
      sendAs: { userId: key.sendAs.userId, name: key.sendAs.name },
    };
  }
}
