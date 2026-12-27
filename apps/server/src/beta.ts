import { createHash, timingSafeEqual } from 'node:crypto'
import { monitorEventLoopDelay } from 'node:perf_hooks'

export function secretMatches(expected: string, supplied: string | undefined) {
  const hash = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(hash(expected), hash(supplied ?? ''))
}

// Fixed windows with a shared bounded map per limit. A full map denies new keys until cleanup.
export class RateLimit {
  private readonly windowMs: number
  private readonly capacity: number
  private readonly keys = new Map<string, { until: number; count: number }>()

  constructor(windowMs: number, capacity = 4096) {
    this.windowMs = windowMs
    this.capacity = capacity
  }

  allow(key: string, limit: number, now = Date.now()) {
    const entry = this.keys.get(key)
    if (entry && now < entry.until) {
      if (entry.count >= limit) return false
      entry.count++
      return true
    }
    if (!entry && this.keys.size >= this.capacity) return false
    this.keys.set(key, { until: now + this.windowMs, count: 1 })
    return true
  }

  sweep(now = Date.now()) {
    for (const [key, entry] of this.keys) if (now >= entry.until) this.keys.delete(key)
  }
}

export function betaMetrics() {
  const loop = monitorEventLoopDelay({ resolution: 20 })
  const stats = {
    active_rooms: 0,
    live_connections: 0,
    rooms_created_total: 0,
    joins_rejected_total: 0,
    joins_accepted_total: 0,
    live_connections_opened_total: 0,
    rate_limited_total: 0,
    commands_rejected_total: 0,
    table_errors_total: 0,
    command_seconds_count: 0,
    command_seconds_sum: 0,
  }
  return {
    stats,
    start: () => loop.enable(),
    stop: () => loop.disable(),
    report() {
      return (
        Object.entries({ ...stats, event_loop_delay_seconds: loop.percentile(95) / 1e9 })
          .map(([name, n]) => 'flush_' + name + ' ' + n)
          .join('\n') + '\n'
      )
    },
  }
}
