import type { Config } from "@react-router/dev/config"

export default {
  ssr: true,
  splitRouteModules: "enforce",
  subResourceIntegrity: true,
  prerender: ["/prerender"],
} satisfies Config
