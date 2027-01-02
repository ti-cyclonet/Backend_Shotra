import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { RequestsModule } from '../requests/requests.module';
import { SeriesModule } from '../series/series.module';
import { BlocksService } from './blocks.service';
import { ReportsService } from './reports.service';
import { SafetyController } from './safety.controller';

@Module({
  imports: [NotificationsModule, RequestsModule, SeriesModule],
  controllers: [SafetyController],
  providers: [BlocksService, ReportsService],
  exports: [ReportsService],
})
export class SafetyModule {}
