import React from 'react';
import { AbsoluteFill, Img, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion';
// Original game, original text. Stills come from the game's own headless capture (software GL), not live gameplay.
const SHOTS: { file: string; line: string; sub?: string }[] = [
  { file: '00_menu.png', line: 'CINDERLIGHT RUN', sub: 'Every debt burns bright' },
  { file: '02_sunset.png', line: 'Nova Kestrel never sleeps' },
  { file: '01_day.png', line: 'A city of glass and rust' },
  { file: '05_driving.png', line: 'Kade Marrow drives for the debt' },
  { file: '04_rain.png', line: 'Rain. Neon. Wet asphalt.' },
  { file: '07_police.png', line: 'Nova Watch is on your tail' },
  { file: '06_shooting.png', line: 'Ten chapters. Thirty missions.' },
  { file: '03_night.png', line: 'After dark, the city lights up' },
  { file: '09_late_mission.png', line: 'One last run' },
  { file: '00_menu.png', line: 'CINDERLIGHT RUN', sub: 'Original story. PC browser game.' },
];
const SEG = 120; // 4 s each -> 40 s
export const TOTAL = SHOTS.length * SEG;
const Shot: React.FC<{ i: number }> = ({ i }) => {
  const f = useCurrentFrame(); const s = SHOTS[i];
  const scale = interpolate(f, [0, SEG], [1.0, 1.12]);
  const x = interpolate(f, [0, SEG], [i % 2 ? 30 : -30, i % 2 ? -30 : 30]);
  const fade = Math.min(interpolate(f, [0, 12], [0, 1], { extrapolateRight: 'clamp' }), interpolate(f, [SEG - 12, SEG], [1, 0], { extrapolateLeft: 'clamp' }));
  const tx = interpolate(f, [10, 30], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: '#05060a', opacity: fade }}>
      <AbsoluteFill style={{ transform: `scale(${scale}) translateX(${x}px)` }}><Img src={staticFile('shots/' + s.file)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /></AbsoluteFill>
      <AbsoluteFill style={{ background: 'linear-gradient(transparent 55%, rgba(0,0,0,0.75))' }} />
      <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 90 }}>
        <div style={{ fontFamily: 'Segoe UI, Arial, sans-serif', fontWeight: 800, letterSpacing: 6, color: '#fff', fontSize: s.sub ? 64 : 44, opacity: tx, transform: `translateY(${(1 - tx) * 14}px)`, textShadow: '0 0 24px #29d3e8' }}>{s.line}</div>
        {s.sub && <div style={{ fontFamily: 'Segoe UI, Arial, sans-serif', color: '#f2b84b', letterSpacing: 5, fontSize: 24, marginTop: 8, opacity: tx }}>{s.sub}</div>}
      </AbsoluteFill>
      <AbsoluteFill style={{ borderTop: '60px solid #000', borderBottom: '60px solid #000' }} />
    </AbsoluteFill>
  );
};
export const Trailer: React.FC = () => (
  <AbsoluteFill style={{ background: '#000' }}>
    {SHOTS.map((_, i) => (<Sequence key={i} from={i * SEG} durationInFrames={SEG}><Shot i={i} /></Sequence>))}
  </AbsoluteFill>
);
