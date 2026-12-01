import type { IncomingHttpHeaders as Http1IncomingHttpHeaders } from "node:http"
import type { IncomingHttpHeaders as Http2IncomingHttpHeaders } from "node:http2"
import { Readable } from "node:stream"

import { createReadableStreamFromReadable } from "@react-router/node"
import type {
  FastifyReply,
  FastifyRequest,
  RawServerBase,
  RawServerDefault,
  RouteGenericInterface,
} from "fastify"

/**
 * A Fastify request served by any Node server Fastify supports: HTTP/1, HTTPS,
 * or HTTP/2 (`fastify({ http2: true })`).
 */
export type AdapterRequest<RawServer extends RawServerBase = RawServerDefault> =
  FastifyRequest<RouteGenericInterface, RawServer>

/**
 * A Fastify reply served by any Node server Fastify supports: HTTP/1, HTTPS, or
 * HTTP/2 (`fastify({ http2: true })`).
 */
export type AdapterReply<RawServer extends RawServerBase = RawServerDefault> =
  FastifyReply<RouteGenericInterface, RawServer>

/**
 * Copies Fastify's normalized request headers into Web Fetch `Headers`. HTTP/2
 * pseudo headers (`:method`, `:path`, ...) are skipped because they are not
 * valid Fetch header names.
 *
 * @param source Fastify request headers.
 * @returns Fetch-compatible headers.
 */
export function createHeaders(
  source: Http1IncomingHttpHeaders | Http2IncomingHttpHeaders,
): Headers {
  let headers = new Headers()

  for (let [name, value] of Object.entries(source)) {
    if (value == null) continue
    if (name.startsWith(":")) continue

    if (Array.isArray(value)) {
      for (let item of value) {
        headers.append(name, item)
      }
    } else {
      headers.set(name, value)
    }
  }

  return headers
}

/**
 * Builds the absolute request URL that React Router expects.
 *
 * The Host header must be a host and optional port before URL normalization.
 * The path and query come from the original request target, which Fastify keeps
 * when `rewriteUrl` changes the route. An absolute-form target supplies its own
 * scheme and authority. An invalid Host throws an error with status 400.
 *
 * @param request Fastify request.
 * @returns Absolute URL for the incoming request.
 */
export function createUrl<RawServer extends RawServerBase = RawServerDefault>(
  request: AdapterRequest<RawServer>,
): string {
  let protocol = request.protocol === "https" ? "https" : "http"
  let origin = originForHost(protocol, request.host)
  let absolute = absoluteFormUrl(request.originalUrl)
  if (absolute != null) return absolute
  return `${origin}${request.originalUrl}`
}

function originForHost(protocol: string, host: string): string {
  if (!hostMatchesGrammar(host)) throw invalidHostError()

  let probe: URL
  try {
    probe = new URL(`${protocol}://${host}/`)
  } catch {
    throw invalidHostError()
  }

  if (
    probe.username !== "" ||
    probe.password !== "" ||
    probe.pathname !== "/" ||
    probe.search !== "" ||
    probe.hash !== "" ||
    probe.host === "" ||
    !authorityMatches(protocol, host, probe)
  ) {
    throw invalidHostError()
  }

  return `${probe.protocol}//${probe.host}`
}

function absoluteFormUrl(target: string): string | undefined {
  let scheme = absoluteScheme(target)
  if (scheme == null) return undefined

  let authorityStart = scheme.length + 3
  let authorityEnd = authorityStart
  while (authorityEnd < target.length) {
    let char = target[authorityEnd]
    if (char === "/" || char === "?" || char === "#") break
    authorityEnd += 1
  }

  let origin = originForHost(scheme, target.slice(authorityStart, authorityEnd))
  let parsed = new URL(target)
  return `${origin}${parsed.pathname}${parsed.search}`
}

function absoluteScheme(target: string): "http" | "https" | undefined {
  if (hasPrefix(target, "https://")) return "https"
  if (hasPrefix(target, "http://")) return "http"
  return undefined
}

function hasPrefix(value: string, prefix: string): boolean {
  return (
    value.length >= prefix.length &&
    value.slice(0, prefix.length).toLowerCase() === prefix
  )
}

function hostMatchesGrammar(host: string): boolean {
  if (host.length === 0 || host.length > 255) return false
  if (host.startsWith("[")) {
    return /^\[[0-9A-Fa-f:.]+\](?::[0-9]{1,5})?$/.test(host)
  }

  let match = /^(?<name>[^:]+)?(?::(?<port>[0-9]{1,5}))?$/.exec(host)
  if (match == null || host.split(":").length > 2) return false
  let name = match.groups?.name
  if (name == null || name.length === 0) return false

  let bare = name.endsWith(".") ? name.slice(0, -1) : name
  if (bare.length === 0 || bare.startsWith(".") || bare.endsWith(".")) {
    return false
  }
  if (bare.includes("..")) return false
  return /^[A-Za-z0-9._~-]+$/.test(bare)
}

function authorityMatches(protocol: string, host: string, probe: URL): boolean {
  let comparable = host
  let defaultPort = protocol === "https" ? "443" : "80"
  let suffix = `:${defaultPort}`
  if (comparable.toLowerCase().endsWith(suffix)) {
    comparable = comparable.slice(0, -suffix.length)
  }
  return probe.host.toLowerCase() === comparable.toLowerCase()
}

function invalidHostError(): Error {
  return Object.assign(new Error("Invalid Host header"), { statusCode: 400 })
}

/**
 * Adapts a Fastify request to a Web Fetch `Request`.
 *
 * @param request Fastify request.
 * @param reply Fastify reply, used to abort work when the connection closes.
 * @returns Fetch-compatible request for React Router.
 */
export function createRequest<
  RawServer extends RawServerBase = RawServerDefault,
>(request: AdapterRequest<RawServer>, reply: AdapterReply<RawServer>): Request {
  let controller: AbortController | null = new AbortController()

  let init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers: createHeaders(request.headers),
    signal: controller.signal,
  }

  reply.raw.once("finish", () => {
    controller = null
  })
  reply.raw.once("close", () => {
    controller?.abort()
  })

  if (["GET", "HEAD"].includes(request.method) === false) {
    init.body = getBody(request)
    init.duplex = "half"
  }

  return new Request(createUrl(request), init)
}

function getBody<RawServer extends RawServerBase>(
  request: AdapterRequest<RawServer>,
): BodyInit | null {
  let body = request.body

  if (body == null) return createReadableStreamFromReadable(request.raw)
  if (body instanceof Readable) return createReadableStreamFromReadable(body)
  if (body instanceof ReadableStream) return body
  if (body instanceof URLSearchParams) return body
  if (body instanceof ArrayBuffer) return body
  if (body instanceof Blob) return body
  if (body instanceof FormData) return body
  if (ArrayBuffer.isView(body)) {
    return new Uint8Array(
      body.buffer as ArrayBuffer,
      body.byteOffset,
      body.byteLength,
    )
  }
  if (typeof body === "string") return body

  return JSON.stringify(body)
}
