# Cita forzada "one time" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el admin cree un link de uso único con duración y horarios libres (ignorando disponibilidad) donde el invitado solo deja su email para reservar.

**Architecture:** Se extiende `proposed_links` con `mode='forced'`. La lógica pura (validación de slots, claim, nombre desde email) vive en `_shared/forcedLink.ts` con tests Deno. `book` agrega una rama temprana para links forzados que salta disponibilidad pero reusa la creación de evento GCal + insert en `bookings`. En el frontend, un modal nuevo de creación y una vista "solo email" en `/p/[slug]`.

**Tech Stack:** Supabase Edge Functions (Deno 2, `jsr:@std/assert@1`), Postgres, Next.js 16 / React 19 / Tailwind, tests frontend con `npx tsx`.

**Spec:** `docs/superpowers/specs/2026-11-10-cita-forzada-one-time-design.md`

## Global Constraints

- Dos repos: backend `agenda-backend/` (deploy `supabase functions deploy <fn> --no-verify-jwt --project-ref dewvghsgsdhaggesvkhx`), frontend `agenda-chileventures/` (deploy = `git push` a `main`: `.github/workflows/deploy-production.yml` despliega a Vercel prod; fallback manual `npx vercel --prod --yes --scope encomwalkers-projects`). Commits en cada repo por separado; **no pushear el frontend a `main` hasta que el backend esté deployado**, porque cada push a `main` sale a producción.
- Type-check backend: `export PATH="/usr/local/bin:/opt/homebrew/bin:$HOME/.deno/bin:$PATH"; deno check supabase/functions/<fn>/index.ts`.
- Forced: slots **1–10**, futuros, deduplicados; `duration_minutes` **5–480**; expiración **1–30 días, default 7**; `title` ≤ 120 chars.
- Estándar sin cambios: slots 2–5, expiración 1–14.
- Solo `proposed_links.mode = 'forced'` en DB habilita saltarse disponibilidad; nunca un flag del body de `book`.
- Copy en español, tono actual. Selector admin: cada 15 min, 07:00–22:00 hora host (`America/Santiago`), todos los días.
- Nombre derivado = parte local del email antes de `@`.
- Reagendar una forzada → calendario normal (sin cambios en `reschedule`).

## Review Focus

1. **Doble clic / dos pestañas** sobre el mismo link forzado → exactamente una reserva; la segunda recibe 409 "Este link ya fue usado". (Task 1 test de `claimResult`; Task 3 verificación manual con dos requests en paralelo.)
2. **Fallo de GCal después del claim** → el link queda liberado (`claimed_at = null`) y el invitado puede reintentar. (Task 3 step de release + verificación manual con token inválido.)
3. **Bypass de un link estándar**: un `proposed_link_slug` con `mode='standard'` debe seguir pasando por todas las validaciones de disponibilidad. (Task 3 verificación manual con slot ocupado.)
4. **Slot fuera de la lista / datetime con otro formato** (ej. `+00:00` vs `Z`, milisegundos) → se compara en ms UTC; fuera de lista → 400. (Task 1 test `isOfferedSlot`.)
5. **Link expirado o slot que ya pasó** mientras el invitado tenía la página abierta → 410/400 con mensaje claro, no 500. (Task 1 tests; Task 6 estados de UI.)

---

### Task 1: Lógica pura compartida `forcedLink.ts`

**Files:**
- Create: `agenda-backend/supabase/functions/_shared/forcedLink.ts`
- Test: `agenda-backend/supabase/functions/_shared/forcedLink_test.ts`

**Interfaces:**
- Produces:
  - `FORCED_LIMITS = { minSlots: 1, maxSlots: 10, minDuration: 5, maxDuration: 480, minExpiresDays: 1, maxExpiresDays: 30, defaultExpiresDays: 7, maxTitleLen: 120 }`
  - `validateForcedSlots(input: unknown, nowMs: number): { ok: true; slots: string[] } | { ok: false; error: string }` — ISO UTC sin millis, ordenados.
  - `validateDuration(input: unknown): { ok: true; minutes: number } | { ok: false; error: string }`
  - `isOfferedSlot(slots: string[], datetime: string): boolean` — comparación por `Date.parse` ms.
  - `deriveNameFromEmail(email: string): string`
  - `type ForcedLinkRow = { slug: string; mode: string; event_type_id: string; slots: string[]; duration_minutes: number | null; title: string | null; expires_at: string; used_booking_id: string | null; claimed_at: string | null }`
  - `checkForcedLink(link: ForcedLinkRow, datetime: string, nowMs: number): { ok: true } | { ok: false; status: 400 | 409 | 410; error: string }`

