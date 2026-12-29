import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlyingAnimation,
  IdleAnimation,
  RunningAnimation,
  SkinViewer,
  WalkingAnimation,
  WaveAnimation,
} from 'skinview3d';
import {
  generateDefaultMinecraftCape,
  generateMinecraftPresetSkin,
  type SkinModelPreference,
} from '@/lib/skinPresets';
import { useLauncherStore, type SkinLayerVisibility } from '@/store/useLauncherStore';
import { cn } from '@/lib/format';

export type PlayerPose = 'idle' | 'walk' | 'run' | 'wave' | 'fly';

interface MinecraftPlayer3DProps {
  skinUrl?: string | null;
  capeUrl?: string | null;
  username?: string;
  pose?: PlayerPose;
  modelType?: SkinModelPreference;
  layers?: Partial<SkinLayerVisibility>;
  width?: number;
  height?: number;
  zoom?: number;
  autoRotate?: boolean;
  showPedestal?: boolean;
  interactive?: boolean;
  className?: string;
}

function canUseWebGL(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    const testCanvas = document.createElement('canvas');
    return Boolean(
      testCanvas.getContext('webgl2') ||
        testCanvas.getContext('webgl') ||
        testCanvas.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

/**
 * True WebGL Three.js 3D Minecraft Skin & Cape Renderer powered by skinview3d.
 * Renders all 6 inner + outer 3D skin layers (Hat, Jacket, Sleeves, Pants),
 * Classic (4px) & Slim (3px) arm models, real 3D cape physics, and skeletal poses.
 */
export function MinecraftPlayer3D({
  skinUrl,
  capeUrl,
  username,
  pose = 'idle',
  modelType,
  layers,
  width = 280,
  height = 340,
  zoom = 0.86,
  autoRotate = true,
  showPedestal = true,
  interactive = true,
  className,
}: MinecraftPlayer3DProps) {
  const selectedPreset = useLauncherStore((s) => s.selectedSkinPreset);
  const storeModelType = useLauncherStore((s) => s.skinModelType);
  const storeLayers = useLauncherStore((s) => s.skinLayers);

  const effectiveModel = modelType ?? storeModelType;
  const effectiveLayers: SkinLayerVisibility = {
    hat: layers?.hat ?? storeLayers.hat,
    jacket: layers?.jacket ?? storeLayers.jacket,
    sleeves: layers?.sleeves ?? storeLayers.sleeves,
    pants: layers?.pants ?? storeLayers.pants,
    cape: layers?.cape ?? storeLayers.cape,
  };

  const presetSkin = useMemo(() => generateMinecraftPresetSkin(selectedPreset), [selectedPreset]);
  const defaultCape = useMemo(() => generateDefaultMinecraftCape(), []);
  const resolvedSkin = skinUrl || presetSkin;
  const resolvedCape = capeUrl || defaultCape;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);
  const [webglReady, setWebglReady] = useState<boolean>(() => canUseWebGL());
  const [detectedModel, setDetectedModel] = useState<'default' | 'slim'>('default');

  const initialViewportRef = useRef({ width, height, zoom });

  // Initialize SkinViewer once
  useEffect(() => {
    if (!webglReady || !canvasRef.current) return;

    let viewer: SkinViewer | null = null;
    try {
      const { width: w, height: h, zoom: z } = initialViewportRef.current;
      viewer = new SkinViewer({
        canvas: canvasRef.current,
        width: w,
        height: h,
        zoom: z,
        fov: 42,
        enableControls: interactive,
      });

      viewer.controls.enablePan = false;
      viewer.controls.enableZoom = interactive;
      viewer.controls.enableRotate = interactive;
      viewer.controls.minDistance = 24;
      viewer.controls.maxDistance = 68;

      // Balanced studio 3D lighting so inner & 3D outer layers cast crisp depth
      viewer.globalLight.intensity = 1.9;
      viewer.cameraLight.intensity = 1.1;
      viewer.playerWrapper.rotation.y = -0.38;

      viewerRef.current = viewer;
    } catch {
      setWebglReady(false);
    }

    return () => {
      if (viewer) {
        viewer.dispose();
        viewerRef.current = null;
      }
    };
  }, [webglReady, interactive]);

  // Keep canvas size & zoom reactive
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.setSize(width, height);
    viewer.zoom = zoom;
  }, [width, height, zoom]);

  // Update autoRotate respecting reduced motion
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const reduced =
      typeof document !== 'undefined' &&
      (document.documentElement.classList.contains('reduce-motion') ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    viewer.autoRotate = Boolean(autoRotate && !reduced);
    viewer.autoRotateSpeed = 0.55;
  }, [autoRotate]);

  // Update skeletal pose animation
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.playerObject.resetJoints();
    switch (pose) {
      case 'walk': {
        const anim = new WalkingAnimation();
        anim.speed = 0.9;
        viewer.animation = anim;
        break;
      }
      case 'run': {
        const anim = new RunningAnimation();
        anim.speed = 1.0;
        viewer.animation = anim;
        break;
      }
      case 'wave': {
        const anim = new WaveAnimation('right');
        anim.speed = 1.0;
        viewer.animation = anim;
        break;
      }
      case 'fly': {
        const anim = new FlyingAnimation();
        anim.speed = 0.85;
        viewer.animation = anim;
        break;
      }
      default: {
        const anim = new IdleAnimation();
        anim.speed = 0.85;
        viewer.animation = anim;
        break;
      }
    }
  }, [pose]);

  // Load skin + auto-detect or apply Classic/Slim model
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !resolvedSkin) return;
    let cancelled = false;
    void viewer
      .loadSkin(resolvedSkin, { model: effectiveModel })
      .then(() => {
        if (!cancelled && viewerRef.current) {
          setDetectedModel(viewerRef.current.playerObject.skin.modelType);
        }
      })
      .catch(() => {
        if (!cancelled && presetSkin && resolvedSkin !== presetSkin) {
          void viewer.loadSkin(presetSkin, { model: 'auto-detect' }).catch(() => {});
        }
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedSkin, effectiveModel, presetSkin]);

  // Load cape & apply 3D outer layer visibility
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const { skin } = viewer.playerObject;
    skin.head.outerLayer.visible = effectiveLayers.hat;
    skin.body.outerLayer.visible = effectiveLayers.jacket;
    skin.leftArm.outerLayer.visible = effectiveLayers.sleeves;
    skin.rightArm.outerLayer.visible = effectiveLayers.sleeves;
    skin.leftLeg.outerLayer.visible = effectiveLayers.pants;
    skin.rightLeg.outerLayer.visible = effectiveLayers.pants;

    if (effectiveLayers.cape && resolvedCape) {
      void viewer.loadCape(resolvedCape, { backEquipment: 'cape' }).catch(() => {});
    } else {
      viewer.playerObject.backEquipment = null;
    }
  }, [
    effectiveLayers.hat,
    effectiveLayers.jacket,
    effectiveLayers.sleeves,
    effectiveLayers.pants,
    effectiveLayers.cape,
    resolvedCape,
  ]);

  const activeOuterCount = [
    effectiveLayers.hat,
    effectiveLayers.jacket,
    effectiveLayers.sleeves,
    effectiveLayers.pants,
  ].filter(Boolean).length;

  return (
    <div className={cn('relative flex flex-col items-center justify-center select-none', className)}>
      {/* Top floating identity & 3D layer pill */}
      {username && (
        <div className="mb-1.5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-3.5 py-1 text-xs font-medium text-zinc-100 shadow-lg backdrop-blur-xl">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
          <span className="font-mono font-semibold">{username}</span>
          <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--accent-soft)]">
            {detectedModel === 'slim' ? 'Slim' : 'Classic'} • {activeOuterCount}/4 3D
          </span>
        </div>
      )}

      {/* WebGL 3D Skin Canvas Stage */}
      <div
        className="relative flex items-center justify-center"
        style={{ width: `${width}px`, height: `${height}px` }}
      >
        {webglReady ? (
          <canvas
            ref={canvasRef}
            className={cn(
              'block outline-none',
              interactive ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'
            )}
            style={{ width: `${width}px`, height: `${height}px` }}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center rounded-2xl border border-white/12 bg-black/35 p-4 text-center backdrop-blur-md">
            <div className="mb-2 h-16 w-16 rounded-2xl border border-white/15 bg-white/[0.06] shadow-inner" />
            <p className="font-display text-xs font-semibold text-zinc-100">
              {username ?? '3D Player Preview'}
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">
              3D WebGL active in desktop &amp; Chromium viewports
            </p>
          </div>
        )}
      </div>

      {/* Illuminated Frosted Crystal Pedestal */}
      {showPedestal && (
        <div className="pointer-events-none relative -mt-7 flex items-center justify-center">
          <div
            className="h-9 rounded-full border border-white/25 bg-white/[0.08] backdrop-blur-sm"
            style={{
              width: `${Math.round(width * 0.62)}px`,
              transform: 'rotateX(70deg)',
              boxShadow: '0 0 38px var(--accent-glow)',
            }}
          />
          <div
            className="jabaz-pulse-ring absolute h-12 rounded-full border border-white/20"
            style={{ width: `${Math.round(width * 0.74)}px`, transform: 'rotateX(70deg)' }}
          />
        </div>
      )}
    </div>
  );
}
