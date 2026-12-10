import { Module } from '@nestjs/common';
import { InternalController } from './internal.controller';
import { MagentaModule } from '../magenta/magenta.module';

@Module({ imports: [MagentaModule], controllers: [InternalController] })
export class InternalModule {}
