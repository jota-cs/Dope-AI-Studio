import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  BACKGROUNDS_DIR,
  SFX_CUSTOM_DIR,
  SFX_OPENVERSE_DIR,
  SFX_ROOT,
  SFX_STARTER_DIR,
  ensureLocalDirectories,
} from '../config/local-paths';

export const SFX_CATEGORIES = [
  'whoosh',
  'pop',
  'impact',
  'riser',
  'notification',
  'glitch',
  'tension',
  'reveal',
  'ambient',
] as const;

export type SfxCategory = (typeof SFX_CATEGORIES)[number];
export type SfxPack = 'starter' | 'openverse' | 'custom';

export interface LocalSfxAsset {
  id: string;
  name: string;
  filename: string;
  pack: SfxPack;
  theme?: string;
  category: SfxCategory;
  license: string;
  attribution?: string;
  url: string;
  sizeBytes: number;
}

export interface LocalBackgroundAsset {
  id: string;
  name: string;
  filename: string;
  url: string;
  sizeBytes: number;
}

export interface SfxIndexMetadata {
  filename: string;
  name?: string;
  category?: SfxCategory;
  license?: string;
  attribution?: string;
  openverseId?: string;
  creator?: string;
  source?: string;
  prompt?: string;
  createdAt?: string;
}

const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.webm']);
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.mkv']);

const CATEGORY_KEYWORDS: Record<SfxCategory, string[]> = {
  whoosh: ['whoosh', 'swoosh', 'swipe', 'slide', 'open', 'close', 'forward', 'back', 'skip', 'reorder', 'expand', 'collapse', 'seek'],
  pop: ['pop', 'press', 'select', 'deselect', 'snap', 'toggle', 'check', 'uncheck', 'click', 'tap', 'hover', 'focus', 'release', 'drag', 'paste', 'copy'],
  impact: ['impact', 'hit', 'boom', 'slam', 'thud', 'punch', 'warning', 'blocked', 'error', 'invalid', 'drop', 'lock', 'delete', 'cancel', 'stop'],
  riser: ['riser', 'rise', 'build', 'swell', 'loading', 'connecting', 'processing', 'scanning', 'queued', 'progress'],
  notification: ['notification', 'notify', 'mention', 'receive', 'send', 'info', 'ping', 'ding', 'bell', 'alert', 'chime', 'reaction', 'message'],
  glitch: ['glitch', 'static', 'buzz', 'typing', 'retry', 'scratch', 'distortion', 'type'],
  tension: ['tension', 'drone', 'suspense', 'wake', 'sleep', 'streaming', 'recording', 'pause', 'heartbeat', 'clock', 'tick', 'dark'],
  reveal: ['reveal', 'achievement', 'complete', 'level-up', 'reward', 'success', 'unlock', 'bonus', 'badge', 'checkout', 'purchase', 'streak', 'start', 'play'],
  ambient: ['ambient', 'ambience', 'rain', 'wind', 'room', 'city', 'forest', 'night', 'hum', 'background'],
};

const AUDIO_MIME_MAP: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
};

const VIDEO_MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
};

export function encodeAssetId(relativePosixPath: string): string {
  return Buffer.from(relativePosixPath, 'utf-8').toString('base64url');
}

export function decodeAssetId(id: string): string {
  return Buffer.from(id, 'base64url').toString('utf-8');
}

export function getAudioMimeType(filePath: string): string {
  return AUDIO_MIME_MAP[path.extname(filePath).toLowerCase()] || 'audio/mpeg';
}

export function getVideoMimeType(filePath: string): string {
  return VIDEO_MIME_MAP[path.extname(filePath).toLowerCase()] || 'video/mp4';
}

export function slugifyName(raw: string, fallback = 'asset'): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

export function inferSfxCategory(text: string): SfxCategory {
  const lower = text.toLowerCase();
  for (const category of SFX_CATEGORIES) {
    if (CATEGORY_KEYWORDS[category].some((kw) => lower.includes(kw))) {
      return category;
    }
  }
  return 'pop';
}

