"use client";

import { useEffect, useRef } from "react";

/**
 * An empty kitchen bin in 3D, turning slowly with its lid lifting now and then, for the moment
 * before anything has been thrown away today. Purely decorative.
 */
export function Bin3D({ className = "" }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const R = await import("three");
      if (disposed) return;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

      const renderer = new R.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.toneMapping = R.ACESFilmicToneMapping;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = R.PCFSoftShadowMap;
      renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
      el.prepend(renderer.domElement);

      const scene = new R.Scene();
      const camera = new R.PerspectiveCamera(28, 1, 0.1, 100);

      // bright studio light to match the white card
      const env = new R.Scene();
      env.add(new R.Mesh(new R.SphereGeometry(30, 24, 16), new R.MeshBasicMaterial({ color: 0xe9ebf5, side: R.BackSide })));
      for (const [x, y, z, s] of [[0, 12, 4, 3], [-12, 4, 6, 2], [12, 6, 2, 1.5]]) {
        const m = new R.Mesh(new R.PlaneGeometry(10, 8), new R.MeshBasicMaterial({ color: new R.Color(s, s, s), side: R.DoubleSide }));
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        env.add(m);
      }
      const pmrem = new R.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(env, 0.02).texture;

      const key = new R.DirectionalLight(0xffffff, 2.2);
      key.position.set(4, 9, 6);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 30 });
      key.shadow.radius = 8;
      scene.add(key, new R.HemisphereLight(0xffffff, 0xc8ccff, 0.9));

      const disposables: { dispose(): void }[] = [];
      const keep = <X extends { dispose(): void }>(x: X) => (disposables.push(x), x);

      const blue = keep(new R.MeshStandardMaterial({ color: 0x3340ff, roughness: 0.32, metalness: 0.1, side: R.DoubleSide }));
      const inside = keep(new R.MeshStandardMaterial({ color: 0x1b2299, roughness: 0.8, side: R.BackSide }));
      const steel = keep(new R.MeshStandardMaterial({ color: 0xdfe3ee, roughness: 0.25, metalness: 0.8 }));

      const bin = new R.Group();
      // tapered body: wider at the top, like a kitchen pedal bin
      const profile = [new R.Vector2(0, 0), new R.Vector2(0.78, 0), new R.Vector2(0.84, 0.08), new R.Vector2(1, 2.2)];
      const body = new R.Mesh(keep(new R.LatheGeometry(profile, 64)), blue);
      body.castShadow = true;
      const lining = new R.Mesh(keep(new R.LatheGeometry(profile.map((v) => new R.Vector2(v.x * 0.97, v.y + 0.02)), 64)), inside);
      const rim = new R.Mesh(keep(new R.TorusGeometry(1, 0.05, 12, 64)), steel);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 2.2;
      bin.add(body, lining, rim);

      // the lid hinges at the back of the rim
      const hinge = new R.Group();
      hinge.position.set(0, 2.22, -1);
      const lid = new R.Mesh(keep(new R.CylinderGeometry(1.04, 1.04, 0.1, 64)), blue);
      lid.position.set(0, 0.05, 1);
      lid.castShadow = true;
      const knob = new R.Mesh(keep(new R.CapsuleGeometry(0.08, 0.32, 6, 12)), steel);
      knob.rotation.z = Math.PI / 2;
      knob.position.set(0, 0.16, 1.85);
      hinge.add(lid, knob);
      bin.add(hinge);

      // pedal
      const pedal = new R.Mesh(keep(new R.BoxGeometry(0.5, 0.06, 0.3)), steel);
      pedal.position.set(0, 0.12, 0.86);
      bin.add(pedal);
      scene.add(bin);

      const floor = new R.Mesh(keep(new R.PlaneGeometry(20, 20)), keep(new R.ShadowMaterial({ opacity: 0.18 })));
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      scene.add(floor);

      const size = () => {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // fit a sphere around the bin with its lid fully open, so no part is ever cut off
        const r = 2.75, cy = 1.75;
        const v = (camera.fov * Math.PI) / 180;
        const hz = 2 * Math.atan(Math.tan(v / 2) * camera.aspect);
        const d = (r / Math.sin(Math.min(v, hz) / 2)) * 1.04;
        const tilt = 0.38;
        camera.position.set(0, cy + d * Math.sin(tilt), d * Math.cos(tilt));
        camera.lookAt(0, cy, 0);
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(size);
      ro.observe(el);
      size();

      let visible = true;
      const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
      io.observe(el);

      const clock = new R.Clock();
      const frame = () => {
        const t = clock.getElapsedTime();
        bin.rotation.y = reduce ? -0.5 : -0.5 + Math.sin(t * 0.35) * 0.6;
        // every 4 s the lid lifts, waits for a throw, and closes again
        const k = (t % 4) / 4;
        const open = reduce ? 0.35 : k < 0.2 ? k / 0.2 : k < 0.55 ? 1 : k < 0.75 ? 1 - (k - 0.55) / 0.2 : 0;
        const ease = open * open * (3 - 2 * open);
        hinge.rotation.x = -ease * 1.05;
        pedal.position.y = 0.12 - ease * 0.05;
        renderer.render(scene, camera);
      };

      if (reduce) {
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
        disposables.forEach((d) => d.dispose());
        pmrem.dispose();
        (scene.environment as { dispose(): void } | null)?.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return <div ref={host} aria-hidden className={`relative overflow-hidden ${className}`} />;
}
