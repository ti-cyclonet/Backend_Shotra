# SHOTRA — Backend

Marketplace de intermediación de servicios del ecosistema CycloNet.
NestJS + Prisma + PostgreSQL/PostGIS. Puerto `4100`.

- **Authoriza**: control de acceso (roles/planes) y facturación (fuente de verdad de facturas).
- **FactoNet**: portal de pagos de las facturas emitidas en Authoriza.

---

## Puesta en marcha (local, contra RDS staging)

1. Túnel SSH a la base de datos staging:

   ```
   ssh -i C:\Users\AlfredoMamby\cyclonet-ec2-key.pem -N ^
     -o ServerAliveInterval=30 -o ServerAliveCountMax=3 ^
     -L 5433:cyclonet-db.c29kws0qk0kv.us-east-1.rds.amazonaws.com:5432 ^
     ec2-user@3.95.90.144
   ```

   `.env` → `DATABASE_URL=postgresql://cyclonet_admin:<pass>@localhost:5433/shotra_staging`

2. Migrar + generar cliente + seed:

   ```
   npx prisma migrate dev
   npx prisma db seed
   ```

3. Arrancar en desarrollo:

   ```
   npm run dev
   ```

> Si `prisma generate` falla con `EPERM ... query_engine-windows.dll.node`, hay un
> backend corriendo que tiene bloqueado el engine. Deténlo y reintenta.

---

## Migrar / seedear producción (contenedor Docker en EC2)

Conexión: `ssh -i C:\Users\AlfredoMamby\cyclonet-ec2-key.pem ec2-user@3.95.90.144`.

```bash
docker exec cyclonet-shotra-api npx prisma migrate deploy   # aplica migraciones pendientes
docker exec cyclonet-shotra-api npx prisma migrate status   # confirma "up to date"
```

> ⚠️ **`npx prisma db seed` NO funciona tal cual dentro del contenedor de
> producción.** El `Dockerfile` no copia `tsconfig.json` a la imagen final (solo
> `dist`, `node_modules`, `package*.json` y `prisma`), así que `ts-node` no
> encuentra el tsconfig del proyecto y cae a defaults (`module: NodeNext` sin
> `moduleResolution` a juego), lo que revienta con `TS5109` o con
> `ERR_UNKNOWN_FILE_EXTENSION ".ts"` según la variante del comando.
>
> Workaround que sí funciona (fuerza las compiler options del seed sin
> depender del tsconfig):
>
> ```bash
> docker exec cyclonet-shotra-api sh -c 'TS_NODE_COMPILER_OPTIONS="{\"module\":\"commonjs\",\"moduleResolution\":\"node\"}" npx ts-node --transpile-only prisma/seed.ts'
> ```
>
> `npm run seed` tampoco existe — el seed está declarado bajo la clave
> `"prisma": { "seed": ... }` de `package.json`, no en `"scripts"`.
>
> Fix de raíz pendiente: agregar `COPY --from=builder /app/tsconfig.json
> ./tsconfig.json` al `Dockerfile` para que `prisma db seed` funcione normal
> en el próximo build/deploy.

**Contexto del incidente (2026-09-14):** un reset de las bases de producción
dejó `ShotraDB` vacía (0/3 migraciones aplicadas) → 500s en toda la app y
"tabla no existe" en logs. Tras `migrate deploy` las tablas quedaron creadas
pero vacías, por lo que las categorías no cargaban en la app hasta correr el
seed con el workaround de arriba.

---

## Avisos, cierre automático y problemas

**Solicitudes nuevas.** Al publicar (o volver a publicar) una solicitud se avisa
a los ofertantes con "Listo para ganar" encendido, esa habilidad y ubicación
guardada, si la solicitud queda dentro de su distancia (`serviceRadius`). En
domicilios se mide desde la recogida. Máximo 30 ofertantes por solicitud y 10
avisos por ofertante en 24 h. Quien ya recibió "Pedido en tu ruta" no recibe
otro. Sin coordenadas en la solicitud no se avisa a nadie.

