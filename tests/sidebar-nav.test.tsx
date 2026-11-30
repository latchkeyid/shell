import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { BugIcon, SettingsIcon } from "lucide-react"
import { describe, expect, it } from "vitest"

import { Sidebar, SidebarContent, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AnchorLink } from "@/shell/link"
import { ShellContextProvider, type ShellContextValue } from "@/shell/shell-context"
import { AppSidebar, SidebarGroups } from "@/shell/sidebar-nav"
import { defaultPaths, type NavGroup } from "@/shell/types"

const noop = () => {}

function iconGroups(): NavGroup[] {
  return [
    {
      id: "monitor",
      label: "Monitor",
      icon: BugIcon,
      items: [
        { id: "issues", label: "Issues", href: "/issues" },
        { id: "performance", label: "Performance", href: "/performance" },
      ],
    },
    {
      id: "settings",
      label: "Settings",
      icon: SettingsIcon,
      placement: "bottom",
      items: [{ id: "general", label: "General", href: "/settings/general" }],
    },
  ]
}

function shellValue(appId: string, currentPath: string, nav: NavGroup[]): ShellContextValue {
  const closed = { open: false }
  return {
    app: { id: appId, name: appId },
    session: {
      user: { id: "u1", email: "chris@example.com" },
      orgs: [{ slug: "acme", name: "Acme", role: "member" }],
      currentOrg: "acme",
      invitations: [],
      canCreateOrg: false,
      staff: false,
    },
    currentOrg: undefined,
    nav,
    paths: defaultPaths,
    callbacks: { onSwitch: () => {} },
    registry: {},
    LinkComponent: AnchorLink,
    currentPath,
    navigate: () => {},
    orgSwitcher: closed,
    setOrgSwitcher: noop,
    scopePicker: closed,
    setScopePicker: noop,
    environmentPicker: closed,
    setEnvironmentPicker: noop,
    palette: closed,
    setPalette: noop,
    switching: false,
    setSwitching: noop,
    contextCommands: [],
    registerCommands: () => () => {},
  }
}

function renderAppSidebar(appId: string, currentPath: string, nav: NavGroup[]) {
  return render(
    <TooltipProvider>
      <SidebarProvider>
        <ShellContextProvider value={shellValue(appId, currentPath, nav)}>
          <AppSidebar />
        </ShellContextProvider>
      </SidebarProvider>
    </TooltipProvider>,
  )
}

function renderGroups(groups: NavGroup[], activeItem: NavGroup["items"][number] | undefined) {
  return render(
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar>
          <SidebarContent>
            <SidebarGroups groups={groups} activeItem={activeItem} isPinned={() => false} onTogglePin={noop} />
          </SidebarContent>
        </Sidebar>
      </SidebarProvider>
    </TooltipProvider>,
  )
}

describe("SidebarGroups: rail+panel (groups carry icons)", () => {
  const groups: NavGroup[] = [
    {
      id: "monitor",
      label: "Monitor",
      icon: BugIcon,
      items: [
        { id: "issues", label: "Issues", href: "/issues", count: 128 },
        { id: "performance", label: "Performance", href: "/performance" },
      ],
    },
    {
      id: "settings",
      label: "Settings",
      icon: SettingsIcon,
      placement: "bottom",
      items: [{ id: "general", label: "General", href: "/settings/general" }],
    },
  ]

  it("renders one rail row per group, marks the active group, and orders bottom groups before the collapse toggle", () => {
    const { container } = renderGroups(groups, groups[0]!.items[1]) // "Performance" is active -> Monitor is the active group

    const railRows = container.querySelectorAll('[data-slot="nav-rail-item"]')
    expect(railRows).toHaveLength(2)

    const monitorRow = screen.getByRole("button", { name: "Monitor" })
    const settingsRow = screen.getByRole("button", { name: "Settings" })
    expect(monitorRow.querySelector("svg")).toBeTruthy()
    expect(settingsRow.querySelector("svg")).toBeTruthy()

    expect(monitorRow).toHaveAttribute("aria-current", "true")
    expect(settingsRow).not.toHaveAttribute("aria-current")

    const railOrder = Array.from(
      container.querySelectorAll('[data-slot="nav-rail-item"], [data-slot="sidebar-trigger"]'),
    ).map((el) => el.getAttribute("aria-label") ?? el.getAttribute("data-slot"))
    expect(railOrder).toEqual(["Monitor", "Settings", "sidebar-trigger"])
  })

  it("heads the panel with the active group's uppercase label and highlights the active item, with counts on the right", () => {
    const { container } = renderGroups(groups, groups[0]!.items[1])

    const heading = container.querySelector('[data-slot="nav-panel"] [data-slot="sidebar-group-label"]')
    expect(heading).toHaveTextContent("Monitor")
    expect(heading).toHaveClass("uppercase")

    const issuesButton = screen.getByRole("link", { name: /Issues/ }).closest('[data-slot="sidebar-menu-button"]')
    const performanceButton = screen
      .getByRole("link", { name: /Performance/ })
      .closest('[data-slot="sidebar-menu-button"]')
    expect(performanceButton).toHaveAttribute("data-active", "true")
    expect(issuesButton).toHaveAttribute("data-active", "false")

    expect(screen.getByText("128")).toBeInTheDocument()
    expect(screen.queryByText("General")).not.toBeInTheDocument() // Settings panel isn't shown; Monitor is active
  })
})

