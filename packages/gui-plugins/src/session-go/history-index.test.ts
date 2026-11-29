import { describe, expect, test } from "bun:test"
import { createHistoryIndex, createHistoryQuery, mergeHistoryMessages } from "./history-index"
import type { DecisionNode, SessionGraph } from "./types"
import { assistant, shell, text, user } from "./test-fixtures"

const decision: DecisionNode = {
  id: "D1",
  kind: "approach",
  statement: "Use one panel for the semantic layer",
  rationale: "It keeps the side panel narrow",
  status: "proposed",
  authority: "agent",
  scope: "session",
  source: { messageID: "msg_agent" },
  confidence: "medium",
}

const graph: SessionGraph = {
  sessionKey: "test",
  goals: [],
  decisions: [decision],
  actions: [],
  evidence: [],
  edges: [],
}

const messages = [
  user("msg_user", "Build a panel for decisions", 1),
  assistant("msg_agent", [text("Use one panel for the semantic layer")], { created: 2, completed: 3 }),
  shell("msg_shell", "bun test src/session-go", { status: "exited", exit: 0 }),
]

describe("createHistoryIndex", () => {
  test("indexes messages and facts, with facts weighted above messages", () => {
    const index = createHistoryIndex()({ messages, fetchedCount: 0, graph })
    const search = createHistoryQuery()
    const results = search(index, "panel")

    expect(results[0]?.kind).toBe("decision")
    expect(index.facts.some((row) => row.kind === "decision")).toBe(true)
    expect(index.messages.some((row) => row?.kind === "message")).toBe(true)
    expect(search(index, "semantic layer")[0]?.kind).toBe("decision")
  })

  test("does not index tool output or reasoning", () => {
    const secret = "TOP-SECRET-TOOL-OUTPUT"

    const messagesWithTool = [
      user("msg_user", "Check the file", 1),
      assistant(
        "msg_agent",
        [
          { type: "reasoning", text: `reasoning ${secret}` },
          {
            type: "tool",
            id: "tool_1",
            name: "read",
            state: { status: "completed", input: { path: secret }, content: [{ type: "text", text: secret }] },
            time: { created: 2, completed: 3 },
          },
        ],
        { created: 2, completed: 3 },
      ),
    ]

    const index = createHistoryIndex()({ messages: messagesWithTool, fetchedCount: 0 })

    expect(index.messages.some((row) => row?.text.includes(secret))).toBe(false)
    expect(createHistoryQuery()(index, secret)).toHaveLength(0)
  })

  test("requires every token and ignores queries shorter than two characters", () => {
    const index = createHistoryIndex()({ messages, fetchedCount: 0, graph })
    const search = createHistoryQuery()

    expect(search(index, "p")).toHaveLength(0)
    expect(search(index, "panel missing")).toHaveLength(0)
    expect(search(index, "panel decisions").length).toBeGreaterThan(0)
  })

  test("reuses fetched rows but updates positions and replaces overlapping and live text", () => {
    const build = createHistoryIndex()
    const search = createHistoryQuery()
    const latest = user("latest", "needle", 5)
    const overlap = user("overlap", "needle", 4)
    const live = { id: "live", type: "user" as const, text: "other", time: { created: 6 } }
    const first = build({ messages: [overlap, latest, live], fetchedCount: 2 })
    expect(search(first, "needle").map((row) => row.source.messageID)).toEqual(["latest", "overlap"])

    live.text = "needle"
    const older = user("older", "needle", 3)
    const replacement = user("overlap", "other", 4)
    const next = build({ messages: [older, replacement, latest, live], fetchedCount: 3 })
    expect(next.messages[2]).toBe(first.messages[1]!)
    expect(search(next, "needle").map((row) => row.source.messageID)).toEqual(["live", "latest", "older"])
    expect(search(next, "other").map((row) => row.source.messageID)).toEqual(["overlap"])
  })

  test("indexes 5,000 messages within the acceptance budget", () => {
    const many = Array.from({ length: 5_000 }, (_, index) => user(`m${index}`, `Message ${index} about the panel`, index))
    const started = performance.now()
    const index = createHistoryIndex()({ messages: many, fetchedCount: many.length })
    const elapsed = performance.now() - started

    expect(index.messages).toHaveLength(5_000)
    expect(elapsed).toBeLessThan(3_000)
  })
})

describe("mergeHistoryMessages", () => {
  test("prepends fetched older messages and keeps newer live messages", () => {
    const older = [user("m1", "old", 1), user("m2", "shared", 2)]
    const live = [user("m2", "shared", 2), user("m3", "new", 3)]

    expect(mergeHistoryMessages(live, older).map((message) => message.id)).toEqual(["m1", "m2", "m3"])
    expect(mergeHistoryMessages(live, [])).toBe(live)
  })

  test("ignores older live messages when the fetched history owns them", () => {
    const live = [
      user("m1", "old", 1),
      user("m2", "older", 2),
      user("m3", "shared", 3),
      user("m4", "new", 4),
      user("m5", "streaming", 5),
    ]

    const fetched = [user("m3", "shared", 3), user("m4", "new", 4)]

    expect(mergeHistoryMessages(live, fetched).map((message) => message.id)).toEqual(["m3", "m4", "m5"])
  })
})
