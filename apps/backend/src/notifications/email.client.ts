import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';

@Injectable()
export class EmailClient {
  private readonly logger = new Logger(EmailClient.name);
  private transporter: Transporter | null = null;

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('SMTP_HOST') &&
      this.config.get<string>('SMTP_USER') &&
      this.config.get<string>('SMTP_PASS') &&
      this.config.get<string>('EMAIL_TO'),
    );
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.config.get<string>('SMTP_HOST'),
        port: this.config.get<number>('SMTP_PORT', 587),
        auth: {
          user: this.config.get<string>('SMTP_USER'),
          pass: this.config.get<string>('SMTP_PASS'),
        },
      });
    }
    return this.transporter;
  }

  async send(subject: string, text: string): Promise<void> {
    if (!this.isConfigured()) {
      this.logger.warn('SMTP not configured, skipping email notification');
      return;
    }
    await this.getTransporter().sendMail({
      from:
        this.config.get<string>('EMAIL_FROM') ??
        this.config.get<string>('SMTP_USER'),
      to: this.config.get<string>('EMAIL_TO'),
      subject,
      text,
    });
  }
}
