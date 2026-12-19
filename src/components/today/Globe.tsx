"use client";

import { useEffect, useRef } from "react";
import type * as T from "three";

/** Where the kitchen is, plus a few faint "kitchens like yours" around the world. [lat, lon] */
const CITY: Record<string, [number, number]> = {
  valencia: [39.47, -0.38],
  madrid: [40.42, -3.7],
  barcelona: [41.39, 2.17],
};
const OTHERS: [number, number][] = [
  [51.5, -0.12], [48.86, 2.35], [52.52, 13.4], [40.71, -74], [34.05, -118.24], [-23.55, -46.63],
  [35.68, 139.69], [19.43, -99.13], [-33.87, 151.21], [28.61, 77.2], [1.35, 103.82], [-1.29, 36.82],
];

const DOTS = 14000; // sample points over the whole sphere; only the ones on land are drawn
const R = 1;

/** lat/lon in degrees → point on the sphere (same orientation the land mask is drawn in). */
function toXYZ(lat: number, lon: number, r = R): [number, number, number] {
  const phi = ((90 - lat) * Math.PI) / 180;
  const th = ((lon + 180) * Math.PI) / 180;
  return [-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th)];
}

/** Draws the continents (world-atlas, 110m) flat onto a canvas we can look up "is this land?" in. */
async function landMask(): Promise<(lat: number, lon: number) => boolean> {
  const [{ feature }, topo] = await Promise.all([import("topojson-client"), import("world-atlas/land-110m.json")]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = (topo as any).default ?? topo;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const land = feature(t, t.objects.land) as any;
  const W = 720, H = 360;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.fillStyle = "#fff";
  const polys: number[][][][] = [];
  for (const f of land.features ?? [land]) {
    const g = f.geometry ?? f;
    if (g.type === "Polygon") polys.push(g.coordinates);
    if (g.type === "MultiPolygon") polys.push(...g.coordinates);
  }
  for (const poly of polys) {
    x.beginPath();
    for (const ring of poly) {
      ring.forEach(([lon, lat], i) => {
        const px = ((lon + 180) / 360) * W, py = ((90 - lat) / 180) * H;
        if (i === 0) x.moveTo(px, py);
        else x.lineTo(px, py);
      });
      x.closePath();
    }
    x.fill("evenodd");
  }
  const px = x.getImageData(0, 0, W, H).data;
  return (lat, lon) => {
    const i = Math.min(H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * H))) * W + Math.min(W - 1, Math.max(0, Math.floor(((lon + 180) / 360) * W)));
    return px[i * 4] > 128;
  };
}

/**
 * A dotted Earth that turns slowly on a dark panel. Drag to spin it. It pauses when it's off screen or
 * the tab is hidden, and stays still for people who ask for reduced motion.
 */
