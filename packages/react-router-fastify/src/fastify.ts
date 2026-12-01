import { getSourceMapsSupport, setSourceMapsSupport } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"

import fastifyStatic from "@fastify/static"
import type { FastifyStaticOptions } from "@fastify/static"
import type { FastifyInstance, RouteShorthandOptions } from "fastify"
import type { ServerBuild } from "react-router"
import type { ViteDevServer } from "vite"

import { createRequestHandler, type GetLoadContextFunction } from "./handler.ts"
import { importSsrModule } from "./vite-runtime.ts"

export interface FastifyReactRouterOptions {
  devServer?: ViteDevServer
  basePath?: string
  serverBuildPath?: string
  clientBuildDirectory?: string
  mode?: string
  getLoadContext?: GetLoadContextFunction
  build?: ServerBuild | (() => ServerBuild | Promise<ServerBuild>)
  staticOptions?: FastifyStaticOptions
  assetCacheControl?: string
  fileCacheControl?: string
  routeOptions?: RouteShorthandOptions
  /**
   * Enable Node's built-in source map support before the production server
   * build is loaded, so stack traces point at your original source files.
   * Ignored when `devServer` is provided, since Vite handles source maps in
   * development.
   *
   * @default false
   */
  sourceMapSupport?: boolean
}

/**
 * Fastify plugin that serves React Router framework builds.
 *
 * @param fastify Fastify instance.
 * @param options Adapter options.
 */
export async function fastifyReactRouter(
  fastify: FastifyInstance,
  options: FastifyReactRouterOptions,
): Promise<void> {
  let {
    devServer,
    basePath = "/",
    serverBuildPath = "build/server/index.js",
    clientBuildDirectory = "build/client",
    mode = process.env.NODE_ENV,
    getLoadContext,
    build,
    staticOptions,
    assetCacheControl = "public, max-age=31536000, immutable",
    fileCacheControl = "public, max-age=3600",
    routeOptions,
    sourceMapSupport = false,
  } = options

  if (
    sourceMapSupport &&
    devServer == null &&
    !getSourceMapsSupport().enabled
  ) {
    setSourceMapsSupport(true)
  }

  // A function build makes React Router import and rebuild routes on every
  // request. Development keeps that so Vite can reload. Production resolves
  // the build once and passes the object through.
  let serverBuild = await resolveServerBuild({
    devServer,
    build,
    serverBuildPath: path.resolve(serverBuildPath),
  })

  if (devServer == null) {
    await registerStaticFiles(fastify, {
      basePath,
      clientBuildDirectory: path.resolve(clientBuildDirectory),
      assetCacheControl,
      fileCacheControl,
      staticOptions,
    })
  }

  let handler = createRequestHandler({
    build: serverBuild,
    getLoadContext,
    mode,
  })

  fastify.removeAllContentTypeParsers()
  fastify.addContentTypeParser("*", (_request, payload, done) => {
    done(null, payload)
  })

  if (routeOptions) {
    fastify.all("*", routeOptions, handler)
  } else {
    fastify.all("*", handler)
  }
}

async function resolveServerBuild(options: {
  devServer: ViteDevServer | undefined
  build: FastifyReactRouterOptions["build"]
  serverBuildPath: string
}): Promise<ServerBuild | (() => ServerBuild | Promise<ServerBuild>)> {
  if (options.devServer != null) {
    let devServer = options.devServer
    return () =>
      importSsrModule<ServerBuild>(
        devServer,
        "virtual:react-router/server-build",
      )
  }

  if (typeof options.build === "function") return options.build()
  if (options.build != null) return options.build

  return import(
    /* @vite-ignore */ pathToFileURL(options.serverBuildPath).href
  ) as Promise<ServerBuild>
}

async function registerStaticFiles(
  fastify: FastifyInstance,
  options: {
    basePath: string
    clientBuildDirectory: string
    assetCacheControl: string
    fileCacheControl: string
    staticOptions?: FastifyStaticOptions
  },
): Promise<void> {
  let assetsDirectory = path.join(options.clientBuildDirectory, "assets")

  await fastify.register(fastifyStatic, {
    root: options.clientBuildDirectory,
    prefix: options.basePath,
    wildcard: false,
    cacheControl: false,
    dotfiles: "ignore",
    etag: true,
    lastModified: true,
    setHeaders(reply, filePath) {
      let isAsset = filePath.startsWith(assetsDirectory)
      reply.header(
        "cache-control",
        isAsset ? options.assetCacheControl : options.fileCacheControl,
      )
    },
    ...options.staticOptions,
  })
}
