/**
 * The 3D school kitchen for "Kitchen Week": a cut-away room built entirely in code (nothing is
 * downloaded). Cartoon (toon) shading, a tidy layout: the fridge and the oven range along the back,
 * the school's own bin numbers on a chalkboard, the island with one crate per food, and the compost
 * and the bin (with Kitchen Zero's camera) at the front.
 */
import type * as THREE from "three";
import type { KitchenFoodId, Stage, Station } from "@/domain/kitchenWeek";

type Three = typeof THREE;

export type BoardData = {
  school: string;
  /** oldest first; label like "Sept" */
  months: { label: string; kg: number; current: boolean }[];
  headline: string;
};

/* ---------- layout (world units, y up, the camera looks from +z) ---------- */
export const COUNTER_TOP = 0.95;
export const ISLAND_Z = 0.7;
const CRATE_X = [-3.6, -2.16, -0.72, 0.72, 2.16, 3.6];
export const FOOD_ORDER: KitchenFoodId[] = ["banana", "bread", "apple", "milk", "carrot", "tomato"];
export const crateX = (id: KitchenFoodId) => CRATE_X[FOOD_ORDER.indexOf(id)] ?? 0;
/** where food lands when it's dropped on a station, and how close a drag must come */
export const STATIONS: Record<Station, { x: number; y: number; z: number; reach: number }> = {
  cook: { x: -3.6, y: 0.9, z: -2.7, reach: 1.7 },
  compost: { x: -4.9, y: 1.0, z: 3.0, reach: 1.6 },
  bin: { x: 4.9, y: 1.0, z: 3.0, reach: 1.6 },
};
/** the dining hall door on the right wall: lunch goes out through it */
export const DOOR = { x: 6.85, y: 1.3, z: -0.9 };
export const BOARD_VIEW = { target: [2.6, 2.55, -4] as const, position: [2.0, 2.9, 2.6] as const };

export const STAGE_COLOURS: Record<KitchenFoodId, Record<Stage, number>> = {
  banana: { fresh: 0xffd93b, old: 0xd9a13a, spoiled: 0x4d3522 },
  bread: { fresh: 0xd99a4e, old: 0xe3cfa2, spoiled: 0x8d9a62 },
  apple: { fresh: 0xe8352b, old: 0xbf6a3a, spoiled: 0x5f4629 },
  milk: { fresh: 0xffffff, old: 0xf2e6c2, spoiled: 0xc4bd8a },
  carrot: { fresh: 0xff8121, old: 0xcf8a45, spoiled: 0x6f5230 },
  tomato: { fresh: 0xf0321f, old: 0xc65a2f, spoiled: 0x5e4426 },
};
const PLATE_NAMES: Record<KitchenFoodId, string> = { banana: "BANANAS", bread: "BREAD", apple: "APPLES", milk: "MILK", carrot: "CARROTS", tomato: "TOMATOES" };
export const STAGE_TAG: Record<Stage, string> = { fresh: "#13a05a", old: "#e08a00", spoiled: "#e2402a" };

