import { Dialog, DialogTitle } from "@opencode/ui/dialog"
import { usePlugin } from "@opencode/plugin/gui"
import { createSignal, onCleanup } from "solid-js"
import GoChatPanel from "./chat-panel"
import type { GoChatModel } from "./chat-model"
import type SessionGo from "./index"

export default function GoChatDialog(props: { model: GoChatModel; onRestore: () => void; onCollapse: () => void }) {
  const ctx = usePlugin<typeof SessionGo>()
  const panel = document.querySelector<HTMLElement>('[data-slot="session-chat-panel"]')

  const measure = () => {
    const panelWidth = panel?.getBoundingClientRect().width ?? 0

    return panelWidth > 320 ? Math.max(320, Math.round(panelWidth - 24)) : 960
  }

  const [width, setWidth] = createSignal(measure())

  if (panel) {
    const observer = new ResizeObserver(() => setWidth(measure()))
    observer.observe(panel)
    onCleanup(() => observer.disconnect())
  }

  return (
    <div class="contents" data-component="session-go-chat-dialog" style={{ "--dialog-maximized-width": `${width()}px` }}>
      <Dialog size="maximized" preventBackdropDismiss>
        <div class="sr-only">
          <DialogTitle>{ctx.t("chat.title")}</DialogTitle>
        </div>
        <GoChatPanel model={props.model} visible maximized onResize={props.onRestore} onClose={props.onCollapse} />
      </Dialog>
    </div>
  )
}
