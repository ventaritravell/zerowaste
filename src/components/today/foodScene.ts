/**
 * The 3D waste heap from the presentation page (public/story.html), ported to TypeScript and the
 * current three.js: an overripe banana bunch with an orange half, an apple core, a carrot, a wilted
 * spinach leaf and a tomato around it. Every shape is built in code; nothing is downloaded.
 * A band of blue light sweeps over the food like a scanner (see `scan`).
 */
import type * as THREE from "three";

type Three = typeof THREE;

export type Tagged = { key: string; anchor: THREE.Object3D };

export function buildHeap(R: Three) {
  const V = (x: number, y: number, z: number) => new R.Vector3(x, y, z);
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  const smooth = (a: number, b: number, x: number) => {
    const k = clamp((x - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
  };

  const textures: THREE.Texture[] = [];
  function tex(w: number, h: number, draw: (x: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d")!;
    draw(x, w, h);
    const t = new R.CanvasTexture(c);
    if (srgb) t.colorSpace = R.SRGBColorSpace;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = R.RepeatWrapping;
    textures.push(t);
    return t;
  }
  function blob(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, col: string, a: number) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${col},${a})`);
    g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g;
    x.beginPath();
    x.arc(cx, cy, r, 0, 7);
    x.fill();
  }
  function fuzz(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, n: number, cols: string[]) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.28, d = Math.sqrt(rnd()) * r;
      blob(x, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2 + rnd() * 6, cols[i % cols.length], 0.35 + rnd() * 0.4);
    }
  }

  /* the scanner: a band of light that sweeps down each object's own surface */
  const scan = { uScanY: { value: -99 }, uScanW: { value: 0.035 }, uScanOn: { value: 1 } };
  const materials: THREE.Material[] = [];
  const std = (color: number, roughness = 0.5, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new R.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, scan);
      sh.vertexShader =
        "varying vec3 vScanW;\n" +
        sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n  vScanW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader =
        "varying vec3 vScanW;\nuniform float uScanY;\nuniform float uScanW;\nuniform float uScanOn;\n" +
        sh.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
  float sd = abs(vScanW.y - uScanY);
  float band = exp(-sd / uScanW);
  vec2 gp = fract(vScanW.xz * 6.0);
  float grid = (step(.94, gp.x) + step(.94, gp.y) + step(.94, fract(vScanW.y * 6.0))) * exp(-sd / (uScanW * 9.0));
  totalEmissiveRadiance += vec3(.45, .5, 1.0) * uScanOn * (band * 1.6 + grid * .16);`,
        );
    };
    materials.push(m);
    return m;
  };

  /* ---------- banana bunch, overripe ---------- */
  const ripe = [[62, 42, 22], [112, 78, 34], [205, 160, 48], [240, 205, 62], [226, 214, 86]];
  const ripeCol = (r: number) => {
    const x = r * 4, i = Math.min(3, Math.floor(x)), k = x - i;
    return `rgb(${ripe[i].map((v, j) => Math.round(lerp(v, ripe[i + 1][j], k)))})`;
  };
  const fib = Array.from({ length: 220 }, () => [rnd() * 256, rnd() * 0.12 + 0.03, rnd() > 0.5] as const);
  const sugar = Array.from({ length: 520 }, () => [rnd() * 1024, rnd() * 256, 0.6 + rnd() * 2.4, rnd()]);
  const bruise = Array.from({ length: 14 }, () => [80 + rnd() * 864, rnd() * 256, 18 + rnd() * 44, rnd()]);
  const RIPENESS = 0.35; // brown-speckled, past its best
  const banTex = tex(1024, 256, (x) => {
    x.fillStyle = ripeCol(RIPENESS);
    x.fillRect(0, 0, 1024, 256);
    const g = x.createLinearGradient(0, 0, 1024, 0);
    g.addColorStop(0, "rgba(60,40,18,.75)");
    g.addColorStop(0.1, "rgba(0,0,0,0)");
    g.addColorStop(0.9, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(35,24,10,.85)");
    x.fillStyle = g;
    x.fillRect(0, 0, 1024, 256);
    for (const [y, a, light] of fib) {
      x.strokeStyle = light ? `rgba(255,240,200,${a * 0.6})` : `rgba(60,40,10,${a})`;
      x.lineWidth = 1 + (y % 2);
      x.beginPath();
      x.moveTo(0, y);
      x.lineTo(1024, y + Math.sin(y) * 3);
      x.stroke();
    }
    for (let i = 0; i < 5; i++) {
      x.strokeStyle = "rgba(70,50,20,.22)";
      x.lineWidth = 3;
      x.beginPath();
      x.moveTo(0, i * 51.2);
      x.lineTo(1024, i * 51.2);
      x.stroke();
    }
    const a = clamp(1 - RIPENESS * 1.25, 0, 1);
    for (const [bx, by, br, q] of bruise) blob(x, bx, by, br, "52,30,12", a * (0.5 + q * 0.4));
    for (const [sx, sy, sr, q] of sugar)
      if (q < a * 1.2) {
        x.fillStyle = `rgba(40,24,10,${0.55 + q * 0.4})`;
        x.beginPath();
        x.ellipse(sx, sy, sr * 1.6, sr, 0, 0, 7);
        x.fill();
      }
  });
  const banBump = tex(
    1024,
    256,
    (x) => {
      x.fillStyle = "#808080";
      x.fillRect(0, 0, 1024, 256);
      for (const [y, a] of fib) {
        const v = a > 0.08 ? 255 : 0;
        x.strokeStyle = `rgba(${v},${v},${v},.25)`;
        x.beginPath();
        x.moveTo(0, y);
        x.lineTo(1024, y);
        x.stroke();
      }
    },
    false,
  );
  const banMat = std(0xffffff, 0.68, 0, { map: banTex, bumpMap: banBump, bumpScale: 0.015 });

  const curve = new R.CatmullRomCurve3([V(-1.7, 0.8, 0), V(-0.95, -0.08, 0.05), V(0, -0.45, 0), V(0.95, -0.2, -0.05), V(1.7, 0.62, 0)]);
  const TUB = 100, RAD = 28;
  const banGeo = new R.TubeGeometry(curve, TUB, 0.36, RAD, false);
  {
    const p = banGeo.attributes.position;
    for (let i = 0; i <= TUB; i++) {
      const u = i / TUB, c = curve.getPointAt(u), taper = Math.max(0.13, Math.pow(Math.sin(Math.PI * u), 0.5));
      for (let j = 0; j <= RAD; j++) {
        const k = i * (RAD + 1) + j, s = taper * (1 - 0.085 * Math.abs(Math.cos(((2.5 * j) / RAD) * Math.PI * 2)));
        p.setXYZ(k, c.x + (p.getX(k) - c.x) * s, c.y + (p.getY(k) - c.y) * s, c.z + (p.getZ(k) - c.z) * s);
      }
    }
    banGeo.computeVertexNormals();
  }
  const stemMat = std(0x4a3a1c, 0.85), tipMat = std(0x241a0c, 0.9);
  const p0 = curve.getPointAt(0), t0 = curve.getTangentAt(0);
  function banana() {
    const g = new R.Group();
    g.add(new R.Mesh(banGeo, banMat));
    const stem = new R.Mesh(new R.CylinderGeometry(0.07, 0.1, 0.45, 10), stemMat);
    stem.position.copy(p0).addScaledVector(t0, -0.18);
    stem.quaternion.setFromUnitVectors(V(0, 1, 0), t0.clone().negate());
    const tip = new R.Mesh(new R.SphereGeometry(0.065, 10, 8), tipMat);
    tip.position.copy(curve.getPointAt(1));
    g.add(stem, tip);
    return g;
  }
  function bunch() {
    const g = new R.Group();
    for (const [ang, lift, tilt] of [[-0.42, 0, -0.06], [-0.14, 0, 0.02], [0.14, 0, -0.02], [0.42, 0, 0.06], [-0.25, 0.32, 0.1], [0.22, 0.3, -0.08]]) {
      const b = banana(), h = new R.Group();
      b.position.set(-p0.x, -p0.y, -p0.z);
      h.add(b);
      h.rotation.set(tilt, ang, -0.08);
      h.position.y = lift;
      g.add(h);
    }
    const crown = new R.Mesh(new R.CylinderGeometry(0.2, 0.26, 0.55, 14), stemMat);
    crown.rotation.z = Math.PI / 2;
    crown.position.x = -0.15;
    g.add(crown);
    return g;
  }

  /* ---------- the rest of the heap ---------- */
  function tomato(scale = 1) {
    const geo = new R.SphereGeometry(0.55, 48, 36), p = geo.attributes.position, n = V(0, 0, 0), rotDir = V(0.6, 0.1, 0.8).normalize();
    for (let i = 0; i < p.count; i++) {
      n.set(p.getX(i), p.getY(i), p.getZ(i)).normalize();
      let r = 0.55 * (1 + 0.035 * Math.cos(5 * Math.atan2(n.z, n.x)) * (1 - Math.abs(n.y)));
      if (n.y > 0.75) r -= 0.08 * (n.y - 0.75) * 4;
      const d = n.dot(rotDir);
      if (d > 0.55) r -= (d - 0.55) * 0.22 + 0.015 * Math.sin(n.x * 40) * Math.sin(n.y * 37);
      p.setXYZ(i, n.x * r, n.y * r * 0.84, n.z * r);
    }
    geo.computeVertexNormals();
    const map = tex(512, 256, (x) => {
      const g = x.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, "#7a3412");
      g.addColorStop(0.25, "#b0261a");
      g.addColorStop(1, "#8f1d14");
      x.fillStyle = g;
      x.fillRect(0, 0, 512, 256);
      for (let i = 0; i < 40; i++) blob(x, rnd() * 512, 40 + rnd() * 200, 10 + rnd() * 30, "200,60,40", 0.15);
      blob(x, 150, 150, 80, "58,28,12", 0.95);
      fuzz(x, 150, 150, 55, 90, ["240,240,232", "200,210,185", "170,185,150"]);
    });
    const g = new R.Group();
    g.add(new R.Mesh(geo, std(0xffffff, 0.35, 0, { map })));
    const cal = std(0x55602c, 0.8);
    for (let i = 0; i < 5; i++) {
      const l = new R.Mesh(new R.SphereGeometry(0.2, 12, 8), cal);
      l.scale.set(1, 0.1, 0.3);
      const a = (i / 5) * 6.28;
      l.position.set(Math.cos(a) * 0.13, 0.44, Math.sin(a) * 0.13);
      l.rotation.y = -a;
      l.rotation.z = -0.35;
      g.add(l);
    }
    g.scale.setScalar(scale);
    return g;
  }
  function leaf() {
    const geo = new R.PlaneGeometry(1.5, 1.2, 40, 32), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const edge = smooth(0.35, 0.7, Math.hypot(x / 0.75, y / 0.6));
      p.setZ(i, 0.28 * x * x + 0.12 * Math.sin(y * 3) + 0.07 * Math.sin(x * 24 + y * 11) * edge + 0.05 * Math.sin(y * 21) * edge);
    }
    geo.computeVertexNormals();
    const alpha = tex(
      256,
      256,
      (x) => {
        x.fillStyle = "#000";
        x.fillRect(0, 0, 256, 256);
        x.fillStyle = "#fff";
        x.beginPath();
        for (let a = 0; a <= 6.3; a += 0.05) {
          const r = 118 + 8 * Math.sin(a * 13) + 5 * Math.sin(a * 29);
          x.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r * 0.95);
        }
        x.fill();
      },
      false,
    );
    const map = tex(512, 512, (x) => {
      const g = x.createRadialGradient(256, 256, 20, 256, 256, 260);
      g.addColorStop(0, "#6f9a34");
      g.addColorStop(0.6, "#4f7a24");
      g.addColorStop(1, "#5b4a1c");
      x.fillStyle = g;
      x.fillRect(0, 0, 512, 512);
      x.strokeStyle = "rgba(230,240,190,.5)";
      x.lineWidth = 7;
      x.beginPath();
      x.moveTo(256, 512);
      x.lineTo(256, 0);
      x.stroke();
      x.lineWidth = 2;
      for (let i = 0; i < 12; i++) {
        const y = 40 + i * 38;
        x.beginPath();
        x.moveTo(256, y + 30);
        x.quadraticCurveTo(170, y + 10, 30, y - 30);
        x.moveTo(256, y + 30);
        x.quadraticCurveTo(342, y + 10, 482, y - 30);
        x.stroke();
      }
      for (let i = 0; i < 16; i++) blob(x, rnd() * 512, rnd() * 512, 20 + rnd() * 50, "110,80,30", 0.45);
    });
    const mesh = new R.Mesh(geo, std(0xffffff, 0.55, 0, { map, alphaMap: alpha, alphaTest: 0.5, side: R.DoubleSide }));
    mesh.customDepthMaterial = new R.MeshDepthMaterial({ depthPacking: R.RGBADepthPacking, alphaMap: alpha, alphaTest: 0.5 });
    mesh.rotation.x = -Math.PI / 2 + 0.35;
    const g = new R.Group();
    g.add(mesh);
    g.scale.setScalar(0.8);
    return g;
  }
  function appleCore() {
    const pts = [[0, -0.45], [0.2, -0.43], [0.3, -0.32], [0.14, -0.14], [0.1, 0], [0.13, 0.14], [0.3, 0.3], [0.22, 0.43], [0, 0.46]].map(([r, y]) => new R.Vector2(r, y));
    const map = tex(256, 256, (x) => {
      const g = x.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, "#8c1f1a");
      g.addColorStop(0.14, "#a5652c");
      g.addColorStop(0.3, "#c69a5e");
      g.addColorStop(0.5, "#d8b67c");
      g.addColorStop(0.7, "#c69a5e");
      g.addColorStop(0.86, "#9b5c2a");
      g.addColorStop(1, "#8c1f1a");
      x.fillStyle = g;
      x.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5; i++) {
        x.fillStyle = "#3a200e";
        x.beginPath();
        x.ellipse(25 + i * 50, 128, 7, 13, 0, 0, 7);
        x.fill();
      }
      for (let i = 0; i < 25; i++) blob(x, rnd() * 256, rnd() * 256, 10 + rnd() * 20, "120,70,30", 0.35);
    });
    const g = new R.Group();
    g.add(new R.Mesh(new R.LatheGeometry(pts, 40), std(0xffffff, 0.6, 0, { map })));
    const st = new R.Mesh(new R.CylinderGeometry(0.02, 0.025, 0.22, 6), std(0x3d2a14, 0.8));
    st.position.y = 0.55;
    g.add(st);
    g.rotation.z = Math.PI / 2 - 0.2;
    return g;
  }
  function orangeHalf() {
    const rind = tex(512, 256, (x) => {
      x.fillStyle = "#e07a1c";
      x.fillRect(0, 0, 512, 256);
      for (let i = 0; i < 1400; i++) {
        x.fillStyle = `rgba(150,60,10,${0.15 + rnd() * 0.2})`;
        x.fillRect(rnd() * 512, rnd() * 256, 2, 2);
      }
      blob(x, 330, 150, 80, "245,245,235", 0.85);
      fuzz(x, 330, 150, 60, 80, ["95,140,110", "70,120,100", "140,170,130"]);
    });
    const dome = new R.Mesh(new R.SphereGeometry(0.5, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), std(0xffffff, 0.55, 0, { map: rind }));
    dome.rotation.x = Math.PI;
    const face = tex(512, 512, (x) => {
      x.fillStyle = "#f6e9c8";
      x.beginPath();
      x.arc(256, 256, 256, 0, 7);
      x.fill();
      for (let i = 0; i < 11; i++) {
        const a0 = (i / 11) * 6.283 + 0.05, a1 = ((i + 1) / 11) * 6.283 - 0.05;
        x.fillStyle = "#f0a033";
        x.beginPath();
        x.moveTo(256 + Math.cos((a0 + a1) / 2) * 20, 256 + Math.sin((a0 + a1) / 2) * 20);
        x.arc(256, 256, 226, a0, a1);
        x.closePath();
        x.fill();
      }
      blob(x, 360, 330, 90, "120,160,120", 0.8);
      fuzz(x, 360, 330, 60, 60, ["235,240,228", "90,140,110"]);
    });
    const cut = new R.Mesh(new R.CircleGeometry(0.5, 40), std(0xffffff, 0.35, 0, { map: face }));
    cut.rotation.x = -Math.PI / 2;
    cut.position.y = 0.001;
    const g = new R.Group();
    g.add(dome, cut);
    g.rotation.x = 0.45;
    return g;
  }
  function carrot() {
    const pts = [[0, -0.75], [0.04, -0.66], [0.09, -0.4], [0.13, 0], [0.16, 0.45], [0.17, 0.62], [0.12, 0.7], [0, 0.72]].map(([r, y]) => new R.Vector2(r, y));
    const geo = new R.LatheGeometry(pts, 28), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setX(i, p.getX(i) + 0.18 * (y + 0.75) ** 2 * 0.4);
    }
    geo.computeVertexNormals();
    const map = tex(256, 512, (x) => {
      x.fillStyle = "#d4651c";
      x.fillRect(0, 0, 256, 512);
      for (let i = 0; i < 60; i++) {
        const y = rnd() * 512;
        x.strokeStyle = `rgba(140,50,10,${0.2 + rnd() * 0.3})`;
        x.lineWidth = 1 + rnd() * 2;
        x.beginPath();
        x.moveTo(rnd() * 100, y);
        x.lineTo(150 + rnd() * 106, y + rnd() * 4);
        x.stroke();
      }
      for (let i = 0; i < 6; i++) blob(x, rnd() * 256, rnd() * 512, 20 + rnd() * 30, "50,25,10", 0.7);
    });
    const g = new R.Group();
    g.add(new R.Mesh(geo, std(0xffffff, 0.6, 0, { map })));
    const top = new R.Mesh(new R.CylinderGeometry(0.05, 0.07, 0.16, 10), std(0x5a6a2a, 0.8));
    top.position.y = 0.78;
    g.add(top);
    g.rotation.z = Math.PI / 2;
    return g;
  }

  /* ---------- lay the heap out on the floor ---------- */
  const heap = new R.Group();
  const centre = (o: THREE.Object3D) => {
    const b = new R.Box3().setFromObject(o);
    const c = b.getCenter(V(0, 0, 0));
    o.position.x -= c.x;
    o.position.z -= c.z;
    o.position.y -= b.min.y;
    return o;
  };
  const onFloor = (o: THREE.Object3D, x: number, z: number, ry = 0) => {
    o.rotation.y = ry;
    o.updateMatrixWorld(true);
    const b = new R.Box3().setFromObject(o);
    o.position.set(x, o.position.y - b.min.y, z);
    return o;
  };
  const tags: Tagged[] = [];
  const tag = (key: string, o: THREE.Object3D, lift: number) => {
    const a = new R.Object3D();
    a.position.y = lift;
    o.add(a);
    tags.push({ key, anchor: a });
  };

  const main = centre(bunch());
  heap.add(main);
  tag("banana", main, 1.25);
  const parts: [THREE.Object3D, number, number, number, string | null, number][] = [
    [orangeHalf(), -2.2, 1.2, 0.4, "orange", 0.7],
    [tomato(0.9), -2.0, -0.9, 2.1, null, 0],
    [leaf(), 2.1, -0.6, -0.4, "spinach", 0.55],
    [appleCore(), 1.7, 1.2, 0.8, null, 0],
    [carrot(), 0.1, 1.7, 0.2, null, 0],
  ];
  for (const [o, x, z, ry, key, lift] of parts) {
    const h = new R.Group();
    h.add(o);
    onFloor(h, x, z, ry);
    heap.add(h);
    if (key) tag(key, h, lift);
  }
  heap.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });

  const dispose = () => {
    heap.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };
  return { heap, tags, scan, dispose };
}
