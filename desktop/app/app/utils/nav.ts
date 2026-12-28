/**
 * The rail's tree (`AppNav`): its sections in order, each destination with
 * its route, its icon and the message key of its name. The live tools first,
 * as Blitz and Porofessor surface them; then the player's own pages, the
 * champions, builds and guides, and the reference pages. Settings sit at the
 * rail's foot.
 *
 * The same order is the native menu's Go menu (`src-tauri/src/menu.rs`,
 * `PAGES`), ⌘1…⌘9 on the first nine — `tests/nav.test.ts` holds the two
 * together — and the page header's breadcrumb names a page's section from it
 * (`PageHeader`).
 */
export interface NavEntry {
  /** The route the rail opens; a page under it lights the same entry. */
  to: string
  icon: string
  /** The message key of its name. */
  label: string
}

export interface NavGroup {
  /** The message key of the section's title. */
  label: string
  entries: NavEntry[]
}

export const NAV_GROUPS: NavGroup[] = [
  { label: 'nav.group.live', entries: [
    { to: '/draft', icon: 'i-tabler-users-group', label: 'nav.champSelect' },
    { to: '/game', icon: 'i-tabler-crosshair', label: 'nav.game' },
    { to: '/overlay', icon: 'i-tabler-eye', label: 'nav.overlay' },
  ] },
  { label: 'nav.group.you', entries: [
    { to: '/', icon: 'i-tabler-home', label: 'nav.dashboard' },
    { to: '/favorites', icon: 'i-tabler-star', label: 'nav.favorites' },
    { to: '/kits', icon: 'i-tabler-backpack', label: 'nav.kits' },
  ] },
  { label: 'nav.group.champions', entries: [
    { to: '/champions', icon: 'i-tabler-swords', label: 'nav.champions' },
    { to: '/tierlist', icon: 'i-tabler-chart-bar', label: 'nav.tierlist' },
    { to: '/jev', icon: 'i-tabler-chess-knight', label: 'nav.jev' },
    { to: '/damage', icon: 'i-tabler-calculator', label: 'nav.damage' },
  ] },
  { label: 'nav.group.library', entries: [
    { to: '/guides', icon: 'i-tabler-book', label: 'nav.guides' },
    { to: '/items', icon: 'i-tabler-flask', label: 'nav.items' },
    { to: '/patchnotes', icon: 'i-tabler-news', label: 'nav.patchnotes' },
  ] },
]

/** The rail's foot, over the fold button. */
export const NAV_FOOT: NavEntry[] = [
  { to: '/settings', icon: 'i-tabler-settings', label: 'nav.settings' },
]

/** Whether `path` is `prefix`'s page or one under it; the dashboard (`/`) only itself. */
export function navMatches(path: string, prefix: string): boolean {
  if (prefix === '/') return path === '/'
  return path === prefix || path.startsWith(`${prefix}/`)
}

/** The pages reached from another one, not from the rail, each filed with the rail's page it belongs to. */
const FILED_WITH: Record<string, string> = {
  '/lobby': '/draft',
  '/analytics': '/champions',
  '/classes': '/champions',
  '/matchup': '/champions',
  '/probuild': '/champions',
  '/stats': '/champions',
}

/** The rail destination that owns a page, including pages opened from another one. */
export function railDestination(path: string): string {
  return Object.entries(FILED_WITH).find(([route]) => navMatches(path, route))?.[1] ?? path
}

/**
 * The message key of the section `path` sits in, as the rail files it; null
 * for a page outside the rail's sections (Settings, a player).
 */
export function navSection(path: string): string | null {
  const page = railDestination(path)
  return NAV_GROUPS.find(group => group.entries.some(entry => navMatches(page, entry.to)))?.label ?? null
}
