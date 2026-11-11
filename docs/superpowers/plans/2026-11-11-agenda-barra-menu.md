# Agenda en la barra de menú — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App nativa macOS de barra de menú (ícono + ⌥⌘A) que crea links de horarios propuestos (normal o forzada) y copia el link automáticamente.

**Architecture:** Repo nuevo `agenda-menubar/` (hermano de `agenda-backend/` y `agenda-chileventures/`). `Sources/Core/` = lógica pura sin UI (fechas, slots, textos, construcción de requests), probada contra fixtures generados por las funciones TS reales de la web. `Sources/App/` = SwiftUI `MenuBarExtra`, auth Supabase PKCE, red, portapapeles, atajo. Se compila con `swiftc` vía scripts (no hay Xcode).

**Tech Stack:** Swift 5.8.1 (Command Line Tools), SwiftUI/AppKit macOS 13, AuthenticationServices, Security (Keychain), Carbon (hotkey), ServiceManagement. Fixtures: `npx tsx` en `agenda-chileventures`.

**Spec:** `docs/superpowers/specs/2026-11-11-agenda-barra-menu-design.md` (en `agenda-chileventures`).

## Global Constraints

- macOS 13.0 target, Intel: `-target x86_64-apple-macos13.0`. Sin Xcode: **no** usar `swift build`, `swift test`, XCTest ni paquetes SwiftPM. Sin dependencias externas.
- Lógica en `Sources/Core/` sin `import SwiftUI/AppKit` y sin `@main`; los tests compilan `Sources/Core/*.swift Tests/*.swift` juntos.
- Zona del host = `config.timezone`, fallback `America/Santiago`.
- Normal: 2–5 slots, grilla de `generateTimeSlots` (paso 30 min). Forzada: 1–10 slots, grilla 07:00–22:00 cada 15 min, duración 5–480. Vencimiento 7 días. Ventana: 14 días desde hoy (hora host).
- Body de `proposed-link` igual a la web: `mode`, `event_type_id`, `slots` (ISO UTC sin milisegundos, `...:00Z`), `note`, `expires_in_days: 7`; forzada + `duration_minutes`, `title`. Campos vacíos se omiten.
- Textos de email/WhatsApp **byte a byte** iguales a `buildProposalEmail` / `buildWhatsappText` (verificado por fixtures).
- Email al portapapeles como HTML + texto plano. Tras crear: copiar el link automáticamente.
- URL scheme `agendabar`, redirect `agendabar://auth-callback`. Tokens solo en Keychain.
- Site base: `https://agenda-chileventures.vercel.app`. La anon key se lee de `../agenda-chileventures/.env.local` al compilar y se genera `Sources/App/Secrets.swift` (gitignoreado).
- No pushear `agenda-chileventures` a `main` sin OK (dispara deploy a producción). No crear el repo de GitHub sin OK.

## Review Focus

1. Cambio de horario de verano en Chile (abril/septiembre) dentro de los 14 días → los ISO y las etiquetas deben seguir coincidiendo con la web.
2. Ventana de 14 días que cruza de mes → dos llamadas a `availability-month` fusionadas; ningún día queda sin datos de ocupado.
3. Access token que expira con el panel abierto → refresh transparente antes de `proposed-link`; si el refresh falla, pedir login sin perder la selección.
4. Pegar en Gmail el email copiado → debe pegar con formato (HTML), no como texto con etiquetas.
5. Hoy, horarios ya pasados → no seleccionables (la web los muestra; el backend igual los rechaza).

---

### Task 1: Esqueleto del repo, build y tests

**Files:**
- Create: `agenda-menubar/build.sh`, `agenda-menubar/tests.sh`, `agenda-menubar/Info.plist`, `agenda-menubar/.gitignore` (`build/`, `Sources/App/Secrets.swift`), `agenda-menubar/VERSION` (`0.1.0`), `agenda-menubar/README.md`
- Create: `Sources/App/AgendaApp.swift` (`@main` con `MenuBarExtra("Agenda", systemImage: "calendar.badge.plus") { Text("Agenda") }.menuBarExtraStyle(.window)`)
- Create: `Tests/main.swift`, `Tests/Assert.swift`

