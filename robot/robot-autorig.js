// iTech Cambodia — AI Robot Mascot — runtime auto-rig for a fused mesh
//
// The Meshy AI mascot is a single fused, unrigged mesh (no skeleton, no
// animation clips). This module gives it a real skeleton at load time so
// every per-bone gesture in robot-animation.js (wave, raise hand, nod,
// walk, dance…) works on the actual artwork:
//
//   1. Dequantize: the optimised .glb stores positions as quantized ints
//      with a node transform — skinning needs plain model-space floats.
//   2. Bones: one THREE.Bone per name in config.js#BONE_NAMES, placed at the
//      joint positions in CONFIG.autoRig.joints (measured by slicing the
//      mesh), with the same conventions as the procedural rig: unrotated
//      pivots, robot faces +Z, limbs hang along -Y, "R" = +X side.
//   3. Weights: every vertex is assigned to the body part its position
//      falls in (head, neck, torso, hip, upper/fore arm, hand, thigh, shin,
//      foot) with smoothstep blends across each joint band, so joints bend
//      rather than tear. A robot's rigid shell suits this region approach.
//   4. Eyes: the eyes + smile are painted cyan in the texture. A small
//      shader patch detects that cyan inside the face visor and can blink
//      it dark or brighten it — driven by the animator's existing eyelid
//      bones and eyeGlow material, so blinkOnce()/eyeGlowPulse() just work.
//
// Returns the same contract as robot-rig.js loaders:
//   { group, bones, boundingSize, materials, needsEnvironment }

