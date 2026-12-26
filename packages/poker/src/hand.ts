import { validateCards, type Card } from './cards.ts'
import { tableDefaults as rules } from './defaults.ts'
import { settle } from './pots.ts'

export interface Seat {
  id: string
  stack: number
}

interface Player extends Seat {
  hole: Card[]
  folded: boolean
  committed: number
  streetBet: number
  actedAt: number | null
}

export type Move =
  | { move: 'call' | 'check' | 'fold' | 'allIn' }
  | { move: 'bet' | 'raiseTo'; amount: number }
export type Command = Move & { id: string; version: number }
interface Receipt {
  seat: string
  command: Command
  debit: number
}

export interface Hand {
  version: number
  players: Player[]
  button: string
  smallBlind: string
  bigBlind: string
  turn: string | null
  street: 'preflop' | 'flop' | 'turn' | 'river' | 'complete'
  deck: Card[]
  board: Card[]
  highBet: number
  increment: number
  result: ReturnType<typeof settle> | null
  topUps: Record<string, number>
  receipts: Receipt[]
}

function clockwise<T extends Seat>(players: T[], after: string): T[] {
  const start = players.findIndex((p) => p.id === after) + 1
  return [...players.slice(start), ...players.slice(0, start)]
}

const live = (p: Player) => p.hole.length > 0 && !p.folded
const canBet = (p: Player) => live(p) && p.stack > 0

function commit(player: Player, chips: number) {
  player.stack -= chips
  player.committed += chips
  player.streetBet += chips
}

function finish(hand: Hand) {
  const participants = clockwise(hand.players, hand.button).filter((p) => p.hole.length)
  hand.result = settle(participants, hand.board)
  for (const p of participants) {
    p.stack += hand.result.awards[p.id]! + hand.result.returned[p.id]!
    p.streetBet = 0
    p.committed = 0
  }
  hand.street = 'complete'
  hand.turn = null
  hand.highBet = 0
}

// Stop at the next real decision, automatically running out an all-in board.
function advance(hand: Hand, after: string) {
  const remaining = hand.players.filter(live)
  if (remaining.length === 1) return finish(hand)
  const bettors = remaining.filter(canBet)
  // A lone player may owe a call, but cannot bet into a dry side pot.
  if (bettors.length < 2) hand.highBet = Math.max(...remaining.map((p) => p.streetBet))
  const next = clockwise(hand.players, after).find(
    (p) => canBet(p) && (p.streetBet < hand.highBet || (bettors.length > 1 && p.actedAt === null)),
  )
  if (next) {
    hand.turn = next.id
    return
  }
  if (hand.street === 'river') return finish(hand)
  hand.board.push(...hand.deck.splice(0, hand.street === 'preflop' ? 3 : 1))
  hand.street = hand.street === 'preflop' ? 'flop' : hand.street === 'flop' ? 'turn' : 'river'
  for (const p of hand.players) {
    p.streetBet = 0
    p.actedAt = null
  }
  hand.highBet = 0
  hand.increment = rules.bigBlind
  advance(hand, hand.button)
}

export function eligibleSeats<T extends Seat>(seats: readonly T[], absent: readonly string[] = []) {
  return seats.filter((p) => p.stack > 0 && !absent.includes(p.id))
}

interface Deal {
  seats: readonly Seat[]
  button: string
  deck: readonly string[]
  absent?: readonly string[]
}

export function startHand({ seats, button, deck, absent = [] }: Deal): Hand {
  validateCards(deck, 52)
  if (
    seats.length > rules.maxSeats ||
    new Set(seats.map((s) => s.id)).size !== seats.length ||
    seats.some((s) => !s.id.trim() || !Number.isSafeInteger(s.stack) || s.stack < 0) ||
    !Number.isSafeInteger(seats.reduce((sum, s) => sum + s.stack, 0))
  )
    throw new Error('Invalid seats or stacks')
  const players: Player[] = seats.map(({ id, stack }) => ({
    id,
    stack,
    hole: [],
    folded: false,
    committed: 0,
    streetBet: 0,
    actedAt: null,
  }))
  const active = eligibleSeats(players, absent)
  if (active.length < rules.minSeats || !active.some((p) => p.id === button))
    throw new Error('Need two eligible seats and an eligible button')
  const order = clockwise(active, button)
  const small = order.length === 2 ? order[1]! : order[0]!
  const big = order.length === 2 ? order[0]! : order[1]!
  const hand: Hand = {
    version: 1,
    players,
    button,
    smallBlind: small.id,
    bigBlind: big.id,
    turn: null,
    street: 'preflop',
    deck: [...deck],
    board: [],
    highBet: rules.bigBlind,
    increment: rules.bigBlind,
    result: null,
    topUps: {},
    receipts: [],
  }
  for (let pass = 0; pass < 2; pass++) {
    for (const p of order) p.hole.push(hand.deck.shift()!)
  }
  commit(small, Math.min(rules.smallBlind, small.stack))
  commit(big, Math.min(rules.bigBlind, big.stack))
  advance(hand, big.id)
  return hand
}

export interface BetweenHands {
  absent?: readonly string[]
  topUp?: readonly string[]
  newSeats?: readonly Seat[]
}