**Interfaces:**
- Produces: `./build.sh` → `build/Agenda.app` instalado en `~/Applications/Agenda.app` (flag `--no-install` para solo compilar); `./tests.sh` → compila Core+Tests y corre, exit≠0 si falla. `Tests/Assert.swift`: `func check<T: Equatable>(_ name: String, _ actual: T, _ expected: T)` + contadores; `main.swift` imprime `N passed, M failed`.

- [ ] **Step 1:** `git init` en `agenda-menubar/`. `Info.plist`: `CFBundleIdentifier=vc.chileventures.agenda-menubar`, `CFBundleExecutable=Agenda`, `LSUIElement=true`, `LSMinimumSystemVersion=13.0`, `CFBundleShortVersionString` = contenido de `VERSION` (build.sh lo sustituye), `CFBundleURLTypes` con scheme `agendabar`.
- [ ] **Step 2:** `build.sh`: genera `Secrets.swift` (`enum Secrets { static let supabaseURL = "…"; static let anonKey = "…" }`) desde `.env.local`; `swiftc -parse-as-library -O -target x86_64-apple-macos13.0 Sources/Core/*.swift Sources/App/*.swift -o build/Agenda.app/Contents/MacOS/Agenda`; copia plist; `codesign --force --sign - build/Agenda.app`; si no `--no-install`: cierra la instancia previa (`pkill -x Agenda || true`), copia a `~/Applications`, `open`.
- [ ] **Step 3:** `tests.sh`: `swiftc -target x86_64-apple-macos13.0 Sources/Core/*.swift Tests/*.swift -o build/tests && build/tests Tests/fixtures.json`. Con un test trivial `check("smoke", 1, 1)`.
- [ ] **Step 4:** Run `./tests.sh` → Expected: `1 passed, 0 failed`. Run `./build.sh` → Expected: aparece el ícono en la barra; `ls ~/Applications/Agenda.app`.
- [ ] **Step 5:** Commit `chore: esqueleto de la app de barra de menú`.

### Task 2: Fixtures de paridad desde la web

**Files:**
- Create: `agenda-menubar/scripts/fixtures.ts`, `agenda-menubar/scripts/fixtures.sh`
- Create (generado, commiteado): `agenda-menubar/Tests/fixtures.json`

**Interfaces:**
- Consumes: TS reales de `../agenda-chileventures/lib/` (`helpers.ts` `generateTimeSlots`; `timezone.ts` `wallTimeInTzToDate`, `tzAbbreviation`; `proposalEmail.ts` `buildProposalEmail`; `forcedSlots.ts` `forcedTimeGrid`, `slotConflicts`, `buildWhatsappText`). `isSlotBusy` está privado en `ProposedSlotsModal.tsx`: el script lo reimplementa con la misma fórmula (`slotStart < bEnd && slotEnd > bStart` usando `wallTimeInTzToDate`).
- Produces: `fixtures.json` con claves `timeSlots`, `wallTime`, `tzAbbr`, `slotBusy`, `forcedGrid`, `conflicts`, `email`, `whatsapp`; cada entrada `{input, expected}`.