- [ ] **Step 1: Write failing tests** (`deno test`, `assertEquals`)
  - `validateForcedSlots([], now)` → `ok:false`; 1 slot futuro → `ok:true`; 11 slots → `ok:false`; slot pasado → `ok:false`; `["2026-12-01T13:00:00.000Z","2026-12-01T13:00:00+00:00"]` → `ok:false` (duplicado); orden de salida ascendente sin millis.
  - `validateDuration(4)`/`481`/`"60"`/`30.5` → `ok:false`; `90` → `{ok:true, minutes:90}`.
  - `isOfferedSlot(["2026-12-01T13:00:00Z"], "2026-12-01T13:00:00.000+00:00")` → `true`; otra hora → `false`.
  - `deriveNameFromEmail("ana.perez@acme.com")` → `"ana.perez"`.
  - `checkForcedLink`: `mode:'standard'` → `{ok:false,status:400}`; expirado → `410`; `used_booking_id` no nulo → `409`; `claimed_at` no nulo → `409`; slot no ofrecido → `400`; slot en el pasado → `400`; caso válido → `{ok:true}`.
- [ ] **Step 2:** `deno test supabase/functions/_shared/forcedLink_test.ts` → FAIL (módulo no existe).
- [ ] **Step 3:** Implementar las funciones en `forcedLink.ts` (sin imports de Supabase; puro).
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit en `agenda-backend`: `feat(forced): lógica pura de links forzados`.

### Task 2: Schema + `proposed-link` acepta modo forzado

**Files:**
- Create: `agenda-backend/supabase/sql/2026-11-10-forced-links.sql` (SQL del spec, sección Datos, idempotente con `add column if not exists`)
- Modify: `agenda-backend/supabase/functions/proposed-link/index.ts` (`handlePost` ~l.155–260, `handleGet` ~l.262–305, header comment)

**Interfaces:**
- Consumes: `validateForcedSlots`, `validateDuration`, `FORCED_LIMITS` (Task 1).
- Produces: POST body acepta `mode?: 'standard'|'forced'`, `duration_minutes?: number`, `title?: string`. GET responde además `mode`, `duration_minutes`, `title`. Respuesta POST sin cambios `{ slug, url, expires_at }`.

- [ ] **Step 1:** Aplicar el SQL en Supabase (SQL editor o MCP `apply_migration` sobre `dewvghsgsdhaggesvkhx`) **previa confirmación del usuario**; verificar con `select column_name from information_schema.columns where table_name in ('proposed_links','bookings')` que existen `mode, duration_minutes, title, claimed_at, forced`.
- [ ] **Step 2:** En `handlePost`: si `mode === 'forced'` usar `validateForcedSlots`, exigir `validateDuration`, `title` trim ≤ 120, expiración 1–30 default 7; si no, flujo actual intacto. `mode` distinto de `'standard'|'forced'|undefined` → 400. Insertar `mode, duration_minutes, title`. Agregar `mode` al log "Proposed link created".
- [ ] **Step 3:** En `handleGet`: agregar `mode, duration_minutes, title` al select y a la respuesta.
- [ ] **Step 4:** `deno check supabase/functions/proposed-link/index.ts` → sin errores.
- [ ] **Step 5:** Commit: `feat(proposed-link): modo forzado con duración y título`.

### Task 3: Rama forzada en `book`

**Files:**
- Modify: `agenda-backend/supabase/functions/book/index.ts`

**Interfaces:**
- Consumes: `checkForcedLink`, `deriveNameFromEmail`, `ForcedLinkRow` (Task 1); columnas de Task 2.
- Produces: `POST /book` con `{ event_type_id, datetime, email, proposed_link_slug, user_timezone? }` y link forzado → `200` con la misma forma de respuesta que una reserva normal; errores `400/409/410` con `{ error }`.

