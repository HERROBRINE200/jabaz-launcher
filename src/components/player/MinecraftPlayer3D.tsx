import React, { useEffect, useMemo, useRef, useState } from 'react';
import capeObsidian from '@/assets/cape-obsidian.webp';
import { cn } from '@/lib/format';

export type PlayerPose = 'idle' | 'walk' | 'wave';

interface MinecraftPlayer3DProps {
  skinUrl?: string | null;
  capeUrl?: string | null;
  username?: string;
  pose?: PlayerPose;
  scale?: number;
  autoRotate?: boolean;
  showPedestal?: boolean;
  interactive?: boolean;
  className?: string;
}

/**
 * Generates a crisp 64x64 default JABAZ Cyber Minecraft skin as a data URL
 * so the 3D player showcase looks awesome even before signing in or uploading a skin.
 */
function createDefaultJabazSkinDataUrl(): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  // Base obsidian armor / hoodie palette
  const skin = '#d8b498';
  const skinShade = '#c49d7e';
  const hair = '#0f172a';
  const hairHi = '#1e293b';
  const suit = '#0f172a';
  const suitHi = '#1e293b';
  const cyan = '#22d3ee';
  const violet = '#8b5cf6';
  const pants = '#0b1220';
  const boot = '#050811';

  // Head (8x8x8)
  rect(8, 0, 8, 8, hair); // top
  rect(16, 0, 8, 8, skinShade); // bottom
  rect(0, 8, 8, 8, hair); // right
  rect(8, 8, 8, 8, skin); // front
  rect(16, 8, 8, 8, hair); // left
  rect(24, 8, 8, 8, hairHi); // back

  // Hair fringe & glowing cyan cyber visor eyes on front face
  rect(8, 8, 8, 2, hair);
  rect(8, 10, 1, 1, hair);
  rect(15, 10, 1, 1, hair);
  rect(9, 12, 2, 1, cyan);
  rect(13, 12, 2, 1, cyan);
  rect(11, 12, 2, 1, '#0891b2');
  rect(11, 14, 2, 1, skinShade);

  // Subtle hat / headset layer (x+32)
  rect(40, 8, 8, 1, cyan);
  rect(32, 11, 2, 2, violet);
  rect(48, 11, 2, 2, violet);
  rect(32, 12, 1, 1, cyan);
  rect(49, 12, 1, 1, cyan);

  // Torso (8x12x4)
  rect(20, 16, 8, 4, suitHi); // top
  rect(28, 16, 8, 4, suit); // bottom
  rect(16, 20, 4, 12, suit); // right
  rect(20, 20, 8, 12, suit); // front
  rect(28, 20, 4, 12, suit); // left
  rect(32, 20, 8, 12, suit); // back

  // Jacket glowing cyan/violet J-core emblem on chest & back
  rect(20, 20, 8, 1, suitHi);
  rect(22, 22, 4, 1, cyan);
  rect(23, 23, 2, 4, violet);
  rect(22, 27, 4, 1, cyan);
  rect(20, 30, 8, 1, cyan);
  rect(34, 23, 4, 4, suitHi);
  rect(35, 24, 2, 2, cyan);

  // Right Arm (4x12x4) at (40,16)
  rect(44, 16, 4, 4, suitHi);
  rect(48, 16, 4, 4, skinShade);
  rect(40, 20, 4, 10, suit);
  rect(44, 20, 4, 10, suit);
  rect(48, 20, 4, 10, suit);
  rect(52, 20, 4, 10, suit);
  rect(40, 29, 16, 1, cyan); // wrist glow band
  rect(40, 30, 16, 2, skin); // hand

  // Left Arm (4x12x4) at (32,48)
  rect(36, 48, 4, 4, suitHi);
  rect(40, 48, 4, 4, skinShade);
  rect(32, 52, 4, 10, suit);
  rect(36, 52, 4, 10, suit);
  rect(40, 52, 4, 10, suit);
  rect(44, 52, 4, 10, suit);
  rect(32, 61, 16, 1, violet);
  rect(32, 62, 16, 2, skin);

  // Right Leg (4x12x4) at (0,16)
  rect(4, 16, 4, 4, pants);
  rect(8, 16, 4, 4, boot);
  rect(0, 20, 16, 9, pants);
  rect(0, 29, 16, 3, boot);
  rect(4, 28, 4, 1, cyan);

  // Left Leg (4x12x4) at (16,48)
  rect(20, 48, 4, 4, pants);
  rect(24, 48, 4, 4, boot);
  rect(16, 52, 16, 9, pants);
  rect(16, 61, 16, 3, boot);
  rect(20, 60, 4, 1, violet);

  return canvas.toDataURL('image/png');
}

