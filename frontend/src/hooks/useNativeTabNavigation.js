import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

export const NATIVE_TAB_RESTORE_KEY = 'hdmarketNativeTabRestoreEntry';
const TAB_STATE_KEY = 'hdmarketNativeTab';
const TAB_ROOTS = {
  home: '/',
  discover: '/discover',
  favorites: '/favorites',
  shops: '/shops/verified',
  videos: '/videos'
};

function isCatalogRoute(path) {
  return /^\/(products|search|cities|categories\/[^/]+|top-(deals|ranking|favorites|discounts|new|used|sales)|certified-products|shops\/free-delivery)\/?$/.test(path);
}

export function getNativeTabForRoute(pathname, previousTab = null) {
  const path = pathname !== '/' ? pathname.replace(/\/+$/, '') : pathname;
  const direct = Object.keys(TAB_ROOTS).find(id => TAB_ROOTS[id] === path);
  if (direct) return direct;
  if (isCatalogRoute(path)) {
    // A list opened from a tab belongs to that tab until another tab is selected.
    return ['home', 'discover', 'shops', 'favorites'].includes(previousTab) ? previousTab : 'discover';
  }
  return null;
}

export function isNativeTab(item) {
  return Object.prototype.hasOwnProperty.call(TAB_ROOTS, item.id) && TAB_ROOTS[item.id] === item.path;
}

export function isOrdinaryLinkActivation(event) {
  return !event.defaultPrevented && event.button === 0 &&
    !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function emptyMemory(scope) {
  return { scope, active: null, entries: new Map(), lastByTab: new Map() };
}

export default function useNativeTabNavigation(scope) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  // Memory is deliberately limited to this mount/account/country: never restore
  // another account's favorites or a catalog belonging to the prior country.
  const memory = useRef(emptyMemory(scope));
  if (memory.current.scope !== scope) memory.current = emptyMemory(scope);
  const tabs = memory.current;
  const explicit = location.state?.[TAB_STATE_KEY];
  const previous = tabs.entries.get(location.key) ||
    (navigationType === 'POP' ? null : explicit || tabs.active);
  const active = getNativeTabForRoute(location.pathname, previous);

  useLayoutEffect(() => {
    // Preserve the last list even when opening its detail (where the global
    // mobile tabs are intentionally hidden). Browser Back still uses history.
    if (active) {
      tabs.entries.set(location.key, active);
      tabs.lastByTab.set(active, {
        key: location.key,
        pathname: location.pathname,
        search: location.search,
        hash: location.hash
      });
      while (tabs.entries.size > 100) tabs.entries.delete(tabs.entries.keys().next().value);
      tabs.active = active;
    }
  }, [active, location, tabs]);

  const selectTab = (event, item) => {
    if (!isNativeTab(item) || !isOrdinaryLinkActivation(event)) return false;
    event.preventDefault();
    if (active === item.id && location.pathname.replace(/\/+$/, '') === item.path.replace(/\/+$/, '')) {
      // Reselect the visible root list without creating a history entry,
      // refetching, clearing filters or changing the route.
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, left: 0, behavior: reduced ? 'instant' : 'smooth' });
      return true;
    }
    const saved = active === item.id ? null : tabs.lastByTab.get(item.id);
    if (saved) {
      // Push a normal browser entry; a saved entry's key is only used to find
      // its last scroll offset. Back/Forward retain their independent offsets.
      navigate({ pathname: saved.pathname, search: saved.search, hash: saved.hash }, {
        state: { [TAB_STATE_KEY]: item.id, [NATIVE_TAB_RESTORE_KEY]: saved.key }
      });
    } else {
      navigate(item.path, { state: { [TAB_STATE_KEY]: item.id } });
    }
    return true;
  };

  return { active, selectTab };
}
