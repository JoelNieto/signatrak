import { UseGuards } from '@nestjs/common';
import { Args, Context, ID, Int, Mutation, Resolver } from '@nestjs/graphql';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import {
  DraftEditorService,
  EnvelopeLifecycleService,
  EnvelopesService,
  SealedFilesService,
  type SealedPart,
} from '@signatrak/server/envelopes';
import type { GqlContext } from '../common/gql-context';
import {
  CorrectRecipientInput,
  CreateEnvelopeInput,
  DocumentModel,
  EnvelopeModel,
  FieldInput,
  FieldModel,
  SenderFieldInput,
  SenderFieldModel,
  SenderValueInput,
  RecipientInput,
  RecipientModel,
  RecipientPatchInput,
  SealedPartEnum,
  SendResultModel,
  UpdateEnvelopeInput,
} from './envelope.models';
import { EnvelopeEvents } from './envelope-events';

/**
 * FRD-03 "API surface" mutations. Each one is a thin call into the envelope
 * services, then a live-update push (FR-03-051).
 */
@Resolver()
@UseGuards(ActorGuard)
export class EnvelopeMutationsResolver {
  constructor(
    private readonly envelopes: EnvelopesService,
    private readonly drafts: DraftEditorService,
    private readonly lifecycle: EnvelopeLifecycleService,
    private readonly events: EnvelopeEvents,
    private readonly sealedFiles: SealedFilesService,
  ) {}

  /**
   * FR-06-050: a short-lived URL to the sealed PDF, the certificate or both as a
   * ZIP. A mutation because each download is audited.
   */
  @Mutation(() => String, { description: 'FR-03-058, FR-06-050' })
  sealedDownloadUrl(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('part', { type: () => SealedPartEnum }) part: SealedPart,
    @Context() ctx: GqlContext,
  ) {
    // Over HTTP the context request is the Express request (as req.ip in api-rest).
    const req = ctx.req as typeof ctx.req & { ip?: string };
    const userAgent = req.headers['user-agent'];
    return this.sealedFiles.downloadUrl(actor, envelopeId, part, {
      ip: req.ip ?? null,
      userAgent: Array.isArray(userAgent) ? userAgent[0] : (userAgent ?? null),
    });
  }

  private async changed<T>(actor: Actor, envelopeId: string, result: T): Promise<T> {
    await this.events.publishUpdated({ organizationId: actor.organizationId, envelopeId });
    return result;
  }

  /* Drafts */

  @Mutation(() => EnvelopeModel, { description: 'FR-03-001' })
  async createEnvelope(
    @CurrentActor() actor: Actor,
    @Args('input', { type: () => CreateEnvelopeInput, nullable: true }) input?: CreateEnvelopeInput,
  ) {
    const envelope = await this.envelopes.createDraft(actor, input ?? {});
    return this.changed(actor, envelope.id, envelope);
  }

