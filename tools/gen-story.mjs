// Generates STORY.md from src/data/story.json (the same data the game reads).
import fs from 'node:fs';
const s = JSON.parse(fs.readFileSync('src/data/story.json', 'utf8'));
const o = [];
o.push(`# ${s.title}`, '', `*${s.tagline}*`, '', 'An original story. Any resemblance to other games, brands or characters is coincidental; no third-party names, maps, characters, missions or assets are used.', '');
o.push('## Main character', '', `**${s.hero.name}**, age ${s.hero.age}`, '', `- **Personality:** ${s.hero.personality}`, `- **Background:** ${s.hero.background}`, `- **Motivation:** ${s.hero.motivation}`, '');
o.push(`## The city: ${s.city.name}`, '', s.city.description, '', '### Districts', '', ...s.city.districts.map(d => `- ${d}`), '');
o.push('## Factions', '', ...s.factions.map(f => `- **${f.name}** - ${f.desc}`), '');
o.push('## Key cast', '', ...s.cast.map(c => `- **${c.name}** - ${c.role}`), '');
o.push('## Locations (used as mission start points)', '', ...Object.values(s.pois).map(p => `- ${p.name}`), '');
o.push('## Story arc', '', 'Kade drives for the Rustjaw Crew to pay down his sister Imra\'s Glassline loan (Ch 1-2), is pulled into Glassline work and learns Orla Quill leaked the crew (Ch 3-5), turns on both, allies with an honest detective under police pressure (Ch 6), discovers the Halberd Directive stealing energy cores for an orbital project (Ch 7-8), rescues Imra at the Skyhook (Ch 9) and burns the whole operation down in a final night run (Ch 10).', '');
let total = 0;
for (const c of s.chapters) {
  o.push(`## Chapter ${c.n}: ${c.title}`, '', `_${c.summary}_`, '');
  for (const m of c.missions) {
    total++;
    o.push(`### Mission ${m.id} - ${m.title}`, '');
    o.push(`- **Start location:** ${s.pois[m.start].name}`);
    o.push(`- **Objective:** ${m.objective}`);
    o.push(`- **Success condition:** ${m.success}`);
    o.push(`- **Fail condition:** ${m.fail}`);
    o.push(`- **Reward:** ${m.reward.text}`);
    o.push(`- **Unlocks:** ${m.unlocks}`, '');
    o.push('**Dialogue (before):**', '', ...m.intro.map(([a, t]) => `> **${a}:** ${t}`), '');
    o.push('**Dialogue (after):**', '', ...m.outro.map(([a, t]) => `> **${a}:** ${t}`), '');
  }
}
o.push('---', `Total chapters: ${s.chapters.length}. Total missions: ${total}.`, '');
fs.writeFileSync('STORY.md', o.join('\n'));
console.log('STORY.md written,', total, 'missions');
