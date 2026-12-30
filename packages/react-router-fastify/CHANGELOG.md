# @mcansh/react-router-fastify

## 6.1.0

### Minor Changes

- a371a70: Add a `sourceMapSupport` option that enables Node's built-in source map support before the production server build is loaded, so stack traces point at your original source files

### Patch Changes

- c04d838: Cache client build assets for a year only when the file is inside the `assets` directory
- 38fac58: Bump `@fastify/static` to `^10.1.11`.
- 4867497: Bump `@fastify/static` to `^11.0.0`.
- 5b8ed0c: Bump `@fastify/static` to `^10.1.10`
- 2faacfc: Deprecate `externalizeServerEntryImports` in `fastifyReactRouterDev`. Existing servers keep the same behavior. To bundle Fastify and React Router together and share context through relative imports, follow these steps.

  1. Set `externalizeServerEntryImports` to `false`.
  2. Set `environments.ssr.build.rollupOptions.input` to `"./server.ts"` in your Vite config.
  3. Pass `build: () => import("virtual:react-router/server-build")` to `fastifyReactRouter`.
  4. Run `NODE_ENV=production node ./build/server/index.js` after `react-router build`.

- e771600: Cancel the response body stream when the client disconnects, so streamed responses such as server-sent events stop producing data and run their cleanup
- b374585: Read `Set-Cookie` with `Headers.getSetCookie`, and stop keeping the old `@mcansh/remix-fastify` package name in the Vite dev plugin
- ecc7557: Stop forcing the removed `@mcansh/remix-fastify` package into Vite's SSR module graph

## 6.0.2

### Patch Changes

- 983261c: Append `Link` headers from React Router responses to `Link` headers already set on the Fastify reply instead of replacing them. Other headers still replace existing values.

## 6.0.1

### Patch Changes

- c2ad48d: Accept HTTP/2 Fastify requests and replies in `createRequest`, `createUrl`, `createRequestHandler`, and `sendResponse`, so apps using `fastify({ http2: true })` no longer need type casts
- d4a5162: Skip HTTP/2 pseudo headers such as `:method` when building the Fetch request, so apps using `fastify({ http2: true })` no longer fail with an invalid header name error

## 6.0.0

### Major Changes

- d1bec29: Upgrade `@fastify/static` to v10 to fix GHSA-83w8-p2f5-377r, a route guard
  bypass through `..` path segments.

  `@fastify/static` v10 passes a `FastifyReply` to `staticOptions.setHeaders`
  instead of a raw `ServerResponse`. If you pass your own `setHeaders`, call
  `reply.header(name, value)` instead of `res.setHeader(name, value)`.

### Patch Changes

- 3ec9b18: Add Vite plugin registry metadata by declaring plugin compatibility details and
  including `vite-plugin` in package keywords.
- e7c534f: Update `@fastify/static` to `^10.1.6`.

## 5.0.0

### Major Changes

- c51dd78: Replace the old server integration with a Web Fetch request/response adapter for React Router.

  Fastify requests are now converted into Fetch `Request` objects with absolute URLs based on the original incoming URL, normalized headers, streamed request bodies for non-GET/HEAD requests, serialized parsed JSON bodies, and abort signals tied to the Fastify reply lifecycle.

  React Router `Response` objects are now written back through Fastify with status, headers, streamed response bodies, bodyless responses, and multiple `Set-Cookie` headers preserved when the runtime exposes `Headers.getSetCookie()`.

  `createRequestHandler` now accepts either a React Router server build or a build loader function, passes the configured mode through to React Router, and resolves `getLoadContext(request, reply)` for each request before handing control to React Router.

