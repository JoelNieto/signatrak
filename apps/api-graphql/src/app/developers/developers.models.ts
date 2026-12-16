import { Field, ID, InputType, ObjectType, registerEnumType } from '@nestjs/graphql';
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
