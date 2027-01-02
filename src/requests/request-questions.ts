/** Reglas de las preguntas antes de ofertar. Funciones puras para poder probarlas. */
export const MAX_QUESTIONS_PER_PROVIDER = 3;

const CONTACT = [
  // Celular (3xx xxx xxxx) o fijo (60x xxx xxxx) de Colombia, con o sin separadores
  /(?<!\d)(?:\+?57[\s.\-]*)?3(?:[\s.\-()]*\d){9}(?!\d)/,
  /(?<!\d)(?:\+?57[\s.\-]*)?60(?:[\s.\-()]*\d){8}(?!\d)/,
  // Correos y usuarios de redes
  /[^\s@]@[^\s@]|(?:^|\s)@[a-z]\w+/i,
  // Enlaces
  /https?:\/\/|\bwww\.|\bwa\.me\b|\bt\.me\b|\b[a-z0-9-]+\.(?:com|net|org|io|app|link)\b/i,
];

/** ¿Trae teléfono, correo, usuario o enlace? El contacto se da por el chat, ya con contrato. */
export const hasContactInfo = (text: string): boolean => CONTACT.some((re) => re.test(text));

interface QuestionRow {
  id: string;
  askerId: string;
  question: string;
  answer: string | null;
  answeredAt: Date | null;
  createdAt: Date;
  asker: { displayName: string };
}

/**
 * Lo que ve cada quien: el solicitante, todo y con nombre; un ofertante, las
 * suyas y las ya respondidas, sin saber quién hizo las de los demás.
 */
export function visibleQuestions(rows: QuestionRow[], viewerId: string | null, isRequester: boolean) {
  return rows
    .filter((q) => isRequester || q.answer !== null || q.askerId === viewerId)
    .map((q) => ({
      id: q.id,
      question: q.question,
      answer: q.answer,
      answeredAt: q.answeredAt,
      createdAt: q.createdAt,
      mine: !!viewerId && q.askerId === viewerId,
      ...(isRequester ? { askerName: q.asker.displayName, askerId: q.askerId } : {}),
    }));
}
