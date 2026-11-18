# Agenda Android — QR de follow-up · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Konrad genera desde su Galaxy S26 FE un QR de uso único (vida 2 h) que un lead escanea para agendar un follow-up, en modo "libre próximos N días" o "horarios que elijo", con etiqueta de evento opcional, y ve la confirmación en vivo.

**Architecture:** El backend (`proposed-link`, `book`) gana un modo de link `window`, una etiqueta `event_tag`, expiración en horas, acciones admin `share`/`revoke` y un GET de estado admin; la regla de la ventana vive en una función pura y el GET público devuelve `window_end` ya calculado para que la web no la duplique. La landing `/p/{slug}` reusa `BookingPage` acotado a la ventana. Una app Android nueva (Kotlin + Compose) espeja `agenda-menubar`: login PKCE de Supabase, lista de tipos, selección de horarios, pantalla de QR con polling de estado y un widget.

**Tech Stack:** Supabase Edge Functions (Deno 2, `deno test`), Postgres (SQL idempotente aplicado a mano), Next.js 16 / React 19 (`npx tsx` para tests de `lib/`), Android: Kotlin 2.0.21, AGP 8.7.3, Jetpack Compose (BOM 2024.12.01), Glance 1.1.1, OkHttp 4.12.0, kotlinx-serialization 1.7.3, ZXing core 3.5.3, androidx.security-crypto 1.1.0-alpha06, JUnit 4.13.2.

**Spec:** `agenda-chileventures/docs/superpowers/specs/2026-11-16-agenda-android-qr-design.md`

## Global Constraints

- Repos: `agenda-backend/` (edge functions), `agenda-chileventures/` (web), `agenda-android/` (nuevo, `git init`). Rutas abajo son relativas a `app agenda konrad/`.
- Schema NO vive en migraciones: SQL idempotente en `agenda-backend/supabase/sql/`, aplicado en el SQL editor de Supabase (proyecto `dewvghsgsdhaggesvkhx`) **antes** de deployar funciones.
- Orden de deploy: SQL → `proposed-link` + `book` → frontend → APK. Cada deploy a prod requiere el OK explícito de Konrad en el momento.
- Deploy funciones: `supabase functions deploy <fn> --no-verify-jwt --project-ref dewvghsgsdhaggesvkhx` desde `agenda-backend/` con `PATH="/usr/local/bin:/opt/homebrew/bin:$HOME/.deno/bin:$PATH"`. Frontend: `npx vercel --prod --yes --scope encomwalkers-projects` (git push NO deploya).
- `book` sigue fallando cerrado (503 vía `unavailable(...)`) ante lecturas/creación fallidas. No relajar.
- Vida del QR: **2 horas** desde creado (`expires_in_hours: 2`), cualquier modo.
- Ventana: `window_days` entero **2–14**, default **7**; días de calendario en `config.timezone`, hoy = día 1 (N=7 → hoy + 6 días siguientes).
- Modo "elijo": 2–5 horarios (constraint actual de `standard`).
- Compartir extiende expiración: `window` → fin de la ventana; `standard` → creado + 7 días.
- `event_tag`: opcional, trim, máx **80** chars, vacío → null. Visible para el lead en el evento de Calendar; NO se muestra en la landing ni en el GET público.
- GET público de `proposed-link` nunca devuelve nombre/email del invitado ni `event_tag`.
- Texto exacto en descripción de Calendar: línea final `Nos conocimos en: {tag}` precedida de línea en blanco. Nota del contacto: `Agendó {tipo} el {fecha} (en {tag})`.
- Texto exacto de confirmación en la app: `✓ {nombre} agendó {día abreviado} {d} {mes abreviado} {HH:mm}` en es-CL y `config.timezone` (ej. `✓ María agendó jue 20 nov 10:00`).
- Android: package `vc.chileventures.agenda`, minSdk 31, targetSdk 35, redirect OAuth `agendaqr://auth-callback`. APK firmado con llave local fuera del repo; sin Play Store.
- UI en español, sin cuenta ni instalación para el lead.

## Review Focus

