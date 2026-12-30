import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CreateSeriesDto } from './dto/create-series.dto';
import { SeriesService } from './series.service';

@Controller('series')
export class SeriesController {
  constructor(private readonly series: SeriesService) {}

  /** Mis series, como solicitante y como ofertante */
  @Get()
  list(@CurrentUser() user: any) {
    return this.series.list(user.userId);
  }

  /** Solicitante: repetir un trabajo terminado */
  @Post()
  create(@CurrentUser() user: any, @Body() dto: CreateSeriesDto) {
    return this.series.create(user.userId, dto);
  }

  /** Ofertante: confirmar la fecha de esta solicitud (queda el contrato firmado) */
  @Post('confirm/:requestId')
  confirm(@CurrentUser() user: any, @Param('requestId') requestId: string) {
    return this.series.confirm(user.userId, requestId);
  }

  /** Solicitante: saltar la próxima fecha */
  @Patch(':id/skip')
  skip(@CurrentUser() user: any, @Param('id') id: string, @Body('nextAt') nextAt?: string) {
    return this.series.skip(user.userId, id, nextAt);
  }

  @Patch(':id/pause')
  pause(@CurrentUser() user: any, @Param('id') id: string) {
    return this.series.pause(user.userId, id);
  }

  @Patch(':id/resume')
  resume(@CurrentUser() user: any, @Param('id') id: string) {
    return this.series.resume(user.userId, id);
  }

  /** Terminarla (solicitante) o dejar de atenderla (ofertante) */
  @Patch(':id/end')
  end(@CurrentUser() user: any, @Param('id') id: string) {
    return this.series.end(user.userId, id);
  }
}
