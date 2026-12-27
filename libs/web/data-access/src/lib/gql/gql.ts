/* eslint-disable */
import * as types from './graphql';
import type { TypedDocumentNode as DocumentNode } from '@graphql-typed-document-node/core';

/**
 * Map of all GraphQL operations in the project.
 *
 * This map has several performance disadvantages:
 * 1. It is not tree-shakeable, so it will include all operations in the project.
 * 2. It is not minifiable, so the string of a GraphQL query will be multiple times inside the bundle.
 * 3. It does not support dead code elimination, so it will add unused operations.
 *
 * Therefore it is highly recommended to use the babel or swc plugin for production.
 * Learn more about it here: https://the-guild.dev/graphql/codegen/plugins/presets/preset-client#reducing-bundle-size
 */
type Documents = {
    "\n  mutation UpdateProfile($input: UpdateProfileInput!) {\n    updateProfile(input: $input) {\n      id\n      name\n      email\n      twoFactorEnabled\n      twoFactorRequired\n      activeOrganizationId\n      organizations {\n        id\n        name\n        role\n      }\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n      smsAvailable\n    }\n  }\n": typeof types.UpdateProfileDocument,
    "\n  mutation UpdateNotificationPreferences($input: NotificationPreferencesInput!) {\n    updateNotificationPreferences(input: $input) {\n      id\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n    }\n  }\n": typeof types.UpdateNotificationPreferencesDocument,
    "\n  query SecurityEvents {\n    securityEvents {\n      id\n      type\n      ip\n      userAgent\n      occurredAt\n    }\n  }\n": typeof types.SecurityEventsDocument,
    "\n  query SavedSignatures {\n    savedSignatures {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n": typeof types.SavedSignaturesDocument,
    "\n  mutation SaveSignature($input: SaveSignatureInput!) {\n    saveSignature(input: $input) {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n": typeof types.SaveSignatureDocument,
    "\n  mutation DeleteSignature($kind: SignatureKind!) {\n    deleteSignature(kind: $kind) {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n": typeof types.DeleteSignatureDocument,
    "\n  query ApiKeys {\n    apiKeys {\n      id\n      name\n      mode\n      prefix\n      scopes\n      sendAs {\n        userId\n        name\n        active\n      }\n      createdBy {\n        userId\n        name\n      }\n      createdAt\n      lastUsedAt\n      revokedAt\n    }\n  }\n": typeof types.ApiKeysDocument,
    "\n  query IntegrationEvents {\n    integrationEvents {\n      id\n      type\n      actorName\n      ip\n      subject\n      occurredAt\n    }\n  }\n": typeof types.IntegrationEventsDocument,
    "\n  mutation CreateApiKey($input: CreateApiKeyInput!) {\n    createApiKey(input: $input) {\n      secret\n      key {\n        id\n        prefix\n      }\n    }\n  }\n": typeof types.CreateApiKeyDocument,
    "\n  mutation RenameApiKey($id: ID!, $name: String!) {\n    renameApiKey(id: $id, name: $name) {\n      id\n      name\n    }\n  }\n": typeof types.RenameApiKeyDocument,
    "\n  mutation ChangeApiKeySendAs($id: ID!, $userId: ID!) {\n    changeApiKeySendAs(id: $id, userId: $userId) {\n      id\n    }\n  }\n": typeof types.ChangeApiKeySendAsDocument,
    "\n  mutation RevokeApiKey($id: ID!) {\n    revokeApiKey(id: $id) {\n      id\n      revokedAt\n    }\n  }\n": typeof types.RevokeApiKeyDocument,
    "\n  query Webhooks {\n    webhooks {\n      id\n      url\n      description\n      events\n      modes\n      status\n      failingSince\n      lastSuccessAt\n      disabledAt\n      previousSecretExpiresAt\n      createdAt\n    }\n  }\n": typeof types.WebhooksDocument,
    "\n  query WebhookDeliveries($webhookId: ID!, $cursor: String) {\n    webhookDeliveries(webhookId: $webhookId, limit: 25, cursor: $cursor) {\n      nextCursor\n      items {\n        id\n        eventId\n        type\n        livemode\n        status\n        attempts\n        lastStatus\n        lastError\n        lastDurationMs\n        nextAttemptAt\n        deliveredAt\n        createdAt\n      }\n    }\n  }\n": typeof types.WebhookDeliveriesDocument,
    "\n  mutation CreateWebhook($input: WebhookInput!) {\n    createWebhook(input: $input) {\n      secret\n      webhook {\n        id\n      }\n    }\n  }\n": typeof types.CreateWebhookDocument,
    "\n  mutation UpdateWebhook($id: ID!, $input: WebhookInput!) {\n    updateWebhook(id: $id, input: $input) {\n      id\n    }\n  }\n": typeof types.UpdateWebhookDocument,
    "\n  mutation SetWebhookActive($id: ID!, $active: Boolean!) {\n    setWebhookActive(id: $id, active: $active) {\n      id\n      status\n    }\n  }\n": typeof types.SetWebhookActiveDocument,
    "\n  mutation DeleteWebhook($id: ID!) {\n    deleteWebhook(id: $id)\n  }\n": typeof types.DeleteWebhookDocument,
    "\n  mutation RotateWebhookSecret($id: ID!) {\n    rotateWebhookSecret(id: $id) {\n      secret\n      webhook {\n        id\n      }\n    }\n  }\n": typeof types.RotateWebhookSecretDocument,
    "\n  mutation TestWebhook($id: ID!) {\n    testWebhook(id: $id) {\n      id\n    }\n  }\n": typeof types.TestWebhookDocument,
    "\n  mutation ReplayWebhookDelivery($webhookId: ID!, $deliveryId: ID!) {\n    replayWebhookDelivery(webhookId: $webhookId, deliveryId: $deliveryId) {\n      id\n    }\n  }\n": typeof types.ReplayWebhookDeliveryDocument,
    "\n  query EnvelopeWorkspace($id: ID!) {\n    envelope(id: $id) {\n      id\n      title\n      subject\n      message\n      status\n      senderId\n      routingEnabled\n      expiryDays\n      expiresAt\n      reminderEnabled\n      reminderIntervalDays\n      sentAt\n      completedAt\n      voidedAt\n      voidReason\n      lastActivityAt\n      sourceTemplateId\n      sourceTemplateName\n      draftDeletesAt\n      allowedActions\n      canSign\n      sendIssues {\n        code\n        recipientId\n        nombre\n        email\n        min\n        max\n        key\n        campo\n        caracteres\n      }\n      documents {\n        id\n        name\n        order\n        pageCount\n        pages {\n          width\n          height\n        }\n        hasExistingSignatures\n      }\n      recipients {\n        id\n        type\n        name\n        email\n        phone\n        routingOrder\n        verificationMethod\n        status\n        colour\n        sentAt\n        viewedAt\n        signedAt\n        declinedAt\n        declineReason\n        lastReminderAt\n        deliveryStatus\n      }\n      fields {\n        id\n        documentId\n        recipientId\n        type\n        page\n        x\n        y\n        width\n        height\n        required\n        label\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        options\n      }\n      senderFields {\n        id\n        documentId\n        key\n        type\n        page\n        x\n        y\n        width\n        height\n        label\n        required\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        multiline\n        minValue\n        maxValue\n        decimals\n        options\n        defaultValue\n        value\n      }\n      auditTrail {\n        id\n        type\n        occurredAt\n        actorKind\n        actorName\n        ip\n        userAgent\n        recipientId\n      }\n      auditChainValid\n      sealing {\n        status\n        sealedAt\n        verificationCode\n      }\n    }\n  }\n": typeof types.EnvelopeWorkspaceDocument,
    "\n  query PageImage($documentId: ID!, $page: Int!) {\n    pageImageUrl(documentId: $documentId, page: $page)\n  }\n": typeof types.PageImageDocument,
    "\n  query RecipientSuggestions($query: String!) {\n    recipientSuggestions(query: $query) {\n      name\n      email\n    }\n  }\n": typeof types.RecipientSuggestionsDocument,
    "\n  mutation CreateDraft($input: CreateEnvelopeInput) {\n    createEnvelope(input: $input) {\n      id\n    }\n  }\n": typeof types.CreateDraftDocument,
    "\n  mutation UpdateEnvelope($id: ID!, $input: UpdateEnvelopeInput!) {\n    updateEnvelope(id: $id, input: $input) {\n      id\n    }\n  }\n": typeof types.UpdateEnvelopeDocument,
    "\n  mutation DeleteDraft($id: ID!) {\n    deleteDraft(id: $id)\n  }\n": typeof types.DeleteDraftDocument,
    "\n  mutation SetRoutingEnabled($envelopeId: ID!, $enabled: Boolean!) {\n    setRoutingEnabled(envelopeId: $envelopeId, enabled: $enabled) {\n      id\n    }\n  }\n": typeof types.SetRoutingEnabledDocument,
    "\n  mutation ReorderDocuments($envelopeId: ID!, $documentIds: [ID!]!) {\n    reorderDocuments(envelopeId: $envelopeId, documentIds: $documentIds) {\n      id\n    }\n  }\n": typeof types.ReorderDocumentsDocument,
    "\n  mutation RenameDocument($id: ID!, $name: String!) {\n    renameDocument(id: $id, name: $name) {\n      id\n    }\n  }\n": typeof types.RenameDocumentDocument,
    "\n  mutation RemoveDocument($id: ID!) {\n    removeDocument(id: $id) {\n      id\n    }\n  }\n": typeof types.RemoveDocumentDocument,
    "\n  mutation AddRecipient($envelopeId: ID!, $input: RecipientInput!) {\n    addRecipient(envelopeId: $envelopeId, input: $input) {\n      id\n    }\n  }\n": typeof types.AddRecipientDocument,
    "\n  mutation AddSelfAsSigner($envelopeId: ID!) {\n    addSelfAsSigner(envelopeId: $envelopeId) {\n      id\n    }\n  }\n": typeof types.AddSelfAsSignerDocument,
    "\n  mutation UpdateRecipient($id: ID!, $input: RecipientPatchInput!) {\n    updateRecipient(id: $id, input: $input) {\n      id\n    }\n  }\n": typeof types.UpdateRecipientDocument,
    "\n  mutation RemoveRecipient($id: ID!) {\n    removeRecipient(id: $id) {\n      id\n    }\n  }\n": typeof types.RemoveRecipientDocument,
    "\n  mutation UpsertFields($envelopeId: ID!, $fields: [FieldInput!]!) {\n    upsertFields(envelopeId: $envelopeId, fields: $fields) {\n      id\n    }\n  }\n": typeof types.UpsertFieldsDocument,
    "\n  mutation UpsertSenderFields($envelopeId: ID!, $fields: [SenderFieldInput!]!) {\n    upsertSenderFields(envelopeId: $envelopeId, fields: $fields) {\n      id\n      key\n    }\n  }\n": typeof types.UpsertSenderFieldsDocument,
    "\n  mutation SetSenderFieldValues($envelopeId: ID!, $values: [SenderValueInput!]!) {\n    setSenderFieldValues(envelopeId: $envelopeId, values: $values) {\n      id\n    }\n  }\n": typeof types.SetSenderFieldValuesDocument,
    "\n  mutation DeleteFields($envelopeId: ID!, $ids: [ID!]!) {\n    deleteFields(envelopeId: $envelopeId, ids: $ids)\n  }\n": typeof types.DeleteFieldsDocument,
    "\n  mutation SendEnvelope($id: ID!, $idempotencyKey: String!) {\n    sendEnvelope(id: $id, idempotencyKey: $idempotencyKey) {\n      notified\n    }\n  }\n": typeof types.SendEnvelopeDocument,
    "\n  mutation RemindRecipient($id: ID!) {\n    remindRecipient(id: $id) {\n      id\n    }\n  }\n": typeof types.RemindRecipientDocument,
    "\n  mutation CorrectRecipient($id: ID!, $input: CorrectRecipientInput!) {\n    correctRecipient(id: $id, input: $input) {\n      id\n    }\n  }\n": typeof types.CorrectRecipientDocument,
    "\n  mutation ExtendExpiry($id: ID!, $date: String!) {\n    extendExpiry(id: $id, date: $date) {\n      id\n    }\n  }\n": typeof types.ExtendExpiryDocument,
    "\n  mutation VoidEnvelope($id: ID!, $reason: String!) {\n    voidEnvelope(id: $id, reason: $reason) {\n      id\n    }\n  }\n": typeof types.VoidEnvelopeDocument,
    "\n  mutation SealedDownloadUrl($envelopeId: ID!, $part: SealedPart!) {\n    sealedDownloadUrl(envelopeId: $envelopeId, part: $part)\n  }\n": typeof types.SealedDownloadUrlDocument,
    "\n  mutation DuplicateEnvelope($id: ID!) {\n    duplicateEnvelope(id: $id) {\n      id\n    }\n  }\n": typeof types.DuplicateEnvelopeDocument,
    "\n  query EnvelopeList($filter: EnvelopeFilterInput, $page: Int!, $pageSize: Int!) {\n    envelopes(filter: $filter, page: $page, pageSize: $pageSize) {\n      total\n      page\n      pageSize\n      items {\n        id\n        title\n        status\n        senderId\n        lastActivityAt\n        canSign\n        allowedActions\n        recipients {\n          id\n          name\n          email\n          type\n          status\n        }\n      }\n    }\n  }\n": typeof types.EnvelopeListDocument,
    "\n  query EnvelopeCounts {\n    envelopeCounts {\n      all\n      needsMySignature\n      waitingForOthers\n      completed\n      drafts\n      expiredOrDeclined\n    }\n  }\n": typeof types.EnvelopeCountsDocument,
    "\n  query Notifications {\n    notifications {\n      id\n      kind\n      envelopeId\n      envelopeTitle\n      signerName\n      recipientEmail\n      expiresAt\n      subject\n      readAt\n      createdAt\n    }\n  }\n": typeof types.NotificationsDocument,
    "\n  query UnreadNotificationCount {\n    unreadNotificationCount\n  }\n": typeof types.UnreadNotificationCountDocument,
    "\n  mutation MarkNotificationsRead($ids: [ID!]!) {\n    markNotificationsRead(ids: $ids)\n  }\n": typeof types.MarkNotificationsReadDocument,
    "\n  mutation MarkAllNotificationsRead {\n    markAllNotificationsRead\n  }\n": typeof types.MarkAllNotificationsReadDocument,
    "\n  query Organization {\n    organization {\n      id\n      name\n      brandColour\n      logoUrl\n      settings {\n        defaultExpiryDays\n        remindersEnabled\n        reminderIntervalDays\n        requireTwoFactor\n      }\n    }\n  }\n": typeof types.OrganizationDocument,
    "\n  query Members($search: String) {\n    members(search: $search) {\n      userId\n      name\n      email\n      role\n      twoFactorEnabled\n      lastSignInAt\n      joinedAt\n    }\n  }\n": typeof types.MembersDocument,
    "\n  query Invitations {\n    invitations {\n      id\n      email\n      role\n      invitedByName\n      expiresAt\n      expired\n      resendCount\n    }\n  }\n": typeof types.InvitationsDocument,
    "\n  mutation InviteMembers($input: InviteMembersInput!) {\n    inviteMembers(input: $input) {\n      invited\n      alreadyMember\n      alreadyInvited\n    }\n  }\n": typeof types.InviteMembersDocument,
    "\n  mutation ResendInvitation($id: ID!) {\n    resendInvitation(id: $id)\n  }\n": typeof types.ResendInvitationDocument,
    "\n  mutation RevokeInvitation($id: ID!) {\n    revokeInvitation(id: $id)\n  }\n": typeof types.RevokeInvitationDocument,
    "\n  mutation ChangeMemberRole($userId: ID!, $role: MemberRole!) {\n    changeMemberRole(userId: $userId, role: $role) {\n      userId\n      role\n    }\n  }\n": typeof types.ChangeMemberRoleDocument,
    "\n  mutation RemoveMember($userId: ID!, $handOverTo: ID!) {\n    removeMember(userId: $userId, handOverTo: $handOverTo)\n  }\n": typeof types.RemoveMemberDocument,
    "\n  mutation LeaveOrganization($handOverTo: ID) {\n    leaveOrganization(handOverTo: $handOverTo)\n  }\n": typeof types.LeaveOrganizationDocument,
    "\n  mutation TransferOwnership($userId: ID!) {\n    transferOwnership(userId: $userId)\n  }\n": typeof types.TransferOwnershipDocument,
    "\n  mutation CreateOrganization($name: String!) {\n    createOrganization(name: $name) {\n      id\n      name\n      role\n    }\n  }\n": typeof types.CreateOrganizationDocument,
    "\n  mutation UpdateOrganizationSettings($input: UpdateOrganizationSettingsInput!) {\n    updateOrganizationSettings(input: $input) {\n      id\n      name\n      brandColour\n      logoUrl\n      settings {\n        defaultExpiryDays\n        remindersEnabled\n        reminderIntervalDays\n        requireTwoFactor\n      }\n    }\n  }\n": typeof types.UpdateOrganizationSettingsDocument,
    "\n  mutation UpdateBranding($colour: String) {\n    updateBranding(colour: $colour) {\n      id\n      brandColour\n      logoUrl\n    }\n  }\n": typeof types.UpdateBrandingDocument,
    "\n  query TemplateList($filter: TemplateFilterInput) {\n    templates(filter: $filter) {\n      id\n      name\n      description\n      shared\n      ownerId\n      ownerName\n      updatedAt\n      timesUsed\n      documentCount\n      gaps\n      canEdit\n      roleSummaries {\n        id\n        key\n        name\n        type\n      }\n    }\n  }\n": typeof types.TemplateListDocument,
    "\n  query TemplateDetail($id: ID!) {\n    template(id: $id) {\n      id\n      name\n      description\n      shared\n      ownerId\n      ownerName\n      defaultSubject\n      defaultMessage\n      expiryDays\n      reminderEnabled\n      reminderIntervalDays\n      routingEnabled\n      timesUsed\n      updatedAt\n      documentCount\n      gaps\n      canEdit\n      documents {\n        id\n        name\n        order\n        pageCount\n        pages {\n          width\n          height\n        }\n        hasExistingSignatures\n      }\n      roles {\n        id\n        key\n        name\n        type\n        routingOrder\n        verificationMethod\n        fixedName\n        fixedEmail\n        fixedPhone\n        colour\n      }\n      fields {\n        id\n        documentId\n        roleId\n        type\n        page\n        x\n        y\n        width\n        height\n        required\n        label\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        options\n      }\n      senderFields {\n        id\n        documentId\n        key\n        type\n        page\n        x\n        y\n        width\n        height\n        label\n        required\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        multiline\n        minValue\n        maxValue\n        decimals\n        options\n        defaultValue\n      }\n    }\n  }\n": typeof types.TemplateDetailDocument,
    "\n  query TemplatePageImage($documentId: ID!, $page: Int!) {\n    templatePageImageUrl(documentId: $documentId, page: $page)\n  }\n": typeof types.TemplatePageImageDocument,
    "\n  mutation CreateTemplate($input: CreateTemplateInput!) {\n    createTemplate(input: $input)\n  }\n": typeof types.CreateTemplateDocument,
    "\n  mutation UpdateTemplate($id: ID!, $input: UpdateTemplateInput!) {\n    updateTemplate(id: $id, input: $input)\n  }\n": typeof types.UpdateTemplateDocument,
    "\n  mutation RenameTemplateDocument($id: ID!, $name: String!) {\n    renameTemplateDocument(id: $id, name: $name)\n  }\n": typeof types.RenameTemplateDocumentDocument,
    "\n  mutation RemoveTemplateDocument($id: ID!) {\n    removeTemplateDocument(id: $id)\n  }\n": typeof types.RemoveTemplateDocumentDocument,
    "\n  mutation ReorderTemplateDocuments($templateId: ID!, $documentIds: [ID!]!) {\n    reorderTemplateDocuments(templateId: $templateId, documentIds: $documentIds)\n  }\n": typeof types.ReorderTemplateDocumentsDocument,
    "\n  mutation AddTemplateRole($templateId: ID!, $input: TemplateRoleInput!) {\n    addTemplateRole(templateId: $templateId, input: $input)\n  }\n": typeof types.AddTemplateRoleDocument,
    "\n  mutation UpdateTemplateRole($id: ID!, $input: TemplateRolePatchInput!) {\n    updateTemplateRole(id: $id, input: $input)\n  }\n": typeof types.UpdateTemplateRoleDocument,
    "\n  mutation RemoveTemplateRole($id: ID!) {\n    removeTemplateRole(id: $id)\n  }\n": typeof types.RemoveTemplateRoleDocument,
    "\n  mutation UpsertTemplateFields($templateId: ID!, $fields: [TemplateFieldInput!]!) {\n    upsertTemplateFields(templateId: $templateId, fields: $fields)\n  }\n": typeof types.UpsertTemplateFieldsDocument,
    "\n  mutation UpsertTemplateSenderFields($templateId: ID!, $fields: [SenderFieldInput!]!) {\n    upsertTemplateSenderFields(templateId: $templateId, fields: $fields) {\n      id\n      key\n    }\n  }\n": typeof types.UpsertTemplateSenderFieldsDocument,
    "\n  mutation DeleteTemplateFields($templateId: ID!, $ids: [ID!]!) {\n    deleteTemplateFields(templateId: $templateId, ids: $ids)\n  }\n": typeof types.DeleteTemplateFieldsDocument,
    "\n  mutation SetTemplateShared($id: ID!, $shared: Boolean!) {\n    setTemplateShared(id: $id, shared: $shared)\n  }\n": typeof types.SetTemplateSharedDocument,
    "\n  mutation DuplicateTemplate($id: ID!) {\n    duplicateTemplate(id: $id)\n  }\n": typeof types.DuplicateTemplateDocument,
    "\n  mutation SaveEnvelopeAsTemplate($envelopeId: ID!, $input: CreateTemplateInput!) {\n    saveEnvelopeAsTemplate(envelopeId: $envelopeId, input: $input)\n  }\n": typeof types.SaveEnvelopeAsTemplateDocument,
    "\n  mutation DeleteTemplate($id: ID!) {\n    deleteTemplate(id: $id)\n  }\n": typeof types.DeleteTemplateDocument,
    "\n  mutation UseTemplate($id: ID!, $input: UseTemplateInput!) {\n    useTemplate(id: $id, input: $input) {\n      envelopeId\n      droppedRoles {\n        key\n        name\n        fieldCount\n      }\n    }\n  }\n": typeof types.UseTemplateDocument,
    "\n  query Me {\n    me {\n      id\n      name\n      email\n      twoFactorEnabled\n      twoFactorRequired\n      activeOrganizationId\n      organizations {\n        id\n        name\n        role\n      }\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n      smsAvailable\n    }\n  }\n": typeof types.MeDocument,
};
const documents: Documents = {
    "\n  mutation UpdateProfile($input: UpdateProfileInput!) {\n    updateProfile(input: $input) {\n      id\n      name\n      email\n      twoFactorEnabled\n      twoFactorRequired\n      activeOrganizationId\n      organizations {\n        id\n        name\n        role\n      }\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n      smsAvailable\n    }\n  }\n": types.UpdateProfileDocument,
    "\n  mutation UpdateNotificationPreferences($input: NotificationPreferencesInput!) {\n    updateNotificationPreferences(input: $input) {\n      id\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n    }\n  }\n": types.UpdateNotificationPreferencesDocument,
    "\n  query SecurityEvents {\n    securityEvents {\n      id\n      type\n      ip\n      userAgent\n      occurredAt\n    }\n  }\n": types.SecurityEventsDocument,
    "\n  query SavedSignatures {\n    savedSignatures {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n": types.SavedSignaturesDocument,
    "\n  mutation SaveSignature($input: SaveSignatureInput!) {\n    saveSignature(input: $input) {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n": types.SaveSignatureDocument,
    "\n  mutation DeleteSignature($kind: SignatureKind!) {\n    deleteSignature(kind: $kind) {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n": types.DeleteSignatureDocument,
    "\n  query ApiKeys {\n    apiKeys {\n      id\n      name\n      mode\n      prefix\n      scopes\n      sendAs {\n        userId\n        name\n        active\n      }\n      createdBy {\n        userId\n        name\n      }\n      createdAt\n      lastUsedAt\n      revokedAt\n    }\n  }\n": types.ApiKeysDocument,
    "\n  query IntegrationEvents {\n    integrationEvents {\n      id\n      type\n      actorName\n      ip\n      subject\n      occurredAt\n    }\n  }\n": types.IntegrationEventsDocument,
    "\n  mutation CreateApiKey($input: CreateApiKeyInput!) {\n    createApiKey(input: $input) {\n      secret\n      key {\n        id\n        prefix\n      }\n    }\n  }\n": types.CreateApiKeyDocument,
    "\n  mutation RenameApiKey($id: ID!, $name: String!) {\n    renameApiKey(id: $id, name: $name) {\n      id\n      name\n    }\n  }\n": types.RenameApiKeyDocument,
    "\n  mutation ChangeApiKeySendAs($id: ID!, $userId: ID!) {\n    changeApiKeySendAs(id: $id, userId: $userId) {\n      id\n    }\n  }\n": types.ChangeApiKeySendAsDocument,
    "\n  mutation RevokeApiKey($id: ID!) {\n    revokeApiKey(id: $id) {\n      id\n      revokedAt\n    }\n  }\n": types.RevokeApiKeyDocument,
    "\n  query Webhooks {\n    webhooks {\n      id\n      url\n      description\n      events\n      modes\n      status\n      failingSince\n      lastSuccessAt\n      disabledAt\n      previousSecretExpiresAt\n      createdAt\n    }\n  }\n": types.WebhooksDocument,
    "\n  query WebhookDeliveries($webhookId: ID!, $cursor: String) {\n    webhookDeliveries(webhookId: $webhookId, limit: 25, cursor: $cursor) {\n      nextCursor\n      items {\n        id\n        eventId\n        type\n        livemode\n        status\n        attempts\n        lastStatus\n        lastError\n        lastDurationMs\n        nextAttemptAt\n        deliveredAt\n        createdAt\n      }\n    }\n  }\n": types.WebhookDeliveriesDocument,
    "\n  mutation CreateWebhook($input: WebhookInput!) {\n    createWebhook(input: $input) {\n      secret\n      webhook {\n        id\n      }\n    }\n  }\n": types.CreateWebhookDocument,
    "\n  mutation UpdateWebhook($id: ID!, $input: WebhookInput!) {\n    updateWebhook(id: $id, input: $input) {\n      id\n    }\n  }\n": types.UpdateWebhookDocument,
    "\n  mutation SetWebhookActive($id: ID!, $active: Boolean!) {\n    setWebhookActive(id: $id, active: $active) {\n      id\n      status\n    }\n  }\n": types.SetWebhookActiveDocument,
    "\n  mutation DeleteWebhook($id: ID!) {\n    deleteWebhook(id: $id)\n  }\n": types.DeleteWebhookDocument,
    "\n  mutation RotateWebhookSecret($id: ID!) {\n    rotateWebhookSecret(id: $id) {\n      secret\n      webhook {\n        id\n      }\n    }\n  }\n": types.RotateWebhookSecretDocument,
    "\n  mutation TestWebhook($id: ID!) {\n    testWebhook(id: $id) {\n      id\n    }\n  }\n": types.TestWebhookDocument,
    "\n  mutation ReplayWebhookDelivery($webhookId: ID!, $deliveryId: ID!) {\n    replayWebhookDelivery(webhookId: $webhookId, deliveryId: $deliveryId) {\n      id\n    }\n  }\n": types.ReplayWebhookDeliveryDocument,
    "\n  query EnvelopeWorkspace($id: ID!) {\n    envelope(id: $id) {\n      id\n      title\n      subject\n      message\n      status\n      senderId\n      routingEnabled\n      expiryDays\n      expiresAt\n      reminderEnabled\n      reminderIntervalDays\n      sentAt\n      completedAt\n      voidedAt\n      voidReason\n      lastActivityAt\n      sourceTemplateId\n      sourceTemplateName\n      draftDeletesAt\n      allowedActions\n      canSign\n      sendIssues {\n        code\n        recipientId\n        nombre\n        email\n        min\n        max\n        key\n        campo\n        caracteres\n      }\n      documents {\n        id\n        name\n        order\n        pageCount\n        pages {\n          width\n          height\n        }\n        hasExistingSignatures\n      }\n      recipients {\n        id\n        type\n        name\n        email\n        phone\n        routingOrder\n        verificationMethod\n        status\n        colour\n        sentAt\n        viewedAt\n        signedAt\n        declinedAt\n        declineReason\n        lastReminderAt\n        deliveryStatus\n      }\n      fields {\n        id\n        documentId\n        recipientId\n        type\n        page\n        x\n        y\n        width\n        height\n        required\n        label\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        options\n      }\n      senderFields {\n        id\n        documentId\n        key\n        type\n        page\n        x\n        y\n        width\n        height\n        label\n        required\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        multiline\n        minValue\n        maxValue\n        decimals\n        options\n        defaultValue\n        value\n      }\n      auditTrail {\n        id\n        type\n        occurredAt\n        actorKind\n        actorName\n        ip\n        userAgent\n        recipientId\n      }\n      auditChainValid\n      sealing {\n        status\n        sealedAt\n        verificationCode\n      }\n    }\n  }\n": types.EnvelopeWorkspaceDocument,
    "\n  query PageImage($documentId: ID!, $page: Int!) {\n    pageImageUrl(documentId: $documentId, page: $page)\n  }\n": types.PageImageDocument,
    "\n  query RecipientSuggestions($query: String!) {\n    recipientSuggestions(query: $query) {\n      name\n      email\n    }\n  }\n": types.RecipientSuggestionsDocument,
    "\n  mutation CreateDraft($input: CreateEnvelopeInput) {\n    createEnvelope(input: $input) {\n      id\n    }\n  }\n": types.CreateDraftDocument,
    "\n  mutation UpdateEnvelope($id: ID!, $input: UpdateEnvelopeInput!) {\n    updateEnvelope(id: $id, input: $input) {\n      id\n    }\n  }\n": types.UpdateEnvelopeDocument,
    "\n  mutation DeleteDraft($id: ID!) {\n    deleteDraft(id: $id)\n  }\n": types.DeleteDraftDocument,
    "\n  mutation SetRoutingEnabled($envelopeId: ID!, $enabled: Boolean!) {\n    setRoutingEnabled(envelopeId: $envelopeId, enabled: $enabled) {\n      id\n    }\n  }\n": types.SetRoutingEnabledDocument,
    "\n  mutation ReorderDocuments($envelopeId: ID!, $documentIds: [ID!]!) {\n    reorderDocuments(envelopeId: $envelopeId, documentIds: $documentIds) {\n      id\n    }\n  }\n": types.ReorderDocumentsDocument,
    "\n  mutation RenameDocument($id: ID!, $name: String!) {\n    renameDocument(id: $id, name: $name) {\n      id\n    }\n  }\n": types.RenameDocumentDocument,
    "\n  mutation RemoveDocument($id: ID!) {\n    removeDocument(id: $id) {\n      id\n    }\n  }\n": types.RemoveDocumentDocument,
    "\n  mutation AddRecipient($envelopeId: ID!, $input: RecipientInput!) {\n    addRecipient(envelopeId: $envelopeId, input: $input) {\n      id\n    }\n  }\n": types.AddRecipientDocument,
    "\n  mutation AddSelfAsSigner($envelopeId: ID!) {\n    addSelfAsSigner(envelopeId: $envelopeId) {\n      id\n    }\n  }\n": types.AddSelfAsSignerDocument,
    "\n  mutation UpdateRecipient($id: ID!, $input: RecipientPatchInput!) {\n    updateRecipient(id: $id, input: $input) {\n      id\n    }\n  }\n": types.UpdateRecipientDocument,
    "\n  mutation RemoveRecipient($id: ID!) {\n    removeRecipient(id: $id) {\n      id\n    }\n  }\n": types.RemoveRecipientDocument,
    "\n  mutation UpsertFields($envelopeId: ID!, $fields: [FieldInput!]!) {\n    upsertFields(envelopeId: $envelopeId, fields: $fields) {\n      id\n    }\n  }\n": types.UpsertFieldsDocument,
    "\n  mutation UpsertSenderFields($envelopeId: ID!, $fields: [SenderFieldInput!]!) {\n    upsertSenderFields(envelopeId: $envelopeId, fields: $fields) {\n      id\n      key\n    }\n  }\n": types.UpsertSenderFieldsDocument,
    "\n  mutation SetSenderFieldValues($envelopeId: ID!, $values: [SenderValueInput!]!) {\n    setSenderFieldValues(envelopeId: $envelopeId, values: $values) {\n      id\n    }\n  }\n": types.SetSenderFieldValuesDocument,
    "\n  mutation DeleteFields($envelopeId: ID!, $ids: [ID!]!) {\n    deleteFields(envelopeId: $envelopeId, ids: $ids)\n  }\n": types.DeleteFieldsDocument,
    "\n  mutation SendEnvelope($id: ID!, $idempotencyKey: String!) {\n    sendEnvelope(id: $id, idempotencyKey: $idempotencyKey) {\n      notified\n    }\n  }\n": types.SendEnvelopeDocument,
    "\n  mutation RemindRecipient($id: ID!) {\n    remindRecipient(id: $id) {\n      id\n    }\n  }\n": types.RemindRecipientDocument,
    "\n  mutation CorrectRecipient($id: ID!, $input: CorrectRecipientInput!) {\n    correctRecipient(id: $id, input: $input) {\n      id\n    }\n  }\n": types.CorrectRecipientDocument,
    "\n  mutation ExtendExpiry($id: ID!, $date: String!) {\n    extendExpiry(id: $id, date: $date) {\n      id\n    }\n  }\n": types.ExtendExpiryDocument,
    "\n  mutation VoidEnvelope($id: ID!, $reason: String!) {\n    voidEnvelope(id: $id, reason: $reason) {\n      id\n    }\n  }\n": types.VoidEnvelopeDocument,
    "\n  mutation SealedDownloadUrl($envelopeId: ID!, $part: SealedPart!) {\n    sealedDownloadUrl(envelopeId: $envelopeId, part: $part)\n  }\n": types.SealedDownloadUrlDocument,
    "\n  mutation DuplicateEnvelope($id: ID!) {\n    duplicateEnvelope(id: $id) {\n      id\n    }\n  }\n": types.DuplicateEnvelopeDocument,
    "\n  query EnvelopeList($filter: EnvelopeFilterInput, $page: Int!, $pageSize: Int!) {\n    envelopes(filter: $filter, page: $page, pageSize: $pageSize) {\n      total\n      page\n      pageSize\n      items {\n        id\n        title\n        status\n        senderId\n        lastActivityAt\n        canSign\n        allowedActions\n        recipients {\n          id\n          name\n          email\n          type\n          status\n        }\n      }\n    }\n  }\n": types.EnvelopeListDocument,
    "\n  query EnvelopeCounts {\n    envelopeCounts {\n      all\n      needsMySignature\n      waitingForOthers\n      completed\n      drafts\n      expiredOrDeclined\n    }\n  }\n": types.EnvelopeCountsDocument,
    "\n  query Notifications {\n    notifications {\n      id\n      kind\n      envelopeId\n      envelopeTitle\n      signerName\n      recipientEmail\n      expiresAt\n      subject\n      readAt\n      createdAt\n    }\n  }\n": types.NotificationsDocument,
    "\n  query UnreadNotificationCount {\n    unreadNotificationCount\n  }\n": types.UnreadNotificationCountDocument,
    "\n  mutation MarkNotificationsRead($ids: [ID!]!) {\n    markNotificationsRead(ids: $ids)\n  }\n": types.MarkNotificationsReadDocument,
    "\n  mutation MarkAllNotificationsRead {\n    markAllNotificationsRead\n  }\n": types.MarkAllNotificationsReadDocument,
    "\n  query Organization {\n    organization {\n      id\n      name\n      brandColour\n      logoUrl\n      settings {\n        defaultExpiryDays\n        remindersEnabled\n        reminderIntervalDays\n        requireTwoFactor\n      }\n    }\n  }\n": types.OrganizationDocument,
    "\n  query Members($search: String) {\n    members(search: $search) {\n      userId\n      name\n      email\n      role\n      twoFactorEnabled\n      lastSignInAt\n      joinedAt\n    }\n  }\n": types.MembersDocument,
    "\n  query Invitations {\n    invitations {\n      id\n      email\n      role\n      invitedByName\n      expiresAt\n      expired\n      resendCount\n    }\n  }\n": types.InvitationsDocument,
    "\n  mutation InviteMembers($input: InviteMembersInput!) {\n    inviteMembers(input: $input) {\n      invited\n      alreadyMember\n      alreadyInvited\n    }\n  }\n": types.InviteMembersDocument,
    "\n  mutation ResendInvitation($id: ID!) {\n    resendInvitation(id: $id)\n  }\n": types.ResendInvitationDocument,
    "\n  mutation RevokeInvitation($id: ID!) {\n    revokeInvitation(id: $id)\n  }\n": types.RevokeInvitationDocument,
    "\n  mutation ChangeMemberRole($userId: ID!, $role: MemberRole!) {\n    changeMemberRole(userId: $userId, role: $role) {\n      userId\n      role\n    }\n  }\n": types.ChangeMemberRoleDocument,
    "\n  mutation RemoveMember($userId: ID!, $handOverTo: ID!) {\n    removeMember(userId: $userId, handOverTo: $handOverTo)\n  }\n": types.RemoveMemberDocument,
    "\n  mutation LeaveOrganization($handOverTo: ID) {\n    leaveOrganization(handOverTo: $handOverTo)\n  }\n": types.LeaveOrganizationDocument,
    "\n  mutation TransferOwnership($userId: ID!) {\n    transferOwnership(userId: $userId)\n  }\n": types.TransferOwnershipDocument,
    "\n  mutation CreateOrganization($name: String!) {\n    createOrganization(name: $name) {\n      id\n      name\n      role\n    }\n  }\n": types.CreateOrganizationDocument,
    "\n  mutation UpdateOrganizationSettings($input: UpdateOrganizationSettingsInput!) {\n    updateOrganizationSettings(input: $input) {\n      id\n      name\n      brandColour\n      logoUrl\n      settings {\n        defaultExpiryDays\n        remindersEnabled\n        reminderIntervalDays\n        requireTwoFactor\n      }\n    }\n  }\n": types.UpdateOrganizationSettingsDocument,
    "\n  mutation UpdateBranding($colour: String) {\n    updateBranding(colour: $colour) {\n      id\n      brandColour\n      logoUrl\n    }\n  }\n": types.UpdateBrandingDocument,
    "\n  query TemplateList($filter: TemplateFilterInput) {\n    templates(filter: $filter) {\n      id\n      name\n      description\n      shared\n      ownerId\n      ownerName\n      updatedAt\n      timesUsed\n      documentCount\n      gaps\n      canEdit\n      roleSummaries {\n        id\n        key\n        name\n        type\n      }\n    }\n  }\n": types.TemplateListDocument,
    "\n  query TemplateDetail($id: ID!) {\n    template(id: $id) {\n      id\n      name\n      description\n      shared\n      ownerId\n      ownerName\n      defaultSubject\n      defaultMessage\n      expiryDays\n      reminderEnabled\n      reminderIntervalDays\n      routingEnabled\n      timesUsed\n      updatedAt\n      documentCount\n      gaps\n      canEdit\n      documents {\n        id\n        name\n        order\n        pageCount\n        pages {\n          width\n          height\n        }\n        hasExistingSignatures\n      }\n      roles {\n        id\n        key\n        name\n        type\n        routingOrder\n        verificationMethod\n        fixedName\n        fixedEmail\n        fixedPhone\n        colour\n      }\n      fields {\n        id\n        documentId\n        roleId\n        type\n        page\n        x\n        y\n        width\n        height\n        required\n        label\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        options\n      }\n      senderFields {\n        id\n        documentId\n        key\n        type\n        page\n        x\n        y\n        width\n        height\n        label\n        required\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        multiline\n        minValue\n        maxValue\n        decimals\n        options\n        defaultValue\n      }\n    }\n  }\n": types.TemplateDetailDocument,
    "\n  query TemplatePageImage($documentId: ID!, $page: Int!) {\n    templatePageImageUrl(documentId: $documentId, page: $page)\n  }\n": types.TemplatePageImageDocument,
    "\n  mutation CreateTemplate($input: CreateTemplateInput!) {\n    createTemplate(input: $input)\n  }\n": types.CreateTemplateDocument,
    "\n  mutation UpdateTemplate($id: ID!, $input: UpdateTemplateInput!) {\n    updateTemplate(id: $id, input: $input)\n  }\n": types.UpdateTemplateDocument,
    "\n  mutation RenameTemplateDocument($id: ID!, $name: String!) {\n    renameTemplateDocument(id: $id, name: $name)\n  }\n": types.RenameTemplateDocumentDocument,
    "\n  mutation RemoveTemplateDocument($id: ID!) {\n    removeTemplateDocument(id: $id)\n  }\n": types.RemoveTemplateDocumentDocument,
    "\n  mutation ReorderTemplateDocuments($templateId: ID!, $documentIds: [ID!]!) {\n    reorderTemplateDocuments(templateId: $templateId, documentIds: $documentIds)\n  }\n": types.ReorderTemplateDocumentsDocument,
    "\n  mutation AddTemplateRole($templateId: ID!, $input: TemplateRoleInput!) {\n    addTemplateRole(templateId: $templateId, input: $input)\n  }\n": types.AddTemplateRoleDocument,
    "\n  mutation UpdateTemplateRole($id: ID!, $input: TemplateRolePatchInput!) {\n    updateTemplateRole(id: $id, input: $input)\n  }\n": types.UpdateTemplateRoleDocument,
    "\n  mutation RemoveTemplateRole($id: ID!) {\n    removeTemplateRole(id: $id)\n  }\n": types.RemoveTemplateRoleDocument,
    "\n  mutation UpsertTemplateFields($templateId: ID!, $fields: [TemplateFieldInput!]!) {\n    upsertTemplateFields(templateId: $templateId, fields: $fields)\n  }\n": types.UpsertTemplateFieldsDocument,
    "\n  mutation UpsertTemplateSenderFields($templateId: ID!, $fields: [SenderFieldInput!]!) {\n    upsertTemplateSenderFields(templateId: $templateId, fields: $fields) {\n      id\n      key\n    }\n  }\n": types.UpsertTemplateSenderFieldsDocument,
    "\n  mutation DeleteTemplateFields($templateId: ID!, $ids: [ID!]!) {\n    deleteTemplateFields(templateId: $templateId, ids: $ids)\n  }\n": types.DeleteTemplateFieldsDocument,
    "\n  mutation SetTemplateShared($id: ID!, $shared: Boolean!) {\n    setTemplateShared(id: $id, shared: $shared)\n  }\n": types.SetTemplateSharedDocument,
    "\n  mutation DuplicateTemplate($id: ID!) {\n    duplicateTemplate(id: $id)\n  }\n": types.DuplicateTemplateDocument,
    "\n  mutation SaveEnvelopeAsTemplate($envelopeId: ID!, $input: CreateTemplateInput!) {\n    saveEnvelopeAsTemplate(envelopeId: $envelopeId, input: $input)\n  }\n": types.SaveEnvelopeAsTemplateDocument,
    "\n  mutation DeleteTemplate($id: ID!) {\n    deleteTemplate(id: $id)\n  }\n": types.DeleteTemplateDocument,
    "\n  mutation UseTemplate($id: ID!, $input: UseTemplateInput!) {\n    useTemplate(id: $id, input: $input) {\n      envelopeId\n      droppedRoles {\n        key\n        name\n        fieldCount\n      }\n    }\n  }\n": types.UseTemplateDocument,
    "\n  query Me {\n    me {\n      id\n      name\n      email\n      twoFactorEnabled\n      twoFactorRequired\n      activeOrganizationId\n      organizations {\n        id\n        name\n        role\n      }\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n      smsAvailable\n    }\n  }\n": types.MeDocument,
};

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 *
 *
 * @example
 * ```ts
 * const query = graphql(`query GetUser($id: ID!) { user(id: $id) { name } }`);
 * ```
 *
 * The query argument is unknown!
 * Please regenerate the types.
 */
