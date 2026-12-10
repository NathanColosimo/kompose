# Kompose – Technical Overview & Architecture Outline

## 1. What is Kompose?

Kompose is a **calendar + task orchestration app** with:

- Calendar + tasks in one unified timeline.
- Ability to **drag tasks onto the calendar** (turn backlog items into scheduled time blocks).
- Integrations with tools like **Notion**, **Linear**, etc. for auto-syncing tasks/issues.
- **Global fuzzy search** (command palette style) over:
  - Events
  - Tasks
  - Integration data (Notion pages, Linear issues, etc.)
Name: **Kompose**  
Tagline (draft): *"Compose your time, tasks, and tools into one schedule."*

---

## 2. Product Goals & Philosophy

1. **Time- and task-centric, not app-centric**
   - Users should manage their day from Kompose instead of bouncing between calendar, todo apps, Linear, Notion, etc.

2. **Composable integrations**
   - Integrations are first-class, not one-off hacks.
   - Same internal model for "task" whether it comes from Kompose, Notion, Linear, etc.

3. **Command palette everything**
   - Fuzzy search + actions: open things, run actions, navigate views.

---

## 3. High-Level Architecture

### Clients

- **Web app**: Next.js (App Router, static pages + client-side data)
- **Mobile app**: Expo (React Native)

### Backend

- **HTTP API + RPC**: Next.js API routes (App Router route handlers) exposing oRPC endpoints.
- **App DB**: Postgres with Drizzle ORM.
- **Auth**: Better Auth + Drizzle (Postgres only).
- **Redis**: Caching (Google Calendar data), rate limiting, pub/sub (SSE realtime events).
- **Observability**: OpenTelemetry (server-side only) → Axiom / Jaeger. See [`otel.md`](./otel.md).
- **Background jobs**: none. Sync runs on webhooks and on reads; see 4.7.
- **Search index**: server-side search engine (e.g., Meilisearch/Typesense or Postgres FTS) (planned).

---

## 4. Tech Stack Overview

### 4.1 Frontend – Web (Next.js)

- **Framework**: Next.js (App Router)
- **Rendering**:
  - **All main pages statically generated** (SSG) at build time:
    - `/` landing (hero with feature grid)
    - `/privacy` privacy policy
    - `/terms` terms of service
    - `/login` (tab-based auth with Google sign-in/sign-up)
    - `/dashboard/*` (dashboard, settings, integrations)
  - Data is **fetched client-side** via TanStack Query + RPC (no SSR data dependency, shared with Electron).
- **Routing**:
  - Next.js App Router for routes.
  - Inside `/app`, use client components with TanStack Query for state/data.
- **State/Data Fetching**:
  - TanStack Query (React Query) on the client
  - oRPC client for typed RPC calls to Next API endpoints.
  - Dashboard first load reads directly from the normal granular query keys for
    accounts, profiles, calendars, tags, tasks, and the initial event window.
- **UI Layer**:
  - React + TailwindCSS (Tailwind v4 with warm HSL color palette)
  - Typography: Sentient (Fontshare, serif — used as primary body and display font), JetBrains Mono (monospace)
  - Component library: shadcn/ui (Radix-based primitives).
  - Drag-and-drop: React DnD or `@dnd-kit/core` for dragging tasks onto calendar slots.
- **Layout**:
  - **Sidebar Layout**:
    - Implemented `AppSidebar` (left) and `SidebarRight` components using `shadcn/ui` sidebar primitives.
    - Dashboard layout persists across `/dashboard/*` routes using `dashboard/layout.tsx`.
    - Right sidebar contains calendar date picker and calendar lists.
    - Left sidebar contains navigation (Inbox) and task lists.
- **Auth integration**:
  - Better Auth with Google + Apple OAuth.
  - Environment gating is centralized via
    `NEXT_PUBLIC_DEPLOYMENT_ENV=local|preview|production`.
  - Last-login-method plugin enabled via client cookie/storage tracking.
  - Tab-based sign-in / sign-up UI on `/login`.
  - Redirect to `/dashboard` post-auth via Better Auth callback URLs.

### 4.2 Frontend – Mobile (Expo)

