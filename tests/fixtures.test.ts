import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { z } from 'zod'

function fixture(name: string): unknown {
  const url = new URL(`./fixtures/${name}.json`, import.meta.url)
  return JSON.parse(readFileSync(url, 'utf8'))
}

const chips = z.int().nonnegative()
const seat = z.enum(['A', 'B'])
const balances = z.strictObject({ A: chips, B: chips })
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/)
const pair = z.tuple([card, card])
const showdown = z
  .strictObject({
    board: z.array(card).length(5),
    hole: z.strictObject({ A: pair, B: pair }),
    pot: z.int().positive(),
    expected: z.strictObject({
      winners: z.array(seat).min(1).max(2),
      awards: balances,
      reason: z.string().min(1),
    }),
  })
  .refine(
    ({ board, hole }) => new Set([...board, ...hole.A, ...hole.B]).size === 9,
    'Duplicate card',
  )
  .refine(({ pot, expected }) => expected.awards.A + expected.awards.B === pot, 'Unbalanced awards')

const deals = z
  .strictObject({
    pairOverHighCard: showdown,
    kingKicker: showdown,
    royalFlushOnBoard: showdown,
  })
  .parse(fixture('showdowns'))

test('the reviewed winners receive the full pot, split equally for a tie', () => {
  expect(deals.pairOverHighCard.expected.winners).toEqual(['A'])
  expect(deals.kingKicker.expected.winners).toEqual(['A'])
  expect(deals.royalFlushOnBoard.expected.winners).toEqual(['A', 'B'])
  for (const { pot, expected } of Object.values(deals)) {
    for (const winner of expected.winners) {
      expect(expected.awards[winner]).toBe(pot / expected.winners.length)
    }
  }
})

test('reject malformed ranks, a card shared across seats and missing chips', () => {
  const deal = deals.kingKicker
  const replaceA = (value: string) => ({ ...deal, hole: { ...deal.hole, A: [value, 'Kc'] } })
  expect(showdown.safeParse(replaceA('1d')).success).toBe(false)
  expect(showdown.safeParse(replaceA(deal.hole.B[0])).success).toBe(false)
  expect(showdown.safeParse({ ...deal, pot: deal.pot + 1 }).success).toBe(false)
})

test('the main pot, side pot and unmatched return account for every contribution', () => {
  const ledger = balances.extend({ C: chips })
  const pot = z.strictObject({ amount: chips, eligible: z.array(z.enum(['A', 'B', 'C'])) })
  const { committed, expected } = z
    .strictObject({
      committed: ledger,
      expected: z.strictObject({ returned: ledger, main: pot, side: pot }),
    })
    .parse(fixture('pots'))
  const { returned, main, side } = expected
  expect(committed).toEqual({ A: 50, B: 100, C: 200 })
  expect(main).toEqual({ amount: 150, eligible: ['A', 'B', 'C'] })
  expect(side).toEqual({ amount: 100, eligible: ['B', 'C'] })
  expect(returned).toEqual({ A: 0, B: 0, C: 100 })
  expect(main.amount + side.amount + returned.A + returned.B + returned.C).toBe(
    committed.A + committed.B + committed.C,
  )
})

const version = z.int().nonnegative()
const state = z
  .strictObject({
    street: z.enum(['preflop', 'flop']),
    turn: seat,
    version,
    stacks: balances,
    pot: chips,
  })
  .refine(({ stacks, pot }) => stacks.A + stacks.B + pot === 4000, 'Unbalanced table')

const command = { id: z.string().min(1), version }
const accepted = {
  sessionSeat: seat,
  expected: z.strictObject({ acceptedId: z.string().min(1), debit: chips, state }),
}
const raise = z.strictObject({
  ...accepted,
  command: z.strictObject({ ...command, move: z.literal('raiseTo'), amount: z.int().positive() }),
})
const call = z.strictObject({
  ...accepted,
  command: z.strictObject({ ...command, move: z.literal('call') }),
})

// Each example starts independently from the same heads-up blind postings.
const { button, blinds, afterBlinds, legal, droppedAcknowledgment, outOfTurn } = z
  .strictObject({
    button: seat,
    blinds: balances,
    afterBlinds: state,
    legal: z.tuple([raise, call]),
    droppedAcknowledgment: z.tuple([call, call]),
    outOfTurn: z.strictObject({
      sessionSeat: seat,
      command: z.strictObject({ ...command, move: z.literal('check') }),
      expected: z.strictObject({ error: z.literal('OUT_OF_TURN'), debit: z.literal(0), state }),
    }),
  })
  .parse(fixture('betting'))

test('button posts the small blind and acts first, raise and call balance before the flop', () => {
  expect(button).toBe('A')
  expect(blinds).toEqual({ A: 10, B: 20 })
  expect(afterBlinds.street).toBe('preflop')
  expect(afterBlinds.turn).toBe(button)
  expect(afterBlinds.stacks).toEqual({ A: 2000 - blinds.A, B: 2000 - blinds.B })
  expect(afterBlinds.pot).toBe(blinds.A + blinds.B)
  expect(legal[0].expected.state).toMatchObject({ street: 'preflop', turn: 'B' })
  let previous = afterBlinds
  for (const { sessionSeat, command, expected } of legal) {
    expect(sessionSeat).toBe(previous.turn)
    expect(command.version).toBe(previous.version)
    expect(expected.acceptedId).toBe(command.id)
    expect(expected.state.version).toBe(previous.version + 1)
    expect(expected.debit).toBe(legal[0].command.amount - blinds[sessionSeat])
    expect(expected.state.stacks[sessionSeat]).toBe(previous.stacks[sessionSeat] - expected.debit)
    expect(expected.state.pot).toBe(previous.pot + expected.debit)
    previous = expected.state
  }
  expect(previous).toMatchObject({ street: 'flop', turn: 'B', pot: 120 })
})

test('a retried call keeps the same receipt and charges the caller only once', () => {
  const [first, retry] = droppedAcknowledgment
  expect(first.sessionSeat).toBe(afterBlinds.turn)
  expect(first.command.version).toBe(afterBlinds.version)
  expect(first.expected.acceptedId).toBe(first.command.id)
  expect(first.expected.debit).toBe(10)
  expect(first.expected.state).toMatchObject({
    street: 'preflop',
    turn: 'B',
    version: afterBlinds.version + 1,
  })
  expect(first.expected.state.stacks.A).toBe(afterBlinds.stacks.A - first.expected.debit)
  expect(first.expected.state.pot).toBe(afterBlinds.pot + first.expected.debit)
  expect(retry).toEqual({ ...first, expected: { ...first.expected, debit: 0 } })
})

test('an out-of-turn check at the current version leaves the whole snapshot unchanged', () => {
  expect(outOfTurn.sessionSeat).not.toBe(afterBlinds.turn)
  expect(outOfTurn.command.version).toBe(afterBlinds.version)
  expect(outOfTurn.expected.state).toEqual(afterBlinds)
})
