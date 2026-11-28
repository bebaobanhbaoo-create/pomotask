import { DEFAULT_SMART_LISTS } from '@/core/lists';
import { SETTINGS_ID, type Settings } from '@/core/types';

export const PROJECT_COLORS = [
  '#f05b4b', '#f6893a', '#f4c430', '#7cc36b', '#2fb4a5', '#3d9df3', '#5b6ef0', '#a36ff0', '#e663a8', '#8d8d8d',
];

export const THEMES: { id: string; color: string }[] = [
  { id: 'tomato', color: '#f05b4b' },
  { id: 'ocean', color: '#3d8ef0' },
  { id: 'forest', color: '#3aa76d' },
  { id: 'grape', color: '#8e62e0' },
  { id: 'sunset', color: '#f08a24' },
  { id: 'rose', color: '#e2558f' },
];

export const TIMER_BACKGROUNDS = ['forest', 'ocean', 'mountain', 'desert', 'city', 'starry', 'lake', 'leaf', 'beach', 'trees'];

export const WIDGETS = ['focusToday', 'todayTasks', 'todayRecords'] as const;

export function defaultSettings(): Settings {
  return {
    id: SETTINGS_ID,
    updatedAt: 0,
    deleted: false,
    dirty: 0,
    pomodoroLength: 25,
    shortBreakLength: 5,
    longBreakLength: 15,
    longBreakAfter: 4,
    autoStartPomodoro: false,
    autoStartBreak: false,
    disableBreak: false,
    workAlarm: 'timer',
    breakAlarm: 'timer',
    alarmVolume: 0.7,
    whiteNoise: 'none',
    whiteNoiseVolume: 0.5,
    timerMode: 'countdown',
    darkMode: 'auto',
    theme: 'tomato',
    timerBackground: 'forest',
    playCompleteSound: true,
    newTaskOnTop: false,
    featureRanking: true,
    featurePet: true,
    taskbarPet: true,
    taskbarPets: [],
    // Measured on a 1536-wide taskbar: the gap between the apps and the tray.
    taskbarStageWidth: 224,
    taskbarStageRight: 338,
    taskbarStageBg: 1,
    petDifficulty: 'harsh',
    featureGroup: true,
    visibleSmartLists: DEFAULT_SMART_LISTS,
    sortMode: 'project',
    showCompleted: true,
    dailyGoalHours: 3,
    widgets: [...WIDGETS],
    showCompletedInToday: true,
    defaultDue: 'none',
    strictMode: 'off',
    launchAtLogin: false,
  };
}