- **Framework**: Expo (React Native, TypeScript)
- **Navigation**: Expo Router (file-based)
- **Data Layer**:
  - TanStack Query (React Query) for query/mutation APIs.
  - oRPC client with `RPCLink` for typed RPC calls.
  - On native, authenticated RPC requests attach the Better Auth cookie
    manually and use `credentials: "omit"` to avoid iOS cookie interference.
  - Shared state via `packages/state/` (same Jotai atoms and hooks as web).
  - Calendar first load uses the same normal granular cache reads/invalidation
    model as web.
- **Auth**:
  - Better Auth flows through HTTP API.
  - Last login method tracking is persisted in DB and exposed in client
    plugins for UI hints.
  - Tokens stored securely via `expo-secure-store`.
- **Commands** (planned):
  - Command palette UI with fuzzy search and action execution.

---

### 4.3 Backend – API & RPC

- **Runtime**: Bun + Next.js (App Router) route handlers.
- **RPC**:
  - **oRPC** as a TS-first RPC layer (contract-first with `oc` builder).
  - `appRouter` (aggregated in `packages/api/src/routers/index.ts`):
    - `googleCal.calendars.{list,get,create,update,delete}`
    - `googleCal.events.{list,get,create,update,move,delete}`
    - `googleCal.colors.list`
    - `maps.search`
    - `tasks.{list,create,update,delete,parseLink}`
    - `tags.{list,create,update,delete}`
    - `sync.events` (SSE stream)
- **API Routes**:
  - `/api/rpc/[[...rest]]` — oRPC catch-all handler (`RPCHandler` + `OpenAPIHandler`).
  - `/api/auth/*` — Better Auth auth flows.
  - `/api/webhooks/google-calendar` — Google Calendar push notification receiver.
- **Middleware**:
  - `requireAuth` — session validation via Better Auth.
  - `globalRateLimit` — 200 req/60s per user (Redis-backed).
  - `mapsRateLimit` — 20 req/60s per user (stacked on global for maps search).
- **Effect-TS Services**:
  - Business logic uses `Effect.Service` with `accessors: true`, `Effect.fn` for tracing, `Schema.TaggedError` for typed errors.
  - Services: `TaskService`, `TagService`, `LinkParserService`, `GoogleCalendarCacheService`, `WebhookService`, `GoogleCalendarWebhookService`, `WebhookRepositoryService`.
  - See [`services.md`](./services.md) for details.

### 4.4 Backend – Database & ORM

- **Primary DB**: Postgres
- **ORM**: Drizzle ORM
- **Drizzle Single Source of Truth**:
  - Define tables in Drizzle (e.g., `packages/db/src/schema/task.ts`).
  - Use `drizzle-zod` to generate Zod schemas (`taskInsertSchema`, `taskSelectSchema`, `taskUpdateSchema`) directly from table definitions.
  - These Zod schemas are used for runtime validation in the API and type inference throughout the app.
- **Schemas**:
  - `auth` schema (Better Auth generated; Postgres-only).
  - App tables:
    - `task` (includes `links` jsonb: link metadata, a Zod discriminated union on `provider`: spotify, youtube, substack, unknown), `tag`, `task_tag`
    - `connection` (one row per account linked to a plugin, or one per user for a plugin the phone feeds) and `webhook_subscription`
    - `day_metric` and `activity` (what a plugin records about a day; WHOOP, Cronometer and Apple Health write them)
    - Calendar events have no tables yet; see 4.7.

### 4.5 Auth & Security

- **Auth provider**: Better Auth
  - Handles sign-in, OAuth providers, sessions, tokens.
  - Uses `baseURL: env.NEXT_PUBLIC_WEB_URL` so OAuth callbacks resolve to the
    deployed web domain (for example `https://kompose.dev/api/auth/callback/google`).
  - Uses `lastLoginMethod` for client-side last-used-provider hints.
  - Generates Drizzle schema for auth tables in Postgres.
- **Server-side**:
  - All RPC endpoints require a valid session or token.
  - `userId` extracted from auth context and injected into repository layer.
- **Client-side**:
  - Web: Next.js + Better Auth client helpers.
  - Mobile: tokens stored via `expo-secure-store`.

---

