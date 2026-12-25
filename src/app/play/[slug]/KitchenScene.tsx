"use client";

import { useEffect, useRef, useState } from "react";
import type * as THREE from "three";
import { KITCHEN_FOODS, type KitchenFoodId, type Stage, type Station } from "@/domain/kitchenWeek";

export type ScenePile = { id: number; foodId: KitchenFoodId; units: number; stage: Stage };

type Api = { setPiles: (piles: ScenePile[], selected: number | null) => void };

/**
 * The school kitchen in 3D: a counter with today's leftover food, an oven, a compost bin and the
 * bin with its camera. Drag a pile onto a station (or click it to choose it in the list).
 * Every shape is built in code; nothing is downloaded.
 */
export function KitchenScene({
  piles,
  selected,
  onSelect,
  onDrop,
}: {
  piles: ScenePile[];
  selected: number | null;
  onSelect: (id: number | null) => void;
  onDrop: (id: number, station: Station) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ piles, selected, onSelect, onDrop });
  useEffect(() => {
    latest.current = { piles, selected, onSelect, onDrop };
  });

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    const fail = () => {
      if (disposed) return;
      api.current = null;
      cleanup();
      cleanup = () => {};
      setFailed(true);
    };
    (async () => {
      try {
        const [R, { OrbitControls }] = await Promise.all([import("three"), import("three/examples/jsm/controls/OrbitControls.js")]);
        if (disposed || !host.current) return;
        cleanup = buildKitchen(R, OrbitControls, host.current, latest, (a) => (api.current = a), fail);
        api.current?.setPiles(latest.current.piles, latest.current.selected);
      } catch {
        // no WebGL (blocked GPU, some managed Chromebooks) or a very old browser
        fail();
      }
    })();
    return () => {
      disposed = true;
      api.current = null;
      cleanup();
    };
  }, []);

  useEffect(() => {
    api.current?.setPiles(piles, selected);
  }, [piles, selected]);

  if (failed) {
    return (
      <p className="rounded-2xl bg-white/8 p-4 text-sm text-white/80">
        The 3D kitchen can&apos;t open on this device. You can play the whole week with the buttons below.
      </p>
    );
  }
  return (
    <>
      <div
        ref={host}
        role="img"
        aria-label="A 3D school kitchen: today's leftover food on the counter, with an oven, a compost bin and a bin"
        className="relative h-[17rem] w-full touch-none overflow-hidden rounded-2xl bg-[#dfe7f2] sm:h-[26rem]"
      />
      <p className="px-1 text-xs text-white/60">Drag food onto the oven, the compost or the bin. Turn the kitchen by dragging the room.</p>
    </>
  );
}

/* ------------------------------------------------------------------ */

type Latest = { current: { piles: ScenePile[]; selected: number | null; onSelect: (id: number | null) => void; onDrop: (id: number, station: Station) => void } };

const STAGE_COLOURS: Record<KitchenFoodId, Record<Stage, number>> = {
  banana: { fresh: 0xf4d23c, old: 0xc99a2e, spoiled: 0x4a3320 },
  bread: { fresh: 0xd8964a, old: 0xd9c39a, spoiled: 0x8f9a68 },
  apple: { fresh: 0xd8322a, old: 0xb4683c, spoiled: 0x5f4628 },
  milk: { fresh: 0xffffff, old: 0xf2e6c2, spoiled: 0xc9c08f },
  carrot: { fresh: 0xec7421, old: 0xc48745, spoiled: 0x6f5230 },
  tomato: { fresh: 0xe2321f, old: 0xbd5a2f, spoiled: 0x5e4426 },
};