- c51dd78: Refresh the docs, example app, tests, and build tooling around the React Router rewrite.

  The package README now documents the Fastify server factory pattern, `react-router dev`, production build/start commands, `fastifyReactRouter` options, the lower-level handler API, and React Router 8 `RouterContextProvider` usage.

  The examples have been consolidated to a single `examples/basic` app that demonstrates React Router framework mode, a custom Fastify server, a Fastify API route beside the React Router catch-all, `fastifyReactRouterDev`, and shared context tokens through a `#request-info` package import. The old Remix template version of the basic app, the separate Vite Remix example, the playground, and the standalone React Router example were removed or replaced.

  The package test suite was rewritten around the new adapter surface, covering request/header/body conversion, response streaming and cookies, load context propagation, static-file cache headers, Vite SSR module loading, and dev-plugin import externalization.

  The workspace now builds with `tsdown` as an ESM-only package with generated declarations, `publint`, and the ESM `attw` profile. Project tooling moved from ESLint and Prettier to `oxlint` and `oxfmt`, the changeset helper scripts were migrated to TypeScript files, CI/package-preview checks were simplified, and old Remix workspace overrides and deployment targets were removed.

- c51dd78: Rebuild the package as a React Router 8 framework-mode Fastify adapter.

  This is a breaking rewrite of the public API and package shape. The Remix-focused adapter APIs have been removed:

  - Removed `remixFastify` and Remix request-handler support.
  - Removed the `@mcansh/react-router-fastify/middleware` and `@mcansh/react-router-fastify/react-router` subpath exports.
  - Removed the generated CommonJS proxy files for those subpaths.
  - Removed CommonJS package output. The package is now ESM-only and publishes `./dist/index.mjs` plus `./dist/vite.mjs`.
  - React Router 8, `@react-router/node` 8, Fastify 5, and Node `>=22.22.0` are now required.

  The main export now provides `fastifyReactRouter`, `createRequestHandler`, lower-level request/response adapter helpers (`createHeaders`, `createRequest`, `createUrl`, and `sendResponse`), and the related public types.

  `fastifyReactRouter` registers React Router as a Fastify catch-all route while preserving Fastify routes that were registered first. In development it loads `virtual:react-router/server-build` from Vite; in production it imports `build/server/index.js` by default and serves `build/client` with `@fastify/static`.

  The production static-file handler now supports separate cache controls for immutable build assets and other client files through `assetCacheControl` and `fileCacheControl`. The catch-all route can also receive Fastify `routeOptions`.

- c51dd78: Add the `@mcansh/react-router-fastify/vite` entry point with `fastifyReactRouterDev`.

  The Vite plugin lets `react-router dev` run through the app's own Fastify server instead of a separate manual server process. It loads a configurable server entry, calls the configured factory export, waits for `app.ready()`, and mounts Fastify after Vite's own middleware so Vite internals and HMR continue to run first.

  The plugin also closes and reloads the Fastify app when watched files change or unlink, and when the Vite HTTP server closes. SSR module loading uses Vite's environment runner when available and falls back to `ssrLoadModule` for older Vite server shapes.

  For production builds, `fastifyReactRouterDev` can keep local and `#` imports from the server entry external in the React Router SSR build. This preserves singleton module identity for shared values such as React Router context tokens used by `getLoadContext`, middleware, and route loaders.

### Patch Changes

- fad8fbc: feat: support vite 8
- c51dd78: Use Vite's virtual React Router server build whenever a dev server is present, so production `build` overrides no longer disable hot-reloaded development builds.

## 4.1.2

### Patch Changes

- await promise in the plugin. hopefully resolves https://github.com/mcansh/remix-fastify/issues/543 ([`904223434c3020a46b1516122922631bf8bb5de9`](https://github.com/mcansh/remix-fastify/commit/904223434c3020a46b1516122922631bf8bb5de9))

## 4.1.1

### Patch Changes