### 4.7 Plugins (Google Calendar, WHOOP, Cronometer, Apple Health, and what's next)

A plugin is an outside service a user connects. The design and its rules are in [`plugins.md`](./plugins.md).

- **Built:** the plugin list, one `connection` row per linked account with the account's profile on it, encrypted tokens with a locked refresh, one webhook route, and a Settings section per plugin on web and mobile. Google Calendar and WHOOP use all of it.
- **Built: stored day data.** The `day_metric` and `activity` tables hold what a plugin records about a day, and the calendar reads them with `days.list`. WHOOP writes them from its webhooks and its own fetches.
- **Built: Apple Health.** The first plugin that doesn't link by OAuth: the iPhone reads nutrition from HealthKit and sends it. It writes `day_metric`, and the day header shows what was eaten.
- **Built: Cronometer.** The first plugin that signs in with the user's email and password, stored encrypted on the connection. It writes each day's nutrition and Cronometer's daily targets. See [`cronometer.md`](./cronometer.md).
- **Built: two plugins that report the same number.** `days.list` answers with one plugin's row, by the fixed order of `pluginIds`. Letting the user choose the order is [#312](https://github.com/NathanColosimo/kompose/issues/312).
- **Not built: calendar tables.** Google Calendar events are still fetched when a screen asks and cached in Redis. A second calendar provider, search (4.8), and local-first all need that data in Kompose tables.
- **Sync has no background jobs or cron.** It runs on webhooks, when the app connects, and when a screen reads a range that is missing or stale.

Order of work:

1. **Calendar tables** (`calendar`, `calendar_event`), with Google Calendar moved onto them, then Outlook.
2. **Search and local-first**, reading those tables.

Smaller, and in no order: choosing which plugin's number shows when two report one ([#312](https://github.com/NathanColosimo/kompose/issues/312)), and reading a token in one query (what is left of [#160](https://github.com/NathanColosimo/kompose/issues/160)).

Not planned for now: plugins that bring tasks (Linear, Notion). When one is built it writes rows into `task`, which first needs columns for the connection and the outside ID, and it starts as a one-way import.

---

### 4.8 Fuzzy Search & Command Palette (planned)

- **Search Index**:
  - Server:
    - Use Meilisearch / Typesense *or* Postgres FTS.
    - Index:
      - Events (title, description, location)
      - Tasks (title, description, source metadata)
      - Integration items (Notion pages, Linear issues)
  - Clients:
    - Input → call search RPC → results with typed objects + types.
- **Command Palette**:
  - Unified UI in all clients:
    - quick open item
    - run actions (e.g., "create task", "schedule task", "jump to date").

---

## 5. Project Structure Overview

Monorepo structure (`bun` workspaces, Turborepo):

```txt
apps/
  web/          # Next.js app (App Router, static pages + client-side data)
  native/       # Expo app (React Native)

packages/
  api/          # oRPC routers, Effect services, webhooks, realtime, telemetry, caching
  auth/         # Better Auth configuration and schema
  config/       # Shared Tailwind/TS config
  db/           # Drizzle schema and migrations (Postgres)
  env/          # t3-env schema for validated environment variables
  google-cal/   # Google Calendar API client (Effect-based, Zod schemas)
  state/        # Shared Jotai atoms, TanStack Query hooks, storage adapters (web + native)
```

Desktop shell: `apps/electron`, whose windows load the hosted web app. It keeps
the `Kompose` app identity (`com.nathancolosimo.kompose`); development runs use a
separate `Kompose Dev` profile.

---

## 6. Recent Implementation Updates

### 6.1 Google Calendar Integration
- **Client**: Implemented a **Google Calendar Client** using the **Effect** library (`packages/google-cal`).
  - Uses `Effect.gen` for async control flow.
  - Uses `@effect/schema` for strict runtime validation and typing of Google API responses.
  - Supports: `listCalendars`, `getCalendar`, `createCalendar`, `updateCalendar`, `deleteCalendar`, `listEvents`, `getEvent`, `createEvent`, `updateEvent`, `deleteEvent`.
  - **Schemas**: Defined strict `Calendar` and `Event` schemas matching Google's API but with cleaner types (e.g., `DateTimeUtc` for dates).
  - **Output Format**: Handlers return **Encoded** data (strings for dates) to ensure compatibility with JSON-based RPC transport, while internal logic uses strict typing.