- [ ] **Step 1:** Justo después de validar el formato de `proposed_link_slug` (~l.160–170) y **antes** del chequeo de `name` obligatorio y del límite de 90 días: si hay slug, leer el link (`select slug, mode, event_type_id, slots, duration_minutes, title, expires_at, used_booking_id, claimed_at`). Si `mode === 'forced'` → `isForced = true`; si no, seguir el flujo actual sin cambios.
- [ ] **Step 2:** Con `isForced`: validar email (mismo regex); `name = name?.trim() || deriveNameFromEmail(email)`; `checkForcedLink(link, datetime, Date.now())` → si `!ok` responder con su `status`/`error` y log `warn`; exigir `event_type_id === link.event_type_id`. Saltar: 90 días, `phone_mode`, `min_advance_hours`, freeBusy, conflicto DB (envolver esos bloques en `if (!isForced)`).
- [ ] **Step 3:** Duración efectiva: `const durationMin = isForced ? link.duration_minutes! : eventType.duration`; usarla en `endTime`, en el evento GCal y en el insert de `bookings` (`duration`). Título GCal: `isForced && link.title ? link.title : buildSummary(...)`.
- [ ] **Step 4:** Claim atómico antes de crear el evento GCal: `update proposed_links set claimed_at=now() where slug=? and claimed_at is null and used_booking_id is null` con `.select('slug')`; 0 filas → 409 "Este link ya fue usado". Si falla la creación GCal o el insert de `bookings` → `update ... set claimed_at = null where slug=?` antes de devolver el error.
- [ ] **Step 5:** Insert `bookings` con `forced: isForced`. El marcado `used_booking_id` existente (~l.656) se mantiene para ambos modos. Log `info` "Forced booking created" con `proposed_slug`.
- [ ] **Step 6:** `deno check supabase/functions/book/index.ts` + `deno test supabase/functions/` → PASS.
- [ ] **Step 7:** Verificación manual (`supabase functions serve` o deploy a prod con confirmación del usuario): (a) link forzado sobre un horario ocupado → 200 y evento en GCal; (b) dos `curl` en paralelo al mismo link → un 200 y un 409; (c) link estándar sobre horario ocupado → sigue rechazado; (d) slot no ofrecido → 400.
- [ ] **Step 8:** Commit: `feat(book): reservas forzadas desde links one-time`.

### Task 4: Helpers frontend del selector libre

**Files:**
- Create: `agenda-chileventures/lib/forcedSlots.ts`
- Test: `agenda-chileventures/lib/forcedSlots.test.ts` (estilo de `calendarTemplate.test.ts`, `npx tsx`)

**Interfaces:**
- Consumes: `wallTimeInTzToDate` de `lib/timezone.ts`.
- Produces:
  - `forcedTimeGrid(): { hour: number; minute: number }[]` — 07:00 a 22:00 cada 15 min (61 entradas, incluye 22:00).
  - `slotConflicts(startIso: string, durationMin: number, busy: { start: string; end: string }[]): { start: string; end: string }[]` — bloques que se solapan (`busyStart < end && busyEnd > start`).
  - `buildWhatsappText(opts: { url: string; title: string; duration: number; slots: string[]; hostTz: string; note?: string | null }): string`

