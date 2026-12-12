import fs from "node:fs"
import { getSourceMapsSupport, setSourceMapsSupport } from "node:module"
import net from "node:net"
import os from "node:os"
import path from "node:path"

import fc from "fast-check"
import fastify from "fastify"
import type * as ReactRouter from "react-router"
import { createRequestHandler as createReactRouterHandler } from "react-router"
import type { ViteDevServer } from "vite"
import type { MockedFunction } from "vitest"
import { afterEach, describe, expect, it, vi } from "vitest"

import { fastifyReactRouter } from "./fastify.ts"

vi.mock("react-router", async () => {
  let actual = await vi.importActual<typeof ReactRouter>("react-router")
  return {
    ...actual,
    createRequestHandler: vi.fn(),
  }
})

const mockedReactRouterHandler = createReactRouterHandler as MockedFunction<
  typeof createReactRouterHandler
>

describe("fastifyReactRouter", () => {
  let initialSourceMapsSupport = getSourceMapsSupport()

  afterEach(() => {
    mockedReactRouterHandler.mockReset()
    setSourceMapsSupport(initialSourceMapsSupport.enabled, {
      nodeModules: initialSourceMapsSupport.nodeModules,
      generatedCode: initialSourceMapsSupport.generatedCode,
    })
  })

  it("registers a catch-all route alongside a host-owned /assets/* route", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async (request) =>
        new Response(`route:${new URL(request.url).pathname}`),
    )

    let app = fastify()
    app.get("/assets/*", async () => ({ ok: true }))
    try {
      await app.register(fastifyReactRouter, {
        build: {} as ReactRouter.ServerBuild,
      })

      let assetRoute = await app.inject("/assets/inventory")
      let dashboard = await app.inject("/dashboard")
      expect(assetRoute.statusCode).toBe(200)
      expect(assetRoute.json()).toEqual({ ok: true })
      expect(dashboard.body).toBe("route:/dashboard")
    } finally {
      await app.close()
    }
  })

  it("serves production static files with separate cache headers", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
    )

    let root = fs.mkdtempSync(path.join(os.tmpdir(), "rr-fastify-client-"))
    let clientBuildDirectory = path.join(root, "build/client")
    let assetsDirectory = path.join(clientBuildDirectory, "assets")
    fs.mkdirSync(assetsDirectory, { recursive: true })
    fs.writeFileSync(
      path.join(assetsDirectory, "app.js"),
      "console.log('app');",
    )
    fs.writeFileSync(path.join(clientBuildDirectory, "favicon.ico"), "icon")

    let app = fastify()

    try {
      await app.register(fastifyReactRouter, {
        build: {} as ReactRouter.ServerBuild,
        clientBuildDirectory,
        assetCacheControl: "public, max-age=999",
        fileCacheControl: "public, max-age=60",
      })

      let asset = await app.inject("/assets/app.js")
      let file = await app.inject("/favicon.ico")

      expect(asset.statusCode).toBe(200)
      expect(asset.body).toBe("console.log('app');")
      expect(asset.headers["cache-control"]).toBe("public, max-age=999")
      expect(file.statusCode).toBe(200)
      expect(file.body).toBe("icon")
      expect(file.headers["cache-control"]).toBe("public, max-age=60")
    } finally {
      await app.close()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it("does not give the immutable asset cache to an assets-manifest path", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
    )

    let root = fs.mkdtempSync(path.join(os.tmpdir(), "rr-fastify-client-"))
    let clientBuildDirectory = path.join(root, "client")
    let filePath = path.join(
      clientBuildDirectory,
      "assets-manifest",
      "assets",
      "f.txt",
    )
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, "manifest")

    let app = fastify()

    try {
      await app.register(fastifyReactRouter, {
        build: {} as ReactRouter.ServerBuild,
        clientBuildDirectory,
      })

      let response = await app.inject("/assets-manifest/assets/f.txt")

      expect(response.statusCode).toBe(200)
      expect(response.headers["cache-control"]).toBe("public, max-age=3600")
    } finally {
      await app.close()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it("applies immutable caching only to files inside the assets directory", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
    )

    let segment = fc.oneof(
      fc.constantFrom("assets", "assets-manifest", "assetsX", "f.txt"),
      fc.stringMatching(/^[a-z][a-z0-9]{0,6}$/),
    )
    let relativeFiles = fc
      .uniqueArray(fc.array(segment, { minLength: 1, maxLength: 4 }), {
        minLength: 1,
        maxLength: 6,
        selector: (segments) => segments.join("/"),
      })
      .filter((files) => {
        let paths = new Set(files.map((segments) => segments.join("/")))
        return files.every((segments) => {
          for (let length = 1; length < segments.length; length++) {
            if (paths.has(segments.slice(0, length).join("/"))) {
              return false
            }
          }
          return true
        })
      })

    await fc.assert(
      fc.asyncProperty(relativeFiles, async (files) => {
        let root = fs.mkdtempSync(path.join(os.tmpdir(), "rr-fastify-client-"))
        let clientBuildDirectory = path.join(root, "client")
        fs.mkdirSync(clientBuildDirectory)

        for (let segments of files) {
          let filePath = path.join(clientBuildDirectory, ...segments)
          fs.mkdirSync(path.dirname(filePath), { recursive: true })
          fs.writeFileSync(filePath, "file")
        }

        let app = fastify()

        try {
          await app.register(fastifyReactRouter, {
            build: {} as ReactRouter.ServerBuild,
            clientBuildDirectory,
          })

          for (let segments of files) {
            let response = await app.inject(`/${segments.join("/")}`)
            let insideAssets = segments[0] === "assets" && segments.length > 1
            expect(response.statusCode).toBe(200)
            expect(response.headers["cache-control"]).toBe(
              insideAssets
                ? "public, max-age=31536000, immutable"
                : "public, max-age=3600",
            )
          }
        } finally {
          await app.close()
          fs.rmSync(root, { recursive: true, force: true })
        }
      }),
      { numRuns: 25 },
    )
  })

  it("lets GET and HEAD for a missing path under /assets reach React Router", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async (request) =>
        new Response(request.method === "HEAD" ? null : "route", {
          headers: { "X-Request-Method": request.method },
        }),
    )

    let root = fs.mkdtempSync(path.join(os.tmpdir(), "rr-fastify-client-"))
    let clientBuildDirectory = path.join(root, "client")
    fs.mkdirSync(path.join(clientBuildDirectory, "assets"), { recursive: true })
    fs.writeFileSync(path.join(clientBuildDirectory, "assets", "app.js"), "app")

    let app = fastify()

    try {
      await app.register(fastifyReactRouter, {
        build: {} as ReactRouter.ServerBuild,
        clientBuildDirectory,
      })

      let missing = await app.inject("/assets/inventory")
      let head = await app.inject({ method: "HEAD", url: "/assets/inventory" })
      let present = await app.inject("/assets/app.js")

      expect(missing.statusCode).toBe(200)
      expect(missing.body).toBe("route")
      expect(head.statusCode).toBe(200)
      expect(head.headers["x-request-method"]).toBe("HEAD")
      expect(head.body).toBe("")
      expect(present.statusCode).toBe(200)
      expect(present.headers["cache-control"]).toBe(
        "public, max-age=31536000, immutable",
      )
    } finally {
      await app.close()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it("uses the Vite server build in development when a production build is configured", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
    )

    let developmentBuild = {} as ReactRouter.ServerBuild
    let productionBuild = {} as ReactRouter.ServerBuild
    let vite = {
      ssrLoadModule: vi.fn(async () => developmentBuild),
    } as unknown as ViteDevServer

    let app = fastify()

    try {
      await app.register(fastifyReactRouter, {
        devServer: vite,
        build: productionBuild,
      })

      let build = mockedReactRouterHandler.mock.calls[0]?.[0]

      expect(build).not.toBe(productionBuild)
      expect(build).toEqual(expect.any(Function))
      await expect(
        (build as () => Promise<ReactRouter.ServerBuild>)(),
      ).resolves.toBe(developmentBuild)
      expect(vite.ssrLoadModule).toHaveBeenCalledWith(
        "virtual:react-router/server-build",
      )
    } finally {
      await app.close()
    }
  })

  it("enables Node source map support for production builds when sourceMapSupport is set", async () => {
    setSourceMapsSupport(false)
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
    )

    let app = fastify()

    try {
      await app.register(fastifyReactRouter, {
        build: {} as ReactRouter.ServerBuild,
        sourceMapSupport: true,
      })

      expect(getSourceMapsSupport().enabled).toBe(true)
    } finally {
      await app.close()
    }
  })

  it("keeps existing source map settings such as --enable-source-maps", async () => {
    setSourceMapsSupport(true, { nodeModules: true, generatedCode: true })
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
    )

    let app = fastify()

    try {
      await app.register(fastifyReactRouter, {
        build: {} as ReactRouter.ServerBuild,
        sourceMapSupport: true,
      })

      expect(getSourceMapsSupport()).toEqual({
        enabled: true,
        nodeModules: true,
        generatedCode: true,
      })
    } finally {
      await app.close()
    }
  })

  it("leaves source map support alone by default and in development", async () => {
    setSourceMapsSupport(false)
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
    )

    let production = fastify()
    let development = fastify()

    try {
      await production.register(fastifyReactRouter, {
        build: {} as ReactRouter.ServerBuild,
      })
      await development.register(fastifyReactRouter, {
        devServer: {} as ViteDevServer,
        sourceMapSupport: true,
      })

      expect(getSourceMapsSupport().enabled).toBe(false)
    } finally {
      await production.close()
      await development.close()
    }
  })
  it("rejects a Host header that is not a host", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async (request) => new Response(request.url),
    )

    let app = fastify()
    await app.register(fastifyReactRouter, {
      build: {} as ReactRouter.ServerBuild,
    })
    let address = await app.listen({ host: "127.0.0.1", port: 0 })
    let port = new URL(address).port

    try {
      let slash = await rawRequest(
        port,
        "GET / HTTP/1.1\r\nHost: localhost/about?\r\nConnection: close\r\n\r\n",
      )
      let userinfo = await rawRequest(
        port,
        "GET / HTTP/1.1\r\nHost: user@example.com\r\nConnection: close\r\n\r\n",
      )
      let space = await rawRequest(
        port,
        "GET / HTTP/1.1\r\nHost: a b\r\nConnection: close\r\n\r\n",
      )
      let emptyUserinfo = await rawRequest(
        port,
        "GET / HTTP/1.1\r\nHost: @example.com\r\nConnection: close\r\n\r\n",
      )
      let encodedDot = await rawRequest(
        port,
        "GET / HTTP/1.1\r\nHost: example.com%2ecom\r\nConnection: close\r\n\r\n",
      )

      expect(slash.status).toBe(400)
      expect(userinfo.status).toBe(400)
      expect(space.status).toBe(400)
      expect(emptyUserinfo.status).toBe(400)
      expect(encodedDot.status).toBe(400)
    } finally {
      await app.close()
    }
  })

  it("builds the request URL from the path Fastify routed", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async (request) => new Response(request.url),
    )

    let app = fastify()
    await app.register(fastifyReactRouter, {
      build: {} as ReactRouter.ServerBuild,
    })
    let address = await app.listen({ host: "127.0.0.1", port: 0 })
    let port = new URL(address).port

    try {
      let absolute = await rawRequest(
        port,
        "GET http://localhost/about HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n",
      )
      let mixedCase = await rawRequest(
        port,
        "GET HTTP://LocalHost/about HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n",
      )
      let routed = await app.inject({
        method: "GET",
        url: "/about?x=1",
        headers: { Host: "localhost:3000" },
      })

      expect(absolute.status).toBe(200)
      expect(new URL(absolute.body).href).toBe("http://localhost/about")
      expect(mixedCase.status).toBe(200)
      expect(new URL(mixedCase.body).href).toBe("http://localhost/about")
      expect(routed.statusCode).toBe(200)
      expect(new URL(routed.body)).toMatchObject({
        protocol: "http:",
        host: "localhost:3000",
        pathname: "/about",
        search: "?x=1",
      })
    } finally {
      await app.close()
    }
  })

  it("keeps the original request target when Fastify rewrites the route", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async (request) => new Response(request.url),
    )

    let app = fastify({
      rewriteUrl(request) {
        if (request.url === "/docs?view=public")
          return "/internal?view=internal"
        return request.url ?? "/"
      },
    })
    await app.register(fastifyReactRouter, {
      build: {} as ReactRouter.ServerBuild,
    })

    try {
      let response = await app.inject({
        method: "GET",
        url: "/docs?view=public",
        headers: { Host: "example.com" },
      })

      expect(response.statusCode).toBe(200)
      expect(new URL(response.body)).toMatchObject({
        protocol: "http:",
        host: "example.com",
        pathname: "/docs",
        search: "?view=public",
      })
    } finally {
      await app.close()
    }
  })

  it("keeps the routed pathname and search for arbitrary Host headers", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async (request) => new Response(request.url),
    )

    let app = fastify()
    await app.register(fastifyReactRouter, {
      build: {} as ReactRouter.ServerBuild,
    })
    let address = await app.listen({ host: "127.0.0.1", port: 0 })
    let port = new URL(address).port
    let hostHeader = fc
      .string({ unit: "binary-ascii", maxLength: 60 })
      .filter((host) => !/[\u0000-\u001f\u007f]/.test(host))

    try {
      await fc.assert(
        fc.asyncProperty(hostHeader, async (host) => {
          let response = await rawRequest(
            port,
            `GET /about?x=1 HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`,
          )

          expect([200, 400]).toContain(response.status)
          if (response.status !== 200) return

          let url = new URL(response.body)
          expect(url.pathname).toBe("/about")
          expect(url.search).toBe("?x=1")
        }),
        { numRuns: 40 },
      )

      await fc.assert(
        fc.asyncProperty(hostHeader, async (host) => {
          let response = await app.inject({
            method: "GET",
            url: "/about?x=1",
            headers: { Host: host },
          })

          expect([200, 400]).toContain(response.statusCode)
          if (response.statusCode !== 200) return

          let url = new URL(response.body)
          expect(url.pathname).toBe("/about")
          expect(url.search).toBe("?x=1")
        }),
        { numRuns: 40 },
      )
    } finally {
      await app.close()
    }
  })
})

