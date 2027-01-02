import { Body, Controller, Delete, Get, Headers, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { StartIdentityDto, SubmitIdentityDto } from './dto/identity.dto';
import { MAX_PHOTO_BYTES } from './identity';
import { IdentityService } from './identity.service';

/** Mi verificación de identidad */
@Controller('identity')
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  @Get()
  mine(@CurrentUser() user: any) {
    return this.identity.mine(user.userId);
  }

  /** Aceptar la autorización (queda la versión, fecha, IP y navegador como prueba) */
  @Post('start')
  start(@CurrentUser() user: any, @Body() _dto: StartIdentityDto, @Headers('x-real-ip') ip?: string, @Headers('user-agent') userAgent?: string) {
    return this.identity.start(user.userId, { ip, userAgent });
  }

  /** FRONT, BACK o SELFIE */
  @Post('photos/:kind')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PHOTO_BYTES } }))
  addPhoto(@CurrentUser() user: any, @Param('kind') kind: string, @UploadedFile() file: Express.Multer.File) {
    return this.identity.addPhoto(user.userId, kind, file);
  }

  @Post('submit')
  submit(@CurrentUser() user: any, @Body() dto: SubmitIdentityDto) {
    return this.identity.submit(user.userId, dto.fullName);
  }

  /** Retirar lo enviado o quitar mi insignia */
  @Delete()
  withdraw(@CurrentUser() user: any) {
    return this.identity.withdraw(user.userId);
  }
}
