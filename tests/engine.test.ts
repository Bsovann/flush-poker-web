import { expect, test } from 'vitest'
import {
  applyAction,
  createDeck,
  legalActions,
  nextHand,
  shuffleDeck,
  startHand,
  timeoutMove,
  viewFor,
  type Command,
  type Hand,
  type Move,
} from '@flush/poker'
import { dealFirst, dealNext } from '../apps/server/src/deal.ts'
import betting from './fixtures/betting.json'

const seats = (...stacks: number[]) => stacks.map((stack, i) => ({ id: 'ABCDEF'[i]!, stack }))
function deal(stacks = [2000, 2000], prefix = '') {
  const top = prefix ? prefix.split(' ') : []
  const deck = [...top, ...createDeck().filter((c) => !top.includes(c))]
  return startHand({ seats: seats(...stacks), button: 'A', deck })
}
function play(hand: Hand, ...moves: (Move | 'call' | 'check' | 'fold' | 'allIn')[]) {
  for (const move of moves) {
    const cmd = {
      id: String(hand.version),
      version: hand.version,
      ...(typeof move === 'string' ? { move } : move),
    }
    const outcome = applyAction(hand, hand.turn!, cmd)
    if (!outcome.ok) throw new Error(`${hand.street} ${hand.turn} ${cmd.move}: ${outcome.error}`)
    hand = outcome.state
  }
  return hand
}
function snapshot(hand: Hand) {
  const { turn, version, street, pot, players } = viewFor(hand, 'A')
  return {
    turn,
    version,
    street,
    pot,
    stacks: Object.fromEntries(players.map((p) => [p.id, p.stack])),
  }
}
test.each(['legal', 'droppedAcknowledgment'] as const)('betting fixture %s', (scenario) => {
  let hand = deal()
  expect(snapshot(hand)).toEqual(betting.afterBlinds)
  for (const { sessionSeat, command, expected } of betting[scenario]) {
    const outcome = applyAction(hand, sessionSeat, command as Command)
    expect(outcome).toMatchObject({
      ok: true,
      receipt: { command: { id: expected.acceptedId } },
      debit: expected.debit,
    })
    hand = outcome.state
    expect(snapshot(hand)).toEqual(expected.state)
  }
})
test('out-of-turn, malformed, stale and conflicting commands preserve input', () => {
  const hand = deal()
  const copy = structuredClone(hand)
  const { sessionSeat, command, expected } = betting.outOfTurn
  const early = applyAction(hand, sessionSeat, command as Command)
  expect(early).toMatchObject({ ok: false, error: expected.error, debit: 0 })
  expect(snapshot(early.state)).toEqual(expected.state)
  for (const move of [
    { move: 'check' },
    { move: 'bet', amount: 40 },
    ...[0, 39, 40.5, NaN, 2001].map((amount) => ({ move: 'raiseTo', amount })),
  ]) {
    const rejected = applyAction(hand, 'A', { id: 'x', version: 1, ...move } as Command)
    expect(rejected).toMatchObject({ ok: false, error: 'INVALID_ACTION', debit: 0 })
    expect(rejected.state).toBe(hand)
  }
  const called = play(hand, 'call')
  expect(applyAction(called, 'B', { move: 'check', id: 'z', version: 1 })).toMatchObject({
    error: 'STALE_VERSION',
  })
  expect(applyAction(called, 'A', { move: 'fold', id: '1', version: 1 })).toMatchObject({
    error: 'ID_CONFLICT',
  })
  expect(hand).toEqual(copy)
})
test('two complete deals rotate the button and preserve stacks and turn order', () => {
  const hand = deal([2000, 2000], 'Kd Ac Qs Ah 2s 5h 9d 8c Jd')
  expect(hand.players.map((p) => p.hole)).toEqual([
    ['Ac', 'Ah'],
    ['Kd', 'Qs'],
  ])
  const limped = play(hand, 'call')
  expect(legalActions(limped)).toMatchObject({ check: true, wager: { min: 40, max: 2000 } })
  const flop = play(limped, 'check')
  expect(flop).toMatchObject({ turn: 'B', street: 'flop', board: ['2s', '5h', '9d'] })
  expect(legalActions(flop)?.wager).toEqual({ move: 'bet', min: 20, max: 1980 })
  const turn = play(flop, { move: 'bet', amount: 40 }, 'call')
  expect(turn).toMatchObject({ turn: 'B', street: 'turn', board: ['2s', '5h', '9d', '8c'] })
  const river = play(turn, 'check', 'check')
  expect(river).toMatchObject({ turn: 'B', street: 'river' })
  const done = play(river, 'check', 'check')
  expect(done.result?.awards).toEqual({ A: 120, B: 0 })
  expect(snapshot(done)).toMatchObject({
    pot: 0,
    turn: null,
    street: 'complete',
    stacks: { A: 2060, B: 1940 },
  })
  expect(legalActions(done)).toBeNull()
  expect(
    applyAction(done, 'A', { move: 'check', id: 'done', version: done.version }),
  ).toMatchObject({ error: 'HAND_COMPLETE' })
  const next = nextHand(done, createDeck())
  expect(next).toMatchObject({
    button: 'B',
    smallBlind: 'B',
    bigBlind: 'A',
    turn: 'B',
    version: done.version + 1,
  })
  expect(snapshot(next).stacks).toEqual({ A: 2040, B: 1930 })
  expect(play(next, 'fold').result?.showdown).toBe(false)
})
test('fold wins immediately, including the refund, without exposing the winner', () => {
  const raised = play(deal(), { move: 'raiseTo', amount: 60 })
  expect(legalActions(raised)?.wager?.min).toBe(100)
  expect(timeoutMove(raised)).toEqual({ move: 'fold' })
  const done = play(raised, 'fold')
  expect(done.board).toEqual([])
  expect(done.result).toMatchObject({
    awards: { A: 40, B: 0 },
    returned: { A: 40, B: 0 },
    ranks: {},
    showdown: false,
  })
  expect(viewFor(done, 'B').players[0]).not.toHaveProperty('hole')
  expect(timeoutMove(done)).toBeNull()
})
test('recipient sees only permitted cards and actions, even after folds and showdown', () => {
  const hand = deal([100, 100, 100])
  const view = viewFor(hand, 'B')
  expect(view.legal).toBeNull()
  expect(viewFor(hand, 'A').legal?.call).toBe(20)
  expect(view).not.toHaveProperty('deck')
  expect(view).not.toHaveProperty('receipts')
  expect(view.players.map((p) => p.hole)).toEqual([undefined, ['2c', '5c'], undefined])
  view.players[1]!.hole!.pop()
  expect(hand.players[1]!.hole).toHaveLength(2)
  expect(() => viewFor(hand, 'X')).toThrow()
  const final = play(hand, 'fold', 'allIn', 'call')
  const after = viewFor(final, 'C')
  expect(after.players.map((p) => p.hole)).toEqual([undefined, ['2c', '5c'], ['3c', '6c']])
  expect(Object.keys(after.result!.ranks)).toEqual(['B', 'C'])
})
test('short raises reopen betting cumulatively, with the last full increment preserved', () => {
  const hand = play(deal([200, 500, 500, 500, 140]), 'call', 'call', 'call', 'call', 'check')
  // Postflop B bets 100, C calls, D calls, E has 120 and A has 180 left.
  const flop = play(hand, { move: 'bet', amount: 100 }, 'call', 'call', 'allIn', 'allIn')
  expect(legalActions(flop)).toEqual({
    call: 80,
    fold: true,
    check: false,
    wager: null,
    allIn: false,
  })
  expect(applyAction(flop, 'B', { id: 'no', version: flop.version, move: 'allIn' })).toMatchObject({
    error: 'INVALID_ACTION',
  })
  const reopened = play(
    deal([220, 500, 500, 500, 160]),
    'call',
    'call',
    'call',
    'call',
    'check',
    { move: 'bet', amount: 100 },
    'call',
    'call',
    'allIn',
    'allIn',
  )
  expect(legalActions(reopened)?.wager).toEqual({ move: 'raiseTo', min: 300, max: 480 })
})
test('unacted seats can raise over a short all-in', () => {
  const hand = play(deal([500, 500, 500, 60, 75]), 'allIn', 'allIn')
  expect(legalActions(hand)?.wager?.min).toBe(115)
})
test('partial blinds, nominal bring-in and no empty side betting', () => {
  const hand = deal([100, 100, 15])
  expect(legalActions(hand)?.call).toBe(20)
  expect(play(hand, 'fold').turn).toBe('B')
  expect(legalActions(play(hand, 'fold'))).toEqual({
    call: 5,
    check: false,
    fold: true,
    allIn: false,
    wager: null,
  })
  expect(play(hand, 'fold', 'call').result?.showdown).toBe(true)
  expect(deal([5, 200]).result?.returned).toEqual({ A: 0, B: 15 })
  expect(deal([100, 8]).result?.returned).toEqual({ A: 2, B: 0 })
})
test('three-way all-in pays separate main and side winners without an extra bet', () => {
  const hand = deal([50, 100, 200], 'Kc Qc Ac Kd Qd Ad 2h 4h 6s 8s Jh')
  const done = play(hand, 'allIn', 'allIn')
  // C must still decide whether to call the last 80. An overbet is disallowed.
  expect(legalActions(done)).toMatchObject({ call: 80, allIn: false, wager: null })
  const final = play(done, 'call')
  expect(final.result?.awards).toEqual({ A: 150, B: 100, C: 0 })
  expect(snapshot(final).stacks).toEqual({ A: 150, B: 100, C: 100 })
  expect(final.board).toHaveLength(5)
})
test('odd chip goes to first tied winner left of the button, folded money stays in', () => {
  const hand = deal([101, 101, 101], '2c 3c 4c 5c 6c 7c Ts Js Qs Ks As')
  const final = play(
    hand,
    { move: 'raiseTo', amount: 41 },
    'call',
    'call',
    { move: 'bet', amount: 20 },
    'fold',
    'call',
    'check',
    'check',
    'check',
    'check',
  )
  expect(final.result?.awards).toEqual({ A: 81, B: 82, C: 0 })
  expect(final.result?.pots).toHaveLength(1)
})
test('busted and absent seats sit out, rebuys occur between hands and heads-up avoids a repeat big blind', () => {
  const initial = deal([100, 100, 100], 'Kc Qc Ac Kd Qd Ad 2h 4h 6s 8s Jh')
  expect(() => nextHand(initial, createDeck())).toThrow()
  const done = play(initial, 'allIn', 'call', 'fold')
  expect(done.players[1]!.stack).toBe(0)
  const next = nextHand(done, createDeck())
  expect(next.bigBlind).toBe('A')
  expect(next.players[1]!.hole).toEqual([])
  expect(() => nextHand(done, createDeck(), { absent: ['A'] })).toThrow()
  const rebuy = nextHand(done, createDeck(), { topUp: ['B'], absent: ['C'] })
  expect(rebuy.topUps).toEqual({ B: 2000 })
  expect(rebuy.players[2]!.hole).toEqual([])
  expect(rebuy.players[1]!.hole).toHaveLength(2)
})
test('new heads-up button moves to the old big blind if the old small blind remains', () => {
  const done = play(deal([100, 100, 100]), 'fold', 'fold')
  const next = nextHand(done, createDeck(), { absent: ['A'] })
  expect(next).toMatchObject({ button: 'C', bigBlind: 'B' })
})
test('server deals use complete unique decks and rotate on the next hand', () => {
  const first = dealFirst(seats(2000, 2000))
  expect(new Set([...first.deck, ...first.players.flatMap((p) => p.hole)])).toEqual(
    new Set(createDeck()),
  )
  expect(dealNext(play(first, 'fold')).button).not.toBe(first.button)
})

