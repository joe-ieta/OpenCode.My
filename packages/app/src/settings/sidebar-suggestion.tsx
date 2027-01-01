import { Schema } from "effect"
import { createEffect, untrack } from "solid-js"
import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { usePlatform } from "@/runtime/platform/platform"
import { useCommand } from "@/shell/commands/command"
import { shouldSuggestSidebar, useSettings } from "@/settings/model"

const SidebarSuggestionSchema = Persistence.struct({
  seen: Schema.Boolean,
})

export function SidebarSuggestion() {
  const platform = usePlatform()
  const settings = useSettings()
  const dialog = useDialog()
  const command = useCommand()

  const [state, setState, , ready] = persisted(
    Persist.global("sidebar-suggestion"),
    SidebarSuggestionSchema,
    { seen: false },
  )

  let evaluated = false

  createEffect(() => {
    if (evaluated || !settings.ready() || !ready()) return

    if (platform.platform !== "desktop" || platform.settingsWindow) {
      evaluated = true

      return
    }

    if (state.seen) {
      evaluated = true

      return
    }

    evaluated = true

    const suggest = untrack(() =>
      shouldSuggestSidebar({
        platform: platform.platform,
        settingsWindow: platform.settingsWindow,
        seen: state.seen,
        tabLayout: settings.current.appearance?.tabLayout ?? "sidebar",
        newNavigation: settings.general.newNavigation(),
      }),
    )

    // Mark the launch as evaluated even when the layout already matches, so an explicit later change stays quiet.
    setState("seen", true)

    if (!suggest) return

    const accept = () => {
      settings.appearance.setTabLayout("sidebar")
      dialog.close()
      queueMicrotask(() => command.trigger("session-go.open"))
    }

    dialog.show(() => <DialogSidebarSuggestion onAccept={accept} />)
  })

  return null
}

function DialogSidebarSuggestion(props: { onAccept: () => void }) {
  const language = useLanguage()
  const dialog = useDialog()

  return (
    <Dialog fit>
      <DialogHeader>
        <DialogTitleGroup
          title={language.t("settings.sidebarSuggestion.title")}
          description={language.t("settings.sidebarSuggestion.description")}
        />
      </DialogHeader>
      <DialogFooter>
        <Button type="button" variant="neutral" autofocus onClick={() => dialog.close()}>
          {language.t("settings.sidebarSuggestion.dismiss")}
        </Button>
        <Button type="button" variant="contrast" onClick={props.onAccept}>
          {language.t("settings.sidebarSuggestion.confirm")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
