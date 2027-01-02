import { describe, expect, test } from "bun:test"
import { createRoot } from "solid-js"
import type { HistoryClient } from "./history-fetch"
import { createTurnCounts, type TurnCounts } from "./turn-count"

const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve))

function fixture(run: (turnCounts: TurnCounts) => Promise<void> | void) {
  let turnCounts: TurnCounts | undefined

  const dispose = createRoot((stop) => {
    turnCounts = createTurnCounts()

    return stop
  })

  return Promise.resolve(run(turnCounts!)).finally(() => {
    turnCounts?.dispose()
    dispose()
  })
}

describe("turn counts", () => {
  test("publishes the panel's count and skips a background read for the same revision", () =>
    fixture(async (turnCounts) => {
      const calls: string[] = []

      const client: HistoryClient = {
        message: {
          list: async (input) => {
            calls.push(input.sessionID)

            return { data: [], cursor: { next: null }, count: 7 }
          },
        },
      }

      turnCounts.publish("ses_1", 4, 10)
      expect(turnCounts.count("ses_1")).toBe(4)

      turnCounts.ensure({ sessionID: "ses_1", client, revision: 10 })
      await tick()
      expect(calls).toEqual([])

      turnCounts.ensure({ sessionID: "ses_1", client, revision: 12 })
      await tick()
      await tick()
      expect(calls).toEqual(["ses_1"])
      expect(turnCounts.count("ses_1")).toBe(7)
    }))

  test("runs two reads at a time and coalesces a session until its latest revision lands", () =>
    fixture(async (turnCounts) => {
      const started: string[] = []
      const pending = new Map<string, (count: number) => void>()

      const client: HistoryClient = {
        message: {
          list: (input) =>
            new Promise((resolve) => {
              started.push(input.sessionID)
              pending.set(input.sessionID, (count) => resolve({ data: [], cursor: { next: null }, count }))
            }),
        },
      }

      turnCounts.ensure({ sessionID: "a", client, revision: 1 })
      turnCounts.ensure({ sessionID: "b", client, revision: 1 })
      turnCounts.ensure({ sessionID: "c", client, revision: 1 })
      expect(started).toEqual(["a", "b"])

      turnCounts.ensure({ sessionID: "a", client, revision: 2 })
      pending.get("a")!(3)
      await tick()
      await tick()
      expect(started).toEqual(["a", "b", "c"])
      pending.get("b")!(4)
      await tick()
      await tick()
      expect(started).toEqual(["a", "b", "c", "a"])
      pending.get("c")!(5)
      pending.get("a")!(6)
      await tick()
      await tick()
      await tick()
      expect(turnCounts.count("a")).toBe(6)
      expect(turnCounts.count("b")).toBe(4)
      expect(turnCounts.count("c")).toBe(5)
    }))
})
