# Revamp web (crear links + founders, modo oscuro) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Modales de crear link en una columna con flujo día → horas, página pública y `/p/…` con las mismas piezas, paleta legible y modo oscuro automático.

**Architecture:** Los tokens de `app/globals.css` se redefinen (claro + bloque `prefers-color-scheme: dark`); la mayoría de componentes ya usa `var(--…)`. Cuatro piezas en `components/ui/` (ModalShell, MonthCalendar, SlotGrid, SelectedChips) con estilos en `globals.css` vía atributos `data-state`; la lógica pura de etiquetas/agrupación vive en `lib/calendarUi.ts` con tests. Los modales y BookingPage conservan toda su lógica de datos; solo cambia el render.

**Tech Stack:** Next.js 16, React 19, Tailwind 4 + CSS vars, tests con `npx tsx lib/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-10-web-revamp-design.md` (maqueta aprobada: `public/_mockup-revamp.html`, se borra en Task 9).

## Global Constraints

- Rama `feat/web-revamp`. Sin librerías nuevas. Sin cambios de backend ni emails.
- Contraste: texto normal ≥ 4.5:1; `--off` (días/horas no disponibles) ≥ 3:1; ambos temas. Nada de `opacity` para atenuar estados.
- Modo oscuro solo automático (`prefers-color-scheme`), sin selector.
- Animaciones ≤ 200 ms, sin rebote; nada animado bajo `prefers-reduced-motion: reduce`.
- Valores de tokens: exactamente la tabla de la sección 1 del spec.
- Copy fijo: "‹ {Mes}" (volver), "Sin horarios libres. Prueba otro día.", "Elige N horario(s) más", "Crear link" / "Crear link (n)", "N de M", "Ámbar = choca con algo (igual se puede elegir)".
- Forzada: grilla cada 30 min, 07:00–22:00.
- No cambiar reglas de negocio: Propuesta 2–5 horarios, Forzada 1–10, expiraciones, `extended: true`.
- Deploy a producción solo con OK explícito de Konrad.

## Review Focus

1. Founder en otra zona horaria (p. ej. Madrid): SlotGrid público y `/p/…` deben seguir mostrando hora del invitado + "HH:MM CL"/"hora de Santiago" → test de `groupSlotsByDay` con tz ≠ host (Task 2).
2. Horario elegido en un día y luego navegar a otro mes: la ficha sigue visible y se puede quitar; el día conserva el punto al volver → verificación visual Task 4.
3. Clic en "Crear link" con menos del mínimo: no hace POST, muestra el aviso → test de `selectionHint` (Task 2) + verificación Task 4/5.
4. Pantalla < 360 px: SlotGrid baja a 3 columnas y el modal es pantalla completa sin scroll horizontal → verificación móvil Task 9.
5. Modo oscuro en admin (Reservas/Config/Logs) tras el barrido: ningún fondo blanco fijo ni texto oscuro sobre oscuro → verificación Task 8 con grep de colores fijos = 0 fuera de excepciones.

---

### Task 1: Tokens, modo oscuro, animaciones, logo

**Files:**
- Modify: `app/globals.css` (bloque `:root`, nuevo `@media (prefers-color-scheme: dark)`, `.mesh-bg`, `.mini-cal-day.*`, `.slot-btn:disabled`, keyframes/duraciones, reduced-motion)
- Modify: `components/CVLogo.tsx` (añadir `className="cv-logo"` a ambos `<Image>`)
- Create: `lib/contrast.test.ts`

**Interfaces:**
- Produces: variables CSS `--bg --surface --surface-alt --border --border-strong --text --text-secondary --text-tertiary --off --accent --accent-text --on-accent --accent-light --warn-fill --warn-stroke --warn-text --warn-sel-fill --warn-sel-text --error --error-light --success` en ambos temas. Las variables antiguas `--accent-dark`, `--accent-subtle`, `--warn`, `--warn-light`, `--warn-border` se mantienen como alias de las nuevas (para no romper usos existentes).

- [ ] **Step 1: Test de contraste que lee `globals.css`**

