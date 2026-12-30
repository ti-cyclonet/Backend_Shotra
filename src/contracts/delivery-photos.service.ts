import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UploadsService } from '../uploads/uploads.service';
import { MAX_DELIVERY_PHOTOS, PHOTO_TYPES, canAddPhoto, canRemovePhoto } from './delivery-photos';

/** Varias fotos seguidas tras la entrega cuentan como un solo aviso. */
const NOTICE_GAP_MS = 10 * 60 * 1000;

/** Fotos con las que el ofertante muestra cómo quedó o a quién entregó. */
@Injectable()
export class DeliveryPhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly uploads: UploadsService,
  ) {}

  async add(userId: string, contractId: string, file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('No se recibió ninguna foto');
    if (!PHOTO_TYPES.includes(file.mimetype)) throw new BadRequestException('El archivo debe ser una foto (JPG, PNG, WebP o HEIC).');
    const contract = await this.asProvider(userId, contractId);
    // Antes de subirla, para no gastar la subida; se vuelve a revisar al guardar
    this.assertRoom(contract.status, await this.prisma.deliveryPhoto.count({ where: { contractId } }));
    const url = await this.uploads.uploadPhoto(file, 'shotra/entregas');

    const { photo, status, last } = await this.prisma.$transaction(async (tx) => {
      // Varias fotos pueden llegar a la vez, y el estado pudo cambiar mientras subía
      await tx.$executeRaw`SELECT id FROM service_contracts WHERE id = ${contractId} FOR UPDATE`;
      const fresh = await tx.serviceContract.findUniqueOrThrow({ where: { id: contractId }, select: { status: true } });
      const existing = await tx.deliveryPhoto.findMany({ where: { contractId }, orderBy: { createdAt: 'desc' } });
      this.assertRoom(fresh.status, existing.length);
      return { photo: await tx.deliveryPhoto.create({ data: { contractId, url } }), status: fresh.status, last: existing[0] };
    }).catch(async (e) => {
      await this.uploads.deletePhoto(url); // no quedó guardada: tampoco debe quedar en Cloudinary
      throw e;
    });

    // Prueba agregada después de entregar: el solicitante debe enterarse
    if (!canRemovePhoto(status) && (!last || photo.createdAt.getTime() - last.createdAt.getTime() > NOTICE_GAP_MS)) {
      await this.notifications.notify({
        profileId: contract.requesterId,
        type: 'CONTRACT_COMPLETED',
        title: 'Nueva foto de la entrega',
        body: `El ofertante agregó una foto a "${contract.code}".`,
        entityType: 'contract',
        entityId: contractId,
      });
    }
    return photo;
  }

  async remove(userId: string, contractId: string, photoId: string) {
    const contract = await this.asProvider(userId, contractId);
    if (!canRemovePhoto(contract.status)) throw new BadRequestException('Ya marcaste la entrega: las fotos no se pueden quitar.');
    const photo = await this.prisma.deliveryPhoto.findFirst({ where: { id: photoId, contractId } });
    const { count } = await this.prisma.deliveryPhoto.deleteMany({
      where: { id: photoId, contractId, contract: { status: { in: ['SIGNED', 'IN_PROGRESS'] } } },
    });
    if (!photo || !count) throw new NotFoundException('Foto no encontrada');
    await this.uploads.deletePhoto(photo.url);
    return { ok: true };
  }

  private assertRoom(status: string, count: number) {
    if (!canAddPhoto(status)) throw new BadRequestException('En este momento no se pueden agregar fotos a este contrato.');
    if (count >= MAX_DELIVERY_PHOTOS) throw new BadRequestException(`Puedes agregar hasta ${MAX_DELIVERY_PHOTOS} fotos.`);
  }

  private async asProvider(userId: string, contractId: string) {
    const me = await this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true } });
    const contract = me && (await this.prisma.serviceContract.findFirst({ where: { id: contractId, providerId: me.id } }));
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    return contract;
  }
}
