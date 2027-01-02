import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { ShotraAccessGuard } from './auth/guards/shotra-access.guard';
import { ProfilesModule } from './profiles/profiles.module';
import { CategoriesModule } from './categories/categories.module';
import { RequestsModule } from './requests/requests.module';
import { ProposalsModule } from './proposals/proposals.module';
import { ContractsModule } from './contracts/contracts.module';
import { RatingsModule } from './ratings/ratings.module';
import { InternalModule } from './internal/internal.module';
import { MessagingModule } from './messaging/messaging.module';
import { NotificationsModule } from './notifications/notifications.module';
import { CommissionsModule } from './commissions/commissions.module';
import { UploadsModule } from './uploads/uploads.module';
import { HealthModule } from './health/health.module';
import { PushTokensModule } from './push-tokens/push-tokens.module';
import { PortfolioModule } from './portfolio/portfolio.module';
import { RoutesModule } from './routes/routes.module';
import { SupportModule } from './support/support.module';
import { FavoritesModule } from './favorites/favorites.module';
import { SeriesModule } from './series/series.module';
import { SafetyModule } from './safety/safety.module';
import { IdentityModule } from './identity/identity.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    HealthModule,
    ProfilesModule,
    CategoriesModule,
    RequestsModule,
    ProposalsModule,
    ContractsModule,
    RatingsModule,
    InternalModule,
    MessagingModule,
    NotificationsModule,
    CommissionsModule,
    UploadsModule,
    PushTokensModule,
    PortfolioModule,
    RoutesModule,
    SupportModule,
    FavoritesModule,
    SeriesModule,
    SafetyModule,
    IdentityModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ShotraAccessGuard },
  ],
})
export class AppModule {}
