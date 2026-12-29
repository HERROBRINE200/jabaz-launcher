export type SkinModelPreference = 'auto-detect' | 'default' | 'slim';

export interface SkinPresetMeta {
  id: string;
  name: string;
  subtitle: string;
  model: 'default' | 'slim';
  accent: string;
}

export const SKIN_PRESETS: SkinPresetMeta[] = [
  {
    id: 'steve',
    name: 'Minecraft Steve',
    subtitle: 'Official classic Steve skin',
    model: 'default',
    accent: '#00a8a8',
  },
  {
    id: 'obsidian-knight',
    name: 'Obsidian Knight',
    subtitle: '3D visor helm + cyan armor',
    model: 'default',
    accent: '#38bdf8',
  },
  {
    id: 'crimson-ranger',
    name: 'Crimson Ranger',
    subtitle: '3D hood, scarf & bracers',
    model: 'slim',
    accent: '#fb7185',
  },
  {
    id: 'emerald-alchemist',
    name: 'Emerald Alchemist',
    subtitle: '3D brass goggles & satchel',
    model: 'slim',
    accent: '#34d399',
  },
];

function isJsdom(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined' || isJsdom()) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return [canvas, ctx];
}

function shadeHex(hex: string, delta: number): string {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = clamp(((n >> 16) & 255) + delta);
  const g = clamp(((n >> 8) & 255) + delta);
  const b = clamp((n & 255) + delta);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Builds a 64x64 Minecraft skin canvas (official Steve by default + 3 layered presets).
 */
function buildPresetSkinCanvas(presetId: string): HTMLCanvasElement | null {
  const pair = makeCanvas(64, 64);
  if (!pair) return null;
  const [canvas, ctx] = pair;

  const px = (x: number, y: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  };
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const texturedRect = (x: number, y: number, w: number, h: number, base: string, variance = 10) => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const hash = ((x + dx) * 73 + (y + dy) * 151) % 7;
        const delta = (hash - 3) * (variance / 3);
        px(x + dx, y + dy, shadeHex(base, Math.round(delta)));
      }
    }
  };

  if (presetId === 'steve' || presetId === 'classic-adventurer') {
    const skin = '#c69372';
    const skinLight = '#d6a382';
    const skinDark = '#ad795a';
    const hair = '#422c1d';
    const hairDark = '#332014';
    const beard = '#6a412a';
    const eyeWhite = '#f5f5f5';
    const eyeIris = '#4946a8';
    const shirt = '#00a8a8';
    const shirtShade = '#008c8c';
    const pants = '#2c2e78';
    const pantsShade = '#232461';
    const shoes = '#6b6b6b';

    // HEAD (8x8x8)
    texturedRect(8, 0, 8, 8, hair, 8); // top
    texturedRect(16, 0, 8, 8, skinDark, 6); // bottom
    texturedRect(0, 8, 8, 8, hair, 8); // right
    texturedRect(8, 8, 8, 8, skin, 6); // front
    texturedRect(16, 8, 8, 8, hair, 8); // left
    texturedRect(24, 8, 8, 8, hairDark, 8); // back

    // Sideburn hair & ear skin cutout
    rect(0, 12, 6, 4, skin);
    rect(0, 11, 2, 1, hair);
    rect(18, 12, 6, 4, skin);
    rect(22, 11, 2, 1, hair);

    // Classic Steve Hairline
    rect(8, 8, 8, 2, hair);
    px(8, 10, hair);
    px(15, 10, hair);

    // Classic Steve Eyes (x=9..10 and x=13..14, y=12)
    px(9, 12, eyeWhite);
    px(10, 12, eyeIris);
    px(13, 12, eyeIris);
    px(14, 12, eyeWhite);

    // Classic Steve Nose & Goatee/Smile
    rect(11, 13, 2, 1, '#9e6b4f');
    rect(10, 14, 1, 2, beard);
    rect(13, 14, 1, 2, beard);
    rect(11, 15, 2, 1, beard);
    rect(11, 14, 2, 1, '#8c5a43');

    // Subtle modern Steve 3D outer hair fringe (x+32)
    rect(40, 8, 8, 2, hair);
    px(40, 10, hairDark);
    px(47, 10, hairDark);
    rect(40, 0, 8, 8, hair);

    // TORSO (8x12x4) - Classic Teal Shirt
    texturedRect(20, 16, 8, 4, shirt, 6);
    texturedRect(28, 16, 8, 4, pants, 6);
    texturedRect(16, 20, 4, 12, shirtShade, 8);
    texturedRect(20, 20, 8, 12, shirt, 8);
    texturedRect(28, 20, 4, 12, shirtShade, 8);
    texturedRect(32, 20, 8, 12, shirt, 8);
    // Classic V-neck collar & untucked shirt corner
    rect(22, 20, 4, 1, skinLight);
    rect(23, 21, 2, 1, skin);
    rect(26, 30, 2, 2, pants);
    rect(20, 31, 3, 1, pantsShade);

    // Subtle 3D shirt hem & collar depth on Jacket layer (y=32)
    rect(20, 36, 8, 1, shirtShade);
    rect(20, 46, 6, 1, shirt);

    // RIGHT ARM (4x12x4) - Teal short sleeve + skin arm
    texturedRect(44, 16, 4, 4, shirt, 6);
    texturedRect(48, 16, 4, 4, skinDark, 6);
    texturedRect(40, 20, 16, 4, shirt, 8);
    texturedRect(40, 24, 16, 8, skin, 6);
    // Subtle 3D sleeve cuff
    rect(40, 39, 16, 1, shirtShade);

    // LEFT ARM (4x12x4)
    texturedRect(36, 48, 4, 4, shirt, 6);
    texturedRect(40, 48, 4, 4, skinDark, 6);
    texturedRect(32, 52, 16, 4, shirt, 8);
    texturedRect(32, 56, 16, 8, skin, 6);
    rect(48, 55, 16, 1, shirtShade);

    // RIGHT LEG (4x12x4) - Indigo jeans + grey shoes
    texturedRect(4, 16, 4, 4, pants, 6);
    texturedRect(8, 16, 4, 4, shoes, 6);
    texturedRect(0, 20, 16, 10, pants, 8);
    texturedRect(0, 30, 16, 2, shoes, 6);

    // LEFT LEG (4x12x4)
    texturedRect(20, 48, 4, 4, pants, 6);
    texturedRect(24, 48, 4, 4, shoes, 6);
    texturedRect(16, 52, 16, 10, pantsShade, 8);
    texturedRect(16, 62, 16, 2, shoes, 6);

    return canvas;
  }

  // Other 3D-layered presets
  const palettes = {
    'obsidian-knight': {
      skin: '#e0b899',
      hair: '#1e293b',
      eye: '#22d3ee',
      shirt: '#1e293b',
      shirtOuter: '#0f172a',
      trim: '#22d3ee',
      pants: '#0f172a',
      boots: '#020617',
      slim: false,
    },
    'crimson-ranger': {
      skin: '#f0c4a4',
      hair: '#451a03',
      eye: '#10b981',
      shirt: '#9f1239',
      shirtOuter: '#be123c',
      trim: '#fbbf24',
      pants: '#292524',
      boots: '#1c1917',
      slim: true,
    },
    'emerald-alchemist': {
      skin: '#d29b76',
      hair: '#1e1b4b',
      eye: '#34d399',
      shirt: '#065f46',
      shirtOuter: '#047857',
      trim: '#f59e0b',
      pants: '#1e293b',
      boots: '#451a03',
      slim: true,
    },
  } as const;

  const p = palettes[presetId as keyof typeof palettes] ?? palettes['obsidian-knight'];
  const armW = p.slim ? 3 : 4;

  // HEAD
  texturedRect(8, 0, 8, 8, p.hair, 12);
  texturedRect(16, 0, 8, 8, shadeHex(p.skin, -16), 8);
  texturedRect(0, 8, 8, 8, p.hair, 12);
  texturedRect(8, 8, 8, 8, p.skin, 8);
  texturedRect(16, 8, 8, 8, p.hair, 12);
  texturedRect(24, 8, 8, 8, p.hair, 12);
  rect(8, 8, 8, 2, p.hair);
  px(8, 10, p.hair);
  px(15, 10, p.hair);
  px(9, 12, '#f8fafc');
  px(10, 12, p.eye);
  px(13, 12, p.eye);
  px(14, 12, '#f8fafc');
  rect(11, 13, 2, 1, shadeHex(p.skin, -18));
  rect(11, 14, 2, 1, shadeHex(p.skin, -26));

  // HEAD OUTER 3D LAYER
  if (presetId === 'obsidian-knight') {
    texturedRect(40, 0, 8, 8, p.shirtOuter, 8);
    texturedRect(32, 8, 8, 8, p.shirtOuter, 8);
    texturedRect(48, 8, 8, 8, p.shirtOuter, 8);
    texturedRect(56, 8, 8, 8, p.shirtOuter, 8);
    rect(40, 8, 8, 3, p.shirtOuter);
    rect(40, 11, 1, 5, p.shirtOuter);
    rect(47, 11, 1, 5, p.shirtOuter);
    rect(41, 10, 6, 1, p.trim);
  } else if (presetId === 'crimson-ranger') {
    texturedRect(40, 0, 8, 8, p.shirtOuter, 10);
    texturedRect(32, 8, 8, 8, p.shirtOuter, 10);
    texturedRect(48, 8, 8, 8, p.shirtOuter, 10);
    texturedRect(56, 8, 8, 8, p.shirtOuter, 10);
    rect(40, 8, 8, 2, p.shirtOuter);
    rect(40, 10, 1, 6, p.shirtOuter);
    rect(47, 10, 1, 6, p.shirtOuter);
    rect(41, 9, 6, 1, p.trim);
  } else {
    rect(40, 0, 8, 8, p.hair);
    rect(40, 8, 8, 2, p.hair);
    rect(40, 10, 8, 1, '#92400e');
    rect(32, 10, 8, 1, '#78350f');
    rect(48, 10, 8, 1, '#78350f');
    rect(56, 10, 8, 1, '#78350f');
    rect(41, 9, 2, 2, '#f59e0b');
    rect(45, 9, 2, 2, '#f59e0b');
    px(41, 10, '#34d399');
    px(45, 10, '#34d399');
  }

  // TORSO
  texturedRect(20, 16, 8, 4, p.shirt, 10);
  texturedRect(28, 16, 8, 4, p.pants, 10);
  texturedRect(16, 20, 4, 12, p.shirt, 10);
  texturedRect(20, 20, 8, 12, p.shirt, 10);
  texturedRect(28, 20, 4, 12, p.shirt, 10);
  texturedRect(32, 20, 8, 12, p.shirt, 10);
  rect(22, 20, 4, 2, p.skin);

  // TORSO OUTER 3D LAYER
  texturedRect(20, 32, 8, 4, p.shirtOuter, 8);
  texturedRect(16, 36, 4, 12, p.shirtOuter, 10);
  texturedRect(28, 36, 4, 12, p.shirtOuter, 10);
  texturedRect(32, 36, 8, 12, p.shirtOuter, 10);
  texturedRect(20, 36, 2, 11, p.shirtOuter, 10);
  texturedRect(26, 36, 2, 11, p.shirtOuter, 10);
  rect(20, 45, 8, 2, '#1e293b');
  rect(23, 45, 2, 2, p.trim);
  if (presetId === 'obsidian-knight') {
    rect(21, 37, 6, 5, p.shirtOuter);
    rect(23, 38, 2, 3, p.trim);
  } else if (presetId === 'crimson-ranger') {
    rect(20, 36, 8, 2, p.trim);
  }

  // ARMS
  texturedRect(44, 16, armW, 4, p.shirt, 8);
  texturedRect(44 + armW, 16, armW, 4, p.skin, 8);
  texturedRect(40, 20, armW * 2 + 8, 8, p.shirt, 10);
  texturedRect(40, 28, armW * 2 + 8, 4, p.skin, 8);
  texturedRect(40, 36, armW * 2 + 8, 7, p.shirtOuter, 10);
  rect(40, 42, armW * 2 + 8, 1, p.trim);

  texturedRect(36, 48, armW, 4, p.shirt, 8);
  texturedRect(36 + armW, 48, armW, 4, p.skin, 8);
  texturedRect(32, 52, armW * 2 + 8, 8, p.shirt, 10);
  texturedRect(32, 60, armW * 2 + 8, 4, p.skin, 8);
  texturedRect(48, 52, armW * 2 + 8, 7, p.shirtOuter, 10);
  rect(48, 58, armW * 2 + 8, 1, p.trim);

  // LEGS
  texturedRect(4, 16, 4, 4, p.pants, 8);
  texturedRect(8, 16, 4, 4, p.boots, 8);
  texturedRect(0, 20, 16, 9, p.pants, 10);
  texturedRect(0, 29, 16, 3, p.boots, 8);
  texturedRect(0, 44, 16, 4, p.boots, 8);
  rect(0, 44, 16, 1, p.trim);

  texturedRect(20, 48, 4, 4, p.pants, 8);
  texturedRect(24, 48, 4, 4, p.boots, 8);
  texturedRect(16, 52, 16, 9, p.pants, 10);
  texturedRect(16, 61, 16, 3, p.boots, 8);
  texturedRect(0, 60, 16, 4, p.boots, 8);
  rect(0, 60, 16, 1, p.trim);

  return canvas;
}

