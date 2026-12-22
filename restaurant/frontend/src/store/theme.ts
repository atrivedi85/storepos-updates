import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark' | 'system';

export const THEME_REHYDRATION_EVENT = 'flo:auth-changed';

/** Restaurant Desk ships one look: dark navy on every screen. The light/system
 * engine stays in place behind this switch; the choosers are hidden while it is on.
 * Building with NEXT_PUBLIC_THEME_CHOICE=1 brings the choosers back. */
export const DARK_ONLY: boolean = process.env.NEXT_PUBLIC_THEME_CHOICE !== '1';

interface ThemeState {
  mode: ThemeMode;
  /** Set by an explicit user choice this session; boot hydration must not override. */
  userSelected: boolean;
  serverSynced: boolean;
  setMode: (mode: ThemeMode) => void;
  setServerMode: (mode: ThemeMode) => void;
  selectMode: (mode: ThemeMode) => void;
  markUserSelected: () => void;
}

/** Renderer-owned theme state ('light' | 'dark' | 'system').
 * Persistence is handled by writers to keep store pure. */
export const useThemeMode = create<ThemeState>((set) => ({
  mode: 'system',
  userSelected: false,
  serverSynced: false,
  setMode: (mode) => set({ mode }),
  setServerMode: (mode) => set({ mode, serverSynced: true }),
  selectMode: (mode) => set({ mode, userSelected: true }),
  markUserSelected: () => set({ userSelected: true }),
}));
