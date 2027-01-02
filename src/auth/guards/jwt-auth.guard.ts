import { Injectable, ExecutionContext } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      // Con sesión se sabe quién mira (p. ej. para no mostrarle a quien bloqueó);
      // sin ella, o si venció, la ruta sigue siendo pública.
      if (context.switchToHttp().getRequest().headers?.authorization) {
        await Promise.resolve(super.canActivate(context)).catch(() => false);
      }
      return true;
    }
    return super.canActivate(context) as Promise<boolean>;
  }
}