  @Mutation(() => EnvelopeModel, { description: 'FR-03-007, FR-03-030..032' })
  async updateEnvelope(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => UpdateEnvelopeInput }) input: UpdateEnvelopeInput,
  ) {
    return this.changed(actor, id, await this.drafts.updateEnvelope(actor, id, input));
  }

  @Mutation(() => Boolean, { description: 'FR-03-057' })
  async deleteDraft(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    await this.drafts.deleteDraft(actor, id);
    return this.changed(actor, id, true);
  }

  @Mutation(() => EnvelopeModel, { description: 'FR-03-013' })
  async setRoutingEnabled(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('enabled', { type: () => Boolean }) enabled: boolean,
  ) {
    return this.changed(
      actor,
      envelopeId,
      await this.drafts.setRoutingEnabled(actor, envelopeId, enabled),
    );
  }

  /* Documents (FR-03-006) */

  @Mutation(() => [DocumentModel])
  async reorderDocuments(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('documentIds', { type: () => [ID] }) documentIds: string[],
  ) {
    return this.changed(
      actor,
      envelopeId,
      await this.drafts.reorderDocuments(actor, envelopeId, documentIds),
    );
  }

  @Mutation(() => DocumentModel)
  async renameDocument(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('name', { type: () => String }) name: string,
  ) {
    const doc = await this.drafts.renameDocument(actor, id, name);
    return this.changed(actor, doc.envelopeId, doc);
  }

  @Mutation(() => EnvelopeModel)
  async removeDocument(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    const envelope = await this.drafts.removeDocument(actor, id);
    return this.changed(actor, envelope.id, envelope);
  }

  /* Recipients (FR-03-010..015) */

  @Mutation(() => RecipientModel)
  async addRecipient(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('input', { type: () => RecipientInput }) input: RecipientInput,
  ) {
    return this.changed(
      actor,
      envelopeId,
      await this.drafts.addRecipient(actor, envelopeId, input),
    );
  }

  @Mutation(() => RecipientModel, { description: 'FR-03-011 "Firmo yo también"' })
  async addSelfAsSigner(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
  ) {
    return this.changed(actor, envelopeId, await this.drafts.addSelfAsSigner(actor, envelopeId));
  }

  @Mutation(() => RecipientModel)
  async updateRecipient(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => RecipientPatchInput }) input: RecipientPatchInput,
  ) {
    const recipient = await this.drafts.updateRecipient(actor, id, input);
    return this.changed(actor, recipient.envelopeId, recipient);
  }

  @Mutation(() => EnvelopeModel)
  async removeRecipient(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    const envelope = await this.drafts.removeRecipient(actor, id);
    return this.changed(actor, envelope.id, envelope);
  }

  /* Fields (FR-03-020..026) */

  @Mutation(() => [FieldModel], { description: 'Batch save from the editor' })
  async upsertFields(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('fields', { type: () => [FieldInput] }) fields: FieldInput[],
  ) {
    return this.changed(
      actor,
      envelopeId,
      await this.drafts.upsertFields(actor, envelopeId, fields),
    );
  }

  @Mutation(() => [SenderFieldModel], {
    description:
      'FR-05-054, FR-05-055; returns the saved fields in request order; settings apply to every placement of a key',
  })
  async upsertSenderFields(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('fields', { type: () => [SenderFieldInput] }) fields: SenderFieldInput[],
  ) {
    return this.changed(
      actor,
      envelopeId,
      await this.drafts.upsertSenderFields(actor, envelopeId, fields),
    );
  }

  @Mutation(() => [SenderFieldModel], { description: 'FR-05-054: the sender values on a draft' })
  async setSenderFieldValues(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('values', { type: () => [SenderValueInput] }) values: SenderValueInput[],
  ) {
    return this.changed(
      actor,
      envelopeId,
      await this.drafts.setSenderFieldValues(actor, envelopeId, values),
    );
  }

  @Mutation(() => Int, {
    description: 'Returns how many fields were deleted; sender fields too',
  })
  async deleteFields(
    @CurrentActor() actor: Actor,
    @Args('envelopeId', { type: () => ID }) envelopeId: string,
    @Args('ids', { type: () => [ID] }) ids: string[],
  ) {
    return this.changed(actor, envelopeId, await this.drafts.deleteFields(actor, envelopeId, ids));
  }

  /* Send and after (FR-03-040..056) */

  @Mutation(() => SendResultModel, { description: 'FR-03-040..042; idempotent per key' })
  async sendEnvelope(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('idempotencyKey', { type: () => String }) idempotencyKey: string,
  ) {
    return this.changed(actor, id, await this.lifecycle.send(actor, id, idempotencyKey));
  }

  @Mutation(() => RecipientModel, { description: 'FR-03-052' })
  async remindRecipient(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    const recipient = await this.lifecycle.remind(actor, id);
    return this.changed(actor, recipient.envelopeId, recipient);
  }

  @Mutation(() => RecipientModel, { description: 'FR-03-053' })
  async correctRecipient(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('input', { type: () => CorrectRecipientInput }) input: CorrectRecipientInput,
  ) {
    const recipient = await this.lifecycle.correctRecipient(actor, id, input);
    return this.changed(actor, recipient.envelopeId, recipient);
  }

  @Mutation(() => EnvelopeModel, { description: 'FR-03-054; date is YYYY-MM-DD in America/Panama' })
  async extendExpiry(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('date', { type: () => String }) date: string,
  ) {
    return this.changed(actor, id, await this.lifecycle.extendExpiry(actor, id, date));
  }

  @Mutation(() => EnvelopeModel, { description: 'FR-03-055, BR-03-11' })
  async voidEnvelope(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('reason', { type: () => String }) reason: string,
  ) {
    return this.changed(actor, id, await this.lifecycle.void(actor, id, reason));
  }

  @Mutation(() => EnvelopeModel, { description: 'FR-03-056' })
  async duplicateEnvelope(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
  ) {
    const copy = await this.lifecycle.duplicate(actor, id);
    return this.changed(actor, copy.id, copy);
  }
}
