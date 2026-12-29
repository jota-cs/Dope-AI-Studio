import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import { STUDIO_RENDERS_DIR, ensureLocalDirectories } from '../config/local-paths';
import { LocalMediaService, slugifyName } from './local-media.service';

const execFileAsync = promisify(execFile);

// Preserva import() nativo ESM em projeto TypeScript CommonJS.
const dynamicImport = new Function(
  'specifier',
  'return import(specifier)',
) as <T>(specifier: string) => Promise<T>;

export interface RenderStatusSnapshot {
  active: boolean;
  progress: number;
  stage: string;
  message: string;
}

export interface RenderSfxTrackInput {
  assetId: string;
  startSec: number;
  volume: number;
}

export interface RenderSfxConfigInput {
  enabled: boolean;
  autoDucking: boolean;
  exportSfxWav: boolean;
  tracks: RenderSfxTrackInput[];
}

export interface ExecuteLocalRenderInput {
  html: string;
  hyperframesJson?: string;
  fps: 30 | 60;
  quality: 'draft' | 'standard' | 'high';
  format: 'mp4' | 'webm';
  titleHint?: string;
  audioTempPath?: string;
  audioFilename?: string;
  backgroundVideoTempPath?: string;
  backgroundVideoFilename?: string;
  localBackgroundId?: string;
  sfxConfig?: RenderSfxConfigInput;
}

export interface ExecuteLocalRenderResult {
  outputPath: string;
  savedVideoPath: string;
  savedSfxWavPath?: string;
  mimeType: string;
  filename: string;
  cleanup: () => Promise<void>;
}

const DEFAULT_HYPERFRAMES_JSON = JSON.stringify(
  {
    $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json',
    registry: 'https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry',
    paths: {
      blocks: 'compositions',
      components: 'compositions/components',
      assets: 'assets',
    },
    media: {
      autoProxy: false,
    },
    authoringSkill: 'general-video',
  },
  null,
  2,
);

let activeStatus: RenderStatusSnapshot = {
  active: false,
  progress: 0,
  stage: 'idle',
  message: '',
};

let binaryResolutionCache: {
  ffmpegPath: string | null;
  ffprobePath: string | null;
  ffmpegReady: boolean;
} | null = null;

function sanitizeAssetFilename(rawName: string | undefined, fallback: string): string {
  const base = path.basename(rawName || fallback);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.length > 0 ? cleaned : fallback;
}

export function configureMediaBinaries(): {
  ffmpegPath: string | null;
  ffprobePath: string | null;
  ffmpegReady: boolean;
} {
  if (binaryResolutionCache) {
    return binaryResolutionCache;
  }

  const envFfmpeg = process.env.HYPERFRAMES_FFMPEG_PATH?.trim();
  const resolvedFfmpeg =
    envFfmpeg && fs.existsSync(envFfmpeg)
      ? envFfmpeg
      : typeof ffmpegStatic === 'string' && fs.existsSync(ffmpegStatic)
        ? ffmpegStatic
        : null;

  const envFfprobe = process.env.HYPERFRAMES_FFPROBE_PATH?.trim();
  const rawFfprobe =
    typeof ffprobeStatic === 'object' && ffprobeStatic !== null && 'path' in ffprobeStatic
      ? (ffprobeStatic as { path?: string }).path
      : null;
  const resolvedFfprobe =
    envFfprobe && fs.existsSync(envFfprobe)
      ? envFfprobe
      : typeof rawFfprobe === 'string' && fs.existsSync(rawFfprobe)
        ? rawFfprobe
        : null;

  const extraDirs: string[] = [];
  if (resolvedFfmpeg) {
    process.env.HYPERFRAMES_FFMPEG_PATH = resolvedFfmpeg;
    process.env.FFMPEG_PATH = resolvedFfmpeg;
    extraDirs.push(path.dirname(resolvedFfmpeg));
  }
  if (resolvedFfprobe) {
    process.env.HYPERFRAMES_FFPROBE_PATH = resolvedFfprobe;
    process.env.FFPROBE_PATH = resolvedFfprobe;
    extraDirs.push(path.dirname(resolvedFfprobe));
  }

  if (extraDirs.length > 0) {
    const currentPath = process.env.PATH || '';
    const sep = path.delimiter;
    const existing = new Set(currentPath.split(sep).filter(Boolean));
    const toPrepend = extraDirs.filter((dir) => !existing.has(dir));
    if (toPrepend.length > 0) {
      process.env.PATH = `${toPrepend.join(sep)}${sep}${currentPath}`;
    }
  }

  binaryResolutionCache = {
    ffmpegPath: resolvedFfmpeg,
    ffprobePath: resolvedFfprobe,
    ffmpegReady: Boolean(resolvedFfmpeg && resolvedFfprobe),
  };

  return binaryResolutionCache;
}

