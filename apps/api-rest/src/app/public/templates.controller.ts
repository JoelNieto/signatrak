import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, type Actor } from '@signatrak/server/core';
import { TemplatesService } from '@signatrak/server/envelopes';
import { PublicApi, ProblemDetailsDto, RequireScopes } from '@signatrak/server/integrations';
import { pageLimit } from '@signatrak/shared/domain';
import { templateObject, templateSummaryObject } from './public-objects';
import { TemplateDto, TemplateListDto, TemplateListQueryDto } from './templates.dto';

/** FRD-08 "Endpoints": shared templates (D6), read-only. */
@ApiTags('Plantillas')
@PublicApi()
@RequireScopes('templates:read')
@Controller('templates')
export class PublicTemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar plantillas',
    description:
      'Las plantillas compartidas de la organización, de la más nueva a la más antigua. Las plantillas privadas no aparecen (D6).',
  })
  @ApiOkResponse({ type: TemplateListDto })
  async list(
    @CurrentActor() actor: Actor,
    @Query() query: TemplateListQueryDto,
  ): Promise<TemplateListDto> {
    const page = await this.templates.listPage(
      actor,
      { search: query.name },
      pageLimit(query.limit),
      query.cursor,
    );
    return {
      data: page.items.map((s) => templateSummaryObject(actor, s)),
      nextCursor: page.nextCursor,
    };
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Ver una plantilla',
    description:
      'Documentos, roles (con su clave, tipo, orden y persona fija) y campos del remitente. Usa las claves de roles y campos al crear un sobre.',
  })
  @ApiOkResponse({ type: TemplateDto })
  @ApiNotFoundResponse({
    type: ProblemDetailsDto,
    description: 'notFound: no existe, es de otra organización o es privada',
  })
  async get(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<TemplateDto> {
    return templateObject(actor, await this.templates.get(actor, id));
  }
}