1. **Señal mala al generar**: el POST tarda o falla → la app muestra error con "Reintentar" en ≤10 s, nunca un spinner eterno ni un QR de un link que no se creó. (Test en Task 7: `QrViewModelTest.createFailureShowsRetry`.)
2. **Sesión vencida tras días sin abrir la app**: el access token expiró → se refresca antes de llamar; si el refresh falla, vuelve a Login en vez de mostrar "401". (Test en Task 6: `AuthDecisionTest`.)
3. **Lead escanea un QR ya reemplazado o vencido**: la landing muestra "expiró", no un calendario que luego `book` rechaza. (Test en Task 2: `revoke` deja `expired: true`; Task 3 verificación manual.)
4. **Ventana cruzando cambio de horario de Chile** (abril/septiembre): `window_end` debe ser medianoche local real, no 24 h × N. (Test en Task 1: `windowEndMs across DST`.)
5. **Polling que sigue corriendo** con la pantalla apagada o al salir → batería y requests inútiles. (Test en Task 7: `QrViewModelTest.pollingStopsWhenStopped`.)

---

### Task 1: Reglas puras del QR (`_shared/qrLink.ts`) + SQL

**Files:**
- Create: `agenda-backend/supabase/functions/_shared/qrLink.ts`
- Create: `agenda-backend/supabase/functions/_shared/qrLink_test.ts`
- Create: `agenda-backend/supabase/sql/2026-11-18-qr-links.sql`

**Interfaces:**
- Produces:
  - `QR_LIMITS = { minWindowDays: 2, maxWindowDays: 14, defaultWindowDays: 7, minExpiresHours: 1, maxExpiresHours: 24, maxEventTagLen: 80, standardShareDays: 7 } as const`
  - `validateWindowDays(input: unknown): { ok: true; days: number } | { ok: false; error: string }`
  - `cleanEventTag(input: unknown): string | null`
  - `windowEndMs(createdAtMs: number, windowDays: number, tz: string): number` — instante de la medianoche local (en `tz`) que inicia el día `createdLocalDate + windowDays`.
  - `isInWindow(datetimeMs: number, createdAtMs: number, windowDays: number, tz: string): boolean` — `datetimeMs < windowEndMs(...)`.
  - `shareExpiresAtMs(link: { mode: string; created_at: string; window_days: number | null }, tz: string): number`
  - `withEventTag(description: string, tag: string | null): string`

- [ ] **Step 1: Write failing tests** in `qrLink_test.ts` (estilo de `forcedLink_test.ts`, `assertEquals` de `jsr:@std/assert`):
  - `validateWindowDays`: `7`→ok 7; `2` y `14` ok; `1`, `15`, `7.5`, `"7"`, `null` → `ok:false`.
  - `cleanEventTag`: `"  Summit  "`→`"Summit"`; `""`/`"   "`/`undefined`/`5` → `null`; 100 chars → 80 chars.
  - `windowEndMs(Date.parse("2026-11-18T23:30:00-03:00"), 7, "America/Santiago") === Date.parse("2026-11-25T00:00:00-03:00")`.
  - `windowEndMs across DST`: creado `2027-04-01T10:00:00-03:00`, N=7, tz Santiago → `Date.parse("2027-04-08T00:00:00-04:00")` (Chile vuelve a UTC-4 el primer domingo de abril).
  - `isInWindow`: con creado 2026-11-18 12:00 -03, N=2 → `2026-11-19T23:00-03:00` true, `2026-11-20T00:00-03:00` false.
  - `shareExpiresAtMs({mode:"window", created_at:"2026-11-18T15:00:00Z", window_days:7}, "America/Santiago") === windowEndMs(...)`; `mode:"standard"` → created + 7·24 h.
  - `withEventTag("A", "Summit") === "A\n\nNos conocimos en: Summit"`; `withEventTag("A", null) === "A"`.

- [ ] **Step 2: Run** `deno test supabase/functions/_shared/qrLink_test.ts` (desde `agenda-backend/`). Expected: FAIL, módulo no existe.

- [ ] **Step 3: Implement** `qrLink.ts` sin dependencias. Para la medianoche local usa `Intl.DateTimeFormat(..., { timeZone: tz, year, month, day })` para obtener la fecha local de `createdAtMs`, suma días en aritmética de calendario (UTC Date con y/m/d), y resuelve el offset de esa medianoche probando el offset de `tz` en ese instante (dos pasadas: offset estimado → recomputar con el offset del instante resultante).

- [ ] **Step 4: Run** el mismo comando. Expected: PASS.