describe("SidebarGroups: single-level fallback (no group carries an icon)", () => {
  const groups: NavGroup[] = [
    {
      id: "monitor",
      label: "Monitor",
      items: [
        { id: "issues", label: "Issues", href: "/issues", count: 128 },
        { id: "performance", label: "Performance", href: "/performance" },
      ],
    },
    {
      id: "settings",
      label: "Settings",
      items: [{ id: "general", label: "General", href: "/settings/general" }],
    },
  ]

  it("renders no rail and matches today's flat group list", () => {
    const { container } = renderGroups(groups, groups[0]!.items[1])

    expect(container.querySelector('[data-slot="nav-rail-item"]')).toBeNull()
    expect(container.querySelector('[data-slot="nav-rail-panel"]')).toBeNull()

    const groupLabels = Array.from(container.querySelectorAll('[data-slot="sidebar-group-label"]')).map(
      (el) => el.textContent,
    )
    expect(groupLabels).toEqual(["Monitor", "Settings"])

    // Both groups' items render in one flat list, not behind a selectable panel.
    expect(screen.getByText("Issues")).toBeInTheDocument()
    expect(screen.getByText("General")).toBeInTheDocument()
    expect(screen.getByText("128")).toBeInTheDocument()

    const performanceButton = screen
      .getByRole("link", { name: /Performance/ })
      .closest('[data-slot="sidebar-menu-button"]')
    expect(performanceButton).toHaveAttribute("data-active", "true")
  })
})

describe("AppSidebar: remembers the rail's selected group and collapsed state per app", () => {
  it("restores the clicked group and the collapsed state after remount with the same app.id; a different app.id starts fresh", async () => {
    const user = userEvent.setup()
    const nav = iconGroups()

    const first = renderAppSidebar("app1", "/issues", nav)
    expect(first.container.querySelector('[data-slot="sidebar"]')).toHaveAttribute("data-state", "expanded")
    expect(
      first.container.querySelector('[data-slot="nav-panel"] [data-slot="sidebar-group-label"]'),
    ).toHaveTextContent("Monitor")

    await user.click(screen.getByRole("button", { name: "Settings" }))
    expect(
      first.container.querySelector('[data-slot="nav-panel"] [data-slot="sidebar-group-label"]'),
    ).toHaveTextContent("Settings")

    const trigger = first.container.querySelector('[data-slot="sidebar-trigger"]') as HTMLElement
    await user.click(trigger)
    expect(first.container.querySelector('[data-slot="sidebar"]')).toHaveAttribute("data-state", "collapsed")

    first.unmount()

    const second = renderAppSidebar("app1", "/issues", nav)
    expect(second.container.querySelector('[data-slot="sidebar"]')).toHaveAttribute("data-state", "collapsed")
    expect(
      second.container.querySelector('[data-slot="nav-panel"] [data-slot="sidebar-group-label"]'),
    ).toHaveTextContent("Settings")
    second.unmount()

    const third = renderAppSidebar("app2", "/issues", nav)
    expect(third.container.querySelector('[data-slot="sidebar"]')).toHaveAttribute("data-state", "expanded")
    expect(
      third.container.querySelector('[data-slot="nav-panel"] [data-slot="sidebar-group-label"]'),
    ).toHaveTextContent("Monitor")
  })
})

describe("AppSidebar: the rail's active section follows navigation", () => {
  it("rerenders with currentPath pointing at an item in another group and switches the rail's aria-current and the panel header", () => {
    const nav = iconGroups()
    const { container, rerender } = renderAppSidebar("app3", "/issues", nav)

    expect(screen.getByRole("button", { name: "Monitor" })).toHaveAttribute("aria-current", "true")
    expect(container.querySelector('[data-slot="nav-panel"] [data-slot="sidebar-group-label"]')).toHaveTextContent(
      "Monitor",
    )

    rerender(
      <TooltipProvider>
        <SidebarProvider>
          <ShellContextProvider value={shellValue("app3", "/settings/general", nav)}>
            <AppSidebar />
          </ShellContextProvider>
        </SidebarProvider>
      </TooltipProvider>,
    )

    expect(screen.getByRole("button", { name: "Settings" })).toHaveAttribute("aria-current", "true")
    expect(screen.getByRole("button", { name: "Monitor" })).not.toHaveAttribute("aria-current")
    expect(container.querySelector('[data-slot="nav-panel"] [data-slot="sidebar-group-label"]')).toHaveTextContent(
      "Settings",
    )
  })
})
