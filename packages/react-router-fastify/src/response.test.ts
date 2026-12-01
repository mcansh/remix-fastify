import http from "node:http"
import { Readable } from "node:stream"

import { createReadableStreamFromReadable } from "@react-router/node"
import fastify from "fastify"
import { describe, expect, it } from "vitest"

import { sendResponse } from "./response.ts"

describe("response adapter", () => {
  it("writes status, headers, and stream bodies", async () => {
    let app = fastify()

    app.get("*", async (_request, reply) => {
      let body = createReadableStreamFromReadable(Readable.from("hello"))
      await sendResponse(
        reply,
        new Response(body, {
          status: 201,
          headers: { "X-Test": "yes" },
        }),
      )
    })

    let response = await app.inject("/")

    expect(response.statusCode).toBe(201)
    expect(response.headers["x-test"]).toBe("yes")
    expect(response.body).toBe("hello")
  })

  it("preserves multiple set-cookie headers in runtimes that expose getSetCookie", async () => {
    let app = fastify()

    app.get("*", async (_request, reply) => {
      let headers = new Headers()
      headers.append("Set-Cookie", "a=1; Path=/")
      headers.append("Set-Cookie", "b=2; Path=/")
      await sendResponse(reply, new Response("ok", { headers }))
    })

    let response = await app.inject("/")

    expect(response.headers["set-cookie"]).toEqual([
      "a=1; Path=/",
      "b=2; Path=/",
    ])
  })

  it("appends Link headers to ones already set on the reply", async () => {
    let app = fastify()

    app.get("*", async (_request, reply) => {
      reply.header("Link", "</font.woff2>; rel=preload; as=font; crossorigin")
      await sendResponse(
        reply,
        new Response("ok", {
          headers: { Link: "</app.css>; rel=preload; as=style" },
        }),
      )
    })

    let response = await app.inject("/")

    expect(response.headers.link).toBe(
      "</font.woff2>; rel=preload; as=font; crossorigin, </app.css>; rel=preload; as=style",
    )
  })

  it("keeps Link headers set on the reply as an array", async () => {
    let app = fastify()

    app.get("*", async (_request, reply) => {
      reply.header("Link", ["</a.js>; rel=modulepreload"])
      await sendResponse(
        reply,
        new Response("ok", {
          headers: { Link: "</b.js>; rel=modulepreload" },
        }),
      )
    })

    let response = await app.inject("/")

    expect(response.headers.link).toEqual([
      "</a.js>; rel=modulepreload",
      "</b.js>; rel=modulepreload",
    ])
  })

  it("lets response headers other than Link replace ones set on the reply", async () => {
    let app = fastify()

    app.get("*", async (_request, reply) => {
      reply.header("X-Robots-Tag", "noindex")
      reply.header("Link", "</font.woff2>; rel=preload; as=font")
      await sendResponse(
        reply,
        new Response("ok", { headers: { "X-Robots-Tag": "all" } }),
      )
    })

    let response = await app.inject("/")

    expect(response.headers["x-robots-tag"]).toBe("all")
    expect(response.headers.link).toBe("</font.woff2>; rel=preload; as=font")
  })

  it("sends responses without bodies", async () => {
    let app = fastify()

    app.get("*", async (_request, reply) => {
      await sendResponse(
        reply,
        new Response(null, {
          status: 204,
          headers: { "X-Empty": "yes" },
        }),
      )
    })

    let response = await app.inject("/")

    expect(response.statusCode).toBe(204)
    expect(response.headers["x-empty"]).toBe("yes")
    expect(response.body).toBe("")
  })

  it("sends a payload Fastify 5.0 HEAD can accept", async () => {
    let app = fastify()

    // Fastify 5.0.0's automatic HEAD onSend calls Buffer.byteLength unless
    // the payload has Node's stream resume. Later 5.x releases special-case
    // Web streams. This hook reproduces the 5.0.0 check.
    app.addHook("onSend", function (_request, _reply, payload, done) {
      let stream = payload as { resume?: unknown } | null
      if (stream == null || typeof stream.resume === "function") {
        done(null, payload)
        return
      }

      try {
        Buffer.byteLength(payload as string)
        done(null, payload)
      } catch (error) {
        done(error as Error)
      }
    })

    app.get("*", async (_request, reply) => {
      await sendResponse(reply, new Response("hello"))
    })

    let head = await app.inject({ method: "HEAD", url: "/" })
    let get = await app.inject({ method: "GET", url: "/" })

    expect(head.statusCode).toBe(200)
    expect(get.statusCode).toBe(200)
    expect(get.body).toBe("hello")
  })

  it("cancels the response body when the client disconnects", async () => {
    let app = fastify()
    let cancelled = Promise.withResolvers<void>()
    let timer: ReturnType<typeof setInterval> | undefined

    app.get("*", async (_request, reply) => {
      let encoder = new TextEncoder()
      let body = new ReadableStream<Uint8Array>({
        start(controller) {
          timer = setInterval(() => {
            controller.enqueue(encoder.encode("data: tick\n\n"))
          }, 5)
        },
        cancel() {
          clearInterval(timer)
          cancelled.resolve()
        },
      })

      await sendResponse(
        reply,
        new Response(body, {
          headers: { "Content-Type": "text/event-stream" },
        }),
      )
    })

    let address = await app.listen({ host: "127.0.0.1", port: 0 })

    try {
      await new Promise<void>((resolve, reject) => {
        let request = http.get(address, (response) => {
          response.once("data", () => {
            request.destroy()
            resolve()
          })
        })
        request.on("error", (error) => {
          if (request.destroyed) return
          reject(error)
        })
      })

      await expect(
        Promise.race([
          cancelled.promise.then(() => "cancelled"),
          new Promise((resolve) => setTimeout(resolve, 1000, "timed out")),
        ]),
      ).resolves.toBe("cancelled")
    } finally {
      clearInterval(timer)
      await app.close()
    }
  })
})
