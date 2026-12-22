// Passes messages between the two players of a match. It knows nothing about pool, so the game can change without it.
import { DurableObject } from 'cloudflare:workers'

const SITE = 'https://8carlosf.github.io', OPEN = 1, MAX = 32_768

export default {
  fetch(request, env) {
    const { hostname, pathname, searchParams } = new URL(request.url), room = pathname.slice(1)
    if (request.headers.get('Upgrade') !== 'websocket' || !/^[a-z0-9]{12}$/.test(room) || !/^(host|guest)$/.test(searchParams.get('seat')) || !/^[a-z0-9]{12}$/.test(searchParams.get('key'))) return new Response('Not found', { status: 404 })
    if (request.headers.get('Origin') !== SITE && hostname !== 'localhost') return new Response('Forbidden', { status: 403 })
    return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request)
  },
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    // Answered without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  fetch(request) {
    const { searchParams } = new URL(request.url), seat = searchParams.get('seat'), key = searchParams.get('key')
    const { 0: client, 1: server } = new WebSocketPair(), reply = new Response(null, { status: 101, webSocket: client })
    const sitting = this.open(seat)
    if (sitting.some(ws => this.ctx.getTags(ws)[1] !== key)) {
      server.accept()
      server.close(4001, 'full')
      return reply
    }
    // The same browser coming back takes its own seat again.
    for (const ws of sitting) ws.close(4000, 'replaced')
    this.ctx.acceptWebSocket(server, [seat, key])
    const others = this.others(seat)
    for (const ws of others) ws.send('{"t":"here"}')
    if (others.length) server.send('{"t":"here"}')
    return reply
  }

  open(seat) { return this.ctx.getWebSockets(seat).filter(ws => ws.readyState === OPEN) }
  others(seat) { return this.open(seat === 'host' ? 'guest' : 'host') }

  webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > MAX) return ws.close(1009, 'too big')
    for (const other of this.others(this.ctx.getTags(ws)[0])) other.send(message)
  }

  webSocketClose(ws) {
    const [seat] = this.ctx.getTags(ws)
    ws.close()
    if (!this.open(seat).some(o => o !== ws)) for (const other of this.others(seat)) other.send('{"t":"gone"}')
  }

  webSocketError(ws) { this.webSocketClose(ws) }
}
