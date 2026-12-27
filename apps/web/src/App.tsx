import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  betaConfigSchema,
  entrySchema,
  errorSchema,
  healthSchema,
  inviteSchema,
  roomIdSchema,
} from '@flush/protocol'
import { CardFan } from './CardFan'
import { Room } from './Room'

const paths = {
  help: 'M9 9a3 3 0 1 1 5 2.2c-1.2.9-2 1.3-2 2.8M12 17h.01 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  link: 'M10 13a5 5 0 0 0 7 .4l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7-.4l-3 3a5 5 0 0 0 7 7l1-1',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  plus: 'M5 12h14m-7-7v14',
}
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="19"
      height="19"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d={paths[name]} />
    </svg>
  )
}

function Help() {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button className="help" onClick={() => dialog.current?.showModal()}>
        <Icon name="help" /> How to play
      </button>
      <dialog ref={dialog} aria-labelledby="guide">
        <h2 id="guide">How to play</h2>
        <p>
          <b>Invite friends.</b> Create a table and share the link. Each friend joins from a
          different browser or device. The host deals each hand.
        </p>
        <p>
          <b>Make your best five.</b> Combine your two private cards with the five shared cards. You
          can use either, both or neither of your cards.
        </p>
        <p>
          <b>Bet in turns.</b> Start with 2,000 play chips. Blinds are 10 and 20. Check for free,
          call to match, raise to a new total or fold. All in puts your whole stack at stake.
        </p>
        <p>
          <b>Win the pot.</b> After the flop, turn and river, the strongest hand wins. Ties split
          the pot. If someone folds, the other player wins immediately.
        </p>
        <p>
          Refresh in the same browser to return. Tables last up to six hours. Each turn has a
          30-second clock. Chips have no cash value.
        </p>
        <button className="primary" onClick={() => dialog.current?.close()}>
          Got it
        </button>
      </dialog>
    </>
  )
}

function ServerStatus() {
  const [status, setStatus] = useState('checking')
  useEffect(() => {
    const controller = new AbortController()
    async function check() {
      try {
        const response = await fetch('/health', { signal: controller.signal })
        setStatus(
          response.ok && healthSchema.safeParse(await response.json()).success
            ? 'online'
            : 'unavailable',
        )
      } catch {
        if (!controller.signal.aborted) setStatus('unavailable')
      }
    }
    void check()
    return () => controller.abort()
  }, [])
  return (
    <span className="connection" role="status" data-status={status}>
      {status === 'checking' ? 'Checking server…' : 'Server ' + status}
    </span>
  )
}

function parseInvite(value: string) {
  try {
    const url = new URL(value)
    if (url.origin !== location.origin) return null
    const [room, invite, extra] = url.hash.slice(1).split('.')
    if (
      extra !== undefined ||
      !roomIdSchema.safeParse(room).success ||
      !inviteSchema.safeParse(invite).success
    )
      return null
    return { room, invite }
  } catch {
    return null
  }
}

