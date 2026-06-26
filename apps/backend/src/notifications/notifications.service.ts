import { Injectable, Logger } from '@nestjs/common';
import { ScreenHitCandidate } from '@auto-stock/shared';
import { EmailClient } from './email.client';
import { LineClient } from './line.client';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly lineClient: LineClient,
    private readonly emailClient: EmailClient,
  ) {}

  async notify(screenKey: string, hits: ScreenHitCandidate[]): Promise<void> {
    if (hits.length === 0) {
      this.logger.log(`No hits for "${screenKey}", skipping notifications`);
      return;
    }

    const lines = hits
      .map((hit) => `${hit.code} ${hit.name}: ${hit.metricValue}`)
      .join('\n');
    const subject = `[auto-stock] ${screenKey}: ${hits.length} 個標的`;
    const message = `${subject}\n${lines}`;

    const results = await Promise.allSettled([
      this.lineClient.push(message),
      this.emailClient.send(subject, message),
    ]);

    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const channel = index === 0 ? 'LINE' : 'Email';
        this.logger.error(
          `Failed to send ${channel} notification: ${result.reason}`,
        );
      }
    });
  }
}