`lib/contrast.test.ts` (mismo estilo `assert` que `forcedSlots.test.ts`): parsea las variables hex del bloque `:root` y del bloque dark, calcula ratio WCAG y afirma, para cada tema:
`text/surface ≥ 4.5`, `text-secondary/surface ≥ 4.5`, `text-tertiary/surface ≥ 4.5`, `text-tertiary/bg ≥ 4.5`, `off/surface ≥ 3`, `on-accent/accent ≥ 4.5`, `accent-text/surface ≥ 4.5`, `warn-text/warn-fill ≥ 4.5`, `warn-sel-text/warn-sel-fill ≥ 4.5`, `text/surface-alt ≥ 4.5`, `error/surface ≥ 4.5`.
Termina con `process.exit(failed ? 1 : 0)`.

- [ ] **Step 2: Correr y ver que falla** — `npx tsx lib/contrast.test.ts` → falla (no hay bloque dark / `--off`).

- [ ] **Step 3: Implementar tokens** con los valores del spec; `:root { color-scheme: light dark }`; en dark: sombras con alfa negro mayor, `.mesh-bg` plano (`var(--bg)`), `.glass-card`/`.floating-nav` usan `--surface` con alfa vía `color-mix`. `--error` claro `#DC2626`, oscuro `#F87171`; `--error-light` oscuro `#3A1416`; `--success` claro `#047857`, oscuro `#34D399`. `.cv-logo` en dark: `filter: invert(1) hue-rotate(180deg)`. `.mini-cal-day.disabled`/`.other-month` y `.slot-btn:disabled` usan `color: var(--off)` sin `opacity`. Todas las `animation:` de modal/slide a 0.18s `ease-out`; `@media (prefers-reduced-motion: reduce) { *,*::before,*::after { animation: none !important; transition: none !important } }`.

- [ ] **Step 4: Correr** — `npx tsx lib/contrast.test.ts` → todo ✅; `npx tsc --noEmit` limpio.

- [ ] **Step 5: Commit** — `git add app/globals.css components/CVLogo.tsx lib/contrast.test.ts && git commit -m "feat(web): tokens legibles claro/oscuro, animaciones cortas"`

### Task 2: Lógica pura de UI + Forzada a 30 min

**Files:**
- Create: `lib/calendarUi.ts`, `lib/calendarUi.test.ts`
- Modify: `lib/forcedSlots.ts` (`GRID_STEP_MIN = 30`, comentario), `lib/forcedSlots.test.ts`

**Interfaces:**
- Produces (en `lib/calendarUi.ts`):
  - `chipLabel(date: Date, hhmm: string): string` → `"mar 15 dic · 10:30"` (día y mes abreviados a 3 letras, minúsculas, usando `DAYS_ES`/`MONTHS_ES`).
  - `selectionHint(count: number, min: number): string | null` → `null` si `count >= min`; si falta 1 `"Elige 1 horario más"`; si faltan n>1 `"Elige n horarios más"`.
  - `createLabel(count: number): string` → `"Crear link"` si 0, si no `"Crear link (n)"`.
  - `counterLabel(count: number, max: number): string` → `"n de max"`.
  - `dayTitle(date: Date): string` → `"Martes 15"`.
  - `monthBackLabel(date: Date): string` → `"‹ Diciembre"`.
  - `groupSlotsByDay(isos: string[], tz: string): { dayLabel: string; items: { iso: string; idx: number }[] }[]` — agrupa en orden de entrada por fecha local en `tz`; `dayLabel` = `"martes 15 de diciembre"` (es-CL, `weekday:'long', day:'numeric', month:'long'`, `timeZone: tz`); `idx` = índice original (lo usa `/p/{slug}?t=idx`).

