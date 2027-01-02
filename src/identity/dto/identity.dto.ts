import { Transform } from 'class-transformer';
import { Equals, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { IDENTITY_CONSENT_VERSION } from '../identity';

export class StartIdentityDto {
  @Equals(IDENTITY_CONSENT_VERSION, { message: 'La autorización cambió. Actualiza la app y vuelve a leerla.' })
  consentVersion: string;
}

export class SubmitIdentityDto {
  @IsString()
  @MaxLength(120)
  fullName: string;
}

export class NoteDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10, { message: 'Explica el motivo (mínimo 10 caracteres)' })
  @MaxLength(500)
  note: string;
}

export class ResolveIdentityDto {
  @IsIn(['APPROVE', 'REJECT'])
  outcome: 'APPROVE' | 'REJECT';

  /** Obligatoria al rechazar: la lee la persona */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : ''))
  @IsString()
  @MaxLength(500)
  note: string = '';
}
