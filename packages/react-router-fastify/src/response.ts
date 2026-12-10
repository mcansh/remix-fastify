import { Readable } from "node:stream"

import type { RawServerBase, RawServerDefault } from "fastify"

import type { AdapterReply } from "./request.ts"

/**
 * Writes a Web Fetch `Response` through a Fastify reply.
 *
 * @param reply Fastify reply.
 * @param response React Router response.
 * @returns A promise that settles after the response is sent.
 */
export async function sendResponse<
  RawServer extends RawServerBase = RawServerDefault,
>(reply: AdapterReply<RawServer>, response: Response): Promise<void> {
  reply.status(response.status)
  writeHeaders(reply, response.headers)

  if (response.body == null) {
    return reply.send()
  }

  // Fastify 5.0.0 can send a Web stream, but its automatic HEAD handler calls
  // Buffer.byteLength on any payload without Node's stream resume(). Wrapping
  // with Readable.fromWeb matches that version's own sendWebStream, and
  // destroying the Node stream cancels the Web stream when the client leaves.
  return reply.send(
    Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
  )
}

/**
 * Copies the response headers onto the reply. A header from the response
 * replaces one already set on the reply, except `Set-Cookie` (Fastify appends
 * cookies) and `Link`, whose values are appended so preload hints set in
 * Fastify before the handler runs are kept.
 *
 * @param reply Fastify reply.
 * @param headers React Router response headers.
 */
function writeHeaders<RawServer extends RawServerBase>(
  reply: AdapterReply<RawServer>,
  headers: Headers,
): void {
  let cookies = readSetCookies(headers)

  for (let [name, value] of headers) {
    let lowerName = name.toLowerCase()
    if (lowerName === "set-cookie" && cookies.length > 0) continue
    if (lowerName === "link") {
      reply.header(name, mergeLink(reply.getHeader(name), value))
      continue
    }
    reply.header(name, value)
  }

  if (cookies.length > 0) {
    reply.header("set-cookie", cookies)
  }
}

function mergeLink(
  existing: ReturnType<AdapterReply["getHeader"]>,
  value: string,
): string | string[] {
  if (Array.isArray(existing)) return [...existing, value]
  if (existing == null || existing === "") return value
  return `${existing}, ${value}`
}

function readSetCookies(headers: Headers): string[] {
  let withCookies = headers as Headers & { getSetCookie?: () => string[] }
  let cookies = withCookies.getSetCookie?.()
  if (cookies && cookies.length > 0) return cookies

  let cookie = headers.get("Set-Cookie")
  return cookie ? [cookie] : []
}
