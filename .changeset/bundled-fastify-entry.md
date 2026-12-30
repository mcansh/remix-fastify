---
"@mcansh/react-router-fastify": patch
---

Deprecate `externalizeServerEntryImports` in `fastifyReactRouterDev`. Existing servers keep the same behavior. To bundle Fastify and React Router together and share context through relative imports, follow these steps.

1. Set `externalizeServerEntryImports` to `false`.
2. Set `environments.ssr.build.rollupOptions.input` to `"./server.ts"` in your Vite config.
3. Pass `build: () => import("virtual:react-router/server-build")` to `fastifyReactRouter`.
4. Run `NODE_ENV=production node ./build/server/index.js` after `react-router build`.
