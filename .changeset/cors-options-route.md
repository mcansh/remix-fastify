---
"@mcansh/react-router-fastify": patch
---

Skip OPTIONS on the catch-all when that route already exists, so `@fastify/cors` can be registered first. OPTIONS still reaches React Router when nothing else handles it
