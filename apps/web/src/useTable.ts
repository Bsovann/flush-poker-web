import { useEffect, useRef, useState } from 'react'
import { responseSchema, type Snapshot, type TableRequest, type Reaction } from '@flush/protocol'

export function useTable(room: string) {
  const [state, setState] = useState<Snapshot>()
  const [status, setStatus] = useState<'connecting' | 'online' | 'reconnecting' | 'expired'>(
    'connecting',
  )
  const [error, setError] = useState('')
  const [reaction, setReaction] = useState<Reaction>()
  const [receivedAt, setReceivedAt] = useState(0)
  const [busy, setBusy] = useState(false)
  const active = useRef<WebSocket | null>(null)
  const sequence = useRef(0)
  const pending = useRef<number | null>(null)

  useEffect(() => {
    let delay = 500
    let retry: number
    function connect() {
      const url = new URL('/api/rooms/' + room + '/live', location.origin)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const socket = new WebSocket(url)
      active.current = socket
      socket.onmessage = (event) => {
        if (socket !== active.current) return
        const parsed = responseSchema.safeParse(JSON.parse(event.data))
        if (!parsed.success) {
          setError('The table sent an unexpected update. Refresh to reconnect.')
          socket.close()
          return
        }
        const message = parsed.data
        if (message.type === 'reaction') {
          setReaction(message)
          return
        }
        if (message.type === 'ack' || message.type === 'error') {
          if (message.type === 'ack' && message.requestId !== pending.current) return
          pending.current = null
          setBusy(false)
          setError(message.type === 'error' ? message.message : (message.error ?? ''))
          return
        }
        setReceivedAt(performance.now())
        setState(message)
        setStatus('online')
        delay = 500
      }
      socket.onclose = (event) => {
        if (socket !== active.current) return
        active.current = null
        pending.current = null
        setBusy(false)
        if (event.code === 4401) {
          setState(undefined)
          setStatus('expired')
          return
        }
        setStatus('reconnecting')
        retry = window.setTimeout(connect, delay)
        delay = Math.min(5000, delay * 2)
      }
    }
    function offline() {
      setStatus('reconnecting')
      active.current?.close()
    }
    window.addEventListener('offline', offline)
    connect()
    return () => {
      window.removeEventListener('offline', offline)
      window.clearTimeout(retry)
      active.current?.close()
      active.current = null
    }
  }, [room])

  function send(request: TableRequest) {
    if (pending.current || status !== 'online' || active.current?.readyState !== WebSocket.OPEN)
      return
    const requestId = ++sequence.current
    pending.current = requestId
    setError('')
    setBusy(true)
    active.current.send(JSON.stringify({ requestId, request }))
  }
  return { state, status, error, send, reaction, receivedAt, disabled: status !== 'online' || busy }
}
