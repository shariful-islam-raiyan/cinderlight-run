import * as THREE from 'three';

/**
 * Cars authored in Blender (assets_src/blender/car.py) and shipped as public/models/cars/car_<kind>.glb.
 * Node contract (names are exact):
 *   Body_L0 / Body_L1   static shell + greenhouse + details, LOD0 / LOD1 (multi-material, COLOR_0 = baked vertex AO)
 *   Door_0 / Door_1     door panels, node origin = hinge. 0 = +X (driver) side, 1 = -X side
 *   Wheel_P / Wheel_N   empties (origin = axle centre) with Tire_L0 Rim_L0 Tire_L1 Rim_L1; outer face toward +X / -X
 *   WheelRef            empty at (track, 0.38, front axle z)
 *   Steering            wheel rim + spokes in the local XY plane (radius 0.15) - geometry is swapped into the game's rotating steering node
 *   Plate_F / Plate_R   empties for the number plates;  Bar_A / Bar_B  police light bar lenses
 * Material names: Paint, Accent (livery colour), Glass, Light_Head, Light_Tail, Light_Bar_R/B are replaced by the game's own
 * materials (tinting, night glow, siren); everything else (Trim, Chrome, Interior, Seat, Rubber, Rim, Brake, Caliper, WheelWell) is the authored PBR material.
 */
export const isBlenderCar = (scene: THREE.Object3D) => !!scene.getObjectByName('Body_L0') && !!scene.getObjectByName('Wheel_P');

const NO_SHADOW = new Set(['Glass', 'Light_Head', 'Light_Tail', 'Light_Bar_R', 'Light_Bar_B', 'Interior', 'Seat', 'Chrome', 'Caliper', 'Brake']);

/** Once per loaded GLB: culling, shadow flags and material state. */
export function prepareBlenderCar(scene: THREE.Object3D) {
  scene.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    m.castShadow = !NO_SHADOW.has(mat.name) && !/_L1$/.test(m.parent?.name ?? '') ; m.receiveShadow = true;
    if (mat.name !== 'Glass') mat.side = THREE.FrontSide;
    if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) mat.envMapIntensity = 1.25;
  });
}

export interface BlenderMats { paint: THREE.Material; accent: THREE.Material; paintPlain: THREE.Material; accentPlain: THREE.Material; glass: THREE.Material; head: THREE.Material; tail: THREE.Material; barR: THREE.Material; barB: THREE.Material }
export interface BlenderInst {
  body0: THREE.Object3D; body1: THREE.Object3D; doors: [THREE.Object3D | null, THREE.Object3D | null];
  wheelP: THREE.Object3D; wheelN: THREE.Object3D; track: number; axle: number;
  steerObj: THREE.Object3D | null; plateF: THREE.Vector3; plateR: THREE.Vector3;
  barA: THREE.Mesh | null; barB: THREE.Mesh | null;
}

function swap(root: THREE.Object3D, mats: BlenderMats) {
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const n = (m.material as THREE.Material).name;
    switch (n) {
      case 'Paint': m.material = m.geometry.attributes.color ? mats.paint : mats.paintPlain; break;
      case 'Accent': m.material = m.geometry.attributes.color ? mats.accent : mats.accentPlain; break;
      case 'Glass': m.material = mats.glass; break;
      case 'Light_Head': m.material = mats.head; break;
      case 'Light_Tail': m.material = mats.tail; break;
      case 'Light_Bar_R': m.material = mats.barR; break;
      case 'Light_Bar_B': m.material = mats.barB; break;
    }
    if (n === 'Glass') m.castShadow = false;
  });
}

export function instantiateBlenderCar(scene: THREE.Object3D, mats: BlenderMats): BlenderInst {
  const get = (n: string) => scene.getObjectByName(n) as THREE.Object3D;
  const body0 = get('Body_L0').clone(true), body1 = get('Body_L1').clone(true);
  const d0 = get('Door_0'), d1 = get('Door_1');
  const doors: BlenderInst['doors'] = [d0 ? d0.clone(true) : null, d1 ? d1.clone(true) : null];
  const wheelP = get('Wheel_P').clone(true), wheelN = get('Wheel_N').clone(true);
  for (const w of [wheelP, wheelN]) { w.position.set(0, 0, 0); w.traverse((o) => { if (/_L1$/.test(o.name)) o.visible = false; }); }
  body1.visible = false;
  const ref = get('WheelRef');
  const steer = get('Steering') as THREE.Mesh | null;
  const pf = get('Plate_F'), pr = get('Plate_R');
  const barA = get('Bar_A') ? (get('Bar_A').clone(true) as THREE.Mesh) : null, barB = get('Bar_B') ? (get('Bar_B').clone(true) as THREE.Mesh) : null;
  const inst: BlenderInst = {
    body0, body1, doors, wheelP, wheelN, track: ref ? ref.position.x : 0.9, axle: ref ? ref.position.z : 1.45,
    steerObj: steer ? steer.clone(true) : null, plateF: pf ? pf.position.clone() : new THREE.Vector3(0, 0.4, 2.3), plateR: pr ? pr.position.clone() : new THREE.Vector3(0, 0.6, -2.3), barA, barB,
  };
  for (const o of [body0, body1, wheelP, wheelN, ...doors, barA, barB]) if (o) swap(o, mats);
  return inst;
}