- [ ] **Step 1:** `fixtures.sh`: `cd ../agenda-chileventures && TZ=America/Santiago npx tsx ../agenda-menubar/scripts/fixtures.ts > ../agenda-menubar/Tests/fixtures.json`.
- [ ] **Step 2:** Casos mínimos: `timeSlots` — config sin `day_schedules` (9–18) y con `day_schedules` (`"5": 09:00–13:30`), duraciones 30/45/60/90, un día no laboral. `wallTime` — 2026-11-20 10:00, 2027-04-03 23:30 y 2027-04-04 00:30 (cambio de hora), 2026-09-05/06. `tzAbbr` — Santiago en noviembre y en julio. `slotBusy` — borde que toca, solape parcial, contenido. `email` — standard (con `fullBookingUrl`) y forzada (`null`), con y sin nota con `<&"'`. `whatsapp` — con/sin nota.
- [ ] **Step 3:** Run `./scripts/fixtures.sh && head -c 300 Tests/fixtures.json` → Expected: JSON válido con las 8 claves.
- [ ] **Step 4:** Commit `test: fixtures de paridad generados desde la web`.

### Task 3: Core — zona horaria y slots

**Files:**
- Create: `Sources/Core/HostTime.swift`, `Sources/Core/Slots.swift`, `Sources/Core/Models.swift`
- Test: `Tests/SlotsTests.swift` (llamado desde `main.swift`), `Tests/Fixtures.swift` (decodifica `fixtures.json` con `JSONDecoder`)

**Interfaces:**
- Produces (`Models.swift`): `struct HostConfig: Decodable { timezone: String?; working_days: [Int]; start_hour: Int; end_hour: Int; max_days_ahead: Int; day_schedules: [String: DaySchedule]? }`, `struct DaySchedule: Codable { start, end: String }`, `struct EventType: Decodable, Identifiable { id, name: String; duration: Int; emoji: String; is_active: Bool?; sort_order: Int }`, `struct BusyBlock: Codable, Equatable { start, end: String }`, `struct TimeSlot: Equatable { hour, minute: Int; label: String }`, `struct DayKey: Hashable { year, month, day: Int }` (fecha civil en hora host).
- Produces (`HostTime.swift`): `func wallTimeToDate(_ d: DayKey, hour: Int, minute: Int, tz: TimeZone) -> Date`; `func isoUTC(_ date: Date) -> String` (formato `yyyy-MM-dd'T'HH:mm:ss'Z'`); `func tzAbbreviation(_ tz: TimeZone, at: Date) -> String` (para zonas no-US reproduce Intl en-US: `"GMT-3"`, `"GMT-4"`, `"GMT+5:30"`); `func dayKey(of: Date, tz: TimeZone) -> DayKey`; `func weekday(_ d: DayKey) -> Int` (0=domingo); `func next14Days(from now: Date, tz: TimeZone) -> [DayKey]`.
- Produces (`Slots.swift`): `func generateTimeSlots(_ c: HostConfig, day: DayKey, duration: Int) -> [TimeSlot]`; `func isDateAvailable(_ c: HostConfig, day: DayKey, today: DayKey) -> Bool`; `func isSlotBusy(_ busy: [BusyBlock], day: DayKey, slot: TimeSlot, duration: Int, tz: TimeZone) -> Bool`; `func forcedTimeGrid() -> [TimeSlot]`; `func slotConflicts(startISO: String, duration: Int, busy: [BusyBlock]) -> [BusyBlock]`; `func isPast(day: DayKey, slot: TimeSlot, tz: TimeZone, now: Date) -> Bool`.

- [ ] **Step 1:** Escribir tests: por cada fixture de `timeSlots`, `wallTime` (comparar `isoUTC`), `tzAbbr`, `slotBusy`, `forcedGrid`, `conflicts` → `check(nombre, swift, expected)`. Más: `next14Days` desde 2026-11-28 12:00 Santiago devuelve 14 días de 2026-11-28 a 2026-12-11; `isPast` true para 08:00 si `now` es 09:00 del mismo día.
- [ ] **Step 2:** Run `./tests.sh` → Expected: FAIL de compilación (funciones no definidas).
- [ ] **Step 3:** Implementar. `wallTimeToDate` con `Calendar(identifier: .gregorian)` con `timeZone = tz` y `DateComponents` (no reimplementar la heurística JS salvo que un fixture DST lo exija: el fixture manda).
- [ ] **Step 4:** Run `./tests.sh` → Expected: todos pass.
- [ ] **Step 5:** Commit `feat(core): slots y zona horaria con paridad web`.

