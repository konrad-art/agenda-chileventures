# Conector MCP de la agenda + reuniones presenciales — diseño

Fecha: 2026-12-16 · Estado: borrador para aprobación de Konrad

## Intención

Konrad quiere que Claude (Claude Code, claude.ai) y **Claude Duet** usen la agenda
como un servicio más. Cuando Duet gestiona una tarea o una conversación y hay que
coordinar una reunión, debe:

1. **Elegir bien el tipo de cita** según el contexto (quién es la persona, en qué
   etapa está la relación) y compartir el link general de ese tipo.
2. **Crear links a medida** en fechas y horas concretas que Duet ya eligió.

Duet ya lee el calendario de Konrad por su propio conector de Google Calendar, así
que este conector **no** expone disponibilidad. Lo que vale aquí es el criterio:
qué tipo y qué formato de link usar.

En paralelo, Konrad quiere poder elegir **presencial o Meet** para cada reunión.
Hoy toda reserva crea un Meet.

## Metas

- Conector MCP remoto en `https://agenda.chileventures.vc/mcp`, autenticado con
  OAuth (login de Google de Konrad), utilizable desde Duet y otros clientes Claude.
- Cada tipo de cita tiene una guía "Cuándo usarlo", escrita para el agente.
  Konrad la edita en Configuración.
- Presencial o Meet:
  - Link estándar `/{tipo}`: Meet, como hoy.
  - `/{tipo}-p`: presencial en la oficina.
  - Links a medida: se elige Meet o Presencial; la dirección viene prellenada
    con la oficina y es editable.
- El tipo "Reunión Presencial" (`meet-presencial`) se desactiva, porque `-p` lo
  reemplaza.

## No-metas

- Ver disponibilidad u horarios libres por MCP (Duet usa su conector de Calendar).
- Cancelar o reagendar reservas existentes por MCP. Cambiar configuración por MCP.
- Enviar correos o mensajes desde el conector: solo devuelve URLs y textos que
  Duet usa donde corresponda.
- Selector presencial/Meet en las apps de Mac y Android. Su llamada actual sigue
  funcionando sin cambios y crea links con Meet (el default).

## Anti-metas (sería un fracaso aunque funcione)

- Que alguien que no sea admin pueda crear links a nombre de Konrad.
- Duplicar las reglas de negocio de los links (validaciones, límites, expiración)
  en una segunda implementación que pueda divergir.
- Que un invitado de un link presencial reciba igual un Meet, o que no vea la
  dirección antes de agendar.
- Romper los flujos actuales (web, app Mac, app Android) que llaman a
  `proposed-link` sin los campos nuevos.

## Restricciones

- Costo $0: Supabase free + Vercel free. El OAuth 2.1 Server de Supabase Auth está
  en beta y es gratis durante la beta.
- Dos repos:
  - `agenda-chileventures` (Next.js 16, Vercel; deploy manual con
    `npx vercel --prod --yes --scope encomwalkers-projects`).
  - `agenda-backend` (Supabase Edge Functions en Deno; deploy con
    `supabase functions deploy <fn> --no-verify-jwt`).
  - Cada deploy a producción requiere el OK explícito de Konrad.
- Admins = filas en la tabla `admins`. La validación existente (`verifyAdmin`:
  `auth.getUser()` con el Bearer + lookup del email en `admins`) es la única puerta.
- Zona horaria de negocio: `config.timezone` (America/Santiago).
- Sin secretos en commits.

## Enfoques considerados

| Enfoque | Qué es | Trade-off |
|---|---|---|
| A. Edge Function `mcp` en Supabase | El servidor MCP vive junto al resto del backend | La lógica de crear links está dentro de `proposed-link/index.ts`: habría que extraerla a `_shared` (tocando una función estable) o duplicarla. URL larga de supabase.co. |
| **B. Ruta `/mcp` en la web (Vercel) — elegido** | Capa delgada en Next.js que traduce herramientas MCP a llamadas HTTP a las Edge Functions existentes, reenviando el token OAuth del usuario | No duplica reglas, no toca la lógica de links, URL propia, la página de consentimiento vive en la misma app. Agrega un salto HTTP más. |
| C. Servidor MCP local (stdio) | Proceso en el Mac de Konrad | Descartado: Duet corre en la nube y no lo alcanza. |

