import { IsString, IsNumber, IsOptional, IsArray, ArrayMaxSize, Min, IsDateString } from 'class-validator';

export class CreateProposalDto {
  @IsString()
  requestId: string;

  @IsNumber()
  @Min(0)
  price: number;

  @IsString()
  description: string;

  @IsOptional()
  @IsString()
  estimatedTime?: string;

  /** Fecha y hora en que puede hacer el trabajo (ISO). Opcional. */
  @IsOptional()
  @IsDateString({}, { message: 'La fecha propuesta no es válida' })
  proposedAt?: string;

  /** Hasta 3 ids de fotos de mi portafolio para mostrar en esta oferta puntual. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  imageIds?: string[];

  /** Oferta hecha desde una ruta propia ("En ruta"); la solicitud debe caer en ella. */
  @IsOptional()
  @IsString()
  routeId?: string;
}
