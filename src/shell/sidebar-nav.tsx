import * as React from "react"
import { StarIcon } from "lucide-react"

import { Kbd } from "../components/ui/kbd"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "../components/ui/sidebar"
import { readJson, writeJson } from "../lib/storage"
import { modKeyLabel } from "../lib/text"
import { cn } from "../lib/utils"
import { ShellLink } from "./link"
import { OrgSwitcher } from "./org-switcher"
import { usePins, useRecentNav } from "./pins"
import { useShell } from "./shell-context"
import type { NavGroup, NavItem } from "./types"

/** The nav item whose href best matches the current path. */
export function findActiveItem(groups: NavGroup[], path: string): NavItem | undefined {
  const pathname = path.split(/[?#]/)[0] ?? path
  let best: NavItem | undefined
  for (const group of groups) {
    for (const item of group.items) {
      const href = item.href.split(/[?#]/)[0] ?? item.href
      const hit = item.exact
        ? pathname === href
        : pathname === href || pathname.startsWith(href.endsWith("/") ? href : `${href}/`)
      if (hit && (!best || href.length > best.href.length)) best = item
    }
  }
  return best
}

/** Collapsed ("icon") state is remembered per app, in localStorage. */
export function sidebarOpenKey(appId: string) {
  return `shell.sidebarOpen.${appId}`
}

/** The rail's selected group is remembered per app, in localStorage. */
export function navRailGroupKey(appId: string) {
  return `shell.navRail.selectedGroup.${appId}`
}

export interface AppSidebarProps {
  loading?: boolean
  /** Nav item ids pinned for a user with no saved pins. */
  seedPins?: string[]
  /** Hide the Recent list under Pinned. */
  showRecent?: boolean
}

export function AppSidebar({ loading = false, seedPins = [], showRecent = true }: AppSidebarProps) {
  const { app, nav, session, currentPath } = useShell()
  const { open, setOpen } = useSidebar()
  const active = React.useMemo(() => findActiveItem(nav, currentPath), [nav, currentPath])
  const { pinned, isPinned, toggle } = usePins(app.id, session.user.id, seedPins)
  const recent = useRecentNav(app.id, session.user.id, active?.id)

  // Deliberately keyed on app.id alone: setOpen's identity changes with `open`
  // itself (see useSidebar), so depending on it here would re-fire this restore
  // on every toggle and snap the state back to what was last persisted.
  React.useEffect(() => {
    const stored = readJson<boolean | null>(sidebarOpenKey(app.id), null)
    if (stored != null) setOpen(stored)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id])

  React.useEffect(() => {
    writeJson(sidebarOpenKey(app.id), open)
  }, [app.id, open])

  const byId = React.useMemo(() => {
    const map = new Map<string, NavItem>()
    for (const group of nav) for (const item of group.items) map.set(item.id, item)
    return map
  }, [nav])

  const pinnedItems = pinned.map((id) => byId.get(id)).filter((item): item is NavItem => Boolean(item))
  const recentItems = showRecent
    ? recent
        .filter((id) => !pinned.includes(id))
        .map((id) => byId.get(id))
        .filter((item): item is NavItem => Boolean(item))
    : []

  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader className="gap-1.5">
        <div
          data-slot="wordmark"
          className="px-2 pt-1 text-xs font-medium tracking-wide text-muted-foreground group-data-[collapsible=icon]:hidden"
        >
          {app.name}
        </div>
        <OrgSwitcher loading={loading} />
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {loading ? (
          <SidebarGroup>
            <SidebarMenu>
              {Array.from({ length: 8 }, (_, index) => (
                <SidebarMenuItem key={index}>
                  <SidebarMenuSkeleton showIcon />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ) : (
          <>
            {(pinnedItems.length > 0 || recentItems.length > 0) && (
              <NavSection label="Pinned">
                {pinnedItems.map((item) => (
                  <NavRow
                    key={item.id}
                    item={item}
                    active={active?.id === item.id}
                    pinned
                    onTogglePin={() => toggle(item.id)}
                  />
                ))}
                {recentItems.map((item) => (
                  <NavRow
                    key={`recent-${item.id}`}
                    item={item}
                    active={active?.id === item.id}
                    pinned={false}
                    recent
                    onTogglePin={() => toggle(item.id)}
                  />
                ))}
              </NavSection>
            )}
            <SidebarGroups groups={nav} activeItem={active} isPinned={isPinned} onTogglePin={toggle} appId={app.id} />
          </>
        )}
      </SidebarContent>
      <SidebarFooter className="group-data-[collapsible=icon]:hidden">
        <p className="flex items-center gap-1.5 px-2 text-2xs text-muted-foreground">
          <Kbd>{modKeyLabel()}B</Kbd> collapses to icons
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export interface SidebarGroupsProps {
  groups: NavGroup[]
  activeItem: NavItem | undefined
  isPinned: (id: string) => boolean
  onTogglePin: (id: string) => void
  /** Scopes the rail's remembered selected group to this app; omitted skips persistence. */
  appId?: string
}

/**
 * Renders the app's nav groups: a rail (one row per group) plus a panel
 * showing the selected group's items when any group carries an icon, else
 * today's flat, single-level list of groups.
 */
export function SidebarGroups({ groups, activeItem, isPinned, onTogglePin, appId }: SidebarGroupsProps) {
  if (!groups.some((group) => group.icon)) {
    return (
      <>
        {groups.map((group) => (
          <NavSection key={group.id} label={group.label}>
            {group.items.map((item) => (
              <NavRow
                key={item.id}
                item={item}
                active={activeItem?.id === item.id}
                pinned={isPinned(item.id)}
                onTogglePin={() => onTogglePin(item.id)}
              />
            ))}
          </NavSection>
        ))}
      </>
    )
  }
  return (
    <NavRailPanel groups={groups} activeItem={activeItem} isPinned={isPinned} onTogglePin={onTogglePin} appId={appId} />
  )
}

function NavRailPanel({ groups, activeItem, isPinned, onTogglePin, appId }: SidebarGroupsProps) {
  const activeGroupId = React.useMemo(
    () => groups.find((group) => group.items.some((item) => item.id === activeItem?.id))?.id,
    [groups, activeItem],
  )
  const mainGroups = React.useMemo(() => groups.filter((group) => group.placement !== "bottom"), [groups])
  const bottomGroups = React.useMemo(() => groups.filter((group) => group.placement === "bottom"), [groups])
  const [selectedGroupId, setSelectedGroupId] = React.useState(() => {
    const stored = appId ? readJson<string | null>(navRailGroupKey(appId), null) : null
    if (stored && groups.some((group) => group.id === stored)) return stored
    return activeGroupId ?? mainGroups[0]?.id
  })

  // Skip the first run so a restored selection survives mount; only a later
  // navigation (activeGroupId changing after mount) should snap the rail.
  const skipNextActiveSync = React.useRef(true)
  React.useEffect(() => {
    if (skipNextActiveSync.current) {
      skipNextActiveSync.current = false
      return
    }
    if (activeGroupId) setSelectedGroupId(activeGroupId)
  }, [activeGroupId])

  React.useEffect(() => {
    if (appId && selectedGroupId) writeJson(navRailGroupKey(appId), selectedGroupId)
  }, [appId, selectedGroupId])

  const selected = groups.find((group) => group.id === selectedGroupId) ?? mainGroups[0] ?? bottomGroups[0]

  return (
    <div data-slot="nav-rail-panel" className="flex min-h-0 flex-1">
      <div
        data-slot="nav-rail"
        className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-sidebar-border py-2"
      >
        {mainGroups.map((group) => (
          <NavRailRow
            key={group.id}
            group={group}
            isActiveGroup={group.id === activeGroupId}
            isSelected={group.id === selected?.id}
            onSelect={() => setSelectedGroupId(group.id)}
          />
        ))}
        <div data-slot="nav-rail-bottom" className="mt-auto flex flex-col items-center gap-1">
          {bottomGroups.map((group) => (
            <NavRailRow
              key={group.id}
              group={group}
              isActiveGroup={group.id === activeGroupId}
              isSelected={group.id === selected?.id}
              onSelect={() => setSelectedGroupId(group.id)}
            />
          ))}
          <SidebarTrigger className="text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
        </div>
      </div>
      <div data-slot="nav-panel" className="min-h-0 flex-1 overflow-auto">
        {selected && (
          <NavSection label={selected.label}>
            {selected.items.map((item) => (
              <NavRow
                key={item.id}
                item={item}
                active={activeItem?.id === item.id}
                pinned={isPinned(item.id)}
                onTogglePin={() => onTogglePin(item.id)}
              />
            ))}
          </NavSection>
        )}
      </div>
    </div>
  )
}

function NavRailRow({
  group,
  isActiveGroup,
  isSelected,
  onSelect,
}: {
  group: NavGroup
  isActiveGroup: boolean
  isSelected: boolean
  onSelect: () => void
}) {
  const Icon = group.icon
  return (
    <button
      type="button"
      data-slot="nav-rail-item"
      data-active={isSelected}
      aria-current={isActiveGroup ? "true" : undefined}
      aria-label={group.label}
      title={group.label}
      onClick={onSelect}
      className={cn(
        "flex size-9 items-center justify-center rounded-md text-sidebar-foreground/70 outline-hidden ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 [&_svg]:size-4 [&_svg]:shrink-0",
        isSelected && "bg-sidebar-accent text-sidebar-accent-foreground",
      )}
    >
      {Icon ? <Icon strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" /> : null}
      <span className="sr-only">{group.label}</span>
    </button>
  )
}

function NavSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <SidebarGroup className="py-2 first:pt-1">
      <SidebarGroupLabel className="h-7 px-2 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-px">{children}</SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function NavRow({
  item,
  active,
  pinned,
  recent = false,
  onTogglePin,
}: {
  item: NavItem
  active: boolean
  pinned: boolean
  recent?: boolean
  onTogglePin: () => void
}) {
  const Icon = item.icon
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        size="sm"
        isActive={active}
        tooltip={item.label}
        className={cn(
          "h-7 rounded-md text-sm hover:bg-row-hover hover:text-sidebar-foreground data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground data-active:[&_svg]:text-primary [&_svg]:text-muted-foreground",
          recent && "text-muted-foreground",
        )}
      >
        <ShellLink href={item.href} aria-current={active ? "page" : undefined}>
          {Icon ? <Icon strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" /> : null}
          <span className="flex-1 truncate">{item.label}</span>
          {item.count != null && (
            <span className="ml-auto font-mono text-2xs text-muted-foreground tabular-nums group-data-[collapsible=icon]:hidden">
              {item.count}
            </span>
          )}
        </ShellLink>
      </SidebarMenuButton>
      <SidebarMenuAction
        showOnHover={!pinned}
        aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
        aria-pressed={pinned}
        onClick={onTogglePin}
        className="top-1 text-muted-foreground"
      >
        <StarIcon
          className={cn("size-3.5", pinned && "fill-current text-primary")}
          strokeWidth={1.5}
          absoluteStrokeWidth
          aria-hidden="true"
        />
      </SidebarMenuAction>
    </SidebarMenuItem>
  )
}
