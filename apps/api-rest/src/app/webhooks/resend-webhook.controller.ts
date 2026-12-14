import {
  Controller,
  Headers,
  HttpCode,
  Inject,
  Logger,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import {
  deliveryEventOf,
  DeliveryTracker,
  verifyResendWebhook,
  WebhookSignatureInvalid,
} from '@signatrak/server/notifications';
import type { IncomingMessage } from 'node:http';

/**
 * FR-07-020: Resend reports delivery, delays, bounces and complaints here.
 * Verified by its Svix signature over the raw body; unknown messages and
 * untracked event types are acknowledged so Resend stops retrying.
 */
@ApiExcludeController()
@SkipThrottle()
@Controller('webhooks/resend')
export class ResendWebhookController {
  private readonly logger = new Logger(ResendWebhookController.name);

  constructor(
    @Inject(SERVER_ENV) private readonly env: Pick<ServerEnv, 'RESEND_WEBHOOK_SECRET'>,
    private readonly tracker: DeliveryTracker,
  ) {}

  @Post()
  @HttpCode(204)
  async receive(
    @Req() req: RawBodyRequest<IncomingMessage>,
    @Headers('svix-id') id?: string,
    @Headers('svix-timestamp') timestamp?: string,
    @Headers('svix-signature') signature?: string,
  ): Promise<void> {
    const secret = this.env.RESEND_WEBHOOK_SECRET;
    if (!secret) throw new NotFoundException();
    let event;
    try {
      event = verifyResendWebhook(
        secret,
        { id, timestamp, signature },
        req.rawBody ?? Buffer.alloc(0),
      );
    } catch (error) {
      if (error instanceof WebhookSignatureInvalid) throw new UnauthorizedException();
      throw error;
    }
    const kind = deliveryEventOf(event.type);
    const messageId = event.data?.email_id;
    if (!kind || !messageId) return;
    const result = await this.tracker.record(messageId, kind, {
      reason: event.data?.bounce?.type,
      at: event.created_at ? new Date(event.created_at) : undefined,
    });
    if (result === 'unknown')
      this.logger.warn(`Resend ${event.type} for unknown message ${messageId}`);
  }
}
