import { IsString, IsOptional, IsNumber, IsBoolean, IsDateString, IsIn, MaxLength } from 'class-validator';

export class CreateRequestDto {
  // ── Equipo (solo categorías de mantenimiento): tipo del catálogo de Magenta ──
  @IsOptional() @IsString() @MaxLength(60)
  equipmentTypeKey?: string;

  @IsOptional() @IsString() @MaxLength(80)
  equipmentBrand?: string;

  @IsOptional() @IsString() @MaxLength(80)
  equipmentModel?: string;

  @IsOptional() @IsString() @MaxLength(120)
  equipmentLocation?: string;

  // "Volver a contratar": se envía primero solo a este ofertante (id de perfil)
  @IsOptional() @IsString()
  invitedProviderId?: string;

  @IsString()
  categoryId: string;

  @IsString()
  title: string;

  @IsString()
  description: string;

  @IsOptional()
  @IsNumber()
  budgetMin?: number;

  @IsOptional()
  @IsNumber()
  budgetMax?: number;

  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

  @IsOptional()
  @IsString()
  address?: string;

  // Origen del trayecto (recogida). Solo aplica a categorías con
  // requiresRoute (ej. domicilios); en otras categorías se ignora.
  @IsOptional()
  @IsNumber()
  originLatitude?: number;

  @IsOptional()
  @IsNumber()
  originLongitude?: number;

  @IsOptional()
  @IsString()
  originAddress?: string;

  // Tamaño del paquete (solo categorías con requiresRoute): se cruza con lo
  // que acepta llevar cada ruta de ofertante. Sin valor = pequeño.
  @IsOptional()
  @IsIn(['SMALL', 'MEDIUM', 'LARGE'])
  packageSize?: 'SMALL' | 'MEDIUM' | 'LARGE';

  @IsOptional()
  @IsBoolean()
  isRemote?: boolean;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsBoolean()
  isUrgent?: boolean;
}
