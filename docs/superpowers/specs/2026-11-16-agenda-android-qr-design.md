# Agenda en Android: QR de follow-up en persona — diseño

Fecha: 2026-11-16 · Estado: borrador para aprobación

## Intención

Konrad está en una reunión o en un evento presencial, conoce a alguien (un lead)
y quiere dejar agendada la llamada/reunión de follow-up **ahí mismo**, antes de
que la conversación se enfríe. Saca su Samsung Galaxy S26 FE, en pocos toques
elige el tipo de cita, aparece un **QR a pantalla completa**, el lead lo escanea
con la cámara de su teléfono y agenda desde su propio celular. Konrad ve en su
pantalla la confirmación ("✓ María agendó jue 20 nov 10:00") antes de
despedirse.

Hoy esto no se puede hacer rápido desde el celular: el admin es web y el flujo
de links está pensado para email/WhatsApp desde el Mac (app de barra de menú,
`agenda-menubar`).

Éxito = de bolsillo a QR en ~5 segundos (widget en la pantalla de inicio →
tipo de cita → QR), el lead agenda sin crear cuenta ni instalar nada, y la
reserva queda marcada con el evento donde se conocieron.

## Objetivos

- App **nativa Android** (Kotlin) para uso personal de Konrad, instalada como
  APK directo en su S26 FE (sin Play Store).
- Login con Google vía Supabase Auth, igual que la app de Mac (solo admins de
  la tabla `admins`). Recuerda la sesión.
- Generar un **QR de uso único** por lead, en dos modos:
  1. **Libre, próximos N días** — el lead ve toda la disponibilidad real del
     tipo de cita, acotada a hoy + N días. **Nuevo.**
  2. **Horarios que elijo** — Konrad toca horarios libres en el celular y el
     lead solo ve esos. Es el link "estándar" de horarios propuestos que ya
     existe (`proposed_links`, `mode='standard'`).
- **Etiqueta de evento opcional** (ej. "Startup Summit 2026"). La app recuerda
  la última usada y la precarga. Queda guardada en la reserva y aparece en la
  descripción del evento de Google Calendar y en la nota del contacto de Google.
  **Decisión de Konrad: no es secreta** — que el lead la vea en el evento de
  Calendar está bien (no se muestra en la landing).
- Pantalla de QR que **espera la reserva** y muestra nombre + fecha/hora cuando
  el lead confirma; botón "Nuevo QR" que vuelve al paso de tipo de cita con la
  misma etiqueta precargada.
- Botón **"Compartir link"** (hoja de compartir de Android → WhatsApp, etc.) por
  si el lead prefiere eso al QR.
- **Widget / acceso directo** en la pantalla de inicio que abre la app en la
  **selección de tipo de cita** (Konrad siempre elige el tipo). Al tocar un tipo
  se genera el QR de inmediato con el último modo, N y etiqueta usados; en la
  pantalla del QR puede cambiarlos (eso regenera el link y anula el anterior).
  Si el último modo fue "elijo", tocar el tipo lleva a la selección de horarios.

## No-objetivos (v1)

- Ver la agenda, cancelar o reagendar reservas.
- Configurar tipos de cita (sigue en la web).
- Play Store, otros usuarios/asistentes, iPhone.
- QR reutilizable para muchas personas (proyectado o impreso). Cada QR es para
  una persona.
- Funcionar sin conexión: crear el link necesita red (ver Restricciones).

## Anti-objetivos (fracasa aunque "funcione")

- Que tarde más de ~5 s de bolsillo a QR en el camino feliz.
- Que el lead tenga que crear cuenta, iniciar sesión o instalar algo.
- Que la disponibilidad que ve el lead difiera de la de la página pública
  `/[tipo]` (mismas reglas: GCal busy, buffer, horario laboral, min_advance).
- Que un mismo QR permita dos reservas.
- Que un QR abandonado (nadie lo escaneó) siga sirviendo más de 2 horas.
- Que haya que iniciar sesión seguido.

## Restricciones

- Costo $0: Supabase free + Vercel free, sin cuenta de Google Play.
- Dos repos separados (`agenda-chileventures` frontend en Vercel,
  `agenda-backend` edge functions con Supabase CLI) más un repo nuevo para la
  app Android. Ver `agenda-backend/HANDOFF.md` para deploy: el frontend se
  deploya a mano con `npx vercel --prod`, las funciones con
  `supabase functions deploy`. El schema **no** vive en migraciones: los
  cambios van como SQL idempotente en `agenda-backend/supabase/sql/` y se
  aplican a mano en el SQL editor antes de deployar las funciones.
- `book` debe seguir fallando cerrado (503) si no puede leer config, freeBusy o
  crear el evento — no relajar eso.