test('deep stack shoves first and gets only the uncalled 100 back', () => {
  const final = play(
    deal([200, 100, 50], 'Kc Ac Qc Kd Ad Qd 2h 4h 6s 8s Jh'),
    'allIn',
    'call',
    'call',
  )
  expect(final.result).toMatchObject({
    awards: { A: 0, B: 100, C: 150 },
    returned: { A: 100, B: 0, C: 0 },
  })
  expect(snapshot(final).stacks).toEqual({ A: 100, B: 100, C: 150 })
})

test('a short opening all-in is the only wager below the minimum', () => {
  const flop = play(deal([200, 28, 200]), 'call', 'call', 'check')
  expect(legalActions(flop)).toMatchObject({ wager: null, allIn: true })
  expect(
    applyAction(flop, 'B', { id: 'small', version: flop.version, move: 'bet', amount: 8 }),
  ).toMatchObject({ error: 'INVALID_ACTION' })
  const short = play(flop, 'allIn')
  expect(legalActions(short)).toMatchObject({ call: 8, wager: { min: 28 } })
})

test('timeout races an action, and retrying the last action never settles twice', () => {
  const called = play(deal(), 'call')
  expect(timeoutMove(called)).toEqual({ move: 'check' })
  const checked = play(called, 'check')
  expect(
    applyAction(checked, 'B', { id: 'timer', move: 'check', version: called.version }),
  ).toMatchObject({ error: 'STALE_VERSION' })
  const done = play(checked, { move: 'bet', amount: 50 }, 'fold')
  const last = done.receipts.at(-1)!
  const retry = applyAction(done, last.seat, last.command)
  expect(retry).toMatchObject({ ok: true, debit: 0, receipt: last })
  expect(retry.state).toBe(done)
})

