import { Body, Controller, ForbiddenException, Get, Header, Param, Post, Query } from '@nestjs/common';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ContractDisputesService } from '../contracts/contract-disputes.service';
import { isSupportUser } from '../contracts/disputes';
import { NoteDto, ResolveIdentityDto } from '../identity/dto/identity.dto';
import { IdentityService } from '../identity/identity.service';
import { ReportsService } from '../safety/reports.service';
import { SupportService } from './support.service';

export class ResolveDisputeDto {
  @IsIn(['COMPLETE', 'CANCEL'])
  outcome: 'COMPLETE' | 'CANCEL';

  @IsString()
  @MinLength(10, { message: 'Explica la decisión a las dos partes (mínimo 10 caracteres)' })
  @MaxLength(1000)
  note: string;
}

export class ResolveReportDto {
  @IsIn(['WARN', 'DISMISS'])
  outcome: 'WARN' | 'DISMISS';

  @IsString()
  @MinLength(10, { message: 'Explica la decisión (mínimo 10 caracteres)' })
  @MaxLength(1000)
  note: string;
}

/** Soporte de Shotra: solo los usuarios de SHOTRA_SUPPORT_USER_IDS. */
@Controller('support')
export class SupportController {
  constructor(
    private readonly support: SupportService,
    private readonly disputes: ContractDisputesService,
    private readonly reports: ReportsService,
    private readonly identity: IdentityService,
  ) {}

  private assertSupport(user: any) {
    if (!isSupportUser(user?.userId)) throw new ForbiddenException('No tienes acceso a soporte');
  }

  /** La app lo usa para mostrar o no la opción "Soporte". */
  @Get('me')
  me(@CurrentUser() user: any) {
    return { isSupport: isSupportUser(user?.userId) };
  }

  @Get('metrics')
  metrics(@CurrentUser() user: any, @Query('days') days?: string) {
    this.assertSupport(user);
    const n = Number(days);
    return this.support.metrics(Number.isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : 30);
  }

  @Get('disputes')
  list(@CurrentUser() user: any) {
    this.assertSupport(user);
    return this.support.openDisputes();
  }

  @Post('disputes/:id/resolve')
  resolve(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: ResolveDisputeDto) {
    this.assertSupport(user);
    return this.disputes.resolveBySupport(user.userId, id, dto.outcome, dto.note);
  }

  /** Personas reportadas sin revisar */
  @Get('reports')
  listReports(@CurrentUser() user: any) {
    this.assertSupport(user);
    return this.reports.open();
  }

  @Post('reports/:id/resolve')
  resolveReport(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: ResolveReportDto) {
    this.assertSupport(user);
    return this.reports.resolve(user.userId, id, dto.outcome, dto.note);
  }

  /** Identidades por verificar */
  @Get('identity')
  listIdentities(@CurrentUser() user: any) {
    this.assertSupport(user);
    return this.identity.pending();
  }

  @Get('identity/:id/photos/:kind')
  @Header('Cache-Control', 'no-store')
  identityPhoto(@CurrentUser() user: any, @Param('id') id: string, @Param('kind') kind: string) {
    this.assertSupport(user);
    return this.identity.photo(user.userId, id, kind);
  }

  @Post('identity/:id/resolve')
  resolveIdentity(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: ResolveIdentityDto) {
    this.assertSupport(user);
    return this.identity.resolve(user.userId, id, dto.outcome, dto.note);
  }

  /** Quitar la insignia a una persona */
  @Post('profiles/:profileId/identity/revoke')
  revokeIdentity(@CurrentUser() user: any, @Param('profileId') profileId: string, @Body() dto: NoteDto) {
    this.assertSupport(user);
    return this.identity.revoke(user.userId, profileId, dto.note);
  }
}
