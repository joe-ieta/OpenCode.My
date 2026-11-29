import { Dialog, DialogTitle } from "@opencode/ui/dialog"
import { usePlugin } from "@opencode/plugin/gui"
import GoChatPanel from "./chat-panel"
import type { GoChatModel } from "./chat-model"
import type SessionGo from "./index"

export default function GoChatDialog(props: { model: GoChatModel; onRestore: () => void; onCollapse: () => void }) {
  const ctx = usePlugin<typeof SessionGo>()
  const panel = document.querySelector<HTMLElement>('[data-slot="session-chat-panel"]')
  const available = Math.max(320, window.innerWidth - 32)

  const width = panel && panel.getBoundingClientRect().width > 320
    ? Math.min(available, Math.max(320, Math.round(panel.getBoundingClientRect().width - 24)))
    : Math.min(960, available)

  return (
    <div class="contents" data-component="session-go-chat-dialog" style={{ "--dialog-maximized-width": `${width}px` }}>
      <Dialog size="maximized" preventBackdropDismiss>
        <div class="sr-only">
          <DialogTitle>{ctx.t("chat.title")}</DialogTitle>
        </div>
        <GoChatPanel model={props.model} visible maximized onResize={props.onRestore} onClose={props.onCollapse} />
      </Dialog>
    </div>
  )
}
