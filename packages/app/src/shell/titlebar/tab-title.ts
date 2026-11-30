import { isFallbackTitle } from "@opencode/util/session-title-fallback"
import type { SessionInfo } from "@opencode/client/promise"
import type { useLanguage } from "@/runtime/i18n/language"
import { getRelativeTime } from "@/shell/time"

// Draft, preparing, and untitled session tabs share one localized label.
export function sessionTabTitle(title: string | undefined, fallback: string) {
  return !title || isFallbackTitle(title) ? fallback : title
}

// Hints keep this short: minutes, hours or days for a recent run, then the date.
export function sessionLastRunLabel(time: SessionInfo["time"] | undefined, language: ReturnType<typeof useLanguage>) {
  if (time?.idle === undefined) return

  return language.t("sidebar.session.lastRun", {
    time: getRelativeTime(new Date(time.idle).toISOString(), language.t, language.intl()),
  })
}

// The Side bar hint keeps the whole session on one line: when it started, when its last run ended, and how long
// that last run took.
export function sessionTimelineLabel(
  session: Pick<SessionInfo, "time"> | undefined,
  language: ReturnType<typeof useLanguage>,
) {
  const time = session?.time

  if (!time) return

  const created = new Intl.DateTimeFormat(language.intl(), {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(time.created))
  const busy = time.busy
  const idle = time.idle

  if (busy === undefined && idle === undefined) return language.t("sidebar.session.timelineNever", { created })

  const running = busy !== undefined && (idle === undefined || busy > idle)
  const ended = running
    ? language.t("sidebar.inbox.time.now")
    : getRelativeTime(new Date(idle!).toISOString(), language.t, language.intl())
  const duration = busy === undefined ? "—" : shortDuration((running ? Date.now() : idle!) - busy)

  return language.t("sidebar.session.timeline", { created, ended, duration })
}

function shortDuration(milliseconds: number) {
  const seconds = Math.max(0, Math.round(milliseconds / 1000))

  if (seconds < 60) return seconds + "s"

  const minutes = Math.floor(seconds / 60)

  if (minutes < 60) return minutes + "m" + (seconds % 60 === 0 ? "" : (seconds % 60) + "s")

  const hours = Math.floor(minutes / 60)

  return hours + "h" + (minutes % 60 === 0 ? "" : (minutes % 60) + "m")
}