export function graphql(source: string): unknown;

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateProfile($input: UpdateProfileInput!) {\n    updateProfile(input: $input) {\n      id\n      name\n      email\n      twoFactorEnabled\n      twoFactorRequired\n      activeOrganizationId\n      organizations {\n        id\n        name\n        role\n      }\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n      smsAvailable\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateProfile($input: UpdateProfileInput!) {\n    updateProfile(input: $input) {\n      id\n      name\n      email\n      twoFactorEnabled\n      twoFactorRequired\n      activeOrganizationId\n      organizations {\n        id\n        name\n        role\n      }\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n      smsAvailable\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateNotificationPreferences($input: NotificationPreferencesInput!) {\n    updateNotificationPreferences(input: $input) {\n      id\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateNotificationPreferences($input: NotificationPreferencesInput!) {\n    updateNotificationPreferences(input: $input) {\n      id\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query SecurityEvents {\n    securityEvents {\n      id\n      type\n      ip\n      userAgent\n      occurredAt\n    }\n  }\n"): (typeof documents)["\n  query SecurityEvents {\n    securityEvents {\n      id\n      type\n      ip\n      userAgent\n      occurredAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query SavedSignatures {\n    savedSignatures {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n"): (typeof documents)["\n  query SavedSignatures {\n    savedSignatures {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SaveSignature($input: SaveSignatureInput!) {\n    saveSignature(input: $input) {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation SaveSignature($input: SaveSignatureInput!) {\n    saveSignature(input: $input) {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteSignature($kind: SignatureKind!) {\n    deleteSignature(kind: $kind) {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation DeleteSignature($kind: SignatureKind!) {\n    deleteSignature(kind: $kind) {\n      signature {\n        method\n        imageUrl\n      }\n      initials {\n        method\n        imageUrl\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ApiKeys {\n    apiKeys {\n      id\n      name\n      mode\n      prefix\n      scopes\n      sendAs {\n        userId\n        name\n        active\n      }\n      createdBy {\n        userId\n        name\n      }\n      createdAt\n      lastUsedAt\n      revokedAt\n    }\n  }\n"): (typeof documents)["\n  query ApiKeys {\n    apiKeys {\n      id\n      name\n      mode\n      prefix\n      scopes\n      sendAs {\n        userId\n        name\n        active\n      }\n      createdBy {\n        userId\n        name\n      }\n      createdAt\n      lastUsedAt\n      revokedAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query IntegrationEvents {\n    integrationEvents {\n      id\n      type\n      actorName\n      ip\n      subject\n      occurredAt\n    }\n  }\n"): (typeof documents)["\n  query IntegrationEvents {\n    integrationEvents {\n      id\n      type\n      actorName\n      ip\n      subject\n      occurredAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateApiKey($input: CreateApiKeyInput!) {\n    createApiKey(input: $input) {\n      secret\n      key {\n        id\n        prefix\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation CreateApiKey($input: CreateApiKeyInput!) {\n    createApiKey(input: $input) {\n      secret\n      key {\n        id\n        prefix\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RenameApiKey($id: ID!, $name: String!) {\n    renameApiKey(id: $id, name: $name) {\n      id\n      name\n    }\n  }\n"): (typeof documents)["\n  mutation RenameApiKey($id: ID!, $name: String!) {\n    renameApiKey(id: $id, name: $name) {\n      id\n      name\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeApiKeySendAs($id: ID!, $userId: ID!) {\n    changeApiKeySendAs(id: $id, userId: $userId) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation ChangeApiKeySendAs($id: ID!, $userId: ID!) {\n    changeApiKeySendAs(id: $id, userId: $userId) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RevokeApiKey($id: ID!) {\n    revokeApiKey(id: $id) {\n      id\n      revokedAt\n    }\n  }\n"): (typeof documents)["\n  mutation RevokeApiKey($id: ID!) {\n    revokeApiKey(id: $id) {\n      id\n      revokedAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Webhooks {\n    webhooks {\n      id\n      url\n      description\n      events\n      modes\n      status\n      failingSince\n      lastSuccessAt\n      disabledAt\n      previousSecretExpiresAt\n      createdAt\n    }\n  }\n"): (typeof documents)["\n  query Webhooks {\n    webhooks {\n      id\n      url\n      description\n      events\n      modes\n      status\n      failingSince\n      lastSuccessAt\n      disabledAt\n      previousSecretExpiresAt\n      createdAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query WebhookDeliveries($webhookId: ID!, $cursor: String) {\n    webhookDeliveries(webhookId: $webhookId, limit: 25, cursor: $cursor) {\n      nextCursor\n      items {\n        id\n        eventId\n        type\n        livemode\n        status\n        attempts\n        lastStatus\n        lastError\n        lastDurationMs\n        nextAttemptAt\n        deliveredAt\n        createdAt\n      }\n    }\n  }\n"): (typeof documents)["\n  query WebhookDeliveries($webhookId: ID!, $cursor: String) {\n    webhookDeliveries(webhookId: $webhookId, limit: 25, cursor: $cursor) {\n      nextCursor\n      items {\n        id\n        eventId\n        type\n        livemode\n        status\n        attempts\n        lastStatus\n        lastError\n        lastDurationMs\n        nextAttemptAt\n        deliveredAt\n        createdAt\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateWebhook($input: WebhookInput!) {\n    createWebhook(input: $input) {\n      secret\n      webhook {\n        id\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation CreateWebhook($input: WebhookInput!) {\n    createWebhook(input: $input) {\n      secret\n      webhook {\n        id\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateWebhook($id: ID!, $input: WebhookInput!) {\n    updateWebhook(id: $id, input: $input) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateWebhook($id: ID!, $input: WebhookInput!) {\n    updateWebhook(id: $id, input: $input) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetWebhookActive($id: ID!, $active: Boolean!) {\n    setWebhookActive(id: $id, active: $active) {\n      id\n      status\n    }\n  }\n"): (typeof documents)["\n  mutation SetWebhookActive($id: ID!, $active: Boolean!) {\n    setWebhookActive(id: $id, active: $active) {\n      id\n      status\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteWebhook($id: ID!) {\n    deleteWebhook(id: $id)\n  }\n"): (typeof documents)["\n  mutation DeleteWebhook($id: ID!) {\n    deleteWebhook(id: $id)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RotateWebhookSecret($id: ID!) {\n    rotateWebhookSecret(id: $id) {\n      secret\n      webhook {\n        id\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation RotateWebhookSecret($id: ID!) {\n    rotateWebhookSecret(id: $id) {\n      secret\n      webhook {\n        id\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation TestWebhook($id: ID!) {\n    testWebhook(id: $id) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation TestWebhook($id: ID!) {\n    testWebhook(id: $id) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ReplayWebhookDelivery($webhookId: ID!, $deliveryId: ID!) {\n    replayWebhookDelivery(webhookId: $webhookId, deliveryId: $deliveryId) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation ReplayWebhookDelivery($webhookId: ID!, $deliveryId: ID!) {\n    replayWebhookDelivery(webhookId: $webhookId, deliveryId: $deliveryId) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query EnvelopeWorkspace($id: ID!) {\n    envelope(id: $id) {\n      id\n      title\n      subject\n      message\n      status\n      senderId\n      routingEnabled\n      expiryDays\n      expiresAt\n      reminderEnabled\n      reminderIntervalDays\n      sentAt\n      completedAt\n      voidedAt\n      voidReason\n      lastActivityAt\n      sourceTemplateId\n      sourceTemplateName\n      draftDeletesAt\n      allowedActions\n      canSign\n      sendIssues {\n        code\n        recipientId\n        nombre\n        email\n        min\n        max\n        key\n        campo\n        caracteres\n      }\n      documents {\n        id\n        name\n        order\n        pageCount\n        pages {\n          width\n          height\n        }\n        hasExistingSignatures\n      }\n      recipients {\n        id\n        type\n        name\n        email\n        phone\n        routingOrder\n        verificationMethod\n        status\n        colour\n        sentAt\n        viewedAt\n        signedAt\n        declinedAt\n        declineReason\n        lastReminderAt\n        deliveryStatus\n      }\n      fields {\n        id\n        documentId\n        recipientId\n        type\n        page\n        x\n        y\n        width\n        height\n        required\n        label\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        options\n      }\n      senderFields {\n        id\n        documentId\n        key\n        type\n        page\n        x\n        y\n        width\n        height\n        label\n        required\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        multiline\n        minValue\n        maxValue\n        decimals\n        options\n        defaultValue\n        value\n      }\n      auditTrail {\n        id\n        type\n        occurredAt\n        actorKind\n        actorName\n        ip\n        userAgent\n        recipientId\n      }\n      auditChainValid\n      sealing {\n        status\n        sealedAt\n        verificationCode\n      }\n    }\n  }\n"): (typeof documents)["\n  query EnvelopeWorkspace($id: ID!) {\n    envelope(id: $id) {\n      id\n      title\n      subject\n      message\n      status\n      senderId\n      routingEnabled\n      expiryDays\n      expiresAt\n      reminderEnabled\n      reminderIntervalDays\n      sentAt\n      completedAt\n      voidedAt\n      voidReason\n      lastActivityAt\n      sourceTemplateId\n      sourceTemplateName\n      draftDeletesAt\n      allowedActions\n      canSign\n      sendIssues {\n        code\n        recipientId\n        nombre\n        email\n        min\n        max\n        key\n        campo\n        caracteres\n      }\n      documents {\n        id\n        name\n        order\n        pageCount\n        pages {\n          width\n          height\n        }\n        hasExistingSignatures\n      }\n      recipients {\n        id\n        type\n        name\n        email\n        phone\n        routingOrder\n        verificationMethod\n        status\n        colour\n        sentAt\n        viewedAt\n        signedAt\n        declinedAt\n        declineReason\n        lastReminderAt\n        deliveryStatus\n      }\n      fields {\n        id\n        documentId\n        recipientId\n        type\n        page\n        x\n        y\n        width\n        height\n        required\n        label\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        options\n      }\n      senderFields {\n        id\n        documentId\n        key\n        type\n        page\n        x\n        y\n        width\n        height\n        label\n        required\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        multiline\n        minValue\n        maxValue\n        decimals\n        options\n        defaultValue\n        value\n      }\n      auditTrail {\n        id\n        type\n        occurredAt\n        actorKind\n        actorName\n        ip\n        userAgent\n        recipientId\n      }\n      auditChainValid\n      sealing {\n        status\n        sealedAt\n        verificationCode\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query PageImage($documentId: ID!, $page: Int!) {\n    pageImageUrl(documentId: $documentId, page: $page)\n  }\n"): (typeof documents)["\n  query PageImage($documentId: ID!, $page: Int!) {\n    pageImageUrl(documentId: $documentId, page: $page)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query RecipientSuggestions($query: String!) {\n    recipientSuggestions(query: $query) {\n      name\n      email\n    }\n  }\n"): (typeof documents)["\n  query RecipientSuggestions($query: String!) {\n    recipientSuggestions(query: $query) {\n      name\n      email\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateDraft($input: CreateEnvelopeInput) {\n    createEnvelope(input: $input) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation CreateDraft($input: CreateEnvelopeInput) {\n    createEnvelope(input: $input) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateEnvelope($id: ID!, $input: UpdateEnvelopeInput!) {\n    updateEnvelope(id: $id, input: $input) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateEnvelope($id: ID!, $input: UpdateEnvelopeInput!) {\n    updateEnvelope(id: $id, input: $input) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteDraft($id: ID!) {\n    deleteDraft(id: $id)\n  }\n"): (typeof documents)["\n  mutation DeleteDraft($id: ID!) {\n    deleteDraft(id: $id)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetRoutingEnabled($envelopeId: ID!, $enabled: Boolean!) {\n    setRoutingEnabled(envelopeId: $envelopeId, enabled: $enabled) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation SetRoutingEnabled($envelopeId: ID!, $enabled: Boolean!) {\n    setRoutingEnabled(envelopeId: $envelopeId, enabled: $enabled) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ReorderDocuments($envelopeId: ID!, $documentIds: [ID!]!) {\n    reorderDocuments(envelopeId: $envelopeId, documentIds: $documentIds) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation ReorderDocuments($envelopeId: ID!, $documentIds: [ID!]!) {\n    reorderDocuments(envelopeId: $envelopeId, documentIds: $documentIds) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RenameDocument($id: ID!, $name: String!) {\n    renameDocument(id: $id, name: $name) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation RenameDocument($id: ID!, $name: String!) {\n    renameDocument(id: $id, name: $name) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RemoveDocument($id: ID!) {\n    removeDocument(id: $id) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation RemoveDocument($id: ID!) {\n    removeDocument(id: $id) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation AddRecipient($envelopeId: ID!, $input: RecipientInput!) {\n    addRecipient(envelopeId: $envelopeId, input: $input) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation AddRecipient($envelopeId: ID!, $input: RecipientInput!) {\n    addRecipient(envelopeId: $envelopeId, input: $input) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation AddSelfAsSigner($envelopeId: ID!) {\n    addSelfAsSigner(envelopeId: $envelopeId) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation AddSelfAsSigner($envelopeId: ID!) {\n    addSelfAsSigner(envelopeId: $envelopeId) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateRecipient($id: ID!, $input: RecipientPatchInput!) {\n    updateRecipient(id: $id, input: $input) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateRecipient($id: ID!, $input: RecipientPatchInput!) {\n    updateRecipient(id: $id, input: $input) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RemoveRecipient($id: ID!) {\n    removeRecipient(id: $id) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation RemoveRecipient($id: ID!) {\n    removeRecipient(id: $id) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpsertFields($envelopeId: ID!, $fields: [FieldInput!]!) {\n    upsertFields(envelopeId: $envelopeId, fields: $fields) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation UpsertFields($envelopeId: ID!, $fields: [FieldInput!]!) {\n    upsertFields(envelopeId: $envelopeId, fields: $fields) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpsertSenderFields($envelopeId: ID!, $fields: [SenderFieldInput!]!) {\n    upsertSenderFields(envelopeId: $envelopeId, fields: $fields) {\n      id\n      key\n    }\n  }\n"): (typeof documents)["\n  mutation UpsertSenderFields($envelopeId: ID!, $fields: [SenderFieldInput!]!) {\n    upsertSenderFields(envelopeId: $envelopeId, fields: $fields) {\n      id\n      key\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetSenderFieldValues($envelopeId: ID!, $values: [SenderValueInput!]!) {\n    setSenderFieldValues(envelopeId: $envelopeId, values: $values) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation SetSenderFieldValues($envelopeId: ID!, $values: [SenderValueInput!]!) {\n    setSenderFieldValues(envelopeId: $envelopeId, values: $values) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteFields($envelopeId: ID!, $ids: [ID!]!) {\n    deleteFields(envelopeId: $envelopeId, ids: $ids)\n  }\n"): (typeof documents)["\n  mutation DeleteFields($envelopeId: ID!, $ids: [ID!]!) {\n    deleteFields(envelopeId: $envelopeId, ids: $ids)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SendEnvelope($id: ID!, $idempotencyKey: String!) {\n    sendEnvelope(id: $id, idempotencyKey: $idempotencyKey) {\n      notified\n    }\n  }\n"): (typeof documents)["\n  mutation SendEnvelope($id: ID!, $idempotencyKey: String!) {\n    sendEnvelope(id: $id, idempotencyKey: $idempotencyKey) {\n      notified\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RemindRecipient($id: ID!) {\n    remindRecipient(id: $id) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation RemindRecipient($id: ID!) {\n    remindRecipient(id: $id) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CorrectRecipient($id: ID!, $input: CorrectRecipientInput!) {\n    correctRecipient(id: $id, input: $input) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation CorrectRecipient($id: ID!, $input: CorrectRecipientInput!) {\n    correctRecipient(id: $id, input: $input) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ExtendExpiry($id: ID!, $date: String!) {\n    extendExpiry(id: $id, date: $date) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation ExtendExpiry($id: ID!, $date: String!) {\n    extendExpiry(id: $id, date: $date) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation VoidEnvelope($id: ID!, $reason: String!) {\n    voidEnvelope(id: $id, reason: $reason) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation VoidEnvelope($id: ID!, $reason: String!) {\n    voidEnvelope(id: $id, reason: $reason) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SealedDownloadUrl($envelopeId: ID!, $part: SealedPart!) {\n    sealedDownloadUrl(envelopeId: $envelopeId, part: $part)\n  }\n"): (typeof documents)["\n  mutation SealedDownloadUrl($envelopeId: ID!, $part: SealedPart!) {\n    sealedDownloadUrl(envelopeId: $envelopeId, part: $part)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DuplicateEnvelope($id: ID!) {\n    duplicateEnvelope(id: $id) {\n      id\n    }\n  }\n"): (typeof documents)["\n  mutation DuplicateEnvelope($id: ID!) {\n    duplicateEnvelope(id: $id) {\n      id\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query EnvelopeList($filter: EnvelopeFilterInput, $page: Int!, $pageSize: Int!) {\n    envelopes(filter: $filter, page: $page, pageSize: $pageSize) {\n      total\n      page\n      pageSize\n      items {\n        id\n        title\n        status\n        senderId\n        lastActivityAt\n        canSign\n        allowedActions\n        recipients {\n          id\n          name\n          email\n          type\n          status\n        }\n      }\n    }\n  }\n"): (typeof documents)["\n  query EnvelopeList($filter: EnvelopeFilterInput, $page: Int!, $pageSize: Int!) {\n    envelopes(filter: $filter, page: $page, pageSize: $pageSize) {\n      total\n      page\n      pageSize\n      items {\n        id\n        title\n        status\n        senderId\n        lastActivityAt\n        canSign\n        allowedActions\n        recipients {\n          id\n          name\n          email\n          type\n          status\n        }\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query EnvelopeCounts {\n    envelopeCounts {\n      all\n      needsMySignature\n      waitingForOthers\n      completed\n      drafts\n      expiredOrDeclined\n    }\n  }\n"): (typeof documents)["\n  query EnvelopeCounts {\n    envelopeCounts {\n      all\n      needsMySignature\n      waitingForOthers\n      completed\n      drafts\n      expiredOrDeclined\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Notifications {\n    notifications {\n      id\n      kind\n      envelopeId\n      envelopeTitle\n      signerName\n      recipientEmail\n      expiresAt\n      subject\n      readAt\n      createdAt\n    }\n  }\n"): (typeof documents)["\n  query Notifications {\n    notifications {\n      id\n      kind\n      envelopeId\n      envelopeTitle\n      signerName\n      recipientEmail\n      expiresAt\n      subject\n      readAt\n      createdAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query UnreadNotificationCount {\n    unreadNotificationCount\n  }\n"): (typeof documents)["\n  query UnreadNotificationCount {\n    unreadNotificationCount\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation MarkNotificationsRead($ids: [ID!]!) {\n    markNotificationsRead(ids: $ids)\n  }\n"): (typeof documents)["\n  mutation MarkNotificationsRead($ids: [ID!]!) {\n    markNotificationsRead(ids: $ids)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation MarkAllNotificationsRead {\n    markAllNotificationsRead\n  }\n"): (typeof documents)["\n  mutation MarkAllNotificationsRead {\n    markAllNotificationsRead\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Organization {\n    organization {\n      id\n      name\n      brandColour\n      logoUrl\n      settings {\n        defaultExpiryDays\n        remindersEnabled\n        reminderIntervalDays\n        requireTwoFactor\n      }\n    }\n  }\n"): (typeof documents)["\n  query Organization {\n    organization {\n      id\n      name\n      brandColour\n      logoUrl\n      settings {\n        defaultExpiryDays\n        remindersEnabled\n        reminderIntervalDays\n        requireTwoFactor\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Members($search: String) {\n    members(search: $search) {\n      userId\n      name\n      email\n      role\n      twoFactorEnabled\n      lastSignInAt\n      joinedAt\n    }\n  }\n"): (typeof documents)["\n  query Members($search: String) {\n    members(search: $search) {\n      userId\n      name\n      email\n      role\n      twoFactorEnabled\n      lastSignInAt\n      joinedAt\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Invitations {\n    invitations {\n      id\n      email\n      role\n      invitedByName\n      expiresAt\n      expired\n      resendCount\n    }\n  }\n"): (typeof documents)["\n  query Invitations {\n    invitations {\n      id\n      email\n      role\n      invitedByName\n      expiresAt\n      expired\n      resendCount\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation InviteMembers($input: InviteMembersInput!) {\n    inviteMembers(input: $input) {\n      invited\n      alreadyMember\n      alreadyInvited\n    }\n  }\n"): (typeof documents)["\n  mutation InviteMembers($input: InviteMembersInput!) {\n    inviteMembers(input: $input) {\n      invited\n      alreadyMember\n      alreadyInvited\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ResendInvitation($id: ID!) {\n    resendInvitation(id: $id)\n  }\n"): (typeof documents)["\n  mutation ResendInvitation($id: ID!) {\n    resendInvitation(id: $id)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RevokeInvitation($id: ID!) {\n    revokeInvitation(id: $id)\n  }\n"): (typeof documents)["\n  mutation RevokeInvitation($id: ID!) {\n    revokeInvitation(id: $id)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeMemberRole($userId: ID!, $role: MemberRole!) {\n    changeMemberRole(userId: $userId, role: $role) {\n      userId\n      role\n    }\n  }\n"): (typeof documents)["\n  mutation ChangeMemberRole($userId: ID!, $role: MemberRole!) {\n    changeMemberRole(userId: $userId, role: $role) {\n      userId\n      role\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RemoveMember($userId: ID!, $handOverTo: ID!) {\n    removeMember(userId: $userId, handOverTo: $handOverTo)\n  }\n"): (typeof documents)["\n  mutation RemoveMember($userId: ID!, $handOverTo: ID!) {\n    removeMember(userId: $userId, handOverTo: $handOverTo)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation LeaveOrganization($handOverTo: ID) {\n    leaveOrganization(handOverTo: $handOverTo)\n  }\n"): (typeof documents)["\n  mutation LeaveOrganization($handOverTo: ID) {\n    leaveOrganization(handOverTo: $handOverTo)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation TransferOwnership($userId: ID!) {\n    transferOwnership(userId: $userId)\n  }\n"): (typeof documents)["\n  mutation TransferOwnership($userId: ID!) {\n    transferOwnership(userId: $userId)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateOrganization($name: String!) {\n    createOrganization(name: $name) {\n      id\n      name\n      role\n    }\n  }\n"): (typeof documents)["\n  mutation CreateOrganization($name: String!) {\n    createOrganization(name: $name) {\n      id\n      name\n      role\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateOrganizationSettings($input: UpdateOrganizationSettingsInput!) {\n    updateOrganizationSettings(input: $input) {\n      id\n      name\n      brandColour\n      logoUrl\n      settings {\n        defaultExpiryDays\n        remindersEnabled\n        reminderIntervalDays\n        requireTwoFactor\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateOrganizationSettings($input: UpdateOrganizationSettingsInput!) {\n    updateOrganizationSettings(input: $input) {\n      id\n      name\n      brandColour\n      logoUrl\n      settings {\n        defaultExpiryDays\n        remindersEnabled\n        reminderIntervalDays\n        requireTwoFactor\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateBranding($colour: String) {\n    updateBranding(colour: $colour) {\n      id\n      brandColour\n      logoUrl\n    }\n  }\n"): (typeof documents)["\n  mutation UpdateBranding($colour: String) {\n    updateBranding(colour: $colour) {\n      id\n      brandColour\n      logoUrl\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query TemplateList($filter: TemplateFilterInput) {\n    templates(filter: $filter) {\n      id\n      name\n      description\n      shared\n      ownerId\n      ownerName\n      updatedAt\n      timesUsed\n      documentCount\n      gaps\n      canEdit\n      roleSummaries {\n        id\n        key\n        name\n        type\n      }\n    }\n  }\n"): (typeof documents)["\n  query TemplateList($filter: TemplateFilterInput) {\n    templates(filter: $filter) {\n      id\n      name\n      description\n      shared\n      ownerId\n      ownerName\n      updatedAt\n      timesUsed\n      documentCount\n      gaps\n      canEdit\n      roleSummaries {\n        id\n        key\n        name\n        type\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query TemplateDetail($id: ID!) {\n    template(id: $id) {\n      id\n      name\n      description\n      shared\n      ownerId\n      ownerName\n      defaultSubject\n      defaultMessage\n      expiryDays\n      reminderEnabled\n      reminderIntervalDays\n      routingEnabled\n      timesUsed\n      updatedAt\n      documentCount\n      gaps\n      canEdit\n      documents {\n        id\n        name\n        order\n        pageCount\n        pages {\n          width\n          height\n        }\n        hasExistingSignatures\n      }\n      roles {\n        id\n        key\n        name\n        type\n        routingOrder\n        verificationMethod\n        fixedName\n        fixedEmail\n        fixedPhone\n        colour\n      }\n      fields {\n        id\n        documentId\n        roleId\n        type\n        page\n        x\n        y\n        width\n        height\n        required\n        label\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        options\n      }\n      senderFields {\n        id\n        documentId\n        key\n        type\n        page\n        x\n        y\n        width\n        height\n        label\n        required\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        multiline\n        minValue\n        maxValue\n        decimals\n        options\n        defaultValue\n      }\n    }\n  }\n"): (typeof documents)["\n  query TemplateDetail($id: ID!) {\n    template(id: $id) {\n      id\n      name\n      description\n      shared\n      ownerId\n      ownerName\n      defaultSubject\n      defaultMessage\n      expiryDays\n      reminderEnabled\n      reminderIntervalDays\n      routingEnabled\n      timesUsed\n      updatedAt\n      documentCount\n      gaps\n      canEdit\n      documents {\n        id\n        name\n        order\n        pageCount\n        pages {\n          width\n          height\n        }\n        hasExistingSignatures\n      }\n      roles {\n        id\n        key\n        name\n        type\n        routingOrder\n        verificationMethod\n        fixedName\n        fixedEmail\n        fixedPhone\n        colour\n      }\n      fields {\n        id\n        documentId\n        roleId\n        type\n        page\n        x\n        y\n        width\n        height\n        required\n        label\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        options\n      }\n      senderFields {\n        id\n        documentId\n        key\n        type\n        page\n        x\n        y\n        width\n        height\n        label\n        required\n        placeholder\n        maxLength\n        style {\n          colour\n          bold\n          italic\n          size\n          align\n          font\n        }\n        multiline\n        minValue\n        maxValue\n        decimals\n        options\n        defaultValue\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query TemplatePageImage($documentId: ID!, $page: Int!) {\n    templatePageImageUrl(documentId: $documentId, page: $page)\n  }\n"): (typeof documents)["\n  query TemplatePageImage($documentId: ID!, $page: Int!) {\n    templatePageImageUrl(documentId: $documentId, page: $page)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateTemplate($input: CreateTemplateInput!) {\n    createTemplate(input: $input)\n  }\n"): (typeof documents)["\n  mutation CreateTemplate($input: CreateTemplateInput!) {\n    createTemplate(input: $input)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateTemplate($id: ID!, $input: UpdateTemplateInput!) {\n    updateTemplate(id: $id, input: $input)\n  }\n"): (typeof documents)["\n  mutation UpdateTemplate($id: ID!, $input: UpdateTemplateInput!) {\n    updateTemplate(id: $id, input: $input)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RenameTemplateDocument($id: ID!, $name: String!) {\n    renameTemplateDocument(id: $id, name: $name)\n  }\n"): (typeof documents)["\n  mutation RenameTemplateDocument($id: ID!, $name: String!) {\n    renameTemplateDocument(id: $id, name: $name)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RemoveTemplateDocument($id: ID!) {\n    removeTemplateDocument(id: $id)\n  }\n"): (typeof documents)["\n  mutation RemoveTemplateDocument($id: ID!) {\n    removeTemplateDocument(id: $id)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ReorderTemplateDocuments($templateId: ID!, $documentIds: [ID!]!) {\n    reorderTemplateDocuments(templateId: $templateId, documentIds: $documentIds)\n  }\n"): (typeof documents)["\n  mutation ReorderTemplateDocuments($templateId: ID!, $documentIds: [ID!]!) {\n    reorderTemplateDocuments(templateId: $templateId, documentIds: $documentIds)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation AddTemplateRole($templateId: ID!, $input: TemplateRoleInput!) {\n    addTemplateRole(templateId: $templateId, input: $input)\n  }\n"): (typeof documents)["\n  mutation AddTemplateRole($templateId: ID!, $input: TemplateRoleInput!) {\n    addTemplateRole(templateId: $templateId, input: $input)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpdateTemplateRole($id: ID!, $input: TemplateRolePatchInput!) {\n    updateTemplateRole(id: $id, input: $input)\n  }\n"): (typeof documents)["\n  mutation UpdateTemplateRole($id: ID!, $input: TemplateRolePatchInput!) {\n    updateTemplateRole(id: $id, input: $input)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RemoveTemplateRole($id: ID!) {\n    removeTemplateRole(id: $id)\n  }\n"): (typeof documents)["\n  mutation RemoveTemplateRole($id: ID!) {\n    removeTemplateRole(id: $id)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpsertTemplateFields($templateId: ID!, $fields: [TemplateFieldInput!]!) {\n    upsertTemplateFields(templateId: $templateId, fields: $fields)\n  }\n"): (typeof documents)["\n  mutation UpsertTemplateFields($templateId: ID!, $fields: [TemplateFieldInput!]!) {\n    upsertTemplateFields(templateId: $templateId, fields: $fields)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UpsertTemplateSenderFields($templateId: ID!, $fields: [SenderFieldInput!]!) {\n    upsertTemplateSenderFields(templateId: $templateId, fields: $fields) {\n      id\n      key\n    }\n  }\n"): (typeof documents)["\n  mutation UpsertTemplateSenderFields($templateId: ID!, $fields: [SenderFieldInput!]!) {\n    upsertTemplateSenderFields(templateId: $templateId, fields: $fields) {\n      id\n      key\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteTemplateFields($templateId: ID!, $ids: [ID!]!) {\n    deleteTemplateFields(templateId: $templateId, ids: $ids)\n  }\n"): (typeof documents)["\n  mutation DeleteTemplateFields($templateId: ID!, $ids: [ID!]!) {\n    deleteTemplateFields(templateId: $templateId, ids: $ids)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SetTemplateShared($id: ID!, $shared: Boolean!) {\n    setTemplateShared(id: $id, shared: $shared)\n  }\n"): (typeof documents)["\n  mutation SetTemplateShared($id: ID!, $shared: Boolean!) {\n    setTemplateShared(id: $id, shared: $shared)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DuplicateTemplate($id: ID!) {\n    duplicateTemplate(id: $id)\n  }\n"): (typeof documents)["\n  mutation DuplicateTemplate($id: ID!) {\n    duplicateTemplate(id: $id)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation SaveEnvelopeAsTemplate($envelopeId: ID!, $input: CreateTemplateInput!) {\n    saveEnvelopeAsTemplate(envelopeId: $envelopeId, input: $input)\n  }\n"): (typeof documents)["\n  mutation SaveEnvelopeAsTemplate($envelopeId: ID!, $input: CreateTemplateInput!) {\n    saveEnvelopeAsTemplate(envelopeId: $envelopeId, input: $input)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteTemplate($id: ID!) {\n    deleteTemplate(id: $id)\n  }\n"): (typeof documents)["\n  mutation DeleteTemplate($id: ID!) {\n    deleteTemplate(id: $id)\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation UseTemplate($id: ID!, $input: UseTemplateInput!) {\n    useTemplate(id: $id, input: $input) {\n      envelopeId\n      droppedRoles {\n        key\n        name\n        fieldCount\n      }\n    }\n  }\n"): (typeof documents)["\n  mutation UseTemplate($id: ID!, $input: UseTemplateInput!) {\n    useTemplate(id: $id, input: $input) {\n      envelopeId\n      droppedRoles {\n        key\n        name\n        fieldCount\n      }\n    }\n  }\n"];
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Me {\n    me {\n      id\n      name\n      email\n      twoFactorEnabled\n      twoFactorRequired\n      activeOrganizationId\n      organizations {\n        id\n        name\n        role\n      }\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n      smsAvailable\n    }\n  }\n"): (typeof documents)["\n  query Me {\n    me {\n      id\n      name\n      email\n      twoFactorEnabled\n      twoFactorRequired\n      activeOrganizationId\n      organizations {\n        id\n        name\n        role\n      }\n      notificationPreferences {\n        recipientSigned\n        envelopeCompleted\n        expiringSoon\n      }\n      smsAvailable\n    }\n  }\n"];

export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}

export type DocumentType<TDocumentNode extends DocumentNode<any, any>> = TDocumentNode extends DocumentNode<  infer TType,  any>  ? TType  : never;