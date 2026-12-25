"use client";

import { useEffect, useRef, useState } from "react";
import type * as THREE from "three";
import type { KitchenFoodId, Stage, Station } from "@/domain/kitchenWeek";
import { buildRoom, COUNTER_TOP, crateX, DOOR, foodBuilder, ISLAND_Z, BOARD_VIEW, STAGE_TAG, STATIONS, type BoardData } from "./kitchenRoom";

/** one batch of a food in its crate */
export type SceneBatch = { id: number; foodId: KitchenFoodId; units: number; stage: Stage; batch: number; first: boolean };
export type SceneApi = {
  /** the next time this pile leaves the counter, it goes to that station */
  expect: (id: number, station: Station) => void;
  /** lunch is being served: food flies out to the dining hall */
  lunch: (eaten: Partial<Record<KitchenFoodId, number>>) => void;
  view: (v: "room" | "board") => void;
};
type Api = SceneApi & { setPiles: (piles: SceneBatch[]) => void };

export type SceneHandlers = {
  /** a click on a pile (no drag) */
  onPick: (id: number) => void;
  onDrop: (id: number, station: Station) => void;
  onBoard: () => void;
};

/**
 * The school kitchen in 3D, filling its box: the room from kitchenRoom.ts, the food in its crates,
 * and everything that moves. Drag food onto the oven, the compost or the bin; click the chalkboard.
 */
export function KitchenScene({
  piles,
  locked,
  board,
  handlers,
  apiRef,
  onFail,
}: {
  piles: SceneBatch[];
  /** no dragging (order board, results, board view) */
  locked: boolean;
  board: BoardData;
  handlers: SceneHandlers;
  apiRef: { current: SceneApi | null };
  onFail: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ piles, locked, handlers, onFail, board });
  useEffect(() => {
    latest.current = { piles, locked, handlers, onFail, board };
  });

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    const fail = () => {
      if (disposed) return;
      api.current = null;
      apiRef.current = null;
      cleanup();
      cleanup = () => {};
      setFailed(true);
      latest.current.onFail();
    };
    (async () => {
      try {
        const [R, { OrbitControls }] = await Promise.all([import("three"), import("three/examples/jsm/controls/OrbitControls.js")]);
        if (disposed || !host.current) return;
        cleanup = buildKitchen(R, OrbitControls, host.current, latest, (a) => {
          api.current = a;
          apiRef.current = a;
        }, fail);
        api.current?.setPiles(latest.current.piles);
      } catch {
        // no WebGL (blocked GPU, some managed Chromebooks) or a very old browser
        fail();
      }
    })();
    return () => {
      disposed = true;
      api.current = null;
      apiRef.current = null;
      cleanup();
    };
  }, [apiRef]);

  useEffect(() => {
    api.current?.setPiles(piles);
  }, [piles]);

  if (failed) return null;
  return (
    <div
      ref={host}
      role="img"
      aria-label="A 3D school kitchen: crates of food on the island, the oven at the back, the compost and the bin at the front, and a chalkboard with our school's bin numbers"
      className="absolute inset-0 touch-none"
    />
  );
}

/* ------------------------------------------------------------------ */

type Latest = { current: { piles: SceneBatch[]; locked: boolean; handlers: SceneHandlers; board: BoardData } };
type Tween = { start: number; dur: number; step: (k: number) => void; done?: () => void };

const easeOut = (k: number) => 1 - (1 - k) ** 3;
const bounce = (k: number) => {
  const n = 7.5625, d = 2.75;
  if (k < 1 / d) return n * k * k;
  if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75;
  if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375;
  return n * (k -= 2.625 / d) * k + 0.984375;
};
/** where pieces sit in a crate: a neat grid, then a second layer */
const HEAP: [number, number, number][] = [
  [-0.32, 0, -0.22], [0, 0, -0.22], [0.32, 0, -0.22],
  [-0.32, 0, 0.12], [0, 0, 0.12], [0.32, 0, 0.12],
  [-0.16, 0.16, -0.05], [0.16, 0.16, -0.05], [0, 0.3, -0.05],
];
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu"];

