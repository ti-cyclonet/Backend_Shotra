import { Module } from '@nestjs/common';
import { ContractsModule } from '../contracts/contracts.module';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

@Module({ imports: [ContractsModule], controllers: [SupportController], providers: [SupportService] })
export class SupportModule {}
