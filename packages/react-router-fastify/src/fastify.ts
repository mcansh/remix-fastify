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

  let serverBuild =
    devServer == null
      ? (build ?? createBuildLoader(devServer, path.resolve(serverBuildPath)))
      : createBuildLoader(devServer, path.resolve(serverBuildPath))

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

  // @fastify/cors registers OPTIONS * for preflight. all("*") includes OPTIONS
  // and the second plugin to register throws. Register every other method
  // first, then OPTIONS on its own so an existing preflight route can stay.
  // This plugin is encapsulated, so hasRoute cannot see that parent route.
  let methods = fastify.supportedMethods.filter(
    (method) => method !== "OPTIONS",
  )
  fastify.route({
    ...routeOptions,
    method: methods,
    url: "*",
    handler,
  })

  try {
    fastify.route({
      ...routeOptions,
      method: "OPTIONS",
      url: "*",
      handler,
    })
  } catch (error) {
    if (!isDuplicateRoute(error)) throw error
  }
}

function isDuplicateRoute(error: unknown): error is Error {
  return (
    typeof error === "object" &&
    error != null &&
    "code" in error &&
    error.code === "FST_ERR_DUPLICATED_ROUTE"
  )
}

function createBuildLoader(
  devServer: ViteDevServer | undefined,
  serverBuildPath: string,
): ServerBuild | (() => ServerBuild | Promise<ServerBuild>) {
  if (devServer != null) {
    return () =>
      importSsrModule<ServerBuild>(
        devServer,
        "virtual:react-router/server-build",
      )
  }

  return async () =>
    import(
      /* @vite-ignore */ pathToFileURL(serverBuildPath).href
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
