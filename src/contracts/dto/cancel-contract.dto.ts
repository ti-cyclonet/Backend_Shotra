import { IsString, MaxLength, MinLength } from 'class-validator';

export class CancelContractDto {
  @IsString()
  @MinLength(5, { message: 'Cuéntale a la otra parte por qué cancelas (mínimo 5 caracteres)' })
  @MaxLength(500)
  reason: string;
}
