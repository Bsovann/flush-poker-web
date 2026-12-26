const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const
const suits = ['c', 'd', 'h', 's'] as const
export type Card = `${(typeof ranks)[number]}${(typeof suits)[number]}`

export function createDeck(): Card[] {
  return suits.flatMap((suit) => ranks.map((rank) => `${rank}${suit}` as const))
}

const rankOrder = ranks.join('')
const validCards = new Set<string>(createDeck())
export function validateCards(
  cards: readonly string[],
  count: number,
): asserts cards is readonly Card[] {
  if (
    cards.length !== count ||
    new Set(cards).size !== count ||
    Array.from(cards).some((c) => !validCards.has(c))
  ) {
    throw new Error(`Expected ${count} distinct cards`)
  }
}

// The caller supplies a uniform integer in [0, bound). Tests can instead pass a fixed deck to startHand.
export function shuffleDeck(randomIndex: (bound: number) => number): Card[] {
  const deck = createDeck()
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1)
    if (!Number.isInteger(j) || j < 0 || j > i) throw new RangeError('Invalid shuffle index')
    const card = deck[i]!
    deck[i] = deck[j]!
    deck[j] = card
  }
  return deck
}

const categories = [
  'highCard',
  'pair',
  'twoPair',
  'threeOfAKind',
  'straight',
  'flush',
  'fullHouse',
  'fourOfAKind',
  'straightFlush',
] as const
export interface HandRank {
  category: (typeof categories)[number]
  tiebreak: number[]
}

// Positive means left wins. Equal categories always have the same comparison vector length.
export function compareRanks(left: HandRank, right: HandRank): number {
  const category = categories.indexOf(left.category) - categories.indexOf(right.category)
  if (category) return category
  for (const [i, value] of left.tiebreak.entries()) {
    const diff = value - right.tiebreak[i]!
    if (diff) return diff
  }
  return 0
}

function scoreFive(cards: Card[]): HandRank {
  const counts = new Map<number, number>()
  for (const card of cards) {
    const value = rankOrder.indexOf(card[0]!) + 2
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  // Multiplicity first puts the made hand before its kickers, including both pairs.
  const values = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || b - a)
  const first = counts.get(values[0]!)
  const second = counts.get(values[1]!)
  const flush = cards.every((c) => c[1] === cards[0]![1])
  const wheel = values.join(',') === '14,5,4,3,2'
  if (values.length === 5 && (wheel || values[0]! - values[4]! === 4)) {
    return { category: flush ? 'straightFlush' : 'straight', tiebreak: [wheel ? 5 : values[0]!] }
  }
  let category: HandRank['category'] = 'highCard'
  if (first === 4) category = 'fourOfAKind'
  else if (first === 3 && second === 2) category = 'fullHouse'
  else if (flush) category = 'flush'
  else if (first === 3) category = 'threeOfAKind'
  else if (first === 2) category = second === 2 ? 'twoPair' : 'pair'
  return { category, tiebreak: values }
}

// With seven cards, omitting each pair covers exactly 21 five-card hands.
export function bestFive(cards: readonly string[]): HandRank {
  validateCards(cards, 7)
  let best: HandRank | undefined
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 7; j++) {
      const rank = scoreFive(cards.filter((_, k) => k !== i && k !== j))
      if (!best || compareRanks(rank, best) > 0) best = rank
    }
  }
  return best!
}
