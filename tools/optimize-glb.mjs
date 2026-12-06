// Runs the glTF Transform CLI on tools/_glb_raw/*.glb -> public/models/props/*.glb and prints an inspect summary.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
fs.mkdirSync('public/models/props', { recursive: true });
const plan = { cone: 'draco', hydrant: 'draco', bin: 'meshopt', bollard: 'meshopt' };
for (const [n, c] of Object.entries(plan)) {
  const inp = `tools/_glb_raw/${n}.glb`, out = `public/models/props/${n}.glb`;
  execSync(`gltf-transform optimize ${inp} ${out} --compress ${c} --texture-compress false`, { stdio: 'inherit' });
  console.log(`${n}: ${c}, ${fs.statSync(inp).size} -> ${fs.statSync(out).size} bytes`);
}