export function buildRoom(R: Three, board: BoardData) {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const g = <T extends THREE.BufferGeometry>(x: T) => (geos.push(x), x);

  // three tones: the cartoon look
  const ramp = new R.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1, R.RGBAFormat);
  ramp.minFilter = ramp.magFilter = R.NearestFilter;
  ramp.needsUpdate = true;
  texs.push(ramp);
  const toon = (color: number, extra: THREE.MeshToonMaterialParameters = {}) => {
    const m = new R.MeshToonMaterial({ color, gradientMap: ramp, ...extra });
    mats.push(m);
    return m;
  };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
    const m = new R.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    return m;
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, cast = true) => {
    const m = mesh(g(new R.BoxGeometry(w, h, d)), mat, cast);
    m.position.set(x, y, z);
    return m;
  };
  function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d")!);
    const t = new R.CanvasTexture(c);
    t.colorSpace = R.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) {
      t.wrapS = t.wrapT = R.RepeatWrapping;
      t.repeat.set(...repeat);
    }
    texs.push(t);
    return t;
  }
  const rounded = (x: CanvasRenderingContext2D, px: number, py: number, w: number, h: number, r: number) => {
    x.beginPath();
    if (typeof x.roundRect === "function") x.roundRect(px, py, w, h, r);
    else x.rect(px, py, w, h);
  };
  /** a flat painted sign, facing the camera */
  function sign(text: string, bg: string, fg: string, w: number, h: number, icon?: (x: CanvasRenderingContext2D, s: number) => void) {
    const t = canvasTex(512, Math.round((512 * h) / w), (x) => {
      const H = x.canvas.height;
      x.fillStyle = bg;
      rounded(x, 6, 6, 500, H - 12, H / 3);
      x.fill();
      x.fillStyle = fg;
      x.font = `900 ${Math.round(H * 0.5)}px system-ui, sans-serif`;
      x.textAlign = "center";
      x.textBaseline = "middle";
      const tx = icon ? 256 + H * 0.3 : 256;
      x.fillText(text, tx, H / 2 + 2);
      if (icon) {
        const tw = x.measureText(text).width;
        x.save();
        x.translate(tx - tw / 2 - H * 0.55, H / 2);
        icon(x, H * 0.36);
        x.restore();
      }
    });
    const m = new R.MeshBasicMaterial({ map: t, transparent: true });
    mats.push(m);
    return new R.Mesh(g(new R.PlaneGeometry(w, h)), m);
  }

  const room = new R.Group();

  /* ---------- floor and walls ---------- */
  const floorTex = canvasTex(256, 256, (x) => {
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        x.fillStyle = (i + j) % 2 ? "#cfd9ff" : "#f4f6fb";
        x.fillRect(i * 128, j * 128, 128, 128);
      }
  }, [7, 5]);
  const floor = mesh(g(new R.PlaneGeometry(14, 10)), toon(0xffffff, { map: floorTex }), false);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0.6);
  room.add(floor);
  room.add(box(14.3, 0.5, 10.3, toon(0x2531c9), 0, -0.26, 0.6, false));

  const wallMat = toon(0xd7f0e6);
  room.add(box(14, 4.8, 0.2, wallMat, 0, 2.4, -4.1, false));
  room.add(box(0.2, 4.8, 5.2, wallMat, -7, 2.4, -1.6, false));
  room.add(box(0.2, 4.8, 5.2, wallMat, 7, 2.4, -1.6, false));
  // skirting
  const trim = toon(0x3340ff);
  room.add(box(14, 0.16, 0.06, trim, 0, 0.08, -3.98, false));

  // backsplash tiles behind the counter
  const tileTex = canvasTex(256, 128, (x) => {
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, 256, 128);
    x.strokeStyle = "#b9c6ef";
    x.lineWidth = 5;
    for (let i = 0; i <= 4; i++) {
      x.beginPath();
      x.moveTo(i * 64, 0);
      x.lineTo(i * 64, 128);
      x.stroke();
    }
    for (let j = 0; j <= 2; j++) {
      x.beginPath();
      x.moveTo(0, j * 64);
      x.lineTo(256, j * 64);
      x.stroke();
    }
  }, [12, 1]);
  const splash = mesh(g(new R.PlaneGeometry(12.6, 0.7)), toon(0xffffff, { map: tileTex }), false);
  splash.position.set(0.7, COUNTER_TOP + 0.35, -3.99);
  room.add(splash);

  /* ---------- fridge (back left) ---------- */
  const fridge = new R.Group();
  fridge.add(box(1.5, 3.1, 1.2, toon(0xf7f9ff), 0, 1.55, 0));
  fridge.add(box(1.46, 0.04, 0.02, toon(0xc5cde6), 0, 2.15, 0.61, false));
  const handleMat = toon(0x3340ff);
  fridge.add(box(0.08, 0.7, 0.08, handleMat, 0.55, 2.65, 0.66));
  fridge.add(box(0.08, 0.9, 0.08, handleMat, 0.55, 1.5, 0.66));
  // magnets: a drawing from the children
  const drawing = canvasTex(128, 160, (x) => {
    x.fillStyle = "#fffdf4";
    x.fillRect(0, 0, 128, 160);
    x.fillStyle = "#ffcc33";
    x.beginPath();
    x.arc(64, 60, 30, 0, 7);
    x.fill();
    x.fillStyle = "#2fae5e";
    x.fillRect(58, 88, 12, 50);
    x.fillStyle = "#3340ff";
    x.font = "bold 22px system-ui";
    x.textAlign = "center";
    x.fillText("ZERO!", 64, 150);
  });
  const pic = mesh(g(new R.PlaneGeometry(0.45, 0.56)), toon(0xffffff, { map: drawing }), false);
  pic.position.set(-0.2, 1.3, 0.611);
  pic.rotation.z = 0.06;
  fridge.add(pic);
  fridge.position.set(-6.05, 0, -3.35);
  room.add(fridge);

  /* ---------- counter run along the back wall ---------- */
  const cabinet = toon(0xffc94a);
  const wood = toon(0xe9c48f);
  const knob = toon(0x3340ff);
  const runFrom = -2.7, runTo = 6.9;
  room.add(box(runTo - runFrom, COUNTER_TOP - 0.1, 1.05, cabinet, (runFrom + runTo) / 2, (COUNTER_TOP - 0.1) / 2, -3.45));
  room.add(box(runTo - runFrom + 0.05, 0.1, 1.15, wood, (runFrom + runTo) / 2, COUNTER_TOP - 0.05, -3.42));
  for (let x = runFrom + 0.6; x < runTo - 0.3; x += 1.2) {
    room.add(box(1.1, 0.68, 0.03, toon(0xffd56e), x, 0.45, -2.91, false));
    room.add(box(0.18, 0.06, 0.06, knob, x, 0.72, -2.87));
  }
  // sink
  const sink = new R.Group();
  sink.add(box(1.4, 0.04, 0.8, toon(0xb7c0d4), 0, COUNTER_TOP + 0.005, 0, false));
  const tap = mesh(g(new R.TorusGeometry(0.22, 0.04, 8, 16, Math.PI)), toon(0xb7c0d4));
  tap.position.set(0, COUNTER_TOP + 0.3, -0.35);
  sink.add(tap);
  sink.position.set(4.6, 0, -3.45);
  room.add(sink);
  // a few jars and a plant on the counter
  const jarColours = [0xff8a3d, 0x9be36b, 0xff5f7a];
  jarColours.forEach((c, i) => {
    const jar = mesh(g(new R.CylinderGeometry(0.17, 0.17, 0.42, 14)), toon(c));
    jar.position.set(6.1 + (i - 1) * 0.42, COUNTER_TOP + 0.21, -3.65);
    room.add(jar);
  });

  /* ---------- oven range: the "cook" station ---------- */
  const range = new R.Group();
  const steel = toon(0xd3d8e3);
  range.add(box(1.7, COUNTER_TOP, 1.15, steel, 0, COUNTER_TOP / 2, 0));
  const glassMat = new R.MeshBasicMaterial({ color: 0xff7a2a });
  mats.push(glassMat);
  const glass = new R.Mesh(g(new R.PlaneGeometry(1.2, 0.45)), glassMat);
  glass.position.set(0, 0.48, 0.58);
  range.add(glass);
  range.add(box(1.3, 0.07, 0.08, toon(0x5b5f70), 0, 0.82, 0.62));
  const burner = toon(0x2b2e38);
  for (const [bx, bz] of [[-0.4, -0.25], [0.4, -0.25], [-0.4, 0.25], [0.4, 0.25]]) {
    const b = mesh(g(new R.CylinderGeometry(0.2, 0.2, 0.03, 16)), burner, false);
    b.position.set(bx, COUNTER_TOP + 0.015, bz);
    range.add(b);
  }
  const pot = mesh(g(new R.CylinderGeometry(0.28, 0.24, 0.32, 18)), toon(0xff5f7a));
  pot.position.set(0.4, COUNTER_TOP + 0.19, -0.25);
  range.add(pot);
  // hood with the station's sign
  const hood = mesh(g(new R.CylinderGeometry(0.35, 0.95, 0.55, 4, 1)), steel);
  hood.rotation.y = Math.PI / 4;
  hood.scale.set(1.25, 1, 0.75);
  hood.position.set(0, 3.15, -0.1);
  range.add(hood);
  range.add(box(0.4, 1.0, 0.4, steel, 0, 3.9, -0.25));
  const cookSign = sign("COOK", "#ff7a2a", "#ffffff", 1.5, 0.48, (x, s) => {
    x.fillStyle = "#ffffff";
    x.beginPath();
    x.ellipse(0, 0, s, s * 0.55, 0, 0, 7);
    x.fill();
    x.fillRect(s * 0.8, -s * 0.12, s * 1.1, s * 0.24);
  });
  cookSign.position.set(0, 2.45, 0.35);
  range.add(cookSign);
  range.position.set(STATIONS.cook.x, 0, -3.42);
  room.add(range);

  /* ---------- window with the school garden outside ---------- */
  const sky = canvasTex(512, 384, (x) => {
    const gr = x.createLinearGradient(0, 0, 0, 384);
    gr.addColorStop(0, "#7cc8ff");
    gr.addColorStop(1, "#d9f1ff");
    x.fillStyle = gr;
    x.fillRect(0, 0, 512, 384);
    x.fillStyle = "#fff3a6";
    x.beginPath();
    x.arc(400, 80, 46, 0, 7);
    x.fill();
    x.fillStyle = "rgba(255,255,255,.9)";
    for (const [cx, cy] of [[120, 90], [170, 80], [210, 96]]) {
      x.beginPath();
      x.arc(cx, cy, 34, 0, 7);
      x.fill();
    }
    x.fillStyle = "#8fd16a";
    x.beginPath();
    x.ellipse(160, 400, 330, 140, 0, 0, 7);
    x.fill();
    x.fillStyle = "#6cbf4f";
    x.beginPath();
    x.ellipse(460, 410, 260, 120, 0, 0, 7);
    x.fill();
    x.fillStyle = "#7a5634";
    x.fillRect(372, 220, 18, 80);
    x.fillStyle = "#3f9b45";
    x.beginPath();
    x.arc(381, 205, 52, 0, 7);
    x.fill();
  });
  const win = new R.Group();
  const pane = new R.Mesh(g(new R.PlaneGeometry(2.4, 1.7)), new R.MeshBasicMaterial({ map: sky }));
  mats.push(pane.material as THREE.Material);
  win.add(pane);
  const frame = toon(0xffffff);
  win.add(box(2.6, 0.12, 0.12, frame, 0, 0.9, 0.04));
  win.add(box(2.6, 0.12, 0.12, frame, 0, -0.9, 0.04));
  win.add(box(0.12, 1.9, 0.12, frame, -1.25, 0, 0.04));
  win.add(box(0.12, 1.9, 0.12, frame, 1.25, 0, 0.04));
  win.add(box(0.08, 1.7, 0.08, frame, 0, 0, 0.04));
  win.add(box(2.8, 0.1, 0.35, frame, 0, -0.98, 0.15));
  for (const px of [-0.8, 0.75]) {
    const potM = mesh(g(new R.CylinderGeometry(0.14, 0.11, 0.22, 12)), toon(0xe0703a));
    potM.position.set(px, -0.82, 0.2);
    const leaves = mesh(g(new R.IcosahedronGeometry(0.2, 0)), toon(0x3fae55));
    leaves.position.set(px, -0.6, 0.2);
    win.add(potM, leaves);
  }
  win.position.set(-0.85, 2.6, -3.98);
  room.add(win);

  /* ---------- chalkboard: the school's own bin, month by month ---------- */
  const chalk = drawBoard(board);
  const boardTex = canvasTex(1024, 620, chalk);
  const boardG = new R.Group();
  boardG.add(box(3.6, 2.2, 0.1, toon(0xb9824d), 0, 0, 0));
  const face = new R.Mesh(g(new R.PlaneGeometry(3.38, 1.98)), new R.MeshBasicMaterial({ map: boardTex }));
  mats.push(face.material as THREE.Material);
  face.position.z = 0.06;
  boardG.add(face);
  boardG.add(box(3.0, 0.07, 0.16, toon(0xb9824d), 0, -1.12, 0.08));
  boardG.position.set(BOARD_VIEW.target[0], BOARD_VIEW.target[1], -3.95);
  room.add(boardG);

  // clock, upper right
  const clockFace = canvasTex(128, 128, (x) => {
    x.fillStyle = "#ffffff";
    x.beginPath();
    x.arc(64, 64, 62, 0, 7);
    x.fill();
    x.lineWidth = 8;
    x.strokeStyle = "#3340ff";
    x.stroke();
    x.fillStyle = "#0b0d12";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      x.fillRect(64 + Math.cos(a) * 48 - 3, 64 + Math.sin(a) * 48 - 3, 6, 6);
    }
  });
  const clock = new R.Mesh(g(new R.CircleGeometry(0.42, 32)), new R.MeshBasicMaterial({ map: clockFace, transparent: true }));
  mats.push(clock.material as THREE.Material);
  clock.position.set(5.6, 3.55, -3.98);
  room.add(clock);
  const handMat = new R.MeshBasicMaterial({ color: 0x0b0d12 });
  mats.push(handMat);
  const minute = new R.Mesh(g(new R.PlaneGeometry(0.035, 0.32)), handMat);
  minute.geometry.translate(0, 0.16, 0);
  minute.position.set(5.6, 3.55, -3.97);
  const hour = new R.Mesh(g(new R.PlaneGeometry(0.05, 0.22)), handMat);
  hour.geometry.translate(0, 0.11, 0);
  hour.position.set(5.6, 3.55, -3.965);
  room.add(minute, hour);

  // the dining hall door, on the right wall
  const door = new R.Group();
  door.add(box(0.08, 2.6, 1.5, toon(0xff7a5c), 0, 1.3, 0));
  door.add(box(0.1, 0.1, 1.7, toon(0xffffff), 0, 2.65, 0));
  const porthole = new R.Mesh(g(new R.CircleGeometry(0.26, 24)), new R.MeshBasicMaterial({ color: 0xfff2b8 }));
  mats.push(porthole.material as THREE.Material);
  porthole.rotation.y = -Math.PI / 2;
  porthole.position.set(-0.05, 1.85, 0);
  door.add(porthole);
  door.add(box(0.12, 0.08, 0.3, toon(0x0b0d12), -0.06, 1.2, 0.5));
  const hall = sign("DINING HALL", "#ff7a5c", "#ffffff", 1.6, 0.34);
  hall.rotation.y = -Math.PI / 2;
  hall.position.set(-0.08, 3.05, 0);
  door.add(hall);
  door.position.set(DOOR.x, 0, DOOR.z);
  room.add(door);

  /* ---------- the island with one crate per food ---------- */
  const island = new R.Group();
  island.add(box(9.2, COUNTER_TOP - 0.1, 1.5, toon(0x3340ff), 0, (COUNTER_TOP - 0.1) / 2, 0));
  island.add(box(9.4, 0.1, 1.7, wood, 0, COUNTER_TOP - 0.05, 0));
  island.add(box(9.0, 0.12, 1.3, toon(0x2531c9), 0, 0.06, 0.02, false));
  island.position.set(0, 0, ISLAND_Z);
  room.add(island);
  const crateWood = toon(0xc9955b);
  const crateDark = toon(0xa8773f);
  const crates = new Map<KitchenFoodId, THREE.Group>();
  for (const id of FOOD_ORDER) {
    const c = new R.Group();
    const w = 1.26, d = 1.0, h = 0.3;
    c.add(box(w, 0.05, d, crateDark, 0, 0.025, 0));
    for (const side of [-1, 1]) {
      c.add(box(w, h, 0.06, crateWood, 0, h / 2, (side * d) / 2));
      c.add(box(0.06, h, d, crateWood, (side * w) / 2, h / 2, 0));
    }
    c.position.set(crateX(id), COUNTER_TOP, ISLAND_Z);
    crates.set(id, c);
    room.add(c);
    const plate = sign(PLATE_NAMES[id], "#ffffff", "#0b0d12", 1.2, 0.3);
    plate.position.set(crateX(id), 0.55, ISLAND_Z + 0.77);
    room.add(plate);
  }

  /* ---------- compost bin and the bin, at the front ---------- */
  const leafIcon = (x: CanvasRenderingContext2D, s: number) => {
    x.fillStyle = "#ffffff";
    x.beginPath();
    x.ellipse(0, 0, s, s * 0.55, -0.6, 0, 7);
    x.fill();
  };
  const binIcon = (x: CanvasRenderingContext2D, s: number) => {
    x.fillStyle = "#ffffff";
    x.fillRect(-s * 0.7, -s * 0.5, s * 1.4, s * 1.3);
    x.fillRect(-s * 0.9, -s * 0.8, s * 1.8, s * 0.22);
  };
  function can(colour: number, lidColour: number, label: string, labelBg: string, icon: (x: CanvasRenderingContext2D, s: number) => void) {
    const grp = new R.Group();
    const body = mesh(g(new R.CylinderGeometry(0.72, 0.6, 1.35, 20)), toon(colour));
    body.position.y = 0.675;
    const lid = new R.Group();
    const lidM = mesh(g(new R.CylinderGeometry(0.78, 0.78, 0.12, 20)), toon(lidColour));
    const knobM = mesh(g(new R.SphereGeometry(0.12, 10, 8)), toon(lidColour));
    knobM.position.y = 0.1;
    lid.add(lidM, knobM);
    lid.position.y = 1.41;
    const s = sign(label, labelBg, "#ffffff", 1.35, 0.42, icon);
    s.position.set(0, 0.78, 0.68);
    grp.add(body, lid, s);
    return { grp, lid };
  }
  const compost = can(0x2fae5e, 0x23874a, "COMPOST", "#1f7d43", leafIcon);
  compost.grp.position.set(STATIONS.compost.x, 0, STATIONS.compost.z);
  room.add(compost.grp);
  // the school garden's seedlings next to the compost
  for (const [sx, sz] of [[-6.1, 2.2], [-6.2, 3.4]]) {
    const potM = mesh(g(new R.CylinderGeometry(0.28, 0.22, 0.45, 12)), toon(0xe0703a));
    potM.position.set(sx, 0.225, sz);
    const plant = mesh(g(new R.IcosahedronGeometry(0.42, 0)), toon(0x4cbf5a));
    plant.position.set(sx, 0.75, sz);
    room.add(potM, plant);
  }
  const bin = can(0x4b5263, 0x353a48, "BIN", "#2a2f3b", binIcon);
  bin.grp.position.set(STATIONS.bin.x, 0, STATIONS.bin.z);
  room.add(bin.grp);
  // Kitchen Zero's camera on its pole, looking into the bin
  const ink = toon(0x0b0d12);
  const pole = box(0.08, 2.5, 0.08, ink, 5.85, 1.25, 2.4);
  const arm = box(0.95, 0.07, 0.07, ink, 5.42, 2.45, 2.4);
  const camBody = box(0.46, 0.28, 0.34, ink, 4.98, 2.33, 2.5);
  const lensMat = new R.MeshBasicMaterial({ color: 0x8f97ff });
  mats.push(lensMat);
  const lens = new R.Mesh(g(new R.CylinderGeometry(0.09, 0.09, 0.06, 16)), lensMat);
  lens.position.set(4.98, 2.17, 2.55);
  const rec = new R.Mesh(g(new R.SphereGeometry(0.035, 8, 6)), new R.MeshBasicMaterial({ color: 0xff3b30 }));
  mats.push(rec.material as THREE.Material);
  rec.position.set(5.15, 2.42, 2.68);
  room.add(pole, arm, camBody, lens, rec);
  const camSign = sign("KITCHEN ZERO", "#3340ff", "#ffffff", 1.2, 0.26);
  camSign.position.set(5.42, 2.68, 2.42);
  room.add(camSign);

  room.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material instanceof R.MeshBasicMaterial) (o as THREE.Mesh).castShadow = false;
  });

  return {
    room,
    toon,
    ramp,
    crates,
    stationGroups: { cook: range, compost: compost.grp, bin: bin.grp } as Record<Station, THREE.Group>,
    lids: { compost: compost.lid, bin: bin.lid },
    boardFace: face,
    ovenGlass: glassMat,
    lens: lensMat,
    pot,
    clock: { minute, hour },
    dispose() {
      geos.forEach((x) => x.dispose());
      mats.forEach((x) => x.dispose());
      texs.forEach((x) => x.dispose());
    },
  };
}

