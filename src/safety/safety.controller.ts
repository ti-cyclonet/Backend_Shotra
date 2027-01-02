import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReportUserDto } from './dto/report-user.dto';
import { BlocksService } from './blocks.service';
import { ReportsService } from './reports.service';

@Controller('safety')
export class SafetyController {
  constructor(
    private readonly blocks: BlocksService,
    private readonly reports: ReportsService,
  ) {}

  /** Personas que bloqueé */
  @Get('blocks')
  list(@CurrentUser() user: any) {
    return this.blocks.list(user.userId);
  }

  /** ¿La tengo bloqueada? ¿Hay un servicio en curso con ella? */
  @Get('blocks/:profileId')
  status(@CurrentUser() user: any, @Param('profileId') profileId: string) {
    return this.blocks.status(user.userId, profileId);
  }

  @Post('blocks/:profileId')
  block(@CurrentUser() user: any, @Param('profileId') profileId: string) {
    return this.blocks.block(user.userId, profileId);
  }

  @Delete('blocks/:profileId')
  unblock(@CurrentUser() user: any, @Param('profileId') profileId: string) {
    return this.blocks.unblock(user.userId, profileId);
  }

  /** Reportar a una persona ante soporte (y, si se pide, bloquearla) */
  @Post('reports')
  async report(@CurrentUser() user: any, @Body() dto: ReportUserDto) {
    await this.reports.create(user.userId, dto);
    if (dto.block) await this.blocks.block(user.userId, dto.profileId);
    return { message: 'Recibimos tu reporte.' };
  }
}
