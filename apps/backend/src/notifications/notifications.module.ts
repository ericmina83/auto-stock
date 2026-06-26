import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { EmailClient } from './email.client';
import { LineClient } from './line.client';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [HttpModule],
  providers: [LineClient, EmailClient, NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