- Señal en eventos puede ser mala: la app debe mostrar errores claros y permitir
  reintentar, sin quedarse colgada.

## Lo decidido

### Uso único y confirmación en vivo
Cada QR = un `proposed_links` nuevo, de uso único (ya existe vía
`used_booking_id` para links estándar). La pantalla del QR consulta el estado
del link periódicamente mientras está visible y, cuando hay reserva, muestra
nombre del invitado y fecha/hora.

### Vida del QR: 2 horas
Decisión de Konrad: un link creado para QR **vence 2 horas después de
creado**, en cualquier modo. Además la app lo anula al generar uno nuevo para
reemplazarlo (cambio de modo/etiqueta o "Nuevo QR"). El backend necesita
aceptar expiración en horas para estos links y una llamada admin para anular
un link no usado.

### Modo nuevo: ventana de N días (`mode='window'`)
- `proposed_links.mode` acepta `'window'` y un campo nuevo `window_days`
  (entero). El link no lleva lista de slots.
- La landing `/p/{slug}` para un link `window` muestra la misma selección de
  día/horario que `/[tipo]`, pero limitada a hoy + `window_days`, y envía el
  `proposed_link_slug` al reservar.
- `book` valida para `window`: link existe, no expiró, no usado, el
  `event_type_id` coincide, el horario cae dentro de la ventana, y **además
  todas las reglas normales de disponibilidad** (a diferencia de `forced`).
  Marca el link como usado igual que el estándar, de forma atómica para que dos
  envíos simultáneos no generen dos reservas.

### Etiqueta de evento
- Campo nuevo `proposed_links.event_tag` (texto corto) y `bookings.event_tag`.
  Se envía en el POST de `proposed-link` para cualquier modo; `book` lo copia a
  la reserva al usar el link.
- Se agrega a la descripción del evento de Google Calendar y a la nota del
  contacto sincronizado.

### App Android
- Kotlin + Jetpack Compose, un solo módulo, espejo funcional de
  `agenda-menubar` (mismo backend, mismo login PKCE de Supabase, misma lógica
  de slots libres reutilizando `availability-month`).
- Repo nuevo hermano: `app agenda konrad/agenda-android/`.
- Distribución: APK firmado con una llave local, instalado por cable/archivo en
  el S26 FE. Aviso de "fuente desconocida" aceptado una vez.
- Flujo: (abrir/widget) → **tipo de cita** → [si el último modo fue "elijo":
  selección de horarios] → QR generado con modo/N/etiqueta recordados (la
  primera vez: modo "libre", N=7, sin etiqueta) → QR a pantalla completa con
  brillo al máximo y pantalla sin apagarse, link en texto debajo, botón
  Compartir, estado "Esperando reserva…" → "✓ Nombre agendó Día Hora" →
  "Nuevo QR".

## Decisiones del diseñador (llamadas mías, revisables)

- **N por defecto = 7 días**, rango permitido 2–14. "Próximos N días" = días
  de calendario en la zona horaria configurada del host, con hoy como día 1
  (N=7 → hoy y los 6 días siguientes). Mínimo 2 para que un QR generado tarde
  no quede sin horarios. La regla vive en una función pura en `_shared/` y la
  landing usa la misma definición, para que no difieran.
- **Botón "Compartir"**: si Konrad comparte el link (WhatsApp, etc.), el lead
  va a agendar más tarde, así que compartir **extiende** la expiración a la
  normal (fin de la ventana en modo `window`; 7 días en modo "elijo") y la app
  deja de anularlo al salir. Los 2 h aplican al QR mostrado en persona.
- **Selección de tipo**: los tipos de cita se listan en el orden en que los da
  el backend, con el último usado primero.
- **Modo "elijo" mantiene 2–5 horarios** (constraint actual de links
  estándar), para no tocar esa regla.
- **Privacidad del estado de reserva**: el GET público de `proposed-link` NO
  debe devolver nombre ni datos del invitado; la app obtiene nombre y hora por
  una vía autenticada de admin.
- **Admin web**: v1 muestra la etiqueta en la lista de reservas si es barato;
  no hay UI web para crear links `window`.

## Lo que queda al builder

- Cómo consulta la app el estado (polling cada pocos segundos vs. realtime),
  siempre que se detenga al salir de la pantalla.
- Forma exacta del endpoint/campo autenticado para leer la reserva de un link.
- Diseño visual de la app (seguir el estilo de la web: logo, colores).
- Librería de QR, almacenamiento seguro de tokens (Android Keystore /
  EncryptedSharedPreferences), estructura del widget.
- Tests: lógica pura (validación de ventana en `_shared/`, con `deno test`) y
  lógica de la app sin red; prueba real end-to-end en el S26 FE.
- Orden de deploy: SQL → funciones → frontend → APK.
