import { z } from 'zod'

export const roomIdSchema = z.string().regex(/^[a-f0-9]{24}$/)
export const inviteSchema = z.string().regex(/^[a-f0-9]{48}$/)
const name = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const createSchema = z.strictObject({ name, hostCode: z.string().max(128).optional() })
export const betaConfigSchema = z.strictObject({ hostCodeRequired: z.boolean() })
export const joinSchema = z.strictObject({ name, invite: inviteSchema })
export const entrySchema = z.strictObject({ room: roomIdSchema })
export const errorSchema = z.strictObject({ type: z.literal('error'), message: z.string() })

const chips = z.int().nonnegative()
export const seatIds = ['A', 'B', 'C', 'D', 'E', 'F'] as const
const seat = z.enum(seatIds)
export type SeatId = z.infer<typeof seat>
export const reactionIcons = ['👏', '🎉', '😮', '🤝'] as const
const icon = z.enum(reactionIcons)
export const reactionSchema = z.strictObject({ type: z.literal('reaction'), seat, icon })
export type Reaction = z.infer<typeof reactionSchema>
const wager = z.enum(['bet', 'raiseTo'])
const action = z.union([
  z.strictObject({ move: z.enum(['fold', 'check', 'call', 'allIn']) }),
  z.strictObject({ move: wager, amount: chips }),
])
const command = z.strictObject({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  version: chips,
  action,
})
export const requestSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('rotate') }),
  z.strictObject({ type: z.literal('sitOut'), value: z.boolean() }),
  z.strictObject({ type: z.literal('rebuy') }),
  z.strictObject({ type: z.literal('transfer'), seat }),
  z.strictObject({ type: z.literal('claim') }),
  z.strictObject({ type: z.literal('react'), icon }),
  z.strictObject({ type: z.literal('deal'), hand: chips }),
  z.strictObject({ type: z.literal('play'), hand: chips, command }),
])
// Bare requests remain valid for clients that only expect broadcasts and errors.
const requestId = z.int().positive()
export const requestFrameSchema = z.union([
  requestSchema,
  z.strictObject({ requestId, request: requestSchema }),
])
export const ackSchema = z.strictObject({
  type: z.literal('ack'),
  requestId,
  error: z.string().optional(),
})
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/)
const legal = z.strictObject({
  fold: z.boolean(),
  check: z.boolean(),
  call: chips,
  allIn: z.boolean(),
  wager: z.strictObject({ move: wager, min: chips, max: chips }).nullable(),
})
const category = z.enum([
  'highCard',
  'pair',
  'twoPair',
  'threeOfAKind',
  'straight',
  'flush',
  'fullHouse',
  'fourOfAKind',
  'straightFlush',
])
const player = z.strictObject({
  id: seat,
  name,
  online: z.boolean(),
  sittingOut: z.boolean(),
  inHand: z.boolean(),
  stack: chips,
  streetBet: chips,
  folded: z.boolean(),
  hole: z.array(card).length(2).optional(),
  award: chips,
  refund: chips,
  rank: category.optional(),
})
export const snapshotSchema = z
  .strictObject({
    type: z.literal('table'),
    version: z.literal(2),
    you: seat,
    host: seat,
    deadline: chips.nullable(),
    serverTime: chips,
    hand: chips,
    revision: chips,
    invite: inviteSchema.optional(),
    players: z.array(player).min(1).max(seatIds.length),
    button: seat.nullable(),
    turn: seat.nullable(),
    street: z.enum(['waiting', 'preflop', 'flop', 'turn', 'river', 'complete']),
    board: z.array(card).max(5),
    pot: chips,
    payouts: z.array(z.strictObject({ amount: chips, winners: z.array(seat).min(1) })),
    legal: legal.nullable(),
    blinds: z.tuple([chips, chips]),
    buyIn: chips,
    lastMove: z.strictObject({ seat, action }).nullable(),
  })
  .superRefine((view, ctx) => {
    for (const player of view.players) {
      if (
        player.id !== view.you &&
        player.hole &&
        (view.street !== 'complete' || !player.rank || player.folded)
      ) {
        ctx.addIssue({ code: 'custom', message: 'Unexpected private cards' })
      }
    }
    if ((view.invite && view.you !== view.host) || (view.legal && view.turn !== view.you)) {
      ctx.addIssue({ code: 'custom', message: 'Unexpected private controls' })
    }
  })
export const responseSchema = z.union([snapshotSchema, errorSchema, reactionSchema, ackSchema])
export type Snapshot = z.infer<typeof snapshotSchema>
export type TableRequest = z.infer<typeof requestSchema>
export type Player = z.infer<typeof player>
export type Action = z.infer<typeof action>
