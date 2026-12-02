import { Module } from '@nestjs/common';
import { CommissionsController } from './commissions.controller';
import { CommissionsService } from './commissions.service';
import { CommissionBillingService } from './commission-billing.service';
import { AuthorizaClient } from './authoriza.client';
import { CommissionSchemeSource } from './commission-scheme.source';

@Module({
  controllers: [CommissionsController],
  providers: [CommissionsService, CommissionBillingService, AuthorizaClient, CommissionSchemeSource],
  exports: [CommissionsService],
})
export class CommissionsModule {}