function skinFaceStyle(
  src: string,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): React.CSSProperties {
  const scaleX = dw / sw;
  const scaleY = dh / sh;
  return {
    backgroundImage: `url("${src}")`,
    backgroundSize: `${64 * scaleX}px ${64 * scaleY}px`,
    backgroundPosition: `${-sx * scaleX}px ${-sy * scaleY}px`,
    backgroundRepeat: 'no-repeat',
    imageRendering: 'pixelated',
    width: `${dw}px`,
    height: `${dh}px`,
    backfaceVisibility: 'hidden',
  };
}

interface BoxProps {
  w: number;
  h: number;
  d: number;
  src: string;
  uv: {
    top: [number, number];
    bottom: [number, number];
    front: [number, number];
    back: [number, number];
    right: [number, number];
    left: [number, number];
  };
  extraScale?: number;
  className?: string;
}

function SkinBox({ w, h, d, src, uv, extraScale = 1, className }: BoxProps) {
  const rw = w * extraScale;
  const rh = h * extraScale;
  const rd = d * extraScale;
  return (
    <div
      className={cn('relative', className)}
      style={{
        width: `${rw}px`,
        height: `${rh}px`,
        transformStyle: 'preserve-3d',
      }}
    >
      {/* Front */}
      <div
        className="absolute left-0 top-0"
        style={{
          ...skinFaceStyle(src, uv.front[0], uv.front[1], w, h, rw, rh),
          transform: `translateZ(${rd / 2}px)`,
        }}
      />
      {/* Back */}
      <div
        className="absolute left-0 top-0"
        style={{
          ...skinFaceStyle(src, uv.back[0], uv.back[1], w, h, rw, rh),
          transform: `rotateY(180deg) translateZ(${rd / 2}px)`,
        }}
      />
      {/* Right */}
      <div
        className="absolute top-0"
        style={{
          ...skinFaceStyle(src, uv.right[0], uv.right[1], d, h, rd, rh),
          left: `${(rw - rd) / 2}px`,
          transform: `rotateY(-90deg) translateZ(${rw / 2}px)`,
        }}
      />
      {/* Left */}
      <div
        className="absolute top-0"
        style={{
          ...skinFaceStyle(src, uv.left[0], uv.left[1], d, h, rd, rh),
          left: `${(rw - rd) / 2}px`,
          transform: `rotateY(90deg) translateZ(${rw / 2}px)`,
        }}
      />
      {/* Top */}
      <div
        className="absolute left-0"
        style={{
          ...skinFaceStyle(src, uv.top[0], uv.top[1], w, d, rw, rd),
          top: `${(rh - rd) / 2}px`,
          transform: `rotateX(90deg) translateZ(${rh / 2}px)`,
        }}
      />
      {/* Bottom */}
      <div
        className="absolute left-0"
        style={{
          ...skinFaceStyle(src, uv.bottom[0], uv.bottom[1], w, d, rw, rd),
          top: `${(rh - rd) / 2}px`,
          transform: `rotateX(-90deg) translateZ(${rh / 2}px)`,
        }}
      />
    </div>
  );
}

/**
 * Interactive pure-CSS 3D Minecraft character viewer (60fps, zero WebGL overhead).
 * Supports drag-to-rotate, auto-turntable, Idle/Walk/Wave poses, real skins, and cape preview.
 */