- [ ] **Step 5: Write SQL** `2026-11-18-qr-links.sql`, idempotente como `2026-11-10-forced-links.sql`:
  - `proposed_links.window_days int`, `proposed_links.event_tag text`, `bookings.event_tag text` (`add column if not exists`).
  - Reemplazar `proposed_links_mode_chk` → `mode in ('standard','forced','window')`.
  - `proposed_links_window_chk`: `(mode = 'window') = (window_days is not null)` y `window_days is null or window_days between 2 and 14`.
  - `proposed_links_event_tag_chk`: `event_tag is null or char_length(event_tag) <= 80`.
  - Reemplazar `proposed_links_slots_shape` agregando `(mode = 'window' and jsonb_array_length(slots) = 0)`.

- [ ] **Step 6: Commit** (en `agenda-backend/`): `git add supabase/functions/_shared/qrLink*.ts supabase/sql/2026-11-18-qr-links.sql && git commit -m "feat(qr): reglas puras de ventana/etiqueta y SQL de links QR"`

---

### Task 2: `proposed-link` — modo window, etiqueta, horas, share/revoke, estado admin

**Files:**
- Modify: `agenda-backend/supabase/functions/proposed-link/index.ts` (header doc L1-15, `handlePost` ~L170-290, `handleGet` ~L292-350, router ~L355-375, CORS methods L59)

**Interfaces:**
- Consumes: Task 1 (`QR_LIMITS`, `validateWindowDays`, `cleanEventTag`, `windowEndMs`, `shareExpiresAtMs`).
- Produces (contrato HTTP que usa Android y la landing):
  - `POST` body agrega `mode: "window"`, `window_days?: number`, `event_tag?: string`, `expires_in_hours?: number` (1–24; si viene, gana sobre `expires_in_days`). `window` → `slots` ausente o `[]`, se guarda `[]`. Respuesta igual: `{ slug, url, expires_at }`.
  - `PATCH ?slug=X` admin, body `{ action: "share" }` → `expires_at = shareExpiresAtMs(link, config.timezone)` (solo si no usado) → `200 { expires_at }`; `{ action: "revoke" }` → si `used_booking_id is null and claimed_at is null`, `expires_at = now()` → `200 { revoked: boolean }`. No admin → 401. Slug inexistente → 404.
  - `GET ?slug=X&status=1` con `Authorization` admin → `200 { used: boolean, expired: boolean, booking: { name: string, datetime: string } | null }` (join a `bookings` por `used_booking_id`). Sin admin → 401.
  - `GET ?slug=X` público agrega `window_days: number | null` y `window_end: string | null` (ISO, de `windowEndMs(created_at, window_days, config.timezone)`); sigue sin `event_tag` ni datos de reserva.

- [ ] **Step 1: Implement POST** — aceptar `mode === "window"`; validar `window_days` con `validateWindowDays` (obligatorio en window, prohibido en otros); `event_tag` con `cleanEventTag` en todos los modos; `expires_in_hours` entero en `[QR_LIMITS.minExpiresHours, maxExpiresHours]` → `expiresAt = now + h·3600 s`. Insert agrega `window_days`, `event_tag`, `mode`. Log incluye `mode` y `has_tag`.
- [ ] **Step 2: Implement PATCH** como `handlePatch(req, supabaseAdmin, corsHeaders, clientIp)`, reusando `verifyAdmin`; leer `config.timezone` (fallback `"America/Santiago"`). `revoke` es un `update ... .eq("slug").is("used_booking_id", null).is("claimed_at", null).select("slug")`; `revoked = rows.length > 0`. Agregar `PATCH` a `Access-Control-Allow-Methods` y al router.
- [ ] **Step 3: Implement GET status** — rama al inicio de `handleGet` cuando `status=1`: `verifyAdmin` o 401; select del link + `bookings(name, datetime)` vía `used_booking_id`.
- [ ] **Step 4: Implement GET público** — sumar `created_at, window_days` al select y devolver `window_days`, `window_end`.
- [ ] **Step 5: Verify** `deno check supabase/functions/proposed-link/index.ts`. Expected: sin errores. `deno test supabase/functions/` sigue PASS.
- [ ] **Step 6: Commit** `git commit -am "feat(proposed-link): modo window, event_tag, expiración en horas, share/revoke y estado admin"`

