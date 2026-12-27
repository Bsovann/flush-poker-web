import { createHash, randomBytes } from 'node:crypto'
import { applyAction, tableDefaults, timeoutMove, viewFor, type Hand } from '@flush/poker'
import {
  reactionSchema,
  seatIds,
  snapshotSchema,
  type SeatId,
  type Snapshot,
  type TableRequest,
} from '@flush/protocol'
import type { WebSocket } from '@fastify/websocket'
import { dealFirst, dealNext } from './deal.ts'
import type { TableStore } from './table-store.ts'

export const roomLifetime = 6 * 60 * 60 * 1000
const inviteLifetime = 30 * 60 * 1000
const token = () => randomBytes(24).toString('hex')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

interface Member {
  id: SeatId
  name: string
  digest: string
  sittingOut: boolean
}

export interface TableState {
  format: 1
  id: string
  expires: number
  host: SeatId
  members: Member[]
  invite: string
  inviteExpires: number
  number: number
  hand: Hand | null
  lastMove: Snapshot['lastMove']
  deadline: number | null
  rebuys: SeatId[]
}

export class Table {
  private readonly sockets = new Map<WebSocket, SeatId>()
  private readonly lastReaction = new Map<SeatId, number>()

  private readonly store: TableStore
  private readonly turnMs: number
  private state: TableState

  constructor(
    store: TableStore,
    turnMs: number,
    state: TableState = {
      format: 1,
      id: randomBytes(12).toString('hex'),
      expires: Date.now() + roomLifetime,
      host: 'A',
      members: [],
      invite: token(),
      inviteExpires: Date.now() + inviteLifetime,
      number: 0,
      hand: null,
      lastMove: null,
      deadline: null,
      rebuys: [],
    },
  ) {
    this.store = store
    this.turnMs = turnMs
    this.state = state
  }

  get id() {
    return this.state.id
  }
  get expires() {
    return this.state.expires
  }
  get expired() {
    return Date.now() >= this.expires
  }
  connectionsFor(seat: SeatId) {
    return [...this.sockets.values()].filter((id) => id === seat).length
  }

  connections() {
    return this.sockets.keys()
  }

  private save(next: TableState) {
    this.store.save(next)
    this.state = next
  }

  private online(seat: SeatId) {
    return [...this.sockets.values()].includes(seat)
  }

  private get inProgress() {
    return this.state.hand !== null && !this.state.hand.result
  }

  expireInvite() {
    if (this.state.invite && Date.now() >= this.state.inviteExpires) {
      this.save({ ...this.state, invite: '' })
      this.publish()
    }
  }

  member(cookie: string | undefined) {
    if (!cookie || this.expired) return
    const hash = digest(cookie)
    return this.state.members.find((member) => member.digest === hash)?.id
  }

  admit(name: string, invite?: string) {
    const { members } = this.state
    const id = seatIds[members.length]
    if (!id || this.expired) return
    if (
      members.length &&
      (!this.state.invite || invite !== this.state.invite || Date.now() >= this.state.inviteExpires)
    )
      return
    const secret = token()
    this.save({
      ...this.state,
      members: [...members, { id, name, digest: digest(secret), sittingOut: false }],
    })
    return secret
  }

  connect(socket: WebSocket, seat: SeatId) {
    this.sockets.set(socket, seat)
    socket.on('close', () => {
      this.sockets.delete(socket)
      this.publish()
    })
  }

  snapshot(seat: SeatId) {
    const { hand, host, members, rebuys, invite, inviteExpires, number, deadline, lastMove } =
      this.state
    const view =
      hand && viewFor(hand, hand.players.some((player) => player.id === seat) ? seat : null)
    const players = members.map((member) => {
      const player = view?.players.find((p) => p.id === member.id)
      const dealt = hand?.players.find((p) => p.id === member.id)
      return {
        id: member.id,
        name: member.name,
        online: this.online(member.id),
        stack: rebuys.includes(member.id)
          ? tableDefaults.startingChips
          : (player?.stack ?? tableDefaults.startingChips),
        streetBet: player?.streetBet ?? 0,
        folded: player?.folded ?? false,
        hole: player?.hole,
        inHand: !!dealt?.hole.length,
        sittingOut: member.sittingOut,
        award: hand?.result?.awards[member.id] ?? 0,
        refund: hand?.result?.returned[member.id] ?? 0,
        rank: hand?.result?.ranks[member.id]?.category,
      }
    })
    return snapshotSchema.parse({
      type: 'table',
      version: 2,
      you: seat,
      host,
      hand: number,
      revision: hand?.version ?? 0,
      invite:
        seat === host && members.length < seatIds.length && invite && Date.now() < inviteExpires
          ? invite
          : undefined,
      players,
      button: hand?.button ?? null,
      turn: hand?.turn ?? null,
      street: hand?.street ?? 'waiting',
      board: view?.board ?? [],
      pot: view?.pot ?? 0,
      payouts: hand?.result?.pots.map(({ amount, winners }) => ({ amount, winners })) ?? [],
      legal: view?.legal ?? null,
      lastMove,
      deadline,
      serverTime: Date.now(),
      blinds: [tableDefaults.smallBlind, tableDefaults.bigBlind],
      buyIn: tableDefaults.startingChips,
    })
  }

