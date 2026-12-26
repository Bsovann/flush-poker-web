import { expect, test } from 'vitest'
import {
  bestFive,
  compareRanks,
  createDeck,
  shuffleDeck,
  buildPots,
  startHand,
  applyAction,
} from '@flush/poker'
import showdowns from './fixtures/showdowns.json'
import pots from './fixtures/pots.json'

test('deck is complete and shuffle uses descending bounds', () => {
  const bounds: number[] = []
  const deck = shuffleDeck((n) => {
    bounds.push(n)
    return 0
  })
  expect(bounds).toEqual(Array.from({ length: 51 }, (_, i) => 52 - i))
  expect(new Set(deck)).toEqual(new Set(createDeck()))
  expect(deck[0]).toBe('3c')
  expect(deck[51]).toBe('2c')
  expect(() => shuffleDeck((n) => n)).toThrow()
})

const ranking = [
  ['As Kd 9h 8s 6c 4d 2h', 'highCard', [14, 13, 9, 8, 6]],
  ['As Ad 9h 8s 6c 4d 2h', 'pair', [14, 9, 8, 6]],
  ['As Ad 9h 9s 6c 6d 2h', 'twoPair', [14, 9, 6]],
  ['As Ad Ah 8s 6c 4d 2h', 'threeOfAKind', [14, 8, 6]],
  ['As 2d 3h 4s 5c 5d 2h', 'straight', [5]],
  ['As 2d 3h 4s 5c 6d 2h', 'straight', [6]],
  ['As Ks Qs 8s 6s 4s 2s', 'flush', [14, 13, 12, 8, 6]],
  ['As Ad Ah Ks Kc Kd 2h', 'fullHouse', [14, 13]],
  ['As Ad Ah Ac Ks 4d 2h', 'fourOfAKind', [14, 13]],
  ['As 2s 3s 4s 5s 5d 2h', 'straightFlush', [5]],
  ['As Ks Qs Js Ts 4d 2h', 'straightFlush', [14]],
] as const
test.each(ranking)('%s makes %s', (cards, category, tiebreak) => {
  expect(bestFive(cards.split(' '))).toEqual({ category, tiebreak })
})
test('stronger categories and higher straights win, regardless of input order', () => {
  const ranked = ranking.map(([cards]) => bestFive(cards.split(' ').reverse()))
  for (let i = 1; i < ranked.length; i++)
    expect(compareRanks(ranked[i]!, ranked[i - 1]!)).toBeGreaterThan(0)
})
test('a flush plus a mixed-suit straight is not a straight flush', () => {
  expect(bestFive('As Ks Qs 8s 6s Jd Th'.split(' ')).category).toBe('flush')
})
test.each(['As As Qs 8s 6s Jd Th', 'Ac Kd', 'Ac Kd 3s 4s 5c 6d Xh'])(
  'reject malformed deal %s',
  (cards) => {
    expect(() => bestFive(cards.split(' '))).toThrow()
  },
)

test.each(Object.entries(showdowns))('play fixture through showdown: %s', (_, deal) => {
  const {
    hole: { A, B },
    board,
    pot,
    expected,
  } = deal
  const top = [B[0]!, A[0]!, B[1]!, A[1]!, ...board]
  const deck = [...top, ...createDeck().filter((c) => !top.includes(c))]
  // Both seats are all in after the button completes the blind.
  const hand = startHand({
    seats: ['A', 'B'].map((id) => ({ id, stack: pot / 2 })),
    button: 'A',
    deck,
  })
  const final = applyAction(hand, 'A', { id: 'call', version: 1, move: 'call' }).state
  expect(final.board).toEqual(board)
  expect(final.result?.awards).toEqual(expected.awards)
  expect(final.result?.pots[0]?.winners.slice().sort()).toEqual(expected.winners)
})

test('the uncalled layer is refunded even when the deepest stack loses', () => {
  const { committed, expected } = pots
  const players = Object.entries(committed).map(([id, committed]) => ({
    id,
    committed,
    folded: false,
  }))
  expect(buildPots(players)).toEqual({
    returned: expected.returned,
    pots: [expected.main, expected.side],
  })
})