---

### Task 3: `book` — validar window, claim atómico para todo link, etiqueta

**Files:**
- Modify: `agenda-backend/supabase/functions/book/index.ts` (select del link ~L183-187 y L362-366, bloque `if (proposedSlug && !isForced)` ~L361-410, min-advance ~L438-455, claim ~L554-593, descripción ~L624-626, insert ~L668-686, contacto ~L732-739)
- Modify: `agenda-backend/supabase/functions/_shared/googleContacts.ts` (`BookingContact` L22-29, `noteLine` L103-111)

**Interfaces:**
- Consumes: Task 1 (`isInWindow`, `withEventTag`); columnas de Task 1 SQL.
- Produces: `BookingContact.eventTag: string | null`; `bookings.event_tag` poblado.

- [ ] **Step 1: Write failing test** en `_shared/googleContacts_test.ts` (crear) — exportar `noteLine` y testear: con `eventTag: "Summit"` → `"Agendó Intro el 20-11-2026 (en Summit)"`; con `null` → `"Agendó Intro el 20-11-2026"` (fecha `2026-11-20T13:00:00Z`).
- [ ] **Step 2: Run** `deno test supabase/functions/_shared/googleContacts_test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `eventTag` en `BookingContact` y `noteLine`. Run: PASS.
- [ ] **Step 4: Modify `book`**:
  - El select de link no forzado agrega `mode, window_days, created_at, event_tag, claimed_at`. Para `mode === "window"` se salta el match de `slots`; también rechaza si `claimed_at` no es null (409, mismo texto que `used_booking_id`).
  - Después del chequeo de min-advance (ya con `config` leído): si window y `!isInWindow(startTime.getTime(), Date.parse(plink.created_at), plink.window_days, config.timezone || "America/Santiago")` → log `Booking rejected: outside link window` + 400 `"Ese horario está fuera de la ventana del link"`.
  - Extender el claim atómico (`claimed_at`) de "solo forzados" a **todo** `proposedSlug` (forced, standard, window): condición `if (proposedSlug)`; el log de rechazo pasa a `"Proposed link rejected: already claimed"`.
  - `description = withEventTag(description, linkTag)` donde `linkTag` es el `event_tag` del link (forced o no).
  - Insert agrega `event_tag: linkTag`; `syncBookingContact` recibe `eventTag: linkTag`.
- [ ] **Step 5: Verify** `deno check supabase/functions/book/index.ts && deno test supabase/functions/`. Expected: sin errores, PASS.
- [ ] **Step 6: Commit** `git add -A supabase/functions && git commit -m "feat(book): links window, claim atómico para todo link y event_tag"`
- [ ] **Step 7: Deploy (con OK de Konrad)** — Konrad aplica `2026-11-18-qr-links.sql` en el SQL editor; luego deploy `proposed-link` y `book`; `git push`. Smoke sin token: `curl "https://dewvghsgsdhaggesvkhx.supabase.co/functions/v1/proposed-link?slug=<slug existente>"` devuelve `window_days` y `window_end` (null para links viejos) y crear un link normal desde `/admin` sigue funcionando. El POST window se prueba de punta a punta en Task 4 (dev) y Task 8.

---

### Task 4: Landing `/p/{slug}` para links window + badge en admin

**Files:**
- Create: `agenda-chileventures/lib/windowLink.ts`, `agenda-chileventures/lib/windowLink.test.ts`
- Modify: `agenda-chileventures/components/BookingPage.tsx` (Props L98-102, carga de disponibilidad de días ~L151-330, body de `/book` ~L404-420)
- Modify: `agenda-chileventures/app/p/[slug]/page.tsx` (tipo de respuesta L30-40, render ~L195-260)
- Modify: `agenda-chileventures/lib/types.ts` (`Booking.event_tag?: string | null`)
- Modify: `agenda-chileventures/app/admin/page.tsx` (~L192, junto al badge "⚡ Forzada")

**Interfaces:**
- Consumes: Task 2 GET público (`mode: "window"`, `window_end`).
- Produces: `isDayBeforeWindowEnd(dayStartInHostTz: Date, windowEndIso: string): boolean`; prop `proposedWindow?: { slug: string; windowEnd: string }` en `BookingPage`.

- [ ] **Step 1: Write failing test** `lib/windowLink.test.ts` (estilo `forcedSlots.test.ts`, `npx tsx`): día que empieza `2026-11-24T00:00-03:00` con `windowEnd 2026-11-25T03:00:00Z` → true; día `2026-11-25T00:00-03:00` → false.
- [ ] **Step 2: Run** `npx tsx lib/windowLink.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `isDayBeforeWindowEnd` (`dayStart.getTime() < Date.parse(windowEndIso)`). Run: PASS.
- [ ] **Step 4: `BookingPage`** — con `proposedWindow`: el tipo viene fijo por `filterType` y no se muestra el selector de tipos; el calendario deshabilita días donde `!isDayBeforeWindowEnd(...)` además de las reglas actuales, y no permite navegar a meses posteriores a `windowEnd`; el POST a `/book` incluye `proposed_link_slug: proposedWindow.slug`. Sin `proposedWindow` el comportamiento es idéntico al actual.
- [ ] **Step 5: Landing** — si `data.mode === "window"` (y no expirado/usado, rama existente L195): `return <BookingPage filterType={data.event_type.id} proposedWindow={{ slug, windowEnd: data.window_end! }} />`.
- [ ] **Step 6: Admin** — si `b.event_tag`, badge `📍 {b.event_tag}` con el mismo estilo que "⚡ Forzada".
- [ ] **Step 7: Verify** `npm run lint && npm run build && npx tsx lib/windowLink.test.ts`. Expected: OK. Manual con `npm run dev`: un link window creado en Task 3 en `localhost:3000/p/{slug}` muestra solo días de la ventana; un link revocado muestra el mensaje de expirado.
- [ ] **Step 8: Commit + deploy (con OK)** `git commit -am "feat(landing): links QR con ventana de días y badge de evento"`; `npx vercel --prod --yes --scope encomwalkers-projects`; `git push`.

