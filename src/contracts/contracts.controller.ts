import { Controller, Delete, Get, Post, Patch, Param, Body, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ContractsService } from './contracts.service';
import { ContractDisputesService } from './contract-disputes.service';
import { OpenDisputeDto } from './dto/open-dispute.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ConfirmReceiptDto } from './dto/confirm-receipt.dto';
import { DeliverDto } from './dto/deliver.dto';
import { DeliveryPhotosService } from './delivery-photos.service';
import { CancelContractDto } from './dto/cancel-contract.dto';

@Controller('contracts')
export class ContractsController {
  constructor(
    private readonly contractsService: ContractsService,
    private readonly disputes: ContractDisputesService,
    private readonly photos: DeliveryPhotosService,
  ) {}

  /** Generar contrato desde una propuesta aceptada */
  @Post('from-proposal/:proposalId')
  generateFromProposal(@Param('proposalId') proposalId: string) {
    return this.contractsService.generateFromProposal(proposalId);
  }

  /** Mis contratos */
  @Get('mine')
  findMine(@CurrentUser() user: any) {
    return this.contractsService.findMyContracts(user.userId);
  }

  /** Detalle de un contrato */
  @Get(':id')
  findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.contractsService.findOne(id, user?.userId);
  }

  /** Firmar contrato */
  @Patch(':id/sign')
  sign(@CurrentUser() user: any, @Param('id') id: string) {
    return this.contractsService.sign(user.userId, id);
  }

  /** Cancelar (cualquiera de las partes) antes de que se marque entregado */
  @Patch(':id/cancel')
  cancel(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: CancelContractDto) {
    return this.contractsService.cancel(user.userId, id, dto.reason);
  }

  /** Paso 1 (ofertante): marcar el servicio como entregado */
  @Patch(':id/deliver')
  markDelivered(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: DeliverDto) {
    return this.contractsService.markDelivered(user.userId, id, dto?.note);
  }

  /** Ofertante: agregar una foto de la entrega (el solicitante la ve al marcarse entregado) */
  @Post(':id/delivery-photos')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  addPhoto(@CurrentUser() user: any, @Param('id') id: string, @UploadedFile() file: Express.Multer.File) {
    return this.photos.add(user.userId, id, file);
  }

  /** Ofertante: quitar una foto antes de marcar la entrega */
  @Delete(':id/delivery-photos/:photoId')
  removePhoto(@CurrentUser() user: any, @Param('id') id: string, @Param('photoId') photoId: string) {
    return this.photos.remove(user.userId, id, photoId);
  }

  /** Reportar un problema (cualquiera de las partes) mientras está por confirmar */
  @Post(':id/dispute')
  openDispute(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: OpenDisputeDto) {
    return this.disputes.open(user.userId, id, dto);
  }

  /** Quien reportó el problema lo da por resuelto */
  @Patch(':id/dispute/withdraw')
  withdrawDispute(@CurrentUser() user: any, @Param('id') id: string) {
    return this.disputes.withdraw(user.userId, id);
  }

  /** Paso 2 (solicitante): confirmar recepción + declarar el pago */
  @Patch(':id/confirm')
  confirmReceipt(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() dto: ConfirmReceiptDto,
  ) {
    return this.contractsService.confirmReceipt(user.userId, id, dto);
  }
}