- [ ] **Step 1: Tests**
  - `chipLabel(new Date(2026,11,15), '10:30') === 'mar 15 dic · 10:30'`
  - `selectionHint(1,2) === 'Elige 1 horario más'`, `selectionHint(0,2) === 'Elige 2 horarios más'`, `selectionHint(2,2) === null`
  - `createLabel(0) === 'Crear link'`, `createLabel(3) === 'Crear link (3)'`, `counterLabel(2,5) === '2 de 5'`
  - `dayTitle(new Date(2026,11,15)) === 'Martes 15'`, `monthBackLabel(new Date(2026,11,15)) === '‹ Diciembre'`
  - `groupSlotsByDay(['2026-12-15T13:30:00Z','2026-12-15T18:00:00Z','2026-12-17T19:00:00Z'], 'America/Santiago')` → 2 grupos, `items` idx `[0,1]` y `[2]`, primer `dayLabel` contiene `'15 de diciembre'`.
  - Review Focus 1: mismos ISOs con `'Europe/Madrid'` → `'2026-12-15T23:30:00Z'` cae en el día 16 en Madrid (grupo propio).
  - `forcedSlots.test.ts`: `31 entradas (07:00–22:00 cada 30)`, `segunda 07:30`.

- [ ] **Step 2: Correr y ver fallar** — `npx tsx lib/calendarUi.test.ts` (módulo no existe); `npx tsx lib/forcedSlots.test.ts` (61 ≠ 31).

- [ ] **Step 3: Implementar** `lib/calendarUi.ts` y cambiar `GRID_STEP_MIN`.

- [ ] **Step 4: Correr** — ambos tests ✅, más `npx tsx lib/windowLink.test.ts` y `lib/calendarTemplate.test.ts` siguen ✅.

- [ ] **Step 5: Commit** — `git commit -m "feat(web): helpers de calendario/fichas y Forzada cada 30 min"`

### Task 3: Piezas compartidas (components/ui)

**Files:**
- Create: `components/ui/ModalShell.tsx`, `components/ui/MonthCalendar.tsx`, `components/ui/SlotGrid.tsx`, `components/ui/SelectedChips.tsx`
- Modify: `app/globals.css` (sección nueva `/* ─── UI pieces ─── */`)

**Interfaces:**
- Consumes: tokens de Task 1; `getCalendarDays`, `MONTHS_ES`, `isSameDay` de `lib/helpers`.
- Produces:
  - `ModalShell({ icon: ReactNode, title: string, subtitle?: string, onClose(): void, footer?: ReactNode, children })` — overlay `rgba(0,0,0,.5)`, panel `max-w-[480px] max-h-[90vh]`, cuerpo con scroll; `< 640px` pantalla completa (`inset-0`, sin radio). Bloquea scroll del body y cierra con Escape y clic fuera (traslada esa lógica desde los modales).
  - `type DayState = 'off' | 'full' | 'open'`
  - `MonthCalendar({ month: Date, onMonthChange(d: Date): void, dayState(d: Date): DayState, onPick(d: Date): void, isActive?(d: Date): boolean, hasPick?(d: Date): boolean, canPrev?: boolean, canNext?: boolean, showTodayButton?: boolean, loading?: boolean, size?: 'md' | 'lg' })` — cabecera "Diciembre 2026" + `‹ [Hoy] ›`; días fuera de mes vacíos (no se muestran); celda `<button data-state=… data-today data-active data-pick>` con `disabled` solo para `off`/`full` (estilo por `--off`, nunca opacity). `lg` = celdas 44 px (página pública), `md` = 36 px.
  - `type SlotState = 'free' | 'busy' | 'conflict' | 'selected' | 'conflictSelected'`
  - `SlotGrid({ slots: { key: string, label: string, sublabel?: string, state: SlotState }[], onToggle(key: string): void, title?: string, backLabel?: string, onBack?(): void, legend?: ReactNode, emptyText?: string, columns?: 3 | 4 })` — `busy` disabled + tachado; vacío muestra `emptyText ?? 'Sin horarios libres. Prueba otro día.'`; 4 columnas que bajan a 3 bajo 360 px.
  - `SelectedChips({ chips: { key: string, label: string, warn?: boolean }[], max: number, onRemove(key: string): void, emptyText: string })` — fichas con ✕ (`aria-label="Quitar {label}"`) + `counterLabel` a la derecha.

- [ ] **Step 1: Implementar las 4 piezas y su CSS** según maqueta (radios 9–10 px, celda 36 px, chips pill `--accent-light`/`--accent-text`, warn `--warn-fill`/`--warn-text`).
- [ ] **Step 2: Verificar** — `npx tsc --noEmit` limpio; `npm run lint` sin errores nuevos en `components/ui`.
- [ ] **Step 3: Commit** — `git commit -m "feat(web): piezas compartidas ModalShell, MonthCalendar, SlotGrid, SelectedChips"`