**Cierre automático.** Al marcarse la entrega, el solicitante tiene 72 h para
confirmar o reportar un problema (`confirmationDueAt`). Se le recuerda cuando
faltan 48 h y 24 h. Si no responde, el contrato pasa a `COMPLETED` con
`autoConfirmedAt` y devenga la comisión. Los contratos que ya estaban por
confirmar al desplegar esto reciben el plazo completo desde ese momento.

**Problemas.** Cualquiera de las partes puede reportar uno mientras el contrato
está por confirmar: queda `DISPUTED`, no se cierra solo ni genera comisión.

| Lo reportó | Cómo se resuelve |
|---|---|
| Solicitante | Lo retira, confirma la recepción, o el ofertante cancela sin cobro |
| Ofertante | Lo retira (y entonces el solicitante puede confirmar) |
| Cualquiera | Soporte lo completa (con comisión) o lo cancela (sin comisión) |

**Soporte** (`/api/support/*` y la pantalla Soporte de la app): métricas y
problemas abiertos. Solo entran los usuarios de `SHOTRA_SUPPORT_USER_IDS` (ids
de Authoriza). No se usa el rol `adminShotra` porque lo tuvieron clientes del
antiguo plan PRO.

| Variable | Por defecto |
|---|---|
| `SHOTRA_SUPPORT_USER_IDS` | vacío: nadie es soporte |
| `SHOTRA_CONFIRM_HOURS` | 72 (mínimo 24; si cambia, cambiar también los términos de la app) |
| `SHOTRA_ALERT_MAX_PROVIDERS` / `SHOTRA_ALERT_MAX_PER_DAY` | 30 / 10 |

---

## Volver a contratar y favoritos

- `GET /favorites` lista los ofertantes que ya le completaron un trabajo al solicitante; `POST`/`DELETE /favorites/:providerId` los guarda o los quita. No se puede guardar ni invitar a nadie más.
- **Solicitud directa:** `POST /requests` con `invitedProviderId`. Mientras `invitedUntil` tenga valor solo la ven las dos partes: no sale en el feed ni cruza con rutas, y nadie más puede ofertar.
- Se abre a todos si el elegido la rechaza (`PATCH /requests/:id/decline`), si el solicitante no quiere esperar (`PATCH /requests/:id/open`) o si vence el plazo sin oferta: 24 h, 2 h si es urgente y nunca más de la mitad del tiempo que falta para la fecha del servicio (`SHOTRA_DIRECT_HOURS`, `SHOTRA_DIRECT_URGENT_HOURS`). Un cron la abre cada 5 minutos y le da un plazo completo para recibir ofertas.
- `GET /requests/direct` son las que esperan la oferta del usuario en sesión.

## Preguntas antes de ofertar

- **Preguntar:** `POST /requests/:id/questions` con `question`. Solo ofertantes, mientras la solicitud esté abierta y hasta 3 por solicitud.
- **Responder:** `PATCH /requests/:id/questions/:questionId` con `answer`. Solo el solicitante, una vez: la respuesta no se edita porque hay ofertas que se apoyan en ella.
- **Quién ve qué** (`GET /requests/:id/questions`): sin respuesta, solo quien preguntó y el solicitante. Respondida, todos los que pueden ver la solicitud, sin saber quién preguntó.
- **Contacto:** se rechazan teléfonos, correos, usuarios de redes y enlaces (`request-questions.ts`).
- **Avisos:** `NEW_QUESTION` al solicitante; `QUESTION_ANSWERED` a quien preguntó y a quienes tienen una oferta pendiente.

## Servicios programados y repetidos

- `POST /series` (solicitante): repite un trabajo terminado con la misma persona, `WEEKLY`, `BIWEEKLY` o `MONTHLY`, a un precio fijo. Una sola serie viva por trabajo de origen (índice único parcial en la migración).
- Cada 10 min se revisa qué fechas ya están a `SHOTRA_SERIES_LEAD_HOURS` (72 h, mínimo 24) y se crea su solicitud **directa**. El ofertante la confirma con `POST /series/confirm/:requestId` y el contrato nace firmado por los dos; si no puede o no responde, se abre a los demás como cualquier solicitud directa.
- `PATCH /series/:id/skip | pause | resume | end`. Pausar o terminar cancela lo que falta por confirmar y conserva lo confirmado. El ofertante también puede terminarla: su fecha pendiente se abre a los demás.
- Tras 3 fechas seguidas sin servicio la serie se pausa sola.
- Cada fecha es un contrato normal, con su cierre, sus calificaciones y su comisión.
- **Recordatorio** (`SERVICE_REMINDER`) a las dos partes para todo contrato con fecha, repetido o no: un día antes, o 2 h antes si se acordó con menos de un día.

