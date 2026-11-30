import { create } from 'zustand';
import { useEffect, useRef, useState } from 'react';
import type { ListRef } from '@/core/lists';
import type { ID } from '@/core/types';

export type ModalName = 'settings' | 'report' | 'ranking' | 'pet' | 'group' | 'login' | null;
export type SettingsTab = 'account' | 'premium' | 'general' | 'timer' | 'projects' | 'appearance' | 'data' | 'trash' | 'about';
/** Phone navigation, like the original iPhone app: project list → task list. */
export type MobileScreen = 'home' | 'list';

interface UIState {
  list: ListRef;
  selectedTaskId: ID | null;
  timerOpen: boolean;
  fullscreen: boolean;
  modal: ModalName;
  settingsTab: SettingsTab;
  search: string;
  mobileScreen: MobileScreen;
  /** Desktop compact always-on-top window. */
  miniMode: boolean;
  /** Ctrl+K command palette. */
  paletteOpen: boolean;
  toast: string | null;
}

/** Remember where the user was (iOS often relaunches suspended web apps). */
const NAV_KEY = 'pomotask.nav';
function savedNav(): { list?: ListRef; mobileScreen?: MobileScreen } {
  try {
    const v = JSON.parse(localStorage.getItem(NAV_KEY) ?? '{}');
    return v && typeof v === 'object' && v.list?.kind && v.list.kind !== 'search' ? v : {};
  } catch {
    return {};
  }
}
const nav = savedNav();

export const useUI = create<UIState>(() => ({
  list: nav.list ?? { kind: 'smart', id: 'today' },
  selectedTaskId: null,
  timerOpen: false,
  fullscreen: false,
  modal: null,
  settingsTab: 'timer',
  search: '',
  mobileScreen: nav.mobileScreen ?? 'home',
  miniMode: false,
  paletteOpen: false,
  toast: null,
}));

useUI.subscribe((s, prev) => {
  if (s.list === prev.list && s.mobileScreen === prev.mobileScreen) return;
  if (s.list.kind === 'search') return;
  try {
    localStorage.setItem(NAV_KEY, JSON.stringify({ list: s.list, mobileScreen: s.mobileScreen }));
  } catch {
    /* storage unavailable */
  }
});

export const openList = (list: ListRef) => useUI.setState({ list, selectedTaskId: null, mobileScreen: 'list' });
export const goHome = () => useUI.setState({ mobileScreen: 'home', selectedTaskId: null });
export const selectTask = (id: ID | null) => useUI.setState({ selectedTaskId: id });
export const openModal = (modal: ModalName, settingsTab?: SettingsTab) => useUI.setState(settingsTab ? { modal, settingsTab } : { modal });
export const closeModal = () => useUI.setState({ modal: null });

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string) {
  clearTimeout(toastTimer);
  useUI.setState({ toast: msg });
  toastTimer = setTimeout(() => useUI.setState({ toast: null }), 2500);
}

export function useIsMobile() {
  return useMedia('(max-width: 760px)');
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

/** iOS-style "swipe right from the left edge to go back" (phones). */
export function useEdgeSwipeBack(onBack: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      const p = e.touches[0];
      start.current = p.clientX < 28 ? { x: p.clientX, y: p.clientY } : null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = start.current;
      const p = e.changedTouches[0];
      if (s && p.clientX - s.x > 80 && Math.abs(p.clientY - s.y) < 60) onBack();
      start.current = null;
    },
  };
}
