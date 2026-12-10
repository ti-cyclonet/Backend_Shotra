import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { MagentaBridgeService } from './magenta-bridge.service';

@Module({
  imports: [NotificationsModule],
  providers: [MagentaBridgeService],
  exports: [MagentaBridgeService],
})
export class MagentaModule {}