function prettifyAssetName(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  return base
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function readIndexMap(dirPath: string): Map<string, SfxIndexMetadata> {
  const map = new Map<string, SfxIndexMetadata>();
  const indexPath = path.join(dirPath, 'index.json');
  if (!fs.existsSync(indexPath)) return map;
  try {
    const raw = fs.readFileSync(indexPath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item === 'object' && typeof (item as SfxIndexMetadata).filename === 'string') {
          const entry = item as SfxIndexMetadata;
          map.set(entry.filename, entry);
        }
      }
    }
  } catch {
    // Ignora índice corrompido sem quebrar a listagem.
  }
  return map;
}

export async function upsertIndexMetadata(
  dirPath: string,
  entry: SfxIndexMetadata,
): Promise<void> {
  ensureLocalDirectories();
  const indexPath = path.join(dirPath, 'index.json');
  let items: SfxIndexMetadata[] = [];
  if (fs.existsSync(indexPath)) {
    try {
      const parsed: unknown = JSON.parse(await fsp.readFile(indexPath, 'utf-8'));
      if (Array.isArray(parsed)) {
        items = parsed as SfxIndexMetadata[];
      }
    } catch {
      items = [];
    }
  }
  const filtered = items.filter(
    (item) =>
      item.filename !== entry.filename &&
      !(entry.openverseId && item.openverseId === entry.openverseId),
  );
  filtered.unshift({
    ...entry,
    createdAt: entry.createdAt || new Date().toISOString(),
  });
  await fsp.writeFile(indexPath, JSON.stringify(filtered, null, 2), 'utf-8');
}

export function findOpenverseIndexById(openverseId: string): SfxIndexMetadata | null {
  const indexMap = readIndexMap(SFX_OPENVERSE_DIR);
  for (const entry of indexMap.values()) {
    if (entry.openverseId === openverseId) {
      return entry;
    }
  }
  return null;
}

function collectAudioFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectAudioFilesRecursive(fullPath));
    } else if (entry.isFile() && ALLOWED_AUDIO_EXTS.has(path.extname(entry.name).toLowerCase())) {
      results.push(fullPath);
    }
  }
  return results;
}

function buildAssetFromPath(
  fullPath: string,
  pack: SfxPack,
  metaMap?: Map<string, SfxIndexMetadata>,
): LocalSfxAsset {
  const relativePosix = path.relative(SFX_ROOT, fullPath).split(path.sep).join('/');
  const filename = path.basename(fullPath);
  const stat = fs.statSync(fullPath);
  const id = encodeAssetId(relativePosix);
  const meta = metaMap?.get(filename);

  let theme: string | undefined;
  if (pack === 'starter') {
    const parts = relativePosix.split('/');
    if (parts.length >= 3) {
      theme = parts[1];
    }
  }

  const category =
    meta?.category && SFX_CATEGORIES.includes(meta.category)
      ? meta.category
      : inferSfxCategory(`${meta?.name || ''} ${filename}`);

  return {
    id,
    name: meta?.name?.trim() || prettifyAssetName(filename),
    filename,
    pack,
    theme,
    category,
    license: meta?.license || (pack === 'starter' ? 'MIT/CC0 (uisfx)' : pack === 'custom' ? 'Local' : 'CC0'),
    attribution: meta?.attribution,
    url: `/studio/media/sfx/file/${id}`,
    sizeBytes: stat.size,
  };
}