export function MinecraftPlayer3D({
  skinUrl,
  capeUrl,
  username,
  pose = 'idle',
  scale = 1,
  autoRotate = true,
  showPedestal = true,
  interactive = true,
  className,
}: MinecraftPlayer3DProps) {
  const defaultSkin = useMemo(() => createDefaultJabazSkinDataUrl(), []);
  const [resolvedSkin, setResolvedSkin] = useState<string>(skinUrl || defaultSkin);
  const [yaw, setYaw] = useState(-24);
  const [pitch, setPitch] = useState(-6);
  const dragging = useRef(false);
  const lastPtr = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!skinUrl) {
      setResolvedSkin(defaultSkin);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setResolvedSkin(skinUrl);
    img.onerror = () => setResolvedSkin(defaultSkin);
    img.src = skinUrl;
  }, [skinUrl, defaultSkin]);

  useEffect(() => {
    if (!autoRotate) return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      const dt = (now - prev) / 1000;
      prev = now;
      if (!dragging.current) {
        setYaw((y) => (y + dt * 16) % 360);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoRotate]);

  const u = 6.5 * scale; // px per Minecraft pixel unit
  const headSize = 8 * u;
  const torsoW = 8 * u;
  const torsoH = 12 * u;
  const torsoD = 4 * u;
  const limbW = 4 * u;

  const isWalk = pose === 'walk';
  const isWave = pose === 'wave';

  return (
    <div
      className={cn(
        'relative flex flex-col items-center justify-center select-none',
        interactive && 'cursor-grab active:cursor-grabbing',
        className
      )}
      onPointerDown={(e) => {
        if (!interactive) return;
        dragging.current = true;
        lastPtr.current = { x: e.clientX, y: e.clientY };
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return;
        const dx = e.clientX - lastPtr.current.x;
        const dy = e.clientY - lastPtr.current.y;
        lastPtr.current = { x: e.clientX, y: e.clientY };
        setYaw((y) => y + dx * 0.65);
        setPitch((p) => Math.max(-28, Math.min(24, p - dy * 0.45)));
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
    >
      {/* Floating username tag */}
      {username && (
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/25 bg-obsidian-950/80 px-3 py-1 font-mono text-xs font-semibold text-cyan-200 shadow-lg backdrop-blur-md">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          {username}
        </div>
      )}

      {/* 3D Scene */}
      <div
        className="relative flex items-center justify-center"
        style={{
          width: `${Math.max(180, 26 * u)}px`,
          height: `${Math.max(210, 36 * u)}px`,
          perspective: '1100px',
        }}
      >
        <div
          className={cn(pose === 'idle' && 'jabaz-player-idle')}
          style={{
            position: 'relative',
            width: `${torsoW}px`,
            height: `${32 * u}px`,
            transformStyle: 'preserve-3d',
            transform: `rotateX(${pitch}deg) rotateY(${yaw}deg)`,
          }}
        >
          {/* Head + slight outer hat layer */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${headSize}px`,
              height: `${headSize}px`,
              transformStyle: 'preserve-3d',
            }}
          >
            <SkinBox
              w={8}
              h={8}
              d={8}
              src={resolvedSkin}
              extraScale={u}
              uv={{
                top: [8, 0],
                bottom: [16, 0],
                right: [0, 8],
                front: [8, 8],
                left: [16, 8],
                back: [24, 8],
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: `${-0.4 * u}px`,
                top: `${-0.4 * u}px`,
                transformStyle: 'preserve-3d',
              }}
            >
              <SkinBox
                w={8}
                h={8}
                d={8}
                src={resolvedSkin}
                extraScale={u * 1.1}
                uv={{
                  top: [40, 0],
                  bottom: [48, 0],
                  right: [32, 8],
                  front: [40, 8],
                  left: [48, 8],
                  back: [56, 8],
                }}
              />
            </div>
          </div>

          {/* Torso */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: `${headSize}px`,
              width: `${torsoW}px`,
              height: `${torsoH}px`,
              transformStyle: 'preserve-3d',
            }}
          >
            <SkinBox
              w={8}
              h={12}
              d={4}
              src={resolvedSkin}
              extraScale={u}
              uv={{
                top: [20, 16],
                bottom: [28, 16],
                right: [16, 20],
                front: [20, 20],
                left: [28, 20],
                back: [32, 20],
              }}
            />

            {/* Flowing Cape attached to back of torso */}
            <div
              className="jabaz-cape-sway"
              style={{
                position: 'absolute',
                left: `${-0.5 * u}px`,
                top: `${0.4 * u}px`,
                width: `${9 * u}px`,
                height: `${15 * u}px`,
                ['--cape-z' as string]: `${-torsoD / 2 - 2}px`,
                transformOrigin: 'top center',
                transform: `translateZ(${-torsoD / 2 - 2}px) rotateY(180deg) rotateX(-12deg)`,
                backgroundImage: `url("${capeUrl || capeObsidian}")`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                borderRadius: '2px 2px 5px 5px',
                boxShadow: '0 8px 18px rgba(0, 0, 0, 0.55)',
                border: '1px solid rgba(34, 211, 238, 0.35)',
                backfaceVisibility: 'visible',
              }}
            />
          </div>

          {/* Right Arm */}
          <div
            className={cn(isWalk && 'jabaz-limb-swing-a', isWave && 'jabaz-arm-wave')}
            style={{
              position: 'absolute',
              left: `${-limbW}px`,
              top: `${headSize}px`,
              transformOrigin: 'top center',
              transformStyle: 'preserve-3d',
            }}
          >
            <SkinBox
              w={4}
              h={12}
              d={4}
              src={resolvedSkin}
              extraScale={u}
              uv={{
                top: [44, 16],
                bottom: [48, 16],
                right: [40, 20],
                front: [44, 20],
                left: [48, 20],
                back: [52, 20],
              }}
            />
          </div>

          {/* Left Arm */}
          <div
            className={cn(isWalk && 'jabaz-limb-swing-b')}
            style={{
              position: 'absolute',
              left: `${torsoW}px`,
              top: `${headSize}px`,
              transformOrigin: 'top center',
              transformStyle: 'preserve-3d',
            }}
          >
            <SkinBox
              w={4}
              h={12}
              d={4}
              src={resolvedSkin}
              extraScale={u}
              uv={{
                top: [36, 48],
                bottom: [40, 48],
                right: [32, 52],
                front: [36, 52],
                left: [40, 52],
                back: [44, 52],
              }}
            />
          </div>

          {/* Right Leg */}
          <div
            className={cn(isWalk && 'jabaz-limb-swing-b')}
            style={{
              position: 'absolute',
              left: 0,
              top: `${headSize + torsoH}px`,
              transformOrigin: 'top center',
              transformStyle: 'preserve-3d',
            }}
          >
            <SkinBox
              w={4}
              h={12}
              d={4}
              src={resolvedSkin}
              extraScale={u}
              uv={{
                top: [4, 16],
                bottom: [8, 16],
                right: [0, 20],
                front: [4, 20],
                left: [8, 20],
                back: [12, 20],
              }}
            />
          </div>

          {/* Left Leg */}
          <div
            className={cn(isWalk && 'jabaz-limb-swing-a')}
            style={{
              position: 'absolute',
              left: `${limbW}px`,
              top: `${headSize + torsoH}px`,
              transformOrigin: 'top center',
              transformStyle: 'preserve-3d',
            }}
          >
            <SkinBox
              w={4}
              h={12}
              d={4}
              src={resolvedSkin}
              extraScale={u}
              uv={{
                top: [20, 48],
                bottom: [24, 48],
                right: [16, 52],
                front: [20, 52],
                left: [24, 52],
                back: [28, 52],
              }}
            />
          </div>
        </div>
      </div>

      {/* Illuminated Obsidian Pedestal */}
      {showPedestal && (
        <div className="relative -mt-6 flex items-center justify-center pointer-events-none">
          <div
            className="h-9 rounded-full border border-cyan-400/40 bg-gradient-to-r from-cyan-400/15 via-blue-500/20 to-violet-500/15 shadow-[0_0_40px_rgba(34,211,238,0.28)]"
            style={{ width: `${Math.max(120, 19 * u)}px`, transform: 'rotateX(68deg)' }}
          />
          <div
            className="jabaz-pulse-ring absolute h-12 rounded-full border border-cyan-300/30"
            style={{ width: `${Math.max(145, 23 * u)}px`, transform: 'rotateX(68deg)' }}
          />
        </div>
      )}
    </div>
  );
}
