import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { BugIcon, GaugeIcon, SettingsIcon } from "lucide-react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AnchorLink } from "@/shell/link"
import { ShellContextProvider, type ShellContextValue } from "@/shell/shell-context"
import { AppSidebar } from "@/shell/sidebar-nav"
import { ThemeProvider } from "@/shell/theme-provider"
import { defaultPaths, type NavGroup } from "@/shell/types"

const noop = () => {}

const flatGroups: NavGroup[] = [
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

const railGroups: NavGroup[] = [
  {
    id: "monitor",
    label: "Monitor",
    icon: BugIcon,
    items: [
      { id: "issues", label: "Issues", href: "/issues", count: 128 },
      { id: "performance", label: "Performance", href: "/performance", icon: GaugeIcon },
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

type Fixture = {
  nav: NavGroup[]
  currentPath?: string
  loading?: boolean
  seedPins?: string[]
}

function Harness({ nav, currentPath = "/", loading = false, seedPins = [] }: Fixture) {
  const navigate = vi.fn()
  const shell: ShellContextValue = {
    app: { id: "test", name: "Test" },
    session: { user: { id: "u1", email: "u1@example.com" }, orgs: [], invitations: [], canCreateOrg: false, staff: false },
    currentOrg: undefined,
    nav,
    paths: defaultPaths,
    callbacks: { onSwitch: noop },
    registry: {},
    LinkComponent: AnchorLink,
    currentPath,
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

  return (
    <ShellContextProvider value={shell}>
      <TooltipProvider>
        <SidebarProvider>
          {/* Mirrors PageActionBar's trigger, which lives outside the Sidebar/Sheet tree. */}
          <SidebarTrigger aria-label="Toggle sidebar" />
          <AppSidebar loading={loading} seedPins={seedPins} />
        </SidebarProvider>
      </TooltipProvider>
    </ShellContextProvider>
  )
}

function renderInTheme(mode: "light" | "dark", fixture: Fixture) {
  return render(
    <ThemeProvider defaultMode={mode}>
      <Harness {...fixture} />
    </ThemeProvider>,
  )
}

type State = {
  name: string
  fixture: Fixture
  mobile?: boolean
}

const states: State[] = [
  {
    name: "flat list — no group carries icon or placement",
    fixture: { nav: flatGroups, currentPath: "/performance", seedPins: ["issues"] },
  },
  {
    name: "rail+panel — a group carries an icon, active item is in the main group",
    fixture: { nav: railGroups, currentPath: "/performance", seedPins: ["issues"] },
  },
  {
    name: "rail+panel — active item is in the bottom-placed group",
    fixture: { nav: railGroups, currentPath: "/settings/general" },
  },
  {
    name: "loading skeleton",
    fixture: { nav: railGroups, loading: true },
  },
  {
    name: "zero nav groups",
    fixture: { nav: [] },
  },
  {
    name: "mobile drawer — rail+panel inside the Sheet",
    fixture: { nav: railGroups, currentPath: "/performance" },
    mobile: true,
  },
]

describe("sidebar nav: state x theme matrix", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>
  let warnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
  })

  afterEach(() => {
    errorSpy.mockRestore()
    warnSpy.mockRestore()
    Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1024 })
  })

  for (const theme of ["light", "dark"] as const) {
    for (const state of states) {
      it(`${state.name} — ${theme}`, async () => {
        Object.defineProperty(window, "innerWidth", {
          writable: true,
          configurable: true,
          value: state.mobile ? 500 : 1024,
        })

        renderInTheme(theme, state.fixture)

        if (state.mobile) {
          const user = userEvent.setup()
          await user.click(screen.getByRole("button", { name: "Toggle sidebar" }))
          await screen.findByRole("dialog")
        }

        expect(document.documentElement.classList.contains("dark")).toBe(theme === "dark")
        expect(errorSpy).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()
      })
    }
  }
})
