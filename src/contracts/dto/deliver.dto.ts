import { IsOptional, IsString, MaxLength } from 'class-validator';

export class DeliverDto {
  /** Nota para el solicitante: "lo recibió el portero" */
  @IsOptional()
  @IsString()
  @MaxLength(300, { message: 'La nota puede tener hasta 300 caracteres.' })
  note?: string;
}