export class LocalMediaService {
  listSfxAssets(filters?: {
    category?: SfxCategory;
    pack?: SfxPack;
    theme?: string;
    q?: string;
  }): LocalSfxAsset[] {
    ensureLocalDirectories();
    const assets: LocalSfxAsset[] = [];

    if (!filters?.pack || filters.pack === 'custom') {
      const customMeta = readIndexMap(SFX_CUSTOM_DIR);
      for (const file of collectAudioFilesRecursive(SFX_CUSTOM_DIR)) {
        assets.push(buildAssetFromPath(file, 'custom', customMeta));
      }
    }

    if (!filters?.pack || filters.pack === 'openverse') {
      const openverseMeta = readIndexMap(SFX_OPENVERSE_DIR);
      for (const file of collectAudioFilesRecursive(SFX_OPENVERSE_DIR)) {
        assets.push(buildAssetFromPath(file, 'openverse', openverseMeta));
      }
    }

    if (!filters?.pack || filters.pack === 'starter') {
      for (const file of collectAudioFilesRecursive(SFX_STARTER_DIR)) {
        assets.push(buildAssetFromPath(file, 'starter'));
      }
    }

    const queryLower = filters?.q?.trim().toLowerCase();
    const themeLower = filters?.theme?.trim().toLowerCase();

    return assets
      .filter((asset) => {
        if (filters?.category && asset.category !== filters.category) return false;
        if (themeLower && asset.theme?.toLowerCase() !== themeLower) return false;
        if (queryLower) {
          const hay = `${asset.name} ${asset.filename} ${asset.theme || ''} ${asset.category} ${asset.pack}`.toLowerCase();
          if (!hay.includes(queryLower)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const packOrder: Record<SfxPack, number> = { custom: 0, openverse: 1, starter: 2 };
        if (packOrder[a.pack] !== packOrder[b.pack]) return packOrder[a.pack] - packOrder[b.pack];
        return a.name.localeCompare(b.name);
      });
  }

  getSfxAssetById(id: string): LocalSfxAsset | null {
    const resolvedPath = this.resolveSfxFilePath(id);
    if (!resolvedPath) return null;
    const relativePosix = path.relative(SFX_ROOT, resolvedPath).split(path.sep).join('/');
    const packRaw = relativePosix.split('/')[0];
    const pack: SfxPack =
      packRaw === 'custom' || packRaw === 'openverse' ? packRaw : 'starter';
    const metaMap =
      pack === 'custom'
        ? readIndexMap(SFX_CUSTOM_DIR)
        : pack === 'openverse'
          ? readIndexMap(SFX_OPENVERSE_DIR)
          : undefined;
    return buildAssetFromPath(resolvedPath, pack, metaMap);
  }

  resolveSfxFilePath(id: string): string | null {
    if (!id || id.length > 512) return null;
    try {
      const rel = decodeAssetId(id);
      if (!rel || rel.includes('\0')) return null;
      const rootResolved = path.resolve(SFX_ROOT);
      const targetResolved = path.resolve(SFX_ROOT, rel);
      if (!targetResolved.startsWith(rootResolved + path.sep)) return null;
      if (!ALLOWED_AUDIO_EXTS.has(path.extname(targetResolved).toLowerCase())) return null;
      if (!fs.existsSync(targetResolved) || !fs.statSync(targetResolved).isFile()) return null;
      return targetResolved;
    } catch {
      return null;
    }
  }

  pickBestLocalSfx(
    category: SfxCategory,
    queryHint?: string,
    preferredTheme?: string,
  ): LocalSfxAsset | null {
    const all = this.listSfxAssets();
    if (all.length === 0) return null;

    const hintTokens = (queryHint || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);
    const themeLower = preferredTheme?.toLowerCase();

    let bestAsset: LocalSfxAsset | null = null;
    let bestScore = -1;

    for (const asset of all) {
      let score = 0;
      if (asset.category === category) score += 20;
      if (asset.pack === 'custom') score += 4;
      if (asset.pack === 'openverse') score += 3;
      if (themeLower && asset.theme?.toLowerCase() === themeLower) score += 8;

      const hay = `${asset.name} ${asset.filename} ${asset.theme || ''}`.toLowerCase();
      for (const token of hintTokens) {
        if (hay.includes(token)) score += 6;
      }

      if (score > bestScore) {
        bestScore = score;
        bestAsset = asset;
      }
    }

    return bestAsset;
  }

  async saveUploadedCustomSfx(
    tempPath: string,
    originalName: string,
    options?: { name?: string; category?: SfxCategory },
  ): Promise<LocalSfxAsset> {
    ensureLocalDirectories();
    const rawExt = path.extname(originalName).toLowerCase();
    const ext = ALLOWED_AUDIO_EXTS.has(rawExt) ? rawExt : '.mp3';
    const baseName = slugifyName(options?.name || path.basename(originalName, rawExt), 'sfx');
    const filename = `${baseName}-${Date.now().toString(36)}${ext}`;
    const destPath = path.join(SFX_CUSTOM_DIR, filename);

    await fsp.copyFile(tempPath, destPath);
    const category = options?.category || inferSfxCategory(`${options?.name || ''} ${originalName}`);

    await upsertIndexMetadata(SFX_CUSTOM_DIR, {
      filename,
      name: options?.name?.trim() || prettifyAssetName(originalName),
      category,
      license: 'Local (Upload)',
      source: 'custom-upload',
    });

    const metaMap = readIndexMap(SFX_CUSTOM_DIR);
    return buildAssetFromPath(destPath, 'custom', metaMap);
  }

  listLocalBackgrounds(): LocalBackgroundAsset[] {
    ensureLocalDirectories();
    if (!fs.existsSync(BACKGROUNDS_DIR)) return [];
    const entries = fs.readdirSync(BACKGROUNDS_DIR, { withFileTypes: true });
    const list: LocalBackgroundAsset[] = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_VIDEO_EXTS.has(ext)) continue;
      const fullPath = path.join(BACKGROUNDS_DIR, entry.name);
      const stat = fs.statSync(fullPath);
      const id = encodeAssetId(entry.name);
      list.push({
        id,
        name: prettifyAssetName(entry.name),
        filename: entry.name,
        url: `/studio/media/backgrounds/file/${id}`,
        sizeBytes: stat.size,
      });
    }

    return list.sort((a, b) => a.name.localeCompare(b.name));
  }