### Task 4: ProposedSlotsModal en una columna

**Files:**
- Modify: `components/ProposedSlotsModal.tsx` (render; borrar `formatSlotLabel` local en favor de `chipLabel`)

**Interfaces:**
- Consumes: Task 2 helpers, Task 3 piezas. Conserva estado y efectos de datos (`monthBusyMap`, `fullyBusyDates`, `adminAvailabilityHeaders`, `extended`, `handleSubmit`, vista de resultado).

- [ ] **Step 1: Render nuevo** dentro de `ModalShell` (icon = emoji, title `Propuesta · {name}`, subtitle `{duration} min · Santiago` usando la ciudad de `hostTz` tras la última `/`, con `_`→espacio):
  1. `SelectedChips` (max 5, emptyText `"Elige entre 2 y 5 horarios"`).
  2. Si `selectedDate === null` → `MonthCalendar` (`dayState`: fuera de `isDateAvailable(...,{unlimited:true})` → `off`; en `fullyBusyDates` → `full`; si no `open`; `hasPick` = algún seleccionado ese día; `showTodayButton`). Clic → `setSelectedDate`.
  3. Si hay día → `SlotGrid` (title `dayTitle`, backLabel `monthBackLabel`, onBack → `setSelectedDate(null)`, estados `busy`/`selected`/`free`); mientras carga el día, `slots=[]` y `emptyText="Cargando…"`.
  4. `<details>` "Detalles" (cerrado por defecto) con nota, expira en, nombre/email invitado (mismos inputs y límites de hoy).
  5. Error en `--error`.
  - Footer: `Cancelar` (ghost) · hint `selectionHint(n, 2)` en `--warn-text` (solo tras intentar crear) · botón `createLabel(n)` habilitado salvo `submitting`. Clic con `n < 2` → muestra el hint, no hace POST (Review Focus 3).
  - Vista de resultado: misma funcionalidad, dentro de ModalShell; iframe de preview mantiene fondo blanco (es el email).
- [ ] **Step 2: Verificar** — `npx tsc --noEmit`; como no hay sesión de admin en el navegador local, usar una ruta temporal `app/zz-preview/[eventType]/page.tsx` (copia de `admin/link-email`, solo local) y **borrarla antes del commit**. Capturas claro/oscuro de calendario, horas y resultado; Review Focus 2 (elegir horario, cambiar de mes, volver: punto y ficha siguen).
- [ ] **Step 3: Commit** — `git commit -m "feat(web): modal Propuesta en una columna, día → horas"`

### Task 5: ForcedSlotsModal en una columna

**Files:**
- Modify: `components/ForcedSlotsModal.tsx`

**Interfaces:**
- Consumes: igual que Task 4; `forcedTimeGrid` (ya a 30 min), `slotConflicts`.

- [ ] **Step 1: Render nuevo** — mismo esqueleto que Task 4 con: icon `⚡`, title `Cita forzada · {name}`, subtitle `Ignora tu disponibilidad · uso único`; `SelectedChips` max 10, `warn` si el horario choca; `MonthCalendar` con todos los días desde hoy `open` (pasados `off`); `SlotGrid` con `legend` "■ Ámbar = choca con algo (igual se puede elegir)" y estados `conflict`/`conflictSelected`/`selected`/`free` (pasados de hoy → `busy`); "Detalles": título, duración, nota, email invitado, expira en. Footer: `selectionHint(n, 1)`. Vista de resultado (copiar link, email, WhatsApp) restyle sin cambiar lógica.
- [ ] **Step 2: Verificar** — tsc; capturas claro/oscuro con ruta temporal (borrada antes del commit).
- [ ] **Step 3: Commit** — `git commit -m "feat(web): modal Forzada en una columna, 30 min y ámbar legible"`

### Task 6: Página pública (BookingPage)

**Files:**
- Modify: `components/BookingPage.tsx`

