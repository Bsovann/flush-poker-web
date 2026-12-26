import { useEffect, useRef, useState } from 'react'
import { responseSchema, type Snapshot, type TableRequest } from '@flush/protocol'

export function useTable(room: string) {
  const [state, setState] = useState<Snapshot>()
  const [status, setStatus] = useState<'connecting' | 'online' | 'reconnecting' | 'expired'>(
    'connecting',
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<WebSocket | null>(null)
  const pending = useRef<TableRequest | null>(null)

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
        if (message.type === 'error') {
          pending.current = null
          setBusy(false)
          setError(message.message)
          return
        }
        const sent = pending.current
        if (
          !sent ||
          sent.type !== 'play' ||
          sent.hand !== message.hand ||
          sent.command.version !== message.revision
        ) {
          pending.current = null
          setBusy(false)
        }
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
    pending.current = request
    setError('')
    setBusy(true)
    active.current.send(JSON.stringify(request))
  }
  return { state, status, error, send, disabled: status !== 'online' || busy }
}
