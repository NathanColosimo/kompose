# Kompose

Kompose is a calendar and task manager with web, iOS, and desktop (macOS, Windows, and Linux) clients.

## Stack

- **TypeScript**
- **TanStack Start** - Full-stack React framework on Vite and Nitro
- **React Native** - Build mobile apps using React
- **Expo** - Tools for React Native development
- **Tailwind CSS** - Utility classes
- **shadcn/ui** - Reusable UI components
- **oRPC** - End-to-end type-safe APIs
- **Drizzle** - TypeScript-first ORM
- **PostgreSQL** - Database engine
- **Authentication** - Better Auth
- **Electron** - Build native desktop applications
- **Turborepo** - Monorepo build system

Bun manages dependencies and scripts; the API runs on Node 26 on Vercel.
Redis access uses ioredis through `@kompose/redis`.

## Getting Started

The task parser's model weights are in Git LFS. Install it before cloning,
or run `git lfs pull` afterwards:

```bash
brew install git-lfs && git lfs install
```

Install dependencies:

```bash
bun install
```

Install `portless` globally so the web app can run at
`https://local.kompose.dev` during development:

```bash
npm install -g portless
```

Start the Portless HTTPS proxy once. The web package registers
`local.kompose.dev` when its dev task starts:

```bash
bun run portless:proxy
```

## Database setup

This project uses PostgreSQL with Drizzle ORM.

1. Make sure you have a PostgreSQL database set up.
2. Update your `apps/web/.env` file with your PostgreSQL connection details.
   A nonempty `DATABASE_URL` exported in your shell takes precedence.
   Unset it to use the file, and verify the target database before pushing.

3. Apply the schema to your database:

```bash
bun run db:push
```

## Running locally

The web app checks its [required settings](./packages/env/src/index.ts) at
startup. In `apps/web/.env.local`, set
`NEXT_PUBLIC_WEB_URL=https://local.kompose.dev` and fill in any missing values.

For Google OAuth, register these URLs in Google Cloud.

- Authorized JavaScript origin: `https://local.kompose.dev`
- Authorized redirect URI: `https://local.kompose.dev/api/auth/callback/google`

If you plan to run Metro, first set `EXPO_PUBLIC_SERVER_URL` for your
simulator or device as shown in the [iOS setup guide](./documents/mobile.md#running-locally).

- **Web** — Run `bun run dev:web` to start the web app, API, and Drizzle Studio.
- **All apps** — Run `bun run dev` instead to include Electron and Metro.

Open [https://local.kompose.dev](https://local.kompose.dev) in your browser.

For iOS, use separate terminals for the remaining steps in the guide.
Reuse the running proxy and web server. If Metro is already running with
the correct native URL, go straight to building the Expo development client.

## Project Structure

```
kompose/
├── apps/
│   ├── native/        # iOS application (React Native, Expo)
│   ├── electron/      # Desktop shell (Electron)
│   └── web/           # Web application and API (TanStack Start)
├── packages/
│   ├── api/           # API layer and business logic
│   ├── auth/          # Authentication configuration and logic
│   ├── config/        # Shared TypeScript config
│   ├── cronometer/    # Cronometer client
│   ├── db/            # Database schema and queries
│   ├── desktop/       # The desktop shell's preload bridge
│   ├── env/           # Environment validation
│   ├── google-cal/    # Google Calendar client
│   ├── plugins/       # The list of plugins a user can connect
│   ├── redis/         # The shared Redis connection
│   ├── state/         # Shared client state and data hooks
│   ├── task-parser/   # The on-device model that reads a typed task
│   └── whoop/         # WHOOP client
└── documents/         # A design note per feature
```

## Available Scripts

- `bun run dev`: Start all applications in development mode
- `bun run dev:web`: Start the web app and database studio
- `bun run dev:native`: Start Expo Metro without clearing its cache
- `bun run portless:proxy`: Start the local HTTPS proxy used by `local.kompose.dev`
- `bun sandbox up`: Build this checkout and serve it with its own database ([documents/sandbox.md](./documents/sandbox.md))
- `bun sandbox dev`: The same, from source with hot reload
- `bun run test`: Run the tests ([documents/testing.md](./documents/testing.md))
- `bun run build`: Build all applications
- `bun run type-check`: Check TypeScript across all apps and packages
- `bun run fix`: Format and lint the repository with Biome
- `bun run db:push`: Push schema changes to database
- `bun run db:studio`: Open database studio UI
- `bun run dev:desktop`: Start the Electron desktop app
- `bun run build:desktop`: Build the Electron main process and preload
- `bun run package:desktop`: Package an unsigned local desktop app

## Releases

See [documents/ci-cd.md](./documents/ci-cd.md) for web, iOS, and desktop releases.