### 6.2 oRPC Integration
- **Contract-First**: Defined strict API contracts in `packages/api/src/routers/google-cal/contract.ts`.
  - Uses `oc` (oRPC Contract) builder.
  - Inputs and outputs are validated using `Schema.standardSchemaV1` wrapped around Effect schemas.
- **Router Implementation**:
  - `packages/api/src/routers/google-cal/router.ts` implements the contract.
  - **Middleware**: Implemented `checkGoogleAccountIsLinked` helper (inside handlers) to securely fetch the user's Google Access Token from the database using the session's `userId`.
  - **Handler Logic**:
    1.  Verifies Google account linking via DB.
    2.  Builds the Google Calendar client for the user's access token (`makeGoogleCalendarService`).
    3.  Constructs an Effect program that calls it.
    4.  Runs the effect and returns the result.
  - **Error Handling**: Each procedure's contract declares the errors a client can get. The handler maps failures such as `LinkedAccountError` and `GoogleApiError` to them; anything else becomes a generic 500.

### 6.3 UI & Layout Implementation
- **shadcn/ui Sidebar**: Integrated the new `shadcn/ui` sidebar components (`Sidebar`, `SidebarContent`, etc.).
- **Dashboard Layout**:
  - Created `apps/web/src/app/dashboard/layout.tsx` to manage persistent layout.
  - **Left Sidebar (`AppSidebar`)**:
    - Contains "Inbox" and task lists.
    - Cleaned up navigation: removed command palette, team switcher, and unreads toggle.
    - Connected to `better-auth` client to display real logged-in user data.
    - Implemented logout functionality.
  - **Right Sidebar (`SidebarRight`)**:
    - Contains the calendar date picker and simplified calendar list.
    - Made collapsible (`offcanvas` mode) with a resize rail.
    - Fixed calendar date picker styling and functionality.
- **Settings Page**: Added a placeholder settings page at `/dashboard/settings` linked from the user profile dropdown.

### 6.4 Migration to Zod & drizzle-zod
- **Strategy Shift**: Migrated core data models (Tasks, etc.) from Effect Schema to **Zod**.
- **Schema Inference**:
  - Using `drizzle-zod` to automatically generate Zod schemas (`Insert`, `Select`, `Update`) directly from Drizzle table definitions.
  - This ensures the validation logic is always in sync with the database schema.
- **Frontend Validation**:
  - Refactored forms (e.g., Create Task) to use **React Hook Form** with `zodResolver`.
  - Validation uses the same inferred Zod schemas from the backend package, ensuring end-to-end type safety.

### 6.5 Calendar Week View & Drag-and-Drop
- **Library**: Implemented drag-and-drop using `@dnd-kit/core` and `@dnd-kit/utilities`.
- **Week View Components** (`apps/web/src/components/calendar/`):
  - **`week-view.tsx`**: Main calendar grid displaying 7 days with all 24 hours.
    - Fixed 7-day view (no horizontal scroll); vertical scroll only.
    - Scrollable time grid with fixed day headers.
    - Auto-scrolls to 8am on mount.
    - Groups and renders scheduled tasks by day.
  - **`time-grid.tsx`**: Core grid components:
    - `TimeSlot`: Droppable 15-minute slots (20px height each).
    - `DayColumn`: Vertical column for a single day containing all time slots.
    - `TimeGutter`: Left column showing hour labels (80px per hour).
    - `DayHeader`: Header cell showing day name and date number.
    - `parseSlotId`: Parses slot IDs to extract date/time in local timezone.
  - **`calendar-event.tsx`**: Draggable scheduled task blocks positioned absolutely within day columns.
  - **`dnd-context.tsx`**: DnD context provider wrapping sidebar and calendar.
    - Handles drag start/end events.
    - Optimistic updates via TanStack Query mutations.
    - Default task duration: 30 minutes.
- **Sidebar Task Item** (`apps/web/src/components/sidebar/task-item.tsx`):
  - Tasks in the left sidebar are draggable onto the calendar.
  - Shows "Scheduled" indicator for tasks with start times.
  - Original item hidden during drag (DragOverlay shows preview).
