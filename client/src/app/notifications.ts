import { create } from 'zustand';

export interface AppNotification {
  id: number;
  title: string;
  body: string;
  at: number;
}

interface State {
  items: AppNotification[];
  unread: number;
}

export const useNotifications = create<State>(() => ({ items: [], unread: 0 }));

let seq = 0;
export function logNotification(title: string, body: string) {
  useNotifications.setState((s) => ({ items: [{ id: ++seq, title, body, at: Date.now() }, ...s.items].slice(0, 50), unread: s.unread + 1 }));
}

export const markNotificationsRead = () => useNotifications.setState({ unread: 0 });
