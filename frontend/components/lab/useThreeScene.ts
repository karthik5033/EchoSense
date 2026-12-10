"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

export interface ThreeCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  /** callbacks run every frame with elapsed seconds */
  frame: Set<(t: number, dt: number) => void>;
}

/**
 * One WebGL scene per container: renderer, camera, orbit controls, lights, resize handling.
 * Rendering pauses while the canvas is off screen so several 3D panels on one page stay cheap.
 */
export function useThreeScene(
  container: RefObject<HTMLDivElement | null>,
  opts: { camera: [number, number, number]; target?: [number, number, number]; fov?: number; autoRotate?: boolean },
) {
  const ctx = useRef<ThreeCtx | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(opts.fov ?? 45, el.clientWidth / Math.max(1, el.clientHeight), 0.1, 2000);
    camera.position.set(...opts.camera);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = !!opts.autoRotate;
    controls.autoRotateSpeed = 0.6;
    if (opts.target) controls.target.set(...opts.target);
    controls.update();

    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(20, 40, 25);
    scene.add(sun);

    const frame = new Set<(t: number, dt: number) => void>();
    ctx.current = { scene, camera, renderer, controls, frame };
    setReady(true);

    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(el);
    const ro = new ResizeObserver(() => {
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    });
    ro.observe(el);

    const clock = new THREE.Clock();
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const dt = clock.getDelta();
      if (!visible) return;
      const t = clock.elapsedTime;
      frame.forEach((f) => f(t, dt));
      controls.update();
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
      setReady(false);
    };
    // the scene is created once per mount; option changes do not rebuild it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { ctx, ready };
}

/** Canvas-texture sprite for axis labels and callouts. */
export function makeLabel(text: string, color = "#e2e8f0", size = 1) {
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d")!;
  const font = "600 44px ui-sans-serif, system-ui, sans-serif";
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 24;
  canvas.width = w;
  canvas.height = 64;
  g.font = font;
  g.fillStyle = "rgba(15,23,42,0.72)";
  g.beginPath();
  g.roundRect(0, 0, w, 64, 14);
  g.fill();
  g.fillStyle = color;
  g.textBaseline = "middle";
  g.fillText(text, 12, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set((w / 64) * size, size, 1);
  sprite.renderOrder = 10;
  return sprite;
}

/** Perceptual blue -> teal -> yellow -> red ramp for heat colouring (t in 0..1). */
export function heat(t: number, out = new THREE.Color()) {
  const x = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  const stops: [number, number, number][] = [[0.12, 0.23, 0.55], [0.08, 0.62, 0.66], [0.98, 0.8, 0.18], [0.93, 0.27, 0.18]];
  const s = x * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(s));
  const f = s - i;
  return out.setRGB(
    stops[i][0] + (stops[i + 1][0] - stops[i][0]) * f,
    stops[i][1] + (stops[i + 1][1] - stops[i][1]) * f,
    stops[i][2] + (stops[i + 1][2] - stops[i][2]) * f,
  );
}