### Task 4: Core — textos de email y WhatsApp

**Files:**
- Create: `Sources/Core/ProposalEmail.swift`, `Sources/Core/WhatsappText.swift`
- Test: `Tests/TextsTests.swift`

**Interfaces:**
- Consumes: `tzAbbreviation`, `dayKey`, `weekday` (Task 3).
- Produces: `func buildProposalEmail(url: String, slots: [String], hostTz: TimeZone, eventTypeName: String, duration: Int, note: String?, fullBookingUrl: String?) -> (html: String, text: String)`; `func buildWhatsappText(url: String, title: String, duration: Int, slots: [String], hostTz: TimeZone, note: String?) -> String`.

- [ ] **Step 1:** Tests: cada fixture `email` → `check(html)` y `check(text)` por separado; cada `whatsapp` → `check`.
- [ ] **Step 2:** Run `./tests.sh` → Expected: FAIL (no definidas).
- [ ] **Step 3:** Portar línea a línea `lib/proposalEmail.ts` (incluido `esc`) y `buildWhatsappText`. Si hay diferencia, imprimir el primer índice distinto para depurar.
- [ ] **Step 4:** Run `./tests.sh` → Expected: todos pass.
- [ ] **Step 5:** Commit `feat(core): textos de email y WhatsApp idénticos a la web`.

### Task 5: Core — selección y requests

**Files:**
- Create: `Sources/Core/Selection.swift`, `Sources/Core/Requests.swift`, `Sources/Core/PKCE.swift`
- Test: `Tests/SelectionTests.swift`, `Tests/RequestsTests.swift`

**Interfaces:**
- Produces (`Selection.swift`): `enum LinkMode { case standard, forced }`; `struct Selection { mode; isos: [String] (orden ascendente); mutating func toggle(_ iso: String) -> SelectionError? ; var canCreate: Bool }` con límites 2–5 / 1–10 (`.tooMany(max)`), y al cambiar de modo se recorta a `max` del modo nuevo.
- Produces (`Requests.swift`): `struct CreateLinkBody: Encodable` que serializa exactamente las claves de Global Constraints omitiendo vacías; `func createLinkBody(mode:eventTypeId:slots:note:title:duration:) -> CreateLinkBody` (forzada: `title` vacío → omitido, `duration` clamp 5–480); `func monthsCovering(_ days: [DayKey]) -> [(year: Int, month: Int)]`; `func mergeDays(_ responses: [[String: [BusyBlock]]]) -> [String: [BusyBlock]]`.
- Produces (`PKCE.swift`): `func codeChallengeS256(_ verifier: String) -> String` (base64url sin padding, usa `CommonCrypto` `CC_SHA256`); `func randomVerifier() -> String` (43–128 chars); `func authorizeURL(base: String, verifier: String) -> URL` = `{base}/auth/v1/authorize?provider=google&redirect_to=agendabar://auth-callback&code_challenge=…&code_challenge_method=s256`.

- [ ] **Step 1:** Tests: `toggle` hasta 6 en standard → 6º devuelve `.tooMany(5)`; forzada con 1 → `canCreate`; standard con 1 → no; cambiar forzada(8)→standard recorta a 5. JSON de `createLinkBody` standard sin nota = `{"event_type_id":"intro","expires_in_days":7,"mode":"standard","slots":[…]}` (usar `JSONEncoder.outputFormatting = .sortedKeys`); forzada con duración 600 → 480. `codeChallengeS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")` = `"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"` (vector RFC 7636). `monthsCovering` 2026-11-28…12-11 = `[(2026,11),(2026,12)]`.
- [ ] **Step 2:** Run `./tests.sh` → Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run `./tests.sh` → Expected: todos pass.
- [ ] **Step 5:** Commit `feat(core): selección, bodies y PKCE`.

