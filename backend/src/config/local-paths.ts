import fs from 'node:fs';
import path from 'node:path';

// Tanto em src/config (ts-node-dev) quanto em dist/config (compilado),
// ../.. resolve para backend/ e ../../.. para a raiz do workspace.
export const BACKEND_ROOT = path.resolve(__dirname, '../..');
export const WORKSPACE_ROOT = path.resolve(BACKEND_ROOT, '..');

function resolveConfiguredDir(envValue: string | undefined, fallback: string): string {
  const trimmed = envValue?.trim();
  if (!trimmed) return fallback;
  return path.isAbsolute(trimmed) ? trimmed : path.resolve(WORKSPACE_ROOT, trimmed);
}

export const MEDIA_ROOT = resolveConfiguredDir(
  process.env.MEDIA_DIR,
  path.join(WORKSPACE_ROOT, 'media'),
);
export const SFX_ROOT = path.join(MEDIA_ROOT, 'sfx');
export const SFX_STARTER_DIR = path.join(SFX_ROOT, 'starter');
export const SFX_OPENVERSE_DIR = path.join(SFX_ROOT, 'openverse');
export const SFX_CUSTOM_DIR = path.join(SFX_ROOT, 'custom');
export const BACKGROUNDS_DIR = path.join(MEDIA_ROOT, 'backgrounds');
export const STUDIO_RENDERS_DIR = resolveConfiguredDir(
  process.env.RENDERS_DIR,
  path.join(WORKSPACE_ROOT, 'renders', 'studio'),
);
export const REDDIT_EXTRACTOR_DIR = path.join(WORKSPACE_ROOT, 'RedditUltimateContentExtractor');
export const REDDIT_BATCHES_DIR = path.join(REDDIT_EXTRACTOR_DIR, 'output_lotes');
export const FRONTEND_DIST_DIR = path.join(WORKSPACE_ROOT, 'frontend', 'dist');

export function ensureLocalDirectories(): void {
  const dirs = [
    MEDIA_ROOT,
    SFX_ROOT,
    SFX_STARTER_DIR,
    SFX_OPENVERSE_DIR,
    SFX_CUSTOM_DIR,
    BACKGROUNDS_DIR,
    STUDIO_RENDERS_DIR,
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

ensureLocalDirectories();
