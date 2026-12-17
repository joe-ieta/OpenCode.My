import { Show } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { Keybind } from "@opencode/ui/keybind"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettings } from "@/settings/model"

/** A row in the vertical sidebar's action block: All sessions, Automations, Settings and the like. */
export function SidebarAction(props: {
  action: string
  icon: string
  label: string
  keybind: string[]
  /** Sits beside other controls in one row instead of owning the row, so its hint belongs to a tooltip. */
  compact?: boolean
  pressed?: boolean
  current?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      data-titlebar-tab-action
      data-action={props.action}
      data-state={props.pressed || props.current ? "pressed" : undefined}
      class="group flex h-7 shrink-0 items-center rounded-[6px] text-[13px] leading-[var(--line-height-compact)] text-v2-text-text-faint hover:text-v2-text-text-base data-[state=pressed]:text-v2-text-text-base"
      classList={{ "w-full px-2 gap-2": !props.compact, "px-1 gap-1": !!props.compact }}
      aria-label={props.label}
      aria-pressed={props.pressed}
      aria-current={props.current ? "page" : undefined}
      onClick={props.onClick}
    >
      <Icon name={props.icon} class="shrink-0" />
      <span class="min-w-0 truncate">{props.label}</span>
      <Show when={!props.compact && props.keybind.length > 0}>
        <div class="ms-auto hidden shrink-0 group-hover:block group-focus-visible:block" aria-hidden="true">
          <Keybind keys={props.keybind} variant="neutral" dir="ltr" />
        </div>
      </Show>
    </button>
  )
}

/** What the sidebar's home action is called in the current layout. */
export function useSidebarHomeLabel() {
  const settings = useSettings()

  const language = useLanguage()

  return () => {
    if (settings.appearance.navigationPrototype()) return language.t("sidebar.sessions")

    if (settings.appearance.homeSearch()) return language.t("navigation.allSessions")

    return language.t("home.title")
  }
}