---

### Task 5: Proyecto Android + lógica pura (`core/`)

**Files:**
- Create: `agenda-android/` (Gradle wrapper, `settings.gradle.kts`, `app/build.gradle.kts`, `gradle/libs.versions.toml`, `.gitignore`, `README.md`, `build.sh`)
- Create: `agenda-android/app/src/main/java/vc/chileventures/agenda/core/{Models.kt,Slots.kt,Requests.kt,Pkce.kt,StatusText.kt}`
- Test: `agenda-android/app/src/test/java/vc/chileventures/agenda/core/{SlotsTest.kt,RequestsTest.kt,PkceTest.kt,StatusTextTest.kt}`

**Interfaces:**
- Produces:
  - `enum class LinkMode { WINDOW, CHOSEN }`; `data class LastChoice(val eventTypeId: String?, val mode: LinkMode = LinkMode.WINDOW, val windowDays: Int = 7, val eventTag: String? = null)`
  - `@Serializable` `HostConfig`, `EventType`, `BusyBlock` con los mismos campos que `agenda-menubar/Sources/Core/Models.swift`.
  - `generateTimeSlots(c: HostConfig, day: LocalDate, duration: Int): List<LocalTime>`, `isDateAvailable(c, day, today): Boolean`, `isSlotBusy(busy, day, slot, duration, tz: ZoneId): Boolean` — puertos 1:1 de `Slots.swift`.
  - `@Serializable data class CreateLinkBody(mode: String, event_type_id: String, slots: List<String>? = null, window_days: Int? = null, event_tag: String? = null, expires_in_hours: Int = 2)`; `fun createLinkBody(choice: LastChoice, eventTypeId: String, slots: List<String>): CreateLinkBody` (`WINDOW`→`"window"` sin slots; `CHOSEN`→`"standard"` con slots; tag trim/vacío→null).
  - `fun codeVerifier(): String`, `fun codeChallengeS256(v: String): String`, `fun authorizeUrl(base: String, verifier: String): String` (redirect `agendaqr://auth-callback`).
  - `fun bookedText(name: String, datetimeIso: String, tz: ZoneId): String`.