- **Dashboard Page** (`apps/web/src/app/dashboard/page.tsx`):
  - Fixed header with week navigation (prev/next/today buttons) and date picker.
  - Uses absolute positioning to ensure headers stay locked while time grid scrolls.
- **State Management**:
  - `currentDateAtom`: Currently selected date (Jotai atom).
  - `weekStartAtom`, `weekEndAtom`, `weekDaysAtom`: Derived atoms for week boundaries.
- **UUIDv7 Migration**:
  - Task IDs now use UUIDv7 for time-ordered indexing benefits.
  - Generated in backend (`packages/api/src/routers/task/client.ts`) using `uuidv7` package.
  - Drizzle schema updated to not auto-generate UUIDs.
  - API contracts validate with `z.uuidv7()`.

### 6.6 Calendar Event Fetch Window & Client-Side Caching
- **Month fetch windows**: Google events are fetched one calendar month per query, for every month the visible days ±7 touch (`eventWindowsAtom`). Every view within a month shares its query, and paging into the next month finds it already loaded.
- **Stable query keys**: TanStack Query keys include the month anchor so intra-month navigation reuses cache; crossing into a new month triggers a single refresh.
- **Simplified layout**: Horizontal buffering/snap removed; week view uses a stable 7-day slice derived from `currentDate`.
- Note: This is the *client-side* TanStack Query cache. For the *server-side* Redis cache, see section 6.10.

### 6.7 Data & Color Updates (Google Calendar)
- **Jotai data layer**: Accounts, calendars, and events now load via atoms (`googleAccountsAtom`, per-account `googleCalendarsAtomFamily`, per-window `googleCalendarEventsForWindowAtom`, and a flattening selector) instead of inline `useQuery/useQueries`.
- **Minimal shapes**: Calendars carry `accountId` alongside the Google calendar, events carry `{ accountId, calendarId, event }`; no custom wrapper types beyond these tags.
- **Palette normalization**: Added pastel normalization for Google colors via `normalizedGoogleColorsAtomFamily`; dropdown and event components render softened background colors while keeping IDs unchanged.

### 6.8 Task Date/Time Schema Refactor
- **Problem**: `startTime` previously stored both date AND time as a timestamp, making `startDate` redundant when scheduling.
- **Solution**: Split into separate fields:
  - `startDate: date("start_date")` — calendar date for inbox visibility or calendar display
  - `startTime: time("start_time")` — time of day only (HH:mm:ss format, no `mode` option in Drizzle)
- **Display Logic**:
  - No fields: task in default inbox
  - `startDate` only: task visible in inbox on that date, not on calendar
  - Both fields: task scheduled on calendar at that date+time
- **API Codecs**: Added `plainTimeCodec` for `Temporal.PlainTime` ↔ `HH:mm:ss` conversion in all contracts (select, insert, update).
- **Frontend Updates**:
  - TaskEvent, TaskItem: Only render when BOTH `startDate` AND `startTime` exist
  - DaysView: Filter tasks to require both fields; grouping uses `startDate` directly
  - TaskEditPopover: Separate date picker (startDate) and time picker (startTime)
  - DnD handlers: Return `{ startDate: PlainDate, startTime: PlainTime }` on move/resize
  - DnD context: Unschedule clears both fields; preview resize combines both for ZonedDateTime
- **Optimistic Updates**: Updated TanStack Query mutations to use `onSuccess` that directly updates cache with server response instead of `onSettled` → `invalidateQueries`, eliminating flicker on drop.
- **Drizzle Gotcha**: `time()` column type does not accept `mode` option (unlike `timestamp` and `date`); defaults to string representation.

### 6.9 Effect-TS Service Architecture
- **Pattern**: All backend services use `Effect.Service` with `accessors: true` and `Effect.fn("Service.method")` for automatic OTel tracing spans.
- **Errors**: Each domain uses `Schema.TaggedError` for typed, compile-time-checked error channels. Callers handle errors with `Effect.catchTags`.
- **Layer composition**: All service layers are merged into `AppLayer` (`packages/api/src/runtime.ts`) and built once by a `ManagedRuntime`. oRPC handlers are Effect generators (`@orpc/effect`) that get services from that runtime through the request context. A handler can only fail with the errors its contract declares (see `services.md`, "Client errors").
- **Services implemented**: `TaskService`, `TagService`, `GoogleCalendarCacheService`, `WebhookService`, `GoogleCalendarWebhookService`, `WebhookRepositoryService`.
- See [`services.md`](./services.md) for full method/error tables.

