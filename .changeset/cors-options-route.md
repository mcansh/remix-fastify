---
"@mcansh/react-router-fastify": patch
---

Leave OPTIONS off the catch-all route so `@fastify/cors` can register its preflight handler
