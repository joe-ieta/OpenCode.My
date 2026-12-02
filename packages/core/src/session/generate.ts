export * as SessionGenerate from "./generate.js"

import type { FileSystem } from "../filesystem.js"
import {
  ai,
  AI,
  AIError,
  Message,
  type StreamEvent,
  SystemPart,
  UnsupportedOperationError,
} from "@opencode/ai/effect"
import { Duration, Effect, Stream, type JsonSchema } from "effect"
import { Agent } from "../agent.js"
import { Bus } from "../bus.js"
import { Database } from "../database/database.js"
import { Instance } from "../instance/service.js"
import { Plugin } from "../plugin/service.js"
import type { Instructions } from "../instructions/index.js"
import { SessionContext } from "./context.js"
import { SessionEvent } from "./event.js"
import type { AgentNotFoundError } from "./error.js"
import { SessionHistory } from "./history.js"
import { SessionModelRequest } from "./model-request.js"
import { ModelRetry } from "../model-retry.js"
import type { Model } from "../model.js"
import { Tool } from "@opencode/schema/tool"
import type { Snapshot } from "../tool.js"
import type { SessionRunnerModel } from "./runner/model.js"
import type { SessionSchema } from "./schema.js"
import { SessionUsage } from "./usage.js"
import type { SessionGenerateEvent } from "@opencode/schema/session-generate"

export type Error =
  | AgentNotFoundError
  | Instructions.InitializationBlocked
  | SessionRunnerModel.Error
  | AIError
  | FileSystem.DirectoryNotFoundError

export type Result = Pick<SessionUsage.Recorded, "tokens" | "cost"> & {
  readonly text: string
  /** With `output`, the arguments the model passed to the forced output tool, not yet checked against the schema. */
  readonly output?: unknown
}

/** The forced tool a request with `output` answers through. */
export const OUTPUT_TOOL = "respond"

export interface Input {
  readonly session: SessionSchema.Info
  readonly prompt: string
  /** Without history, the request carries only `system` and `prompt`, not the Session's instructions or messages. */
  readonly history?: boolean
  readonly system?: string
  /** Serve this request with another model than the Session's. */
  readonly model?: Model.Ref
  /** A JSON Schema with an object root. The model must answer by calling {@link OUTPUT_TOOL} with matching arguments. */
  readonly output?: JsonSchema.JsonSchema
}

const prepare = Effect.fn("SessionGenerate.prepare")(function* (input: Input, database: Database.Interface) {
  const context = yield* SessionContext.Service
  // Without history, skip context.select() (MCP flush, tool snapshot, and instruction loading) so parallel llm() calls
  // don't pay full session-preflight overhead only to discard the result.
  return yield* input.history === false
    ? Effect.gen(function* () {
        const agent = input.session.agent ?? Agent.defaultID
        const model = yield* context.resolveModel(
          input.model === undefined ? input.session : { ...input.session, model: input.model },
          { kind: "generate", agent },
        )
        const req = yield* context.request.generate({
          session: input.session,
          agent,
          model,
          tools: input.output === undefined ? undefined : outputTools(input.output),
          system: input.system === undefined ? [] : [SystemPart.make(input.system)],
          messages: [Message.user(input.prompt)],
          ...(input.output === undefined ? {} : { toolChoice: { type: "tool", name: OUTPUT_TOOL } }),
        })
        return { session: input.session, model, prepared: req }
      })
    : Effect.gen(function* () {
        const selection = yield* context.select(input.session.id)
        const model = yield* context.resolveModel(
          input.model === undefined ? selection.session : { ...selection.session, model: input.model },
          { kind: "generate", agent: selection.agent.id },
        )
        const history = yield* SessionHistory.preview(
          database.db,
          selection.session.id,
          selection.instructions,
          model.ref,
        )
        const transcript = SessionModelRequest.baseTranscript({
          agent: selection.agent.info,
          model,
          tools: selection.tools,
          initial: history.initial,
          messages: history.messages,
        })
        const req = yield* context.request.generate({
          session: selection.session,
          agent: selection.agent.id,
          model,
          tools: input.output === undefined ? selection.tools : outputTools(input.output),
          system: [...transcript.system, ...(input.system === undefined ? [] : [SystemPart.make(input.system)])],
          messages: [
            ...transcript.messages,
            ...(history.instructionUpdate ? [Message.system(history.instructionUpdate)] : []),
            Message.user(input.prompt),
          ],
          ...(input.output === undefined ? {} : { toolChoice: { type: "tool", name: OUTPUT_TOOL } }),
        })
        return { session: selection.session, model, prepared: req }
      })
})

/**
 * Generates text from current Session context without mutating history.
 * Usage is reported like a step's and added to the Session's totals.
 */