/** Draws the chalkboard: the school's name, its last months in the bin, and the headline. */
function drawBoard(board: BoardData) {
  return (x: CanvasRenderingContext2D) => {
    const W = x.canvas.width, H = x.canvas.height;
    x.fillStyle = "#24453a";
    x.fillRect(0, 0, W, H);
    // chalk dust
    for (let i = 0; i < 900; i++) {
      x.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`;
      x.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 30, 1 + Math.random() * 3);
    }
    const chalkFont = (size: number, weight = 700) => `${weight} ${size}px "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive`;
    x.fillStyle = "#ffffff";
    x.textAlign = "left";
    x.textBaseline = "alphabetic";
    x.font = chalkFont(40);
    x.fillText(`${board.school}: our kitchen bin`, 48, 74);
    const months = board.months.length ? board.months : [{ label: "—", kg: 0, current: true }];
    const max = Math.max(1, ...months.map((m) => m.kg));
    const left = 60, right = W - 60, base = 450, top = 140;
    const slot = (right - left) / months.length;
    months.forEach((m, i) => {
      const h = Math.max(6, ((base - top) * m.kg) / max);
      const cx = left + slot * i + slot / 2;
      x.fillStyle = m.current ? "rgba(255,226,120,0.55)" : "rgba(255,226,120,0.95)";
      x.fillRect(cx - slot * 0.28, base - h, slot * 0.56, h);
      x.fillStyle = "#ffffff";
      x.textAlign = "center";
      x.font = chalkFont(32);
      x.fillText(`${m.kg.toLocaleString("en-GB")} kg`, cx, base - h - 14);
      x.font = chalkFont(30, 400);
      x.fillText(m.current ? `${m.label} so far` : m.label, cx, base + 40);
    });
    x.strokeStyle = "rgba(255,255,255,.8)";
    x.lineWidth = 4;
    x.beginPath();
    x.moveTo(left - 10, base + 2);
    x.lineTo(right + 10, base + 2);
    x.stroke();
    // the headline, wrapped
    x.fillStyle = "#ffe278";
    x.textAlign = "center";
    x.font = chalkFont(36);
    const words = board.headline.split(" ");
    const lines: string[] = [];
    let line = "";
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (x.measureText(t).width > W - 100 && line) {
        lines.push(line);
        line = w;
      } else line = t;
    }
    lines.push(line);
    lines.slice(0, 2).forEach((l, i) => x.fillText(l, W / 2, 545 + i * 44));
  };
}