function rawRequest(
  port: string,
  message: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let socket = net.connect({ host: "127.0.0.1", port: Number(port) }, () => {
      socket.write(message)
    })
    let chunks: Buffer[] = []
    socket.setTimeout(2000, () => {
      socket.destroy(new Error("timed out waiting for a response"))
    })
    socket.on("data", (chunk) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
    })
    socket.on("error", reject)
    socket.on("end", () => {
      let raw = Buffer.concat(chunks).toString("utf8")
      let [head, rest = ""] = raw.split("\r\n\r\n")
      let status = Number(/^HTTP\/1\.[01] (\d+)/.exec(head ?? "")?.[1])
      let body = /transfer-encoding:\s*chunked/i.test(head ?? "")
        ? decodeChunked(rest)
        : rest
      resolve({ status, body })
    })
  })
}

function decodeChunked(body: string): string {
  let text = ""
  let rest = body

  while (rest.length > 0) {
    let lineEnd = rest.indexOf("\r\n")
    if (lineEnd === -1) break
    let size = Number.parseInt(rest.slice(0, lineEnd), 16)
    if (!Number.isFinite(size) || size === 0) break
    let start = lineEnd + 2
    text += rest.slice(start, start + size)
    rest = rest.slice(start + size + 2)
  }

  return text
}
