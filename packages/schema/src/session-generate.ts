export * as SessionGenerateEvent from "./session-generate.js"

import { Schema } from "effect"
import { Money } from "./money.js"
import { TokenUsage } from "./token-usage.js"

/**
 * One server-sent event of a transient Session generation. Text fragments arrive as they are produced, then exactly
 * one `finish` or `error` ends the stream. `heartbeat` only keeps the connection alive.
 */
export const StreamEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("text-delta"),
    text: Schema.String.annotate({ description: "Text produced since the previous text event." }),
  }),
  Schema.Struct({
    type: Schema.Literal("finish"),
    text: Schema.String.annotate({ description: "The complete answer." }),
    tokens: TokenUsage.Info,
    cost: Money.USD,
  }),
  Schema.Struct({
    type: Schema.Literal("error"),
    reason: Schema.Literals(["timeout", "incomplete", "error"]).annotate({
      description:
        "Why the answer stopped: `timeout` when the provider timed out, `incomplete` when the stream ended without a finish, and `error` for other failures.",
    }),
    message: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("heartbeat"),
  }),
]).annotate({ identifier: "SessionGenerate.StreamEvent" })

export type StreamEvent = Schema.Schema.Type<typeof StreamEvent>