export function nextHand(
  previous: Hand,
  deck: readonly string[],
  { absent = [], topUp = [], newSeats = [] }: BetweenHands = {},
): Hand {
  if (!previous.result) throw new Error('Hand still in progress')
  if (
    topUp.some((id) => !previous.players.some((p) => p.id === id && p.stack < rules.startingChips))
  )
    throw new Error('Invalid top-up')
  const seats = previous.players.map(({ id, stack }) => ({
    id,
    stack: topUp.includes(id) ? rules.startingChips : stack,
  }))
  seats.push(...newSeats)
  const order = eligibleSeats(clockwise(seats, previous.button), absent)
  if (order.length < rules.minSeats) throw new Error('Need two eligible seats')
  // When moving to heads-up, avoid making the same seat post the big blind twice.
  const button = order.length === 2 && order[1]!.id === previous.bigBlind ? order[1]! : order[0]!
  const next = startHand({ seats, button: button.id, deck, absent })
  next.version = previous.version + 1
  next.topUps = Object.fromEntries(
    previous.players
      .filter((p) => topUp.includes(p.id))
      .map((p) => [p.id, rules.startingChips - p.stack]),
  )
  return next
}

export function legalActions(hand: Hand) {
  const actor = hand.players.find((p) => p.id === hand.turn)
  if (!actor) return null
  const call = Math.min(actor.stack, hand.highBet - actor.streetBet)
  const max = actor.streetBet + actor.stack
  const min = hand.highBet + hand.increment
  // Several successive short all-ins can jointly reopen a prior actor's raise option.
  const reopened = actor.actedAt === null || hand.highBet - actor.actedAt >= hand.increment
  const aggressive =
    max > hand.highBet && reopened && hand.players.some((p) => p !== actor && canBet(p))
  return {
    check: call === 0,
    fold: call > 0,
    call,
    allIn: call === actor.stack || aggressive,
    wager:
      aggressive && max >= min
        ? ({ move: hand.highBet === 0 ? 'bet' : 'raiseTo', min, max } as const)
        : null,
  }
}

function allowed(hand: Hand, command: Command) {
  const legal = legalActions(hand)!
  switch (command.move) {
    case 'check':
      return legal.check
    case 'fold':
      return legal.fold
    case 'call':
      return legal.call > 0
    case 'allIn':
      return legal.allIn
    case 'bet':
    case 'raiseTo':
      return (
        legal.wager?.move === command.move &&
        Number.isSafeInteger(command.amount) &&
        command.amount >= legal.wager.min &&
        command.amount <= legal.wager.max
      )
    default:
      return false
  }
}

export function timeoutMove(hand: Hand): Move | null {
  const options = legalActions(hand)
  return options ? { move: options.check ? 'check' : 'fold' } : null
}

function act(hand: Hand, actor: Player, command: Command) {
  switch (command.move) {
    case 'fold':
      actor.folded = true
      break
    case 'check':
      break
    case 'call':
      commit(actor, Math.min(actor.stack, hand.highBet - actor.streetBet))
      break
    case 'allIn':
      commit(actor, actor.stack)
      break
    case 'bet':
    case 'raiseTo':
      commit(actor, command.amount - actor.streetBet)
      break
  }
  const increase = actor.streetBet - hand.highBet
  if (increase > 0) {
    hand.increment = Math.max(hand.increment, increase)
    hand.highBet = actor.streetBet
  }
  actor.actedAt = hand.highBet
}

type Failure = 'INVALID_ACTION' | 'STALE_VERSION' | 'OUT_OF_TURN' | 'HAND_COMPLETE' | 'ID_CONFLICT'
export function applyAction(hand: Hand, seat: string, command: Command) {
  const reject = (error: Failure) => ({ ok: false as const, error, state: hand, debit: 0 })
  if (typeof command.id !== 'string' || !command.id.trim()) return reject('INVALID_ACTION')
  const wager = command.move === 'bet' || command.move === 'raiseTo'
  if (wager !== 'amount' in command) return reject('INVALID_ACTION')
  const previous = hand.receipts.find((r) => r.seat === seat && r.command.id === command.id)
  if (previous) {
    const old = previous.command
    if (
      old.version !== command.version ||
      old.move !== command.move ||
      ('amount' in old && (!('amount' in command) || old.amount !== command.amount))
    )
      return reject('ID_CONFLICT')
    return { ok: true as const, state: hand, receipt: structuredClone(previous), debit: 0 }
  }
  if (command.version !== hand.version) return reject('STALE_VERSION')
  if (hand.result) return reject('HAND_COMPLETE')
  if (hand.turn !== seat) return reject('OUT_OF_TURN')
  if (!allowed(hand, command)) return reject('INVALID_ACTION')
  const state = structuredClone(hand)
  const actor = state.players.find((p) => p.id === seat)!
  const before = actor.stack
  act(state, actor, command)
  const debit = before - actor.stack
  const receipt = { seat, command: structuredClone(command), debit }
  state.receipts.push(receipt)
  state.version++
  advance(state, seat)
  return { ok: true as const, state, receipt: structuredClone(receipt), debit }
}

export function viewFor(hand: Hand, seat: string | null) {
  if (seat !== null && !hand.players.some((p) => p.id === seat)) throw new Error('Unknown seat')
  return {
    version: hand.version,
    button: hand.button,
    smallBlind: hand.smallBlind,
    bigBlind: hand.bigBlind,
    turn: hand.turn,
    street: hand.street,
    board: [...hand.board],
    pot: hand.players.reduce((sum, p) => sum + p.committed, 0),
    legal: hand.turn === seat ? legalActions(hand) : null,
    players: hand.players.map((p) => ({
      id: p.id,
      stack: p.stack,
      folded: p.folded,
      sittingOut: p.hole.length === 0,
      committed: p.committed,
      streetBet: p.streetBet,
      ...(p.hole.length && (seat === p.id || (hand.result?.showdown && live(p)))
        ? { hole: [...p.hole] }
        : {}),
    })),
    result: structuredClone(hand.result),
  }
}
