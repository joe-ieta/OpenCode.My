import { batch, createMemo, createSignal, onCleanup } from "solid-js"
import { usePlugin, type MountedSession } from "@opencode/plugin/gui"
import type { SessionGenerateOutput } from "@opencode/client/promise"
import { Model } from "@opencode/schema/model"
import { Provider } from "@opencode/schema/provider"
import { Money } from "@opencode/schema/money"
import { uuid } from "@opencode/util/uuid"
import type SessionGo from "./index"
import type { ChatTurn } from "./chat-schema"
import { chatPrompt, transitionChat, type ChatEvent, type ChatState } from "./chat-machine"

// The main event stream aborts after 45 seconds without bytes. The generation endpoint sends a heartbeat every
// 15 seconds, so this only fires when the connection is actually dead, not while a model is reasoning quietly.
const STREAM_IDLE_TIMEOUT_MS = 45_000

// Match the main session's delta batching instead of rendering every provider token.
const STREAM_RENDER_INTERVAL_MS = 100

type ChatRequest = {
  readonly controller: AbortController
  timedOut: boolean
  disposed: boolean
  timer?: ReturnType<typeof setTimeout>
  dispose: () => void
}

export function createGoChat(session: () => MountedSession) {
  const ctx = usePlugin<typeof SessionGo>()
  const store = () => ctx.stores.chat(session())
  const [state, setState] = createSignal<ChatState>({ status: "idle" })
  // Text is live only until a terminal event; the store keeps answers that survive a reload.
  const [live, setLive] = createSignal<{ turn: string; text: string }>()

  const modelInfo = createMemo(() => {
    const current = session()
    const ref = store().value?.model ?? current.server.data.session.get(current.id)?.model
    const location = { directory: current.directory }

    if (!ref) return

    const info = current.server.data.location.model
      .list(location)
      ?.find((model) => model.providerID === ref.providerID && model.id === ref.id)

    const provider = current.server.data.location.provider
      .list(location)
      ?.find((provider) => provider.id === ref.providerID)

    return {
      name: info?.name ?? ref.id,
      provider: provider?.name ?? ref.providerID,
      variant: ref.variant,
      context: info?.limit.context,
      reasoning: info
        ? info.compatibility?.reasoningField !== undefined || info.variants.some((variant) => variant.id !== "none")
        : undefined,
    }
  })

  const usage = createMemo(() =>
    (store().value?.turns ?? []).reduce(
      (total, turn) => ({
        input: total.input + (turn.tokens?.input ?? 0),
        output: total.output + (turn.tokens?.output ?? 0),
        reasoning: total.reasoning + (turn.tokens?.reasoning ?? 0),
        cache: total.cache + (turn.tokens?.cache.read ?? 0) + (turn.tokens?.cache.write ?? 0),
        cost: total.cost + (turn.cost ?? 0),
      }),
      { input: 0, output: 0, reasoning: 0, cache: 0, cost: 0 },
    ),
  )

  // Resource handles only; the machine owns request identity and every terminal state.
  const requests = new Map<string, ChatRequest>()

  const dispatch = (event: ChatEvent) => {
    const previous = state()
    const next = transitionChat(previous, event)

    if (next === previous) return false
    setState(next)

    if (previous.status === "running") {
      const request = requests.get(previous.id)
      requests.delete(previous.id)

      if (request) {
        request.dispose()

        if (event.type !== "succeeded") request.controller.abort()
      }
    }

    return true
  }

  const streamingText = (turnID: string) => {
    const value = live()

    return value?.turn === turnID ? value.text : undefined
  }

  const appendLive = (turnID: string, text: string) => {
    if (!text) return
    const current = live()
    setLive({ turn: turnID, text: current?.turn === turnID ? current.text + text : text })
  }

  const generate = (turn: ChatTurn) => {
    const id = uuid()

    if (!dispatch({ type: "requested", id, turn: turn.id })) return
    setLive(undefined)
    const target = session()
    const saved = ctx.stores.chat(target)
    const controller = new AbortController()
    let pending = ""
    let flushTimer: ReturnType<typeof setTimeout> | undefined

    const request: ChatRequest = {
      controller,
      timedOut: false,
      disposed: false,
      dispose: () => {
        request.disposed = true

        if (request.timer) clearTimeout(request.timer)
        request.timer = undefined

        if (flushTimer) clearTimeout(flushTimer)
        flushTimer = undefined
      },
    }

    const current = () => {
      const value = state()

      return value.status === "running" && value.id === id
    }

    // Publish accumulated deltas in one store-independent signal write.
    const flush = () => {
      if (flushTimer) clearTimeout(flushTimer)
      flushTimer = undefined

      if (!current()) {
        pending = ""

        return
      }

      const text = pending
      pending = ""
      appendLive(turn.id, text)
    }

    const append = (text: string) => {
      if (!text) return
      pending += text

      if (!flushTimer) flushTimer = setTimeout(flush, STREAM_RENDER_INTERVAL_MS)
    }

    const touch = () => {
      if (request.disposed || request.timedOut) return

      if (request.timer) clearTimeout(request.timer)
      request.timer = setTimeout(() => {
        request.timedOut = true
        controller.abort(new Error("Go chat stream stalled"))
      }, STREAM_IDLE_TIMEOUT_MS)
    }

    const finish = (reply: SessionGenerateOutput) => {
      const answer = reply.text.trim()
      if (!answer) {
        setLive(undefined)
        dispatch({ type: "failed", id, reason: "empty" })
        return
      }

      batch(() => {
        saved.update((draft) => {
          const item = draft.turns.find((item) => item.id === turn.id)
          if (!item) return
          item.answer = answer
          item.tokens = reply.tokens
          item.cost = Money.USD.make(reply.cost)
        })
        setLive(undefined)
        dispatch({ type: "succeeded", id })
      })
    }

    const input = {
      sessionID: target.id,
      prompt: chatPrompt(saved.value?.turns ?? [], turn.question),
      experimental: saved.value?.model ? { model: saved.value.model } : undefined,
    }
    const signal = AbortSignal.any([ctx.signal, controller.signal])
    requests.set(id, request)
    touch()
    void (async () => {
      try {
        // Select the endpoint before generating, so fallback cannot submit the same question twice.
        const flags = await target.server.client.experimental.flag
          .get({ location: { directory: target.directory } }, { signal })
          .catch(() => undefined)
        if (!current()) return
        signal.throwIfAborted()
        if (flags?.data.session_go_streaming !== true) {
          if (request.timer) clearTimeout(request.timer)
          request.timer = undefined
          const reply = await target.server.client.session.generate(input, { signal })
          if (current()) finish(reply)
          return
        }

        touch()
        for await (const event of target.server.client.experimental.session.generate.stream(input, {
          signal,
          onActivity: touch,
        })) {
          if (!current()) return

          switch (event.type) {
            case "heartbeat":
              break
            case "text-delta":
              append(event.text)
              break
            case "finish": {
              flush()
              finish({ ...event, text: event.text || streamingText(turn.id) || "" })

              return
            }

            case "error":
              flush()
              dispatch({ type: "failed", id, reason: event.reason, message: event.message })

              return
          }
        }

        if (!current()) return
        flush()
        dispatch({ type: "failed", id, reason: "incomplete" })
      } catch (cause) {
        if (!current()) return
        flush()

        if (request.timedOut) dispatch({ type: "failed", id, reason: "timeout" })
        else
          dispatch({
            type: "failed",
            id,
            reason: "error",
            message: cause instanceof Error ? cause.message : String(cause),
          })
      } finally {
        request.dispose()

        if (requests.get(id) === request) requests.delete(id)
      }
    })()
  }

  const busy = () => state().status === "running"

  const running = (id: string) => {
    const current = state()

    return current.status === "running" && current.turn === id
  }

  const pending = () => store().value?.turns.find((turn) => turn.answer === undefined)

  const cancel = () => {
    const turn = pending()

    if (!turn) return
    dispatch({ type: "cancelled" })
    setLive(undefined)
    store().update((draft) => {
      draft.draft = turn.question
      draft.turns = draft.turns.filter((item) => item.id !== turn.id)
    })
  }

  onCleanup(() => {
    dispatch({ type: "disposed" })
    setLive(undefined)
  })

  return {
    ready: () => store().ready(),
    modelInfo,
    usage,
    selectedModel: () => store().value?.model,
    pickModel: async () => {
      const target = store()
      const current = target.value?.model
      const screen = ctx.screen.current()

      if (!target.ready() || busy() || !screen) return

      const selected = await screen.composer.pickModel({
        current: current
          ? { providerID: current.providerID, modelID: current.id, variant: current.variant }
          : undefined,
        defaultLabel: ctx.t("chat.follow"),
      })

      if (selected === undefined || state().status === "disposed") return
      target.update((draft) => {
        if (selected === null) {
          delete draft.model

          return
        }

        draft.model = { providerID: Provider.ID.make(selected.providerID), id: Model.ID.make(selected.modelID) }

        if (selected.variant !== undefined) draft.model.variant = Model.VariantID.make(selected.variant)
      })
    },
    canClear: () => store().ready() && (!!store().value?.turns.length || !!store().value?.draft || busy()),
    clear: () => {
      if (!store().ready()) return
      dispatch({ type: "cancelled" })
      setLive(undefined)
      store().update((draft) => {
        draft.turns = []
        draft.draft = ""
      })
    },
    turns: () => store().value?.turns ?? [],
    draft: () => store().value?.draft ?? "",
    setDraft: (value: string) =>
      store().update((draft) => {
        draft.draft = value
      }),
    busy,
    canSend: () => store().ready() && !busy() && !pending() && !!store().value?.draft.trim(),
    running,
    streaming: streamingText,
    failure: (id: string) => {
      const current = state()

      if (current.status === "failed" && current.turn === id) {
        if (current.reason === "error") return current.message ?? ctx.t("chat.error")

        if (current.reason === "incomplete") return ctx.t("chat.incomplete")

        return ctx.t(current.reason === "empty" ? "chat.emptyAnswer" : "chat.timeout")
      }

      const turn = store().value?.turns.find((item) => item.id === id)

      // A turn persisted without an answer was interrupted by a reload or a closed window.
      if (turn && turn.answer === undefined && !running(id)) return ctx.t("chat.interrupted")

      return undefined
    },
    send: () => {
      if (!store().ready() || busy() || pending()) return
      const question = store().value?.draft.trim()

      if (!question) return
      const turn = { id: uuid(), question }
      store().update((draft) => {
        draft.draft = ""
        draft.turns.push(turn)
      })
      generate(turn)
    },
    retry: () => {
      if (!store().ready() || busy()) return
      const turn = pending()

      if (turn) generate(turn)
    },
    cancel,
  }
}

export type GoChatModel = ReturnType<typeof createGoChat>
