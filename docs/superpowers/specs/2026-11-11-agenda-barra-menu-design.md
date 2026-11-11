# Agenda en la barra de menú (macOS) — diseño

Fecha: 2026-11-11 · Estado: borrador para aprobación

## Intención

Konrad crea seguido links de horarios propuestos (normales o "cita forzada"
one-time) para mandarlos por email o WhatsApp. Hoy eso exige abrir Chrome, entrar
al admin, abrir el modal y hacer varios clics. Quiere lo mismo **con los menos
clics posibles y sin abrir el navegador**: un ícono en la barra superior de macOS
y un atajo de teclado que abren un panel chico donde elige horarios y obtiene el
link ya copiado.

Éxito = desde cualquier app, ⌥⌘A → tipo de cita → 2-3 clics en horarios → Crear →
el link ya está en el portapapeles, listo para pegar.

## Objetivos

- App nativa macOS que vive **solo en la barra de menú** (sin ícono en el Dock).
- Se abre con clic en el ícono **o** con el atajo global **⌥⌘A**.
- Crea los mismos links que el admin web (`proposed_links`), modo **Normal** o
  **Forzada**, usando el backend existente sin cambiarlo.
- Muestra un calendario de **14 días** desde hoy con lo ocupado.
- Al crear, **copia automáticamente el link**; ofrece además botones para copiar
  el texto de **Email** y de **WhatsApp**.

## No-objetivos

- No administra reservas, no cancela, no ve la agenda completa, no edita links.
- No se publica en la App Store ni se distribuye a terceros: es solo para el Mac
  de Konrad.
- No reemplaza al admin web; el admin web sigue siendo la fuente completa.

## Anti-objetivos (fracasa aunque "funcione")

- Que los horarios "disponibles" de la app difieran de los del admin web.
- Que el texto copiado para email/WhatsApp difiera del que genera la web.
- Que haya que iniciar sesión seguido (debe recordar la sesión).
- Que un link forzado pueda crearse saltándose la validación del backend.

## Flujo (aprobado por Konrad)

1. Clic en el ícono o ⌥⌘A → panel bajo la barra (estilo ventana de `MenuBarExtra`).
2. Arriba: selector de **tipo de cita** (event types activos, por `sort_order`) e
   interruptor **Normal / Forzada**.
3. Grilla de **14 días**, un día por columna, horarios hacia abajo.
   - **Normal:** solo se pueden elegir horarios disponibles (mismas reglas que la
     web, ver "Reglas de disponibilidad"). Entre 2 y 5 horarios.
   - **Forzada:** cualquier horario 07:00–22:00 cada 15 min (hora del host); los
     que chocan con algo ocupado se marcan en ámbar como advertencia. Entre 1 y
     10 horarios.
4. Si es forzada: campos opcionales **título**, **duración** (default = la del
   tipo de cita, 5–480 min) y **nota**. Email del invitado vacío y vencimiento
   7 días por defecto (sin campos extra en el panel).
   En normal: campo opcional **nota**.
5. **Crear** → se crea el link y **se copia el link automáticamente** (aviso
   "Link copiado"). Aparecen botones **Copiar para Email** y **Copiar para
   WhatsApp** (WhatsApp destacado) y **Copiar link**. Botón "Nuevo" vuelve al
   estado inicial conservando el tipo de cita.

## Backend que usa (sin cambios de código)

Proyecto Supabase `dewvghsgsdhaggesvkhx`.

- **Login:** Google OAuth vía Supabase Auth (igual que la web), con flujo PKCE en
  `ASWebAuthenticationSession` y retorno a un esquema propio
  `agendabar://auth-callback`. **Requiere agregar esa URL a "Redirect URLs" en
  Supabase Auth** (paso manual único de configuración, no de código).
- **Sesión:** access + refresh token guardados en el **Keychain**; refresco
  automático antes de expirar. Si el email no está en la tabla `admins`, la app
  muestra "Esta cuenta no es admin" y no deja crear.
- **Datos:** `config` y `event_types` vía REST de Supabase con el JWT del usuario
  (mismas lecturas que hace el admin web).
- **Ocupado:** `POST /functions/v1/availability-month` `{year, month,
  event_type_id}` → `{ days: { "YYYY-MM-DD": BusyBlock[] } }`. Los 14 días
  pueden cruzar dos meses → hasta 2 llamadas. Sin header `Origin` el backend lo
  permite (verificado en el código).
