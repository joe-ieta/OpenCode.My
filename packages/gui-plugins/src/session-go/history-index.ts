import { truncate } from "./extract-rules"
import type { ExtractionMessage, SessionGraph, SourceRef } from "./types"

export type HistoryRow = {
  id: string
  kind: "message" | "goal" | "decision" | "action" | "evidence"
  title: string
  text: string
  source: SourceRef
  weight: number
}

export type HistoryIndex = {
  messages: readonly (HistoryRow | null)[]
  facts: readonly (HistoryRow & { order: number })[]
}

const MAX_TEXT = 1_000

const MAX_TITLE = 120

export function createHistoryIndex() {
  // Page snapshots keep the same fetched message objects. Live messages can still change in place.
  const fetchedRows = new WeakMap<ExtractionMessage, HistoryRow | null>()

  return (input: { messages: readonly ExtractionMessage[]; fetchedCount: number; graph?: SessionGraph }): HistoryIndex => {
    const messages = input.messages.map((message, order) => {
      if (order >= input.fetchedCount) return messageRow(message)

      const previous = fetchedRows.get(message)
      if (previous !== undefined) return previous

      const row = messageRow(message)
      fetchedRows.set(message, row)
      return row
    })

    return { messages, facts: input.graph ? factRows(input.messages, input.graph) : [] }
  }
}

/** Assistant reasoning and tool output stay out of the searchable text. */
function messageRow(message: ExtractionMessage): HistoryRow | null {
  const text = messageText(message)
  if (!text) return null

  return {
    id: `message-${message.id}`,
    kind: "message",
    title: messageTitle(message),
    text: truncate(text, MAX_TEXT),
    source: { messageID: message.id },
    weight: 0,
  }
}

function factRows(messages: readonly ExtractionMessage[], graph: SessionGraph): HistoryIndex["facts"] {
  const rows: (HistoryRow & { order: number })[] = []
  const positions = new Map<string, number>()
  messages.forEach((message, index) => positions.set(message.id, index))
  const orderOf = (source: SourceRef) => (source.messageID ? (positions.get(source.messageID) ?? -1) : -1)

  for (const goal of graph.goals) {
    rows.push({
      id: `goal-${goal.id}`,
      kind: "goal",
      title: truncate(`Goal · ${goal.statement}`, MAX_TITLE),
      text: truncate(
        [goal.statement, goal.constraints?.join("; "), ...goal.acceptance.map((item) => item.statement)]
          .filter(Boolean)
          .join(" · "),
        MAX_TEXT,
      ),
      source: goal.source,
      order: orderOf(goal.source),
      weight: 4,
    })
  }

  for (const decision of graph.decisions) {
    rows.push({
      id: `decision-${decision.id}`,
      kind: "decision",
      title: truncate(`Decision · ${decision.statement}`, MAX_TITLE),
      text: truncate(
        [decision.statement, decision.rationale, decision.alternatives?.join("; ")].filter(Boolean).join(" · "),
        MAX_TEXT,
      ),
      source: decision.source,
      order: orderOf(decision.source),
      weight: 3,
    })
  }

  for (const action of graph.actions) {
    rows.push({
      id: `action-${action.id}`,
      kind: "action",
      title: truncate(`Action · ${action.summary || action.name || action.kind}`, MAX_TITLE),
      text: truncate([action.summary, action.name, action.files?.join(", ")].filter(Boolean).join(" · "), MAX_TEXT),
      source: action.source,
      order: orderOf(action.source),
      weight: 1,
    })
  }

  for (const evidence of graph.evidence) {
    rows.push({
      id: `evidence-${evidence.id}`,
      kind: "evidence",
      title: truncate(`Evidence · ${evidence.summary}`, MAX_TITLE),
      text: truncate(
        [evidence.summary, evidence.kind, evidence.status, evidence.stale ? "stale" : "fresh"].join(" · "),
        MAX_TEXT,
      ),
      source: evidence.source,
      order: orderOf(evidence.source),
      weight: 1,
    })
  }

  return rows
}

/** Case-insensitive token search; every token must appear. Relevance first, then newest. */
export function createHistoryQuery() {
  let lastQuery = ""
  let scores = new WeakMap<HistoryRow, number>()

  return (index: HistoryIndex, query: string, limit = 20) => {
    const needle = query.trim().toLowerCase()
    if (needle.length < 2) return []
    if (needle !== lastQuery) {
      lastQuery = needle
      scores = new WeakMap()
    }

    const tokens = needle.split(/\s+/).filter(Boolean)
    const matches: { row: HistoryRow; score: number; order: number }[] = []
    const match = (row: HistoryRow, order: number) => {
      let score = scores.get(row)
      if (score === undefined) {
        score = matchScore(row, needle, tokens)
        scores.set(row, score)
      }
      if (score > 0) matches.push({ row, score, order })
    }

    index.messages.forEach((row, order) => {
      if (row) match(row, order)
    })
    for (const row of index.facts) match(row, row.order)

    return matches
      .sort((a, b) => b.score - a.score || b.order - a.order)
      .slice(0, limit)
      .map((item) => item.row)
  }
}

function matchScore(row: HistoryRow, needle: string, tokens: readonly string[]) {
  const haystack = `${row.title}\n${row.text}`.toLowerCase()
  if (!tokens.every((token) => haystack.includes(token))) return 0

  const exact = haystack.includes(needle) ? 20 : 0
  const matches = tokens.reduce((total, token) => total + occurrences(haystack, token), 0)
  return exact + matches + row.weight * 2
}

/**
 * Fetched history owns the older messages. The live window contributes only messages newer than its
 * newest message, so scrolling the conversation neither adds nor reorders the history index.
 */
export function mergeHistoryMessages(
  live: readonly ExtractionMessage[],
  fetched: readonly ExtractionMessage[],
) {
  if (fetched.length === 0) return live

  const newest = fetched.at(-1)!
  const newer = live.filter((message) => message.time.created > newest.time.created)
  if (newer.length === 0) return fetched

  const seen = new Set(fetched.map((message) => message.id))
  return [...fetched, ...newer.filter((message) => !seen.has(message.id))]
}

function messageText(message: ExtractionMessage) {
  if (message.type === "user") return message.text

  if (message.type === "assistant") {
    return message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")
  }

  if (message.type === "shell") return message.command

  if (message.type === "compaction") return message.summary ?? ""

  if (message.type === "synthetic" || message.type === "system" || message.type === "skill") return message.text

  return ""
}

function messageTitle(message: ExtractionMessage) {
  if (message.type === "user") return "Request"

  if (message.type === "assistant") return "Reply"

  if (message.type === "shell") return "Shell"

  if (message.type === "compaction") return "Compaction"

  if (message.type === "skill") return "Skill"

  return "Notice"
}

function occurrences(text: string, token: string) {
  let count = 0
  let index = text.indexOf(token)

  while (index >= 0) {
    count++
    index = text.indexOf(token, index + token.length)
  }

  return count
}
