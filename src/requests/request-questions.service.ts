import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { canSeeRequest } from './direct-request';
import { expiryReason } from './request-expiry';
import { isBlockedPair } from '../safety/blocks';
import { MAX_QUESTIONS_PER_PROVIDER, hasContactInfo, visibleQuestions } from './request-questions';

const NO_CONTACT = 'No incluyas teléfonos, correos ni enlaces. Cuando firmen el contrato podrán hablar por el chat.';

/** Preguntas de los ofertantes antes de ofertar, con respuesta visible para todos. */
@Injectable()
export class RequestQuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(userId: string | undefined, requestId: string) {
    const { me, request, isOpen, isRequester } = await this.context(userId, requestId);
    const rows = await this.prisma.requestQuestion.findMany({
      where: { requestId },
      include: { asker: { select: { displayName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const mine = me ? rows.filter((q) => q.askerId === me.id).length : 0;
    const canParticipate = !!me?.isProvider && me.id !== request.requesterId && isOpen;
    return {
      questions: visibleQuestions(rows, me?.id ?? null, isRequester),
      questionsLeft: canParticipate ? Math.max(0, MAX_QUESTIONS_PER_PROVIDER - mine) : 0,
      canAnswer: isRequester && isOpen,
    };
  }

  async ask(userId: string, requestId: string, question: string) {
    const { me, request, isOpen, isRequester } = await this.context(userId, requestId);
    if (isRequester) throw new BadRequestException('No puedes hacer preguntas en tu propia solicitud');
    if (!me?.isProvider) throw new BadRequestException('Debes activar tu perfil como ofertante');
    if (!isOpen) throw new BadRequestException('Esta solicitud ya no recibe preguntas');
    if (hasContactInfo(question)) throw new BadRequestException(NO_CONTACT);

    await this.prisma.$transaction(async (tx) => {
      // Un toque doble no debe pasar el límite ni repetir la pregunta
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${requestId}:${me.id}`}))`;
      const mine = await tx.requestQuestion.findMany({ where: { requestId, askerId: me.id }, select: { question: true } });
      if (mine.some((q) => q.question.toLowerCase() === question.toLowerCase())) {
        throw new BadRequestException('Ya hiciste esa pregunta');
      }
      if (mine.length >= MAX_QUESTIONS_PER_PROVIDER) {
        throw new BadRequestException(`Puedes hacer hasta ${MAX_QUESTIONS_PER_PROVIDER} preguntas por solicitud`);
      }
      await tx.requestQuestion.create({ data: { requestId, askerId: me.id, question } });
    });
    await this.notifications.notify({
      profileId: request.requesterId,
      type: 'NEW_QUESTION',
      title: `Pregunta sobre "${request.title}"`,
      body: `${me.displayName}: ${question}`,
      entityType: 'request',
      entityId: requestId,
    });
    return this.list(userId, requestId);
  }

  /** La respuesta no se edita: hay ofertas que ya se apoyan en ella. */
  async answer(userId: string, requestId: string, questionId: string, answer: string) {
    const { request, isOpen, isRequester } = await this.context(userId, requestId);
    if (!isRequester) throw new NotFoundException('Pregunta no encontrada');
    if (!isOpen) throw new BadRequestException('Esta solicitud ya no está abierta');
    if (hasContactInfo(answer)) throw new BadRequestException(NO_CONTACT);

    const found = await this.prisma.requestQuestion.findFirst({ where: { id: questionId, requestId } });
    if (!found) throw new NotFoundException('Pregunta no encontrada');
    const { count } = await this.prisma.requestQuestion.updateMany({
      where: { id: questionId, answer: null },
      data: { answer, answeredAt: new Date() },
    });
    if (!count) throw new BadRequestException('Esa pregunta ya fue respondida');

    // A quien preguntó y a quienes ya ofertaron: la respuesta puede cambiar su precio
    const offers = await this.prisma.proposal.findMany({ where: { requestId, status: 'PENDING' }, select: { providerId: true } });
    const others = new Set(offers.map((p) => p.providerId).filter((id) => id !== found.askerId));
    const base = { type: 'QUESTION_ANSWERED' as const, body: `${found.question} → ${answer}`, entityType: 'request', entityId: requestId };
    await Promise.all([
      this.notifications.notify({ ...base, profileId: found.askerId, title: `Respondieron tu pregunta sobre "${request.title}"` }),
      ...[...others].map((profileId) => this.notifications.notify({ ...base, profileId, title: `Nueva respuesta en "${request.title}"` })),
    ]);
    return this.list(userId, requestId);
  }

  /** Quién mira y si la solicitud sigue abierta. Una directa ajena no existe para los demás. */
  private async context(userId: string | undefined, requestId: string) {
    const [me, request] = await Promise.all([
      userId
        ? this.prisma.userProfile.findUnique({ where: { authorizaUserId: userId }, select: { id: true, displayName: true, isProvider: true } })
        : null,
      this.prisma.serviceRequest.findUnique({
        where: { id: requestId },
        include: { _count: { select: { proposals: { where: { status: 'PENDING' } } } } },
      }),
    ]);
    if (!request || !canSeeRequest(request, me?.id) || (await isBlockedPair(this.prisma, me?.id, request.requesterId))) throw new NotFoundException('Solicitud no encontrada');
    const isOpen = ['PUBLISHED', 'IN_PROPOSALS'].includes(request.status)
      && !expiryReason({ ...request, pendingProposals: request._count.proposals });
    return { me, request, isOpen, isRequester: !!me && me.id === request.requesterId };
  }
}
