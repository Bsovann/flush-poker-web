import { createHash, randomBytes } from 'node:crypto'
import { applyAction, tableDefaults, viewFor, type Hand } from '@flush/poker'
import { snapshotSchema, type Snapshot, type TableRequest } from '@flush/protocol'
import type { WebSocket } from '@fastify/websocket'
import { dealFirst, dealNext } from './deal.ts'

export const roomLifetime = 6 * 60 * 60 * 1000
const inviteLifetime = 30 * 60 * 1000
const token = () => randomBytes(24).toString('hex')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export interface Member {
  id: 'A' | 'B'
  name: string
  digest: string
  sockets: Set<WebSocket>
}

export class Table {
  readonly id = randomBytes(12).toString('hex')
  readonly expires = Date.now() + roomLifetime
  readonly members: Member[] = []
  private invite = token()
  private inviteExpires = Date.now() + inviteLifetime
  private number = 0
  private hand: Hand | null = null
  private lastMove: Snapshot['lastMove'] = null

  get expired() {
    return Date.now() >= this.expires
  }

  expireInvite() {
    if (this.invite && Date.now() >= this.inviteExpires) {
      this.invite = ''
      this.publish()
    }
  }

  member(cookie: string | undefined) {
    if (!cookie || this.expired) return
    const hash = digest(cookie)
    return this.members.find((member) => member.digest === hash)
  }

  admit(name: string, invite?: string) {
    if (this.expired || this.members.length >= 2) return
    if (this.members.length === 1 && (invite !== this.invite || Date.now() >= this.inviteExpires))
      return
    const secret = token()
    this.members.push({
      id: this.members.length ? 'B' : 'A',
      name,
      digest: digest(secret),
      sockets: new Set(),
    })
    if (this.members.length === 2) this.invite = ''
    return secret
  }

  // Serialize an explicit allowlist from the engine's recipient view, never the full hand.
  snapshot(recipient: Member) {
    const view = this.hand && viewFor(this.hand, recipient.id)
    const players = this.members.map((member) => {
      const player = view?.players.find((p) => p.id === member.id)
      return {
        id: member.id,
        name: member.name,
        online: member.sockets.size > 0,
        stack: player?.stack ?? tableDefaults.startingChips,
        streetBet: player?.streetBet ?? 0,
        folded: player?.folded ?? false,
        hole: player?.hole,
        award: view?.result?.awards[member.id] ?? 0,
        refund: view?.result?.returned[member.id] ?? 0,
        rank: view?.result?.ranks[member.id]?.category,
      }
    })
    return snapshotSchema.parse({
      type: 'table',
      version: 1,
      you: recipient.id,
      hand: this.number,
      revision: view?.version ?? 0,
      invite:
        recipient.id === 'A' && this.members.length === 1 && Date.now() < this.inviteExpires
          ? this.invite
          : undefined,
      players,
      button: view?.button ?? null,
      turn: view?.turn ?? null,
      street: view?.street ?? 'waiting',
      board: view?.board ?? [],
      pot: view?.pot ?? 0,
      legal: view?.legal ?? null,
      lastMove: this.lastMove,
      blinds: [tableDefaults.smallBlind, tableDefaults.bigBlind],
      buyIn: tableDefaults.startingChips,
    })
  }

  publish() {
    for (const member of this.members) {
      const message = JSON.stringify(this.snapshot(member))
      for (const socket of member.sockets) {
        if (socket.readyState === socket.OPEN) socket.send(message)
      }
    }
  }

  // Check and update a single table synchronously before broadcasting the new views.
  handle(member: Member, request: TableRequest): string | undefined {
    if (request.type !== 'play' && member.id !== 'A') return 'Only the host can do that.'
    if (request.type === 'rotate') {
      if (this.members.length !== 1) return 'Both seats are taken.'
      this.invite = token()
      this.inviteExpires = Date.now() + inviteLifetime
      return
    }
    if (request.hand !== this.number) return 'The hand has changed.'
    if (request.type === 'deal') {
      if (this.hand && !this.hand.result) return 'A hand is already in progress.'
      if (this.members.length !== 2 || this.members.some((m) => !m.sockets.size))
        return 'Wait for both players to connect.'
      if (this.hand) {
        const topUp = this.hand.players.filter((p) => p.stack === 0).map((p) => p.id)
        this.hand = dealNext(this.hand, { topUp })
      } else {
        this.hand = dealFirst(
          this.members.map((m) => ({ id: m.id, stack: tableDefaults.startingChips })),
        )
      }
      this.number++
      this.lastMove = null
      return
    }
    if (!this.hand) return 'Wait for the first deal.'
    const { id, version, action } = request.command
    const reply = applyAction(this.hand, member.id, { id, version, ...action })
    if (!reply.ok) {
      if (reply.error === 'OUT_OF_TURN') return 'Wait for your turn.'
      if (reply.error === 'INVALID_ACTION') return 'Choose a legal move and amount.'
      return 'This move is out of date. Check the current table.'
    }
    if (reply.state !== this.hand) {
      this.hand = reply.state
      this.lastMove = { seat: member.id, action }
    }
  }
}
