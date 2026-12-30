# react-router-fastify

A Fastify adapter for React Router v8 framework mode, plus a Vite plugin so `react-router dev` runs through your Fastify server.

## Features

- Adapts Fastify requests and replies to React Router's Web Fetch request/response runtime
- Registers React Router as a Fastify catch-all route while preserving your own Fastify routes
- Loads `virtual:react-router/server-build` during development
- Serves `build/client` with `@fastify/static` in production
- Provides a Vite plugin that mounts your Fastify app during `react-router dev`

## Installation

```sh
npm i @mcansh/react-router-fastify fastify react-router @react-router/node
npm i -D @react-router/dev vite
```

React Router v8 currently requires Node `>=22.22.0`.

## Usage

Create a server module that exports a factory. The factory receives the Vite dev server in development and `undefined` in production.

```ts
// server.ts
import { pathToFileURL } from "node:url"

import { fastifyReactRouter } from "@mcansh/react-router-fastify"
import { fastify } from "fastify"
import type { ViteDevServer } from "vite"

// React Router imports the compiled entry directly during prerendering.
export * from "virtual:react-router/server-build"

export async function createServer(vite?: ViteDevServer) {
  let app = fastify()

  app.get("/api/health", async () => ({ ok: true }))

  await app.register(fastifyReactRouter, {
    devServer: vite,
    build: () => import("virtual:react-router/server-build"),
  })

  return app
}

let isMain = import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  let app = await createServer()
  await app.listen({ port: 3000, host: "0.0.0.0" })
}
```

Use `server.ts` as the SSR entry so Vite builds Fastify and the routes together.
The development plugin loads the same file by default during `react-router dev`.

```ts
// vite.config.ts
import { fastifyReactRouterDev } from "@mcansh/react-router-fastify/vite"
import { reactRouter } from "@react-router/dev/vite"
import { defineConfig } from "vite"

export default defineConfig({
  environments: {
    ssr: {
      build: {
        rollupOptions: { input: "./server.ts" },
      },
    },
  },
  plugins: [
    reactRouter(),
    fastifyReactRouterDev({ externalizeServerEntryImports: false }),
  ],
})
```

Set `externalizeServerEntryImports` to `false` so Vite can bundle shared modules.
The plugin still externalizes them by default for apps that run Fastify separately.

Add the scripts to `package.json`.

```json
{
  "scripts": {
    "dev": "react-router dev",
    "build": "react-router build",
    "start": "NODE_ENV=production node ./build/server/index.js"
  }
}
```

## Example

A runnable example lives in `examples/basic`:

```sh
pnpm install
pnpm run build:packages
pnpm run example:dev
```

The example includes a Fastify API route at `/api/health`, `getLoadContext`
that seeds React Router context, root route middleware that updates that same
context, and a `vite.config.ts` that uses `fastifyReactRouterDev` with the
standard `react-router dev` command.

## Shared Context

React Router looks up context values by token identity. Define each token once
and import it with relative paths. With the SSR entry above, Vite shares the
same module between Fastify, middleware, and loaders.

Create the context token in your app:

```ts
// app/request-info.ts
import { createContext } from "react-router"

export interface RequestInfo {
  requestId: string
  userAgent: string
}

export let requestInfoContext = createContext<RequestInfo>()
```

Seed it from `getLoadContext`:

```ts
import { fastifyReactRouter } from "@mcansh/react-router-fastify"
import { RouterContextProvider } from "react-router"

// server.ts
import { requestInfoContext } from "./app/request-info.ts"

app.register(fastifyReactRouter, {
  devServer: vite,
  build: () => import("virtual:react-router/server-build"),
  getLoadContext(request) {
    let context = new RouterContextProvider()
    context.set(requestInfoContext, {
      requestId: request.id,
      userAgent: request.headers["user-agent"] ?? "unknown",
    })
    return context
  },
})
```

Read or update the same context from React Router middleware and route modules:

```ts
import type { MiddlewareFunction } from "react-router"

// app/root.tsx
import { requestInfoContext } from "./request-info.ts"

export const middleware: MiddlewareFunction[] = [
  async ({ context }, next) => {
    let requestInfo = context.get(requestInfoContext)
    context.set(requestInfoContext, requestInfo)
    return next()
  },
]
```

