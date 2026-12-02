import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { IncomingHttpHeaders } from 'node:http'
import { Readable } from 'node:stream'
import type { NextRequest } from 'next/server'

export const runtime = 'nodejs'

const connectionHeaders = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']

async function proxy(incoming: NextRequest) {
  const target = new URL(process.env.BFF_ORIGIN ?? 'http://127.0.0.1:3000')
  target.pathname = incoming.nextUrl.pathname
  target.search = incoming.nextUrl.search
  const headers: IncomingHttpHeaders = Object.fromEntries(incoming.headers)
  for (const key of connectionHeaders) delete headers[key]
  const body = incoming.method === 'POST' ? Buffer.from(await incoming.arrayBuffer()) : undefined
  if (body) headers['content-length'] = String(body.byteLength)
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise<Response>(resolve => {
    const upstream = send(target, { headers, method: incoming.method, signal: incoming.signal }, response => {
      const outgoing = new Headers()
      for (let i = 0; i < response.rawHeaders.length; i += 2) {
        const key = response.rawHeaders[i]
        if (!connectionHeaders.includes(key.toLowerCase())) outgoing.append(key, response.rawHeaders[i + 1])
      }
      const status = response.statusCode ?? 502
      const stream = status === 204 || status === 304 || incoming.method === 'HEAD'
        ? null : Readable.toWeb(response) as ReadableStream
      if (!stream) response.resume()
      resolve(new Response(stream, { status, headers: outgoing }))
    })
    upstream.setTimeout(15_000, () => upstream.destroy())
    upstream.on('error', () => resolve(Response.json({ error: 'Service unavailable' }, { status: 502, headers: { 'Cache-Control': 'no-store' } })))
    upstream.end(body)
  })
}

export { proxy as GET, proxy as POST, proxy as HEAD }