export const generate = Effect.fn("SessionGenerate.generate")(function* (input: Input) {
  const instances = yield* Instance.Service
  const database = yield* Database.Service
  const llm = yield* AI.Service
  const bus = yield* Bus.Service

  return yield* Effect.gen(function* () {
    yield* Plugin.awaitActivation
    const prepared = yield* prepare(input, database)
    yield* Effect.logInfo("sending session generation request", {
      sessionID: prepared.session.id,
      providerID: prepared.model.ref.providerID,
      modelID: prepared.model.ref.id,
    })
    const send = llm.generate(prepared.prepared.request, prepared.prepared.options).pipe(ModelRetry.retry)
    // Providers or gateways that only accept tool_choice: "auto" reject named toolChoice (#45953). Fall back once to
    // "auto" with only the output tool offered, nudging the model to call it.
    const response = yield* input.output === undefined
      ? send
      : send.pipe(
          Effect.catchIf(isToolChoiceRejected, () =>
            llm
              .generate(
                {
                  ...prepared.prepared.request,
                  toolChoice: { type: "auto" },
                  system: [
                    ...prepared.prepared.request.system,
                    SystemPart.make(`Return your answer by calling the \`${OUTPUT_TOOL}\` tool.`),
                  ],
                },
                prepared.prepared.options,
              )
              .pipe(ModelRetry.retry),
          ),
        )
    const usage = SessionUsage.record(response.usage, prepared.model.cost)
    yield* bus.publish(SessionEvent.UsageRecorded, {
      sessionID: prepared.session.id,
      source: "generate",
      cost: usage.cost,
      tokens: usage.tokens,
    })
    const call =
      input.output === undefined
        ? undefined
        : Message.toolCalls(response.message).find((item) => item.name === OUTPUT_TOOL)
    return {
      text: Message.text(response.message),
      ...(call === undefined ? {} : { output: call.input }),
      cost: usage.cost,
      tokens: usage.tokens,
    }
  }).pipe(instances.provide(input.session))
})

/**
 * Streams one transient generation from current Session context. Text arrives as the provider produces it, then exactly
 * one `finish` or `error` event ends the stream. Errors are data events so a connection can carry partial output.
 */
export const stream = Effect.fn("SessionGenerate.stream")(function* (input: Input) {
  const instances = yield* Instance.Service
  const database = yield* Database.Service
  const llm = yield* AI.Service
  const bus = yield* Bus.Service

  return yield* Effect.gen(function* () {
    if (input.output !== undefined)
      return yield* new AIError({
        reason: new UnsupportedOperationError({
          message: "Streaming generation does not support structured output.",
          operation: "generate",
        }),
      })
    const prepared = yield* prepare(input, database)
    yield* Effect.logInfo("sending session generation request", {
      sessionID: prepared.session.id,
      providerID: prepared.model.ref.providerID,
      modelID: prepared.model.ref.id,
    })
    const decide = yield* ModelRetry.policy

    type StreamState = {
      readonly events: StreamEvent[]
      emitted: boolean
      terminal: boolean
    }
    const output = (current: StreamState, events: ReadonlyArray<SessionGenerateEvent.StreamEvent>) =>
      [current, events] as const
    const attempt = (): Stream.Stream<SessionGenerateEvent.StreamEvent, never> => {
      const state: StreamState = { events: [], emitted: false, terminal: false }
      return llm.stream(prepared.prepared.request, prepared.prepared.options).pipe(
        Stream.mapAccumEffect(
          () => state,
          (current, event) =>
            Effect.gen(function* () {
              current.events.push(event)
              if (event.type === "text-delta") {
                if (!event.text) return output(current, [])
                current.emitted = true
                return output(current, [{ type: "text-delta", text: event.text }])
              }
              if (event.type !== "finish") return output(current, [])
              if (current.terminal) return output(current, [])
              const response = yield* ai.collect(Stream.fromIterable(current.events))
              const usage = SessionUsage.record(response.usage ?? response.steps.at(-1)?.usage, prepared.model.cost)
              yield* bus.publish(SessionEvent.UsageRecorded, {
                sessionID: prepared.session.id,
                source: "generate",
                ...usage,
              })
              current.terminal = true
              return output(current, [
                { type: "finish", text: Message.text(response.message), tokens: usage.tokens, cost: usage.cost },
              ])
            }),
        ),
        // A provider stream that closes without a finish is as unusable as a failure, but it fails successfully.
        Stream.concat(
          Stream.suspend(() =>
            state.terminal
              ? Stream.empty
              : Stream.make(failureEvent("incomplete", "The model response ended before it finished.")),
          ),
        ),
        Stream.catch((error) => {
          if (state.terminal) return Stream.empty
          if (state.emitted) return Stream.make(failureEvent(timeoutReason(error), error.message))
          return Stream.unwrap(
            Effect.gen(function* () {
              const decision = yield* decide({ cause: error, retry: error.isRetryable })
              if (!decision?.retry) return Stream.make(failureEvent(timeoutReason(error), error.message))
              yield* Effect.sleep(Duration.millis(decision.delay))
              return attempt()
            }),
          )
        }),
      )
    }

    return attempt()
  }).pipe(instances.provide(input.session))
})

const failureEvent = (
  reason: "timeout" | "incomplete" | "error",
  message: string,
): SessionGenerateEvent.StreamEvent => ({ type: "error", reason, message })

const timeoutReason = (error: AIError): "timeout" | "error" =>
  error.reason._tag === "Timeout" ||
  (error.reason._tag === "Transport" &&
    (error.reason.code === "Timeout" || error.reason.code === "idle-timeout"))
    ? "timeout"
    : "error"

const isToolChoiceRejected = (error: unknown): error is AIError => {
  if (!(error instanceof AIError)) return false
  if (error.reason._tag === "UnsupportedOperation") return true
  if (error.reason._tag !== "InvalidRequest") return false
  if (error.reason.parameter === "tool_choice" || error.reason.parameter === "toolChoice") return true
  return /tool[_ ]?choice/i.test(`${error.reason.message}\n${error.reason.body ?? ""}`)
}

// Only the output tool, so the model has nothing else to call; the forced choice makes it answer through it.
const outputTools = (schema: JsonSchema.JsonSchema): Snapshot => ({
  definitions: [
    { type: "tool", name: OUTPUT_TOOL, description: "Return your answer by calling this tool.", inputSchema: schema },
  ],
  execute: () => new Tool.Error({ message: `${OUTPUT_TOOL} only carries the answer; it does not run.` }),
})
