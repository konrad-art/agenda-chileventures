# Conector MCP + reuniones presenciales — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Konrad (and Claude/Duet through an OAuth-protected MCP connector) choose
in-person or Meet for any meeting, and let Duet pick the right meeting type and create
custom links.

**Architecture:**
- Part 1 adds a location to links and bookings. This touches the Supabase Edge
  Functions (`proposed-link`, `book`, `reschedule`, `cancel`, `availability`,
  `availability-month`), plus a new admin function `agent-context`, the web booking
  pages and admin modals, and Configuración.
- Part 2 adds a thin MCP layer at `agenda.chileventures.vc/mcp` (Next.js on Vercel).
  - Auth: Supabase Auth's OAuth 2.1 Server.
  - Each tool forwards the user's OAuth access token to the existing Edge Functions,
    so business rules live only in the backend.

**Tech Stack:**
- Backend: Deno Edge Functions (`deno test`, `deno check`).
- Web: Next.js 16 + React 19 + Tailwind 4 (tests with `npx tsx lib/*.test.ts`), plus
  `mcp-handler`, `@modelcontextprotocol/sdk` and `zod` (new).
- Supabase Postgres.

**Spec:** `docs/superpowers/specs/2026-12-16-agenda-mcp-design.md` (read it; it holds the
`agent_guide` texts verbatim and the reasoning).

## Global Constraints

- **Repos and branches:** two repos. Web: `agenda-chileventures`, branch
  `feat/agenda-mcp` (exists). Backend: `agenda-backend`, create branch `feat/agenda-mcp`
  from the current `feat/android-qr`.
- **Production approval:** no production deploy, SQL migration on prod, or dashboard
  setting change without Konrad's explicit OK for that action.
- **No secrets:** never commit secrets. Never use the service role key from the web/MCP
  layer.
- **Office address default:** `Los Militares 4611, piso 17, Las Condes`.
- **Location values:** `location_type` ∈ `'meet' | 'in_person'`, default `'meet'`.
  `location_address` max 200 chars.
- **Off-site margin:** 30 min before and after (`max(30, config.buffer_minutes)`).
  - "Off-site" means `in_person` AND `normalizeAddress(addr) !== normalizeAddress(office)`.
  - `normalizeAddress`: trim, lowercase, collapse whitespace.
- **Forced links** keep ignoring availability and margins.
- **Reserved event-type IDs:** IDs ending in `-p`, plus `mcp, oauth, p, admin, login, api,
  auth, reschedule, preview-email, zz-preview`.
- **MCP endpoint:** exactly `https://agenda.chileventures.vc/mcp`.
  - Authorization server: `https://dewvghsgsdhaggesvkhx.supabase.co/auth/v1`.
  - Consent path: `/oauth/consent`.
- **Copy and code language:** user-facing copy in Spanish (Chile). MCP tool names in
  English, descriptions in Spanish.
- **Deploy commands:**
  - Backend: `supabase functions deploy <fn> --no-verify-jwt --project-ref dewvghsgsdhaggesvkhx`.
  - Web: `npx vercel --prod --yes --scope encomwalkers-projects`.

## Review Focus

1. **Mac/Android apps** call `proposed-link` with no location fields. They must get a
   Meet link exactly as today (owner: Task 2).
2. **Hyphenated type IDs** (`short-intro-call`) must resolve exactly. `/intro-p` resolves
   to `intro` in person, but only while `intro` is active. `/foo-p` with unknown `foo` is
   "not found" (owner: Task 6).
3. **Guest tampering:** a guest posting `in_person:true` plus their own address to `book`.
   The address is ignored and the office is used. A guest posting
   `location_type`/`location_address` with a proposed slug is ignored; the link row
   wins (owner: Task 3).
