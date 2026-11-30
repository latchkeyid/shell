import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { BugIcon, SettingsIcon } from "lucide-react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Sidebar, SidebarContent, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AnchorLink } from "@/shell/link"
import { ShellContextProvider, type ShellContextValue } from "@/shell/shell-context"
import { SidebarGroups } from "@/shell/sidebar-nav"
import { defaultPaths, type NavGroup } from "@/shell/types"

const noop = () => {}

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

describe("AppSidebar: mobile drawer (useIsMobile true)", () => {
  const groups: NavGroup[] = [
    {
      id: "monitor",
      label: "Monitor",
      icon: BugIcon,
      items: [{ id: "issues", label: "Issues", href: "/issues" }],
    },
    {
      id: "settings",
      label: "Settings",
      icon: SettingsIcon,
      placement: "bottom",
      items: [{ id: "general", label: "General", href: "/settings/general" }],
    },
  ]

  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 500 })
  })

  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1024 })
  })

  function renderMobile() {
    const navigate = vi.fn()
    const shell: ShellContextValue = {
      app: { id: "test", name: "Test" },
      session: { user: { id: "u1", email: "u1@example.com" }, orgs: [], invitations: [], canCreateOrg: false, staff: false },
      currentOrg: undefined,
      nav: groups,
      paths: defaultPaths,
      callbacks: { onSwitch: noop },
      registry: {},
      LinkComponent: AnchorLink,
      currentPath: "/",
      navigate,
      orgSwitcher: { open: false },
      setOrgSwitcher: noop,
      scopePicker: { open: false },
      setScopePicker: noop,
      environmentPicker: { open: false },
      setEnvironmentPicker: noop,
      palette: { open: false },
      setPalette: noop,
      switching: false,
      setSwitching: noop,
      contextCommands: [],
      registerCommands: () => noop,
    }

    render(
      <ShellContextProvider value={shell}>
        <TooltipProvider>
          <SidebarProvider>
            {/* Mirrors PageActionBar's trigger, which lives outside the Sidebar/Sheet tree. */}
            <SidebarTrigger aria-label="Toggle sidebar" />
            <Sidebar collapsible="icon">
              <SidebarContent>
                <SidebarGroups groups={groups} activeItem={undefined} isPinned={() => false} onTogglePin={noop} />
              </SidebarContent>
            </Sidebar>
          </SidebarProvider>
        </TooltipProvider>
      </ShellContextProvider>,
    )

    return { navigate }
  }

  it("opens the rail and panel together inside one drawer, navigates and closes it on a panel row click, and closes on Escape without navigating", async () => {
    const user = userEvent.setup()
    const { navigate } = renderMobile()

    expect(screen.queryByRole("dialog")).toBeNull()

    await user.click(screen.getByRole("button", { name: "Toggle sidebar" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.querySelector('[data-slot="nav-rail"]')).not.toBeNull()
    expect(dialog.querySelector('[data-slot="nav-panel"]')).not.toBeNull()

    const issuesLink = screen.getByRole("link", { name: "Issues" })
    await user.click(issuesLink)
    expect(navigate).toHaveBeenCalledWith("/issues")
    expect(screen.queryByRole("dialog")).toBeNull()

    await user.click(screen.getByRole("button", { name: "Toggle sidebar" }))
    await screen.findByRole("dialog")
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(navigate).toHaveBeenCalledTimes(1)
  })
})