  resolveBackgroundFilePath(id: string): string | null {
    if (!id || id.length > 512) return null;
    try {
      const rel = decodeAssetId(id);
      if (!rel || rel.includes('\0') || rel.includes('/') || rel.includes('\\')) return null;
      const rootResolved = path.resolve(BACKGROUNDS_DIR);
      const targetResolved = path.resolve(BACKGROUNDS_DIR, rel);
      if (!targetResolved.startsWith(rootResolved + path.sep)) return null;
      if (!ALLOWED_VIDEO_EXTS.has(path.extname(targetResolved).toLowerCase())) return null;
      if (!fs.existsSync(targetResolved) || !fs.statSync(targetResolved).isFile()) return null;
      return targetResolved;
    } catch {
      return null;
    }
  }

  async saveUploadedBackground(
    tempPath: string,
    originalName: string,
    label?: string,
  ): Promise<LocalBackgroundAsset> {
    ensureLocalDirectories();
    const rawExt = path.extname(originalName).toLowerCase();
    const ext = ALLOWED_VIDEO_EXTS.has(rawExt) ? rawExt : '.mp4';
    const baseName = slugifyName(label || path.basename(originalName, rawExt), 'background');
    const filename = `${baseName}-${Date.now().toString(36)}${ext}`;
    const destPath = path.join(BACKGROUNDS_DIR, filename);

    await fsp.copyFile(tempPath, destPath);
    const stat = await fsp.stat(destPath);
    const id = encodeAssetId(filename);
    return {
      id,
      name: label?.trim() || prettifyAssetName(originalName),
      filename,
      url: `/studio/media/backgrounds/file/${id}`,
      sizeBytes: stat.size,
    };
  }
}
