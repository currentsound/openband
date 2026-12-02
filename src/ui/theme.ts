// Dark or light (issue #12), or whatever the system uses: remembered in this browser.
import { create } from 'zustand';

export const THEMES = ['dark', 'light', 'system'] as const;
export type ThemePref = (typeof THEMES)[number];
const KEY = 'openband.theme';

const readPref = (): ThemePref => {
  try {
    const v = localStorage.getItem(KEY);
    return (THEMES as readonly string[]).includes(v ?? '') ? (v as ThemePref) : 'dark';
  } catch {
    return 'dark';
  }
};

export const useTheme = create<{ pref: ThemePref }>(() => ({ pref: typeof localStorage === 'undefined' ? 'dark' : readPref() }));

const systemLight = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches;
export const resolvedTheme = (pref = useTheme.getState().pref): 'dark' | 'light' => (pref === 'system' ? (systemLight() ? 'light' : 'dark') : pref);

function apply() {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = resolvedTheme();
}

export function setTheme(pref: ThemePref) {
  useTheme.setState({ pref });
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    /* private mode: this session only */
  }
  apply();
}

/** Called once at start, before the first render. */
export function initTheme() {
  apply();
  if (typeof matchMedia !== 'undefined') matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => useTheme.getState().pref === 'system' && apply());
}