## Reportar y bloquear personas

- **Bloquear** (`POST/DELETE /safety/blocks/:profileId`, `GET /safety/blocks`): dejan de cruzarse en los dos
  sentidos: feed, detalle, ofertas, preguntas, avisos, rutas, favoritos e invitaciones. Al bloquear se cierran las
  ofertas pendientes, solicitudes directas y servicios repetidos entre ambos. Un contrato en curso sigue, con su
  chat, hasta terminar. A la otra persona no se le informa. Todo lo que muestre o avise a otra persona debe usar
  `src/safety/blocks.ts`.
- **Reportar** (`POST /safety/reports`): llega a soporte (`GET /support/reports`), que advierte a la persona o
  archiva el caso. A la persona reportada no se le dice quién fue. Uno abierto por persona y 10 al día.
- Soporte no suspende cuentas desde Shotra: eso se hace en Authoriza.
- `GET /requests` sigue siendo pública, pero con sesión no muestra lo de personas bloqueadas.

## Verificación de identidad

Voluntaria y solo para ofertantes. **Apagada por defecto.** La persona acepta una autorización aparte, sube el
documento por los dos lados y una selfie, y escribe su nombre; soporte aprueba o rechaza (`/identity`, `/support/identity`).

- Si se aprueba, ese nombre pasa a ser el visible y aparece la insignia (`UserProfile.identityVerifiedAt`) en el
  perfil, las ofertas y los favoritos, también en InOut. Cambiar el nombre la quita. Soporte puede retirarla.
- Las fotos van cifradas (AES-256-GCM) en `identity_photos`, nunca a Cloudinary. Se borran al aprobar, rechazar o
  retirar; los borradores, a las 24 h; los casos sin revisar, a los 30 días. Los respaldos de la base conservan la
  copia cifrada hasta que rotan.
- Nadie revisa su propio caso, y cada foto vista por soporte queda en el log.

**Para encenderla:**
1. Un abogado aprueba `SHOTRA_IDENTITY_CONSENT` (app, `src/legal/shotra-legal.ts`). Con el texto final, cambiar la
   versión ahí y en `IDENTITY_CONSENT_VERSION` (`src/identity/identity.ts`).
2. La autorización general dice «No solicitamos datos sensibles»: ajustarla en la app y en la landing, con versión nueva.
3. En el servidor: `SHOTRA_IDENTITY_ENABLED=true` y `SHOTRA_IDENTITY_KEY` (`openssl rand -hex 32`) en el `.env` y en
   el compose, y recrear el contenedor.

## Sistema de comisiones (monetización)

SHOTRA cobra una **comisión de intermediación al ofertante** por cada servicio
completado. El solicitante paga gratis (no depende de plan). El ofertante recibe
el valor convenido **menos** la comisión.

### Reglas de comisión (configuradas en Authoriza)

Las tasas, topes y el umbral de facturación los configura el administrador en
**Authoriza → Configuración → Comisiones**, por periodo (mes). Shotra lee el
esquema vigente del mes en que se completa el servicio
(`GET /api/commission-schemes/internal/active?application=SHOTRA&period=YYYY-MM`,
con `x-internal-key`) y lo guarda en caché 10 minutos. Del mes en curso copia los
tramos a la tabla local `commission_rules`, que solo es el **respaldo** si
Authoriza no responde. Valores iniciales:

| Tramo | Tasa | minFee | maxFee (tope por contrato) |
|-------|------|--------|-----------------------------|
| BASE  | 10%  | 0      | $50.000                     |

