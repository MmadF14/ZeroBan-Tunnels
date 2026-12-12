export const PANEL_TABS = [
  'dashboard',
  'tunnels',
  'new-tunnel',
  'pair',
  'diagnostics',
  'settings',
] as const;

export type PanelTab = (typeof PANEL_TABS)[number];

export interface ParsedRoute {
  basePath: string;
  tab: PanelTab;
  tunnelId: number | null;
}

const KNOWN_SUBROUTES = new RegExp(
  `/(?:${PANEL_TABS.join('|')})(?:/\\d+)?/?$`,
  'i'
);

/**
 * Strips index.html, trailing slashes, and any known SPA sub-route from pathname
 * so that secret panel path prefixes (e.g. /b939d9411987f4f9) are preserved
 * even when the user refreshes a nested route like /b939d9411987f4f9/tunnels/3.
 */
export function detectPanelBasePath(pathname: string): string {
  if (!pathname) return '';
  let clean = pathname.replace(/\/index\.html$/i, '').replace(/\/+$/, '');
  clean = clean.replace(KNOWN_SUBROUTES, '');
  clean = clean.replace(/\/+$/, '');
  return clean === '/' ? '' : clean;
}

/**
 * Parses the current browser pathname into basePath, active tab, and optional tunnelId.
 */
export function parseRouteFromLocation(pathname: string): ParsedRoute {
  const basePath = detectPanelBasePath(pathname);
  let rel = pathname.replace(/\/index\.html$/i, '');
  if (basePath && rel.startsWith(basePath)) {
    rel = rel.slice(basePath.length);
  }
  rel = rel.replace(/^\/+|\/+$/g, '');

  if (!rel) {
    return { basePath, tab: 'dashboard', tunnelId: null };
  }

  const parts = rel.split('/');
  const head = parts[0].toLowerCase();

  if (head === 'tunnels' && parts.length >= 2) {
    const id = Number(parts[1]);
    if (Number.isInteger(id) && id > 0) {
      return { basePath, tab: 'tunnels', tunnelId: id };
    }
  }

  if ((PANEL_TABS as readonly string[]).includes(head)) {
    return { basePath, tab: head as PanelTab, tunnelId: null };
  }

  return { basePath, tab: 'dashboard', tunnelId: null };
}

/**
 * Builds the canonical URL path for a given tab and optional tunnel ID.
 */
export function buildRoutePath(
  basePath: string,
  tab: string,
  tunnelId?: number | null
): string {
  const prefix = basePath.replace(/\/+$/, '');
  const safeTab = (PANEL_TABS as readonly string[]).includes(tab) ? tab : 'dashboard';
  if (safeTab === 'tunnels' && tunnelId && tunnelId > 0) {
    return `${prefix}/tunnels/${tunnelId}`;
  }
  return `${prefix}/${safeTab}`;
}
