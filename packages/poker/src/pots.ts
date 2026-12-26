import { bestFive, compareRanks, type Card, type HandRank } from './cards.ts'

interface Contribution {
  id: string
  committed: number
  folded: boolean
}
interface Pot {
  amount: number
  eligible: string[]
}

export function buildPots(players: readonly Contribution[]) {
  if (
    new Set(players.map((p) => p.id)).size !== players.length ||
    players.some((p) => !Number.isSafeInteger(p.committed) || p.committed < 0) ||
    !Number.isSafeInteger(players.reduce((sum, p) => sum + p.committed, 0))
  ) {
    throw new Error('Invalid contributions')
  }
  const pots: Pot[] = []
  const returned = Object.fromEntries(players.map((p) => [p.id, 0]))
  const levels = [...new Set(players.map((p) => p.committed))].sort((a, b) => a - b)
  let previous = 0
  for (const level of levels) {
    if (!level) continue
    const contributors = players.filter((p) => p.committed >= level)
    const amount = (level - previous) * contributors.length
    previous = level
    if (contributors.length === 1) {
      returned[contributors[0]!.id] = amount
      continue
    }
    const eligible = contributors.filter((p) => !p.folded).map((p) => p.id)
    if (!eligible.length) throw new Error('No eligible winner for pot')
    // Folded chips can change the layer size without changing the contenders.
    // Split once per distinct pot so dead money cannot create extra odd chips.
    const last = pots.at(-1)
    if (last && last.eligible.length === eligible.length) last.amount += amount
    else pots.push({ amount, eligible })
  }
  return { pots, returned }
}

interface Contender extends Contribution {
  hole: Card[]
}

// Input order is clockwise from the button's left, including for odd chips.
export function settle(players: Contender[], board: Card[]) {
  const { pots, returned } = buildPots(players)
  const live = players.filter((p) => !p.folded)
  const showdown = live.length > 1
  const ranks: Record<string, HandRank> = showdown
    ? Object.fromEntries(live.map((p) => [p.id, bestFive([...board, ...p.hole])]))
    : {}
  const awards = Object.fromEntries(players.map((p) => [p.id, 0]))
  const paid = pots.map((pot) => {
    const winners: string[] = []
    for (const id of pot.eligible) {
      const comparison = winners.length ? compareRanks(ranks[id]!, ranks[winners[0]!]!) : 1
      if (comparison > 0) winners.length = 0
      if (comparison >= 0) winners.push(id)
    }
    const share = Math.floor(pot.amount / winners.length)
    winners.forEach((id, i) => {
      awards[id] = awards[id]! + share + Number(i < pot.amount % winners.length)
    })
    return { ...pot, winners }
  })
  return { showdown, ranks, pots: paid, awards, returned }
}