- Base de cálculo: `agreedPrice` (precio de la propuesta aceptada).
- **Sin planes.** Todos los ofertantes usan la app completa y pagan la misma
  comisión desde el primer servicio. SHOTRA FREE y SHOTRA PRO están retirados
  (Authoriza canceló los contratos PRO). `UserProfile.plan` queda siempre en `BASE`.
- **Contrato de uso.** Al registrarse (o activar Shotra con una cuenta CycloNet),
  Authoriza crea el contrato de uso del ofertante (paquete `SHOTRA COMISIONES`,
  valor 0, mensual, día de pago 1) con el rol `userShotra` ligado a él.
- Modelo escalable: hoy 1 tramo (rango 0..∞). Para tasas por rango de
  monto, se agregan tramos al esquema en Authoriza. El motor de cálculo
  (`computeCommission` en `src/commissions/commission-scheme.source.ts`) no cambia.

### Devengo y facturación mensual acumulada

No se factura por servicio (una factura de $300 no es operativa). Las comisiones
se **acumulan** y se facturan una vez al mes por ofertante.

```
Contrato COMPLETED (ambas partes confirman, vence el plazo o lo cierra soporte)
   -> CommissionCharge { status: ACCRUED, periodKey: 'YYYY-MM' }
        │  (se acumula)
        ▼
Corte (desde el día 1 del próximo mes − 5 días, ~día 26, hora de Colombia)
   -> por ofertante: suma de TODOS sus cargos ACCRUED
        ├─ total >= mínimo  -> UNA factura en Authoriza, ligada a su contrato de uso
        │                      + charges INVOICED (se paga en FactoNet)
        └─ total <  mínimo  -> sigue acumulando para el mes siguiente
        ▼
Authoriza gestiona el ciclo de vida (payDay=1, vence +7, recordatorios).
Impago: payDay+15 suspende el contrato de uso; payDay+20 lo cancela y
desactiva el rol userShotra (el ofertante pierde el acceso; adminInvoices
sigue activo para poder pagar en FactoNet).
        ▼
Conciliación (polling cada 2h a GET /api/invoices/:id): Paid -> charges PAID
```

- **Umbral de facturación**: el del esquema del mes del corte en Authoriza (`$12.000` al inicio; `$12.000` también si Authoriza no responde).
- **Contrato de uso**: Shotra lo pide en el corte (`POST /api/auth/internal/usage-contract`,
  con `x-internal-key`; si faltara, Authoriza lo crea) y guarda su id en
  `UserProfile.authorizaCommissionContractId`. El paquete es `isBillable: false`
  para que Authoriza no le genere facturas propias.
- **Sin doble factura**: los cargos se reservan (`invoicedPeriodKey`) antes de
  llamar a Authoriza y se liberan si la factura no se creó. Corre a diario a las
  6:00 (Colombia) desde el día de corte; una factura por ofertante y mes.
- **Webhook**: aún no existe en FactoNet/Authoriza. Se usa polling; cuando el
  webhook exista, reemplaza a `reconcilePayments` sin tocar el resto.

### Estado de cuenta

`GET /commissions/statement` → `{ currentPeriodKey, accruedTotal, invoicedTotal,
paidTotal, billingThreshold, charges[] }`. El frontend lo muestra en
`app/account-statement.tsx` (accesible desde Perfil).

---

## Finalización en doble vía + declaración de pago

El dinero del servicio **no pasa por la app** (no hay custodia). Para dar
trazabilidad sin entrar en regulación financiera, el cierre requiere que **ambas
partes confirmen** y se registra una **declaración de pago**.

```
IN_PROGRESS / SIGNED
   │  ofertante: PATCH /contracts/:id/deliver
   ▼
PENDING_CONFIRMATION
   │  solicitante: PATCH /contracts/:id/confirm  (método de pago + comprobante/nota opcional)
   ▼
COMPLETED  -> aquí (y solo aquí) se devenga la comisión
```

- **Fotos de la entrega** (opcionales, hasta 4): `POST /contracts/:id/delivery-photos` (multipart `file`). El
  ofertante las sube antes de marcar la entrega y puede quitarlas (`DELETE …/:photoId`); el solicitante las ve al
  marcarse entregado. Después solo puede agregar, hasta que se cierre, y soporte las ve en los problemas. Se guardan
  reducidas y sin metadatos (la ubicación GPS del celular no queda).
