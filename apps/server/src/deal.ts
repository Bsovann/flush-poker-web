import { randomInt } from 'node:crypto'
import {
  eligibleSeats,
  nextHand,
  shuffleDeck,
  startHand,
  type BetweenHands,
  type Hand,
  type Seat,
} from '@flush/poker'

// Keep entropy at the server boundary so the same rules can replay fixed deals.
export function dealFirst(seats: readonly Seat[], absent: readonly string[] = []) {
  const eligible = eligibleSeats(seats, absent)
  if (eligible.length < 2) throw new Error('Need two eligible seats')
  const button = eligible[randomInt(eligible.length)]!.id
  return startHand({ seats, absent, button, deck: shuffleDeck(randomInt) })
}
export function dealNext(previous: Hand, options?: BetweenHands) {
  return nextHand(previous, shuffleDeck(randomInt), options)
}
