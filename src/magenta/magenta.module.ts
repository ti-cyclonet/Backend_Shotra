import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { MagentaBridgeService } from './magenta-bridge.service';
import { EquipmentTypesController } from './equipment-types.controller';

@Module({
  imports: [NotificationsModule],
  controllers: [EquipmentTypesController],
  providers: [MagentaBridgeService],
  exports: [MagentaBridgeService],
})
export class MagentaModule {}