- [ ] **Step 1: Paso Fecha** — reemplazar la grilla `mini-cal-day` por `MonthCalendar size="lg"` (mismos criterios de disponibilidad, `isDayInWindow`, `canNext` = `isDayInWindow` del mes siguiente) y la grilla de horas por `SlotGrid columns={3}` sin `onBack` (calendario arriba, horas abajo, como hoy), con `sublabel = "{HH:MM} CL"` cuando `tzDiffer`; omitir los ocupados como hoy; `TimezoneSelector` sigue a la derecha del título del día.
- [ ] **Step 2: Móvil y vacíos** — lista de tipos: `flex-col` en todos los tamaños (quitar `overflow-x-auto`, `min-w-[200px]`, `shrink-0`), con `›` a la derecha en móvil; `CVMark` del sidebar `hidden md:block` (la barra superior ya tiene logo); estado vacío del paso `type`: `py-10`, sin ícono en móvil (`hidden md:flex`), alineado arriba en móvil.
- [ ] **Step 3: Colores fijos** — reemplazar los 22 hex/rgba por tokens (`#fff` sobre acento → `var(--on-accent)`, `#FFF5F5` → `var(--error-light)`, rgba de acento → `var(--accent-light)`).
- [ ] **Step 4: Verificar** — tsc; flujo completo en local (tipo → fecha → horas → formulario, sin enviar) en 1280 y 375, claro y oscuro; con TZ de invitado `Europe/Madrid` ver sublabel "CL".
- [ ] **Step 5: Commit** — `git commit -m "feat(web): página pública con piezas nuevas y móvil vertical"`

### Task 7: Página `/p/{slug}`

**Files:**
- Modify: `app/p/[slug]/page.tsx`

- [ ] **Step 1:** La lista de horarios usa `groupSlotsByDay(data.slots, guestTz)`: encabezado por día (capitalizado) y botones de 44 px de alto con la hora del invitado (+ `({host} hora de Santiago)` si `tzDiffer`), navegación `router.push(\`/p/${slug}?t=${idx}\`)` intacta. Pantallas de confirmado/expirado/error y skeleton con tokens.
- [ ] **Step 2: Verificar** — tsc; crear un link de prueba en local con el modal (Task 4) y abrir su `/p/…` en localhost (claro/oscuro, 375 px).
- [ ] **Step 3: Commit** — `git commit -m "feat(web): /p agrupado por día con botones grandes"`

### Task 8: Barrido de colores fijos (admin, login, resto)

**Files:**
- Modify: `app/admin/layout.tsx`, `app/admin/page.tsx`, `app/admin/logs/page.tsx`, `app/admin/settings/page.tsx`, `app/login/page.tsx`, `app/error.tsx`, `components/ForcedBookingForm.tsx`, `components/TimezoneSelector.tsx` (si aplica)

- [ ] **Step 1:** Reemplazar hex/rgba/`white` por tokens (badges Forzada/📍 → `--warn-fill`/`--warn-text`; `rgba(235,241,247,0.6)` del nav → `var(--surface-alt)`). Excepciones permitidas: el iframe de preview de email (blanco a propósito) y el SVG del logo de Google en login.
- [ ] **Step 2: Verificar** — `grep -rnE "#[0-9a-fA-F]{3,6}\b|rgba?\(|'white'|bg-white" app components --include=*.tsx` devuelve solo las excepciones; tsc limpio.
- [ ] **Step 3: Commit** — `git commit -m "fix(web): colores fijos a tokens para modo oscuro"`

### Task 9: Verificación final y limpieza

- [ ] **Step 1:** Borrar `public/_mockup-revamp.html` y cualquier `app/zz-preview`.
- [ ] **Step 2:** `npx tsc --noEmit`; `for f in lib/*.test.ts; do npx tsx $f || exit 1; done`; `npm run build` exitoso.
- [ ] **Step 3:** Capturas finales (claro/oscuro × 1280/375) de: página pública (tipo, fecha), `/p/…`, modal Propuesta (calendario, horas), modal Forzada (horas), admin Reservas. Review Focus 4: modal a 340 px sin scroll horizontal, grilla en 3 columnas.
- [ ] **Step 4:** Commit de limpieza; enviar capturas a Konrad y pedir OK antes de `npx vercel --prod --yes`.
