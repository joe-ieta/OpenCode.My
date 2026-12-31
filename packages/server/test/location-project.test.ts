import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { OpenCode } from "@opencode/client"
import { Effect } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const client = (handler: (request: Request) => Promise<Response>) =>
  OpenCode.make({
    baseUrl: "http://opencode.local",
    fetch: Object.assign((input: string | URL | Request, init?: RequestInit) => handler(new Request(input, init)), {
      preconnect: fetch.preconnect,
    }),
  })

const setup = Effect.gen(function* () {
  const dir = (yield* tmpdirScoped("opencode-location-project-")).path
  const config = path.join(dir, "config")
  const browsed = path.join(dir, "browsed")
  const sessionDir = path.join(dir, "session")
  yield* Effect.promise(() => Promise.all([config, browsed, sessionDir].map((item) => fs.mkdir(item, { recursive: true }))))
  const handler = yield* ServerFetch.make({
    app: { version: "test" },
    database: { path: ":memory:" },
    config: { directory: config, project: false, claude: false },
    models: { fetch: false },
    fs: { filewatcher: false },
  })
  return { api: client(handler), browsed, sessionDir }
})

it.live("reading a location never registers a project; persist=true and sessions do", () =>
  Effect.gen(function* () {
    const { api, browsed, sessionDir } = yield* setup

    const location = yield* Effect.promise(() => api.location.get({ location: { directory: browsed } }))
    yield* Effect.promise(() => api.agent.list({ location: { directory: browsed } }))
    const before = yield* Effect.promise(() => api.project.list())
    expect(before.some((project) => project.id === location.project.id)).toBe(false)

    yield* Effect.promise(() => api.location.get({ location: { directory: browsed }, persist: true }))
    const registered = yield* Effect.promise(() => api.project.list())
    expect(registered.some((project) => project.id === location.project.id)).toBe(true)

    const session = yield* Effect.promise(() => api.session.create({ location: { directory: sessionDir } }))
    const after = yield* Effect.promise(() => api.project.list())
    expect(after.some((project) => project.id === session.projectID)).toBe(true)
  }),
)