- **Crear:** `POST /functions/v1/proposed-link` con `Authorization: Bearer` y el
  mismo body que la web (`mode: 'standard' | 'forced'`, `event_type_id`,
  `slots` en ISO UTC, `note`, `expires_in_days: 7`, y en forzada
  `duration_minutes`, `title`; campos vacíos se omiten). El backend sigue
  siendo la autoridad: valida modo, cantidad de slots, duración y que el usuario
  sea admin.

## Reglas de disponibilidad (modo Normal)

Deben ser **idénticas** a las del modal web (`components/ProposedSlotsModal.tsx`
+ `lib/helpers.ts` + `lib/timezone.ts`):
`generateTimeSlots` (working_days, day_schedules, start/end_hour, paso de 30 min,
el slot debe caber antes del fin), `isDateAvailable`, `min_advance_hours`
(override por event type), `max_days_ahead`, y la colisión con bloques ocupados
exactamente como `isSlotBusy` (solape estricto `start < bEnd && end > bStart`;
el cliente web no suma buffer: usa los bloques tal como vienen del backend). Todo en la zona
del host (`config.timezone`, fallback `America/Santiago`).

## Textos copiados

- **Email:** puerto de `buildProposalEmail` (`lib/proposalEmail.ts`), pegado en
  el portapapeles como **HTML + texto plano** (igual que la web, para que Gmail
  lo pegue con formato). En forzada `fullBookingUrl = null`; en normal,
  `https://agenda-chileventures.vercel.app/{event_type_id}` (la web usa su
  propio origin).
- **WhatsApp:** puerto de `buildWhatsappText` (`lib/forcedSlots.ts`).
- **Link:** la URL que devuelve `proposed-link`.

## Cómo se construye (decisiones técnicas — llamadas mías)

- **Swift + SwiftUI, `MenuBarExtra`** (macOS 13+). El Mac de Konrad: macOS 13.7,
  Intel, **sin Xcode** (solo Command Line Tools, Swift 5.8.1). Verificado:
  `swiftc` compila un `MenuBarExtra`; `swift build`/`swift test` (SwiftPM y
  XCTest) **no** funcionan sin Xcode.
- Por eso: **script de build** (`build.sh`) que compila con `swiftc`, arma
  `Agenda.app` (Info.plist con `LSUIElement=YES` y el URL scheme `agendabar`),
  firma ad-hoc y lo instala en `~/Applications`.
- **Sin dependencias externas:** HTTP con `URLSession`, auth con los endpoints
  REST de Supabase Auth (`/auth/v1/authorize` + `/auth/v1/token` PKCE y
  refresh), atajo global con `RegisterEventHotKey` (Carbon), Keychain con
  Security.framework. (El SDK supabase-swift exige Swift más nuevo.)
- **Tests:** la lógica pura (slots, colisiones, textos, fechas) vive en archivos
  sin UI y se prueba con un ejecutable de tests propio (`tests.sh`, mismo estilo
  de assert que los tests TS del repo). **Paridad:** un script corre las
  funciones TS reales sobre fixtures y guarda el resultado esperado en JSON; los
  tests Swift deben producir exactamente lo mismo.
- **Abrir al iniciar sesión** del Mac: interruptor en el panel (`SMAppService`).
- **Aviso de actualización:** la app conoce su versión; al arrancar lee
  `https://agenda-chileventures.vercel.app/menubar-version.json` (archivo
  estático nuevo en `public/` del frontend). Si hay una versión mayor, el panel
  muestra "Hay una versión nueva — corre `./build.sh`". No se autoactualiza.
- **Repo:** carpeta nueva `agenda-menubar/` junto a los otros dos repos, con su
  propio git y repo privado en GitHub (`konrad-art/agenda-menubar`).

## Casos a cuidar

- Sesión expirada o refresh inválido → volver a pedir login sin perder la
  selección.
- Sin red / error del backend → mensaje claro en el panel; no se copia nada.
- Un día sin horas laborales en modo Normal → columna gris.
- Cruce de mes en los 14 días; cambio de horario de verano en Chile.
- Doble clic en Crear → una sola llamada.

## Lo que queda para quien construya

Diseño visual fino del panel (respetando el look del admin: acento, ámbar para
advertencias), tamaño exacto de la ventana, ícono de la barra (SF Symbol de
calendario), y textos de los mensajes de error.
