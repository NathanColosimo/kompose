# Kompose

Kompose is a calendar and task manager with web, iOS, and macOS clients.

## Stack

- **TypeScript**
- **Next.js** - Full-stack React framework
- **React Native** - Build mobile apps using React
- **Expo** - Tools for React Native development
- **Tailwind CSS** - Utility classes
- **shadcn/ui** - Reusable UI components
- **oRPC** - End-to-end type-safe APIs with OpenAPI integration
- **Drizzle** - TypeScript-first ORM
- **PostgreSQL** - Database engine
- **Authentication** - Better Auth
- **Electron** - Build native desktop applications
- **Turborepo** - Monorepo build system

Bun manages dependencies and scripts; the Next.js API runs on Node 26 on Vercel.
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

3. Apply the schema to your database:

```bash
bun run db:push
```

Start everything:

```bash
bun run dev
```

For Google OAuth, set `NEXT_PUBLIC_WEB_URL=https://local.kompose.dev` in `apps/web/.env.local`, then add these entries in Google Cloud:

- Authorized JavaScript origin: `https://local.kompose.dev`
- Authorized redirect URI: `https://local.kompose.dev/api/auth/callback/google`

Open [https://local.kompose.dev](https://local.kompose.dev) in your browser to see your fullstack application.
The native app uses an Expo development client rather than Expo Go. Build and
install it with `bun run --cwd apps/native ios`, then start Metro with
`bun run dev:native`.

## Project Structure

```
kompose/
├── apps/
│   ├── native/        # iOS application (React Native, Expo)
│   ├── electron/      # Desktop shell (Electron)
│   └── web/           # Web application and API (Next.js)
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
