import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { BugIcon, GaugeIcon, SettingsIcon } from "lucide-react"
import { describe, expect, it, vi } from "vitest"

import { CommandPalette } from "@/shell/command-palette"
import { AnchorLink } from "@/shell/link"
import { ShellContextProvider, type ShellContextValue } from "@/shell/shell-context"
import { defaultPaths, type NavGroup, type ShellSession } from "@/shell/types"

const session: ShellSession = {
  user: { id: "u1", email: "chris@example.com" },
  orgs: [],
  invitations: [],
  canCreateOrg: false,
  staff: false,
}

const closed = { open: false }

// Mirrors a rail+panel nav: two main groups (only one of which the sidebar
// shows at a time, behind the rail) plus a bottom-placed group.
const nav: NavGroup[] = [
  {
    id: "monitor",
    label: "Monitor",
    icon: BugIcon,
    items: [{ id: "issues", label: "Issues", href: "/issues" }],
  },
  {
    id: "capacity",
    label: "Capacity",
    icon: GaugeIcon,
    items: [{ id: "performance", label: "Performance", href: "/performance" }],
  },
  {
    id: "settings",
    label: "Settings",
    icon: SettingsIcon,
    placement: "bottom",
    items: [{ id: "general", label: "General", href: "/settings/general" }],
  },
]

function renderPalette(navGroups: NavGroup[], onNavigate = vi.fn()) {
  const value: ShellContextValue = {
    app: { id: "runsheet", name: "runsheet" },
    session,
    currentOrg: undefined,
    nav: navGroups,
    scope: undefined,
    environment: undefined,
    paths: defaultPaths,
    callbacks: { onSwitch: vi.fn() },
    registry: {},
    LinkComponent: AnchorLink,
    currentPath: "/",
    navigate: onNavigate,
    orgSwitcher: closed,
    setOrgSwitcher: vi.fn(),
    scopePicker: closed,
    setScopePicker: vi.fn(),
    environmentPicker: closed,
    setEnvironmentPicker: vi.fn(),
    palette: { open: true },
    setPalette: vi.fn(),
    switching: false,
    setSwitching: vi.fn(),
    contextCommands: [],
    registerCommands: vi.fn(() => () => {}),
  }
  render(
    <ShellContextProvider value={value}>
      <CommandPalette />
    </ShellContextProvider>,
  )
  return { onNavigate }
}

describe("CommandPalette: pages reach every rail section", () => {
  it("lists items from every group, including ones behind the rail panel and in a placement:'bottom' group", () => {
    renderPalette(nav)

    expect(screen.getByText("Go to Issues")).toBeInTheDocument()
    expect(screen.getByText("Go to Performance")).toBeInTheDocument() // "Capacity" group, not the first/selected one
    expect(screen.getByText("Go to General")).toBeInTheDocument() // placement: "bottom" group
  })

  it("navigates to the href of an item from a placement:'bottom' group", async () => {
    const user = userEvent.setup()
    const { onNavigate } = renderPalette(nav)

    await user.click(screen.getByText("Go to General"))

    expect(onNavigate).toHaveBeenCalledWith("/settings/general")
  })

  it("navigates to the href of an item from a group other than the first one", async () => {
    const user = userEvent.setup()
    const { onNavigate } = renderPalette(nav)

    await user.click(screen.getByText("Go to Performance"))

    expect(onNavigate).toHaveBeenCalledWith("/performance")
  })

  it("keeps every item reachable by filtering, even for a query matching a bottom-group item", async () => {
    const user = userEvent.setup()
    renderPalette(nav)

    await user.type(screen.getByPlaceholderText("Search or jump to…"), "general")

    expect(screen.getByText("Go to General")).toBeInTheDocument()
    expect(screen.queryByText("Go to Issues")).not.toBeInTheDocument()
    expect(screen.queryByText("Go to Performance")).not.toBeInTheDocument()
  })
})
