import { Injectable, Logger } from '@nestjs/common';
import { ScreenHitCandidate, SupportAnalysis } from '@auto-stock/shared';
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
    await this.dispatch(subject, `${subject}\n${lines}`);
  }

  /** Alerts on quality stocks currently sitting on technical support. */
  async notifySupport(analyses: SupportAnalysis[]): Promise<void> {
    if (analyses.length === 0) {
      this.logger.log('No stocks at support, skipping notifications');
      return;
    }

    const lines = analyses
      .map((a) => {
        const support = a.nearestSupport;
        const detail = support
          ? `支撐 ${support.price} (強度 ${support.strength}, 距 ${support.distancePct}%)`
          : '';
        return `${a.code} ${a.name}: 現價 ${a.currentPrice} ${detail}`.trim();
      })
      .join('\n');
    const subject = `[auto-stock] 優質股觸及支撐: ${analyses.length} 個標的`;
    await this.dispatch(subject, `${subject}\n${lines}`);
  }

  /** Fans a message out to every channel, logging (not throwing on) per-channel failures. */
  private async dispatch(subject: string, message: string): Promise<void> {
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