- [ ] **Step 1:** Tests: largo de grid 61, primero `{7,0}`, último `{22,0}`; `slotConflicts` con bloque que toca solo el borde → `[]`, con solape parcial → 1; `buildWhatsappText` contiene la URL, el título, `"60 min"` y una línea por slot.
- [ ] **Step 2:** `npx tsx lib/forcedSlots.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit en `agenda-chileventures`: `feat(forced): helpers de selector libre`.

### Task 5: Modal admin "Cita forzada"

**Files:**
- Create: `agenda-chileventures/components/ForcedSlotsModal.tsx`
- Modify: `agenda-chileventures/app/admin/settings/page.tsx` (botón junto a "Link Email" ~l.836, estado `forcedFor`, render del modal ~l.905)
- Modify: `agenda-chileventures/app/admin/link-email/[eventType]/page.tsx` (si `?mode=forced` renderiza `ForcedSlotsModal`)

**Interfaces:**
- Consumes: `forcedTimeGrid`, `slotConflicts`, `buildWhatsappText` (Task 4); `buildProposalEmail`, `copyProposalToClipboard` (`lib/proposalEmail.ts`); `availability-month` para busy; POST `proposed-link` (Task 2).
- Produces: `export default function ForcedSlotsModal(props: { eventType: EventType; config: Config; onClose: () => void })` — mismas props que `ProposedSlotsModal`.

- [ ] **Step 1:** UI: título (opcional, placeholder `Reunión con …`), duración (number, default `eventType.duration`), calendario con todos los días futuros habilitados, grilla `forcedTimeGrid()`; cada hora con conflictos se pinta ámbar con tooltip "Choca con HH:MM–HH:MM" pero es seleccionable; lista de seleccionados (1–10); nota; email invitado opcional; expiración (1–30, default 7).
- [ ] **Step 2:** Submit: POST con `mode:'forced'`, `duration_minutes`, `title`, `slots`, `note`, `guest_email_hint`, `expires_in_days`. Errores del servidor se muestran tal cual.
- [ ] **Step 3:** Resultado: botones "Copiar link", "Copiar para email" (`buildProposalEmail` con `eventTypeName: title || eventType.name`, `duration: duration_minutes`, `fullBookingUrl: null`), "Copiar para WhatsApp" (`buildWhatsappText`).
- [ ] **Step 4:** Botón "Cita forzada" en settings y soporte `?mode=forced` en `/admin/link-email/[eventType]`. En la lista de reservas de `app/admin/page.tsx`, agregar `forced` al select y mostrar un badge "Forzada" cuando sea `true`.
- [ ] **Step 5:** `npm run lint` + `npx tsc --noEmit` → sin errores; probar en `npm run dev` que se crea un link sobre un horario ocupado y que los tres botones copian.
- [ ] **Step 6:** Commit: `feat(admin): modal de cita forzada one-time`.

### Task 6: Landing `/p/[slug]` modo forzado (solo email)

**Files:**
- Create: `agenda-chileventures/components/ForcedBookingForm.tsx`
- Modify: `agenda-chileventures/app/p/[slug]/page.tsx` (`ProposalData` agrega `mode`, `duration_minutes`, `title`; bifurca render)

**Interfaces:**
- Consumes: GET `proposed-link` (Task 2), POST `book` rama forzada (Task 3).
- Produces: `export default function ForcedBookingForm(props: { slug: string; eventTypeId: string; datetime: string; guestTz: string; emailHint: string | null; onBooked: (r: { meet_link?: string | null }) => void })`

- [ ] **Step 1:** Si `data.mode === 'forced'`: cabecera con `title || event_type.name` y `duration_minutes` min; lista de slots en TZ del invitado (reusar formateo actual); al elegir uno (`?t=idx`) se muestra `ForcedBookingForm` en vez de `BookingPage`.
- [ ] **Step 2:** `ForcedBookingForm`: un input email (prellenado con hint) + "Confirmar"; POST `book` con `{ event_type_id, datetime, email, proposed_link_slug, user_timezone }`. Mensajes: 409 → "Este link ya fue usado", 410 → "Este link expiró", otro → `error` del servidor. Éxito → pantalla de confirmación con fecha/hora en su TZ y "Te llegó la invitación al correo".
- [ ] **Step 3:** Estados de carga existentes (`used_booking_id`, `expired`) aplican igual a forzados.
- [ ] **Step 4:** `npm run lint` + `npx tsc --noEmit`; E2E local: crear link forzado (Task 5) → abrir `/p/{slug}` → reservar con email → evento en GCal con duración del link; recargar → "ya usado".
- [ ] **Step 5:** Commit: `feat(landing): reserva forzada solo con email`.

### Task 7: Deploy y handoff

**Files:**
- Modify: `agenda-backend/HANDOFF.md` (bloque de estado actual: feature + SQL aplicado)

- [ ] **Step 1:** Con confirmación del usuario: deploy `proposed-link` y `book` (comando de Global Constraints); `curl` GET `proposed-link?slug=<forzado>` devuelve `mode:"forced"`. Actualizar HANDOFF.md, commit y `git push origin main` en `agenda-backend` (GitHub; no despliega nada).
- [ ] **Step 2:** Con confirmación del usuario: `git push origin main` en `agenda-chileventures` → dispara el workflow "Deploy to production"; verificar con `gh run watch` (o `gh run list --workflow deploy-production.yml -L 1`) que termina en `success`. Si falla, fallback manual con el CLI de Vercel.
- [ ] **Step 3:** Repetir E2E de Task 6 en producción con un horario ocupado real; luego cancelar esa reserva de prueba.
