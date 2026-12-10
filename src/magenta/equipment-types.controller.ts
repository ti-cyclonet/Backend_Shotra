import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { MagentaBridgeService } from './magenta-bridge.service';

/**
 * Tipos de equipo para las solicitudes de mantenimiento: los mismos de Magenta
 * (donde el técnico hace el trabajo con la plantilla de cada tipo).
 */
@Controller('equipment-types')
export class EquipmentTypesController {
  constructor(private readonly magenta: MagentaBridgeService) {}

  @Public()
  @Get()
  list() {
    return this.magenta.equipmentTypes();
  }
}
