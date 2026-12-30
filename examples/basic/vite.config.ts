import { fastifyReactRouterDev } from "@mcansh/react-router-fastify/vite"
import { reactRouter } from "@react-router/dev/vite"
import tailwindcss from "@tailwindcss/vite"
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
    tailwindcss(),
    reactRouter(),
    fastifyReactRouterDev({ externalizeServerEntryImports: false }),
  ],
})