4. **Office address with different case or spaces** (" los militares 4611,  piso 17, las
   condes") counts as the office, not off-site (owner: Task 1).
5. **Duet sends slot times without an offset** (`2027-01-14T10:00`). They are interpreted
   in America/Santiago, including across the DST change (owner: Task 11).
6. **A non-admin Google account** that completes consent, or calls `/mcp` with its token,
   is denied (owner: Tasks 10–11).

---

## PART 1 — Presencial / Meet

### Task 1: SQL migration + pure location helpers (backend)

**Files:**
- Create: `agenda-backend/supabase/sql/2026-12-16-location-and-guides.sql`
- Create: `agenda-backend/supabase/functions/_shared/location.ts`
- Test: `agenda-backend/supabase/functions/_shared/location_test.ts`

**Interfaces:**
- Produces:
  - `type LocationType = 'meet' | 'in_person'`
  - `type Location = { type: LocationType; address: string | null }`
  - `const OFFSITE_MARGIN_MIN = 30`, `const MAX_ADDRESS_LEN = 200`
  - `normalizeAddress(a: string): string`
  - `parseLocationInput(type: unknown, address: unknown, office: string): { ok: true; location: Location } | { ok: false; error: string }`
    - Absent type → meet.
    - `meet` + address → error.
    - `in_person` + blank address → office.
    - Address over 200 chars → error.
  - `isOffSite(loc: Location, office: string): boolean`
  - `marginMinutes(loc: Location, office: string, buffer: number): number`
    - Returns `max(30, buffer)` if off-site, else `buffer`.
  - `type Busy = { startMs: number; endMs: number; offSite?: boolean }`
  - `expandBusy(busy: Busy[], buffer: number, newIsOffSite: boolean): Busy[]`
    - Each interval expands by `max(30, buffer)` when `newIsOffSite || b.offSite`,
      else by `buffer`.
  - `mapsUrl(address: string): string`
    - Returns `https://www.google.com/maps/search/?api=1&query=<encoded>`.

- [ ] **Step 1: Write the SQL file** (not run yet):
  - `alter table config add column office_address text not null default 'Los Militares 4611, piso 17, Las Condes'`.
  - On `proposed_links` and `bookings`, add:
    - `location_type text not null default 'meet' check (location_type in ('meet','in_person'))`
    - `location_address text null check (char_length(location_address) <= 200)`
  - `create table event_type_guides (event_type_id text primary key references event_types(id) on delete cascade, agent_guide text not null, updated_at timestamptz not null default now())`
  - `alter table event_type_guides enable row level security;` — no policies.
  - Backfill: `update bookings set location_type='in_person', location_address=(select office_address from config limit 1) where event_type_id='meet-presencial'`.
  - `update event_types set is_active=false where id='meet-presencial'`.
  - `insert ... on conflict do update` for the 8 `agent_guide` texts, copied verbatim
    from the spec section "Texto inicial de agent_guide".
- [ ] **Step 2: Write failing tests** in `location_test.ts` (pattern of `forcedLink_test.ts`):
  - `parseLocationInput(undefined, undefined, OFFICE)` → `{type:'meet', address:null}`.
  - `parseLocationInput('in_person', '  ', OFFICE)` → address `OFFICE`.
  - `parseLocationInput('meet', 'x', OFFICE)` → `ok:false`.
  - `parseLocationInput('zoom', null, OFFICE)` → `ok:false`.
  - A 201-char address → `ok:false`.
  - `isOffSite({type:'in_person', address:' los militares 4611,  piso 17, las condes'}, OFFICE) === false`.
  - `isOffSite({type:'in_person', address:'Av. Apoquindo 3000'}, OFFICE) === true`.
  - `isOffSite({type:'meet', address:null}, OFFICE) === false`.
  - `marginMinutes(offsite, OFFICE, 20) === 30`; `marginMinutes(meet, OFFICE, 20) === 20`;
    `marginMinutes(offsite, OFFICE, 45) === 45`.
  - `expandBusy([{startMs:0,endMs:60000}], 20, true)` → `[{startMs:-1800000, endMs:1860000}]`.
  - `expandBusy` with `offSite:true` on the interval and `newIsOffSite=false` → same ±30.
  - Plain interval, `newIsOffSite=false` → ±20.
- [ ] **Step 3:** `deno test supabase/functions/_shared/location_test.ts` → FAIL (module missing).
- [ ] **Step 4:** Implement `_shared/location.ts`.
- [ ] **Step 5:** Run the tests → PASS.
- [ ] **Step 6: Commit** (backend): `feat(location): helpers de lugar y SQL de ubicación + guías`.

### Task 2: `proposed-link` stores and returns location

**Files:** Modify `agenda-backend/supabase/functions/proposed-link/index.ts`

**Interfaces:**
- Consumes: `parseLocationInput` (Task 1).
- Produces:
  - POST accepts `location_type?`, `location_address?`.
  - Public GET and POST responses add `location_type`, `location_address`.
  - Status GET is unchanged.

- [ ] **Step 1:** In POST, read `config.office_address` (one select) and call
  `parseLocationInput`. On error → `badRequest(corsHeaders, error)`.
  - Insert `location_type`/`location_address` for all three modes.
  - Add `location_type` to the `logEvent` context. Never log the address.
- [ ] **Step 2:** Add both columns to the public GET select and response.
- [ ] **Step 3:** Update the header comment block (API doc at top of file) with the new fields.
- [ ] **Step 4:** `deno check supabase/functions/proposed-link/index.ts` → no errors.
  `deno test supabase/functions/` → all pass.
- [ ] **Step 5: Commit:** `feat(proposed-link): lugar (meet/presencial) por link`.

### Task 3: `book` — location, calendar event, margins, email

**Files:** Modify `agenda-backend/supabase/functions/book/index.ts`

**Interfaces:**
- Consumes: `parseLocationInput`, `isOffSite`, `marginMinutes`, `mapsUrl`,
  `OFFSITE_MARGIN_MIN` (Task 1).
- Produces:
  - Body accepts `in_person?: boolean` (public; only honored without a proposed slug).
  - Response adds `location_type` and `location_address`.
  - `meet_link` is null when in person.

- [ ] **Step 1: Resolve the location once, before the availability checks.**
  - With `proposedSlug`: read `location_type, location_address` from the same
    `proposed_links` selects already done for forced/standard/window. Add the columns
    to both selects.
  - Without a slug: `in_person === true` → `{type:'in_person', address: config.office_address}`;
    otherwise meet.
  - Any other body location fields are ignored. Add `office_address` to the config select.
- [ ] **Step 2: Apply the margins (non-forced only).**
  - `m = marginMinutes(loc, office, 0)`. Note 0, not `buffer_minutes`: `book` applies no
    buffer today, so only the off-site rule is new here.
  - freeBusy `timeMin = start - m`, `timeMax = end + m`.
  - DB conflict query: also select `location_type, location_address`. An existing
    booking conflicts if its interval, expanded by `OFFSITE_MARGIN_MIN` when it is
    off-site, overlaps `[start - m, end + m]`.
  - Keep the existing 409 messages.
- [ ] **Step 3: Calendar event.**
  - In person: body gets `location: address`, no `conferenceData`, and the URL drops
    `conferenceDataVersion=1`.
  - Meet: unchanged.
- [ ] **Step 4:** Insert `location_type`, `location_address` into `bookings`.
- [ ] **Step 5: Confirmation email (~line 860).**
  - In person: replace the Meet line with
    `<p><strong>Lugar:</strong> <a href="${mapsUrl(addr)}">${escapeHtml(addr)}</a></p>`.
  - Use the file's existing escaping helper. If there is none, add a minimal one in
    `_shared/location.ts` with a test.
  - Return `location_type`/`location_address` in the JSON response.
- [ ] **Step 6:** `deno check` and `deno test supabase/functions/` → pass.
- [ ] **Step 7: Commit:** `feat(book): reuniones presenciales y margen de 30 min fuera de la oficina`.

### Task 4: availability, reschedule, cancel, `agent-context`

**Files:**
- Modify:
  - `availability/index.ts`
  - `availability-month/index.ts`
  - `reschedule/index.ts`
  - `cancel/index.ts`
- Create: `agenda-backend/supabase/functions/agent-context/index.ts`

**Interfaces:**
- Consumes: `expandBusy`, `isOffSite`, `parseLocationInput`, `verifyAdmin`.
- Produces:
  - availability / availability-month bodies accept:
    - `proposed_link_slug?` (8 chars): the off-site flag is read from that link;
    - `off_site?: boolean`: honored only when `extended === true` and the caller is admin.
  - `GET /functions/v1/agent-context` (admin) →
    `{ office_address, types: [{ id, name, duration, description, agent_guide|null }] }`
    (active types, ordered by `sort_order`).
  - `PUT /functions/v1/agent-context` (admin), body
    `{ office_address?: string, guides?: { event_type_id: string, agent_guide: string }[] }`
    → `{ ok: true }`.
    - Empty `agent_guide` deletes the row.
    - Max 1000 chars per guide; address max 200.

- [ ] **Step 1: availability / availability-month.**
  - The bookings select adds `location_type, location_address`, and each booking's
    busy interval gets `offSite`.
  - Replace the inline buffer loop with `expandBusy(allBusy, buffer, newIsOffSite)`.
  - Keep snapping to the slot grid after expanding.
- [ ] **Step 2: reschedule and cancel emails.**
  - When the booking is `in_person`, include the "Lugar" line (same markup as Task 3).
  - Reschedule's own conflict check (if it has one) applies the same margin rule as
    `book`, Step 2.
- [ ] **Step 3: `agent-context`.**
  - Copy the CORS/rate-limit/logEvent scaffolding pattern from `proposed-link`.
  - Admin required for both methods. Unknown `event_type_id` in a PUT → 400.
- [ ] **Step 4:** `deno check` on all changed functions plus `deno test supabase/functions/`
  → pass.
- [ ] **Step 5: Commit:** `feat: margen fuera de oficina en disponibilidad, lugar en correos, agent-context`.

### Task 5: Apply SQL + deploy backend Part 1 (needs Konrad's OK)

- [ ] **Step 1:** Ask Konrad for OK to run the SQL and deploy the six functions. Wait for it.
- [ ] **Step 2:** Run the SQL file via the Supabase connector. Verify:
  - `select location_type, count(*) from bookings group by 1` shows the backfilled
    in-person row.
  - `select count(*) from event_type_guides` = 8.
- [ ] **Step 3:** Deploy `proposed-link book reschedule cancel availability
  availability-month agent-context`.
- [ ] **Step 4: Smoke test.**
  - `curl` public GET of an existing slug: the response includes `location_type: "meet"`.
  - `curl` `agent-context` without auth → 401.
- [ ] **Step 5:** Commit and push the backend branch.

### Task 6: Web — `-p` route resolution + types + location helpers

**Files:**
- Create: `agenda-chileventures/lib/location.ts`, `agenda-chileventures/lib/location.test.ts`
- Modify:
  - `lib/types.ts` (add `office_address` to `Config`)
  - `app/[type]/page.tsx`

**Interfaces:**
- Produces:
  - `resolveTypeParam(param: string, activeIds: string[]): { typeId: string; inPerson: boolean } | null`
    - Exact match wins. Otherwise a `-p` suffix whose base is active.
  - `isReservedTypeId(id: string): boolean` (Global Constraints list)
  - `type LocationType = 'meet' | 'in_person'`
  - `locationLabel(type: LocationType, address: string | null): string`
    - `'Google Meet'` or `'Presencial · <address>'`.
  - `mapsUrl(address: string): string` (same format as the backend)

- [ ] **Step 1: Failing tests:**
  - `resolveTypeParam('short-intro-call', ['short-intro-call','intro'])` → `{typeId:'short-intro-call', inPerson:false}`.
  - `resolveTypeParam('intro-p', ['intro'])` → `{typeId:'intro', inPerson:true}`.
  - `resolveTypeParam('intro-p', [])` → null.
  - `resolveTypeParam('nope', ['intro'])` → null.
  - `isReservedTypeId('deep-p')`, `('mcp')`, `('oauth')` → true; `('deep')` → false.
  - `locationLabel('in_person','X')` → `'Presencial · X'`.
- [ ] **Step 2:** `npx tsx lib/location.test.ts` → FAIL.
- [ ] **Step 3:** Implement `lib/location.ts`.
- [ ] **Step 4:** Implement the route.
  - `app/[type]/page.tsx` passes the raw param.
  - `BookingPage` resolves it with `resolveTypeParam` once the types are loaded, and
    shows the existing not-found state on null.
  - New prop: `inPerson`, derived internally.
- [ ] **Step 5:** Test → PASS. `npx tsc --noEmit` → clean.
- [ ] **Step 6: Commit:** `feat(web): resolución /tipo-p y helpers de lugar`.

### Task 7: Web — guest pages show location

**Files:**
- Modify:
  - `components/BookingPage.tsx`
  - `components/ForcedBookingForm.tsx`
  - `app/p/[slug]/page.tsx`

**Interfaces:**
- Consumes:
  - `locationLabel`, `mapsUrl` (Task 6);
  - `location_type`/`location_address` from the `proposed-link` GET and the `book`
    response (Tasks 2–3).

- [ ] **Step 1: `BookingPage`.**
  - When `inPerson`:
    - show "Presencial · <office_address>" under the type summary (read
      `office_address` with the config it already loads);
    - send `in_person: true` to `book`;
    - on confirmation show "Lugar: <address>" linking to Maps instead of the Meet
      button.
- [ ] **Step 2: `/p/[slug]` and `ForcedBookingForm`.**
  - Show the location line from the GET response before the guest picks.
  - On confirmation show Lugar instead of Meet when `location_type === 'in_person'`.
  - For window links, pass `proposed_link_slug` to `availability-month`/`availability`.
- [ ] **Step 3: Verify in the preview** ("agenda-web" launch config):
  - `/intro-p` shows the address.
  - `/intro` doesn't.
  - `/p/necePRWz` still renders.
  - Do not submit real bookings.
- [ ] **Step 4: Commit:** `feat(web): lugar visible para el invitado`.

### Task 8: Web — admin modals + pasted email

**Files:**
- Modify:
  - `components/ProposedSlotsModal.tsx`
  - `components/ForcedSlotsModal.tsx`
  - the window-link creation UI if it exists in web (`grep -rn "window_days" components app`)
  - `lib/proposalEmail.ts` and its rendering test, if present

**Interfaces:**
- Consumes: `LocationType`, `isOffSite` logic (port `normalizeAddress` into `lib/location.ts`).
- Produces:
  - New `BuildEmailOpts.location?: { type: LocationType; address: string | null }`.
  - Email adds a "Lugar: …" line when in person.

- [ ] **Step 1: Selector.**
  - Segmented "Google Meet / Presencial" control in each modal (default Meet), using
    `.ui-*` tokens.
  - Presencial shows an address input prefilled with `office_address`, max 200.
  - Send `location_type` (+ `location_address` if in person) to `proposed-link`.
- [ ] **Step 2: Off-site availability.**
  - When off-site, availability requests in `ProposedSlotsModal` add `off_site: true`
    (they already send `extended: true`).
  - Refetch when the location or address changes.
- [ ] **Step 3: Email.** `buildProposalEmail` renders the location line. Add a test case
  in the existing pattern.
- [ ] **Step 4: Check.** `npx tsc --noEmit`, all `lib/*.test.ts` pass. Open the modals in
  the preview (temporary `zz-preview` route, never committed, deleted after), toggle
  Presencial, and confirm the address input and payload. Do not create real links.
- [ ] **Step 5: Commit:** `feat(web): elegir Meet o presencial al crear links`.

### Task 9: Web — Configuración: office address, guides, ID validation

**Files:** Modify `app/admin/settings/page.tsx`

**Interfaces:**
- Consumes:
  - `GET`/`PUT agent-context` (Task 4) with the admin session token
    (`adminAvailabilityHeaders()` pattern);
  - `isReservedTypeId` (Task 6).

- [ ] **Step 1:** Add a "Dirección de la oficina" field, saved through
  `PUT agent-context {office_address}`.
- [ ] **Step 2:** Per type, add a textarea "Cuándo usarlo (guía para Claude)", loaded from
  `GET agent-context` and saved with `PUT {guides:[…]}`. Helper text: "Solo la ven tú y
  Claude; los invitados no."
- [ ] **Step 3:** When creating or renaming a type ID, block `isReservedTypeId` with the
  message "Ese ID está reservado (no puede terminar en -p ni ser una ruta del sistema)".
- [ ] **Step 4:** `tsc` clean, then `npm run build` → exit 0.
- [ ] **Step 5: Commit:** `feat(admin): dirección de oficina y guías para Claude`.

### Task 10a: Deploy web Part 1 (needs Konrad's OK)

- [ ] **Step 1:** Ask for OK and wait.
- [ ] **Step 2:** Run the Vercel deploy command.
- [ ] **Step 3:** Verify in production:
  - `/intro-p` shows the office.
  - `/intro` has no location line.
  - `/p/necePRWz` renders.
- [ ] **Step 4:** Tell Konrad to try one real in-person test booking himself, if he wants.

---

## PART 2 — MCP connector

### Task 10b: OAuth spike (blocking) — consent page + `whoami` MCP

**Files:**
- Create:
  - `app/oauth/consent/page.tsx`
  - `app/mcp/route.ts`
  - `app/.well-known/oauth-protected-resource/route.ts`
  - `lib/mcp/auth.ts`
- Modify:
  - `middleware.ts`
  - `package.json` (add `mcp-handler`, `@modelcontextprotocol/sdk`, `zod`)

**Interfaces:**
- Produces: `verifyMcpToken(req: Request, bearer?: string): Promise<AuthInfo | undefined>`
  in `lib/mcp/auth.ts`.
  - `supabase.auth.getUser(bearer)` (anon key), then an `admins` lookup using a client
    whose global header is `Authorization: Bearer <token>`.
  - Returns `{ token, clientId, scopes: [], extra: { email } }` or undefined.

- [ ] **Step 1:** Ask Konrad for OK to enable the OAuth 2.1 Server in the Supabase dashboard:
  - Authentication → OAuth Server: enable.
  - Authorization path `/oauth/consent`; Site URL `https://agenda.chileventures.vc`.
  - Dynamic client registration ON.

  Konrad toggles it or approves you doing it.
- [ ] **Step 2: Consent page.**
  1. Reads `authorization_id` from the query.
  2. No session → `/login?next=/oauth/consent?authorization_id=…`. Extend
     `app/login/page.tsx` to honor `next`, same-origin paths only.
  3. Non-admin → "Esta cuenta no tiene acceso", then `denyAuthorization`.
  4. Admin → client name, plus "Podrá ver tus tipos de reunión y crear, consultar y
     revocar links de agenda", with Autorizar / Rechazar buttons that use
     `supabase.auth.oauth.approveAuthorization` / `denyAuthorization` and follow the
     returned redirect.
  - Verify the exact supabase-js method names against the Supabase OAuth server docs
    before coding.
- [ ] **Step 3:** In `middleware.ts`, make sure `/oauth/*`, `/mcp` and `/.well-known/*` are
  not redirected. The current matcher only protects `/admin` and `/preview-email`;
  confirm and leave it that way.
- [ ] **Step 4: MCP route.**
  - `app/mcp/route.ts` uses `createMcpHandler` + `withMcpAuth(handler, verifyMcpToken, { required: true })`.
  - Register a single tool, `whoami`, that returns the email.
  - The protected-resource route uses `protectedResourceHandler({ authServerUrls: ['https://dewvghsgsdhaggesvkhx.supabase.co/auth/v1'] })`.
  - Follow the `mcp-handler` README for Next.js App Router. The endpoint must resolve
    at exactly `/mcp`.
- [ ] **Step 5: Spike verification.**
  - Deploy a **preview** (not prod): `npx vercel --yes`. Ask Konrad's OK first if
    preview deploys are considered outward-facing.
  - Konrad runs `claude mcp add --transport http agenda <preview-url>/mcp` and completes
    consent. `whoami` returns his email.
  - Then a curl with that token against `proposed-link?slug=necePRWz&status=1` returns
    200. That proves `verifyAdmin` accepts OAuth tokens.
  - Also verify `GET agent-context` with the token → 200.
- [ ] **Step 6: If a check fails, stop.**
  - Report to Konrad. If the issue is in `verifyAdmin` (e.g. `aud`), propose the
    minimal change to `_shared/adminAuth.ts` and the duplicate in `proposed-link`.
    Don't apply it without OK.
  - Konrad also tries adding the preview URL in claude.ai and in Duet; record the result.
- [ ] **Step 7: Commit:** `feat(mcp): spike OAuth + consentimiento + whoami`.

### Task 11: MCP tools

**Files:**
- Create:
  - `lib/mcp/slots.ts` and `lib/mcp/slots.test.ts`
  - `lib/mcp/tools.ts` (registration + descriptions)
  - `lib/mcp/backend.ts` (fetch wrappers)
- Modify: `app/mcp/route.ts` (drop `whoami`, register the tools)

**Interfaces:**
- Consumes:
  - `verifyMcpToken` (10b);
  - Edge Functions `agent-context` GET, `proposed-link` POST/PATCH/GET status.
- Produces:
  - `normalizeSlot(input: string, tz: string): string | null`
    - Returns an ISO UTC string. If there is no offset, interpret it in `tz`. Invalid
      input → null.
  - `slotLabel(isoUtc: string, tz: string): string`
    - Example: `"jue 14 ene, 10:00"` (es-CL, `tz`).
  - `buildLinkResult(api: { slug: string; url: string; expires_at: string }, kind: 'proposal'|'forced'|'window', slots: string[], tz: string, base: string)`
    → `{ url, slug, expires_at, slot_links?: { label: string; url: string }[] }`.
    - `slot_links` only for proposal, with `url = ${base}/p/${slug}?t=${i}`.
  - `callBackend(path: string, token: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: any }>`

- [ ] **Step 1: Failing tests:**
  - `normalizeSlot('2027-01-14T10:00', 'America/Santiago') === '2027-01-14T13:00:00.000Z'` (UTC-3 summer).
  - `normalizeSlot('2027-06-14T10:00', 'America/Santiago') === '2027-06-14T14:00:00.000Z'` (UTC-4 winter).
  - `normalizeSlot('2027-01-14T10:00:00-05:00', …) === '2027-01-14T15:00:00.000Z'`.
  - `normalizeSlot('mañana', …) === null`.
  - `buildLinkResult(...,'proposal', [a,b], …).slot_links.length === 2`, and
    `slot_links[1].url` ends with `?t=1`.
  - `buildLinkResult(...,'window', [], …).slot_links === undefined`.
- [ ] **Step 2:** `npx tsx lib/mcp/slots.test.ts` → FAIL. Implement. → PASS.
- [ ] **Step 3: Tools** (zod schemas). Copy the tool descriptions and the link-format
  guide verbatim from the spec's "Herramientas" and "Guía fija de formatos de link".
  1. `list_meeting_types`:
     - GET `agent-context`;
     - adds `url_meet = https://agenda.chileventures.vc/{id}` and
       `url_in_person = …/{id}-p` to each type.
  2. `create_custom_link`:
     - Maps `kind` to `mode` (`proposal`→`standard`, `forced`, `window`), and
       `location`/`address` to `location_type`/`location_address`.
     - Normalizes slots. Any null → tool error listing the bad inputs.
     - POSTs to `proposed-link` and returns `buildLinkResult`.
     - Backend errors are returned as `isError: true` with the backend message.
  3. `get_link_status(slug)` → status GET.
  4. `revoke_link(slug)` → PATCH `{action:'revoke'}`.
- [ ] **Step 4: Verify against the preview deploy.**
  - From Claude Code, call `list_meeting_types` (expect 8 types with guides).
  - Call `create_custom_link` with `kind:'window', window_days:2, location:'in_person'`,
    then `revoke_link` on it. Report the slug to Konrad.
  - Create no non-revoked real links.
- [ ] **Step 5:** `tsc` clean, `npm run build` exit 0, all lib tests pass.
- [ ] **Step 6: Commit:** `feat(mcp): herramientas de tipos y links a medida`.

### Task 12: Final review, prod deploy, handoff (needs Konrad's OK)

- [ ] **Step 1:** Whole-branch review (both repos) against the spec and the Review Focus list.
- [ ] **Step 2:** With Konrad's OK, deploy the web to prod. Then:
  - `curl -i https://agenda-chileventures.vercel.app/mcp` → 401 with `WWW-Authenticate`.
  - `/.well-known/oauth-protected-resource` → JSON naming the Supabase auth server.
- [ ] **Step 3:** Konrad adds `https://agenda.chileventures.vc/mcp` in Duet and claude.ai
  and runs one real request.
- [ ] **Step 4:** Update `agenda-backend/HANDOFF.md` with the new block:
  - location model;
  - `agent-context`;
  - MCP URL;
  - OAuth Server settings;
  - how to revoke a client (Supabase dashboard → OAuth Apps).
- [ ] **Step 5:** Commit both repos and push only with OK.
