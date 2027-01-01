import { Context, Effect, Layer } from "effect"
import { Info, Ref, response } from "@opencode/schema/location"
import { FSUtil } from "@opencode/util/fs-util"
import { EnvironmentHost } from "./environment/host.js"
import { Project } from "./project.js"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { makeLocationNode, tags } from "@opencode/util/effect/app-node"

export * as Location from "./location.js"

export { Info, Ref, response }

export interface Interface extends Info {
  readonly vcs?: Project.Vcs
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Location") {}

export const node = LayerNode.unbound(Service, tags.values.location)

const layer = (ref: Ref) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const project = yield* Project.Service
      const host = yield* EnvironmentHost.Service
      const local = ref.workspaceID === undefined && host.available
      // Reading or browsing a Location never creates, unarchives, or announces a Project row.
      // Explicit actions such as adding a project or creating a Session persist it instead.
      const resolved = yield* project.resolve(ref.directory, { persist: false, local })
      return Service.of({
        directory: ref.directory,
        workspaceID: ref.workspaceID,
        project: { id: resolved.id, directory: resolved.directory, canonical: resolved.canonical },
        vcs: resolved.vcs,
      })
    }),
  )

// What every bound Location stands on, whatever its directory.
export const dependencies = [EnvironmentHost.node, FSUtil.node, Project.node] as const

export const boundNode = (ref: Ref) =>
  makeLocationNode({
    service: Service,
    layer: layer(ref),
    deps: dependencies,
  })