```ts
import type { LoaderFunctionArgs } from "react-router"

// app/routes/home.tsx
import { requestInfoContext } from "../request-info.ts"

export async function loader({ context }: LoaderFunctionArgs) {
  return {
    requestInfo: context.get(requestInfoContext),
  }
}
```

## Prerendering

React Router imports `build/server/index.js` directly to prerender routes.
The re-export in `server.ts` exposes the React Router build alongside `createServer`.

Prerendering skips Fastify's `getLoadContext`. Check the loaders and middleware
on every matched route, including the root. If they require Fastify request
data, render those pages at request time or move that logic to routes you
exclude from prerendering.

For a page such as `/prerender`, React Router writes
`build/client/prerender/index.html`. Pass `staticOptions: { redirect: true }`
to `fastifyReactRouter` to redirect directory requests to the trailing-slash
URL where Fastify serves the generated HTML.

## Production

Start the compiled Fastify entry from the project root. Deploy the entire
`build` directory and your production dependencies. Fastify serves the static
files in `build/client`.

```sh
react-router build
NODE_ENV=production node ./build/server/index.js
```

The `build` callback loads the React Router build directly so the adapter
doesn't need to import the Fastify entry again.

If you run Fastify separately and use React Router's default SSR entry, you
can still set the paths to the React Router build and client files directly.

```ts
await app.register(fastifyReactRouter, {
  serverBuildPath: "dist/server.js",
  clientBuildDirectory: "dist/client",
})
```

To get stack traces that point at your original source files, build the server
with source maps and pass `sourceMapSupport: true`. This turns on Node's
built-in source map support before the server build is loaded:

```sh
react-router build --sourcemapServer
```

```ts
await app.register(fastifyReactRouter, {
  build: () => import("virtual:react-router/server-build"),
  sourceMapSupport: true,
})
```

This only applies to modules loaded after the plugin is registered, so it has
no effect on a server build you import yourself and pass as `build`. If you
already run Node with `--enable-source-maps`, you don't need this option.

## API

`fastifyReactRouter` options:

- `devServer` - Vite dev server, provided by `fastifyReactRouterDev` during development
- `basePath` - URL base path for static files and the catch-all route, default `/`
- `serverBuildPath` - production server build module, default `build/server/index.js`
- `clientBuildDirectory` - production client asset directory, default `build/client`
- `mode` - value passed to React Router's request handler, default `process.env.NODE_ENV`
- `getLoadContext` - returns a `RouterContextProvider` for each request
- `build` - production-only React Router server build or build loader override
- `staticOptions` - options forwarded to `@fastify/static`
- `assetCacheControl` - cache-control string for files inside `<clientBuildDirectory>/assets`. Names that only share that prefix, such as `assets-manifest`, use `fileCacheControl`. A missing file under that URL still falls through to React Router.
- `fileCacheControl` - cache-control string for other files in `clientBuildDirectory`
- `routeOptions` - Fastify route options for the catch-all route
- `sourceMapSupport` - enable Node's built-in source map support before the production server build is loaded, default `false`

When `devServer` is provided, `fastifyReactRouter` always uses Vite's
`virtual:react-router/server-build` module. This keeps development requests
hot-reloaded even if a production `build` override is configured.

`fastifyReactRouterDev` options:

- `entry` - server module loaded by Vite, default `./server.ts`
- `exportName` - named server factory export, default `createServer`
- `externalizeServerEntryImports` (deprecated) - defaults to `true` for existing servers.
  This keeps relative and `#` imports from the server entry outside the SSR bundle.
  Pass an array to select specific imports. For [bundled servers](#usage), set it to `false`.

## Lower-level Handler

You can wire the route yourself with `createRequestHandler`:

```ts
import { createRequestHandler } from "@mcansh/react-router-fastify"

app.all(
  "*",
  createRequestHandler({
    build: () => import("virtual:react-router/server-build"),
  }),
)
```

The handler also works with `fastify({ http2: true })`. When it is passed
straight to a route, the request and reply types are inferred from the app.

## License

See [LICENSE](https://github.com/mcansh/remix-fastify/blob/main/LICENSE)
