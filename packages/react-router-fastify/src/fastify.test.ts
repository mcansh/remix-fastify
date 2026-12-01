import fs from "node:fs"
import { getSourceMapsSupport, setSourceMapsSupport } from "node:module"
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

  it("registers a catch-all route and leaves custom routes usable", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async (request) =>
        new Response(`route:${new URL(request.url).pathname}`),
    )

    let app = fastify()
    app.get("/health", async () => ({ ok: true }))
    await app.register(fastifyReactRouter, {
      build: {} as ReactRouter.ServerBuild,
    })

    let health = await app.inject("/health")
    let route = await app.inject("/dashboard")

    expect(JSON.parse(health.body)).toEqual({ ok: true })
    expect(route.body).toBe("route:/dashboard")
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
        let paths = files.map((segments) => segments.join("/")).sort()
        return paths.every((file, index) => {
          let previous = paths[index - 1]
          return previous == null || !file.startsWith(`${previous}/`)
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

  it("returns 404 for a missing file under the assets prefix", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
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

      let missing = await app.inject("/assets/missing.js")
      let present = await app.inject("/assets/app.js")
      let page = await app.inject("/about")

      let head = await app.inject({ method: "HEAD", url: "/assets/missing.js" })

      expect(missing.statusCode).toBe(404)
      expect(missing.body).not.toBe("route")
      expect(head.statusCode).toBe(404)
      expect(present.statusCode).toBe(200)
      expect(present.body).toBe("app")
      expect(page.statusCode).toBe(200)
      expect(page.body).toBe("route")
    } finally {
      await app.close()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it("returns 404 for a missing asset under a custom base path", async () => {
    mockedReactRouterHandler.mockImplementation(
      () => async () => new Response("route"),
    )

    let root = fs.mkdtempSync(path.join(os.tmpdir(), "rr-fastify-client-"))
    let clientBuildDirectory = path.join(root, "client")
    fs.mkdirSync(path.join(clientBuildDirectory, "assets"), { recursive: true })
    fs.writeFileSync(path.join(clientBuildDirectory, "assets", "app.js"), "app")

    let app = fastify()

    try {
      await app.register(fastifyReactRouter, {
        build: {} as ReactRouter.ServerBuild,
        basePath: "/blog/",
        clientBuildDirectory,
      })

      let missing = await app.inject("/blog/assets/missing.js")
      let present = await app.inject("/blog/assets/app.js")

      expect(missing.statusCode).toBe(404)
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
})