### Task 6: App — auth y cliente API

**Files:**
- Create: `Sources/App/Keychain.swift`, `Sources/App/AuthService.swift`, `Sources/App/APIClient.swift`

**Interfaces:**
- Consumes: `PKCE`, `Requests`, `Models` (Core); `Secrets`.
- Produces: `final class AuthService: ObservableObject { @Published var email: String?; @Published var isAdmin: Bool?; func signIn() async throws; func signOut(); func validAccessToken() async throws -> String }` (refresca si expira en < 60 s; refresh fallido → borra sesión y lanza `AuthError.loginRequired`). `final class APIClient { func config() async throws -> HostConfig; func eventTypes() async throws -> [EventType] (activos, por sort_order); func busy(days: [DayKey], eventTypeId: String) async throws -> [String: [BusyBlock]]; func createLink(_ body: CreateLinkBody) async throws -> URL }`.
- Detalles: login con `ASWebAuthenticationSession(url: authorizeURL, callbackURLScheme: "agendabar")`, `prefersEphemeralWebBrowserSession = false`; canje `POST {url}/auth/v1/token?grant_type=pkce` body `{"auth_code","code_verifier"}`; refresh `?grant_type=refresh_token` `{"refresh_token"}`; headers `apikey: anonKey`. REST: `GET {url}/rest/v1/config?select=*&limit=1`, `GET {url}/rest/v1/event_types?select=*&order=sort_order`, admin `GET {url}/rest/v1/admins?select=email&email=eq.{email}` con `Authorization: Bearer`. `createLink` lee `url` de la respuesta JSON de `proposed-link` (igual que la web); error HTTP → `APIError.http(status, message)` con el `error` del JSON.
- Keychain: un item genérico `service=vc.chileventures.agenda-menubar`, `account=session`, JSON `{access_token, refresh_token, expires_at, email}`.

- [ ] **Step 1:** Implementar. (No hay tests unitarios de red; la parte pura ya está en Task 5.)
- [ ] **Step 2:** Run `./tests.sh` → Expected: sigue en verde. Run `./build.sh --no-install` → Expected: compila sin errores.
- [ ] **Step 3:** Commit `feat(app): login Supabase PKCE y cliente API`.

### Task 7: App — panel

**Files:**
- Create: `Sources/App/PanelView.swift`, `Sources/App/PanelModel.swift`, `Sources/App/Clipboard.swift`, `Sources/App/LoginView.swift`
- Modify: `Sources/App/AgendaApp.swift`

**Interfaces:**
- Consumes: `AuthService`, `APIClient`, `Selection`, `Slots`, `HostTime`, textos (Core).
- Produces: `@MainActor final class PanelModel: ObservableObject` con `eventType`, `mode`, `selection`, `note`, `title`, `duration`, `days: [DayKey]`, `busy`, `state: idle|loading|creating|created(URL)|error(String)`, `func create() async` (no-op si `state == .creating`), `func reset()` (conserva tipo de cita). `Clipboard.copyLink(_:)`, `Clipboard.copyEmail(html:text:)` (`NSPasteboard` con `.html` y `.string`), `Clipboard.copyText(_:)`.
- Comportamiento: sin sesión → `LoginView` ("Entrar con Google"); `isAdmin == false` → "Esta cuenta no es admin". Grilla de 14 columnas con scroll horizontal; normal: celdas de `generateTimeSlots` habilitadas solo si `isDateAvailable`, no `isSlotBusy`, no `isPast`; día sin slots en gris. Forzada: `forcedTimeGrid`, deshabilitado solo `isPast`; celda en ámbar (`#fef3c7` / borde `#f59e0b`) si `slotConflicts` no vacío. Tras `created`: `Clipboard.copyLink` + aviso "Link copiado"; botones "Copiar para WhatsApp" (primario), "Copiar para Email", "Copiar link", "Nuevo". WhatsApp en modo normal usa `title = eventType.name`, duración del tipo. Email: forzada → `eventTypeName = title ?? eventType.name`, `duration` del link, `fullBookingUrl = nil`; normal → `fullBookingUrl = "https://agenda-chileventures.vercel.app/{id}"`.

