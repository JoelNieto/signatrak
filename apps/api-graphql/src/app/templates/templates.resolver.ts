import { UseGuards } from '@nestjs/common';
import { Args, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import {
  TemplatesService,
  TemplateUseService,
  type TemplateDetail,
  type TemplateSummary,
} from '@signatrak/server/envelopes';
import type { SenderFieldType } from '@signatrak/shared/domain';
import { EnvelopeEvents } from '../envelopes/envelope-events';
import { SenderFieldInput, SenderFieldModel } from '../envelopes/envelope.models';
import {
  CreateTemplateInput,
  TemplateDetailModel,
  TemplateFieldInput,
  TemplateFilterInput,
  TemplateModel,
  TemplateRoleInput,
  TemplateRolePatchInput,
  UpdateTemplateInput,
  UseTemplateInput,
  UseTemplateResultModel,
} from './template.models';

function toModel(s: TemplateSummary): TemplateModel {
  return {
    ...s.template,
    ownerName: s.ownerName,
    documentCount: s.documentCount,
    gaps: s.gaps,
    canEdit: s.canEdit,
    roleSummaries: s.roles,
  };
}

function toDetail(d: TemplateDetail): TemplateDetailModel {
  return {
    ...toModel(d),
    documents: d.documents.map((doc) => ({
      id: doc.id,
      name: doc.name,
      order: doc.order,
      pageCount: doc.pageCount ?? 0,
      pages: doc.pages ?? [],
      hasExistingSignatures: doc.hasExistingSignatures,
    })),
    roles: d.roles,
    fields: d.fields,
    senderFields: d.senderFields.map((f) => ({
      ...f,
      type: f.type as SenderFieldType,
      label: f.label ?? f.key,
      value: null,
    })),
  };
}

/**
 * FRD-05 "API surface" for the app. Mutations return the template id (or the
 * new item's id); the client refetches the template.
 */
@Resolver()
@UseGuards(ActorGuard)
export class TemplatesResolver {
  constructor(
    private readonly service: TemplatesService,
    private readonly use: TemplateUseService,
    private readonly events: EnvelopeEvents,
  ) {}

  /** FR-05-040 */
  @Query(() => [TemplateModel], { complexity: 50 })
  async templates(
    @CurrentActor() actor: Actor,
    @Args('filter', { type: () => TemplateFilterInput, nullable: true })
    filter?: TemplateFilterInput,
  ) {
    return (await this.service.list(actor, filter ?? {})).map(toModel);
  }

  @Query(() => TemplateDetailModel)
  async template(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    return toDetail(await this.service.get(actor, id));
  }

  /** FR-03-003 for template documents. */
  @Query(() => String)
  templatePageImageUrl(
    @CurrentActor() actor: Actor,
    @Args('documentId', { type: () => ID }) documentId: string,
    @Args('page', { type: () => Int }) page: number,
  ) {
    return this.service.pageImageUrl(actor, documentId, page);
  }

  @Mutation(() => ID, { description: 'FR-05-001' })
  async createTemplate(
    @CurrentActor() actor: Actor,
    @Args('input', { type: () => CreateTemplateInput }) input: CreateTemplateInput,
  ) {
    return (await this.service.create(actor, input)).id;
  }

  @Mutation(() => ID, { description: 'FR-05-020..022' })
  async updateTemplate(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UpdateTemplateInput }) input: UpdateTemplateInput,
  ) {
    return (await this.service.update(actor, id, input)).id;
  }

  @Mutation(() => ID)
  async renameTemplateDocument(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('name', { type: () => String }) name: string,
  ) {
    return (await this.service.renameDocument(actor, id, name)).templateId;
  }

  @Mutation(() => ID)
  async removeTemplateDocument(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return (await this.service.removeDocument(actor, id)).id;
  }

  @Mutation(() => ID)
  async reorderTemplateDocuments(
    @CurrentActor() actor: Actor,
    @Args('templateId', { type: () => ID }) templateId: string,
    @Args('documentIds', { type: () => [ID] }) documentIds: string[],
  ) {
    await this.service.reorderDocuments(actor, templateId, documentIds);
    return templateId;
  }

  @Mutation(() => ID, { description: 'FR-05-010..012; returns the role id' })
  async addTemplateRole(
    @CurrentActor() actor: Actor,
    @Args('templateId', { type: () => ID }) templateId: string,
    @Args('input', { type: () => TemplateRoleInput }) input: TemplateRoleInput,
  ) {
    return (await this.service.addRole(actor, templateId, input)).id;
  }

  @Mutation(() => ID)
  async updateTemplateRole(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => TemplateRolePatchInput }) input: TemplateRolePatchInput,
  ) {
    return (await this.service.updateRole(actor, id, input)).id;
  }

  @Mutation(() => ID)
  async removeTemplateRole(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return (await this.service.removeRole(actor, id)).id;
  }

  @Mutation(() => [ID], { description: 'FR-05-013; returns the field ids in input order' })
  async upsertTemplateFields(
    @CurrentActor() actor: Actor,
    @Args('templateId', { type: () => ID }) templateId: string,
    @Args('fields', { type: () => [TemplateFieldInput] }) fields: TemplateFieldInput[],
  ) {
    return (await this.service.upsertFields(actor, templateId, fields)).map((f) => f.id);
  }

  @Mutation(() => [SenderFieldModel], {
    description:
      'FR-05-050..052; returns the saved fields in request order; settings apply to every placement of a key',
  })
  async upsertTemplateSenderFields(
    @CurrentActor() actor: Actor,
    @Args('templateId', { type: () => ID }) templateId: string,
    @Args('fields', { type: () => [SenderFieldInput] }) fields: SenderFieldInput[],
  ) {
    return this.service.upsertSenderFields(actor, templateId, fields);
  }

  @Mutation(() => Int, { description: 'Deletes role fields and sender fields alike' })
  async deleteTemplateFields(
    @CurrentActor() actor: Actor,
    @Args('templateId', { type: () => ID }) templateId: string,
    @Args('ids', { type: () => [ID] }) ids: string[],
  ) {
    return this.service.deleteFields(actor, templateId, ids);
  }

  @Mutation(() => ID, { description: 'FR-05-041' })
  async setTemplateShared(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('shared', { type: () => Boolean }) shared: boolean,
  ) {
    return (await this.service.setShared(actor, id, shared)).id;
  }

  @Mutation(() => ID, { description: 'FR-05-002; returns the new template' })
  async saveEnvelopeAsTemplate(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('input', { type: () => CreateTemplateInput }) input: CreateTemplateInput,
  ) {
    return (await this.service.saveFromEnvelope(actor, envelopeId, input)).id;
  }

  @Mutation(() => ID, { description: 'FR-05-042; returns the copy' })
  async duplicateTemplate(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
  ) {
    return (await this.service.duplicate(actor, id)).id;
  }

  @Mutation(() => Boolean, { description: 'FR-05-043' })
  async deleteTemplate(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    await this.service.delete(actor, id);
    return true;
  }

  @Mutation(() => UseTemplateResultModel, { description: 'FR-05-030..033' })
  async useTemplate(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UseTemplateInput }) input: UseTemplateInput,
  ) {
    const { envelope, droppedRoles } = await this.use.use(actor, id, input);
    await this.events.publishUpdated({
      organizationId: actor.organizationId,
      envelopeId: envelope.id,
    });
    return { envelopeId: envelope.id, droppedRoles };
  }
}
