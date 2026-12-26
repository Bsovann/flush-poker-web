# Phase 1 · Poker engine

A complete hand runs in memory for 2–6 seats. From the root on Node 24, run `npm ci` and then `npm run demo:hand`. This [scripted hand](scripts/demo-hand.ts) deals Alex two aces, plays all four betting rounds, awards 280 chips and rotates the button to Sam. The browser still shows the Phase 0 welcome page.

## Using the engine

- Supply seats in clockwise order with stable IDs and integer stacks. The [server dealer](apps/server/src/deal.ts) uses Node's secure random integers to select the initial button and shuffle a fresh deck. The [engine](packages/poker/src/hand.ts) takes an explicit button and deck for replay. Cards use rank then suit, such as `Th` for the ten of hearts. Deal from index zero, one card per seat per pass, with no burn cards.
- Keep the returned hand private. For each move, supply the authenticated seat separately from the command. The server must serialize actions for each table and replace its stored hand with the accepted state. A rejected command leaves the input unchanged.
- Use `viewFor(hand, seat)` for a fresh recipient view. It shows the recipient's hole cards and the live hands at showdown. It omits the remaining deck, internal action receipts and opponents' mucked cards. The current actor alone gets legal options.
- `legalActions` returns the immediate call cost, check/fold/all-in flags and an optional full wager range. Bet and raise amounts specify a street total. Use the explicit `allIn` move for a short wager. A player with no opponent able to respond may still owe a call. A short call is capped at the stack.
- Each command has a unique ID per seat per hand and the expected prior version. A matching retry returns the original receipt with zero additional debit. An ID reused for another command conflicts. The version advances once per accepted move, including automatic board progression, and again on the next deal. A timeout should use the version observed when the timer started and `timeoutMove` for that snapshot.
- At settlement, `result` lists each pot, eligible seats, winners, total awards, returned excess and live showdown ranks. Stacks already include these transfers, so never apply them again. Commitments and pot reset to zero. `nextHand` requires settlement, rotates the button, carries the roster and balances, records requested top-ups separately and skips absent or broke players. Pass current absences on each deal.

```ts
import { applyAction, viewFor } from '@flush/poker'
import { dealFirst } from './apps/server/src/deal.ts'

const hand = dealFirst([
  { id: 'A', stack: 2000 },
  { id: 'B', stack: 2000 },
])
const seat = hand.turn! // In this two-seat example the button acts first.
const reply = applyAction(hand, seat, { id: 'first-call', version: hand.version, move: 'call' })
if (reply.ok) console.log(viewFor(reply.state, seat).pot) // 40
```

## Checks and next steps

Run `npm test` for [rank and pot examples](tests/showdown.test.ts), [complete hands and seeded simulations](tests/engine.test.ts), and the Phase 0 checks. The simulations play 100 hands at each table size. They check card uniqueness, accounting and termination. Fixed deals separately check the exact winners, turn order and payouts.

Phase 2 will connect two browsers. The current engine trusts internal TypeScript inputs. The server must authenticate sessions, authorize table membership, validate wire commands, scope them to the correct table and hand, and send only the appropriate view. Receipts are in memory for one hand. Durable retry handling, room membership changes and restart recovery remain server work.
