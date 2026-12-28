import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class AskQuestionDto {
  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Escribe tu pregunta un poco más completa.' })
  @MaxLength(300, { message: 'La pregunta puede tener hasta 300 caracteres.' })
  question: string;
}

export class AnswerQuestionDto {
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Escribe una respuesta.' })
  @MaxLength(500, { message: 'La respuesta puede tener hasta 500 caracteres.' })
  answer: string;
}