test('invalid deals are rejected before blinds are posted', () => {
  const base = { button: 'A', seats: seats(2000, 2000), deck: createDeck() }
  for (const bad of [
    { button: 'C' },
    { absent: ['B'] },
    { deck: createDeck().fill('As') },
    { deck: createDeck().slice(1) },
    { seats: seats(10, 0) },
    { seats: seats(-1, 100, 20) },
    { seats: seats(20.5, 100) },
    { seats: seats(1, 2, 3, 4, 5, 6, 7) },
    { seats: [base.seats[0]!, base.seats[0]!] },
  ])
    expect(() => startHand({ ...base, ...bad })).toThrow()
})

test.each([2, 3, 4, 5, 6])('%i seats: 100 reproducible hands conserve chips and cards', (count) => {
  let seed = count
  function draw(bound: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * bound)
  }
  for (let i = 0; i < 100; i++) {
    const stacks = Array.from({ length: count }, () => 1 + draw(500))
    const total = stacks.reduce((a, b) => a + b)
    const players = seats(...stacks)
    let hand = startHand({
      seats: players,
      button: players[draw(count)]!.id,
      deck: shuffleDeck(draw),
    })
    for (;;) {
      const cards = [...hand.deck, ...hand.board, ...hand.players.flatMap((p) => p.hole)]
      expect(cards.length).toBe(52)
      expect(new Set(cards).size).toBe(52)
      expect(
        hand.players.every((p) => p.stack >= 0 && p.committed >= 0 && Number.isInteger(p.stack)),
      ).toBe(true)
      expect(hand.players.reduce((sum, p) => sum + p.stack + p.committed, 0)).toBe(total)
      if (hand.result) {
        for (const pot of hand.result.pots) {
          expect(pot.winners.length).toBeGreaterThan(0)
          for (const id of pot.winners) expect(pot.eligible).toContain(id)
        }
        break
      }
      expect(hand.version).toBeLessThan(200)
      const legal = legalActions(hand)!
      const moves: Move[] = [{ move: legal.check ? 'check' : 'call' }]
      if (legal.fold) moves.push({ move: 'fold' })
      if (legal.allIn) moves.push({ move: 'allIn' })
      if (legal.wager) {
        const { min, max, move } = legal.wager
        moves.push({ move, amount: min + draw(max - min + 1) })
      }
      hand = play(hand, moves[draw(moves.length)]!)
    }
  }
})
