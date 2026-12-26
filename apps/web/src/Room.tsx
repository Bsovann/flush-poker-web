import { useRef, useState } from 'react'
import type { Action, Player, Snapshot, TableRequest } from '@flush/protocol'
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
        ) : (
          <>
            <span className="card back" />
            <span className="card back" />
          </>
        )}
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
        <small>{player.id === state.button ? 'Dealer · Small blind' : 'Big blind'}</small>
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

function Deal({ state, send, disabled }: Controls) {
  const ready = state.players.length === 2 && state.players.every((p) => p.online)
  const rebuy = state.players.some((p) => p.stack === 0)
  const text = state.hand ? 'Deal next hand' : 'Start hand'
  return (
    <div className="deal">
      {rebuy && <p>Empty stacks refill to {chips(state.buyIn)} chips on the next deal.</p>}
      {state.you === 'A' && (
        <button
          className="primary"
          disabled={disabled || !ready}
          onClick={() => send({ type: 'deal', hand: state.hand })}
        >
          {text}
        </button>
      )}
      {!ready ? (
        <p role="status">Waiting for the other player to connect…</p>
      ) : (
        state.you === 'B' && <p role="status">Waiting for the host to deal…</p>
      )}
    </div>
  )
}

function Waiting({ room, ...controls }: Controls & { room: string }) {
  const { state, send, disabled } = controls
  const link = state.invite ? location.origin + '/#' + room + '.' + state.invite : ''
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
              {p.id === 'A' ? 'Host · ' : ''}
              {p.online ? 'Ready' : 'Connecting'}
            </span>
          </div>
        ))}
        {state.players.length === 1 && <div>Waiting for a friend…</div>}
      </div>
      {state.players.length === 1 ? (
        <Invite key={link} link={link} renew={() => send({ type: 'rotate' })} disabled={disabled} />
      ) : (
        <Deal {...controls} />
      )}
    </div>
  )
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

function Game(controls: Controls) {
  const { state } = controls
  const me = state.players.find((p) => p.id === state.you)!
  const other = state.players.find((p) => p.id !== state.you)!
  const complete = state.street === 'complete'
  const winner = me.award ? me : other
  const result =
    me.award && other.award
      ? 'Split pot · ' + chips(me.award) + ' each'
      : winner.name + ' won ' + chips(winner.award)
  const turn = state.turn === state.you ? 'Your turn' : other.name + '’s turn'
  const refund = me.refund ? me : other
  return (
    <section className="game">
      <div className="table-caption">
        Hand {state.hand} · {state.street} · {state.blinds.join('/')} blinds
      </div>
      <div className="felt">
        <Seat player={other} state={state} />
        <div className="board">
          <strong className="pot">
            Pot {chips(complete ? me.award + other.award : state.pot)}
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
          <span>
            {lastAction(state)}
            {refund.refund ? ' · ' + chips(refund.refund) + ' returned to ' + refund.name : ''}
          </span>
        </div>
        <Seat player={me} state={state} />
      </div>
      <div className="actions">
        <strong role="status">{complete ? result : turn}</strong>
        {complete ? (
          <Deal {...controls} />
        ) : state.legal ? (
          <Betting key={state.revision} {...controls} />
        ) : null}
      </div>
    </section>
  )
}

export function Room({ room }: { room: string }) {
  const { state, status, send, error, disabled } = useTable(room)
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
            Open this table in the browser you joined with. Tables expire after six hours or a
            server restart.
          </p>
          <a href="/">Back to lobby</a>
        </div>
      ) : state?.street === 'waiting' ? (
        <div className="waiting-wrap">
          <CardFan />
          <Waiting room={room} state={state} send={send} disabled={disabled} />
        </div>
      ) : (
        state && <Game state={state} send={send} disabled={disabled} />
      )}
    </>
  )
}