Autenticación: Konrad eligió primero URL con clave secreta (A) y después la cambió
a **OAuth con Google (B)**. Usamos el **OAuth 2.1 Server de Supabase Auth**, con
registro dinámico de clientes: Supabase emite los tokens y la web solo aporta la
página de consentimiento.

## Diseño

### Parte 1 — Presencial / Meet (backend + web)

**Datos** (nuevo archivo SQL en `agenda-backend/supabase/sql/`):

- `config.office_address text`, default `'Los Militares 4611, piso 17, Las Condes'`.
  Editable en Configuración.
- `proposed_links.location_type text not null default 'meet'`, con check
  `('meet','in_person')`, más `proposed_links.location_address text null`.
- `bookings.location_type` y `bookings.location_address`, con la misma forma. Backfill: la única reserva existente de `meet-presencial` (ya pasada) queda `in_person` con la dirección de la oficina. No hay links vivos de ese tipo. *(Decisión del diseñador.)*
  Se guardan en la reserva para que correos y reagendamiento no dependan del link.
- Nueva tabla `event_type_guides (event_type_id text primary key references event_types(id), agent_guide text not null, updated_at timestamptz)` ("Cuándo usarlo"). **No** va como columna de `event_types`: esa tabla se lee públicamente con la anon key desde `BookingPage`, y la guía describe a las personas de formas que no deben ver ("sin tracción", "en el borde de la tesis"). RLS sin políticas públicas; solo se lee y escribe vía Edge Functions con admin. *(Decisión del diseñador.)*

**`proposed-link` POST** acepta `location_type?: 'meet'|'in_person'` y
`location_address?: string`.
- Sin `location_type` = `meet`: así las apps actuales siguen igual.
- Con `in_person` sin dirección, usa `config.office_address`.
- La dirección tiene un máximo de 200 caracteres.
- Con `meet`, enviar `location_address` es un error 400.
- Aplica a los tres modos (standard, forced, window).
- El GET público devuelve `location_type` y `location_address` para que `/p/{slug}`
  los muestre.

**`book`**:
- El lugar sale del link cuando hay `proposed_link_slug` (leído de la DB, nunca
  del body).
- Sin link, sale de un nuevo flag público `in_person: boolean` que envía la página
  `/{tipo}-p`, y la dirección siempre es `config.office_address`. El invitado no
  puede mandar una dirección propia.
- Si es presencial, el evento de Google Calendar se crea con `location: <dirección>`,
  sin `conferenceData` y sin `conferenceDataVersion=1`. `meet_link` queda null.
- Se guarda `location_type` y `location_address` en `bookings`.
- El correo de confirmación muestra "Lugar: <dirección>" (con link a Google Maps)
  en vez de la línea de Google Meet.

**`reschedule`** y **`cancel`**: el PATCH a Calendar ya solo cambia horas, así que conserva el
lugar. Los correos de reagendamiento y de cancelación muestran el lugar si es presencial. *(Cancelación incluida por decisión del diseñador.)*

**Margen para reuniones fuera de la oficina** (decidido por Konrad): una reunión es
"fuera de la oficina" si es `in_person` y su dirección es distinta de `config.office_address`
(comparación normalizada: minúsculas, espacios colapsados). Debe quedar un margen de
**30 minutos antes y 30 después** respecto de cualquier otra reunión (en la oficina o por Meet).
En la oficina y por Meet sigue el margen normal (`config.buffer_minutes`, hoy 20).
- Donde la app calcula disponibilidad (`availability`, `availability-month`, y la validación
  en `book` de links `proposal` y `window`):
  - si la reunión que se está agendando es fuera de la oficina, todo intervalo ocupado se
    expande `max(30, buffer_minutes)`;
  - las reservas existentes fuera de la oficina (leídas de `bookings`) se expanden
    `max(30, buffer_minutes)` para cualquier reunión nueva.
- Los eventos que Konrad crea directo en Google Calendar no traen esta marca: usan el
  margen normal. Si un lugar externo lo necesita, Konrad lo bloquea en su calendario.
- Los links `forced` siguen ignorando disponibilidad y margen, como hoy.
- Al crear un link `proposal` fuera de la oficina (web o Duet), `proposed-link` rechaza
  horarios que no respeten el margen. Si hoy no valida disponibilidad al crear, el rechazo
  ocurre al agendar.

