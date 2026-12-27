import { Module } from '@nestjs/common';
import { ContractsController } from './contracts.controller';
import { ContractsService } from './contracts.service';
import { ContractDisputesService } from './contract-disputes.service';
import { ContractClosingService } from './contract-closing.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { CommissionsModule } from '../commissions/commissions.module';
import { MagentaModule } from '../magenta/magenta.module';

@Module({
  imports: [NotificationsModule, CommissionsModule, MagentaModule],
  controllers: [ContractsController],
  providers: [ContractsService, ContractDisputesService, ContractClosingService],
  exports: [ContractsService, ContractDisputesService],
})
export class ContractsModule {}
