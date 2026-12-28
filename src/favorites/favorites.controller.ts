import { Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { FavoritesService } from './favorites.service';

@Controller('favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  /** Ofertantes con los que ya trabajé (isFavorite marca los guardados) */
  @Get()
  list(@CurrentUser() user: any) {
    return this.favorites.list(user.userId);
  }

  @Post(':providerId')
  add(@CurrentUser() user: any, @Param('providerId') providerId: string) {
    return this.favorites.add(user.userId, providerId);
  }

  @Delete(':providerId')
  remove(@CurrentUser() user: any, @Param('providerId') providerId: string) {
    return this.favorites.remove(user.userId, providerId);
  }
}