### 6.10 Redis Caching Layer (Google Calendar)
- **Service**: `GoogleCalendarCacheService` — an `Effect.Service` in `packages/api/src/routers/google-cal/cache.ts`.
- **Cached resources**: Calendar list, single calendar, colors, event lists, single events (all 24h TTL).
- **Invalidation**: Dual strategy — Google webhooks trigger broad invalidation (unknown which resource changed); local mutations use targeted invalidation (specific keys only).
- **Error handling**: Cache errors are always caught, logged as `CACHE_ERROR` (visible in OTel), and swallowed. Cache failures degrade to API fetches, never fail requests.
- **User-scoped keys**: cache keys start with the user ID and are written only after that user's ownership-checked token fetch, so reads check the cache first and fetch a token only on a miss.
- See [`caching.md`](./caching.md) for full details.

### 6.11 Google Calendar Webhooks
- **Architecture**: Three Effect services handle push notifications:
  - `WebhookService` (orchestrator) → `GoogleCalendarWebhookService` (Google-specific watch logic) → `WebhookRepositoryService` (database layer).
- **Watch types**: Calendar list watch (detects added/removed calendars) and per-calendar event watches (detects event changes).
- **Notification flow**: Google POST → `/api/webhooks/google-calendar` → check headers/token and reply 200 → in `after()`: `WebhookService.handleGoogleNotification` → find subscription → invalidate cache → publish SSE event to user.
- **Refresh**: on SSE connect, `WebhookService.renewDueWatches` calls Google only for accounts whose stored watches are missing or close to expiry. After a calendar-list webhook notification, `WebhookService.refreshAccount` matches that account's watches to its calendar list.
- See [`services.md`](./services.md) § Webhook Services for full details.

### 6.12 SSE Realtime Sync
- **Endpoint**: `sync.events` returns an `AsyncGenerator<SyncEvent>` (Server-Sent Events).
- **Mechanism**: Redis pub/sub — each user has a channel `user:{userId}`. Mutations across routers call `publishToUser` (best effort, never fails) to push typed events.
- **Event types**: `google-calendar` (calendar data changed), `tasks` (task data changed), `reconnect` (server requests reconnect), `keepalive` (heartbeat ping).
- **Connection lifecycle**: Auto-closes after 11 minutes with a `reconnect` event to prevent stale connections.
- **Keepalive**: Server sends `keepalive` events every 10 seconds. Client resets an inactivity timer (30s) on every event; if the timer fires (no events received), the connection is assumed dead and force-closed to trigger a reconnect.
- **On connect**: Fire-and-forgets each plugin's connect work: `WebhookService.renewDueWatches` to keep Google push notifications active, and `WhoopService.syncRecent`.

### 6.13 Rate Limiting
- **Implementation**: Redis-backed via `@orpc/ratelimit` with Lua script evaluation (`EVAL`) on the shared `@kompose/redis` (ioredis) connection.
- **Limiters**:
  - Global: 200 req/60s per user — applied to all authenticated endpoints.
  - Maps: 20 req/60s per user — stacked on top of global for Google Places search (per-request cost).

### 6.14 Tag System
- **Service**: `TagService` — same `Effect.Service` pattern as `TaskService`.
- **Operations**: `list`, `create`, `update`, `delete`.
- **Schema**: Tags have `name` + `icon` (emoji). Unique constraint on `(userId, name)` — `TagConflictError` on duplicates.
- **Integration**: Tasks reference tags via a many-to-many join. Task queries include tags.