const STATIONS: { id: Station; label: string; x: number; colour: string }[] = [
  { id: "cook", label: "Oven", x: -2.7, colour: "#ff8a3d" },
  { id: "compost", label: "Compost", x: 0, colour: "#3ddc84" },
  { id: "bin", label: "Bin", x: 2.7, colour: "#9aa3b5" },
];
const STATION_Z = 2.35;
/** one place per food, in KITCHEN_FOODS order: back row, then front row */
const SLOTS: [number, number][] = [
  [-2.5, -0.55], [0, -0.55], [2.5, -0.55],
  [-2.5, 0.6], [0, 0.6], [2.5, 0.6],
];
const SLOT_OF = new Map(KITCHEN_FOODS.map((f, i) => [f.id, SLOTS[i % SLOTS.length]]));
const FOOD_SCALE = 1.7;
const COUNTER_TOP = 0.9;

function buildKitchen(
  R: typeof THREE,
  OrbitControls: typeof import("three/examples/jsm/controls/OrbitControls.js").OrbitControls,
  el: HTMLDivElement,
  latest: Latest,
  ready: (api: Api) => void,
  onLost: () => void,
): () => void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new R.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = R.PCFSoftShadowMap;
  renderer.outputColorSpace = R.SRGBColorSpace;
  el.appendChild(renderer.domElement);
  renderer.domElement.style.display = "block";

  const scene = new R.Scene();
  scene.background = new R.Color(0xdfe7f2);
  const camera = new R.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 5.2, 7.2);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.6, 1.8);
  controls.enablePan = false;
  controls.enableDamping = !reduced;
  controls.minDistance = 6;
  controls.maxDistance = 14;
  controls.minPolarAngle = 0.55;
  controls.maxPolarAngle = 1.05;
  controls.minAzimuthAngle = -0.5;
  controls.maxAzimuthAngle = 0.5;
  controls.update();

  /* ---------- shared stuff, disposed at the end ---------- */
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const g = <T extends THREE.BufferGeometry>(x: T) => (geos.push(x), x);
  const m = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const mat = new R.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true, ...extra });
    mats.push(mat);
    return mat;
  };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const x = new R.Mesh(geo, mat);
    x.castShadow = true;
    x.receiveShadow = true;
    return x;
  };
  function label(text: string, colour = "#0b0d12", bg = "rgba(255,255,255,0.92)", keep = true) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 128;
    const x = c.getContext("2d")!;
    x.font = "bold 64px system-ui, sans-serif";
    const w = Math.min(500, x.measureText(text).width + 64);
    x.fillStyle = bg;
    x.beginPath();
    if (typeof x.roundRect === "function") x.roundRect((512 - w) / 2, 14, w, 100, 50);
    else x.rect((512 - w) / 2, 14, w, 100); // Safari before 16
    x.fill();
    x.fillStyle = colour;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(text, 256, 66);
    const t = new R.CanvasTexture(c);
    t.colorSpace = R.SRGBColorSpace;
    const mat = new R.SpriteMaterial({ map: t, depthTest: false });
    if (keep) {
      texs.push(t);
      mats.push(mat);
    }
    const s = new R.Sprite(mat);
    s.scale.set(1.9, 0.475, 1);
    s.renderOrder = 10;
    return s;
  }

  /* ---------- the room ---------- */
  scene.add(new R.HemisphereLight(0xffffff, 0xb8c2d8, 1.6));
  const sun = new R.DirectionalLight(0xffffff, 2.2);
  sun.position.set(4, 9, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7 });
  scene.add(sun);

  const floor = mesh(g(new R.PlaneGeometry(30, 30)), m(0xe9edf5, { flatShading: false }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const wall = mesh(g(new R.PlaneGeometry(30, 8)), m(0xf7f3ea, { flatShading: false }));
  wall.position.set(0, 4, -2.2);
  scene.add(wall);
  // tiles behind the counter
  const tileMat = m(0xcfe3f0);
  for (let i = -6; i <= 6; i++)
    for (let j = 0; j < 3; j++) {
      const t = mesh(g(new R.BoxGeometry(0.95, 0.45, 0.04)), tileMat);
      t.position.set(i, 1.3 + j * 0.5, -2.17);
      scene.add(t);
    }

  // the counter
  const counter = new R.Group();
  const body = mesh(g(new R.BoxGeometry(7.4, COUNTER_TOP - 0.08, 2.2)), m(0x3340ff));
  body.position.y = (COUNTER_TOP - 0.08) / 2;
  const top = mesh(g(new R.BoxGeometry(7.6, 0.08, 2.4)), m(0xf3f4f8));
  top.position.y = COUNTER_TOP - 0.04;
  counter.add(body, top);
  counter.position.z = 0;
  scene.add(counter);

  // stations along the front
  const stationGroups = new Map<Station, THREE.Group>();
  for (const s of STATIONS) {
    const grp = new R.Group();
    grp.position.set(s.x, 0, STATION_Z);
    if (s.id === "cook") {
      const oven = mesh(g(new R.BoxGeometry(1.5, 1.2, 1.2)), m(0xe6e8ee));
      oven.position.y = 0.6;
      const glass = mesh(g(new R.BoxGeometry(1.1, 0.55, 0.05)), m(0x2a1a10, { emissive: 0xff7a2a, emissiveIntensity: 0.55 }));
      glass.position.set(0, 0.55, 0.61);
      const handle = mesh(g(new R.BoxGeometry(1, 0.06, 0.08)), m(0x5b5f70));
      handle.position.set(0, 0.95, 0.65);
      grp.add(oven, glass, handle);
    } else {
      const colour = s.id === "compost" ? 0x2fae5e : 0x7d8597;
      const can = mesh(g(new R.CylinderGeometry(0.6, 0.5, 1.1, 18)), m(colour));
      can.position.y = 0.55;
      const lid = mesh(g(new R.CylinderGeometry(0.66, 0.66, 0.1, 18)), m(s.id === "compost" ? 0x23874a : 0x5b6273));
      lid.position.y = 1.15;
      grp.add(can, lid);
      if (s.id === "compost") {
        const leaf = mesh(g(new R.SphereGeometry(0.16, 6, 4)), m(0x9be36b));
        leaf.scale.set(1.3, 0.35, 0.8);
        leaf.position.set(0, 1.25, 0);
        grp.add(leaf);
      } else {
        // the bin camera on its arm
        const pole = mesh(g(new R.CylinderGeometry(0.03, 0.03, 1.2, 8)), m(0x0b0d12));
        pole.position.set(0.75, 1.3, -0.2);
        const cam = mesh(g(new R.BoxGeometry(0.34, 0.2, 0.24)), m(0x0b0d12));
        cam.position.set(0.55, 1.9, -0.2);
        const lens = mesh(g(new R.CylinderGeometry(0.06, 0.06, 0.05, 12)), m(0x8f97ff, { emissive: 0x3340ff, emissiveIntensity: 0.8 }));
        lens.rotation.x = Math.PI / 2;
        lens.position.set(0.55, 1.9, -0.06);
        const rec = mesh(g(new R.SphereGeometry(0.03, 8, 6)), m(0xff3b30, { emissive: 0xff3b30, emissiveIntensity: 1 }));
        rec.position.set(0.68, 1.97, -0.07);
        grp.add(pole, cam, lens, rec);
      }
    }
    const tag = label(s.label, "#ffffff", s.colour);
    tag.position.set(0, 1.45, 0.75);
    grp.add(tag);
    scene.add(grp);
    stationGroups.set(s.id, grp);
  }

  /* ---------- food, built from simple shapes ---------- */
  const foodMats = new Map<string, THREE.Material>();
  const fm = (id: KitchenFoodId, stage: Stage) => {
    const k = `${id}:${stage}`;
    if (!foodMats.has(k)) foodMats.set(k, m(STAGE_COLOURS[id][stage], { roughness: id === "milk" ? 0.5 : 0.75 }));
    return foodMats.get(k)!;
  };
  const stem = m(0x4b3a1e);
  const leafy = m(0x4f9a3a);
  const blue = m(0x3340ff);
  const G = {
    banana: g(new R.TorusGeometry(0.26, 0.07, 6, 10, 2.1)),
    bread: g(new R.BoxGeometry(0.5, 0.22, 0.3)),
    breadTop: g(new R.CylinderGeometry(0.15, 0.15, 0.5, 8, 1, false, 0, Math.PI)),
    apple: g(new R.SphereGeometry(0.16, 8, 6)),
    stem: g(new R.CylinderGeometry(0.015, 0.015, 0.09, 5)),
    carton: g(new R.BoxGeometry(0.2, 0.32, 0.2)),
    roof: g(new R.CylinderGeometry(0.001, 0.15, 0.1, 4)),
    band: g(new R.BoxGeometry(0.205, 0.08, 0.205)),
    carrot: g(new R.ConeGeometry(0.07, 0.42, 7)),
    tops: g(new R.ConeGeometry(0.05, 0.16, 5)),
    tomato: g(new R.SphereGeometry(0.15, 8, 6)),
  };
  function piece(id: KitchenFoodId, stage: Stage): THREE.Object3D {
    const o = new R.Group();
    const mat = fm(id, stage);
    if (id === "banana") {
      const b = mesh(G.banana, mat);
      b.rotation.set(Math.PI / 2, 0, 0.5);
      b.position.y = 0.07;
      o.add(b);
    } else if (id === "bread") {
      const b = mesh(G.bread, mat);
      b.position.y = 0.11;
      const t = mesh(G.breadTop, mat);
      // half a cylinder lying along the loaf, round side up
      t.rotation.set(0, 0, Math.PI / 2);
      t.position.y = 0.22;
      o.add(b, t);
    } else if (id === "apple") {
      const a = mesh(G.apple, mat);
      a.position.y = 0.15;
      const s = mesh(G.stem, stem);
      s.position.y = 0.33;
      o.add(a, s);
    } else if (id === "milk") {
      const c = mesh(G.carton, mat);
      c.position.y = 0.16;
      const r = mesh(G.roof, mat);
      r.rotation.y = Math.PI / 4;
      r.position.y = 0.37;
      const b = mesh(G.band, stage === "spoiled" ? fm("milk", "spoiled") : blue);
      b.position.y = 0.17;
      o.add(c, r, b);
    } else if (id === "carrot") {
      const c = mesh(G.carrot, mat);
      c.rotation.z = Math.PI / 2;
      c.position.y = 0.07;
      const t = mesh(G.tops, stage === "spoiled" ? fm("carrot", "spoiled") : leafy);
      t.rotation.z = -Math.PI / 2;
      t.position.set(0.28, 0.07, 0);
      o.add(c, t);
    } else {
      const t = mesh(G.tomato, mat);
      t.scale.y = 0.82;
      t.position.y = 0.13;
      const s = mesh(G.stem, leafy);
      s.position.y = 0.27;
      o.add(t, s);
    }
    return o;
  }
  // a small heap: up to 7 pieces, so a pile reads as "lots" without hundreds of meshes
  const HEAP: [number, number, number][] = [[0, 0, 0], [0.34, 0, 0.1], [-0.33, 0, 0.08], [0.05, 0, -0.32], [0.16, 0.2, 0.02], [-0.14, 0.2, -0.08], [0.02, 0.38, 0]];

  type PileObj = { id: number; group: THREE.Group; heap: THREE.Group; home: THREE.Vector3; label: THREE.Sprite; key: string };
  const pileObjs = new Map<number, PileObj>();
  const pileRoot = new R.Group();
  scene.add(pileRoot);
  const selRing = new R.Mesh(g(new R.RingGeometry(1.05, 1.22, 40)), new R.MeshBasicMaterial({ color: 0x3340ff, side: R.DoubleSide }));
  mats.push(selRing.material as THREE.Material);
  selRing.rotation.x = -Math.PI / 2;
  selRing.visible = false;
  scene.add(selRing);

  function dropLabel(o: PileObj) {
    const mat = o.label.material as THREE.SpriteMaterial;
    mat.map?.dispose();
    mat.dispose();
  }

  function setPiles(piles: ScenePile[], selected: number | null) {
    const seen = new Set<number>();
    piles.forEach((p) => {
      seen.add(p.id);
      const key = `${p.foodId}:${p.stage}:${p.units}`;
      // two piles of one food (Monday's leftovers and Wednesday's delivery) share its place, side by side
      const same = piles.filter((q) => q.foodId === p.foodId);
      const pair = same.length > 1;
      const side = pair ? (same.indexOf(p) === 0 ? -0.62 : 0.62) : 0;
      const slot = SLOT_OF.get(p.foodId) ?? [0, 0];
      const home = new R.Vector3(slot[0] + side, COUNTER_TOP, slot[1]);
      let o = pileObjs.get(p.id);
      if (o && o.key !== key) {
        pileRoot.remove(o.group);
        dropLabel(o);
        o = undefined;
      }
      if (!o) {
        const grp = new R.Group();
        const heap = new R.Group();
        heap.scale.setScalar(FOOD_SCALE);
        grp.add(heap);
        const n = Math.min(HEAP.length, Math.max(1, Math.ceil(p.units / 5)));
        for (let k = 0; k < n; k++) {
          const pc = piece(p.foodId, p.stage);
          pc.position.set(...HEAP[k]);
          pc.rotation.y = (k * 1.7) % (Math.PI * 2);
          heap.add(pc);
        }
        const colour = p.stage === "fresh" ? "#0e8f4b" : p.stage === "old" ? "#a46a00" : "#f04e30";
        const lbl = label(`${p.units} · ${p.stage === "old" ? "getting old" : p.stage}`, "#ffffff", colour, false);
        grp.add(lbl);
        grp.traverse((x) => (x.userData.pileId = p.id));
        o = { id: p.id, group: grp, heap, home, label: lbl, key };
        pileObjs.set(p.id, o);
        pileRoot.add(grp);
        grp.position.copy(home);
      }
      o.home.copy(home);
      o.heap.scale.setScalar(FOOD_SCALE * (pair ? 0.7 : 1));
      if (pair) o.label.scale.set(1.15, 0.29, 1);
      else o.label.scale.set(1.5, 0.375, 1);
      // back row: label above the food; front row: label on the counter edge, below the food
      if (home.z < 0) o.label.position.set(0, 1.15, 0);
      else o.label.position.set(0, -0.05, 0.62);
      if (!dragging || dragging.id !== p.id) o.group.position.copy(home);
    });
    for (const [id, o] of pileObjs) {
      if (!seen.has(id)) {
        pileRoot.remove(o.group);
        dropLabel(o);
        pileObjs.delete(id);
      }
    }
    const sel = selected === null ? undefined : pileObjs.get(selected);
    selRing.visible = !!sel;
    if (sel) {
      selRing.position.set(sel.home.x, COUNTER_TOP + 0.01, sel.home.z);
      selRing.scale.setScalar(sel.heap.scale.x / FOOD_SCALE);
    }
  }

  /* ---------- dragging ---------- */
  const ray = new R.Raycaster();
  const ndc = new R.Vector2();
  const dragPlane = new R.Plane(new R.Vector3(0, 1, 0), -1.3);
  const hit = new R.Vector3();
  let dragging: { id: number; pointerId: number; startX: number; startY: number; moved: boolean } | null = null;
  let hover: Station | null = null;

  const toNdc = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  const nearest = (p: THREE.Vector3): Station | null => {
    let best: Station | null = null;
    let d = 1.5;
    for (const s of STATIONS) {
      const dd = Math.hypot(p.x - s.x, p.z - STATION_Z);
      if (dd < d) {
        d = dd;
        best = s.id;
      }
    }
    return best;
  };
  const setHover = (s: Station | null) => {
    if (s === hover) return;
    hover = s;
    for (const [id, grp] of stationGroups) grp.scale.setScalar(id === s ? 1.12 : 1);
  };

  function onDown(e: PointerEvent) {
    if (dragging) return; // a second finger while one pile is held
    toNdc(e);
    const hits = ray.intersectObjects(pileRoot.children, true);
    const id = hits.find((h) => h.object.userData.pileId !== undefined)?.object.userData.pileId as number | undefined;
    if (id === undefined) return;
    // grabbing food wins over turning the kitchen: the camera control never sees this press.
    // (Capture listeners at the target run first in Chrome 89+ and Safari 15+.)
    e.stopImmediatePropagation();
    e.preventDefault();
    dragging = { id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
    controls.enabled = false;
    renderer.domElement.setPointerCapture(e.pointerId);
    renderer.domElement.style.cursor = "grabbing";
  }
  function onMove(e: PointerEvent) {
    if (!dragging) {
      toNdc(e);
      const over = ray.intersectObjects(pileRoot.children, true).length > 0;
      renderer.domElement.style.cursor = over ? "grab" : "";
      return;
    }
    if (e.pointerId !== dragging.pointerId) return;
    if (!dragging.moved && Math.hypot(e.clientX - dragging.startX, e.clientY - dragging.startY) < 6) return;
    dragging.moved = true;
    toNdc(e);
    if (ray.ray.intersectPlane(dragPlane, hit)) {
      const o = pileObjs.get(dragging.id);
      if (o) o.group.position.set(hit.x, hit.z > 1.3 ? 1.2 : COUNTER_TOP + 0.3, hit.z);
      setHover(nearest(hit));
    }
  }
  /** ends the drag and puts the pile back; returns the drag and the station it was over */
  function release(e: PointerEvent) {
    if (!dragging || e.pointerId !== dragging.pointerId) return null;
    const d = dragging;
    dragging = null;
    controls.enabled = true;
    renderer.domElement.style.cursor = "";
    if (renderer.domElement.hasPointerCapture(e.pointerId)) renderer.domElement.releasePointerCapture(e.pointerId);
    const o = pileObjs.get(d.id);
    if (o) o.group.position.copy(o.home);
    const target = hover;
    setHover(null);
    return { d, target };
  }
  function onCancel(e: PointerEvent) {
    release(e);
  }
  function onUp(e: PointerEvent) {
    const done = release(e);
    if (!done) return;
    const { d, target } = done;
    if (!d.moved) {
      latest.current.onSelect(latest.current.selected === d.id ? null : d.id);
      return;
    }
    if (target) latest.current.onDrop(d.id, target);
  }
  const c = renderer.domElement;
  c.addEventListener("pointerdown", onDown, { capture: true });
  c.addEventListener("pointermove", onMove);
  c.addEventListener("pointerup", onUp);
  c.addEventListener("pointercancel", onCancel);
  const lost = (e: Event) => {
    e.preventDefault();
    onLost();
  };
  c.addEventListener("webglcontextlost", lost);

  /* ---------- size and loop ---------- */
  const resize = () => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;
    camera.aspect = w / h;
    // narrow phones: step back so the whole counter fits
    const narrow = w < 520;
    camera.fov = narrow ? 58 : 47;
    // phones: aim higher so the counter and stations fill the frame, not the floor in front
    controls.target.set(0, narrow ? 1.25 : 0.6, narrow ? 1.5 : 1.8);
    controls.update();
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();

  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    controls.update();
    renderer.render(scene, camera);
  };
  frame();

  ready({ setPiles });

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    c.removeEventListener("pointerdown", onDown, { capture: true });
    c.removeEventListener("pointermove", onMove);
    c.removeEventListener("pointerup", onUp);
    c.removeEventListener("pointercancel", onCancel);
    c.removeEventListener("webglcontextlost", lost);
    controls.dispose();
    for (const o of pileObjs.values()) dropLabel(o);
    geos.forEach((x) => x.dispose());
    mats.forEach((x) => x.dispose());
    texs.forEach((x) => x.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    c.remove();
  };
}
