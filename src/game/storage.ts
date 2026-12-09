import { DEFAULT_SETTINGS, Settings } from '../config';

export const DEFAULT_PLAYER_NAME = 'Alex';
/** Trim/cap a player-entered hero name; blank becomes the default. */
export const cleanPlayerName = (raw?: string | null) =>
  (raw ?? '').replace(/[<>&"']/g, '').trim().slice(0, 18) || DEFAULT_PLAYER_NAME;

export interface SaveData {
  v: 1;
  playerName: string;
  completed: string[];
  money: number;
  weapons: string[];
  playTime: number;
  kills: number;
}
const SAVE_KEY = 'cinderlight-run-save-v1';
const SET_KEY = 'cinderlight-run-settings-v1';

export const newSave = (playerName?: string): SaveData => ({ v: 1, playerName: cleanPlayerName(playerName), completed: [], money: 500, weapons: [], playTime: 0, kills: 0 });

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || d.v !== 1 || !Array.isArray(d.completed)) return null;
    const merged = { ...newSave(), ...d }; merged.playerName = cleanPlayerName(merged.playerName); return merged;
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
