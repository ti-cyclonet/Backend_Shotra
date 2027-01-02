import { Module } from '@nestjs/common';
import { ContractsModule } from '../contracts/contracts.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RequestsModule } from '../requests/requests.module';
import { SeriesController } from './series.controller';
import { SeriesService } from './series.service';
import { SeriesSchedulerService } from './series-scheduler.service';

@Module({
  imports: [RequestsModule, ContractsModule, NotificationsModule],
  controllers: [SeriesController],
  providers: [SeriesService, SeriesSchedulerService],
  exports: [SeriesService],
})
export class SeriesModule {}
