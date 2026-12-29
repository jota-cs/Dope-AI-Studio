import { strToU8, zipSync, type Zippable } from 'fflate';
import type {
  AspectRatio,
  BackgroundConfig,
  GeneratedStudioScript,
  GsapAnimationStyle,
  RedditCardTheme,
  VisualReadingMode,
} from '../types/studio.types';
import type { TimedSegment, TimedWord } from './timelineSync';

export const HYPERFRAMES_VERSION = '0.10.70';
export const HYPERFRAMES_COMPOSITION_ID = 'reddit-story';

export interface HyperframesSfxTrack {
  id: string;
  src: string;
  startSec: number;
  durationSec?: number;
  volume: number;
  filename?: string;
}

export interface BuildHyperframesHtmlParams {
  aspectRatio: AspectRatio;
  script: GeneratedStudioScript;
  timedSegments: TimedSegment[];
  totalDurationSec: number;
  visualMode: VisualReadingMode;
  cardTheme: RedditCardTheme;
  accentColor: string;
  gsapStyle: GsapAnimationStyle;
  background: BackgroundConfig;
  audioSrc?: string | null;
  backgroundVideoSrc?: string | null;
  sfxTracks?: HyperframesSfxTrack[];
}

export interface ExportHyperframesZipParams {
  aspectRatio: AspectRatio;
  script: GeneratedStudioScript;
  timedSegments: TimedSegment[];
  totalDurationSec: number;
  visualMode: VisualReadingMode;
  cardTheme: RedditCardTheme;
  accentColor: string;
  gsapStyle: GsapAnimationStyle;
  background: BackgroundConfig;
  audioBlob?: Blob | null;
  audioFilename?: string;
  backgroundVideoFile?: File | null;
  backgroundFilename?: string;
  sfxTracks?: HyperframesSfxTrack[];
}

interface WordChunk {
  index: number;
  startSec: number;
  endSec: number;
  words: TimedWord[];
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveHyperframesAudioFilename(blob?: Blob | null): string {
  if (!blob) return 'narration.wav';
  const mime = blob.type.toLowerCase();
  if (mime.includes('webm')) return 'narration.webm';
  if (mime.includes('ogg')) return 'narration.ogg';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'narration.mp3';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'narration.m4a';
  return 'narration.wav';
}

export function resolveHyperframesBackgroundFilename(file?: File | null): string {
  if (!file) return 'background.mp4';
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.webm') || file.type.toLowerCase().includes('webm')) {
    return 'background.webm';
  }
  if (lower.endsWith('.mov')) return 'background.mov';
  return 'background.mp4';
}

function fmt(num: number): string {
  if (!Number.isFinite(num)) return '0';
  return num.toFixed(3).replace(/\.?0+$/, '') || '0';
}

function sanitizeColor(hex: string): string {
  const trimmed = hex.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return '#FF4500';
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = sanitizeColor(hex).replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 255;
  const g = parseInt(full.slice(2, 4), 16) || 69;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function chunkWords(words: TimedWord[], targetSize = 6): WordChunk[] {
  if (words.length === 0) return [];
  const rawChunks: TimedWord[][] = [];
  for (let i = 0; i < words.length; i += targetSize) {
    rawChunks.push(words.slice(i, i + targetSize));
  }
  if (rawChunks.length > 1) {
    const last = rawChunks[rawChunks.length - 1];
    const prev = rawChunks[rawChunks.length - 2];
    if (last.length <= 2 && prev.length + last.length <= 7) {
      prev.push(...last);
      rawChunks.pop();
    }
  }
  return rawChunks.map((group, idx) => ({
    index: idx,
    startSec: group[0].startSec,
    endSec: group[group.length - 1].endSec,
    words: group,
  }));
}

function estimateLines(text: string, charsPerLine: number): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  let lines = 1;
  let lineLen = 0;
  for (const word of words) {
    if (lineLen === 0) {
      lineLen = word.length;
    } else if (lineLen + 1 + word.length <= charsPerLine) {
      lineLen += 1 + word.length;
    } else {
      lines += 1;
      lineLen = word.length;
    }
  }
  return lines;
}

