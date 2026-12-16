import { inject, Injectable } from '@angular/core';
import { graphql } from '../gql';
import { GraphqlClient } from '../graphql-client';

const NotificationsQuery = graphql(`
  query Notifications {
    notifications {
      id
      kind
      envelopeId
      envelopeTitle
      signerName
      recipientEmail
      expiresAt
      subject
      readAt
      createdAt
    }
  }
`);

const UnreadNotificationCountQuery = graphql(`
  query UnreadNotificationCount {
    unreadNotificationCount
  }
`);

const MarkNotificationsReadMutation = graphql(`
  mutation MarkNotificationsRead($ids: [ID!]!) {
    markNotificationsRead(ids: $ids)
  }
`);

const MarkAllNotificationsReadMutation = graphql(`
  mutation MarkAllNotificationsRead {
    markAllNotificationsRead
  }
`);

/** FR-07-050, FR-07-051: the member's notification bell. */
@Injectable({ providedIn: 'root' })
export class NotificationInbox {
  private readonly gql = inject(GraphqlClient);

  async list() {
    return (await this.gql.request(NotificationsQuery)).notifications;
  }

  async unreadCount(): Promise<number> {
    return (await this.gql.request(UnreadNotificationCountQuery)).unreadNotificationCount;
  }

  /** Returns the unread count left. */
  async markRead(ids: string[]): Promise<number> {
    if (ids.length === 0) return this.unreadCount();
    return (await this.gql.request(MarkNotificationsReadMutation, { ids })).markNotificationsRead;
  }

  async markAllRead(): Promise<number> {
    return (await this.gql.request(MarkAllNotificationsReadMutation)).markAllNotificationsRead;
  }
}