- allow passing options to childServer for use cases of other logging set ups ([#541](https://github.com/mcansh/remix-fastify/pull/541))

  ```
  fastify.register(reactRouterFastify, {
    childServerOptions: { logLevel: 'silent' }
  })
  ```

- dont `export type *` for subpath reexports ([#540](https://github.com/mcansh/remix-fastify/pull/540))

## 4.1.0

### Minor Changes

- replace tsup with tsdown ([#529](https://github.com/mcansh/remix-fastify/pull/529))
- remove index re-export, point main to ./remix ([#534](https://github.com/mcansh/remix-fastify/pull/534))

  before this PR, both `.` (bare import) and `./remix` (sub path import) would both be generated, now only the bare import is available.

### Patch Changes

- fix: dont clone response when streaming body ([#525](https://github.com/mcansh/remix-fastify/pull/525))

## 4.0.8

### Patch Changes

- f4580d8: add support for react-router middleware

## 4.0.7

### Patch Changes

- 373f34f: rethrow caught error when destroying stream

## 4.0.6

### Patch Changes

- 629269a: destroy stream on errors

## 4.0.5

### Patch Changes

- 74abcef: eagerly build output

## 4.0.4

### Patch Changes

- 0601d19: expand vite peer dependency range to allow vite@6

## 4.0.3

### Patch Changes

- a8559e0: fix: mark getLoadContext as optional

## 4.0.2

### Patch Changes

- bf0b464: fix: update url generation for fastify v5
- cd7e8d5: chore: update adapter logic for aborting requests
- 206509a: feat: add react router entry point

## 4.0.1

### Patch Changes

- 54fff80: Make cache-control headers work again.

## 4.0.0

### Major Changes

- 3df5d21: feat: fastify v5 support

## 3.4.1

### Patch Changes

- 88e2ad1: fix asset serving when using a basename

## 3.4.0

### Minor Changes

- 6d074ed: return streams directly from remix to fastify

### Patch Changes

- 352c74f: New optional parameter to customize the `@fastify/static` plugin options. This can be useful to customize options like `decorateReply` or `setHeaders` to match your needs or when you already have a `@fastify/static` plugin registered.
- bd2a09c: New optional parameter to provide a custom server build for production. If not provided, it will be loaded using `import()` with the server build path provided in the options.

## 3.3.3

### Patch Changes

- be05e8b: The Remix Vite plugin allows you to customize the filename. This change allows you to pass a custom server file name to the Fastify plugin

  ```js vite.config.ts
  export default defineConfig({
    plugins: [remix({ serverFilename: "example.js" })],
  });
  ```

  ```js server.js
  await app.register(remixFastify, {
    serverFilename: "example.js",
  });
  ```

## 3.3.2

### Patch Changes

- b83f33c: allows you to customize Vite dev server options. useful for reusing the fastify http(s) server for hmr in development
- 822b878: use file urls for esm for windows compatibility

## 3.3.1

### Patch Changes

- a7fcb6d: allows you to customize the cache control for both the files in the build directory as well as your public directory if you need to. using `pretty-cache-header` under the hood so things like `1y` or `30 days` will work

  ```js
  await app.register(remixFastify, {
    assetCacheControl: {},
    defaultCacheControl: {},
  });
  ```

- a7fcb6d: fix cache control so that build assets are immutable and cached for 1 year instead of everything being cached for 1 hour

## 3.3.0

### Minor Changes

- 597df2e: re-introduce plugin for easy configuration, we're still publicly exporting all the pieces, so you can still continue to configure your server as you do today.

  ```js
  import { remixFastify } from "@mcansh/remix-fastify";
  import { installGlobals } from "@remix-run/node";
  import { fastify } from "fastify";

  installGlobals();

  let app = fastify();

  await app.register(remixFastify);

  let port = Number(process.env.PORT) || 3000;

  let address = await app.listen({ port, host: "0.0.0.0" });
  console.log(`✅ app ready: ${address}`);
  ```

  and if you need to configure loadContext, you can do so like this:

  ```js
  import { remixFastify } from "@mcansh/remix-fastify";
  import { installGlobals } from "@remix-run/node";
  import { fastify } from "fastify";

  installGlobals();

  let app = fastify();

  await app.register(remixFastify, {
    getLoadContext(request, reply) {
      return {};
    },
  });

  let port = Number(process.env.PORT) || 3000;

  let address = await app.listen({ port, host: "0.0.0.0" });
  console.log(`✅ app ready: ${address}`);
  ```

### Patch Changes

- 90c6c61: changeset for #324

  bump dependencies to the latest versions

## 3.2.2

### Patch Changes

- 9300c22: feat: allow http2/https servers

  previously using `fastify({ http2: true })` or `fastify({ https: {...} })` resulted in type errors for the handler when passing the request
  ![image](https://github.com/mcansh/remix-fastify/assets/11698668/7a02b889-a9a9-4ddb-8686-ef6cda8d1bae)

  this has been fixed by passing the server type to all uses of the request and reply internally
  ![image](https://github.com/mcansh/remix-fastify/assets/11698668/ff23882b-c169-4b61-bc5f-90683c52fc1b)

  this PR allows any server that extends `http.Server | https.Server | http2.Http2Server | http2.Http2SecureServer;`

## 3.2.1

### Patch Changes

- d11803a: remove `criticalCss` option from createRequestHandler as it's now handled by the vite plugin in an agnostic way

## 3.2.0

### Minor Changes

- a5ee9f1: add support for inlining criticalCss when using the vite plugin

## 3.1.0

### Minor Changes

- f6793b4: remove `staticFilePlugin` wrapper around `@fastify/static` as the example is now configured properly to find new files without colliding with remix routes

### Patch Changes

- 8f3093e: update author info, add keywords and funding keys to package.json
- 25f00c3: bump dependencies to latest

## 3.0.2

### Patch Changes

- 9560ef1: fix: actually determind requested file
- 66ba8e5: move glob inside onRequest hook in order for getStaticFiles to be called. doing this allows the removal of node --watch which i totally didn't realize was restarting the server as we import the build 😅

## 3.0.1

### Patch Changes

- 1484ec4: Uses the normalized path for `filePublicPath`.

## 3.0.0

### Major Changes

- 40e8daa: remove plugin in favor of having server code in server. this allows live reload funcationally of `remix dev` to work

  you can find an example of the updated server code in [/example/server.js](/example/server.js)

### Minor Changes

- 40e8daa: remove references to fetch polyfills

## 2.8.1

### Patch Changes

- 4789835: add custom contentParser for json

  fastify automatically configures `application/json` which prevents fethcer.submit from working with json encoding

## 2.8.0

### Minor Changes

- 31c3507: feat: require explicit `installGlobals` call in server entry

  newer versions of node include `Request`, `Response`, `Headers`, `fetch`, etc globals

## 2.7.4

### Patch Changes

- b7e5567: chore: move @remix-run/router to deps, bump to latest

## 2.7.3

### Patch Changes

- c279e3a: return reply from response handler for async work (fastify/compression)

## 2.7.2

### Patch Changes

- ab24416: fix(plugin): return handler in production
- d92c468: automatically disable require cache purging when unstable_dev is truthy

## 2.7.1

### Patch Changes

- d3c16fb: feat: add support for early hints (HTTP 103)

## 2.7.0

### Minor Changes

- 31f5883: fix for post requests getting aborted

## 2.6.4

### Patch Changes

- c4bc305: Pass fastify-racing's AbortEvent on to AbortController

## 2.6.3

### Patch Changes

- 4f30f2a: ensure browserAssetUrl has a leading slash when it makes it to fastify

## 2.6.2

### Patch Changes

- 9337062: add leading slash to browserAssetUrl

## 2.6.1

### Patch Changes

- 4eef90e: fix: better windows file path support

## 2.6.0

### Minor Changes

- b52d31b: use tsup for building/bundling, no user facing changes

## 2.5.0

### Minor Changes

- 394c89c: Match static files in development based on the pathname to fix HMR.

## 2.4.1

### Patch Changes

- f3bdaa9: allow disabling purging of require cache

  useful when using the `future.unstable_dev` remix config flag

## 2.4.0

### Minor Changes

- e2b4224: Make Remix root directory location configurable.

## 2.3.1

### Patch Changes

- a581f54: Fix Fetch Request creation for incoming URLs with double slashes

## 2.3.0

### Minor Changes

- 9fd5b94: feat: Stream results to clients

  Instead of buffering the results and sending them down when they're all complete, instead we use a Passthrough stream to stream the chunks generated by Remix as we receive them.

## 2.2.1

### Patch Changes

- 342f8e9: fix: concat chunks for nested routes

## 2.2.0

### Minor Changes

- 805539b: properly use writeReadableStreamToWritable so that we use fastify's api for writing headers and the final response
