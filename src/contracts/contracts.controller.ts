import { Controller, Get, Post, Patch, Param, Body } from '@nestjs/common';
import { ContractsService } from './contracts.service';
import { ContractDisputesService } from './contract-disputes.service';
import { OpenDisputeDto } from './dto/open-dispute.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ConfirmReceiptDto } from './dto/confirm-receipt.dto';
import { CancelContractDto } from './dto/cancel-contract.dto';

@Controller('contracts')
export class ContractsController {
  constructor(
    private readonly contractsService: ContractsService,
    private readonly disputes: ContractDisputesService,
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
  markDelivered(@CurrentUser() user: any, @Param('id') id: string) {
    return this.contractsService.markDelivered(user.userId, id);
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
