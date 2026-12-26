// A repeatable example for the terminal. Live games use the server's secure dealer.
import { applyAction, createDeck, nextHand, startHand, viewFor, type Move } from '@flush/poker'

const top = 'Kd Ac Qs Ah 2s 5h 9d 8c Jd'.split(' ')
let hand = startHand({
  seats: ['Alex', 'Sam'].map((id) => ({ id, stack: 2000 })),
  button: 'Alex',
  deck: [...top, ...createDeck().filter((card) => !top.includes(card))],
})
const moves: Move[] = [
  { move: 'raiseTo', amount: 60 },
  { move: 'call' },
  { move: 'check' },
  { move: 'bet', amount: 80 },
  { move: 'call' },
  { move: 'check' },
  { move: 'check' },
  { move: 'check' },
  { move: 'check' },
]
console.log('Heads-up · 10/20 · 2,000 chips each · Alex on the button')
for (const action of moves) {
  const { street, turn, board, version, pot } = viewFor(hand, 'Alex')
  if (!turn) throw new Error('Unexpected end of hand')
  const amount = 'amount' in action ? ' ' + action.amount : ''
  console.log(
    street.padEnd(8),
    board.join(' ').padEnd(15),
    'pot',
    pot,
    '·',
    turn,
    action.move + amount,
  )
  const result = applyAction(hand, turn, { ...action, version, id: String(version) })
  if (!result.ok) throw new Error(result.error)
  hand = result.state
}
const final = viewFor(hand, 'Alex')
if (!final.result?.showdown) throw new Error('Expected showdown')
for (const player of final.players) {
  console.log(
    player.id,
    player.hole?.join(' '),
    final.result.ranks[player.id]!.category,
    '· won',
    final.result.awards[player.id],
    '· stack',
    player.stack,
  )
}
console.log('Next button:', nextHand(hand, createDeck()).button)
