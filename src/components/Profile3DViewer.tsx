import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Grid3X3,
  Layers,
  RotateCcw,
  RotateCw,
  Scan,
} from 'lucide-react';
import type { CanonicalGeometryResult, MaterialSku, ProfileSpec } from '../domain/types';

type CameraPreset = 'isometric' | 'section' | 'side' | 'top';

interface Profile3DViewerProps {
  spec: ProfileSpec;
  geo: CanonicalGeometryResult;
  material?: MaterialSku;
  xrayDefault?: boolean;
  autoRotateDefault?: boolean;
}

const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createBrushedMetalRoughnessTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const lum = 128 + Math.floor(Math.sin(y * 1.7) * 18 + (Math.random() - 0.5) * 24);
    ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 6);
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  return tex;
}

function createRadialContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.12)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFaceBadgeTexture(
  title: string,
  isProtected: boolean,
  accentHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = isProtected ? 116 : 92;
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const r = 24;

  ctx.clearRect(0, 0, w, h);
  ctx.beginPath();
  ctx.moveTo(r, 4);
  ctx.lineTo(w - r, 4);
  ctx.quadraticCurveTo(w - 4, 4, w - 4, r);
  ctx.lineTo(w - 4, h - r);
  ctx.quadraticCurveTo(w - 4, h - 4, w - r, h - 4);
  ctx.lineTo(r, h - 4);
  ctx.quadraticCurveTo(4, h - 4, 4, h - r);
  ctx.lineTo(4, r);
  ctx.quadraticCurveTo(4, 4, r, 4);
  ctx.closePath();

  ctx.fillStyle = isProtected ? accentHex : 'rgba(255, 255, 255, 0.94)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isProtected ? '#FFFFFF' : accentHex;
  ctx.font = 'bold 40px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText(title, w / 2, isProtected ? h * 0.36 : h * 0.52);

  if (isProtected) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.font = 'bold 24px "Public Sans", system-ui, sans-serif';
    ctx.fillText('PROTEGIDA ✓', w / 2, h * 0.72);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const Profile3DViewer: React.FC<Profile3DViewerProps> = ({
  spec,
  geo,
  material,
  xrayDefault = false,
  autoRotateDefault = false,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [isSoftwareGlMode, setIsSoftwareGlMode] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [xrayMode, setXrayMode] = useState(xrayDefault);
  const [autoRotate, setAutoRotate] = useState(autoRotateDefault);
  const [showDieCradle, setShowDieCradle] = useState(true);
  const [activePreset, setActivePreset] = useState<CameraPreset>('isometric');

  useEffect(() => {
    setXrayMode(xrayDefault);
  }, [xrayDefault]);

  useEffect(() => {
    setAutoRotate(autoRotateDefault);
  }, [autoRotateDefault]);

  const sceneRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    profileGroup: THREE.Group;
    requestRender: () => void;
    transitionTo: (preset: CameraPreset) => void;
    setAutoRotate: (enabled: boolean) => void;
    roughnessMap: THREE.CanvasTexture;
    contactShadowTex: THREE.CanvasTexture;
  } | null>(null);

  const autoRotateRef = useRef(autoRotateDefault);
  useEffect(() => {
    autoRotateRef.current = autoRotate;
    sceneRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  const profileSpanRef = useRef(2.2);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    setIsSoftwareGlMode(isSoftwareGl);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL no disponible en este dispositivo. Usá la vista 2D o el desarrollo plano.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(container.clientWidth, 280);
    const height = Math.max(container.clientHeight, 260);
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Contexto WebGL pausado por el navegador. Recargá la pestaña 3D o continuá en 2D.');
    };
    const onContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F1F5F9');
    scene.fog = new THREE.Fog('#F1F5F9', 9, 24);

    // Studio environment reflection for metallic sheet steel
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.05, 80);
    camera.position.set(2.3, 1.65, 2.75);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.4;
    controls.maxDistance = 16;
    controls.autoRotateSpeed = 0.65;
    controls.autoRotate = !isSoftwareGl && !prefersReducedMotion && autoRotateRef.current;

    // 3-Point Warm Key / Cool Fill Studio Lighting Rig
    const hemi = new THREE.HemisphereLight('#E0F2FE', '#CBD5E1', 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#FFF7ED', 1.45);
    keyLight.position.set(4, 6, 4);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#DBEAFE', 0.72);
    rimLight.position.set(-4, 3, -4);
    scene.add(rimLight);

    // Grounded floor grid + shadow receiver
    const grid = new THREE.GridHelper(10, 20, '#94A3B8', '#CBD5E1');
    grid.position.y = -0.01;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.42;
    scene.add(grid);

    const shadowPlaneGeo = new THREE.PlaneGeometry(10, 10);
    const shadowPlaneMat = new THREE.ShadowMaterial({ opacity: 0.14 });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    const profileGroup = new THREE.Group();
    scene.add(profileGroup);

    const roughnessMap = createBrushedMetalRoughnessTexture(
      renderer.capabilities.getMaxAnisotropy()
    );
    const contactShadowTex = createRadialContactShadowTexture();

    // Coalesced On-Demand Rendering + Frame-Rate Independent Camera Damping & Subtle Auto-Rotate
    let frameId = 0;
    let resumeRotateTimerId: number | null = null;
    let renderBusy = false;
    let renderDirty = false;
    let animatingCamera = false;
    let userDragging = false;
    let autoRotateEnabled = autoRotateRef.current;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.1, (now - lastTime) / 1000);
        lastTime = now;

        if (animatingCamera) {
          const alpha = 1 - Math.exp(-8 * dt);
          camera.position.lerp(_targetPos, alpha);
          controls.target.lerp(_targetLook, alpha);
          if (
            camera.position.distanceTo(_targetPos) < 0.015 &&
            controls.target.distanceTo(_targetLook) < 0.015
          ) {
            camera.position.copy(_targetPos);
            controls.target.copy(_targetLook);
            animatingCamera = false;
          } else {
            renderDirty = true;
          }
        }

        const shouldSpin =
          !isSoftwareGl &&
          !prefersReducedMotion &&
          autoRotateEnabled &&
          !userDragging &&
          !animatingCamera;
        controls.autoRotate = shouldSpin;
        if (shouldSpin) {
          renderDirty = true;
        }

        controls.update(dt);
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlsChange = () => requestRender();
    const onControlsStart = () => {
      animatingCamera = false;
      userDragging = true;
      controls.autoRotate = false;
      if (resumeRotateTimerId !== null) {
        window.clearTimeout(resumeRotateTimerId);
        resumeRotateTimerId = null;
      }
    };
    const onControlsEnd = () => {
      userDragging = false;
      if (autoRotateEnabled && !isSoftwareGl && !prefersReducedMotion) {
        if (resumeRotateTimerId !== null) {
          window.clearTimeout(resumeRotateTimerId);
        }
        resumeRotateTimerId = window.setTimeout(() => {
          resumeRotateTimerId = null;
          if (autoRotateEnabled && !userDragging) {
            controls.autoRotate = true;
            requestRender();
          }
        }, 1600);
      }
    };
    controls.addEventListener('change', onControlsChange);
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('end', onControlsEnd);

    const setAutoRotateControl = (enabled: boolean) => {
      autoRotateEnabled = enabled;
      if (resumeRotateTimerId !== null) {
        window.clearTimeout(resumeRotateTimerId);
        resumeRotateTimerId = null;
      }
      controls.autoRotate =
        !isSoftwareGl && !prefersReducedMotion && enabled && !userDragging;
      if (enabled && !isSoftwareGl && !prefersReducedMotion) {
        lastTime = performance.now();
        requestRender();
      }
    };

    const transitionTo = (preset: CameraPreset) => {
      const d = Math.max(1.4, profileSpanRef.current * 1.45);
      _targetLook.set(0, 0.25, 0);
      if (preset === 'isometric') _targetPos.set(d * 0.85, d * 0.65, d * 0.95);
      else if (preset === 'section') _targetPos.set(0, 0.35, d * 1.25);
      else if (preset === 'side') _targetPos.set(d * 1.35, 0.35, 0.01);
      else _targetPos.set(0.01, d * 1.4, 0.01);
      animatingCamera = true;
      requestRender();
    };

    const resizeObserver = new ResizeObserver(() => {
      if (!mountRef.current) return;
      const w = Math.max(mountRef.current.clientWidth, 240);
      const h = Math.max(mountRef.current.clientHeight, 240);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    sceneRef.current = {
      scene,
      camera,
      renderer,
      controls,
      profileGroup,
      requestRender,
      transitionTo,
      setAutoRotate: setAutoRotateControl,
      roughnessMap,
      contactShadowTex,
    };

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (resumeRotateTimerId !== null) {
        window.clearTimeout(resumeRotateTimerId);
      }
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlsChange);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      envTex.dispose();
      roughnessMap.dispose();
      contactShadowTex.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      profileGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => {
            (m as THREE.SpriteMaterial).map?.dispose?.();
            m.dispose();
          });
        } else if (mat) {
          (mat as THREE.SpriteMaterial).map?.dispose?.();
          mat.dispose();
        }
      });
      renderer.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Rebuild composite 3D press-brake scene whenever profile, material, cradle, or wireframe changes
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    const { profileGroup, requestRender, roughnessMap, contactShadowTex } = ctx;

    while (profileGroup.children.length > 0) {
      const child = profileGroup.children[0];
      profileGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => {
            (m as THREE.SpriteMaterial).map?.dispose?.();
            m.dispose();
          });
        } else if (mat) {
          (mat as THREE.SpriteMaterial).map?.dispose?.();
          mat.dispose();
        }
      });
    }

    if (!geo.valid || geo.closedOutline.length < 3) {
      requestRender();
      return;
    }

    const mmToWorld = 0.004;
    const visualLengthWorld = Math.min(4.2, Math.max(0.6, spec.lengthMm * 0.0012));

    // Part 1: Primary Extruded Sheet-Metal Profile
    const shape = new THREE.Shape();
    geo.closedOutline.forEach((pt, idx) => {
      const wx = pt.x * mmToWorld;
      const wy = pt.y * mmToWorld;
      if (idx === 0) shape.moveTo(wx, wy);
      else shape.lineTo(wx, wy);
    });
    shape.closePath();

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: visualLengthWorld,
      bevelEnabled: false,
      curveSegments: 12,
      steps: 1,
    });
    extrudeGeo.computeBoundingBox();

    const bbox = extrudeGeo.boundingBox!;
    const cx = (bbox.min.x + bbox.max.x) / 2;
    const minY = bbox.min.y;
    const cz = (bbox.min.z + bbox.max.z) / 2;
    const spanX = Math.max(0.25, bbox.max.x - bbox.min.x);
    const effectiveCradle = showDieCradle && !xrayMode;
    const dieHeight = effectiveCradle ? 0.075 : 0;
    const profileBaseOffsetY = dieHeight + (xrayMode ? 0.06 : 0.002);

    // Grounded pivot: profile sits flush on the calibrated V-die cradle (or floats slightly in X-Ray planning mode)
    extrudeGeo.translate(-cx, -minY + profileBaseOffsetY, -cz);
    extrudeGeo.computeVertexNormals();

    const bodyMat = xrayMode
      ? new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#E0F2FE'),
          metalness: 0.08,
          roughness: 0.07,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          ior: 1.48,
          reflectivity: 0.96,
          envMapIntensity: 1.75,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          wireframe,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(material?.colorHex || '#B8C4CE'),
          metalness: material?.metalness ?? 0.82,
          roughness: material?.roughness ?? 0.34,
          roughnessMap,
          clearcoat: material?.family === 'prepintado' ? 0.35 : 0.08,
          wireframe,
          side: THREE.DoubleSide,
        });

    const bodyMesh = new THREE.Mesh(extrudeGeo, bodyMat);
    bodyMesh.castShadow = !xrayMode;
    bodyMesh.receiveShadow = !xrayMode;
    profileGroup.add(bodyMesh);

    // Part 2: Crisp Technical Edge Lines along Bend Creases (refracted specular glass edges in Liquid Glass mode)
    const edgeGeo = new THREE.EdgesGeometry(extrudeGeo, xrayMode ? 12 : 20);
    const edgeMat = new THREE.LineBasicMaterial({
      color: xrayMode ? '#0284C7' : '#1E293B',
      transparent: true,
      opacity: xrayMode ? 0.78 : 0.45,
      depthTest: !xrayMode,
    });
    profileGroup.add(new THREE.LineSegments(edgeGeo, edgeMat));

    // Part 3: Unmistakable Cara A (Blue) & Cara B (Orange) Face Rails + Protective Film Sheen
    const halfZ = visualLengthWorld / 2;
    const isAProtected = spec.visibleFace === 'A';
    const faceAColor = '#1D4ED8';
    const faceBColor = '#EA580C';

    const buildFaceRail = (
      pts2d: { x: number; y: number }[],
      zCoord: number,
      colorHex: string,
      opacity: number
    ) => {
      const pts3 = pts2d.map(
        (p) =>
          new THREE.Vector3(
            p.x * mmToWorld - cx,
            p.y * mmToWorld - minY + profileBaseOffsetY + 0.0025,
            zCoord
          )
      );
      if (pts3.length >= 2) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts3);
        const lineMat = new THREE.LineBasicMaterial({
          color: colorHex,
          transparent: opacity < 1,
          opacity,
        });
        profileGroup.add(new THREE.Line(lineGeo, lineMat));
      }
    };

    // Highlight both front & rear profile rims so Cara A and Cara B are always color-coded
    buildFaceRail(geo.faceA, halfZ + 0.003, faceAColor, isAProtected ? 1 : 0.72);
    buildFaceRail(geo.faceA, -halfZ - 0.003, faceAColor, isAProtected ? 1 : 0.72);
    buildFaceRail(geo.faceB, halfZ + 0.003, faceBColor, !isAProtected ? 1 : 0.72);
    buildFaceRail(geo.faceB, -halfZ - 0.003, faceBColor, !isAProtected ? 1 : 0.72);

    // Translucent protective-film surface strip along the entire Z depth of the protected face
    const protectedPts = isAProtected ? geo.faceA : geo.faceB;
    const outwardSign = isAProtected ? 1 : -1;
    if (protectedPts.length >= 2 && !wireframe) {
      const positions: number[] = [];
      for (let i = 0; i < protectedPts.length - 1; i++) {
        const p0 = protectedPts[i];
        const p1 = protectedPts[i + 1];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const segLen = Math.hypot(dx, dy);
        if (segLen < 1e-5) continue;
        const nx = (-dy / segLen) * outwardSign * 0.0024;
        const ny = (dx / segLen) * outwardSign * 0.0024;

        const x0 = p0.x * mmToWorld - cx + nx;
        const y0 = p0.y * mmToWorld - minY + profileBaseOffsetY + ny;
        const x1 = p1.x * mmToWorld - cx + nx;
        const y1 = p1.y * mmToWorld - minY + profileBaseOffsetY + ny;

        positions.push(
          x0, y0, -halfZ,
          x1, y1, -halfZ,
          x1, y1, halfZ,
          x0, y0, -halfZ,
          x1, y1, halfZ,
          x0, y0, halfZ
        );
      }
      if (positions.length > 0) {
        const filmGeo = new THREE.BufferGeometry();
        filmGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        filmGeo.computeVertexNormals();
        const filmMat = new THREE.MeshBasicMaterial({
          color: isAProtected ? faceAColor : faceBColor,
          transparent: true,
          opacity: xrayMode ? 0.34 : 0.22,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        });
        profileGroup.add(new THREE.Mesh(filmGeo, filmMat));
      }
    }

    // Part 4: Floating 3D Pointer Sprites ("CARA A" & "CARA B") anchored on the longest leg
    if (geo.segments.length > 0) {
      const refSeg = geo.segments.reduce(
        (best, s) => (s.tangentLengthMm > best.tangentLengthMm ? s : best),
        geo.segments[0]
      );
      const rad = (refSeg.headingDeg * Math.PI) / 180;
      const leftX = -Math.sin(rad);
      const leftY = Math.cos(rad);
      const halfTWorld = (spec.thicknessMm * mmToWorld) / 2;
      const pointerStem = Math.max(0.11, spanX * 0.14);

      const addFaceTag = (
        label: string,
        uAlong: number,
        zPos: number,
        sideSign: number,
        accentHex: string,
        isProtected: boolean
      ) => {
        const segX = refSeg.startPoint.x + (refSeg.endPoint.x - refSeg.startPoint.x) * uAlong;
        const segY = refSeg.startPoint.y + (refSeg.endPoint.y - refSeg.startPoint.y) * uAlong;
        const surfX = segX * mmToWorld - cx + leftX * sideSign * halfTWorld;
        const surfY =
          segY * mmToWorld - minY + profileBaseOffsetY + leftY * sideSign * halfTWorld;
        const tipX = surfX + leftX * sideSign * pointerStem;
        const tipY = surfY + leftY * sideSign * pointerStem;

        const stemGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(surfX, surfY, zPos),
          new THREE.Vector3(tipX, tipY, zPos),
        ]);
        const stemMat = new THREE.LineBasicMaterial({ color: accentHex });
        profileGroup.add(new THREE.Line(stemGeo, stemMat));

        const tex = createFaceBadgeTexture(label, isProtected, accentHex);
        const spriteMat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: false,
        });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.position.set(tipX, tipY, zPos);
        const spriteW = Math.max(0.24, Math.min(0.42, spanX * 0.42));
        const spriteH = spriteW * (isProtected ? 116 / 320 : 92 / 320);
        sprite.scale.set(spriteW, spriteH, 1);
        sprite.renderOrder = 10;
        profileGroup.add(sprite);
      };

      addFaceTag('CARA A', 0.35, halfZ * 0.22, 1, faceAColor, isAProtected);
      addFaceTag('CARA B', 0.65, -halfZ * 0.22, -1, faceBColor, !isAProtected);
    }

    // Part 5-8: Calibrated Press-Brake Lower Tool-Steel V-Die Cradle & End-Stop Braces
    if (effectiveCradle) {
      const cradleWidth = Math.max(0.32, spanX * 0.72);
      const cradleMat = new THREE.MeshStandardMaterial({
        color: '#334155',
        metalness: 0.72,
        roughness: 0.68, // Matte darkened tool steel vs glossy/brushed sheet metal
      });
      const shoulderMat = new THREE.MeshStandardMaterial({
        color: '#64748B',
        metalness: 0.88,
        roughness: 0.26, // Ground chrome support rails for distinct material contrast
      });

      const baseGeo = new THREE.BoxGeometry(cradleWidth, 0.048, visualLengthWorld + 0.08);
      const baseMesh = new THREE.Mesh(baseGeo, cradleMat);
      baseMesh.position.set(0, 0.024, 0);
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      profileGroup.add(baseMesh);

      const railOffsetX = Math.max(0.08, cradleWidth * 0.34);
      const railGeo = new THREE.BoxGeometry(0.036, 0.027, visualLengthWorld + 0.08);

      const leftRail = new THREE.Mesh(railGeo, shoulderMat);
      leftRail.position.set(-railOffsetX, 0.048 + 0.0135, 0);
      leftRail.castShadow = true;
      leftRail.receiveShadow = true;
      profileGroup.add(leftRail);

      const rightRail = new THREE.Mesh(railGeo.clone(), shoulderMat);
      rightRail.position.set(railOffsetX, 0.048 + 0.0135, 0);
      rightRail.castShadow = true;
      rightRail.receiveShadow = true;
      profileGroup.add(rightRail);

      // End-stop backgauge pins at both ends
      const stopGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.095, 16);
      const frontStop = new THREE.Mesh(stopGeo, shoulderMat);
      frontStop.position.set(0, 0.0475, visualLengthWorld / 2 + 0.055);
      frontStop.castShadow = true;
      profileGroup.add(frontStop);

      const rearStop = new THREE.Mesh(stopGeo.clone(), shoulderMat);
      rearStop.position.set(0, 0.0475, -visualLengthWorld / 2 - 0.055);
      rearStop.castShadow = true;
      profileGroup.add(rearStop);
    }

    // Part 9: Dimensional Length Caliper Bar along Base
    const barZ = visualLengthWorld / 2;
    const barX = spanX / 2 + 0.16;
    const caliperPts = [
      new THREE.Vector3(barX, 0.018, -barZ),
      new THREE.Vector3(barX, 0.018, barZ),
      new THREE.Vector3(barX - 0.045, 0.018, -barZ),
      new THREE.Vector3(barX + 0.045, 0.018, -barZ),
      new THREE.Vector3(barX - 0.045, 0.018, barZ),
      new THREE.Vector3(barX + 0.045, 0.018, barZ),
    ];
    const caliperGeo = new THREE.BufferGeometry().setFromPoints(caliperPts);
    const caliperMat = new THREE.LineBasicMaterial({ color: '#475569' });
    profileGroup.add(new THREE.LineSegments(caliperGeo, caliperMat));

    // Part 10: Soft Procedural Radial Contact Shadow on Floor Plane (soft glass sheen in Liquid Glass mode)
    const contactGeo = new THREE.PlaneGeometry(spanX * 1.9 + 0.6, visualLengthWorld + 0.8);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: xrayMode ? 0.32 : 0.72,
    });
    const contactShadow = new THREE.Mesh(contactGeo, contactMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.001;
    profileGroup.add(contactShadow);

    const sizeVec = new THREE.Vector3();
    new THREE.Box3().setFromObject(profileGroup).getSize(sizeVec);
    profileSpanRef.current = Math.max(sizeVec.x, sizeVec.y, sizeVec.z, 1.1);

    requestRender();
  }, [geo, spec.lengthMm, spec.visibleFace, material, wireframe, xrayMode, showDieCradle]);

  const handlePreset = (preset: CameraPreset) => {
    setActivePreset(preset);
    sceneRef.current?.transitionTo(preset);
  };

  return (
    <div className="relative w-full h-full min-h-[300px] bg-[#F1F5F9] border border-slate-200 rounded-xl overflow-hidden">
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-100 p-6 text-center">
          <p className="text-sm font-semibold text-slate-900">Vista 3D no disponible</p>
          <p className="mt-1 text-xs text-slate-600 max-w-sm">{webglError}</p>
        </div>
      )}

      {/* Minimal Top-Left Spec Bar with Clear Cara A / Cara B Protection Key */}
      <div
        className={`absolute top-3 left-3 rounded-lg px-3 py-1.5 text-xs text-slate-700 pointer-events-none border flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${
          isSoftwareGlMode
            ? 'bg-white/90 border-slate-200/90'
            : 'bg-white/75 backdrop-blur-md border-white/80 shadow-xs'
        }`}
      >
        <span className={`font-semibold ${xrayMode ? 'text-[#1D4ED8]' : 'text-slate-900'}`}>
          {xrayMode ? 'Liquid Glass · Planificación' : material?.name || 'Chapa DEMO'}
        </span>
        <span className="text-slate-300">·</span>
        <span className="font-mono tabular-nums">L {spec.lengthMm} mm</span>
        <span className="text-slate-300">·</span>
        <span className="font-mono tabular-nums">t {spec.thicknessMm} mm</span>
        <span className="text-slate-300">·</span>
        <span
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold ${
            spec.visibleFace === 'A'
              ? 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
              : 'bg-orange-50 text-[#C2410C] border border-orange-200'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              spec.visibleFace === 'A' ? 'bg-[#1D4ED8]' : 'bg-[#EA580C]'
            }`}
          />
          Proteger: Cara {spec.visibleFace}
        </span>
      </div>

      {/* Bottom-Left Minimized-by-Default Translucent Frosted Glass "Vistas" Dock (Never occludes center 3D model) */}
      <div className="absolute bottom-3 left-3 z-20 flex flex-col items-start max-w-[calc(100%-24px)] sm:max-w-[440px]">
        {!dockOpen ? (
          <button
            type="button"
            onClick={() => setDockOpen(true)}
            aria-expanded={false}
            className={`ui-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-800 border transition-all hover:text-slate-950 ${
              isSoftwareGlMode
                ? 'bg-white/88 border-slate-200/90 shadow-md'
                : 'bg-white/62 backdrop-blur-md border-white/75 shadow-[0_8px_22px_rgba(15,23,42,0.12)] hover:bg-white/78'
            }`}
          >
            <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Vistas</span>
            <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
          </button>
        ) : (
          <div
            className={`flex flex-col gap-1.5 p-2 rounded-2xl border text-xs transition-all ${
              isSoftwareGlMode
                ? 'bg-white/90 border-slate-200/90 shadow-lg'
                : 'bg-white/65 backdrop-blur-md border-white/75 shadow-[0_12px_30px_rgba(15,23,42,0.14)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 px-1 pb-1 border-b border-slate-200/60">
              <button
                type="button"
                onClick={() => setDockOpen(false)}
                aria-expanded={true}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 hover:text-slate-950"
              >
                <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" />
                <span>Vistas</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              </button>
              <button
                type="button"
                onClick={() => handlePreset('isometric')}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-slate-600 hover:bg-white/70 whitespace-nowrap"
                title="Restablecer cámara"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['isometric', 'Isométrica'],
                  ['section', 'Sección XY'],
                  ['side', 'Perfil'],
                  ['top', 'Planta'],
                ] as [CameraPreset, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handlePreset(key)}
                  className={`px-2 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                    activePreset === key
                      ? 'bg-[#1D4ED8] text-white shadow-xs'
                      : 'text-slate-700 bg-white/55 hover:bg-white/85'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1 pt-0.5 border-t border-slate-200/50">
              <button
                type="button"
                onClick={() => setXrayMode((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  xrayMode
                    ? 'bg-[#1D4ED8] text-white shadow-xs'
                    : 'text-slate-700 bg-white/55 hover:bg-white/85'
                }`}
                title="Vista Liquid Glass / Rayos X de planificación"
              >
                <Scan className="w-3.5 h-3.5" />
                Liquid Glass
              </button>
              <button
                type="button"
                onClick={() => setShowDieCradle((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  showDieCradle && !xrayMode
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 bg-white/55 hover:bg-white/85'
                }`}
                title="Mostrar/ocultar base de matriz inferior de plegadora"
              >
                <Layers className="w-3.5 h-3.5" />
                Matriz V
              </button>
              <button
                type="button"
                onClick={() => setWireframe((w) => !w)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  wireframe
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 bg-white/55 hover:bg-white/85'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" />
                Malla
              </button>
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  autoRotate
                    ? 'bg-[#1D4ED8] text-white shadow-xs'
                    : 'text-slate-700 bg-white/55 hover:bg-white/85'
                }`}
                title="Activar o pausar rotación lenta constante"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Girar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
