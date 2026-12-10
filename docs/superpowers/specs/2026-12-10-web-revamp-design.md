# Revamp web: crear links + experiencia founders (enfoque A)

Fecha: 2026-12-10 · Repo: agenda-chileventures

## Por qué

Konrad usa la web sobre todo para **crear links** (Propuesta y Forzada) y la
comparte con **founders** que agendan. Hoy:

- Los modales de crear link son de dos columnas (~900 px): calendario + horas a
  la izquierda, seleccionados + nota a la derecha → hay que mirar dos lados.
- Forzada muestra 60+ horarios cada 15 min, todos ámbar, con scroll interno.
- "Generar link" se ve apagado sin decir qué falta.
- Textos terciarios (#94A3B8), días/horarios deshabilitados (opacity .3–.35) y
  ayudas quedan bajo 3:1 sobre blanco.
- Animaciones de entrada lentas (modal ~2 s hasta verse nítido).
- Móvil público: tipos en carrusel horizontal cortado, logo ausente (hueco),
  estado vacío ocupa media pantalla.
- No hay modo oscuro.

La app de Mac ya resolvió lo mismo (panel compacto, día → hora, fichas con
contador "N de M", ámbar legible, CTA siempre activo con aviso). Konrad la
probó y le gustó: la web debe hablar el mismo idioma.

## Objetivos

1. Crear un link en una sola columna, con el flujo día → horas de Mac.
2. Toda la web legible: texto normal ≥ 4.5:1, texto secundario/deshabilitado
   ≥ 3:1, en claro **y** oscuro.
3. Modo oscuro automático (sigue `prefers-color-scheme`), sin selector manual.
4. Una sola base visual (tokens + 3 piezas compartidas) para modales, página
   pública y página `/p/…`.
5. Móvil público cómodo: lista vertical de tipos, logo visible, estado vacío
   compacto.

## No-objetivos

- Rediseñar admin (Reservas, Config, Logs) ni el login: solo heredan los tokens
  nuevos y se barren sus colores fijos para que el modo oscuro no se rompa.
- Cambios de backend / edge functions / emails.
- Cambiar reglas de negocio (mín./máx. de horarios, expiración, horizonte).

## Anti-objetivos (fracaso aunque "funcione")

- Que crear un link tome más clics que hoy para el caso típico (2–5 horarios).
- Que un founder no pueda agendar (regresión en BookingPage o `/p/…`).
- Texto ilegible en modo oscuro en cualquier pantalla, incluido admin.

## Enfoques considerados

- **A. Base común + flujo de Mac (elegido).** Tokens nuevos claro/oscuro, 3
  piezas compartidas, modales de una columna día → horas, Forzada a 30 min,
  móvil arreglado. Cambio más grande, pero un solo diseño y arreglos futuros
  una vez.
- B. Repintar sin tocar estructura: rápido y de bajo riesgo, pero deja el
  problema principal (dos columnas).
- C. Asistente paso a paso (Día → Hora → Detalles → Link): elegir 5 horarios en
  días distintos obliga a ir y volver entre pasos.

Konrad eligió **A con modo oscuro**.

## Diseño

### 1. Tokens (app/globals.css)

Se redefinen las variables existentes (los componentes ya usan `var(--…)`), y
un bloque `@media (prefers-color-scheme: dark)` las sobreescribe.
`color-scheme: light dark` en `:root` para inputs/scrollbars nativos.

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| --bg | #F6F7F9 | #0E1014 | fondo página |
| --surface | #FFFFFF | #171A20 | tarjetas/modales |
| --surface-alt | #F1F3F6 | #1F232B | relleno celdas abiertas |
| --border | #E2E6EC | #2B303A | bordes |
| --border-strong | #C9D0DA | #3A404C | bordes celdas |
| --text | #0F172A | #E9ECF1 | texto |
| --text-secondary | #475569 | #AEB6C3 | secundario (≥ 4.5:1) |
| --text-tertiary | #64748B | #8E97A6 | ayudas (≥ 4.5:1 claro, ≥ 4.5:1 oscuro) |
| --off | #8A8F98 | #6E7480 | días/horas no disponibles (≥ 3:1, sin opacity) |
| --accent | #2378AB | #4BA9DE | botón primario, seleccionado |
| --accent-text | #1A6A9A | #7CC3EA | links/texto acento |
| --on-accent | #FFFFFF | #0B1A24 | texto sobre acento |
| --accent-light | #EAF4FB | #14283A | fondo seleccionado suave |
| --warn-fill | #FEF3C7 | #3A2A0A | ámbar Forzada (relleno) |
| --warn-stroke | #D97706 | #F59E0B | ámbar borde |
| --warn-text | #92400E | #FCD34D | ámbar texto |
| --warn-sel-fill / text | #F59E0B / #451A03 | igual | ámbar seleccionado |
| --error / --success | se ajustan para ≥ 4.5:1 en ambos | | |

El acento se oscurece levemente (#2D8CC2 → #2378AB) porque blanco sobre
#2D8CC2 da 3.6:1; con #2378AB pasa 4.5:1. Mismo tono de marca.

Sombras más suaves en oscuro; `.mesh-bg` se reduce a un gradiente casi plano
(en oscuro, plano). `CVLogo` usa `currentColor` / variante clara en oscuro.

Animaciones: duración ≤ 200 ms, sin rebote en modales; todo bajo
`@media (prefers-reduced-motion: reduce)` se desactiva.

### 2. Piezas compartidas (components/ui/)

- **MonthCalendar** — cabecera `‹ Diciembre 2026 · Hoy ›`, grilla L–D de 7
  columnas. Estados de día: `off` (gris --off, no clicable), `full` (tachado
  --off), `open` (relleno --surface-alt + borde), `today` (borde acento),
  `selected-has` (día con horarios elegidos: punto acento), `active` (abierto
  ahora: relleno acento). Props: mes, `dayState(date)`, `onPick`, `onMonth`.
- **SlotGrid** — título "Martes 15" + botón "‹ Diciembre" (volver), grilla de 4
  columnas (3 en < 360 px), celdas 36 px. Estados: libre, ocupado (tachado
  --off, no clicable), choque (ámbar, clicable — solo Forzada), seleccionado
  (acento / ámbar-seleccionado). Vacío: "Sin horarios libres. Prueba otro día."
- **SelectedChips** — fichas "lun 15 dic · 10:30 ✕" + contador "2 de 5" a la
  derecha. Vacío: una línea de ayuda corta.

Lógica pura (estado de día, etiqueta de ficha, grilla forzada) va en `lib/`
con tests `npx tsx`.

### 3. Modales de crear link (ProposedSlotsModal, ForcedSlotsModal)

Una columna, ancho máx. 480 px, alto ajustado al contenido (máx. 90 vh con
scroll del cuerpo). En < 640 px: hoja a pantalla completa.

```
┌ 👋 Propuesta · Intro Call · 45 min               ✕ ┐  (Forzada: "⚡ Cita forzada · …")
│ [fichas elegidas…]                          2 de 5 │
│ ── MonthCalendar  ó  SlotGrid del día ──────────── │
│ ▸ Detalles  (nota, expira en; Forzada: título,     │
│              duración, email invitado)             │
├────────────────────────────────────────────────────┤
│ Cancelar                          [Crear link (2)] │
│                         "Elige 1 horario más" (si falta) │
└────────────────────────────────────────────────────┘
```

- Flujo: calendario → clic en día → SlotGrid de ese día → elegir horas → "‹
  Diciembre" vuelve al mes. Las fichas permiten quitar horarios de otros días.
- "Crear link" siempre activo (salvo mientras crea); si faltan horarios
  muestra el aviso en --warn-text en vez de enviar.
- Forzada: grilla **cada 30 min, 07:00–22:00** (`lib/forcedSlots.ts`
  `GRID_STEP_MIN = 30`), choques en ámbar legible con leyenda corta "Ámbar =
  choca con algo (igual se puede)".
- Pantalla de link creado: se mantiene el contenido actual (copiar link,
  WhatsApp, email), restyle con los tokens.
- Toda la lógica existente (fetch de disponibilidad con `extended`, límites,
  creación) se conserva; el cambio es de presentación y orden.

### 4. Página pública (BookingPage) y `/p/…`

- Se mantiene el flujo de 4 pasos (Tipo → Fecha → Datos → Listo) y el layout de
  escritorio (panel izquierdo tipos, derecho contenido).
- Paso Fecha usa MonthCalendar + SlotGrid (día → horas, igual que hoy pero con
  las piezas nuevas).
- Escritorio sin tipo elegido: estado vacío compacto, centrado arriba, no a
  media altura.
- Móvil: tipos en **lista vertical** (no carrusel); logo visible en la
  cabecera de la tarjeta; estado vacío reducido a una línea.
- `/p/{slug}` (propuesta recibida por el founder): horarios agrupados por día,
  botones grandes de toque, mismos tokens; pantallas de confirmado/expirado
  restyle.
- Formulario de datos: inputs con borde --border-strong y foco acento visible.

### 5. Barrido de colores fijos

~80 colores fijos (`#fef3c7`, `white`, `rgba(...)`) en BookingPage, modales,
admin y login se reemplazan por tokens para que el modo oscuro funcione en
todo el sitio.

## Verificación

- `npx tsc --noEmit` limpio; tests existentes + nuevos de lógica pura pasan.
- Capturas en claro/oscuro, escritorio (1280) y móvil (375) de: página pública
  (tipo, fecha, datos), `/p/…`, modal Propuesta (calendario, horas, link
  creado), modal Forzada.
- Comprobación de contraste de los pares de tokens (script simple de ratio
  WCAG).
- Flujo real: crear un link Propuesta y uno Forzado en local y abrir el `/p/…`
  resultante.

## Decisiones del builder (mías, corregibles)

- Rama nueva `feat/web-revamp` desde `feat/android-qr` (que aún no está en
  main), para no mezclar.
- Modo oscuro solo automático; sin selector manual.
- Sin librerías nuevas (Tailwind 4 + CSS vars como hoy).
- Deploy a producción (Vercel) solo con OK explícito de Konrad tras ver las
  capturas.
