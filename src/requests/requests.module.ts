import { Module } from '@nestjs/common';
import { RequestsController } from './requests.controller';
import { RequestsService } from './requests.service';
import { RequestExpiryService } from './request-expiry.service';
import { RequestAlertsService } from './request-alerts.service';
import { RequestDispatchService } from './request-dispatch.service';
import { RequestQuestionsService } from './request-questions.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { RoutesModule } from '../routes/routes.module';
import { MagentaModule } from '../magenta/magenta.module';

@Module({
  imports: [NotificationsModule, RoutesModule, MagentaModule],
  controllers: [RequestsController],
  providers: [RequestsService, RequestExpiryService, RequestAlertsService, RequestDispatchService, RequestQuestionsService],
  exports: [RequestsService, RequestDispatchService],
})
export class RequestsModule {}