function buildRedditAvatarSvg(): string {
  return `<svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true" style="display:block;flex-shrink:0;"><circle cx="18" cy="18" r="18" fill="#FF4500"/><circle cx="18" cy="19.5" r="8.2" fill="#FFFFFF"/><circle cx="15" cy="19" r="1.45" fill="#FF4500"/><circle cx="21" cy="19" r="1.45" fill="#FF4500"/><path d="M14.5 22.8c1 1.15 2.2 1.65 3.5 1.65s2.5-.5 3.5-1.65" fill="none" stroke="#FF4500" stroke-width="1.5" stroke-linecap="round"/><path d="M18 11.3l1.9-3.6 3.5.9" fill="none" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24.2" cy="8.8" r="1.7" fill="#FFFFFF"/></svg>`;
}

export function buildHyperframesHtml(params: BuildHyperframesHtmlParams): string {
  const {
    aspectRatio,
    script,
    timedSegments,
    visualMode,
    cardTheme,
    accentColor,
    gsapStyle,
    background,
    audioSrc,
    backgroundVideoSrc,
  } = params;

  const isPortrait = aspectRatio === '9:16';
  const width = isPortrait ? 1080 : 1920;
  const height = isPortrait ? 1920 : 1080;
  const totalDurationSec = Math.max(
    1,
    Number.isFinite(params.totalDurationSec) && params.totalDurationSec > 0
      ? params.totalDurationSec
      : timedSegments.length > 0
        ? timedSegments[timedSegments.length - 1].endSec
        : 6,
  );
  const durationStr = fmt(totalDurationSec);
  const safeAccent = sanitizeColor(accentColor);
  const accentGlow = hexToRgba(safeAccent, 0.45);
  const accentSoftBg = hexToRgba(safeAccent, 0.16);
  const dimAlpha = Math.max(0.1, Math.min(0.85, background.dimOverlay ?? 0.42));

  const subreddit = escapeHtml(script.redditCard.subreddit || 'r/stories');
  const author = escapeHtml(script.redditCard.author || 'u/anonimo');
  const upsLabel = escapeHtml(script.redditCard.upsLabel || '0');
  const commentsLabel = escapeHtml(script.redditCard.commentsLabel || '0');
  const hookTitle = escapeHtml(script.redditCard.hookTitle || script.title || 'História do Reddit');

  const isDark = cardTheme === 'dark';
  const cardBg = isDark ? 'rgba(17, 19, 24, 0.78)' : 'rgba(255, 255, 255, 0.88)';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.12)';
  const cardText = isDark ? '#F8FAFC' : '#0F172A';
  const cardMuted = isDark ? '#94A3B8' : '#475569';
  const cardDivider = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.1)';

  // Motion presets derived from gsapStyle
  const entryEase =
    gsapStyle === 'pop_dynamic'
      ? 'back.out(1.75)'
      : gsapStyle === 'kinetic_tension'
        ? 'power4.out'
        : 'power3.out';
  const entryDur =
    gsapStyle === 'pop_dynamic' ? 0.34 : gsapStyle === 'kinetic_tension' ? 0.26 : 0.45;
  const wordPopScale =
    gsapStyle === 'pop_dynamic' ? 1.09 : gsapStyle === 'kinetic_tension' ? 1.14 : 1.03;
  const wordEntryY =
    gsapStyle === 'pop_dynamic' ? 14 : gsapStyle === 'kinetic_tension' ? 18 : 8;

  const timelineTweens: string[] = [];

  // Background layer
  let bgHtml = '';
  if (backgroundVideoSrc && backgroundVideoSrc.trim().length > 0) {
    const needsCors =
      backgroundVideoSrc.startsWith('blob:') ||
      backgroundVideoSrc.startsWith('assets/');
    const clampedRate = Math.min(4, Math.max(0.25, background.videoPlaybackRate ?? 1));
    const startOffset = Math.max(0, background.videoStartOffsetSec ?? 0);
    const playbackRateAttr =
      Math.abs(clampedRate - 1) > 0.001 ? ` data-playback-rate="${fmt(clampedRate)}"` : '';
    const playbackStartAttr =
      startOffset > 0.001 ? ` data-playback-start="${fmt(startOffset)}"` : '';
    bgHtml = `<video id="bg-video" class="bg-media" src="${escapeHtml(backgroundVideoSrc)}" data-start="0" data-duration="${durationStr}" data-track-index="0"${playbackRateAttr}${playbackStartAttr} muted loop playsinline${needsCors ? ' crossorigin="anonymous"' : ''}></video>`;
  } else {
    bgHtml = '<div class="bg-solid-dark"></div>';
  }

  // Audio layer
  const audioHtml =
    audioSrc && audioSrc.trim().length > 0
      ? `<audio id="narration-audio" src="${escapeHtml(audioSrc)}" data-start="0" data-duration="${durationStr}" data-track-index="2" data-volume="1"></audio>`
      : '';

  const sfxAudioHtml = (params.sfxTracks ?? [])
    .filter((track) => track.src && track.src.trim().length > 0)
    .map((track, idx) => {
      const start = Math.max(0, Math.min(totalDurationSec - 0.05, track.startSec));
      const dur = Math.max(0.2, Math.min(totalDurationSec - start, track.durationSec ?? 2.5));
      const vol = Math.max(0.02, Math.min(1.5, track.volume));
      return `<audio id="sfx-track-${idx}" src="${escapeHtml(track.src)}" data-start="${fmt(start)}" data-duration="${fmt(dur)}" data-track-index="${3 + (idx % 4)}" data-volume="${fmt(vol)}"></audio>`;
    })
    .join('\n    ');

  // Subtle camera push for kinetic_tension mode
  if (gsapStyle === 'kinetic_tension' && timedSegments.length > 0) {
    let currentScale = 1;
    let cameraTweenIndex = 0;
    for (const seg of timedSegments) {
      const targetScale =
        seg.phase === 'climax' ? 1.075 : seg.phase === 'tension' ? 1.045 : 1.0;
      if (Math.abs(targetScale - currentScale) > 0.005) {
        const pushDur = Math.min(0.65, Math.max(0.25, seg.durationSec * 0.4));
        const immRender = cameraTweenIndex > 0 ? ', immediateRender: false' : '';
        timelineTweens.push(
          `tl.fromTo('#scene-camera', { scale: ${fmt(currentScale)} }, { scale: ${fmt(targetScale)}, ease: 'power2.out', duration: ${fmt(pushDur)}${immRender} }, ${fmt(seg.startSec)});`,
        );
        currentScale = targetScale;
        cameraTweenIndex += 1;
      }
    }
  }

  // Progress bar
  timelineTweens.push(
    `tl.fromTo('#hf-progress-bar', { scaleX: 0 }, { scaleX: 1, ease: 'none', duration: ${durationStr} }, 0);`,
  );

  // Content Layer
  let contentHtml = '';
  const avatarSvg = buildRedditAvatarSvg();

  if (visualMode === 'hook_card_captions') {
    const seg0 = timedSegments[0];
    if (seg0) {
      const hookWordsHtml = seg0.words
        .map(
          (word) =>
            `<span id="hkw-${word.index}" class="word-slot"><span class="word-base">${escapeHtml(word.text)}</span><span id="hkwa-${word.index}" class="word-active">${escapeHtml(word.text)}</span></span>`,
        )
        .join(' ');

      contentHtml += `
        <div id="hook-stage" class="stage-center">
          <article id="hook-card" class="reddit-card hook-card">
            <header class="reddit-header">
              <div class="reddit-brand">
                ${avatarSvg}
                <div class="reddit-meta">
                  <div class="reddit-sub">${subreddit}</div>
                  <div class="reddit-author">${author}</div>
                </div>
              </div>
              <span class="reddit-badge">STORY</span>
            </header>
            <div class="hook-body">${hookWordsHtml || hookTitle}</div>
            <footer class="reddit-footer">
              <span class="reddit-stat">⬆ ${upsLabel}</span>
              <span class="reddit-stat">💬 ${commentsLabel}</span>
            </footer>
          </article>
        </div>
      `;

      const seg0ExitStart = Math.max(seg0.startSec + 0.1, seg0.endSec - 0.34);
      timelineTweens.push(
        `tl.fromTo('#hook-card', { opacity: 0, y: 38, scale: 0.92 }, { opacity: 1, y: 0, scale: 1, ease: '${entryEase}', duration: ${fmt(entryDur)} }, ${fmt(seg0.startSec)});`,
      );
      if (timedSegments.length > 1) {
        timelineTweens.push(
          `tl.fromTo('#hook-card', { opacity: 1, y: 0, scale: 1 }, { opacity: 0, y: -32, scale: 0.94, ease: 'power2.in', duration: 0.32, immediateRender: false }, ${fmt(seg0ExitStart)});`,
        );
      }

      for (const word of seg0.words) {
        const wDur = Math.max(0.08, Math.min(0.24, word.endSec - word.startSec));
        timelineTweens.push(
          `tl.fromTo('#hkw-${word.index}', { opacity: 0.25, y: 6, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, ease: '${entryEase}', duration: ${fmt(wDur)} }, ${fmt(word.startSec)});`,
        );
        timelineTweens.push(
          `tl.fromTo('#hkwa-${word.index}', { opacity: 0 }, { opacity: 1, ease: 'none', duration: 0.06 }, ${fmt(word.startSec)});`,
        );
        timelineTweens.push(
          `tl.fromTo('#hkwa-${word.index}', { opacity: 1 }, { opacity: 0, ease: 'none', duration: 0.08, immediateRender: false }, ${fmt(word.endSec)});`,
        );
      }
    }

    const captionSegments = timedSegments.slice(1);
    if (captionSegments.length > 0) {
      const capStart = captionSegments[0].startSec;
      const chunkNodes: string[] = [];

      timelineTweens.push(
        `tl.fromTo('#top-subreddit-pill', { opacity: 0, y: -22, scale: 0.92 }, { opacity: 1, y: 0, scale: 1, ease: '${entryEase}', duration: 0.32 }, ${fmt(capStart)});`,
      );

      for (const seg of captionSegments) {
        const chunks = chunkWords(seg.words, 6);
        for (const chunk of chunks) {
          const chunkId = `cap-chunk-${seg.index}-${chunk.index}`;
          const wordSpans = chunk.words
            .map((w) => {
              const wId = `cw-${seg.index}-${w.index}`;
              const waId = `cwa-${seg.index}-${w.index}`;
              return `<span id="${wId}" class="cap-word"><span class="cap-word-base">${escapeHtml(w.text)}</span><span id="${waId}" class="cap-word-active">${escapeHtml(w.text)}</span></span>`;
            })
            .join(' ');

          chunkNodes.push(
            `<div id="${chunkId}" class="caption-chunk">${wordSpans}</div>`,
          );

          const chunkInDur = Math.min(0.24, Math.max(0.1, entryDur * 0.72));
          timelineTweens.push(
            `tl.fromTo('#${chunkId}', { opacity: 0, y: ${wordEntryY + 10}, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, ease: '${entryEase}', duration: ${fmt(chunkInDur)} }, ${fmt(chunk.startSec)});`,
          );
          const isLastChunkOverall =
            seg.index === captionSegments[captionSegments.length - 1].index &&
            chunk.index === chunks[chunks.length - 1].index;
          if (!isLastChunkOverall) {
            const exitAt = Math.max(chunk.startSec + 0.08, chunk.endSec - 0.1);
            timelineTweens.push(
              `tl.fromTo('#${chunkId}', { opacity: 1, y: 0, scale: 1 }, { opacity: 0, y: -18, scale: 0.94, ease: 'power2.in', duration: 0.12, immediateRender: false }, ${fmt(exitAt)});`,
            );
          }

          for (const w of chunk.words) {
            const wId = `cw-${seg.index}-${w.index}`;
            const waId = `cwa-${seg.index}-${w.index}`;
            const popIn = Math.max(0.05, Math.min(0.14, (w.endSec - w.startSec) * 0.45));
            const popOut = Math.max(0.05, Math.min(0.14, (w.endSec - w.startSec) * 0.45));
            timelineTweens.push(
              `tl.fromTo('#${wId}', { scale: 0.94 }, { scale: ${fmt(wordPopScale)}, ease: '${entryEase}', duration: ${fmt(popIn)} }, ${fmt(w.startSec)});`,
            );
            timelineTweens.push(
              `tl.fromTo('#${wId}', { scale: ${fmt(wordPopScale)} }, { scale: 1, ease: 'power2.out', duration: ${fmt(popOut)}, immediateRender: false }, ${fmt(Math.max(w.startSec + popIn, w.endSec - popOut))});`,
            );
            timelineTweens.push(
              `tl.fromTo('#${waId}', { opacity: 0 }, { opacity: 1, ease: 'none', duration: 0.04 }, ${fmt(w.startSec)});`,
            );
            timelineTweens.push(
              `tl.fromTo('#${waId}', { opacity: 1 }, { opacity: 0, ease: 'none', duration: 0.06, immediateRender: false }, ${fmt(w.endSec)});`,
            );
          }
        }
      }

      contentHtml += `
        <div id="top-subreddit-pill" class="subreddit-pill">
          <span class="pill-dot"></span>
          <span>${subreddit}</span>
        </div>
        <div id="captions-stage" class="stage-center">
          ${chunkNodes.join('\n')}
        </div>
      `;
    }
  } else {
    // reading_in_card mode
    const viewportHeight = isPortrait ? 690 : 390;
    const charsPerLine = isPortrait ? 30 : 54;
    const lineHeightPx = isPortrait ? 58 : 48;
    const paraGapPx = 30;

    let cumulativeY = 0;
    let prevScrollY = 0;
    let scrollTweenIndex = 0;
    const paraHtmlList: string[] = [];

    for (const seg of timedSegments) {
      const paraId = `para-${seg.index}`;
      const wordsHtml = seg.words
        .map(
          (w) =>
            `<span id="rw-${seg.index}-${w.index}" class="word-slot"><span class="word-base">${escapeHtml(w.text)}</span><span id="rwa-${seg.index}-${w.index}" class="word-active">${escapeHtml(w.text)}</span></span>`,
        )
        .join(' ');
      paraHtmlList.push(`<p id="${paraId}" class="card-para">${wordsHtml}</p>`);

      const lines = estimateLines(seg.displayText, charsPerLine);
      const paraHeight = lines * lineHeightPx + paraGapPx;
      const paraMidY = cumulativeY + paraHeight * 0.55;
      const targetScrollY =
        paraMidY > viewportHeight * 0.62
          ? -Math.round(paraMidY - viewportHeight * 0.52)
          : 0;

      timelineTweens.push(
        `tl.fromTo('#${paraId}', { opacity: 0.22, y: 12 }, { opacity: 1, y: 0, ease: '${entryEase}', duration: 0.3 }, ${fmt(seg.startSec)});`,
      );

      if (Math.abs(targetScrollY - prevScrollY) > 4) {
        const immRender = scrollTweenIndex > 0 ? ', immediateRender: false' : '';
        timelineTweens.push(
          `tl.fromTo('#card-scroll-track', { y: ${prevScrollY} }, { y: ${targetScrollY}, ease: 'power2.out', duration: 0.45${immRender} }, ${fmt(seg.startSec)});`,
        );
        prevScrollY = targetScrollY;
        scrollTweenIndex += 1;
      }

      for (const w of seg.words) {
        timelineTweens.push(
          `tl.fromTo('#rw-${seg.index}-${w.index}', { opacity: 0.26, scale: 0.96 }, { opacity: 1, scale: 1, ease: '${entryEase}', duration: 0.14 }, ${fmt(w.startSec)});`,
        );
        timelineTweens.push(
          `tl.fromTo('#rwa-${seg.index}-${w.index}', { opacity: 0 }, { opacity: 1, ease: 'none', duration: 0.04 }, ${fmt(w.startSec)});`,
        );
        timelineTweens.push(
          `tl.fromTo('#rwa-${seg.index}-${w.index}', { opacity: 1 }, { opacity: 0, ease: 'none', duration: 0.06, immediateRender: false }, ${fmt(w.endSec)});`,
        );
      }

      cumulativeY += paraHeight;
    }

    timelineTweens.push(
      `tl.fromTo('#reading-card', { opacity: 0, y: 36, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, ease: '${entryEase}', duration: ${fmt(entryDur)} }, 0);`,
    );

    contentHtml = `
      <div id="reading-stage" class="stage-center">
        <article id="reading-card" class="reddit-card reading-card">
          <header class="reddit-header">
            <div class="reddit-brand">
              ${avatarSvg}
              <div class="reddit-meta">
                <div class="reddit-sub">${subreddit}</div>
                <div class="reddit-author">${author}</div>
              </div>
            </div>
            <span class="reddit-badge">THREAD</span>
          </header>
          <h1 class="reading-title">${hookTitle}</h1>
          <div class="card-divider"></div>
          <div id="card-scroll-viewport" class="card-scroll-viewport" style="height:${viewportHeight}px;">
            <div id="card-scroll-track" class="card-scroll-track">
              ${paraHtmlList.join('\n')}
            </div>
          </div>
          <footer class="reddit-footer">
            <span class="reddit-stat">⬆ ${upsLabel}</span>
            <span class="reddit-stat">💬 ${commentsLabel}</span>
          </footer>
        </article>
      </div>
    `;
  }

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, initial-scale=1.0" />
  <title>${escapeHtml(script.title || 'Dope Reddit Story')}</title>
  <script src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/@hyperframes/core@${HYPERFRAMES_VERSION}/dist/hyperframe.runtime.iife.js"></script>
  <style>
    :root {
      --accent: ${safeAccent};
      --accent-glow: ${accentGlow};
      --accent-soft: ${accentSoftBg};
      --card-bg: ${cardBg};
      --card-border: ${cardBorder};
      --card-text: ${cardText};
      --card-muted: ${cardMuted};
      --card-divider: ${cardDivider};
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html, body {
      width: ${width}px;
      height: ${height}px;
      overflow: hidden;
      background: #020617;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }

    #root {
      position: relative;
      width: ${width}px;
      height: ${height}px;
      overflow: hidden;
      background: #020617;
    }

    #scene-camera {
      position: absolute;
      inset: 0;
      transform-origin: center center;
      will-change: transform;
    }

    .bg-media {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .bg-solid-dark {
      position: absolute;
      inset: 0;
      background: radial-gradient(circle at 50% 25%, #0f172a 0%, #020617 72%);
    }

    /* Overlays */
    .dim-overlay {
      position: absolute;
      inset: 0;
      background: rgba(2, 6, 23, ${fmt(dimAlpha)});
      pointer-events: none;
    }

    .vignette-overlay {
      position: absolute;
      inset: 0;
      background: radial-gradient(circle at center, transparent 42%, rgba(2, 6, 23, 0.78) 100%);
      pointer-events: none;
    }

    /* Stages */
    .stage-center {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: ${isPortrait ? '96px 64px' : '64px 140px'};
      pointer-events: none;
    }

    /* Reddit Glassmorphism Card */
    .reddit-card {
      width: 100%;
      max-width: ${isPortrait ? '940px' : '1280px'};
      background: var(--card-bg);
      border: 2px solid var(--card-border);
      border-radius: 34px;
      padding: ${isPortrait ? '44px' : '38px 46px'};
      color: var(--card-text);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      box-shadow: 0 32px 80px rgba(0, 0, 0, 0.52), 0 0 0 1px rgba(255, 255, 255, 0.06) inset;
      will-change: transform, opacity;
    }

    .reddit-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 26px;
    }

    .reddit-brand {
      display: flex;
      align-items: center;
      gap: 16px;
      min-width: 0;
    }

    .reddit-meta {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .reddit-sub {
      font-size: ${isPortrait ? '30px' : '26px'};
      font-weight: 800;
      color: #FF4500;
      letter-spacing: -0.02em;
    }

    .reddit-author {
      font-size: ${isPortrait ? '22px' : '19px'};
      font-weight: 600;
      color: var(--card-muted);
    }

    .reddit-badge {
      padding: 8px 18px;
      border-radius: 9999px;
      background: var(--accent-soft);
      border: 1px solid var(--accent-glow);
      color: var(--accent);
      font-size: 18px;
      font-weight: 800;
      letter-spacing: 0.08em;
    }

    .hook-body {
      font-size: ${isPortrait ? '54px' : '46px'};
      line-height: 1.24;
      font-weight: 900;
      letter-spacing: -0.025em;
      color: var(--card-text);
      margin-bottom: 32px;
    }

    .reading-title {
      font-size: ${isPortrait ? '42px' : '34px'};
      line-height: 1.22;
      font-weight: 900;
      letter-spacing: -0.02em;
      color: var(--card-text);
      margin-bottom: 20px;
    }

    .card-divider {
      height: 2px;
      width: 100%;
      background: var(--card-divider);
      margin-bottom: 24px;
    }

    .card-scroll-viewport {
      position: relative;
      overflow: hidden;
      width: 100%;
      margin-bottom: 24px;
    }

    .card-scroll-track {
      position: relative;
      will-change: transform;
    }

    .card-para {
      font-size: ${isPortrait ? '40px' : '32px'};
      line-height: 1.45;
      font-weight: 700;
      color: var(--card-text);
      margin-bottom: 30px;
      will-change: transform, opacity;
    }

    .reddit-footer {
      display: flex;
      align-items: center;
      gap: 28px;
      padding-top: 20px;
      border-top: 1px solid var(--card-divider);
      font-size: ${isPortrait ? '26px' : '22px'};
      font-weight: 800;
      color: var(--card-muted);
    }

    .reddit-stat {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    /* Word Highlight Layers (GPU opacity only) */
    .word-slot {
      position: relative;
      display: inline-block;
      margin-right: 0.12em;
      transform-origin: center bottom;
      will-change: transform, opacity;
    }

    .word-base {
      display: inline-block;
    }

    .word-active {
      position: absolute;
      inset: 0;
      color: var(--accent);
      text-shadow: 0 0 24px var(--accent-glow);
      opacity: 0;
      pointer-events: none;
      will-change: opacity;
    }

    /* Top Pill in Hook+Captions mode */
    .subreddit-pill {
      position: absolute;
      top: ${isPortrait ? '130px' : '74px'};
      left: 50%;
      transform: translateX(-50%);
      display: inline-flex;
      align-items: center;
      gap: 12px;
      padding: 14px 30px;
      border-radius: 9999px;
      background: rgba(15, 23, 42, 0.78);
      border: 2px solid rgba(255, 255, 255, 0.18);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      color: #FFFFFF;
      font-size: ${isPortrait ? '28px' : '24px'};
      font-weight: 800;
      letter-spacing: -0.01em;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
      opacity: 0;
      will-change: transform, opacity;
    }

    .pill-dot {
      width: 14px;
      height: 14px;
      border-radius: 9999px;
      background: #FF4500;
      box-shadow: 0 0 14px #FF4500;
    }

    /* Captions */
    .caption-chunk {
      position: absolute;
      left: ${isPortrait ? '56px' : '150px'};
      right: ${isPortrait ? '56px' : '150px'};
      text-align: center;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      align-items: center;
      gap: ${isPortrait ? '14px 20px' : '12px 22px'};
      opacity: 0;
      will-change: transform, opacity;
    }

    .cap-word {
      position: relative;
      display: inline-block;
      font-size: ${isPortrait ? '74px' : '68px'};
      line-height: 1.12;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: -0.02em;
      transform-origin: center center;
      will-change: transform;
    }

    .cap-word-base {
      display: inline-block;
      color: #FFFFFF;
      text-shadow: 0 8px 26px rgba(0, 0, 0, 0.92), 0 0 3px #000000;
    }

    .cap-word-active {
      position: absolute;
      inset: 0;
      color: var(--accent);
      text-shadow: 0 0 32px var(--accent-glow), 0 8px 24px rgba(0, 0, 0, 0.9);
      opacity: 0;
      pointer-events: none;
      will-change: opacity;
    }

    /* Footer Progress Bar */
    .hf-progress-track {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 10px;
      background: rgba(255, 255, 255, 0.14);
      z-index: 40;
    }

    #hf-progress-bar {
      width: 100%;
      height: 100%;
      background: var(--accent);
      box-shadow: 0 0 22px var(--accent-glow);
      transform-origin: left center;
      transform: scaleX(0);
      will-change: transform;
    }
  </style>
</head>
<body>
  <div id="root" data-composition-id="${HYPERFRAMES_COMPOSITION_ID}" data-start="0" data-duration="${durationStr}" data-width="${width}" data-height="${height}">
    <div id="scene-camera">
      ${bgHtml}
      <div class="dim-overlay"></div>
      <div class="vignette-overlay"></div>
      ${contentHtml}
    </div>
    ${audioHtml}
    ${sfxAudioHtml}
    <div class="hf-progress-track">
      <div id="hf-progress-bar"></div>
    </div>
  </div>
  <script>
    window.__timelines = window.__timelines || {};
    const tl = gsap.timeline({ paused: true });
    ${timelineTweens.join('\n    ')}
    window.__timelines['${HYPERFRAMES_COMPOSITION_ID}'] = tl;
  </script>
</body>
</html>`;
}

export function buildHyperframesProjectJson(): string {
  const projectConfig = {
    $schema: `https://unpkg.com/@hyperframes/core@${HYPERFRAMES_VERSION}/schema/hyperframes.schema.json`,
    registry: 'https://unpkg.com/@hyperframes/core',
    paths: {
      entry: 'index.html',
      assets: 'assets',
      output: 'output',
    },
    media: {
      autoDiscover: true,
      audioTrack: 2,
      videoTrack: 0,
    },
  };
  return JSON.stringify(projectConfig, null, 2);
}

