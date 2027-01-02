import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { REPORT_REASONS, ReportReason } from '../report-reasons';

export class ReportUserDto {
  @IsString()
  profileId: string;

  @IsIn(REPORT_REASONS, { message: 'Elige qué pasó' })
  reason: ReportReason;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10, { message: 'Cuéntanos qué pasó (mínimo 10 caracteres)' })
  @MaxLength(1000)
  description: string;

  /** Desde dónde se reportó, para que soporte tenga el contexto */
  @IsOptional()
  @IsString()
  requestId?: string;

  @IsOptional()
  @IsString()
  contractId?: string;

  @IsOptional()
  @IsBoolean()
  block?: boolean;
}