- [ ] **Step 1: Toolchain (pedir OK a Konrad antes de instalar)**: `brew install --cask temurin@17 android-commandline-tools && brew install gradle`; `sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"`; aceptar licencias con `sdkmanager --licenses` (lo acepta Konrad). Expected: `java -version` 17, `adb version` OK.
- [ ] **Step 2: Scaffold** — `git init`, proyecto single-module con las versiones del Tech Stack, `gradle wrapper --gradle-version 8.11.1`. Verify: `./gradlew :app:assembleDebug` BUILD SUCCESSFUL con una `MainActivity` vacía.
- [ ] **Step 3: Write failing tests** (`./gradlew :app:testDebugUnitTest`):
  - `SlotsTest`: mismos casos que `agenda-menubar/Tests/SlotsTests.swift` (leer y portar), usando `Tests/fixtures.json` copiado a `app/src/test/resources/`.
  - `RequestsTest`: `createLinkBody(LastChoice("intro", WINDOW, 7, "  Summit "), "intro", emptyList())` → `mode="window", window_days=7, slots=null, event_tag="Summit", expires_in_hours=2`; `CHOSEN` con 2 slots → `mode="standard", window_days=null`; tag `"  "` → null.
  - `PkceTest`: verifier de RFC 7636 apéndice B `dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` → challenge `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM`; `authorizeUrl` contiene `provider=google`, `redirect_to=agendaqr%3A%2F%2Fauth-callback`, `code_challenge_method=s256`.
  - `StatusTextTest`: `bookedText("María", "2026-11-20T13:00:00Z", ZoneId.of("America/Santiago")) == "✓ María agendó jue 20 nov 10:00"`.
- [ ] **Step 4: Run** tests. Expected: FAIL.
- [ ] **Step 5: Implement** `core/*.kt` (Kotlin puro, `java.time`, sin Android).
- [ ] **Step 6: Run** tests. Expected: PASS.
- [ ] **Step 7: Commit** `git add -A && git commit -m "feat: proyecto Android y lógica pura (slots, requests, PKCE, textos)"`

---

### Task 6: Login y cliente de API

**Files:**
- Create: `agenda-android/app/src/main/java/vc/chileventures/agenda/data/{Secrets.kt,SessionStore.kt,AuthService.kt,ApiClient.kt,Prefs.kt}`
- Create: `agenda-android/app/src/main/java/vc/chileventures/agenda/core/AuthDecision.kt`
- Modify: `agenda-android/app/src/main/AndroidManifest.xml` (intent-filter `agendaqr://auth-callback`, permiso INTERNET)
- Test: `agenda-android/app/src/test/java/vc/chileventures/agenda/core/AuthDecisionTest.kt`

**Interfaces:**
- Consumes: Task 5 (`authorizeUrl`, `codeVerifier`, `CreateLinkBody`, modelos); Task 2 contrato HTTP.
- Produces:
  - `sealed interface TokenAction { object UseCurrent; object Refresh; object Relogin }`; `fun tokenAction(expiresAtEpochSec: Long?, nowEpochSec: Long, hasRefresh: Boolean): TokenAction` (válido si quedan >60 s, como `AuthService.swift`).
  - `class AuthService { fun startLogin(activity: Activity); suspend fun handleCallback(uri: Uri); suspend fun validAccessToken(): String /* throws NotLoggedIn */; fun logout() }` — Custom Tabs; sesión en `EncryptedSharedPreferences` vía `SessionStore`; tras login verifica admin (`/rest/v1/admins?email=eq.`) y si no es admin hace logout con error "Esta cuenta no es admin".
  - `class ApiClient(auth: AuthService)`: `suspend fun config(): HostConfig`, `suspend fun eventTypes(): List<EventType>` (activos, orden `sort_order`), `suspend fun busy(days: List<LocalDate>, eventTypeId: String): Map<String, List<BusyBlock>>`, `suspend fun createLink(body: CreateLinkBody): CreatedLink(slug, url, expiresAt)`, `suspend fun share(slug: String)`, `suspend fun revoke(slug: String): Boolean`, `suspend fun status(slug: String): LinkStatus(used: Boolean, expired: Boolean, bookingName: String?, bookingDatetime: String?)`. OkHttp con timeouts connect/read **10 s**; errores → `ApiException(status: Int, message: String)` con el `error` del JSON.
  - `class Prefs(context)`: `suspend fun last(): LastChoice`, `suspend fun save(LastChoice)`, `suspend fun recentTag(): String?` (DataStore Preferences).