export function Globe({ city, className = "" }: { city: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const [THREE, isLand] = await Promise.all([import("three"), landMask()]);
      if (disposed) return;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab";
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
      camera.position.set(0, 0, 4.4);

      const earth = new THREE.Group();
      earth.rotation.x = 0.38; // tip the north towards us a little
      scene.add(earth);

      // dark ocean ball, so the dots on the far side are hidden
      earth.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.995, 64, 48), new THREE.MeshBasicMaterial({ color: 0x151822 })));

      // land dots: little discs facing outwards, on a Fibonacci sphere so they're evenly spaced
      const golden = Math.PI * (3 - Math.sqrt(5));
      const pts: T.Vector3[] = [];
      for (let i = 0; i < DOTS; i++) {
        const y = 1 - (i / (DOTS - 1)) * 2, rr = Math.sqrt(1 - y * y), th = golden * i;
        const px = Math.cos(th) * rr, pz = Math.sin(th) * rr;
        const lat = (Math.asin(y) * 180) / Math.PI;
        const lon = (Math.atan2(pz, -px) * 180) / Math.PI - 180;
        // Antarctica is left out: at this scale its outline draws as a stray ring of dots
        if (lat > -60 && isLand(lat, lon < -180 ? lon + 360 : lon)) pts.push(new THREE.Vector3(px, y, pz));
      }
      const disc = new THREE.CircleGeometry(0.0085, 6);
      const dots = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: 0x8f97ff, transparent: true, opacity: 0.9 }), pts.length);
      const m = new THREE.Object3D();
      pts.forEach((p, i) => {
        m.position.copy(p).multiplyScalar(R * 1.002);
        m.lookAt(p.clone().multiplyScalar(2));
        m.updateMatrix();
        dots.setMatrixAt(i, m.matrix);
      });
      earth.add(dots);

      // soft blue halo around the edge
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(R * 1.12, 64, 48),
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          vertexShader: "varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
          fragmentShader: "varying vec3 vN; void main(){ float k = pow(0.68 - dot(vN, vec3(0.0,0.0,1.0)), 3.0); gl_FragColor = vec4(0.2,0.25,1.0,1.0) * k * 0.55; }",
        }),
      );
      scene.add(halo);

      // pins: this kitchen (coral, pulsing) and kitchens like it (faint lilac)
      const pinGeo = new THREE.SphereGeometry(0.018, 12, 8);
      const faint = new THREE.MeshBasicMaterial({ color: 0xc7cbff });
      for (const [la, lo] of OTHERS) {
        const s = new THREE.Mesh(pinGeo, faint);
        s.position.set(...toXYZ(la, lo, R * 1.01));
        earth.add(s);
      }
      const [hla, hlo] = CITY[city.toLowerCase()] ?? CITY.valencia;
      const home = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff5a3c }));
      home.position.set(...toXYZ(hla, hlo, R * 1.012));
      earth.add(home);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.04, 0.052, 32), new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, side: THREE.DoubleSide }));
      ring.position.copy(home.position);
      ring.lookAt(home.position.clone().multiplyScalar(2));
      earth.add(ring);

      // start with the kitchen facing us
      earth.rotation.y = -((hlo + 90) * Math.PI) / 180;

      // drag to spin
      let drag: { x: number; y: number; ry: number; rx: number } | null = null;
      let spinV = 0.0016;
      const down = (e: PointerEvent) => {
        drag = { x: e.clientX, y: e.clientY, ry: earth.rotation.y, rx: earth.rotation.x };
        renderer.domElement.setPointerCapture(e.pointerId);
        renderer.domElement.style.cursor = "grabbing";
      };
      const move = (e: PointerEvent) => {
        if (!drag) return;
        earth.rotation.y = drag.ry + (e.clientX - drag.x) * 0.008;
        earth.rotation.x = Math.max(-0.6, Math.min(0.9, drag.rx + (e.clientY - drag.y) * 0.004));
        if (reduce) renderer.render(scene, camera);
      };
      const up = () => {
        drag = null;
        renderer.domElement.style.cursor = "grab";
      };
      renderer.domElement.addEventListener("pointerdown", down);
      renderer.domElement.addEventListener("pointermove", move);
      renderer.domElement.addEventListener("pointerup", up);
      renderer.domElement.addEventListener("pointercancel", up);

      const size = () => {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // keep the whole ball in view whatever the panel's shape
        camera.position.z = 4.4 * Math.max(1, 1.1 / camera.aspect);
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
      };
      const ro = new ResizeObserver(size);
      ro.observe(el);
      size();

      let visible = true;
      const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
      io.observe(el);

      const clock = new THREE.Clock();
      renderer.setAnimationLoop(() => {
        if (reduce || !visible || document.hidden) return;
        const t = clock.getElapsedTime();
        if (!drag) earth.rotation.y += spinV;
        spinV = 0.0016;
        const k = (t % 1.8) / 1.8;
        ring.scale.setScalar(1 + k * 1.8);
        (ring.material as T.MeshBasicMaterial).opacity = 1 - k;
        renderer.render(scene, camera);
      });

      cleanup = () => {
        renderer.setAnimationLoop(null);
        ro.disconnect();
        io.disconnect();
        scene.traverse((o) => {
          const mesh = o as T.Mesh;
          mesh.geometry?.dispose();
          const mat = mesh.material as T.Material | T.Material[] | undefined;
          if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
          else mat?.dispose();
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [city]);

  return <div ref={host} aria-hidden className={className} />;
}