### 6.15 Shared State Package
- **Package**: `packages/state/` — shared Jotai atoms, TanStack Query hooks, and storage adapters used by both web and native apps.
- **Contents**: Google account/calendar/event atoms, task/tag query hooks, optimistic mutation hooks, visible calendar selection, collision detection utils, Temporal date helpers.
- **Storage adapters**: `createPersistedAtom` with platform-specific adapters (web `localStorage`, native `SecureStore`).
- **Provider**: `StateProvider` gates on authenticated session and hydrates shared state.
- **Session ownership**: Dashboard/web and native root layout now use the shared session query as the single source of truth for auth gating instead of each surface issuing its own first-load `getSession()` call.
- **Query model**: Both web dashboard and native calendar now read directly from the existing granular query keys for accounts, profiles, calendars, events, tasks, and tags.
- **Web auth gate**: The dashboard keeps auth ownership client-side, but now mounts the normal dashboard layout while the shared session query validates instead of returning a blank screen during that check.
- See [`state.md`](./state.md) for full contents.

### 6.16 OpenTelemetry
- **Server-side only**: No client-side OTel SDK in web or native. Network latency is measured via `x-request-start` header (injected by both clients, read on server).
- **Stack**: `TracerProvider` + `ORPCInstrumentation` + Effect `Tracer.layerGlobal` → all spans flow through a single `TracerProvider` → `ExportSpanProcessor` (batching) → `OTLPTraceExporter` → Axiom (prod) or Jaeger (local).
- **Key config**: no resource detectors (no noisy resource attributes), `NEXT_OTEL_FETCH_DISABLED=1` (disables Next.js fetch auto-instrumentation), `ExportSpanProcessor` strips `next.span_name`/`next.span_type` and flushes at request end on Vercel.
- **Instrumentation hook**: `apps/web/src/instrumentation.ts` ensures the provider is registered before Next.js creates root request spans.
- See [`otel.md`](./otel.md) for full details.

### 6.17 Production and desktop builds

Web and native builds keep their package-level Turbo tasks. Electron bundles
only its main process and preload through `electron-vite`; the UI is the hosted
web app. Packaging and signing run through `electron-builder`. See
[`electron-port.md`](./electron-port.md) for commands and auth configuration.

### 6.18 Desktop command bar

The shared command bar runs in a lazily created Electron popup. Main owns global
shortcuts, window sizing, focus restoration, and settings persistence. See
[`command-bar.md`](./command-bar.md) for keyboard behavior.

### 6.20 WHOOP Integration
- **OAuth**: WHOOP linked via Better Auth `genericOAuth` plugin with `read:profile`, `read:sleep`, `read:workout`, `read:recovery`, `read:cycles`, `offline` scopes. Limited to one account per user.
- **API client**: `packages/whoop/` — typed Zod-validated client wrapping WHOOP Developer API v1/v2 endpoints (profile, cycles, recoveries, sleeps, workouts).
- **Backend service**: `WhoopService` in `packages/api/src/routers/whoop/` — fetches raw data for a date range, groups it by day, and stores it in the `day_metric` and `activity` tables.
- **oRPC endpoints**: none of its own; the apps read the stored rows with `days.list`.
- **Settings page**: WHOOP is one of the plugin sections (`plugin-connections-settings.tsx`); its name and email are stored on the connection. See [`plugins.md`](./plugins.md#profiles).
- **Calendar week view** (web):
  - **Day header badges**: Recovery score (color-coded dot: green 67-100, yellow 34-66, red 0-33), strain score, and sleep performance percentage shown as compact badges below the date.
  - **Sleep background band**: Sleep blocks rendered as translucent indigo bands behind all events, clamped to the column's day boundaries. All visible sleep blocks are checked per column so overnight sleep (e.g. 11pm-7am) renders on both the evening and morning day columns. Does not participate in collision layout.
  - **Workout event blocks**: Workouts rendered as timed event blocks with teal WHOOP styling (sport name, time range, strain score). Participates in collision layout alongside Google events and tasks.
  - **Cross-day event rendering**: Events spanning midnight (Google events, tasks, WHOOP sleep) are split into per-day segments clamped to midnight boundaries. Each segment renders independently in its column with correct positioning and collision layout.
- **State layer**: `atoms/day-data.ts` reads every plugin's day data with one month-anchored query (±7 days of padding) and derives the per-day metrics, sleeps, and workouts that `DaysView` hands to `DayHeader`, `SleepBand`, and `WorkoutEvent`. See [`state.md`](./state.md).
