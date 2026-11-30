import { render, screen } from "@testing-library/react"
import { BugIcon, SettingsIcon } from "lucide-react"
import { describe, expect, it } from "vitest"

import { Sidebar, SidebarContent, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { SidebarGroups } from "@/shell/sidebar-nav"
import type { NavGroup } from "@/shell/types"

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