**Nueva Edge Function `agent-context`** (GET, solo admin vía `verifyAdmin`): devuelve tipos activos (id, name, duration, description), su `agent_guide` desde `event_type_guides`, y `config.office_address`. También la usa Configuración para leer/guardar las guías (PUT por tipo) y la dirección. Es la única vía de lectura de las guías; el servidor MCP no consulta PostgREST directamente. *(Decisión del diseñador.)*

**Web**:
- `app/[type]/page.tsx`: si `type` coincide exacto con un tipo, se usa ese tipo
  (Meet). Si no, y termina en `-p` y la base coincide con un tipo activo, se usa la
  base con `inPerson`. Si no, es el "no encontrado" actual.
- `BookingPage` con `inPerson`:
  - muestra "Presencial · <dirección>" en el resumen del tipo y en la confirmación;
  - envía `in_person: true` a `book`;
  - la confirmación no muestra el botón de Meet.
- `/p/[slug]` y `ForcedBookingForm` muestran el lugar cuando es presencial.
- Modales `ProposedSlotsModal` y `ForcedSlotsModal` (y el flujo de link de
  ventana, si se crea desde la web) incluyen un selector Meet / Presencial
  (default Meet). Al elegir Presencial aparece un campo de dirección prellenado
  con `office_address`.
- Configuración:
  - campo "Dirección de la oficina";
  - por tipo, campo "Cuándo usarlo (guía para Claude)";
  - validación: un ID de tipo nuevo no puede terminar en `-p`, ni ser `mcp`,
    `oauth`, `p`, `admin`, `login`, `api`, `auth` o `reschedule` (rutas
    estáticas que lo taparían).
- Las URLs generales mostradas en admin pueden ofrecer copiar ambas variantes
  (Meet y `-p`). Queda a criterio del builder.

**Datos iniciales** (en el mismo SQL):
- desactivar `meet-presencial`;
- poblar `agent_guide` con el texto de abajo.

### Parte 2 — Conector MCP

**Autorización (Supabase Auth OAuth 2.1 Server):**
- Activar OAuth Server en el dashboard (Authentication → OAuth Server), con:
  - authorization path `/oauth/consent` sobre el Site URL de la web;
  - registro dinámico de clientes habilitado.
