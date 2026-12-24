# MCP Server

Lets the user's own AI agents (ChatGPT, Claude, any MCP client) search and manage their Kompose tasks. The agent connects to `https://kompose.dev/api/mcp`, signs the user in with OAuth, and gets eleven tools.

## How it works

1. The user adds `https://kompose.dev/api/mcp` as a custom connector in their AI app. Settings shows the URL under **AI Agents** on web and native.
2. The agent calls `/api/mcp`, gets a `401` whose `WWW-Authenticate` header points at `/.well-known/oauth-protected-resource/api/mcp`, and discovers Better Auth as the authorization server.
3. The agent identifies itself with a Client ID Metadata Document (CIMD): its `client_id` is an HTTPS URL to its own metadata, so no registration step is needed.
4. The user signs in at `/login` if needed, then approves the agent at `/oauth/consent`.
5. The agent exchanges the code for a 15-minute JWT access token and a refresh token, both bound to the `/api/mcp` resource with the `tasks` scope.
6. Each MCP request is a stateless `POST`. The route verifies the JWT, checks the user's consent for that agent still exists, and runs the tool.

## Auth

Configured in `packages/auth/src/index.ts`; constants in `packages/auth/src/mcp.ts`.

- `jwt()` signs access tokens and serves `/api/auth/jwks`.
- `mcp()` from `@better-auth/mcp` is the OAuth 2.1 provider (built on `@better-auth/oauth-provider`; don't also register `oauthProvider()`). It binds tokens to `MCP_RESOURCE` and serves RFC 9728 metadata.
- `cimd()` from `@better-auth/cimd` resolves CIMD clients with `metadataProfile: "mcp-2026-07-28"`. Its `@better-auth/cimd/node` transport pins DNS and refuses redirects; it works on Bun.
- Dynamic client registration is off. Turn on `allowDynamicClientRegistration` only if a client that matters can't connect without it.
- One scope, `tasks`, covers reading and writing tasks and reading tags.
- Refresh tokens: Better Auth only issues one when the request includes `offline_access`. `mcp()` keeps that scope out of the protected resource metadata and the `401` challenge (SEP-2207), but it is listed in the authorization server metadata, and MCP clients append it from there (the TypeScript SDK's `determineScope` and Claude Code both do). Keep `offline_access` in the `scopes` list, or agents will have to reconnect every 15 minutes.
- `session.storeSessionInDatabase: true`: the OAuth provider links grants to session rows, so sessions are written to Postgres as well as Redis. Sessions created before this change exist only in Redis; the provider treats those users as signed out and sends them to `/login`, which shows the sign-in form during an OAuth flow (a `sig` query param) even when the app sees a session.
- `disabledPaths: ["/token"]` turns off `jwt()`'s session-to-JWT endpoint, which nothing uses.
- `jwt({ disableSettingJwtHeader: true })` stops `jwt()` from signing a session JWT into a `set-auth-jwt` header on every `/get-session` response, which nothing reads. It doesn't change access-token signing or `/api/auth/jwks`.

### Discovery routes

RFC 8414 and RFC 9728 put metadata at the site root, outside `/api/auth`. `apps/web/src/app/.well-known/[...path]/route.ts` forwards every `/.well-known/*` request to `auth.handler`, which serves:

- `/.well-known/oauth-protected-resource/api/mcp`
- `/.well-known/oauth-authorization-server/api/auth`

OpenID discovery stays at `/api/auth/.well-known/openid-configuration`, which MCP clients don't need.

### Consent page

`apps/web/src/app/(site)/(app)/oauth/consent/page.tsx` verifies the signed query with `verifyOAuthQueryParams` on the server, loads the client's public name and logo, and lists what each scope allows. Under the name it shows the host of the `client_id` URL (`clientHost` in `packages/auth/src/mcp.ts`, also used by Settings → AI Agents when an app has no name), not the self-declared `client_uri`: since Better Auth 1.7.27, CIMD allows `client_uri` on any domain (draft-03 §4.4), so it could claim to be another app. Allow and Cancel call `authClient.oauth2.consent`; `oauthProviderClient()` in the web auth client attaches the signed query.

### Revoking

JWT access tokens can't be revoked, so `/api/mcp` looks up the user's `oauth_consent` row for the token's client (`sub` + `azp`) on every request. **Settings → AI Agents** (`agents.list` / `agents.revoke` in `packages/api/src/routers/agents/`) deletes the consent and the client's refresh and access tokens in one transaction, so the agent's next request gets `401` and it can't refresh.

## Tools

`packages/api/src/mcp/tools.ts` exposes the app's own procedures as tools: `tool(procedure, meta)` copies a procedure from `taskRouter` / `tagRouter` and adds `mcp.tool()` meta (name, description, annotations). `McpRegistrar` from `@orpc/mcp` registers them on each request's `McpServer`. Inputs, outputs, validation, recurrence handling, realtime sync events, and rate limits are the apps' own; there are no MCP-specific schemas. `/api/mcp` puts the token's user in the context, so the procedures' `requireAuth` works unchanged.

The tools are `search_tasks` (`tasks.list`), `get_task`, `create_task`, `update_task`, `delete_task`, `reorder_subtasks`, `list_tags`, and for tasks split into scheduled blocks ([task-blocks.md](./task-blocks.md)) `split_task`, `add_task_block`, `update_task_block` and `delete_task_block`.

- `search_tasks`' description tells agents to set `params.limit`, since the procedure returns every match without one.
- `create_task` creates a whole series when given a `recurrence`, and returns every created occurrence.
- `update_task` and `delete_task` take `scope` (`this` or `following`) for recurring tasks. `delete_task` and `delete_task_block` are marked destructive so clients confirm first.
- The block tools' descriptions tell agents never to count elapsed time as worked, and to ask the user before setting `block.done` with `update_task_block`.

Agents get the same task shape as the apps, with each date as ISO text. Array results reach 2025-era clients as `{ "result": [...] }` (the SDK's SEP-2106 wrap). Format hints that the shared schemas don't carry (time format, all-day tasks, default duration) live in the tool descriptions. The full schemas make `tools/list` about 83 KB, most of it the task output schema each tool repeats.

## Task filters

`tasks.list` accepts `params` with `query`, `status`, `startDateMin/Max`, `dueDateMin/Max`, `completedAtMin/Max`, `tagIds`, and `limit`. The completion bounds are instants with an offset, so an agent asks for a local week with the user's midnights; they are read as `Instant`s, and `task.completed_at` holds UTC without an offset. `TaskService.listTasks` passes them to one Drizzle relational query (`db.query.taskTable.findMany`), which loads tags and blocks through the relations in `packages/db/src/schema/relations.ts` (`with: taskRelations`) and applies `limit` per task, so tasks with several tags still count once. Unset params become `EmptyFilter`; relational queries reject `undefined`. The apps still call `tasks.list()` with no params.

## Transport

`packages/api/src/mcp/handler.ts` uses `createMcpHandler` from the MCP TypeScript SDK v2 (`@modelcontextprotocol/server`). It serves the stateless 2026-07-28 protocol and, through the SDK's default `legacy: "stateless"`, 2025-era clients too. `GET` and `DELETE` return `405`.

## Local testing

Discovery and the flow need `NEXT_PUBLIC_WEB_URL` to match the URL the agent uses. Over plain HTTP, the resource must be on `localhost`. To exercise the whole flow without a real agent, create an `oauth_client` row (public, `token_endpoint_auth_method = 'none'`) linked to the resource in `oauth_client_resource`, then run authorize → consent → token with PKCE.
