import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { v2 as cloudinary, UploadApiOptions, UploadApiResponse } from 'cloudinary';
import { Readable } from 'stream';
import { reportPlatformUsage } from '../common/platform-usage';

@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);

  constructor() {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
    });
  }

  /**
   * Sube un archivo (imagen o documento) a Cloudinary y devuelve la URL segura.
   * Usa resource_type 'auto' para aceptar imágenes y PDFs.
   */
  async uploadFile(file: Express.Multer.File, folder = 'shotra/vouchers'): Promise<string> {
    return this.upload(file, { folder, resource_type: 'auto' });
  }

  /**
   * Sube una foto reducida a 1600 px en JPG. Al transformarla antes de guardar,
   * Cloudinary descarta los metadatos: no queda la ubicación GPS del celular.
   */
  async uploadPhoto(file: Express.Multer.File, folder: string): Promise<string> {
    return this.upload(file, {
      folder,
      resource_type: 'image',
      format: 'jpg',
      transformation: [{ width: 1600, height: 1600, crop: 'limit', quality: 'auto:good' }],
    });
  }

  /** Borra una foto nuestra por su URL. Si falla solo se registra: no detiene la operación. */
  async deletePhoto(url: string): Promise<void> {
    const publicId = /\/upload\/(?:v\d+\/)?(.+)\.\w+$/.exec(url)?.[1];
    if (!publicId) return;
    try {
      await cloudinary.uploader.destroy(publicId, { invalidate: true });
    } catch (e: any) {
      this.logger.warn(`No se pudo borrar ${publicId} de Cloudinary: ${e?.message}`);
    }
  }

  private async upload(file: Express.Multer.File, options: UploadApiOptions): Promise<string> {
    if (!file || !file.buffer) throw new BadRequestException('Archivo inválido');

    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        options,
        (error, res) => {
          if (error || !res) {
            this.logger.error(`Cloudinary upload error: ${error?.message}`);
            return reject(error || new Error('Upload failed'));
          }
          reportPlatformUsage({ platform: 'CLOUDINARY', metric: 'uploads', quantity: 1 });
          if (res.bytes) reportPlatformUsage({ platform: 'CLOUDINARY', metric: 'upload_bytes', quantity: res.bytes });
          resolve(res);
        },
      );
      const readable = new Readable();
      readable.push(file.buffer);
      readable.push(null);
      readable.pipe(uploadStream);
    });

    return result.secure_url;
  }
}