/* ---------- food, built from simple shapes ---------- */
export function foodBuilder(R: Three, toon: (c: number, e?: THREE.MeshToonMaterialParameters) => THREE.MeshToonMaterial) {
  const geos: THREE.BufferGeometry[] = [];
  const g = <T extends THREE.BufferGeometry>(x: T) => (geos.push(x), x);
  const cache = new Map<string, THREE.Material>();
  const mat = (id: KitchenFoodId, stage: Stage) => {
    const k = `${id}:${stage}`;
    if (!cache.has(k)) cache.set(k, toon(STAGE_COLOURS[id][stage]));
    return cache.get(k)!;
  };
  const stem = toon(0x4b3a1e);
  const leafy = toon(0x3fae55);
  const blue = toon(0x3340ff);
  const G = {
    banana: g(new R.TorusGeometry(0.2, 0.06, 8, 14, 2.2)),
    loaf: g(new R.CapsuleGeometry(0.13, 0.26, 4, 10)),
    apple: g(new R.SphereGeometry(0.13, 14, 10)),
    stem: g(new R.CylinderGeometry(0.014, 0.014, 0.08, 5)),
    carton: g(new R.BoxGeometry(0.17, 0.26, 0.17)),
    roof: g(new R.ConeGeometry(0.125, 0.09, 4)),
    band: g(new R.BoxGeometry(0.175, 0.07, 0.175)),
    carrot: g(new R.ConeGeometry(0.06, 0.36, 10)),
    tops: g(new R.ConeGeometry(0.05, 0.14, 5)),
    tomato: g(new R.SphereGeometry(0.12, 14, 10)),
  };
  const mk = (geo: THREE.BufferGeometry, m: THREE.Material) => {
    const x = new R.Mesh(geo, m);
    x.castShadow = true;
    return x;
  };
  function piece(id: KitchenFoodId, stage: Stage): THREE.Object3D {
    const o = new R.Group();
    const m = mat(id, stage);
    if (id === "banana") {
      const b = mk(G.banana, m);
      b.rotation.set(Math.PI / 2, 0, 0.4);
      b.position.y = 0.07;
      o.add(b);
    } else if (id === "bread") {
      const b = mk(G.loaf, m);
      b.rotation.z = Math.PI / 2;
      b.scale.set(1, 1, 0.8);
      b.position.y = 0.11;
      o.add(b);
    } else if (id === "apple") {
      const a = mk(G.apple, m);
      a.position.y = 0.13;
      const s = mk(G.stem, stem);
      s.position.y = 0.28;
      o.add(a, s);
    } else if (id === "milk") {
      const c = mk(G.carton, m);
      c.position.y = 0.13;
      const r = mk(G.roof, m);
      r.rotation.y = Math.PI / 4;
      r.position.y = 0.3;
      const b = mk(G.band, stage === "spoiled" ? m : blue);
      b.position.y = 0.14;
      o.add(c, r, b);
    } else if (id === "carrot") {
      const c = mk(G.carrot, m);
      c.rotation.z = Math.PI / 2;
      c.position.y = 0.06;
      const t = mk(G.tops, stage === "spoiled" ? m : leafy);
      t.rotation.z = -Math.PI / 2;
      t.position.set(0.24, 0.06, 0);
      o.add(c, t);
    } else {
      const t = mk(G.tomato, m);
      t.scale.y = 0.85;
      t.position.y = 0.11;
      const s = mk(G.stem, leafy);
      s.position.y = 0.22;
      o.add(t, s);
    }
    return o;
  }
  return { piece, dispose: () => geos.forEach((x) => x.dispose()) };
}
