import { useEffect, useRef, useState } from 'react'
import {
  reactionIcons,
  seatIds,
  type Reaction,
  type Action,
  type Player,
  type Snapshot,
  type TableRequest,
} from '@flush/protocol'
import { useTable } from './useTable'
import { CardFan } from './CardFan'

type Send = (request: TableRequest) => void
type Controls = { state: Snapshot; send: Send; disabled: boolean }
const chips = (value: number) => value.toLocaleString('en-US')
const rankLabels = {
  highCard: 'High card',
  pair: 'One pair',
  twoPair: 'Two pair',
  threeOfAKind: 'Three of a kind',
  straight: 'Straight',
  flush: 'Flush',
  fullHouse: 'Full house',
  fourOfAKind: 'Four of a kind',
  straightFlush: 'Straight flush',
}
const suits = {
  s: ['♠', 'spades'],
  h: ['♥', 'hearts'],
  d: ['♦', 'diamonds'],
  c: ['♣', 'clubs'],
}
const ranks: Record<string, string> = { A: 'ace', K: 'king', Q: 'queen', J: 'jack', T: 'ten' }

function Card({ card }: { card: string }) {
  const rank = card[0]!
  const suit = card[1]! as keyof typeof suits
  const [symbol, name] = suits[suit]
  return (
    <span className={'card ' + suit} role="img" aria-label={`${ranks[rank] ?? rank} of ${name}`}>
      <b>{rank === 'T' ? '10' : rank}</b>
      <span>{symbol}</span>
    </span>
  )
}

function Seat({ player, state }: { player: Player; state: Snapshot }) {
  const own = player.id === state.you
  return (
    <div className={'seat' + (player.id === state.turn ? ' acting' : '')}>
      <div className="hole">
        {player.hole ? (
          player.hole.map((card) => <Card key={card} card={card} />)
        ) : player.inHand ? (
          <>
            <span className="card back" />
            <span className="card back" />
          </>
        ) : null}
      </div>
      <div className="player">
        <strong>
          {player.name}
          {own ? ' (you)' : ''}
        </strong>
        <span>
          {chips(player.stack)} chips
          {player.streetBet > 0 ? ' · ' + chips(player.streetBet) + ' in' : ''}
        </span>
        {player.id === state.button && <small>Dealer</small>}
        {!player.inHand && (
          <small>{player.sittingOut ? 'Sitting out' : 'Waiting for next hand'}</small>
        )}
        {!player.online && <small>Disconnected</small>}
        {player.folded && <small>Folded</small>}
        {player.rank && <small>{rankLabels[player.rank]}</small>}
      </div>
    </div>
  )
}

function Invite({ link, renew, disabled }: { link: string; renew: () => void; disabled: boolean }) {
  const field = useRef<HTMLInputElement>(null)
  const [feedback, setFeedback] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setFeedback('Invite link copied')
    } catch {
      field.current?.select()
      setFeedback('Copy the selected link to share it.')
    }
  }
  return (
    <>
      {link && (
        <>
          <label>
            Invite link
            <input
              className="invite"
              readOnly
              ref={field}
              value={link}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <button className="primary" onClick={copy} disabled={disabled}>
            Copy invite link
          </button>
        </>
      )}
      <p role="status">
        {feedback || (link ? 'Invite links last 30 minutes.' : 'Your invite has expired.')}
      </p>
      <button className="quiet" onClick={renew} disabled={disabled}>
        {link ? 'Replace invite link' : 'Create new invite'}
      </button>
    </>
  )
}

function TableSettings({ state, send, disabled, room }: Controls & { room: string }) {
  const me = state.players.find((p) => p.id === state.you)!
  const isHost = state.you === state.host
  const host = state.players.find((p) => p.id === state.host)!
  const betweenHands = state.street === 'waiting' || state.street === 'complete'
  const link = state.invite ? location.origin + '/#' + room + '.' + state.invite : ''
  const ready = state.players.filter((p) => p.online && !p.sittingOut && p.stack > 0).length
  return (
    <>
      {betweenHands && (
        <div className="deal">
          {isHost && (
            <button
              className="primary"
              disabled={disabled || ready < 2}
              onClick={() => send({ type: 'deal', hand: state.hand })}
            >
              {state.hand ? 'Deal next hand' : 'Start hand'}
            </button>
          )}
          {ready < 2 ? (
            <p role="status">Waiting for two ready players…</p>
          ) : (
            !isHost && <p role="status">Waiting for the host to deal…</p>
          )}
        </div>
      )}
      <details className="table-settings" open={state.street === 'waiting' || undefined}>
        <summary>Table settings</summary>
        <div className="settings-grid">
          {isHost && state.players.length < seatIds.length && (
            <Invite
              key={link}
              link={link}
              renew={() => send({ type: 'rotate' })}
              disabled={disabled}
            />
          )}
          <button
            disabled={disabled}
            onClick={() => send({ type: 'sitOut', value: !me.sittingOut })}
          >
            {me.sittingOut ? 'Play next hand' : 'Sit out next hand'}
          </button>
          {betweenHands && me.stack < state.buyIn && (
            <button disabled={disabled} onClick={() => send({ type: 'rebuy' })}>
              Top up to {chips(state.buyIn)}
            </button>
          )}
          {betweenHands &&
            isHost &&
            state.players
              .filter((p) => p.id !== state.you && p.online)
              .map((p) => (
                <button
                  key={p.id}
                  disabled={disabled}
                  onClick={() => send({ type: 'transfer', seat: p.id })}
                >
                  Make {p.name} host
                </button>
              ))}
          {betweenHands && !isHost && !host.online && (
            <button disabled={disabled} onClick={() => send({ type: 'claim' })}>
              Take over as host
            </button>
          )}
        </div>
      </details>
    </>
  )
}

