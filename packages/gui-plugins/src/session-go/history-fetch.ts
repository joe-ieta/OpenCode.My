import type { SessionMessageInfo } from "@opencode/client/promise"

export const HISTORY_PAGE_SIZE = 200

export const HISTORY_MAX_MESSAGES = 5_000

const HISTORY_REQUEST_TIMEOUT_MS = 30_000

export type HistoryClient = {
  message: {
    list(
      input: {
        sessionID: string
        limit?: number
        order?: "asc" | "desc"
        cursor?: string
        type?: SessionMessageInfo["type"]
        count?: boolean
      },
      options?: { signal?: AbortSignal },
    ): Promise<{
      data: readonly SessionMessageInfo[]
      cursor: { next?: string | null }
      count?: number | null
    }>
  }
}

/**
 * Reads one message page. A cursor already carries its order on the server, so it must never be
 * combined with `order`; the server rejects that pair with InvalidCursorError.
 */
export function readHistoryPage(
  input: { sessionID: string; client: HistoryClient; signal: AbortSignal },
  page: { limit: number; cursor?: string; type?: SessionMessageInfo["type"]; order?: "asc" | "desc" },
) {
  const query = page.cursor
    ? { sessionID: input.sessionID, limit: page.limit, type: page.type, cursor: page.cursor }
    : page.order
      ? { sessionID: input.sessionID, limit: page.limit, type: page.type, order: page.order }
      : { sessionID: input.sessionID, limit: page.limit, type: page.type }

  return input.client.message.list(query, {
    signal: AbortSignal.any([input.signal, AbortSignal.timeout(HISTORY_REQUEST_TIMEOUT_MS)]),
  })
}

/** The number of delivered user messages, without reading their pages. */
export async function loadTurnCount(input: { sessionID: string; client: HistoryClient; signal: AbortSignal }) {
  const page = await input.client.message.list(
    { sessionID: input.sessionID, type: "user", limit: 1, count: true },
    { signal: AbortSignal.any([input.signal, AbortSignal.timeout(HISTORY_REQUEST_TIMEOUT_MS)]) },
  )

  return page.count ?? 0
}

/**
 * Pages the complete session history through the API into the plugin's own list. The main timeline
 * store is not touched. Pages stop at the start of history or at the message budget.
 */
export async function loadFullHistory(input: {
  sessionID: string
  client: HistoryClient
  signal: AbortSignal
  maxMessages?: number
  onPage?: (messages: SessionMessageInfo[], complete: boolean, loaded: number) => void
}): Promise<{ messages: SessionMessageInfo[]; complete: boolean }> {
  const max = input.maxMessages ?? HISTORY_MAX_MESSAGES
  let messages: SessionMessageInfo[] = []
  let cursor: string | undefined
  let loaded = 0
  let complete = false

  while (!complete && loaded < max) {
    const page = await readHistoryPage(input, { limit: HISTORY_PAGE_SIZE, cursor, order: "desc" })
    input.signal.throwIfAborted()
    loaded += page.data.length
    cursor = page.cursor.next ?? undefined

    if (!cursor || page.data.length === 0) complete = true

    if (page.data.length > 0) messages = prependPage(messages, page.data)
    input.onPage?.(messages, complete, loaded)
  }

  return { messages, complete }
}

/** The newly arrived older page wins any overlap, in the same ascending order as the snapshots. */
function prependPage(messages: readonly SessionMessageInfo[], page: readonly SessionMessageInfo[]) {
  const older = new Map<string, SessionMessageInfo>()
  for (let index = page.length - 1; index >= 0; index--) {
    const message = page[index]!
    if (!older.has(message.id)) older.set(message.id, message)
  }

  return [...older.values(), ...messages.filter((message) => !older.has(message.id))]
}
