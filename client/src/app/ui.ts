import { create } from 'zustand';
import type { ListRef } from '@/core/lists';
import type { ID } from '@/core/types';

export type ModalName = 'settings' | 'report' | 'ranking' | 'forest' | 'group' | 'login' | null;
export type SettingsTab = 'account' | 'premium' | 'general' | 'timer' | 'projects' | 'appearance' | 'about';
export type MobileTab = 'tasks' | 'timer' | 'report' | 'me';

interface UIState {
  list: ListRef;
  selectedTaskId: ID | null;
  timerOpen: boolean;
  fullscreen: boolean;
  modal: ModalName;
  settingsTab: SettingsTab;
  search: string;
  mobileTab: MobileTab;
  drawerOpen: boolean;
  toast: string | null;
}

export const useUI = create<UIState>(() => ({
  list: { kind: 'smart', id: 'today' },
  selectedTaskId: null,
  timerOpen: false,
  fullscreen: false,
  modal: null,
  settingsTab: 'timer',
  search: '',
  mobileTab: 'tasks',
  drawerOpen: false,
  toast: null,
}));

export const openList = (list: ListRef) => useUI.setState({ list, selectedTaskId: null, drawerOpen: false });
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

import { useEffect, useState } from 'react';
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
