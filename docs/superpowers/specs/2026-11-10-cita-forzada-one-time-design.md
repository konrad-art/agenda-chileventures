# Cita forzada "one time" — diseño

Fecha: 2026-11-10 · Estado: borrador para aprobación

## Por qué

Con leads muy calificados Konrad quiere agendar **sí o sí** en los días/horas en
que el lead puede, aunque eso choque con otra cita, con el buffer o caiga fuera
de su horario laboral. Hoy el link de horarios propuestos (`/p/[slug]`) no sirve
para esto: el modal deshabilita horarios ocupados y `book` rechaza la reserva
si hay conflicto en Google Calendar, en la DB o en el buffer.

## Qué es

Un link de **uso único** que Konrad configura para un caso específico:

- **Duración** libre para ese caso (no la del tipo de cita).
- **Horarios** elegidos a mano, sin filtrar por disponibilidad.
- El invitado **solo deja su email** (nada más) y elige uno de los horarios.
- Igual que los links propuestos actuales: entrega **URL copiable** y
  **bloque copy‑paste** para email (HTML + texto plano) / WhatsApp u otro canal.

## Objetivos

1. Crear la cita forzada desde el admin en < 1 minuto.
2. El invitado reserva con un solo campo (email) + un clic en el horario.
3. La reserva **ignora** disponibilidad: GCal busy, conflictos en DB, buffer,
   horario laboral, días laborales, `min_advance_hours`, `max_days_ahead`.
4. Crea el evento en Google Calendar con Meet e invitación al invitado, igual
   que una cita normal, y queda registrada en `bookings`.
5. El link muere al usarse (o al expirar).

## No-objetivos

- No es un tipo de cita reutilizable ni aparece en la página pública.
- No reemplaza al link de horarios propuestos estándar (ese sigue igual).
- No pide nombre, teléfono, notas ni campos extra.

## Anti-objetivos (sería un fracaso aunque "funcione")

- Que cualquiera pueda saltarse la disponibilidad pegándole directo a `book`
  sin un link forzado válido creado por un admin.
- Que un mismo link genere dos reservas (doble clic, dos pestañas).
- Que el invitado pueda reservar un horario que no estaba en el link.

## Diseño

### Datos — extender `proposed_links` (sin tabla nueva)

El schema vive en Supabase (no hay migraciones en el repo); se aplica por SQL.

```sql
alter table proposed_links
  add column mode text not null default 'standard'
    check (mode in ('standard','forced')),
  add column duration_minutes int
    check (duration_minutes is null or duration_minutes between 5 and 480),
  add column title text,           -- nombre del evento, ej. "Reunión Konrad × Acme"
  add column claimed_at timestamptz; -- claim atómico de uso único (solo forced)

alter table bookings add column forced boolean not null default false;
```

`mode='forced'` es la única llave que habilita saltarse la disponibilidad.
Reutilizamos `slug`, `slots`, `note`, `guest_email_hint`, `expires_at`,
`used_booking_id`.

### Backend

**`proposed-link` POST** acepta `mode: 'forced'`, `duration_minutes`, `title`.
Para `forced`:
- Slots: **1 a 10** (estándar sigue 2–5), futuros, deduplicados. *(mi decisión)*
- `duration_minutes` obligatorio, 5–480.
- `event_type_id` sigue siendo obligatorio: se usa como "base" para plantillas
  de título/descripción del evento en GCal y para el registro en `bookings`.
- Expira 1–30 días, default 7. *(mi decisión)*

**`proposed-link` GET** devuelve además `mode`, `duration_minutes`, `title`.

**`book`** — rama forzada, activada solo si llega `proposed_link_slug` y el
link en DB tiene `mode='forced'`:
- Validaciones que **se mantienen**: link existe, no expirado, no usado,
  `datetime` ∈ `slots`, email válido, no en el pasado, rate limit, CORS.
- Validaciones que **se saltan**: freeBusy de GCal, conflicto DB, buffer,
  horario/días laborales, `min_advance_hours`, `max_days_ahead`, `phone_mode`,
  nombre obligatorio.
- `duration` = `duration_minutes` del link (no la del tipo).
- `name`: si no viene, se deriva del email (parte antes de `@`). *(mi decisión)*
- **Uso único atómico**: reservar el link *antes* de crear el evento con
  `update proposed_links set claimed_at = now() where slug=? and claimed_at is null and used_booking_id is null returning slug`;
  si no actualiza filas → 409 "este link ya fue usado". Si falla la creación
  del evento en GCal, se libera el claim. Esto cierra la carrera doble clic.
- Se crea el evento en GCal con Meet + invitación (mismo código que hoy),
  título = `title` del link si existe, si no la plantilla del tipo.
- `bookings` guarda `forced = true` (columna nueva, bool default false) para
  poder distinguirlas en el admin y en logs.
- Log `info` "Forced booking created" con slug y admin creador.

**Cancelar / reagendar**: el invitado recibe link de **cancelar** como siempre.
**Reagendar** en una cita forzada lleva al calendario normal (con
disponibilidad); no reabre el link forzado. *(mi decisión — simple y seguro)*

### Frontend

**Admin** — nuevo botón "Cita forzada" junto a "Proponer horarios" en
`/admin/settings` (y ruta directa `/admin/link-email/[eventType]?mode=forced`).
Abre un modal (variante de `ProposedSlotsModal`, o el mismo con `mode`):
- Título del evento (opcional), tipo base (select), duración (input min).
- Selector de horarios **libre**: calendario con todos los días habilitados y
  horas cada 15 min de 07:00 a 22:00 *(mi decisión)*. Los ocupados se
  muestran **marcados en ámbar como advertencia** ("choca con X"), pero se
  pueden elegir.
- Nota opcional, email del invitado opcional (prellena el campo), expiración.
- Al generar: mismas salidas que hoy — copiar URL, copiar bloque email
  (reusa `lib/proposalEmail.ts` con la duración/título del link), copiar texto
  plano para WhatsApp.

**Landing `/p/[slug]`** — si `mode==='forced'`:
- Muestra título, duración, nota y los horarios (en TZ del invitado, como hoy).
- Al elegir un horario: formulario con **solo email** (prellenado si hay hint)
  y botón "Confirmar". No usa `BookingPage` completo; componente pequeño propio.
- Estados: usado / expirado / error 409 con mensajes claros.

## Restricciones

- Dos repos y dos deploys: backend con Supabase CLI (`proposed-link`, `book`),
  frontend con `vercel --prod` (ver `agenda-backend/HANDOFF.md`).
- Cambio de schema aplicado a mano en Supabase antes de deployar funciones.
- No romper el flujo estándar de links propuestos ni las reservas públicas.

## Queda a criterio del builder

- Si el modal forzado es un componente nuevo o `ProposedSlotsModal` con `mode`.
- Copy exacto de textos y mensajes de error (en español, tono actual).
- Tests: al menos unit tests de la validación de slots forzados y del bloque
  de email; prueba manual end-to-end en localhost antes de deploy.