- [ ] **Step 1:** Implementar vistas y modelo.
- [ ] **Step 2:** Run `./tests.sh` (verde) y `./build.sh` → Expected: el panel abre desde el ícono y muestra login.
- [ ] **Step 3:** Commit `feat(app): panel de creación de links`.

### Task 8: Atajo global, abrir al iniciar sesión, aviso de versión

**Files:**
- Create: `Sources/App/HotKey.swift`, `Sources/App/LaunchAtLogin.swift`, `Sources/App/UpdateCheck.swift`
- Create (frontend): `agenda-chileventures/public/menubar-version.json` = `{"version":"0.1.0"}`
- Create: `Sources/Core/Version.swift` — `func isNewer(_ remote: String, than local: String) -> Bool` (semver numérico)
- Test: `Tests/VersionTests.swift`

**Interfaces:**
- Produces: `HotKey.register(keyCode: kVK_ANSI_A, modifiers: optionKey|cmdKey, handler:)` con `RegisterEventHotKey` + `InstallEventHandler`; el handler abre el panel. Como `MenuBarExtra` no expone apertura programática, el handler hace clic sintético sobre el `NSStatusItem`: buscar el botón en `NSApp.windows` cuya clase sea `NSStatusBarWindow` y llamar `performClick`. Si eso falla en la verificación, Ruling: reemplazar `MenuBarExtra` por `NSStatusItem` + `NSPopover` con la misma `PanelView`.
- `LaunchAtLogin`: toggle en el panel con `SMAppService.mainApp.register()/unregister()`.
- `UpdateCheck`: al arrancar `GET {site}/menubar-version.json`; si `isNewer(remote, Bundle version)` → banda en el panel "Hay una versión nueva — corre ./build.sh".

- [ ] **Step 1:** Tests `isNewer("0.2.0","0.1.9")==true`, `("0.1.0","0.1.0")==false`, `("0.10.0","0.9.0")==true`.
- [ ] **Step 2:** Run `./tests.sh` → Expected: FAIL; implementar; → PASS.
- [ ] **Step 3:** Implementar hotkey, login item y check. `./build.sh` → Expected: ⌥⌘A desde otra app abre el panel.
- [ ] **Step 4:** Commit en ambos repos (`feat(app): atajo ⌥⌘A, inicio con sesión y aviso de versión`; frontend: `chore: versión publicada de la app de barra de menú`), **sin push del frontend**.

### Task 9: Configuración, publicación y prueba real

- [ ] **Step 1 (Konrad, dashboard):** Supabase → Authentication → URL Configuration → Redirect URLs → agregar `agendabar://auth-callback`. Pedírselo y esperar confirmación.
- [ ] **Step 2 (OK requerido):** crear repo privado `konrad-art/agenda-menubar` con `gh repo create --private --source . --push`.
- [ ] **Step 3 (OK requerido):** push del frontend a `main` (publica `menubar-version.json`); verificar `gh run watch` y `curl -s https://agenda-chileventures.vercel.app/menubar-version.json`.
- [ ] **Step 4:** `./build.sh`; Konrad inicia sesión. Prueba E2E: crear link forzado de 1 horario → el portapapeles contiene `…/p/{slug}`; abrir la URL y ver la página; copiar WhatsApp y Email y pegarlos (Email en Gmail con formato). Crear link normal de 2 horarios. Borrar ambos links de prueba con SQL (`delete from proposed_links where slug in (…) and used_booking_id is null`).
- [ ] **Step 5:** README con instalación (`./build.sh`), actualización y el paso de Redirect URL; commit y push del repo nuevo.
