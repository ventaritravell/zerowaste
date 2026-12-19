"use client";

import { useEffect, useRef, useState } from "react";
import type * as T from "three";

/** What the scanner "says" about each piece of food in the heap. */
const SAYS: Record<string, { name: string; state: string; conf: number }> = {
  banana: { name: "bananas", state: "overripe", conf: 0.96 },
  orange: { name: "orange", state: "mould", conf: 0.87 },
  spinach: { name: "spinach", state: "wilted", conf: 0.89 },
};

const labelText = (key: string, kg: number | undefined) => {
  const s = SAYS[key];
  return kg && kg > 0.05 ? `${s.name} · ${s.state} · ${kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(1)} kg`} this week` : `${s.name} · ${s.state} · ${s.conf.toFixed(2)}`;
};

/** One tag that types itself in, the way the scanner "reads" the food. */
function TypedTag({ text, main, delay }: { text: string; main: boolean; delay: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t = setTimeout(() => setN(text.length), 0);
      return () => clearTimeout(t);
    }
    let i = 0;
    let iv: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      iv = setInterval(() => {
        i += 1;
        setN(i);
        if (i >= text.length) clearInterval(iv);
      }, 28);
    }, delay);
    return () => {
      clearTimeout(start);
      clearInterval(iv);
    };
  }, [text, delay]);
  return (
    <span
      className={`block whitespace-nowrap rounded-[5px] px-2 py-1 font-mono text-[11px] sm:text-xs ${main ? "bg-white/95 text-ink" : "bg-lime text-white"}`}
      aria-hidden
    >
      {text.slice(0, n)}
      {n < text.length && <span className="opacity-60">▍</span>}
    </span>
  );
}

/**
 * The 3D waste heap from the presentation, turning slowly under a scanner, with tags that type in
 * what the camera sees. Weights come from this week's bin. "Scan now" opens the bin camera.
 */
export function FoodScan({ kgByFood, className = "" }: { kgByFood: Record<string, number>; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const tagEls = useRef<Record<string, HTMLDivElement | null>>({});
  const [keys, setKeys] = useState<string[]>([]);
  // one tag at a time, so the food underneath stays visible
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (keys.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const iv = setInterval(() => setTurn((n) => n + 1), 3200);
    return () => clearInterval(iv);
  }, [keys.length]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const [R, { buildHeap }] = await Promise.all([import("three"), import("./foodScene")]);
      if (disposed) return;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

      const renderer = new R.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.toneMapping = R.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.35;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = R.PCFSoftShadowMap;
      renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
      el.prepend(renderer.domElement);

      const scene = new R.Scene();
      const camera = new R.PerspectiveCamera(30, 1, 0.1, 100);

      // soft studio light, as on the presentation page
      const env = new R.Scene();
      env.add(new R.Mesh(new R.SphereGeometry(30, 24, 16), new R.MeshBasicMaterial({ color: 0x15161b, side: R.BackSide })));
      for (const [x, y, z, w, h, s] of [[0, 12, 2, 16, 6, 2.6], [-12, 4, 6, 5, 10, 2.2], [12, 5, 2, 4, 10, 1.4]]) {
        const m = new R.Mesh(new R.PlaneGeometry(w, h), new R.MeshBasicMaterial({ color: new R.Color(s, s, s * 1.04), side: R.DoubleSide }));
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        env.add(m);
      }
      const pmrem = new R.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(env, 0.02).texture;

      const key = new R.DirectionalLight(0xfff3e2, 3.2);
      key.position.set(4, 9, 5);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 30 });
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.03;
      key.shadow.radius = 6;
      scene.add(key);
      const rim = new R.DirectionalLight(0x8f97ff, 1.6);
      rim.position.set(-5, 5, -9);
      scene.add(rim, new R.HemisphereLight(0xdfe4ff, 0x2a2018, 0.6));

      const { heap, tags, scan, dispose } = buildHeap(R);
      scene.add(heap);
      const floor = new R.Mesh(new R.PlaneGeometry(30, 30), new R.ShadowMaterial({ opacity: 0.45 }));
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      scene.add(floor);

      const box = new R.Box3().setFromObject(heap);
      const top = box.max.y;
      setKeys(tags.map((t) => t.key));

      const size = () => {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        const d = 10 * Math.max(1, 1.5 / camera.aspect);
        camera.position.set(0, d * 0.42, d);
        camera.lookAt(0, 0.6, 0);
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(size);
      ro.observe(el);
      size();

      let visible = true;
      const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
      io.observe(el);

      const p = new R.Vector3();
      const place = () => {
        const w = el.clientWidth, h = el.clientHeight;
        const pad = 6, gap = 4;
        // project each tag, then keep it fully inside the panel and off the others
        const boxes: { node: HTMLDivElement; x: number; y: number; bw: number; bh: number; front: boolean }[] = [];
        for (const t of tags) {
          const node = tagEls.current[t.key];
          if (!node) continue;
          t.anchor.getWorldPosition(p);
          p.project(camera);
          const bw = node.offsetWidth, bh = node.offsetHeight;
          const cx = ((p.x + 1) / 2) * w, by = ((1 - p.y) / 2) * h;
          const x = Math.min(Math.max(cx - bw / 2, pad), Math.max(pad, w - pad - bw));
          const y = Math.min(Math.max(by - bh, pad), Math.max(pad, h - pad - bh));
          boxes.push({ node, x, y, bw, bh, front: p.z < 1 });
        }
        boxes.sort((a, b) => a.y - b.y);
        boxes.forEach((b, i) => {
          for (let j = 0; j < i; j++) {
            const o = boxes[j];
            const across = b.x < o.x + o.bw + gap && o.x < b.x + b.bw + gap;
            if (across && b.y < o.y + o.bh + gap) b.y = o.y + o.bh + gap;
          }
          b.y = Math.min(b.y, Math.max(pad, h - pad - b.bh));
          b.node.style.transform = `translate(${b.x}px, ${b.y}px)`;
          b.node.style.opacity = b.front ? "1" : "0";
        });
      };

      const clock = new R.Clock();
      const frame = () => {
        const t = clock.getElapsedTime();
        heap.rotation.y = reduce ? 0.35 : 0.35 + t * 0.12;
        // the scan band sweeps from above the heap to the floor every 3.2 s
        const k = (t % 3.2) / 3.2;
        scan.uScanY.value = reduce ? -99 : lerp(top + 0.3, -0.2, k);
        renderer.render(scene, camera);
        place();
      };
      const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
      if (reduce) {
        // one still frame, redrawn only when the panel changes size
        frame();
        ro.disconnect();
        new ResizeObserver(() => {
          size();
          frame();
        }).observe(el);
      } else {
        renderer.setAnimationLoop(() => {
          if (visible && !document.hidden) frame();
        });
      }

      cleanup = () => {
        renderer.setAnimationLoop(null);
        ro.disconnect();
        io.disconnect();
        dispose();
        pmrem.dispose();
        (scene.environment as T.Texture | null)?.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return (
    <div ref={host} className={`overflow-hidden ${className || "relative"}`}>
      <p className="sr-only">
        A turning heap of binned food under the bin camera&apos;s scanner:{" "}
        {Object.keys(SAYS)
          .map((k) => labelText(k, kgByFood[k]))
          .join("; ")}
        .
      </p>
      <div className="pointer-events-none absolute inset-0">
        {keys.map((k, i) =>
          i === turn % keys.length ? (
            <div
              key={`${k}-${turn}`}
              ref={(n) => {
                tagEls.current[k] = n;
              }}
              className="absolute top-0 left-0 opacity-0 transition-opacity duration-300"
            >
              <TypedTag text={labelText(k, kgByFood[k])} main={false} delay={turn === 0 ? 500 : 150} />
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}