- `Secrets.kt`: `SUPABASE_URL = "https://dewvghsgsdhaggesvkhx.supabase.co"`, `ANON_KEY` = el mismo valor de `agenda-menubar/Sources/App/Secrets.swift`.

- [ ] **Step 1: Write failing test** `AuthDecisionTest`: `(now+300, now, true)`→UseCurrent; `(now+30, now, true)`→Refresh; `(now-10, now, false)`→Relogin; `(null, now, false)`→Relogin.
- [ ] **Step 2: Run** `./gradlew :app:testDebugUnitTest --tests '*AuthDecisionTest'`. Expected: FAIL.
- [ ] **Step 3: Implement** `AuthDecision.kt`, luego `data/*`. Refresh fallido (4xx) → borrar sesión y lanzar `NotLoggedIn`.
- [ ] **Step 4: Run** tests. Expected: PASS. `./gradlew :app:assembleDebug` OK.
- [ ] **Step 5: Supabase redirect (Konrad, manual)**: agregar `agendaqr://auth-callback` en Supabase → Authentication → URL Configuration → Redirect URLs.
- [ ] **Step 6: Commit** `git commit -am "feat: login Google PKCE y cliente de API"`

---

### Task 7: Pantallas y ciclo de vida del QR

**Files:**
- Create: `agenda-android/app/src/main/java/vc/chileventures/agenda/ui/{MainActivity.kt,AppNav.kt,LoginScreen.kt,TypePickerScreen.kt,SlotPickerScreen.kt,QrScreen.kt,QrViewModel.kt,QrBitmap.kt,Theme.kt}`
- Test: `agenda-android/app/src/test/java/vc/chileventures/agenda/ui/QrViewModelTest.kt`

**Interfaces:**
- Consumes: Task 5 (`LastChoice`, `createLinkBody`, `bookedText`, slots), Task 6 (`ApiClient`, `Prefs`, `AuthService`).
- Produces:
  - `interface LinkApi { suspend fun createLink(b: CreateLinkBody): CreatedLink; suspend fun share(slug: String); suspend fun revoke(slug: String): Boolean; suspend fun status(slug: String): LinkStatus }` (implementado por `ApiClient`; fake en tests).
  - `sealed interface QrState { object Creating; data class Showing(val url: String, val slug: String, val shared: Boolean, val bookedText: String?); data class Error(val message: String) }`
  - `class QrViewModel(api: LinkApi, prefs: Prefs, tz: ZoneId, pollMs: Long = 3000)`: `fun generate(eventTypeId: String, choice: LastChoice, slots: List<String>)`, `fun regenerate(choice: LastChoice)` (revoca el actual si no está usado ni compartido, luego genera), `fun onShared()` (llama `share`, marca `shared = true`), `fun onStart()` / `fun onStop()` (polling solo entre ambos, y se detiene al haber reserva), `val state: StateFlow<QrState>`.
  - `fun qrBitmap(content: String, sizePx: Int): Bitmap` (ZXing `QRCodeWriter`, margen 2).

- [ ] **Step 1: Write failing tests** `QrViewModelTest` (kotlinx-coroutines-test, `FakeLinkApi`):
  - `createFailureShowsRetry`: `createLink` lanza `ApiException(0, "timeout")` → estado `Error`.
  - `generateShowsUrl`: → `Showing(url, slug, shared=false, bookedText=null)`.
  - `pollingShowsBooking`: tras `onStart`, `status` devuelve `used=true, name="María", datetime="2026-11-20T13:00:00Z"` → `bookedText == "✓ María agendó jue 20 nov 10:00"` y no hay más llamadas a `status`.
  - `pollingStopsWhenStopped`: `onStart`, avanzar 3 s (1 llamada), `onStop`, avanzar 30 s → sigue 1 llamada.
  - `regenerateRevokesUnshared`: `generate` → `regenerate` → `revoke(slugAnterior)` llamado 1 vez, nuevo `createLink`.
  - `regenerateKeepsShared`: `generate` → `onShared` → `regenerate` → `revoke` nunca llamado.
