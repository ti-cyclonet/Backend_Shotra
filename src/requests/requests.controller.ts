import { Controller, Get, Post, Patch, Body, Param, Query } from '@nestjs/common';
import { RequestsService } from './requests.service';
import { RequestDispatchService } from './request-dispatch.service';
import { RequestQuestionsService } from './request-questions.service';
import { AnswerQuestionDto, AskQuestionDto } from './dto/question.dto';
import { CreateRequestDto } from './dto/create-request.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';

@Controller('requests')
export class RequestsController {
  constructor(
    private readonly requestsService: RequestsService,
    private readonly dispatch: RequestDispatchService,
    private readonly questions: RequestQuestionsService,
  ) {}

  /** Crear una solicitud de servicio */
  @Post()
  create(@CurrentUser() user: any, @Body() dto: CreateRequestDto) {
    return this.requestsService.create(user.userId, dto);
  }

  /** Mis solicitudes (como solicitante) */
  @Get('mine')
  findMine(@CurrentUser() user: any) {
    return this.requestsService.findMyRequests(user.userId);
  }

  /** Solicitudes que un cliente anterior me envió solo a mí */
  @Get('direct')
  findDirect(@CurrentUser() user: any) {
    return this.dispatch.directFor(user.userId);
  }

  /** Feed de solicitudes publicadas (para ofertantes) */
  @Public()
  @Get()
  findPublished(
    @CurrentUser() user: any,
    @Query('category') category?: string,
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
    @Query('radius') radius?: string,
  ) {
    return this.requestsService.findPublished({
      categorySlug: category,
      lat: lat ? parseFloat(lat) : undefined,
      lng: lng ? parseFloat(lng) : undefined,
      radiusKm: radius ? parseInt(radius) : undefined,
      viewerUserId: user?.userId,
    });
  }

  /** Detalle de una solicitud */
  @Get(':id')
  findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.requestsService.findOne(id, user?.userId);
  }

  /** Preguntas que puedo ver y cuántas me quedan por hacer */
  @Get(':id/questions')
  listQuestions(@CurrentUser() user: any, @Param('id') id: string) {
    return this.questions.list(user?.userId, id);
  }

  /** Ofertante: preguntar antes de ofertar */
  @Post(':id/questions')
  ask(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: AskQuestionDto) {
    return this.questions.ask(user.userId, id, dto.question);
  }

  /** Solicitante: responder (la ven todos los ofertantes) */
  @Patch(':id/questions/:questionId')
  answer(@CurrentUser() user: any, @Param('id') id: string, @Param('questionId') questionId: string, @Body() dto: AnswerQuestionDto) {
    return this.questions.answer(user.userId, id, questionId, dto.answer);
  }

  /** Volver a publicar una solicitud vencida (opcional: nueva fecha de servicio) */
  @Patch(':id/republish')
  republish(@CurrentUser() user: any, @Param('id') id: string, @Body('scheduledAt') scheduledAt?: string) {
    return this.requestsService.republish(user.userId, id, scheduledAt);
  }

  /** Ofertante elegido: no puedo tomarla (se abre a los demás) */
  @Patch(':id/decline')
  decline(@CurrentUser() user: any, @Param('id') id: string) {
    return this.dispatch.decline(user.userId, id);
  }

  /** Solicitante: abrir ya a todos una solicitud directa */
  @Patch(':id/open')
  open(@CurrentUser() user: any, @Param('id') id: string) {
    return this.dispatch.openByRequester(user.userId, id);
  }

  /** Cancelar solicitud */
  @Patch(':id/cancel')
  cancel(@CurrentUser() user: any, @Param('id') id: string) {
    return this.requestsService.cancel(user.userId, id);
  }
}
