import { createSignal } from "solid-js"
import { loadTurnCount, type HistoryClient } from "./history-fetch"

/** Delay after the displayed session settles before its turn count is read off the main path. */
export const TURN_COUNT_SETTLE_MS = 800

const TURN_COUNT_CONCURRENCY = 2

export type TurnCounts = ReturnType<typeof createTurnCounts>

type Entry = {
  readonly count: number
  readonly revision?: number
}

type Job = {
  readonly sessionID: string
  readonly client: HistoryClient
  readonly revision: number
  readonly controller: AbortController
}

/**
 * Turn counts shared by the floating button and the Session Go panel. The background loader fills them after a
 * session settles, and the panel's turn index publishes the same count when it loads.
 */
export function createTurnCounts() {
  const [entries, setEntries] = createSignal<Readonly<Record<string, Entry>>>({})
  const wanted = new Map<string, { readonly revision: number; readonly client: HistoryClient }>()
  const queued = new Map<string, Job>()
  const running = new Map<string, Job>()
  const order: string[] = []
  let active = 0
  let disposed = false

  const count = (sessionID: string) => entries()[sessionID]?.count

  const write = (sessionID: string, value: number, revision?: number) => {
    if (disposed) return

    setEntries((previous) => {
      const current = previous[sessionID]

      if (current?.count === value && current.revision === revision) return previous

      return { ...previous, [sessionID]: { count: value, revision } }
    })
  }

  const publish = (sessionID: string, value: number, revision?: number) => {
    const target = wanted.get(sessionID)

    if (revision !== undefined && target?.revision === revision) wanted.delete(sessionID)

    write(sessionID, value, revision)
  }

  function enqueue(sessionID: string, target: { readonly revision: number; readonly client: HistoryClient }) {
    if (disposed || queued.has(sessionID) || running.has(sessionID)) return

    const controller = new AbortController()

    queued.set(sessionID, { ...target, sessionID, controller })
    order.push(sessionID)
    pump()
  }

  function pump() {
    while (!disposed && active < TURN_COUNT_CONCURRENCY && order.length > 0) {
      const sessionID = order.shift()

      if (sessionID === undefined) return

      const job = queued.get(sessionID)

      queued.delete(sessionID)

      if (!job || job.controller.signal.aborted) continue

      running.set(sessionID, job)
      active += 1
      void loadTurnCount({ sessionID, client: job.client, signal: job.controller.signal })
        .then((value) => {
          if (job.controller.signal.aborted) return

          const target = wanted.get(sessionID)

          if (target?.revision === job.revision) wanted.delete(sessionID)

          write(sessionID, value, job.revision)
        })
        .catch(() => {})
        .finally(() => {
          running.delete(sessionID)
          active -= 1

          const target = wanted.get(sessionID)

          if (target && target.revision !== entries()[sessionID]?.revision) enqueue(sessionID, target)

          pump()
        })
    }
  }

  const ensure = (input: {
    readonly sessionID: string
    readonly client: HistoryClient
    readonly revision: number
  }) => {
    if (disposed) return

    wanted.set(input.sessionID, { revision: input.revision, client: input.client })

    const current = entries()[input.sessionID]

    if (current?.revision === input.revision) {
      wanted.delete(input.sessionID)

      return
    }

    enqueue(input.sessionID, { revision: input.revision, client: input.client })
  }

  const dispose = () => {
    disposed = true
    order.length = 0

    for (const job of queued.values()) job.controller.abort()

    for (const job of running.values()) job.controller.abort()

    queued.clear()
    running.clear()
    wanted.clear()
  }

  return { count, ensure, publish, dispose }
}
