import { useId, useState } from 'react'
import { ChevronRight, Pin, X } from 'lucide-react'
import { IconButton } from './ui.tsx'

function windowsStartup(enabled?: boolean) {
  const request = window.plannerDesktop?.windowsStartup
  if (!request) return 'unavailable'
  try {
    return enabled === undefined ? request() : request(enabled)
  } catch {
    return 'error'
  }
}

// The invitation lasts only for the first planner session. Windows, not a
// workspace preference or backup, owns the actual startup setting.
export function useWindowsStartup(firstRun: boolean) {
  const [offer, setOffer] = useState(firstRun)
  const [status, setStatus] = useState(() => windowsStartup())
  if (status === 'unavailable') return null
  return {
    offer,
    dismiss: () => setOffer(false),
    status,
    refresh: () => setStatus(windowsStartup()),
    change: (enabled: boolean) => setStatus(windowsStartup(enabled)),
  }
}

export type WindowsStartup = ReturnType<typeof useWindowsStartup>
const messages = {
  on: 'On',
  off: 'Off',
  disabled: 'Disabled by Windows. Check Settings → Apps → Startup.',
  error: 'Couldn’t confirm the startup setting. Check Windows Settings → Apps → Startup.',
}

export function WindowsSetup({
  startup,
  invitation = false,
}: {
  startup: NonNullable<WindowsStartup>
  invitation?: boolean
}) {
  const description = useId()
  const { status } = startup
  const topic = (
    <details
      className="windows-setup"
      onToggle={(event) => {
        if (!event.currentTarget.open) return
        if (!invitation) startup.dismiss()
        startup.refresh()
      }}
    >
      <summary>
        <Pin />
        Windows startup &amp; pinning
        <ChevronRight />
      </summary>
      <div className="spread">
        <label>
          <input
            type="checkbox"
            aria-describedby={description}
            checked={status === 'on'}
            disabled={status === 'disabled' || status === 'error'}
            onChange={(event) => startup.change(event.target.checked)}
          />
          Open when I sign in to Windows
        </label>
        <small id={description} role="status">
          {messages[status]}
        </small>
      </div>
      <p>
        Right-click the planner’s taskbar icon and choose <strong>Pin to taskbar</strong>.
      </p>
    </details>
  )
  if (!invitation) return topic
  return (
    <aside className="help-topics windows-invite" aria-label="Windows startup & pinning">
      {topic}
      <IconButton name="Dismiss Windows startup & pinning" onClick={startup.dismiss}>
        <X />
      </IconButton>
    </aside>
  )
}
