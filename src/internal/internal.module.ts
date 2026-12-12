import { Module } from '@nestjs/common';
import { InternalController } from './internal.controller';
import { MagentaModule } from '../magenta/magenta.module';
import { PortfolioModule } from '../portfolio/portfolio.module';

@Module({ imports: [MagentaModule, PortfolioModule], controllers: [InternalController] })
export class InternalModule {}