export function getRenderStatus(): RenderStatusSnapshot {
  return { ...activeStatus };
}

export function isRenderBusy(): boolean {
  return activeStatus.active;
}

async function moveOrCopyTempFile(srcPath: string, destPath: string): Promise<void> {
  try {
    await fsp.rename(srcPath, destPath);
  } catch {
    await fsp.copyFile(srcPath, destPath);
  }
}

async function probeMediaInfo(
  ffprobePath: string,
  filePath: string,
): Promise<{ durationSec: number; hasAudio: boolean }> {
  try {
    const { stdout } = await execFileAsync(
      ffprobePath,
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', filePath],
      { timeout: 15_000, windowsHide: true },
    );
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string }>;
    };
    const durationNum = Number(parsed.format?.duration);
    const hasAudio = Array.isArray(parsed.streams)
      ? parsed.streams.some((s) => s.codec_type === 'audio')
      : false;
    return {
      durationSec: Number.isFinite(durationNum) && durationNum > 0 ? durationNum : 0,
      hasAudio,
    };
  } catch {
    return { durationSec: 0, hasAudio: false };
  }
}

async function buildSfxStemAndMix(params: {
  ffmpegPath: string;
  ffprobePath: string;
  rawVideoPath: string;
  finalVideoPath: string;
  sfxStemPath: string;
  format: 'mp4' | 'webm';
  autoDucking: boolean;
  tracks: Array<{ filePath: string; startSec: number; volume: number }>;
}): Promise<{ mixed: boolean; stemCreated: boolean }> {
  const { ffmpegPath, ffprobePath, rawVideoPath, finalVideoPath, sfxStemPath, format, autoDucking, tracks } =
    params;

  if (tracks.length === 0) {
    return { mixed: false, stemCreated: false };
  }

  const videoInfo = await probeMediaInfo(ffprobePath, rawVideoPath);
  const maxTrackStart = tracks.reduce((acc, t) => Math.max(acc, t.startSec), 0);
  const stemDuration = Math.max(1, videoInfo.durationSec > 0 ? videoInfo.durationSec : maxTrackStart + 4);

  // 1. Constrói faixa separada sfx-stem.wav com adelay + volume + amix
  const stemArgs: string[] = ['-y'];
  const filterParts: string[] = [];
  const mixLabels: string[] = [];

  tracks.forEach((track, idx) => {
    stemArgs.push('-i', track.filePath);
    const delayMs = Math.max(0, Math.round(track.startSec * 1000));
    const safeVol = Math.max(0.02, Math.min(1.5, track.volume));
    const label = `[s${idx}]`;
    filterParts.push(
      `[${idx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${safeVol.toFixed(3)},adelay=${delayMs}|${delayMs}${label}`,
    );
    mixLabels.push(label);
  });

  if (mixLabels.length === 1) {
    filterParts.push(`${mixLabels[0]}apad,alimiter=limit=0.92[sfxout]`);
  } else {
    filterParts.push(
      `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:normalize=0,apad,alimiter=limit=0.92[sfxout]`,
    );
  }

  stemArgs.push(
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    '[sfxout]',
    '-t',
    stemDuration.toFixed(3),
    '-c:a',
    'pcm_s16le',
    sfxStemPath,
  );

  await execFileAsync(ffmpegPath, stemArgs, { timeout: 180_000, windowsHide: true });

  // 2. Mixa sfx-stem.wav no vídeo renderizado sem re-encodar o vídeo (-c:v copy)
  const audioCodecArgs =
    format === 'webm'
      ? ['-c:a', 'libopus', '-b:a', '160k']
      : ['-c:a', 'aac', '-b:a', '192k'];

  const mixArgs: string[] = ['-y', '-i', rawVideoPath, '-i', sfxStemPath];

  if (videoInfo.hasAudio) {
    if (autoDucking) {
      mixArgs.push(
        '-filter_complex',
        "[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=2[voice][sc];[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,apad[sfxpad];[sfxpad][sc]sidechaincompress=threshold=0.025:ratio=4.5:attack=15:release=260[sfxduck];[voice][sfxduck]amix=inputs=2:duration=first:dropout_transition=0:weights='1 1',alimiter=limit=0.96[aout]",
        '-map',
        '0:v',
        '-map',
        '[aout]',
      );
    } else {
      mixArgs.push(
        '-filter_complex',
        "[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[voice];[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,apad[sfxpad];[voice][sfxpad]amix=inputs=2:duration=first:normalize=0:weights='1 1',alimiter=limit=0.96[aout]",
        '-map',
        '0:v',
        '-map',
        '[aout]',
      );
    }
  } else {
    mixArgs.push('-map', '0:v', '-map', '1:a');
  }

  mixArgs.push('-c:v', 'copy', ...audioCodecArgs, '-shortest', finalVideoPath);
  await execFileAsync(ffmpegPath, mixArgs, { timeout: 180_000, windowsHide: true });

  return { mixed: true, stemCreated: true };
}

