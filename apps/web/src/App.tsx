import { useEffect, useState } from 'react'
import { healthSchema } from '@flush/protocol'
import { CardFan } from './CardFan'

function ServerStatus() {
  const [status, setStatus] = useState<'checking' | 'online' | 'unavailable'>('checking')

  useEffect(() => {
    const controller = new AbortController()
    async function checkServer() {
      try {
        const response = await fetch('/health', { signal: controller.signal })
        const valid = response.ok && healthSchema.safeParse(await response.json()).success
        setStatus(valid ? 'online' : 'unavailable')
      } catch {
        if (!controller.signal.aborted) setStatus('unavailable')
      }
    }
    void checkServer()
    return () => controller.abort()
  }, [])

  return (
    <p role="status" data-status={status}>
      {status === 'checking' ? 'Checking server…' : `Server ${status}`}
    </p>
  )
}

export function App() {
  return (
    <main>
      <div className="welcome">
        <CardFan />
        <h1>
          <span>Welcome to</span>
          Flush <em>Poker</em>
        </h1>
        <p>Private, play-money Texas Hold’em for friends and family.</p>
        <p>Tables aren’t open yet.</p>
      </div>
      <ServerStatus />
    </main>
  )
}