import { CONFIG, BONE_NAMES, PART_TO_BONES } from "./config.js";

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Bake the mesh's node transform into a fresh, non-quantized geometry. */
function dequantize(THREE, mesh) {
  mesh.updateWorldMatrix(true, false);
  const m = mesh.matrixWorld;
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const src = mesh.geometry;
  const count = src.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(src.attributes.position, i).applyMatrix4(m);
    pos[i * 3] = v.x;
    pos[i * 3 + 1] = v.y;
    pos[i * 3 + 2] = v.z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  if (src.attributes.normal) {
    const nor = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(src.attributes.normal, i).applyMatrix3(nm).normalize();
      nor[i * 3] = v.x;
      nor[i * 3 + 1] = v.y;
      nor[i * 3 + 2] = v.z;
    }
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  }
  if (src.attributes.uv) {
    const uv = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      uv[i * 2] = src.attributes.uv.getX(i);
      uv[i * 2 + 1] = src.attributes.uv.getY(i);
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }
  if (src.index) geo.setIndex(new THREE.BufferAttribute(src.index.array.slice(), 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Full joint table (mirrors every "R" joint to "L" at -x). */
function jointTable() {
  const J = { ...CONFIG.autoRig.joints };
  for (const [name, p] of Object.entries(CONFIG.autoRig.joints)) {
    if (/R(_|$)/.test(name)) J[name.replace(/R(_|$)/, "L$1")] = [-p[0], p[1], p[2]];
  }
  J.eyelidL = J.eyeL;
  J.eyelidR = J.eyeR;
  J.tablet = J.fingersL;
  return J;
}

// parent of each bone (null = root)
const PARENT = {
  hip: null,
  torso: "hip",
  neck: "torso",
  head: "neck",
  eyeL: "head",
  eyeR: "head",
  eyelidL: "head",
  eyelidR: "head",
  mouth: "head",
  armL_upper: "torso",
  armL_fore: "armL_upper",
  armL_hand: "armL_fore",
  fingersL: "armL_hand",
  tablet: "armL_hand",
  armR_upper: "torso",
  armR_fore: "armR_upper",
  armR_hand: "armR_fore",
  fingersR: "armR_hand",
  legL_upper: "hip",
  legL_lower: "legL_upper",
  footL: "legL_lower",
  legR_upper: "hip",
  legR_lower: "legR_upper",
  footR: "legR_lower",
};

/**
 * Region-based skin weights for one vertex. Returns [[boneName, weight], …]
 * (unnormalized; at most a few entries).
 */
function weightsFor(x, y, R, armOverride) {
  const ax = Math.abs(x);
  const s = x >= 0 ? "R" : "L";
  const out = [];
  const add = (bone, w) => {
    if (w > 1e-4) out.push([bone, w]);
  };

  // ---- central column chain: hip -> torso -> neck -> head ----
  function central(wTotal) {
    if (wTotal <= 0) return;
    const wHead = smoothstep(R.headBand[0], R.headBand[1], y);
    const wNeckUp = smoothstep(R.neckBand[0], R.neckBand[1], y);
    const wTorsoUp = smoothstep(R.waistBand[0], R.waistBand[1], y);
    add("head", wTotal * wHead);
    add("neck", wTotal * (wNeckUp - wHead));
    add("torso", wTotal * (wTorsoUp - wNeckUp));
    add("hip", wTotal * (1 - wTorsoUp));
  }

  // ---- arms ----
  let wArm = 0;
  if (y < R.armTopY && y > R.armBottomY) {
    if (y > R.shoulderZoneY) {
      wArm = smoothstep(R.shoulderInnerX, R.shoulderOuterX, ax) * (1 - smoothstep(R.armTopY - 0.04, R.armTopY, y));
    } else if (armOverride !== undefined) {
      wArm = armOverride ? 1 : 0; // decided by surface-distance labelling (hand vs thigh)
    } else {
      wArm = ax > R.armInnerX ? 1 : 0;
    }
  }
  if (wArm > 0) {
    const wFore = 1 - smoothstep(R.elbowBand[0], R.elbowBand[1], y); // 1 below elbow
    const wHand = 1 - smoothstep(R.wristBand[0], R.wristBand[1], y); // 1 below wrist
    add(`arm${s}_upper`, wArm * (1 - wFore));
    add(`arm${s}_fore`, wArm * (wFore - wHand));
    add(`arm${s}_hand`, wArm * wHand);
  }

  // ---- legs ----
  let wLeg = 0;
  if (wArm < 1 && y < R.legTopY) {
    wLeg = (1 - wArm) * (1 - smoothstep(R.hipBand[0], R.hipBand[1], y));
    // keep the crotch centre on the pelvis so the thighs don't drag it
    if (y > R.hipBand[0] - 0.04) wLeg *= smoothstep(R.crotchBand[0], R.crotchBand[1], ax);
  }
  if (wLeg > 0) {
    const wLower = 1 - smoothstep(R.kneeBand[0], R.kneeBand[1], y);
    const wFoot = 1 - smoothstep(R.ankleBand[0], R.ankleBand[1], y);
    add(`leg${s}_upper`, wLeg * (1 - wLower));
    add(`leg${s}_lower`, wLeg * (wLower - wFoot));
    add(`foot${s}`, wLeg * wFoot);
  }

  central(1 - wArm - wLeg);
  return out;
}

function boneToPart(boneName) {
  for (const [part, names] of Object.entries(PART_TO_BONES)) {
    if (names.includes(boneName)) return part;
  }
  return "torso";
}

/** Patch the PBR material so the cyan eyes/smile can blink and glow. */
function addEyeShader(THREE, material) {
  const uniforms = { uBlink: { value: 0 }, uGlow: { value: 1 } };
  const V = CONFIG.autoRig.visorBox;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBlink = uniforms.uBlink;
    shader.uniforms.uGlow = uniforms.uGlow;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRestPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRestPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRestPos;\nuniform float uBlink;\nuniform float uGlow;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float inVisor = step(${V.minY.toFixed(3)}, vRestPos.y) * step(vRestPos.y, ${V.maxY.toFixed(3)})
                      * step(${V.minZ.toFixed(3)}, vRestPos.z) * step(abs(vRestPos.x), ${V.maxAbsX.toFixed(3)});
        vec3 eyeC = diffuseColor.rgb;
        float eyeMask = inVisor * smoothstep(0.18, 0.42, eyeC.b - eyeC.r) * smoothstep(0.22, 0.5, eyeC.b);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.010, 0.016, 0.028), eyeMask * uBlink);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.25, 0.75, 1.0) * eyeMask * (1.0 - uBlink) * max(uGlow - 0.85, 0.0) * 2.2;`
      );
  };
  material.customProgramCacheKey = () => "itech-eye-blink-v1";
  material.needsUpdate = true;
  return uniforms;
}

/**
 * Geodesic hand-vs-thigh labelling inside the contact zone (both sides).
 * Returns Int8Array: 1 = arm, -1 = leg, 0 = outside the zone (use the
 * plain width rule). Multi-source Dijkstra over mesh edges, zone-limited.
 */
function labelHandVsThigh(pos, tri, R) {
  const n = pos.count;
  const label = new Int8Array(n);
  if (!tri) return label;
  const Z = R.contactZone;
  const inZone = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const y = pos.getY(i);
    const ax = Math.abs(pos.getX(i));
    if (y < Z.maxY && y > Z.minY && ax > Z.legSeedMaxX - 0.03 && ax < Z.armSeedMinX + 0.03) inZone[i] = 1;
  }
  // adjacency (zone vertices + their direct neighbours)
  const adj = new Map();
  const link = (a, b) => {
    if (!inZone[a] && !inZone[b]) return;
    (adj.get(a) || adj.set(a, []).get(a)).push(b);
    (adj.get(b) || adj.set(b, []).get(b)).push(a);
  };
  for (let t = 0; t < tri.length; t += 3) {
    link(tri[t], tri[t + 1]);
    link(tri[t + 1], tri[t + 2]);
    link(tri[t + 2], tri[t]);
  }
  const dist = new Float32Array(n).fill(Infinity);
  const side = new Int8Array(n);
  // binary min-heap of [dist, vertex]
  const heap = [];
  const push = (d, v) => {
    heap.push([d, v]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (const v of adj.keys()) {
    const y = pos.getY(v);
    if (y >= Z.maxY || y <= Z.minY) continue;
    const ax = Math.abs(pos.getX(v));
    if (ax >= Z.armSeedMinX) { dist[v] = 0; side[v] = 1; push(0, v); }
    else if (ax <= Z.legSeedMaxX) { dist[v] = 0; side[v] = -1; push(0, v); }
  }
  while (heap.length) {
    const [d, v] = pop();
    if (d > dist[v]) continue;
    const nb = adj.get(v);
    if (!nb) continue;
    const vx = pos.getX(v), vy = pos.getY(v), vz = pos.getZ(v);
    for (const u of nb) {
      const dx = pos.getX(u) - vx, dy = pos.getY(u) - vy, dz = pos.getZ(u) - vz;
      // never cross between the robot's left and right halves
      if (Math.sign(pos.getX(u)) !== Math.sign(vx)) continue;
      const nd = d + Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (nd < dist[u]) { dist[u] = nd; side[u] = side[v]; push(nd, u); }
    }
  }
  for (let i = 0; i < n; i++) if (inZone[i] && side[i]) label[i] = side[i];
  return label;
}

export async function loadAutoRiggedGlb(THREE, url, opts = {}) {
  const { GLTFLoader } = await import("./vendor/GLTFLoader.js");
  const gltf = await new GLTFLoader().loadAsync(url);
  const root = gltf.scene || gltf.scenes[0];
  let srcMesh = null;
  root.traverse((o) => {
    if (!srcMesh && o.isMesh) srcMesh = o;
  });
  if (!srcMesh) throw new Error(`${url} contains no mesh`);
  const material = srcMesh.material;
  if (!material?.map) throw new Error(`${url} has no base color texture`);
  // Two-sided: where the scan has no surface behind a hand (hand fused onto
  // the thigh), the gap shows the lit inside of the shell — a small shaded
  // recess — instead of the page behind the mascot.
  material.side = THREE.DoubleSide;
  if (material.normalMap) material.normalScale.set(0.85, 0.85);

  const geometry = dequantize(THREE, srcMesh);
  srcMesh.geometry.dispose();

  // ---- bones ----
  const J = jointTable();
  const bones = {};
  const boneList = [];
  for (const name of BONE_NAMES) {
    const b = new THREE.Bone();
    b.name = name;
    bones[name] = b;
    boneList.push(b);
  }
  for (const name of BONE_NAMES) {
    const p = J[name];
    if (!p) throw new Error(`auto-rig: no joint position for ${name}`);
    const parent = PARENT[name];
    const pp = parent ? J[parent] : [0, 0, 0];
    bones[name].position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
    if (parent) bones[parent].add(bones[name]);
  }
  // eyelids use the procedural rig's convention: scale.y 0.05 = open, 1 = closed
  bones.eyelidL.scale.set(1, 0.05, 1);
  bones.eyelidR.scale.set(1, 0.05, 1);

  // ---- skin weights ----
  const index = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
  const R = CONFIG.autoRig.regions;
  let pos = geometry.attributes.position;
  let count = pos.count;
  const tri = geometry.index ? geometry.index.array : null;

  // Hand vs thigh: at rest the hands touch the thighs and overlap them in
  // width, so position alone can't separate them. Label the contact zone by
  // surface (geodesic) distance instead: seeds that are clearly hand and
  // clearly thigh spread across the mesh, and each zone vertex joins the side
  // that reaches it first — the boundary lands on the real contact seam.
  const armLabel = labelHandVsThigh(pos, tri, R);

  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const dominant = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const lab = armLabel[i];
    const w = weightsFor(pos.getX(i), pos.getY(i), R, lab === 0 ? undefined : lab === 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    let sum = 0;
    for (const [, wt] of w) sum += wt;
    if (!w.length || sum <= 0) {
      skinIndex[i * 4] = index.torso;
      skinWeight[i * 4] = 1;
      dominant[i] = index.torso;
      continue;
    }
    w.forEach(([bone, wt], k) => {
      skinIndex[i * 4 + k] = index[bone];
      skinWeight[i * 4 + k] = wt / sum;
    });
    dominant[i] = index[w[0][0]];
  }

  // ---- cut the seams where independent limbs touch at rest ----
  // The scan fused the hands onto the thighs into one surface. Triangles
  // bridging an arm and a leg (or the body below the shoulder, or the two
  // legs) would stretch into sheets when a limb moves, so they are removed.
  // (The scan has no surface behind the hand; the two-sided material makes
  // that small gap read as a shaded recess.)
  const GROUP = {};
  for (const n of BONE_NAMES) {
    const side = n.includes("L") ? "L" : "R"; // armL_upper / fingersL / legL_upper / footL
    if (/^(arm|fingers)/.test(n)) GROUP[index[n]] = "arm" + side;
    else if (/^(leg|foot)/.test(n)) GROUP[index[n]] = "leg" + side;
    else GROUP[index[n]] = "core";
  }
  GROUP[index.tablet] = "armL";
  let seamCount = 0;
  if (tri) {
    const keep = [];
    for (let t = 0; t < tri.length; t += 3) {
      const v = [tri[t], tri[t + 1], tri[t + 2]];
      const g = v.map((i) => GROUP[dominant[i]]);
      let bad = false;
      if (g[0] !== g[1] || g[1] !== g[2]) {
        const set = new Set(g);
        const hasArm = set.has("armL") || set.has("armR");
        const lowY = Math.min(pos.getY(v[0]), pos.getY(v[1]), pos.getY(v[2])) < R.shoulderZoneY;
        bad =
          (set.has("armL") && set.has("armR")) ||
          (set.has("legL") && set.has("legR")) ||
          (hasArm && (set.has("legL") || set.has("legR"))) ||
          (hasArm && set.has("core") && lowY);
      }
      if (bad) seamCount++;
      else keep.push(v[0], v[1], v[2]);
    }
    const IndexArray = count > 65535 ? Uint32Array : Uint16Array;
    geometry.setIndex(new THREE.BufferAttribute(new IndexArray(keep), 1));
  }
  if (!geometry.attributes.skinIndex) {
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
  }

  // ---- assemble: group -> pivot (rest yaw) -> rigRoot (recentre) -> bones + mesh ----
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.frustumCulled = false; // raised arms leave the bind-pose bounds
  const center = geometry.boundingBox.getCenter(new THREE.Vector3());
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  const rigRoot = new THREE.Group();
  rigRoot.position.copy(center).negate();
  rigRoot.add(bones.hip);
  rigRoot.add(mesh);
  const pivot = new THREE.Group();
  pivot.rotation.y = THREE.MathUtils.degToRad(opts.restYawDeg || 0);
  pivot.add(rigRoot);
  const group = new THREE.Group();
  group.add(pivot);
  group.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(boneList));

  // ---- eyes: blink + glow driven by the animator's eyelid bones / eyeGlow ----
  const eyeUniforms = addEyeShader(THREE, material);
  mesh.onBeforeRender = () => {
    const s = Math.max(bones.eyelidL.scale.y, bones.eyelidR.scale.y);
    eyeUniforms.uBlink.value = Math.min(1, Math.max(0, (s - 0.05) / 0.95));
  };
  const eyeGlow = {
    get emissiveIntensity() {
      return eyeUniforms.uGlow.value;
    },
    set emissiveIntensity(v) {
      eyeUniforms.uGlow.value = v;
    },
  };

  // ---- clicks: which body part was hit (by the vertex's dominant bone) ----
  mesh.userData.part = "torso";
  mesh.userData.partAt = (hit) => {
    const vi = hit?.face ? hit.face.a : -1;
    return vi >= 0 ? boneToPart(BONE_NAMES[dominant[vi]]) : "torso";
  };

  return {
    group,
    bones,
    boundingSize: size,
    materials: { eyeGlow },
    needsEnvironment: true,
    mesh,
  };
}
