---
"@mcansh/react-router-fastify": patch
---

Build the React Router request URL from a Host header that is a host before URL normalization, and from the original request target. An absolute-form target keeps its own scheme and authority. An invalid Host returns 400