export async function exportHyperframesZip(
  params: ExportHyperframesZipParams,
): Promise<Blob> {
  const audioFilename = params.audioBlob
    ? params.audioFilename?.trim() || resolveHyperframesAudioFilename(params.audioBlob)
    : undefined;
  const bgFilename = params.backgroundVideoFile
    ? params.backgroundFilename?.trim() ||
      resolveHyperframesBackgroundFilename(params.backgroundVideoFile)
    : undefined;

  const sfxFilesToEmbed: Array<{ zipPath: string; data: Uint8Array }> = [];
  const zipSfxTracks: HyperframesSfxTrack[] = [];
  if (params.sfxTracks && params.sfxTracks.length > 0) {
    for (let idx = 0; idx < params.sfxTracks.length; idx += 1) {
      const track = params.sfxTracks[idx];
      if (!track.src) continue;
      try {
        const res = await fetch(track.src);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        const extMatch = (track.filename || track.src).match(/\.(mp3|wav|ogg|m4a|webm)(?:\?|$)/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : 'mp3';
        const safeName = `sfx-${idx + 1}.${ext}`;
        const zipPath = `assets/${safeName}`;
        sfxFilesToEmbed.push({ zipPath, data: new Uint8Array(buf) });
        zipSfxTracks.push({ ...track, src: zipPath });
      } catch {
        // Ignora falha individual de download de SFX no pacote .zip.
      }
    }
  }

  const html = buildHyperframesHtml({
    aspectRatio: params.aspectRatio,
    script: params.script,
    timedSegments: params.timedSegments,
    totalDurationSec: params.totalDurationSec,
    visualMode: params.visualMode,
    cardTheme: params.cardTheme,
    accentColor: params.accentColor,
    gsapStyle: params.gsapStyle,
    background: params.background,
    audioSrc: audioFilename ? `assets/${audioFilename}` : null,
    backgroundVideoSrc: bgFilename ? `assets/${bgFilename}` : null,
    sfxTracks: zipSfxTracks,
  });

  const hyperframesJson = buildHyperframesProjectJson();

  const readme = `# Dope AI Video Studio — Projeto HyperFrames

Este pacote contém a composição determinística HTML + CSS + GSAP pronta para preview e renderização em HD via **HyperFrames v${HYPERFRAMES_VERSION}**.

## Estrutura
- \`index.html\` — Composição principal (\`${params.aspectRatio}\`, estilo \`${params.gsapStyle}\`, modo \`${params.visualMode}\`)
- \`hyperframes.json\` — Manifesto do projeto HyperFrames${audioFilename ? `\n- \`assets/${audioFilename}\` — Narração` : ''}${bgFilename ? `\n- \`assets/${bgFilename}\` — Vídeo de fundo` : ''}

## Como Visualizar e Renderizar Localmente
Certifique-se de ter Node.js 18+ e FFmpeg instalados:

\`\`\`bash
# Preview interativo no navegador
npx hyperframes preview

# Renderização final em MP4 HD
npx hyperframes render -o output.mp4
\`\`\`
`;

  const files: Zippable = {
    'index.html': strToU8(html),
    'hyperframes.json': strToU8(hyperframesJson),
    'README.md': strToU8(readme),
  };

  if (params.audioBlob && audioFilename) {
    const audioBuffer = await params.audioBlob.arrayBuffer();
    files[`assets/${audioFilename}`] = new Uint8Array(audioBuffer);
  }

  if (params.backgroundVideoFile && bgFilename) {
    const bgBuffer = await params.backgroundVideoFile.arrayBuffer();
    files[`assets/${bgFilename}`] = new Uint8Array(bgBuffer);
  }

  for (const sfxFile of sfxFilesToEmbed) {
    files[sfxFile.zipPath] = sfxFile.data;
  }

  const zipped = zipSync(files, { level: 6 });
  const zipBuffer = new ArrayBuffer(zipped.byteLength);
  new Uint8Array(zipBuffer).set(zipped);
  return new Blob([zipBuffer], { type: 'application/zip' });
}
