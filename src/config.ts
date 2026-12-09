export const BLOCK = 80;
export const NBLOCKS = 16;
export const HALF = (NBLOCKS * BLOCK) / 2; // 640
export const ROAD_W = 14;
export const NLINES = NBLOCKS + 1;
export const lineCoord = (i: number) => -HALF + i * BLOCK;
export const snapLine = (v: number) => Math.max(-HALF, Math.min(HALF, Math.round((v + HALF) / BLOCK) * BLOCK - HALF));
export const WORLD_LIMIT = HALF + 8;

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type WeatherSetting = 'auto' | 'clear' | 'rain' | 'storm';
export interface Settings {
  quality: Quality;
  post: boolean;
  sens: number; // 0.3..2
  music: number; // 0..1
  sfx: number; // 0..1
  fps: boolean;
  weather: WeatherSetting;
  cutscenes: boolean;
}
export const DEFAULT_SETTINGS: Settings = { quality: 'medium', post: true, sens: 1, music: 0.5, sfx: 0.7, fps: false, weather: 'auto', cutscenes: true };

export interface QualityPreset {
  peds: number; traffic: number; pixelRatio: number; shadow: number; far: number; fogFar: number;
  bloom: boolean; aa: 'none' | 'msaa' | 'smaa'; msaa: number; ssao: boolean; grain: boolean; ca: boolean;
  env: boolean; wetReflect: boolean; aniso: number; shadowRadius: number; rain: number; props: number; detail: number; reflect: boolean; propDist: number;
}
export const QUALITY: Record<Quality, QualityPreset> = {
  low:    { peds: 20, traffic: 12, pixelRatio: 0.75, shadow: 0,    far: 420, fogFar: 380, bloom: false, aa: 'none', msaa: 0, ssao: false, grain: false, ca: false, env: false, wetReflect: false, aniso: 2, shadowRadius: 1, rain: 700,  props: 0.35, detail: 0, reflect: false, propDist: 120 },
  medium: { peds: 40, traffic: 22, pixelRatio: 1,    shadow: 2048, far: 760, fogFar: 620, bloom: true,  aa: 'msaa', msaa: 4, ssao: false, grain: false,  ca: false, env: true,  wetReflect: true, aniso: 8, shadowRadius: 2.5,  rain: 1800, props: 0.7,  detail: 1, reflect: false, propDist: 220 },
  high:   { peds: 60, traffic: 32, pixelRatio: 1.25, shadow: 2048, far: 900, fogFar: 700, bloom: true,  aa: 'msaa', msaa: 4, ssao: false, grain: false,  ca: true,  env: true,  wetReflect: true, aniso: 8, shadowRadius: 3.5,  rain: 4200, props: 1,    detail: 2, reflect: false, propDist: 280 },
  ultra:  { peds: 80, traffic: 40, pixelRatio: 1.5,  shadow: 4096, far: 1100, fogFar: 850, bloom: true, aa: 'smaa', msaa: 4, ssao: true,  grain: false,  ca: true,  env: true,  wetReflect: true, aniso: 16, shadowRadius: 4.5,  rain: 7000, props: 1,    detail: 3, reflect: true,  propDist: 380 },
};
