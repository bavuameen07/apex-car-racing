// Draw-call reducer: after its children mount, merges every static mesh that
// shares a material into a single mesh (positions baked relative to this group).
// The originals stay in the tree but hidden, so React keeps owning them.
// Materials are shared, not copied, so material animation (lights, paint damage,
// scrolling textures) keeps working. Moving children must opt out with
// userData={{ noMerge: true }} on themselves or an ancestor.
import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const KEEP = ['position', 'normal', 'uv'];

// Two separately created materials with identical settings render identically,
// so they can share one merged mesh.
const PROPS = ['type', 'roughness', 'metalness', 'emissiveIntensity', 'envMapIntensity', 'transparent', 'opacity', 'side', 'depthWrite', 'depthTest', 'toneMapped', 'fog', 'vertexColors', 'blending', 'alphaTest', 'flatShading', 'wireframe', 'clearcoat', 'clearcoatRoughness', 'bumpScale', 'polygonOffset', 'polygonOffsetFactor'];
const MAPS = ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'envMap'];
function signature(m) {
  if (m.userData?.noMerge || m.isShaderMaterial || m.onBeforeCompile?.toString().length > 20) return m.uuid;
  const parts = PROPS.map((p) => m[p]);
  parts.push(m.color?.getHex(), m.emissive?.getHex());
  for (const k of MAPS) parts.push(m[k]?.uuid);
  return parts.join('|');
}

function optedOut(o, root) {
  for (let n = o; n && n !== root; n = n.parent) if (n.userData?.noMerge || n.visible === false) return true;
  return false;
}

function prepare(mesh, rel) {
  let g = mesh.geometry.clone();
  // vertex-coloured materials (mountains, mesas) need their colours kept
  const colored = !!mesh.material.vertexColors;
  for (const name of Object.keys(g.attributes)) if (!KEEP.includes(name) && !(colored && name === 'color')) g.deleteAttribute(name);
  if (colored && !g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.morphAttributes = {};
  g.clearGroups();
  if (g.index) {
    const ni = g.toNonIndexed();
    g.dispose();
    g = ni;
  }
  g.applyMatrix4(rel);
  return g;
}

export function MergeStatic({ children, deps = [] }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const buckets = new Map();
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material)) return;
      if (optedOut(o, root)) return;
      if (o.matrixWorld.determinant() < 0) return; // mirrored: winding would flip
      const key = `${signature(o.material)}|${o.castShadow}|${o.receiveShadow}|${o.renderOrder}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(o);
    });
    const added = [];
    const hidden = [];
    const rel = new THREE.Matrix4();
    for (const meshes of buckets.values()) {
      if (meshes.length < 2) continue;
      const geoms = meshes.map((m) => prepare(m, rel.multiplyMatrices(inv, m.matrixWorld)));
      const merged = mergeGeometries(geoms);
      geoms.forEach((g) => g.dispose());
      if (!merged) continue;
      const src = meshes[0];
      const m = new THREE.Mesh(merged, src.material);
      m.castShadow = src.castShadow;
      m.receiveShadow = src.receiveShadow;
      m.renderOrder = src.renderOrder;
      m.name = 'merged';
      root.add(m);
      added.push(m);
      // the merged mesh never moves inside this group: skip rebuilding its local matrix
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      for (const o of meshes) {
        o.visible = false;
        o.userData.merged = true;
        // hidden stand-ins: three.js would still recompute their matrices every frame
        o.updateMatrix();
        o.matrixAutoUpdate = false;
        o.matrixWorldAutoUpdate = false;
        hidden.push(o);
      }
    }
    return () => {
      for (const m of added) {
        root.remove(m);
        m.geometry.dispose();
      }
      for (const o of hidden) {
        o.visible = true;
        o.userData.merged = false;
        o.matrixAutoUpdate = true;
        o.matrixWorldAutoUpdate = true;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return <group ref={ref}>{children}</group>;
}