function Lobby() {
  const [initial, setInitial] = useState(() =>
    typeof location !== 'undefined' && location.hash ? location.href : '',
  )
  useEffect(() => {
    function onInvite() {
      const next = location.hash ? location.href : ''
      setInitial(next)
      setLink(next)
      setJoining(!!next)
      setError('')
    }
    window.addEventListener('hashchange', onInvite)
    return () => window.removeEventListener('hashchange', onInvite)
  }, [])
  const [joining, setJoining] = useState(!!initial)
  const [link, setLink] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [requiresCode, setRequiresCode] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function check() {
      const reply = await fetch('/api/config', { signal: controller.signal })
      if (reply.ok) setRequiresCode(betaConfigSchema.parse(await reply.json()).hostCodeRequired)
    }
    void check().catch(() => {})
    return () => controller.abort()
  }, [])
  const invited = joining && !!initial && !!parseInvite(initial)
  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name')).trim()
    const hostCode = data.get('hostCode')
    const invitation = joining ? parseInvite(link) : null
    if (!name) return setError('Enter your name to take a seat.')
    if (joining && !invitation) return setError('Paste a complete invite link from this site.')
    setBusy(true)
    setError('')
    try {
      const endpoint = invitation ? '/api/rooms/' + invitation.room + '/join' : '/api/rooms'
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          invitation
            ? { name, invite: invitation.invite }
            : { name, hostCode: hostCode || undefined },
        ),
      })
      const body = await response.json()
      if (!response.ok) {
        if (
          !invitation &&
          response.status === 403 &&
          errorSchema.safeParse(body).data?.message.includes('host code')
        )
          setRequiresCode(true)
        setError(errorSchema.parse(body).message)
        setBusy(false)
        return
      }
      location.replace('/?table=' + entrySchema.parse(body).room)
    } catch {
      setError('Couldn’t reach the table. Please try again.')
      setBusy(false)
    }
  }
  return (
    <>
      <header>
        <ServerStatus />
        <Help />
      </header>
      <div className="lobby">
        <section className="brand">
          <CardFan />
          <h1>
            Flush <em>Poker</em>
          </h1>
          <p>Private Texas Hold’em for friends.</p>
          <div className="flourish" aria-hidden="true">
            ♠ <span>♥</span> ♣ <span>♦</span>
          </div>
        </section>
        <form className="panel" onSubmit={enter}>
          <h2>{invited ? 'You’re invited' : 'Take a seat'}</h2>
          {invited ? (
            <p>Join a private poker table.</p>
          ) : (
            <div className="tabs">
              {[false, true].map((join) => (
                <button
                  type="button"
                  key={String(join)}
                  disabled={busy}
                  aria-pressed={joining === join}
                  onClick={() => {
                    setJoining(join)
                    setError('')
                  }}
                >
                  <Icon name={join ? 'link' : 'plus'} />
                  {join ? 'Join table' : 'Create table'}
                </button>
              ))}
            </div>
          )}
          <label>
            Your name
            <span className="field">
              <Icon name="user" />
              <input
                name="name"
                placeholder="Enter your name"
                autoComplete="nickname"
                maxLength={20}
                required
              />
            </span>
          </label>
          {!joining && requiresCode && (
            <label>
              Beta host code
              <input name="hostCode" type="password" autoComplete="off" maxLength={128} required />
            </label>
          )}
          {joining && !invited && (
            <label>
              Invite link
              <span className="field">
                <Icon name="link" />
                <input
                  value={link}
                  placeholder="Paste invite link"
                  onChange={(e) => setLink(e.target.value)}
                  required
                />
              </span>
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Connecting…' : joining ? 'Join table' : 'Create table'} <Icon name="arrow" />
          </button>
          {invited ? (
            <a href="/">Back to lobby</a>
          ) : (
            <p className="privacy">
              <Icon name="lock" />
              Invite only · Play chips only
            </p>
          )}
        </form>
      </div>
      <PrivacyNotice />
    </>
  )
}

function PrivacyNotice() {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <footer className="privacy-footer">
      <button className="help" onClick={() => dialog.current?.showModal()}>
        Beta privacy
      </button>
      <dialog ref={dialog} aria-labelledby="beta-privacy">
        <h2 id="beta-privacy">Beta privacy</h2>
        <p>
          Use a nickname. Other players at your table can see it. The server keeps your nickname and
          table state for up to six hours. Private recovery backups can retain that data for up to
          24 hours.
        </p>
        <p>
          Your browser stores a cookie so you can return to your seat. Clearing it ends your access
          to that seat. The server uses short-lived connection limits to protect the beta.
        </p>
        <button className="primary" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </dialog>
    </footer>
  )
}

export function App() {
  const room =
    typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('table')
  return (
    <main>{room && roomIdSchema.safeParse(room).success ? <Room room={room} /> : <Lobby />}</main>
  )
}
