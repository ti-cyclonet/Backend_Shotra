import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { ALL_DISPUTE_REASONS } from '../disputes';

export class OpenDisputeDto {
  @IsIn(ALL_DISPUTE_REASONS, { message: 'Elige qué pasó' })
  reason: string;

  @IsString()
  @MinLength(10, { message: 'Cuéntanos qué pasó (mínimo 10 caracteres)' })
  @MaxLength(1000)
  description: string;
}
