# Basic Example

This app uses `@mcansh/react-router-fastify` with React Router framework mode
and a custom Fastify server.

From the repository root:

```sh
pnpm install
pnpm run build:packages
pnpm --dir examples/basic dev
```

The `dev` script runs `react-router dev`. The adapter's Vite plugin loads
`server.ts`, mounts the Fastify app, and lets Fastify handle application
requests after Vite's own development middleware.

The server and routes import `requestInfoContext` from `app/request-info.ts`.
`getLoadContext` sets that context from Fastify request data, and root route
middleware updates the same value before the route loader reads it.

For production, Vite builds `server.ts` and the React Router routes together.
Run these commands from the repository root to start the compiled server.

```sh
pnpm run example:build
pnpm run example:start
```

## Prerendering

`server.ts` re-exports the React Router build so React Router can prerender
`/prerender` without starting Fastify. The root middleware skips its update
when `requestInfoContext` is null. The home route requires a live request.

In production, `staticOptions.redirect` redirects `/prerender` to
`/prerender/` so Fastify serves `build/client/prerender/index.html`.

## Routes

- `/` - React Router route with loader data from `getLoadContext` and middleware
- `/about` - second React Router route
- `/prerender` - page generated at build time
- `/api/health` - plain Fastify API route registered before the catch-all

`pnpm run test:example` from the repository root builds the adapter and the
app, then runs integration tests against the production server and the Vite
dev server.
