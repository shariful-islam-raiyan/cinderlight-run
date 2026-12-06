import { DEFAULT_SETTINGS, Settings } from '../config';

export interface SaveData {
  v: 1;
  completed: string[];
  money: number;
  weapons: string[];
  playTime: number;
  kills: number;
}
const SAVE_KEY = 'cinderlight-run-save-v1';
const SET_KEY = 'cinderlight-run-settings-v1';

export const newSave = (): SaveData => ({ v: 1, completed: [], money: 500, weapons: [], playTime: 0, kills: 0 });

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || d.v !== 1 || !Array.isArray(d.completed)) return null;
    return { ...newSave(), ...d };
  } catch {
    return null;
  }
}
export function writeSave(d: SaveData) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(d)); } catch { /* storage unavailable */ }
}
export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SET_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(SET_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