export async function runHyperframesRender(
  input: ExecuteLocalRenderInput,
): Promise<ExecuteLocalRenderResult> {
  if (activeStatus.active) {
    throw new Error('Já existe uma renderização em andamento neste servidor local.');
  }

  ensureLocalDirectories();
  const binaries = configureMediaBinaries();
  const localMedia = new LocalMediaService();

  const jobDir = path.join(os.tmpdir(), `dope-hf-${randomUUID()}`);
  const assetsDir = path.join(jobDir, 'assets');
  const rawOutputFilename = `dope-raw.${input.format}`;
  const rawOutputPath = path.join(jobDir, rawOutputFilename);
  const finalOutputFilename = `dope-hyperframes.${input.format}`;
  const finalOutputPath = path.join(jobDir, finalOutputFilename);
  const sfxStemPath = path.join(jobDir, 'sfx-stem.wav');

  const cleanup = async (): Promise<void> => {
    try {
      await fsp.rm(jobDir, { recursive: true, force: true });
    } catch {
      // Melhor esforço na limpeza de arquivos temporários.
    }
  };

  activeStatus = {
    active: true,
    progress: 2,
    stage: 'preparing',
    message: 'Preparando composição e assets locais...',
  };

  try {
    await fsp.mkdir(assetsDir, { recursive: true });
    await fsp.writeFile(path.join(jobDir, 'index.html'), input.html, 'utf-8');
    await fsp.writeFile(
      path.join(jobDir, 'hyperframes.json'),
      input.hyperframesJson && input.hyperframesJson.trim().length > 0
        ? input.hyperframesJson
        : DEFAULT_HYPERFRAMES_JSON,
      'utf-8',
    );

    if (input.audioTempPath) {
      const safeAudio = sanitizeAssetFilename(input.audioFilename, 'narration.wav');
      await moveOrCopyTempFile(input.audioTempPath, path.join(assetsDir, safeAudio));
    }

    if (input.backgroundVideoTempPath) {
      const safeBg = sanitizeAssetFilename(input.backgroundVideoFilename, 'background.mp4');
      await moveOrCopyTempFile(input.backgroundVideoTempPath, path.join(assetsDir, safeBg));
    } else if (input.localBackgroundId) {
      const localBgPath = localMedia.resolveBackgroundFilePath(input.localBackgroundId);
      if (localBgPath) {
        const safeBg = sanitizeAssetFilename(
          input.backgroundVideoFilename || path.basename(localBgPath),
          'background.mp4',
        );
        await fsp.copyFile(localBgPath, path.join(assetsDir, safeBg));
      }
    }

    const { createRenderJob, executeRenderJob } =
      await dynamicImport<typeof import('@hyperframes/producer')>('@hyperframes/producer');

    const job = createRenderJob({
      fps: input.fps,
      quality: input.quality,
      format: input.format,
      entryFile: 'index.html',
      strictness: 'best-effort',
      includeOutsideScripts: true,
    });

    await executeRenderJob(job, jobDir, rawOutputPath, (currentJob, message) => {
      const rawPct =
        typeof currentJob.progress === 'number' && Number.isFinite(currentJob.progress)
          ? Math.max(0, Math.min(100, currentJob.progress))
          : activeStatus.progress;
      const scaledProgress = Math.max(2, Math.min(86, Math.round(rawPct * 0.86)));
      activeStatus = {
        active: true,
        progress: scaledProgress,
        stage: currentJob.currentStage || currentJob.status || 'rendering',
        message: message || 'Renderizando frames (HyperFrames)...',
      };
    });

    // Etapa 2: Mixagem FFmpeg de SFX + Auto-Ducking opcional
    let outputToDeliver = rawOutputPath;
    let stemCreated = false;

    const requestedTracks =
      input.sfxConfig?.enabled && Array.isArray(input.sfxConfig.tracks)
        ? input.sfxConfig.tracks
        : [];
    const resolvedTracks = requestedTracks
      .map((track) => {
        const filePath = localMedia.resolveSfxFilePath(track.assetId);
        if (!filePath) return null;
        return {
          filePath,
          startSec: Math.max(0, Number(track.startSec) || 0),
          volume: Math.max(0.02, Math.min(1.5, Number(track.volume) || 0.35)),
        };
      })
      .filter((t): t is { filePath: string; startSec: number; volume: number } => t !== null);

    if (resolvedTracks.length > 0 && binaries.ffmpegPath && binaries.ffprobePath) {
      activeStatus = {
        active: true,
        progress: 90,
        stage: 'mixing_sfx',
        message: input.sfxConfig?.autoDucking
          ? `Mixando ${resolvedTracks.length} SFX com auto-ducking (FFmpeg)...`
          : `Mixando ${resolvedTracks.length} SFX na trilha final (FFmpeg)...`,
      };

      const mixResult = await buildSfxStemAndMix({
        ffmpegPath: binaries.ffmpegPath,
        ffprobePath: binaries.ffprobePath,
        rawVideoPath: rawOutputPath,
        finalVideoPath: finalOutputPath,
        sfxStemPath,
        format: input.format,
        autoDucking: Boolean(input.sfxConfig?.autoDucking),
        tracks: resolvedTracks,
      });

      if (mixResult.mixed) {
        outputToDeliver = finalOutputPath;
      }
      stemCreated = mixResult.stemCreated;
    }

    // Etapa 3: Persistência automática em renders/studio/
    activeStatus = {
      active: true,
      progress: 97,
      stage: 'saving',
      message: 'Salvando vídeo em renders/studio/...',
    };

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const slug = slugifyName(input.titleHint || 'dope-story', 'dope-story');
    const savedVideoName = `${stamp}-${slug}.${input.format}`;
    const savedVideoPath = path.join(STUDIO_RENDERS_DIR, savedVideoName);
    await fsp.copyFile(outputToDeliver, savedVideoPath);

    let savedSfxWavPath: string | undefined;
    if (stemCreated && input.sfxConfig?.exportSfxWav && fs.existsSync(sfxStemPath)) {
      savedSfxWavPath = path.join(STUDIO_RENDERS_DIR, `${stamp}-${slug}.sfx.wav`);
      await fsp.copyFile(sfxStemPath, savedSfxWavPath);
    }

    activeStatus = {
      active: false,
      progress: 100,
      stage: 'complete',
      message: 'Vídeo renderizado e salvo localmente!',
    };

    return {
      outputPath: savedVideoPath,
      savedVideoPath,
      savedSfxWavPath,
      mimeType: input.format === 'webm' ? 'video/webm' : 'video/mp4',
      filename: savedVideoName,
      cleanup,
    };
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Falha desconhecida ao renderizar com HyperFrames.';
    activeStatus = {
      active: false,
      progress: 0,
      stage: 'failed',
      message,
    };
    await cleanup();
    throw error;
  }
}