function Waiting({ room, ...controls }: Controls & { room: string }) {
  const { state } = controls
  return (
    <div className="waiting panel">
      <h2>Your table</h2>
      <p>
        {chips(state.buyIn)} chips each · {state.blinds.join('/')} blinds
      </p>
      <div className="roster" aria-live="polite">
        {state.players.map((p) => (
          <div key={p.id}>
            <b>
              {p.name}
              {p.id === state.you ? ' (you)' : ''}
            </b>
            <span>
              {p.id === state.host ? 'Host · ' : ''}
              {!p.online ? 'Disconnected' : p.sittingOut ? 'Sitting out' : 'Ready'}
            </span>
          </div>
        ))}
      </div>
      <TableSettings room={room} {...controls} />
    </div>
  )
}

function Reactions({
  reaction,
  state,
  send,
  disabled,
}: Controls & { reaction: Reaction | undefined }) {
  const [muted, setMuted] = useState(false)
  const [dismissed, setDismissed] = useState<Reaction>()
  const visible = muted || reaction === dismissed ? undefined : reaction
  useEffect(() => {
    if (!visible) return
    const timer = window.setTimeout(() => setDismissed(visible), 2400)
    return () => window.clearTimeout(timer)
  }, [visible])
  const labels = ['Applaud', 'Celebrate', 'Surprised', 'Good hand']
  return (
    <div className="reactions">
      <div role="status" className="reaction-display">
        {visible && (
          <span>
            {state.players.find((p) => p.id === visible.seat)?.name} {visible.icon}
          </span>
        )}
      </div>
      <div className="reaction-buttons">
        {reactionIcons.map((icon, i) => (
          <button
            key={icon}
            disabled={disabled || muted}
            aria-label={labels[i]}
            onClick={() => send({ type: 'react', icon })}
          >
            {icon}
          </button>
        ))}
        <button
          aria-pressed={muted}
          onClick={() => {
            setDismissed(reaction)
            setMuted(!muted)
          }}
        >
          {muted ? 'Unmute' : 'Mute'} reactions
        </button>
      </div>
    </div>
  )
}

function Countdown({
  deadline,
  serverTime,
  receivedAt,
}: {
  deadline: number
  serverTime: number
  receivedAt: number
}) {
  const left = () =>
    Math.max(0, Math.ceil((deadline - serverTime - (performance.now() - receivedAt)) / 1000))
  const [seconds, setSeconds] = useState(left)
  useEffect(() => {
    const refresh = () =>
      setSeconds(
        Math.max(0, Math.ceil((deadline - serverTime - (performance.now() - receivedAt)) / 1000)),
      )
    refresh()
    const timer = window.setInterval(refresh, 200)
    return () => window.clearInterval(timer)
  }, [deadline, serverTime, receivedAt])
  return <span role="timer">{seconds} seconds left</span>
}

function Betting({ state, send, disabled }: Controls) {
  const legal = state.legal!
  const wager = legal.wager
  const [amount, setAmount] = useState(String(wager?.min ?? ''))
  function play(action: Action) {
    send({
      type: 'play',
      hand: state.hand,
      command: { action, version: state.revision, id: crypto.randomUUID() },
    })
  }
  const label = wager?.move === 'bet' ? 'Bet' : 'Raise to'
  const valid =
    wager &&
    Number.isInteger(Number(amount)) &&
    Number(amount) >= wager.min &&
    Number(amount) <= wager.max
  return (
    <div className="betting">
      <div className="moves">
        {legal.fold && (
          <button className="fold" disabled={disabled} onClick={() => play({ move: 'fold' })}>
            Fold
          </button>
        )}
        {legal.check ? (
          <button className="primary" disabled={disabled} onClick={() => play({ move: 'check' })}>
            Check
          </button>
        ) : (
          <button className="primary" disabled={disabled} onClick={() => play({ move: 'call' })}>
            Call {chips(legal.call)}
          </button>
        )}
        {legal.allIn && (
          <button disabled={disabled} onClick={() => play({ move: 'allIn' })}>
            All in
          </button>
        )}
      </div>
      {wager && (
        <div className="wager">
          <label htmlFor="chips">
            {label}{' '}
            <small>
              {chips(wager.min)}–{chips(wager.max)} total
            </small>
          </label>
          <input
            id="chips"
            type="number"
            inputMode="numeric"
            value={amount}
            min={wager.min}
            max={wager.max}
            step={1}
            disabled={disabled}
            aria-invalid={!valid}
            onChange={(e) => setAmount(e.target.value)}
          />
          <button
            className="gold"
            disabled={disabled || !valid}
            onClick={() => play({ move: wager.move, amount: Number(amount) })}
          >
            {label} {valid ? chips(Number(amount)) : ''}
          </button>
          {!valid && (
            <small role="alert">
              Enter a whole number from {wager.min} to {wager.max}.
            </small>
          )}
        </div>
      )}
    </div>
  )
}