- `PATCH /contracts/:id/deliver` acepta una `note` ("lo recibió el portero").
- `PaymentDeclaration`: método (`CASH | TRANSFER | NEQUI | DAVIPLATA | PSE | OTHER`),
  monto (por defecto `agreedPrice`), comprobante opcional (URL) y nota.
- No es prueba de custodia; es **evidencia declarativa** para mediar disputas.

---

## Variables de entorno relevantes

| Variable | Descripción |
|----------|-------------|
| `DATABASE_URL` | Postgres staging vía túnel (puerto 5433) |
| `AUTHORIZA_API_URL` | Base de Authoriza (ej. `http://localhost:3000`); las rutas cuelgan de `/api` |
| `AUTHORIZA_JWT_SECRET` | Misma clave que Authoriza para validar los JWT del ecosistema |
| `INTERNAL_API_KEY` | Clave compartida entre backends (`x-internal-key`): Authoriza, Magenta e InOut |
| `MAGENTA_API_URL` | Backend de Magenta por la red interna (prod: `http://cyclonet-magenta-api:4300`) para el puente con Magenta |

---

## Checklist de despliegue de comisiones

1. **Authoriza** primero: al arrancar, sus seeds dejan `SHOTRA COMISIONES` como
   contrato de uso, crean el contrato de cada ofertante existente y cancelan
   los SHOTRA PRO.
2. **Shotra**: `prisma migrate deploy` (deja los perfiles en BASE) y reiniciar.
   `AUTHORIZA_SHOTRA_COMMISSION_PACKAGE_ID` ya no se usa.

---

## Notas de arquitectura

- **Fase 1 (actual)**: comisión facturada vía Authoriza, pago del servicio por
  fuera con declaración. Sin pasarela ni custodia.
- **Fase 2 (futuro)**: escrow/split payments con un PSP licenciado
  (Wompi/Mercado Pago) y cuenta empresarial; el PSP custodia, no SHOTRA. El
  webhook de confirmación reemplazará el polling.
- **Pedidos en ruta**: el domiciliario publica un trayecto y Shotra le sugiere
  los domicilios que caen en su camino (PostGIS + OSRM). Diseño, reglas de
  coincidencia y tareas pendientes en
  [`docs/specs/pedidos-en-ruta.md`](docs/specs/pedidos-en-ruta.md).

## Puente con Magenta

Magenta es la app de mantenimiento del ofertante. Shotra es dueño del contrato, su comisión y su calificación; Magenta, de la ejecución de la orden de trabajo (OT). Se unen por el id del contrato (`src/magenta/`).

- **Contrato firmado** (las dos firmas): Shotra lo envía a Magenta (`POST {MAGENTA_API_URL}/api/internal/shotra/contracts`). Si el ofertante usa Magenta, allá se crea la OT con el precio acordado (y la comisión de Magenta se calcula sobre él). Se guarda `magentaNotifiedAt` y el código de la OT; si Magenta no responde, se reintenta cada 10 minutos durante 30 días.
- **Equipo del mantenimiento**: las categorías con `requiresEquipment` (Mantenimiento general) exigen elegir el equipo del catálogo de Magenta (`GET /api/equipment-types`, que Shotra lee de `{MAGENTA_API_URL}/api/internal/equipment-types` con caché de 10 min y un respaldo con los mismos tipos), más marca, modelo y ubicación opcionales. Viaja con el contrato y Magenta crea (o reutiliza) el equipo del cliente con la plantilla de su tipo.
- **OT terminada en Magenta**: Magenta llama `POST /api/internal/contracts/:id/delivered` (con `x-internal-key`). El contrato queda `PENDING_CONFIRMATION`, como al marcar "entregado", con `deliveryReportUrl` (el informe del trabajo, sin el valor cobrado) y se avisa al solicitante. Repetir el aviso no falla; un contrato cancelado o en disputa no cambia.

Pruebas: `npm test` (jest).