function buildKitchen(
  R: typeof THREE,
  OrbitControls: typeof import("three/examples/jsm/controls/OrbitControls.js").OrbitControls,
  el: HTMLDivElement,
  latest: Latest,
  ready: (api: Api) => void,
  onLost: () => void,
): () => void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new R.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = R.PCFSoftShadowMap;
  renderer.outputColorSpace = R.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  el.appendChild(renderer.domElement);
  renderer.domElement.style.display = "block";

  const scene = new R.Scene();
  const camera = new R.PerspectiveCamera(38, 1, 0.1, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = !reduced;
  controls.rotateSpeed = 0.6;
  controls.minAzimuthAngle = -0.45;
  controls.maxAzimuthAngle = 0.45;
  controls.minPolarAngle = 0.75;
  controls.maxPolarAngle = 1.25;

  /* ---------- light ---------- */
  scene.add(new R.HemisphereLight(0xfff8ec, 0x8a93c9, 1.9));
  const sun = new R.DirectionalLight(0xffffff, 2.1);
  sun.position.set(-5, 11, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  scene.add(sun);

  /* ---------- the room ---------- */
  const room = buildRoom(R, latest.current.board);
  scene.add(room.room);
  const food = foodBuilder(R, room.toon);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d")!);
    const t = new R.CanvasTexture(c);
    t.colorSpace = R.SRGBColorSpace;
    return t;
  }

  /* ---------- puffs: steam, leaves, dust ---------- */
  const puffTex = canvasTex(64, 64, (x) => {
    const gr = x.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
  });
  const leafTex = canvasTex(64, 64, (x) => {
    x.fillStyle = "#ffffff";
    x.beginPath();
    x.ellipse(32, 32, 26, 13, -0.6, 0, 7);
    x.fill();
  });
  const sparkTex = canvasTex(64, 64, (x) => {
    x.fillStyle = "#ffffff";
    x.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? 11 : 30;
      x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    x.fill();
  });
  texs.push(puffTex, leafTex, sparkTex);
  const fx = new R.Group();
  scene.add(fx);
  function puff(at: THREE.Vector3, opts: { tex: THREE.Texture; color: number; n: number; spread: number; rise: number; size: number; dur?: number }) {
    if (reduced) return;
    for (let i = 0; i < opts.n; i++) {
      const mat = new R.SpriteMaterial({ map: opts.tex, color: opts.color, transparent: true, depthWrite: false });
      const s = new R.Sprite(mat);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * opts.spread;
      const from = at.clone();
      const to = at.clone().add(new R.Vector3(Math.cos(a) * r, opts.rise * (0.6 + Math.random() * 0.6), Math.sin(a) * r * 0.6));
      s.position.copy(from);
      s.material.rotation = Math.random() * 6;
      fx.add(s);
      const size = opts.size * (0.7 + Math.random() * 0.6);
      tween((opts.dur ?? 900) + Math.random() * 300, (k) => {
        s.position.lerpVectors(from, to, easeOut(k));
        s.scale.setScalar(size * (0.4 + k));
        mat.opacity = 1 - k;
      }, () => {
        fx.remove(s);
        mat.dispose();
      }, i * 25);
    }
  }
  function hop(obj: THREE.Object3D, height: number, ms = 380) {
    if (reduced) return;
    const y0 = obj.position.y;
    tween(ms, (k) => (obj.position.y = y0 + Math.sin(k * Math.PI) * height), () => (obj.position.y = y0));
  }
  function flash(mat: THREE.MeshBasicMaterial, to: number, ms = 500) {
    const from = mat.color.getHex();
    mat.color.setHex(to);
    tween(ms, () => {}, () => mat.color.setHex(from));
  }
  const stationFx: Record<Station, () => void> = {
    cook() {
      const at = new R.Vector3(STATIONS.cook.x, COUNTER_TOP + 0.4, -3.2);
      puff(at, { tex: puffTex, color: 0xffffff, n: 10, spread: 0.5, rise: 1.6, size: 0.6 });
      puff(at, { tex: sparkTex, color: 0xffd23b, n: 6, spread: 1, rise: 1.2, size: 0.3 });
      flash(room.ovenGlass, 0xffe08a);
      hop(room.pot, 0.25);
    },
    compost() {
      const at = new R.Vector3(STATIONS.compost.x, 1.5, STATIONS.compost.z);
      puff(at, { tex: leafTex, color: 0x5fd068, n: 12, spread: 0.9, rise: 1.4, size: 0.28 });
      hop(room.lids.compost, 0.45);
    },
    bin() {
      const at = new R.Vector3(STATIONS.bin.x, 1.5, STATIONS.bin.z);
      puff(at, { tex: puffTex, color: 0x9aa1b2, n: 9, spread: 0.6, rise: 1.0, size: 0.6 });
      hop(room.lids.bin, 0.45);
      flash(room.lens, 0xffffff, 350);
    },
  };

  /* ---------- tweens ---------- */
  const tweens: Tween[] = [];
  function tween(dur: number, step: (k: number) => void, done?: () => void, delay = 0) {
    if (reduced) {
      step(1);
      done?.();
      return;
    }
    tweens.push({ start: performance.now() + delay, dur, step, done });
  }
  /** arc from where it is to `to`, shrinking at the end */
  function flyTo(obj: THREE.Object3D, to: THREE.Vector3, height: number, ms: number, done: () => void, delay = 0) {
    const from = obj.position.clone();
    const s0 = obj.scale.x;
    tween(ms, (k) => {
      obj.position.lerpVectors(from, to, k);
      obj.position.y += Math.sin(k * Math.PI) * height;
      obj.scale.setScalar(s0 * (k > 0.75 ? 1 - (k - 0.75) * 3.2 : 1));
    }, done, delay);
  }

  /* ---------- the food in its crates ---------- */
  type PileObj = { id: number; group: THREE.Group; heap: THREE.Group; tag: THREE.Sprite; home: THREE.Vector3; key: string; foodId: KitchenFoodId };
  const pileObjs = new Map<number, PileObj>();
  const pileRoot = new R.Group();
  scene.add(pileRoot);
  /** piles on their way to a station: where each one goes when it leaves the counter */
  const expectedStation = new Map<number, Station>();
  let lunchPending = false;
  let firstBuild = true;

  /** the label over a batch: how many, how fresh, and the day it came. Compact when a crate holds two. */
  function tagFor(p: SceneBatch, compact: boolean) {
    const W = compact ? 340 : 512;
    const t = canvasTex(W, 200, (x) => {
      const rr = (px: number, py: number, w: number, h: number, r: number) => {
        x.beginPath();
        if (typeof x.roundRect === "function") x.roundRect(px, py, w, h, r);
        else x.rect(px, py, w, h);
        x.fill();
      };
      const word = p.stage === "old" ? (compact ? "old" : "getting old") : p.stage;
      const num = `${p.units}`;
      let big = 76, small = 50;
      x.font = `900 ${big}px system-ui, sans-serif`;
      let nw = x.measureText(num).width;
      x.font = `800 ${small}px system-ui, sans-serif`;
      let ww = x.measureText(word).width;
      const room = W - 24;
      if (nw + ww + 92 > room) {
        const f = room / (nw + ww + 92);
        big *= f;
        small *= f;
        nw *= f;
        ww *= f;
      }
      const w = Math.min(room, nw + ww + 92);
      const left = (W - w) / 2;
      x.fillStyle = p.first ? "#ffd23b" : "#ffffff";
      rr(left - 6, 14, w + 12, 120, 60);
      x.fillStyle = STAGE_TAG[p.stage];
      rr(left, 20, w, 108, 54);
      x.fillStyle = "#ffffff";
      x.textBaseline = "middle";
      x.font = `900 ${big}px system-ui, sans-serif`;
      x.fillText(num, left + 34, 78);
      x.font = `800 ${small}px system-ui, sans-serif`;
      x.fillText(word, left + 34 + nw + 22, 80);
      // the delivery day under the pill
      const dayName = DAY_NAMES[p.batch] ?? "";
      const day = p.first ? (compact ? `${dayName} · first` : `${dayName} · lunch first`) : compact ? dayName : `from ${dayName}`;
      x.font = "800 42px system-ui, sans-serif";
      const dw = x.measureText(day).width + 36;
      x.fillStyle = p.first ? "#ffd23b" : "rgba(11,13,18,0.8)";
      rr(W / 2 - dw / 2, 142, dw, 54, 27);
      x.fillStyle = p.first ? "#0b0d12" : "#ffffff";
      x.textAlign = "center";
      x.fillText(day, W / 2, 170);
    });
    const mat = new R.SpriteMaterial({ map: t, depthTest: false });
    const s = new R.Sprite(mat);
    s.renderOrder = 10;
    return s;
  }
  function dropTag(o: PileObj) {
    const m = o.tag.material as THREE.SpriteMaterial;
    m.map?.dispose();
    m.dispose();
  }
  const hitMat = new R.MeshBasicMaterial({ visible: false });
  const hitHalf = new R.BoxGeometry(0.62, 0.6, 1.0);
  const hitWhole = new R.BoxGeometry(1.26, 0.6, 1.0);
  geos.push(hitHalf, hitWhole);
  mats.push(hitMat);
  function makePile(p: SceneBatch, pair: boolean): PileObj {
    const group = new R.Group();
    const heap = new R.Group();
    const n = Math.min(HEAP.length, Math.max(1, Math.ceil(p.units / 3)));
    for (let k = 0; k < n; k++) {
      const pc = food.piece(p.foodId, p.stage);
      pc.position.set(...HEAP[k]);
      pc.rotation.y = ((k * 2.3) % 1.2) - 0.6;
      heap.add(pc);
    }
    heap.scale.setScalar(pair ? 0.9 : 1.35);
    group.add(heap);
    // an invisible box over its half of the crate, so a grab anywhere near the food works
    const grab = new R.Mesh(pair ? hitHalf : hitWhole, hitMat);
    grab.position.y = 0.25;
    group.add(grab);
    const tag = tagFor(p, pair);
    group.add(tag);
    group.traverse((x) => (x.userData.pileId = p.id));
    return { id: p.id, group, heap, tag, home: new R.Vector3(), key: "", foodId: p.foodId };
  }
  function homeOf(p: SceneBatch, piles: SceneBatch[]) {
    const same = piles.filter((q) => q.foodId === p.foodId).sort((a, b) => a.batch - b.batch);
    const pair = same.length > 1;
    const side = pair ? (same[0].id === p.id ? -0.31 : 0.31) : 0;
    return { home: new R.Vector3(crateX(p.foodId) + side, COUNTER_TOP + 0.06, ISLAND_Z), pair };
  }

  function leave(o: PileObj) {
    const done = () => {
      pileRoot.remove(o.group);
      dropTag(o);
    };
    o.tag.visible = false;
    if (lunchPending) {
      tween(300, (k) => o.group.scale.setScalar(1 - k), done);
      return;
    }
    // to the station it was taken to, or (left out spoiled overnight, or left after Thursday) the bin
    const station = expectedStation.get(o.id) ?? "bin";
    expectedStation.delete(o.id);
    const s = STATIONS[station];
    flyTo(o.group, new R.Vector3(s.x, s.y + 0.6, s.z), 1.6, 650, () => {
      done();
      stationFx[station]();
    });
  }

  function setPiles(piles: SceneBatch[]) {
    const seen = new Set<number>();
    piles.forEach((p, i) => {
      seen.add(p.id);
      const { home, pair } = homeOf(p, piles);
      const key = `${p.stage}:${p.units}:${p.first}:${pair}`;
      let o = pileObjs.get(p.id);
      const isNew = !o;
      if (o && o.key !== key) {
        // the same batch changed (lunch ate some, it aged, it was picked to go first): rebuild it in place
        const pos = o.group.position.clone();
        pileRoot.remove(o.group);
        dropTag(o);
        o = makePile(p, pair);
        o.group.position.copy(pos);
        pileObjs.set(p.id, o);
        pileRoot.add(o.group);
      }
      if (!o) {
        o = makePile(p, pair);
        pileObjs.set(p.id, o);
        pileRoot.add(o.group);
        o.group.position.copy(home);
      }
      o.key = key;
      o.tag.scale.set(pair ? 0.78 : 1.45, pair ? 0.46 : 0.57, 1);
      o.tag.position.set(pair ? Math.sign(home.x - crateX(p.foodId)) * 0.06 : 0, pair ? 0.8 : 0.88, 0.1);
      o.home.copy(home);
      if (dragging?.id === p.id) return;
      if (isNew && !reduced) {
        // deliveries drop into their crates
        const g = o.group;
        const top = home.clone().add(new R.Vector3(0, 5, 0));
        g.position.copy(top);
        tween(900, (k) => g.position.lerpVectors(top, home, bounce(k)), undefined, (firstBuild ? 300 : 200) + i * 110);
      } else {
        o.group.position.copy(home);
      }
    });
    for (const [id, o] of pileObjs) {
      if (seen.has(id)) continue;
      pileObjs.delete(id);
      leave(o);
    }
    lunchPending = false;
    firstBuild = false;
  }

  function lunch(eaten: Partial<Record<KitchenFoodId, number>>) {
    lunchPending = true;
    const door = new R.Vector3(DOOR.x - 0.3, DOOR.y, DOOR.z);
    let k = 0;
    for (const [foodId, n] of Object.entries(eaten) as [KitchenFoodId, number][]) {
      if (!n) continue;
      const src = [...pileObjs.values()].filter((o) => o.foodId === foodId);
      const from = src[0]?.home ?? new R.Vector3(crateX(foodId), COUNTER_TOP, ISLAND_Z);
      const stage: Stage = "fresh";
      for (let j = 0; j < Math.min(4, Math.ceil(n / 2)); j++) {
        const pc = food.piece(foodId, stage);
        pc.scale.setScalar(1.3);
        pc.position.copy(from).add(new R.Vector3((Math.random() - 0.5) * 0.4, 0.2, (Math.random() - 0.5) * 0.3));
        fx.add(pc);
        flyTo(pc, door, 1.1 + Math.random() * 0.6, 900 + Math.random() * 300, () => fx.remove(pc), k * 70);
        k++;
      }
    }
    if (!reduced) setTimeout(() => puff(door, { tex: sparkTex, color: 0xffd23b, n: 8, spread: 0.6, rise: 1.2, size: 0.35 }), 900 + k * 70);
  }

  /* ---------- camera ---------- */
  let fitDistance = 20;
  const ROOM_TARGET = new R.Vector3(0, 1.25, 0.2);
  const ROOM_DIR = new R.Vector3(0, 0.52, 1).normalize();
  let viewing: "room" | "board" = "room";
  function fit() {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    const a = w / h;
    const t = Math.tan(R.MathUtils.degToRad(camera.fov / 2));
    // the whole room, wall to wall, with a little air round it
    // upright phones: frame the island and the three stations, not every wall
    fitDistance = a < 1 ? Math.max(5.3 / t, 6.6 / (t * a)) : Math.max(5.3 / t, 7.9 / (t * a));
    controls.minDistance = fitDistance * 0.55;
    controls.maxDistance = fitDistance * 1.05;
  }
  function view(v: "room" | "board", instant = false) {
    viewing = v;
    const fromPos = camera.position.clone();
    const fromTarget = controls.target.clone();
    const toTarget = v === "room" ? ROOM_TARGET.clone() : new R.Vector3(...BOARD_VIEW.target);
    const toPos = v === "room" ? ROOM_TARGET.clone().addScaledVector(ROOM_DIR, fitDistance) : new R.Vector3(...BOARD_VIEW.position);
    controls.enabled = false;
    const done = () => {
      controls.enabled = v === "room";
    };
    if (instant || reduced) {
      camera.position.copy(toPos);
      controls.target.copy(toTarget);
      controls.update();
      done();
      return;
    }
    tween(1100, (k) => {
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      camera.position.lerpVectors(fromPos, toPos, e);
      controls.target.lerpVectors(fromTarget, toTarget, e);
      camera.lookAt(controls.target);
    }, done);
  }

  /* ---------- dragging ---------- */
  const ray = new R.Raycaster();
  const ndc = new R.Vector2();
  const dragPlane = new R.Plane(new R.Vector3(0, 1, 0), -1.5);
  const hit = new R.Vector3();
  let dragging: { id: number; pointerId: number; startX: number; startY: number; moved: boolean } | null = null;
  let boardDown: { pointerId: number; x: number; y: number } | null = null;
  let hover: Station | null = null;
  const halo = new R.Mesh(new R.RingGeometry(1.05, 1.35, 48), new R.MeshBasicMaterial({ color: 0xffd23b, transparent: true, opacity: 0.9, side: R.DoubleSide }));
  geos.push(halo.geometry);
  mats.push(halo.material as THREE.Material);
  halo.rotation.x = -Math.PI / 2;
  halo.visible = false;
  scene.add(halo);

  const toNdc = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  const pileUnder = () => ray.intersectObjects(pileRoot.children, true).find((h) => h.object.userData.pileId !== undefined)?.object.userData.pileId as number | undefined;
  const nearest = (p: THREE.Vector3): Station | null => {
    let best: Station | null = null;
    let d = Infinity;
    for (const [id, s] of Object.entries(STATIONS) as [Station, (typeof STATIONS)[Station]][]) {
      const dd = Math.hypot(p.x - s.x, p.z - s.z);
      if (dd < s.reach && dd < d) {
        d = dd;
        best = id;
      }
    }
    return best;
  };
  const setHover = (s: Station | null) => {
    if (s === hover) return;
    hover = s;
    for (const [id, grp] of Object.entries(room.stationGroups) as [Station, THREE.Group][]) grp.scale.setScalar(id === s ? 1.08 : 1);
    halo.visible = !!s;
    if (s) halo.position.set(STATIONS[s].x, 0.03, s === "cook" ? -2.55 : STATIONS[s].z);
  };

  function onDown(e: PointerEvent) {
    if (dragging || viewing !== "room") return;
    toNdc(e);
    const id = pileUnder();
    if (id === undefined) {
      if (ray.intersectObject(room.boardFace).length) boardDown = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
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
      if (viewing !== "room") return;
      toNdc(e);
      const overPile = !latest.current.locked && pileUnder() !== undefined;
      const overBoard = !overPile && ray.intersectObject(room.boardFace).length > 0;
      renderer.domElement.style.cursor = overPile ? "grab" : overBoard ? "pointer" : "";
      return;
    }
    if (e.pointerId !== dragging.pointerId || latest.current.locked) return;
    if (!dragging.moved && Math.hypot(e.clientX - dragging.startX, e.clientY - dragging.startY) < 6) return;
    dragging.moved = true;
    toNdc(e);
    if (ray.ray.intersectPlane(dragPlane, hit)) {
      const o = pileObjs.get(dragging.id);
      if (o) {
        o.group.position.set(R.MathUtils.clamp(hit.x, -6.5, 6.5), 1.5, R.MathUtils.clamp(hit.z, -3.6, 4.2));
        o.tag.visible = false;
      }
      setHover(nearest(hit));
    }
  }
  function release(e: PointerEvent) {
    if (!dragging || e.pointerId !== dragging.pointerId) return null;
    const d = dragging;
    dragging = null;
    controls.enabled = viewing === "room";
    renderer.domElement.style.cursor = "";
    if (renderer.domElement.hasPointerCapture(e.pointerId)) renderer.domElement.releasePointerCapture(e.pointerId);
    const target = hover;
    setHover(null);
    const o = pileObjs.get(d.id);
    if (o) o.tag.visible = true;
    if (o && !(target && d.moved)) {
      // back into its crate
      const g = o.group;
      const from = g.position.clone();
      tween(260, (k) => g.position.lerpVectors(from, o.home, easeOut(k)));
    }
    return { d, target };
  }
  function onCancel(e: PointerEvent) {
    release(e);
    if (boardDown?.pointerId === e.pointerId) boardDown = null;
  }
  function onUp(e: PointerEvent) {
    if (boardDown && boardDown.pointerId === e.pointerId) {
      const b = boardDown;
      boardDown = null;
      if (Math.hypot(e.clientX - b.x, e.clientY - b.y) < 6) latest.current.handlers.onBoard();
      return;
    }
    const done = release(e);
    if (!done) return;
    const { d, target } = done;
    if (!d.moved) {
      latest.current.handlers.onPick(d.id);
      const o = pileObjs.get(d.id);
      if (o) hop(o.heap, 0.25, 300);
      return;
    }
    if (target && !latest.current.locked) {
      latest.current.handlers.onDrop(d.id, target);
      // still here a moment later? The kitchen said no (too late to cook): it hops back to its crate
      setTimeout(() => {
        const o = pileObjs.get(d.id);
        if (!o || dragging?.id === d.id) return;
        o.tag.visible = true;
        const g = o.group;
        const from = g.position.clone();
        tween(420, (k) => {
          g.position.lerpVectors(from, o.home, easeOut(k));
          g.position.y += Math.sin(k * Math.PI) * 1.2;
        });
      }, 60);
    }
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
    camera.fov = w / h < 1 ? 50 : 38;
    camera.updateProjectionMatrix();
    fit();
    if (viewing === "room") view("room", true);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();

  let raf = 0;
  let lastSteam = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      if (now < tw.start) continue;
      const k = Math.min(1, (now - tw.start) / tw.dur);
      tw.step(k);
      if (k >= 1) {
        tweens.splice(i, 1);
        tw.done?.();
      }
    }
    if (!reduced) {
      // a kitchen that's alive: the clock ticks, the pot steams, the camera's light blinks
      const sec = now / 1000;
      room.clock.minute.rotation.z = -sec * 0.25;
      room.clock.hour.rotation.z = -sec * 0.02;
      if (now - lastSteam > 1400) {
        lastSteam = now;
        const p = room.pot.getWorldPosition(new R.Vector3()).add(new R.Vector3(0, 0.25, 0));
        puff(p, { tex: puffTex, color: 0xffffff, n: 1, spread: 0.1, rise: 0.9, size: 0.35, dur: 1600 });
      }
    }
    if (controls.enabled) controls.update();
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);

  ready({
    setPiles,
    expect: (id, station) => expectedStation.set(id, station),
    lunch,
    view: (v) => view(v),
  });

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    c.removeEventListener("pointerdown", onDown, { capture: true });
    c.removeEventListener("pointermove", onMove);
    c.removeEventListener("pointerup", onUp);
    c.removeEventListener("pointercancel", onCancel);
    c.removeEventListener("webglcontextlost", lost);
    controls.dispose();
    for (const o of pileObjs.values()) dropTag(o);
    fx.traverse((x) => {
      if ((x as THREE.Sprite).isSprite) ((x as THREE.Sprite).material as THREE.Material).dispose();
    });
    room.dispose();
    food.dispose();
    geos.forEach((x) => x.dispose());
    mats.forEach((x) => x.dispose());
    texs.forEach((x) => x.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    c.remove();
  };
}
