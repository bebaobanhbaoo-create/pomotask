/** Domain model. Every synced record carries id/updatedAt/deleted. */

export type ID = string;
/** Local calendar day, 'YYYY-MM-DD'. */
export type DayKey = string;

export interface SyncMeta {
  id: ID;
  /** ms epoch of last local modification (LWW clock). */
  updatedAt: number;
  /** Tombstone; record is hidden but kept to propagate deletion. */
  deleted: boolean;
  /**
   * When it went to the trash. While this is set the record can still be
   * restored; emptying the trash clears it and the tombstone becomes final.
   */
  deletedAt?: number | null;
  /** Everything removed by one action shares this, so it comes back together. */
  deleteGroup?: string | null;
  /** 1 = changed locally, not yet pushed. Numeric so it can be indexed. */
  dirty: 0 | 1;
  /** Per-field change times for field-level merging (see core/merge.ts). */
  _ft?: Record<string, number>;
}

export type Priority = 0 | 1 | 2 | 3; // none, low, medium, high

export interface Folder extends SyncMeta {
  name: string;
  order: number;
  collapsed: boolean;
  /** Folders nest: null is top level. */
  parentId?: ID | null;
  /** Shown on the folder icon in the sidebar. */
  color: string;
}

export interface Project extends SyncMeta {
  name: string;
  color: string;
  order: number;
  folderId: ID | null;
  /** "Completed" project: hidden from the sidebar, restorable in Settings. */
  hidden: boolean;
  isDefault: boolean;
}

export interface Tag extends SyncMeta {
  name: string;
  color: string;
  order: number;
}

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';
export interface RepeatRule {
  unit: RepeatUnit;
  every: number;
  /** 0=Sun..6=Sat; only for unit 'week'. */
  weekdays: number[];
}

export interface Task extends SyncMeta {
  projectId: ID;
  name: string;
  note: string;
  priority: Priority;
  estimatedPomodoros: number;
  /** Per-task pomodoro length in minutes; null = use settings. */
  pomodoroLength: number | null;
  dueDate: DayKey | null;
  /** Explicitly added to "Today's Tasks". */
  isToday: boolean;
  reminderAt: number | null;
  repeat: RepeatRule | null;
  tagIds: ID[];
  order: number;
  completed: boolean;
  completedAt: number | null;
  createdAt: number;
}

export interface Subtask extends SyncMeta {
  taskId: ID;
  name: string;
  completed: boolean;
  order: number;
}

export interface Pomodoro extends SyncMeta {
  taskId: ID | null;
  subtaskId: ID | null;
  start: number;
  end: number;
  /** Focus seconds actually spent (excludes pauses). */
  duration: number;
  manual: boolean;
  kind: 'countdown' | 'stopwatch';
}

export type DarkMode = 'light' | 'dark' | 'auto';
export type TimerMode = 'countdown' | 'stopwatch';
export type SortMode = 'project' | 'priority' | 'deadline' | 'custom';

export type SmartListId =
  | 'today'
  | 'tomorrow'
  | 'week'
  | 'next7'
  | 'overdue'
  | 'planned'
  | 'someday'
  | 'high'
  | 'medium'
  | 'low'
  | 'all'
  | 'completed'
  | 'calendar';

export interface Settings extends SyncMeta {
  pomodoroLength: number;
  shortBreakLength: number;
  longBreakLength: number;
  longBreakAfter: number;
  autoStartPomodoro: boolean;
  autoStartBreak: boolean;
  disableBreak: boolean;
  workAlarm: string;
  breakAlarm: string;
  alarmVolume: number;
  timerMode: TimerMode;
  darkMode: DarkMode;
  theme: string;
  /** A built-in gradient, or "custom:<id>" for an uploaded picture (device-local). */
  timerBackground: string;
  /** Colours the user added to the palette themselves, as #rrggbb. */
  customColors: string[];
  playCompleteSound: boolean;
  newTaskOnTop: boolean;
  featureRanking: boolean;
  featurePet: boolean;
  featureGroup: boolean;
  visibleSmartLists: SmartListId[];
  sortMode: SortMode;
  showCompleted: boolean;
  dailyGoalHours: number;
  widgets: string[];
  /** Keep tasks completed today visible in the "Today" list. */
  showCompletedInToday: boolean;
  /** Due date given to new tasks created outside date lists. */
  defaultDue: 'none' | 'today' | 'tomorrow';
  /** Strict mode (original iPhone app): off, flip the phone face-down, or don't leave the app. */
  strictMode: 'off' | 'flip' | 'noexit';
  /** Windows: start Pomotask when signing in to Windows. */
  launchAtLogin: boolean;
  /** Windows: show pets standing on the taskbar. */
  taskbarPet: boolean;
  /** Which pets stand there (empty = the active one). Shown pets get hungry faster. */
  taskbarPets: ID[];
  /** Width of the stage, in logical pixels: the gap on your taskbar. */
  taskbarStageWidth: number;
  /** Distance from the right edge of the screen to the stage. */
  taskbarStageRight: number;
  /** Which painted platform the pets stand on (1–4), 0 = none. */
  taskbarStageBg: number;
  /** How demanding raising a pet is. */
  petDifficulty: 'easy' | 'normal' | 'harsh';
}

export const SETTINGS_ID = 'settings';

export type EntityName = 'folders' | 'projects' | 'tags' | 'tasks' | 'subtasks' | 'pomodoros' | 'settings';
export const ENTITY_NAMES: EntityName[] = ['folders', 'projects', 'tags', 'tasks', 'subtasks', 'pomodoros', 'settings'];

export interface EntityMap {
  folders: Folder;
  projects: Project;
  tags: Tag;
  tasks: Task;
  subtasks: Subtask;
  pomodoros: Pomodoro;
  settings: Settings;
}
