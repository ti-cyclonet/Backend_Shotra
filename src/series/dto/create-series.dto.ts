import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';

export class CreateSeriesDto {
  /** Trabajo terminado que se quiere repetir */
  @IsString()
  contractId: string;

  @IsIn(['WEEKLY', 'BIWEEKLY', 'MONTHLY'], { message: 'Elige cada cuánto se repite.' })
  frequency: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

  @IsDateString({}, { message: 'Elige la fecha y la hora del primer servicio.' })
  firstAt: string;

  /** Precio por servicio; sin valor, el del trabajo anterior */
  @IsOptional()
  @IsNumber()
  @Min(1, { message: 'Escribe un precio válido.' })
  @Max(1_000_000_000, { message: 'Escribe un precio válido.' })
  price?: number;
}