- Migrar a claves JWT asimétricas solo si el spike (abajo) lo exige.
- Nueva página `app/oauth/consent/page.tsx`:
  1. Si no hay sesión, manda a `/login` y vuelve con el `authorization_id`.
  2. Si el usuario no está en `admins`, muestra "Esta cuenta no tiene acceso" y
     rechaza.
  3. Si es admin, muestra el nombre del cliente y qué podrá hacer ("Ver tus tipos
     de reunión y crear, consultar y revocar links de agenda"). Botones Autorizar /
     Rechazar, que usan la API de OAuth de supabase-js (obtener detalles,
     aprobar/denegar).
- El middleware no debe interceptar `/oauth/consent` (la página maneja su propio
  login) ni `/mcp`.

**Servidor MCP** (`app/mcp/route.ts` o `app/[transport]` según la librería),
Streamable HTTP, con la librería de Vercel para MCP en Next.js (`mcp-handler`) y
`@modelcontextprotocol/sdk`:
- Sin Bearer válido responde 401 con `WWW-Authenticate` apuntando al metadata de
  recurso protegido.
- Ese metadata se sirve en `/.well-known/oauth-protected-resource`, con el
  authorization server de Supabase
  (`https://dewvghsgsdhaggesvkhx.supabase.co/auth/v1`).
- Por cada llamada, valida el token igual que `verifyAdmin` (getUser + `admins`).
  Si no es admin, error.
- Las herramientas llaman a las Edge Functions con `Authorization: Bearer <token
  del usuario>`. Nunca usa la service role key.

**Herramientas** (nombres en inglés, descripciones en español):

1. `list_meeting_types` (vía `agent-context`): tipos activos con `id`, `name`, `duration`,
   `description` (la que ve el invitado), `agent_guide`, `url_meet`
   (`https://agenda.chileventures.vc/{id}`) y `url_in_person`
   (`…/{id}-p`), más `office_address`.
   - La descripción de la herramienta le pide a Claude leer `agent_guide` antes de
     elegir y preferir el link general cuando no hay fechas concretas acordadas.
2. `create_custom_link`, con:
   - `event_type_id`;
   - `kind`: `proposal` (2–5 horarios, el invitado elige uno), `forced` (1–10
     horarios que ignoran disponibilidad; requiere `duration_minutes` y `title`)
     o `window` (sin horarios; `window_days` 2–14);
   - `slots`: ISO 8601 con offset. Si llegan sin offset, se interpretan en
     `config.timezone`;
   - `location`: `meet` | `in_person`, más `address?`;
   - `note?`, `guest_name?`, `guest_email?`, `expires_in_days?`, `event_tag?`.

   Devuelve `url`, `slug`, `expires_at` y, para `proposal`, una URL por horario
   (`/p/{slug}?t={idx}`) con su etiqueta legible en hora de Chile, lista para
   pegar en un correo. Los errores de `proposed-link` se devuelven tal cual,
   legibles para el agente.
3. `get_link_status(slug)`: si se usó, quién agendó y cuándo, y si expiró.
4. `revoke_link(slug)`.

**Guía fija de formatos de link** (en la descripción de `create_custom_link`):
- **proposal**: ya miraste el calendario y quieres ofrecer 2–5 opciones concretas.
- **forced**: el horario ya está acordado con la persona, o es fuera de la
  disponibilidad normal. Va con título propio.
- **window**: "agenda cuando quieras en los próximos N días", para follow-ups
  sin fecha fija.
- **Presencial**: cuando la reunión debe ser en persona. Si no es en la oficina,
  indica la dirección.

**Texto inicial de `agent_guide`:**
- `intro` (Intro Call, 45): Compañías con tracción interesante, o founders que
  Konrad considera TOP aunque tengan poca tracción. Puede ser presencial o por
  Meet.
- `short-intro-call` (Intro Call (s), 25): Compañías sin tracción y founders sin
  tracción clara.
- `short-intro` (Short Intro, 15): Proyectos muy incipientes, de largo plazo o en
  el borde de la tesis, con los que Konrad igual quiere reunirse por deferencia o
  buena onda.
- `deep` (Deep Dive, 60): 2ª o 3ª reunión con compañías que ya pasaron la intro,
  para due diligence en profundidad.
- `dr` (Data Review, 20): Revisar un detalle puntual de datos durante la due
  diligence.
- `catchup` (Catch-Up, 30): Follow-up con compañías después de semanas o meses
  sin conversar.
- `office` (Office Hours, 30): Reuniones de apoyo y mentoría, con otro tipo de
  personas.
- `quick` (Quick Chat, 25): Networking con otros fondos, gente de la industria o
  contactos de corporativos.

**Spike primero (bloqueante):** antes de construir el resto, confirmar con un
cliente real (Claude Code: `claude mcp add --transport http …`) que:
1. el registro dinámico y el flujo de consentimiento funcionan con el OAuth Server
   de Supabase;
2. el access token emitido es aceptado por `verifyAdmin` en las Edge Functions
   tal como están.

3. el conector se puede agregar como conector personalizado en claude.ai y en Duet (Konrad hace esta prueba en sus cuentas; si Duet exige cliente estático o URIs de redirección pre-registradas, se ajusta la autorización antes de seguir).

Si (2) falla (por ejemplo por `aud` o algoritmo de firma), el ajuste va en
`_shared/adminAuth.ts` y en el helper duplicado de `proposed-link`, y se reporta
a Konrad antes de seguir.

### Orden de entrega

1. Parte 1 completa (presencial/Meet + `agent_guide` + `office_address`):
   backend, luego web. Deploy con OK.
2. Spike OAuth.
3. Conector MCP y página de consentimiento. Deploy con OK.
4. Konrad agrega el conector en Duet y en claude.ai y lo prueba.

**Límite de uso:** se mantiene el límite actual de `proposed-link` (60 creaciones/hora por admin), compartido entre web, apps y Duet. El conector devuelve el error legible para que el agente se detenga. *(Decisión del diseñador.)*

## Qué queda al builder

- Diseño visual del selector Meet/Presencial y de la página de consentimiento
  (seguir los tokens `.ui-*` del revamp).
- Forma exacta de las respuestas de las herramientas (JSON compacto con lo
  listado arriba).
- Estructura de archivos de la ruta MCP según la librería.
- Si las URLs generales en admin ofrecen la variante `-p`.
- Tests: helpers puros (resolución de `/{tipo}-p`, validación de lugar,
  normalización de slots sin offset) con el patrón `npx tsx lib/*.test.ts` en web
  y `deno test` en backend.
