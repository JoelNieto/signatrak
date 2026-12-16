import { Field, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  API_KEY_MODES,
  API_SCOPES,
  type ApiKeyMode,
  type ApiScope,
} from '@signatrak/shared/domain';

export const ApiKeyModeEnum = Object.fromEntries(API_KEY_MODES.map((m) => [m, m])) as Record<
  ApiKeyMode,
  ApiKeyMode
>;
registerEnumType(ApiKeyModeEnum, { name: 'ApiKeyMode' });

/** GraphQL enum names cannot hold ':'; `templates_read` stands for `templates:read`. */
export const ApiScopeEnum = Object.fromEntries(
  API_SCOPES.map((s) => [s.replace(':', '_'), s]),
) as Record<string, ApiScope>;
registerEnumType(ApiScopeEnum, { name: 'ApiScope' });

@ObjectType('ApiKeyPerson')
export class ApiKeyPersonModel {
  @Field(() => ID) userId!: string;
  @Field() name!: string;
}

@ObjectType('ApiKeySendAs')
export class ApiKeySendAsModel extends ApiKeyPersonModel {
  /** FR-08-006: false once the member left or can no longer send. */
  @Field() active!: boolean;
}

/** FR-08-003 */
@ObjectType('ApiKey')
export class ApiKeyModel {
  @Field(() => ID) id!: string;
  @Field() name!: string;
  @Field(() => ApiKeyModeEnum) mode!: ApiKeyMode;
  @Field() prefix!: string;
  @Field(() => [ApiScopeEnum]) scopes!: ApiScope[];
  @Field(() => ApiKeySendAsModel) sendAs!: ApiKeySendAsModel;
  @Field(() => ApiKeyPersonModel) createdBy!: ApiKeyPersonModel;
  @Field() createdAt!: Date;
  @Field(() => Date, { nullable: true }) lastUsedAt!: Date | null;
  @Field(() => Date, { nullable: true }) revokedAt!: Date | null;
}

/** FR-08-002: the only time the full key is returned. */
@ObjectType('CreatedApiKey')
export class CreatedApiKeyModel {
  @Field(() => ApiKeyModel) key!: ApiKeyModel;
  @Field() secret!: string;
}

@InputType()
export class CreateApiKeyInput {
  @Field() name!: string;
  @Field(() => ApiKeyModeEnum) mode!: ApiKeyMode;
  @Field(() => [ApiScopeEnum]) scopes!: ApiScope[];
  @Field(() => ID, { nullable: true }) sendAsUserId?: string | null;
}

/** BR-08-08 */
@ObjectType('IntegrationEvent')
export class IntegrationEventModel {
  @Field(() => ID) id!: string;
  @Field() type!: string;
  @Field(() => String, { nullable: true }) actorName!: string | null;
  @Field(() => String, { nullable: true }) ip!: string | null;
  /** The key's name or the webhook's URL the event is about. */
  @Field(() => String, { nullable: true }) subject!: string | null;
  @Field() occurredAt!: Date;
}

/** FR-08-040 */
@ObjectType('Webhook')
export class WebhookModel {
  @Field(() => ID) id!: string;
  @Field() url!: string;
  @Field(() => String, { nullable: true }) description!: string | null;
  /** Empty: every event. */
  @Field(() => [String]) events!: string[];
  @Field(() => [ApiKeyModeEnum]) modes!: ApiKeyMode[];
  /** `active` or `disabled` (FR-08-045). */
  @Field() status!: string;
  @Field(() => Date, { nullable: true }) failingSince!: Date | null;
  @Field(() => Date, { nullable: true }) lastSuccessAt!: Date | null;
  @Field(() => Date, { nullable: true }) disabledAt!: Date | null;
  /** FR-08-041: the previous secret still signs until then. */
  @Field(() => Date, { nullable: true }) previousSecretExpiresAt!: Date | null;
  @Field() createdAt!: Date;
}

/** FR-08-041: the only time the secret is returned. */
@ObjectType('WebhookWithSecret')
export class WebhookWithSecretModel {
  @Field(() => WebhookModel) webhook!: WebhookModel;
  @Field() secret!: string;
}

@InputType()
export class WebhookInput {
  @Field() url!: string;
  @Field(() => String, { nullable: true }) description?: string | null;
  @Field(() => [String]) events!: string[];
  @Field(() => [ApiKeyModeEnum]) modes!: ApiKeyMode[];
}

/** FR-08-046: one row of the delivery log. */
@ObjectType('WebhookDelivery')
export class WebhookDeliveryModel {
  @Field(() => ID) id!: string;
  @Field() eventId!: string;
  @Field() type!: string;
  @Field() livemode!: boolean;
  /** pending, delivered, failed or canceled. */
  @Field() status!: string;
  @Field(() => Int) attempts!: number;
  @Field(() => Int, { nullable: true }) lastStatus!: number | null;
  @Field(() => String, { nullable: true }) lastError!: string | null;
  @Field(() => Int, { nullable: true }) lastDurationMs!: number | null;
  @Field(() => Date, { nullable: true }) nextAttemptAt!: Date | null;
  @Field(() => Date, { nullable: true }) deliveredAt!: Date | null;
  @Field() createdAt!: Date;
}

@ObjectType('WebhookDeliveryPage')
export class WebhookDeliveryPageModel {
  @Field(() => [WebhookDeliveryModel]) items!: WebhookDeliveryModel[];
  @Field(() => String, { nullable: true }) nextCursor!: string | null;
}