/**
 * Generates an authentic 64x64 Minecraft Steve skin by default,
 * plus 3 other 3D-layered Minecraft presets.
 */
export function generateMinecraftPresetSkin(presetId: string): string {
  return buildPresetSkinCanvas(presetId)?.toDataURL('image/png') ?? '';
}

/**
 * Extracts a crisp pixel-art 2D front head + hat overlay thumbnail from any preset.
 */
export function generatePresetHeadPreview(presetId: string, size = 64): string {
  const skin = buildPresetSkinCanvas(presetId);
  if (!skin) return '';
  const pair = makeCanvas(size, size);
  if (!pair) return '';
  const [out, ctx] = pair;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(skin, 8, 8, 8, 8, 2, 2, size - 4, size - 4);
  ctx.drawImage(skin, 40, 8, 8, 8, 0, 0, size, size);
  return out.toDataURL('image/png');
}

function buildDefaultCapeCanvas(): HTMLCanvasElement | null {
  const pair = makeCanvas(64, 32);
  if (!pair) return null;
  const [canvas, ctx] = pair;

  const grad = ctx.createLinearGradient(0, 0, 22, 17);
  grad.addColorStop(0, '#18181b');
  grad.addColorStop(0.5, '#27272a');
  grad.addColorStop(1, '#18181b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 24, 18);

  // Signature Ember Orange prism crest on cape front (x=1..10, y=1..16)
  ctx.fillStyle = '#ff6b1a';
  ctx.fillRect(1, 1, 10, 1);
  ctx.fillRect(1, 16, 10, 1);
  ctx.fillRect(1, 1, 1, 16);
  ctx.fillRect(10, 1, 1, 16);

  ctx.fillStyle = '#fb923c';
  ctx.fillRect(5, 5, 2, 1);
  ctx.fillRect(4, 6, 4, 1);
  ctx.fillRect(3, 7, 6, 2);
  ctx.fillRect(4, 9, 4, 1);
  ctx.fillRect(5, 10, 2, 1);

  ctx.fillStyle = '#fde047';
  ctx.fillRect(5, 7, 2, 2);

  ctx.fillStyle = '#ea580c';
  ctx.fillRect(12, 1, 10, 1);
  ctx.fillRect(12, 16, 10, 1);

  return canvas;
}

/**
 * Generates a valid 64x32 Minecraft cape UV texture so skinview3d renders
 * crisp front, back, and bevel edges without stretching.
 */
export function generateDefaultMinecraftCape(): string {
  return buildDefaultCapeCanvas()?.toDataURL('image/png') ?? '';
}

/**
 * Extracts a crisp pixel-art vertical cape card thumbnail from the default cape texture.
 */
export function generateCapeCardPreview(): string {
  const cape = buildDefaultCapeCanvas();
  if (!cape) return '';
  const pair = makeCanvas(60, 96);
  if (!pair) return '';
  const [out, ctx] = pair;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cape, 1, 1, 10, 16, 0, 0, 60, 96);
  return out.toDataURL('image/png');
}