  private send(socket: WebSocket, message: string) {
    if (socket.readyState !== socket.OPEN) return
    if (socket.bufferedAmount > 64 * 1024) socket.terminate()
    else socket.send(message)
  }

  publish() {
    if (this.expired) return
    const messages = new Map<SeatId, string>()
    for (const [socket, seat] of this.sockets) {
      const message = messages.get(seat) ?? JSON.stringify(this.snapshot(seat))
      messages.set(seat, message)
      this.send(socket, message)
    }
  }

  expireTurn() {
    const { hand, deadline } = this.state
    if (this.expired || !hand?.turn || deadline === null || Date.now() < deadline) return
    const action = timeoutMove(hand)!
    const result = applyAction(hand, hand.turn, {
      ...action,
      id: 'timeout:' + hand.version,
      version: hand.version,
    })
    if (!result.ok) throw new Error('Engine rejected the timeout move')
    this.advance(result.state, { seat: hand.turn as SeatId, action })
    this.publish()
  }

  private advance(hand: Hand, lastMove: Snapshot['lastMove']) {
    this.save({
      ...this.state,
      hand,
      lastMove,
      deadline: hand.turn ? Date.now() + this.turnMs : null,
    })
  }

  private deal() {
    const { members, hand, number, rebuys } = this.state
    const absent = members.filter((m) => m.sittingOut || !this.online(m.id)).map((m) => m.id)
    const newSeats = members
      .filter((m) => !hand?.players.some((p) => p.id === m.id))
      .map((m) => ({ id: m.id, stack: tableDefaults.startingChips }))
    const canPlay = [...(hand?.players ?? []), ...newSeats].filter(
      (p) => !absent.includes(p.id as SeatId) && (p.stack > 0 || rebuys.includes(p.id as SeatId)),
    )
    if (canPlay.length < 2) return 'Wait for two ready players with chips.'
    const next = hand
      ? dealNext(hand, { absent, topUp: rebuys, newSeats })
      : dealFirst(newSeats, absent)
    this.save({
      ...this.state,
      hand: next,
      number: number + 1,
      rebuys: [],
      lastMove: null,
      deadline: next.turn ? Date.now() + this.turnMs : null,
    })
  }

  handle(seat: SeatId, request: TableRequest): string | undefined {
    const { hand, host, number, members, rebuys } = this.state
    switch (request.type) {
      case 'react': {
        const now = Date.now()
        if (now - (this.lastReaction.get(seat) ?? -Infinity) < 2000)
          return 'Wait before sending another reaction.'
        this.lastReaction.set(seat, now)
        const message = JSON.stringify(
          reactionSchema.parse({ type: 'reaction', seat, icon: request.icon }),
        )
        for (const socket of this.sockets.keys()) this.send(socket, message)
        return
      }
      case 'sitOut':
        this.save({
          ...this.state,
          members: members.map((m) => (m.id === seat ? { ...m, sittingOut: request.value } : m)),
        })
        return
      case 'rebuy': {
        if (this.inProgress) return 'You can top up between hands.'
        const player = hand?.players.find((p) => p.id === seat)
        if (!player || player.stack >= tableDefaults.startingChips || rebuys.includes(seat))
          return 'Your stack is already full.'
        this.save({ ...this.state, rebuys: [...rebuys, seat] })
        return
      }
      case 'rotate':
        if (seat !== host) return 'Only the host can replace the invite.'
        if (members.length === seatIds.length) return 'All seats are taken.'
        this.save({ ...this.state, invite: token(), inviteExpires: Date.now() + inviteLifetime })
        return
      case 'transfer':
      case 'claim': {
        if (this.inProgress) return 'Wait for the hand to finish before changing host.'
        if (request.type === 'transfer' && seat !== host)
          return 'Only the host can transfer hosting.'
        if (request.type === 'claim' && this.online(host)) return 'The host is still connected.'
        const nextHost = request.type === 'claim' ? seat : request.seat
        if (!this.online(nextHost)) return 'Choose a connected player.'
        this.save({
          ...this.state,
          host: nextHost,
          invite: token(),
          inviteExpires: Date.now() + inviteLifetime,
        })
        return
      }
      case 'deal':
        if (seat !== host) return 'Only the host can deal.'
        if (request.hand !== number || this.inProgress) return 'Wait for the next deal.'
        return this.deal()
      case 'play': {
        if (!hand || request.hand !== number) return 'The hand has changed.'
        const { id, version, action } = request.command
        const result = applyAction(hand, seat, { id, version, ...action })
        if (!result.ok) {
          if (result.error === 'OUT_OF_TURN') return 'Wait for your turn.'
          if (result.error === 'INVALID_ACTION') return 'Choose a legal move and amount.'
          return 'This move is out of date. Check the current table.'
        }
        if (result.state !== hand) this.advance(result.state, { seat, action })
      }
    }
  }
}