- [ ] **Step 2: Run** `./gradlew :app:testDebugUnitTest --tests '*QrViewModelTest'`. Expected: FAIL.
- [ ] **Step 3: Implement** `QrViewModel`, luego las pantallas:
  - `TypePickerScreen`: lista de tipos (emoji + nombre + duración), último usado primero; tocar uno → si `LastChoice.mode == CHOSEN` va a `SlotPickerScreen`, si no genera directo.
  - `SlotPickerScreen`: próximos 14 días (`isDateAvailable`), horarios libres (`generateTimeSlots` − `isSlotBusy` con `busy()`), selección 2–5, botón "Generar QR".
  - `QrScreen`: QR grande centrado, URL en texto debajo, botón "Compartir" (`Intent.ACTION_SEND`, luego `onShared()`), estado "Esperando reserva…" / texto de reserva, botones "Nuevo QR" (vuelve a tipos) y "Cambiar" (hoja con modo, N 2–14 y etiqueta precargada → `regenerate`). En `Error`: mensaje + "Reintentar". Al mostrarse: `window.attributes.screenBrightness = 1f` y `FLAG_KEEP_SCREEN_ON`; se restauran al salir. `LifecycleEventEffect` ON_START/ON_STOP → `onStart/onStop`.
  - `LoginScreen`: botón "Entrar con Google"; `MainActivity` maneja el deep link del callback.
  - Tema con los colores de la web (`app/globals.css`) y el logo `public/logo-chileventures.png`.
- [ ] **Step 4: Run** tests. Expected: PASS. `./gradlew :app:assembleDebug` OK.
- [ ] **Step 5: Commit** `git commit -am "feat: pantallas de tipo, horarios y QR con polling de estado"`

---

### Task 8: Widget, APK firmado y prueba real

**Files:**
- Create: `agenda-android/app/src/main/java/vc/chileventures/agenda/widget/{QuickQrWidget.kt,QuickQrWidgetReceiver.kt}`, `app/src/main/res/xml/quick_qr_widget_info.xml`
- Modify: `agenda-android/app/src/main/AndroidManifest.xml` (receiver), `agenda-android/app/build.gradle.kts` (signingConfig release leyendo `~/.android/agenda-release.properties`), `agenda-android/build.sh`, `agenda-android/README.md`
- Modify: `agenda-backend/HANDOFF.md` (corte 2026-11-18)

**Interfaces:**
- Consumes: Task 7 (`MainActivity` abre en `TypePickerScreen` por defecto).

- [ ] **Step 1: Widget** Glance 2×1: logo + "QR de cita"; tap → `MainActivity` (pantalla de tipos). Verify: `./gradlew :app:assembleDebug` OK.
- [ ] **Step 2: Firma** — `keytool -genkeypair -v -keystore ~/.android/agenda-release.jks -alias agenda -keyalg RSA -keysize 2048 -validity 10000` (Konrad elige la contraseña y la escribe él en `~/.android/agenda-release.properties`; nunca en el repo ni en el chat). `build.sh` = `./gradlew :app:assembleRelease && adb install -r app/build/outputs/apk/release/app-release.apk`.
- [ ] **Step 3: Instalar en el S26 FE** — Konrad activa Opciones de desarrollador + depuración USB, conecta por cable y acepta; `./build.sh`. Expected: app instalada.
- [ ] **Step 4: Prueba end-to-end en prod** (checklist, Konrad con un segundo teléfono como "lead"):
  - Login con Google; tipo → QR en ≤5 s desde el widget.
  - Modo libre N=7 con etiqueta "Prueba QR": el lead escanea, ve solo 7 días, agenda → en el S26 aparece `✓ … agendó …`; en Calendar la descripción termina con `Nos conocimos en: Prueba QR`; badge `📍 Prueba QR` en `/admin`; nota del contacto con `(en Prueba QR)`.
  - Reescanear el mismo QR → "ya fue usado".
  - "Nuevo QR" sin escanear el anterior → el anterior muestra "expiró".
  - Modo elijo (2 horarios) → el lead solo ve esos.
  - Compartir por WhatsApp → `expires_at` del link pasa a fin de ventana (ver en `/admin` o DB).
  - Modo avión al generar → error con "Reintentar".
  - Cancelar las reservas de prueba desde el link de reagendar/cancelar.
- [ ] **Step 5: Docs + commit** — README (instalar, build, firmar), corte en `HANDOFF.md` con lo deployado. Commits en `agenda-android` y `agenda-backend`; `git push` del backend y web (Android sin remoto salvo que Konrad cree uno).
