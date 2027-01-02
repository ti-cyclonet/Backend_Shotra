import { Body, Controller, Get, Headers, NotFoundException, Param, Post, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { DeliveredInput, MagentaBridgeService } from '../magenta/magenta-bridge.service';
import { PortfolioService } from '../portfolio/portfolio.service';
import { ecosystemMetrics } from './ecosystem-metrics';

/** Compara la clave interna sin filtrar información por tiempo de respuesta. */
function validKey(given: string | undefined): boolean {
  const expected = process.env.INTERNAL_API_KEY || '';
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Rutas entre backends del ecosistema (no para la app): protegidas con la
 * clave compartida INTERNAL_API_KEY (cabecera x-internal-key), no con JWT.
 */
@Controller('internal')
export class InternalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly magenta: MagentaBridgeService,
    private readonly portfolio: PortfolioService,
  ) {}

  /**
   * Magenta lleva una foto de un trabajo terminado al portafolio del técnico
   * (él la eligió). 404 NO_SHOTRA_PROFILE si no usa Shotra; 409
   * PORTFOLIO_FULL si ya tiene 10 fotos.
   */
  @Public()
  @Post('portfolio')
  async addToPortfolio(
    @Body() body: { providerAuthorizaUserId: string; imageUrl: string; title: string; description?: string },
    @Headers('x-internal-key') key?: string,
  ) {
    if (!validKey(key)) throw new UnauthorizedException();
    const { item, created } = await this.portfolio.addFromMagenta(body ?? ({} as any));
    return { id: item.id, created };
  }

  /**
   * Magenta avisa que el ofertante terminó la OT de este contrato: queda
   * "por confirmar" (como "marcar entregado") con el enlace del informe.
   */
  @Public()
  @Post('contracts/:id/delivered')
  async delivered(@Param('id') id: string, @Body() body: DeliveredInput, @Headers('x-internal-key') key?: string) {
    if (!validKey(key)) throw new UnauthorizedException();
    return this.magenta.delivered(id, body ?? ({} as DeliveredInput));
  }

  /**
   * Estado de una solicitud de domicilio y su contrato. Lo usa InOut para
   * avanzar solo el pedido que se entrega con Shotra (En reparto / Entregado).
   */
  @Public()
  @Get('requests/:id/delivery-status')
  async deliveryStatus(@Param('id') id: string, @Headers('x-internal-key') key?: string) {
    if (!validKey(key)) throw new UnauthorizedException();
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        contract: { select: { code: true, status: true, requesterSignedAt: true, providerSignedAt: true, completedAt: true } },
      },
    });
    if (!request) throw new NotFoundException('Solicitud no encontrada');
    const c = request.contract;
    return {
      requestId: request.id,
      requestStatus: request.status,
      contract: c
        ? { code: c.code, status: c.status, signed: !!c.requesterSignedAt && !!c.providerSignedAt, completedAt: c.completedAt }
        : null,
    };
  }

  /** Uso y cifras de Shotra para el inicio de Authoriza. */
  @Public()
  @Get('metrics')
  async metrics(@Headers('x-internal-key') key?: string) {
    if (!validKey(key)) throw new UnauthorizedException();
    return ecosystemMetrics(this.prisma);
  }
}
