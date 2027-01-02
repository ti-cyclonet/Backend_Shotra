import { Module } from '@nestjs/common';
import { ContractsModule } from '../contracts/contracts.module';
import { IdentityModule } from '../identity/identity.module';
import { SafetyModule } from '../safety/safety.module';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

@Module({ imports: [ContractsModule, SafetyModule, IdentityModule], controllers: [SupportController], providers: [SupportService] })
export class SupportModule {}
