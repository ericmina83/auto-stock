import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';

const LINE_PUSH_URL = 'https://api.line.me/v2/bot/message/push';

@Injectable()
export class LineClient {
  private readonly logger = new Logger(LineClient.name);

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}

  isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('LINE_CHANNEL_ACCESS_TOKEN') &&
      this.config.get<string>('LINE_TARGET_ID'),
    );
  }

  async push(message: string): Promise<void> {
    const token = this.config.get<string>('LINE_CHANNEL_ACCESS_TOKEN');
    const to = this.config.get<string>('LINE_TARGET_ID');
    if (!token || !to) {
      this.logger.warn('LINE not configured, skipping push notification');
      return;
    }
    await firstValueFrom(
      this.http.post(
        LINE_PUSH_URL,
        { to, messages: [{ type: 'text', text: message }] },
        { headers: { Authorization: `Bearer ${token}` } },
      ),
    );
  }
}