function lastAction(state: Snapshot) {
  if (!state.lastMove) return 'Blinds posted'
  const { seat, action } = state.lastMove
  const name = state.players.find((p) => p.id === seat)!.name
  const verbs = {
    bet: 'bet',
    raiseTo: 'raised to',
    fold: 'folded',
    check: 'checked',
    call: 'called',
    allIn: 'went all in',
  }
  return name + ' ' + verbs[action.move] + ('amount' in action ? ' ' + chips(action.amount) : '')
}

function Game({
  room,
  receivedAt,
  reaction,
  ...controls
}: Controls & { room: string; receivedAt: number; reaction: Reaction | undefined }) {
  const { state } = controls
  const me = state.players.find((p) => p.id === state.you)!
  const opponents = state.players.filter((p) => p.id !== state.you)
  const complete = state.street === 'complete'
  const winners = state.players.filter((p) => p.award > 0)
  const result = winners.map((p) => p.name + ' won ' + chips(p.award)).join(' · ')
  const actor = state.players.find((p) => p.id === state.turn)
  const turn = actor?.id === state.you ? 'Your turn' : (actor?.name ?? 'Player') + '’s turn'
  const refunds = state.players
    .filter((p) => p.refund > 0)
    .map((p) => chips(p.refund) + ' returned to ' + p.name)
  return (
    <section className="game">
      <div className="table-caption">
        Hand {state.hand} · {state.street} · {state.blinds.join('/')} blinds
      </div>
      <div className="felt">
        <div className={'opponents ' + (opponents.length > 2 ? 'multi' : '')}>
          {opponents.map((p) => (
            <Seat key={p.id} player={p} state={state} />
          ))}
        </div>
        <div className="board">
          <strong className="pot">
            Pot {chips(complete ? winners.reduce((sum, p) => sum + p.award, 0) : state.pot)}
          </strong>
          <div className="community">
            {Array.from({ length: 5 }, (_, i) =>
              state.board[i] ? (
                <Card key={i} card={state.board[i]} />
              ) : (
                <span key={i} className="card blank" />
              ),
            )}
          </div>
          <span>{[lastAction(state), ...refunds].join(' · ')}</span>
        </div>
        <Seat player={me} state={state} />
      </div>
      <div className="actions">
        <strong role="status">{complete ? result : turn}</strong>
        {state.payouts.length > 1 && (
          <ol className="payouts">
            {state.payouts.map(({ amount, winners }, i) => (
              <li key={i}>
                {i === 0 ? 'Main pot' : 'Side pot ' + i} · {chips(amount)} ·{' '}
                {winners.map((id) => state.players.find((p) => p.id === id)?.name).join(', ')}
              </li>
            ))}
          </ol>
        )}
        {state.deadline !== null && (
          <Countdown
            deadline={state.deadline}
            serverTime={state.serverTime}
            receivedAt={receivedAt}
          />
        )}
        {state.legal && <Betting key={state.revision} {...controls} />}
      </div>
      <Reactions reaction={reaction} {...controls} />
      <div className="room-options">
        <TableSettings room={room} {...controls} />
      </div>
    </section>
  )
}

export function Room({ room }: { room: string }) {
  const { state, status, send, error, disabled, reaction, receivedAt } = useTable(room)
  return (
    <>
      <header>
        <a href="/" className="home">
          ‹ Lobby
        </a>
        <span className="connection" role="status" data-status={status}>
          {status === 'online'
            ? 'Connected'
            : status === 'expired'
              ? 'Session ended'
              : status === 'connecting'
                ? 'Connecting…'
                : 'Reconnecting…'}
        </span>
      </header>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {status === 'expired' ? (
        <div className="panel waiting">
          <h2>Seat unavailable</h2>
          <p>
            Open this table in the browser you joined with. Tables expire after six hours or if the
            table database is removed.
          </p>
          <a href="/">Back to lobby</a>
        </div>
      ) : state?.street === 'waiting' ? (
        <div className="waiting-wrap">
          <CardFan />
          <Waiting room={room} state={state} send={send} disabled={disabled} />
        </div>
      ) : (
        state && (
          <Game
            state={state}
            send={send}
            disabled={disabled}
            room={room}
            reaction={reaction}
            receivedAt={receivedAt}
          />
        )
      )}
    </>
  )
}
