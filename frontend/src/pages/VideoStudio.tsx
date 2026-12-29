import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { HyperframesPreviewPlayer } from '../components/studio/HyperframesPreviewPlayer';
import {
  STUDIO_LINEAR_STEPS,
  type StudioFlowStage,
  type StudioStepId,
} from '../components/studio/LinearStepper';
import {
  QuickProductionBar,
  type QuickProductionSelection,
  type QuickProductionStepId,
  type QuickProductionStepState,
} from '../components/studio/QuickProductionBar';
import {
  RedditVideoCanvas,
  type RedditVideoCanvasHandle,
} from '../components/studio/RedditVideoCanvas';
import { SoundDesignPanel } from '../components/studio/SoundDesignPanel';
import {
  StoryOriginStep,
  type StoryOriginSource,
} from '../components/studio/StoryOriginStep';
import { StudioCompletionCard } from '../components/studio/StudioCompletionCard';
import {
  ThumbnailPreviewCanvas,
  type ThumbnailPreviewCanvasHandle,
} from '../components/studio/ThumbnailPreviewCanvas';
import { ThumbnailStudioPanel } from '../components/studio/ThumbnailStudioPanel';
import {
  ACCENT_COLOR_OPTIONS,
  DURATION_OPTIONS,
  GEMINI_VOICE_OPTIONS,
  GSAP_ANIMATION_OPTIONS,
  loadCustomExternalBgPresets,
  PHASE_LABELS,
  removeCustomExternalBgPreset,
  SAMPLE_REDDIT_POST,
  SAMPLE_STUDIO_SCRIPT,
  SAMPLE_THUMBNAIL_CONCEPTS,
  saveCustomExternalBgPreset,
  TENSION_OPTIONS,
} from '../constants/backgroundPresets';
import { useCanvasVideoExporter } from '../hooks/useCanvasVideoExporter';
import { useHyperframesRenderer } from '../hooks/useHyperframesRenderer';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { api, resolveApiUrl } from '../services/api';
import type {
  AspectRatio,
  BackgroundConfig,
  BackgroundLibraryResponse,
  CustomExternalBgPreset,
  DeleteProjectResponse,
  GeneratedStudioScript,
  GeneratedThumbnailConceptsResponse,
  GenerateThumbnailConceptsRequest,
  GenerateThumbnailImageRequest,
  GsapAnimationStyle,
  HyperframesQuality,
  LocalBackgroundAsset,
  LocalSfxAsset,
  RedditCardTheme,
  RedditStoryItem,
  SavedVideoProject,
  SaveVideoProjectRequest,
  ScriptLanguage,
  ScriptPhase,
  SfxLibraryResponse,
  StudioScriptSegment,
  StudioSfxConfig,
  StudioSfxCue,
  StudioVoiceName,
  TargetDuration,
  TensionLevel,
  ThumbnailConceptVariant,
  ThumbnailModelTier,
  ThumbnailVisualSettings,
  VideoRenderEngine,
  VisualReadingMode,
} from '../types/studio.types';
import {
  buildHyperframesHtml,
  buildHyperframesProjectJson,
  exportHyperframesZip,
  resolveHyperframesAudioFilename,
  resolveHyperframesBackgroundFilename,
  type HyperframesSfxTrack,
} from '../utils/hyperframesBuilder';
import {
  buildAutoSfxCuesForScript,
  hydrateSfxCuesWithLibrary,
  resolveTimedSfxCues,
} from '../utils/sfxTimeline';
import { estimateReadingTime, normalizeSubreddit } from '../utils/redditOrigin';
import {
  buildTimedTimeline,
  computeFallbackTotalDuration,
  formatClock,
  formatCompactCount,
  getTimelineSnapshot,
} from '../utils/timelineSync';

interface VideoStudioProps {
  incomingPost: RedditStoryItem | null;
  onIncomingPostConsumed?: () => void;
  activeStage: StudioFlowStage;
  completedSteps: StudioStepId[];
  onSelectStage: (stage: StudioFlowStage) => void;
  onCompleteStepAndAdvance: (stepId: StudioStepId) => void;
  onMarkStepsCompleted: (stepIds: StudioStepId[]) => void;
  onNavigateWithCompleted: (
    targetStage: StudioFlowStage,
    stepsToMarkCompleted: StudioStepId[],
  ) => void;
  onOpenRedditTab: () => void;
  onResetFlow: () => void;
}

type StudioPreviewMode = 'video' | 'thumbnail';
type NarrationSourceMode = 'ai_tts' | 'user_mic';
type ScriptInnerTab = 'segments' | 'original';

const INITIAL_QUICK_STEPS: QuickProductionStepState[] = [
  { id: 'script', label: 'Roteiro IA', status: 'idle' },
  { id: 'concepts', label: '3 Conceitos Thumb', status: 'idle' },
  { id: 'tts', label: 'Voz Gemini TTS', status: 'idle' },
  { id: 'backdrop', label: 'Arte IA Thumb', status: 'idle' },
];

const ALL_STEP_IDS: StudioStepId[] = STUDIO_LINEAR_STEPS.map((s) => s.id);

function createSegmentId(): string {
  return `seg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function inferAudioMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.webm')) return 'audio/webm';
  return 'audio/wav';
}

function normalizeHex6(raw: string): string {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return '#C41E28';
}

function sanitizeThumbnailVariants(
  variants: ThumbnailConceptVariant[],
): ThumbnailConceptVariant[] {
  return variants.slice(0, 3).map((variant, idx) => {
    const headline = variant.headline.trim().slice(0, 160) || 'História do Reddit';
    const highlightWord = variant.highlightWord.trim().slice(0, 40);
    const badgeText = variant.badgeText.trim().slice(0, 36);
    const rawSubtext = variant.subtext.trim().slice(0, 120);
    const rawPrompt = variant.imagePrompt.trim().slice(0, 1200);
    return {
      ...variant,
      id: (variant.id || `thumb-${idx + 1}`).slice(0, 40),
      angleLabel: (variant.angleLabel || 'Sugestão').slice(0, 60),
      headline,
      highlightWord,
      badgeText,
      subtext: rawSubtext || 'Confira o desfecho completo no vídeo.',
      imagePrompt:
        rawPrompt.length >= 10
          ? rawPrompt
          : 'Minimalist atmospheric blurred background scene matching the story context, soft depth of field bokeh, subtle moody lighting, no text, no letters, no watermarks.',
      recommendedAccentHex: normalizeHex6(variant.recommendedAccentHex),
    };
  });
}

function buildSegmentsSummary(segments: StudioScriptSegment[]): string {
  const joined = segments
    .map((seg) => `${PHASE_LABELS[seg.phase]}: ${seg.displayText.trim()}`)
    .filter(Boolean)
    .join(' | ')
    .slice(0, 3000);
  return joined || 'História viral do Reddit com gancho forte e reviravolta final.';
}

export function VideoStudio({
  incomingPost,
  onIncomingPostConsumed,
  activeStage,
  completedSteps,
  onSelectStage,
  onCompleteStepAndAdvance,
  onMarkStepsCompleted,
  onNavigateWithCompleted,
  onOpenRedditTab,
  onResetFlow,
}: VideoStudioProps) {
  const [renderPreviewMode, setRenderPreviewMode] = useState<StudioPreviewMode>('video');
  const [showQuickBar, setShowQuickBar] = useState(false);
  const [showDraftsPanel, setShowDraftsPanel] = useState(false);
  const [stepValidationError, setStepValidationError] = useState('');
  const [hasConfirmedOrigin, setHasConfirmedOrigin] = useState(false);
  const [hasEditedScript, setHasEditedScript] = useState(false);
  const [scriptInnerTab, setScriptInnerTab] = useState<ScriptInnerTab>('segments');

  // Estado da história / post de origem
  const [postSubreddit, setPostSubreddit] = useState<string>(SAMPLE_REDDIT_POST.subreddit);
  const [postAuthor, setPostAuthor] = useState<string>(SAMPLE_REDDIT_POST.author);
  const [postTitle, setPostTitle] = useState<string>(SAMPLE_REDDIT_POST.title);
  const [postSelftext, setPostSelftext] = useState<string>(SAMPLE_REDDIT_POST.selftext);
  const [postUps, setPostUps] = useState<number>(SAMPLE_REDDIT_POST.ups);
  const [postComments, setPostComments] = useState<number>(SAMPLE_REDDIT_POST.num_comments);
  const [postTopComments, setPostTopComments] = useState(SAMPLE_REDDIT_POST.top_comments);

  // Opções de geração
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [targetDuration, setTargetDuration] = useState<TargetDuration>('short_60');
  const [tensionLevel, setTensionLevel] = useState<TensionLevel>('high_suspense');
  const [language, setLanguage] = useState<ScriptLanguage>('pt-BR');

  // Roteiro ativo
  const [script, setScript] = useState<GeneratedStudioScript>(SAMPLE_STUDIO_SCRIPT);
  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(undefined);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [scriptError, setScriptError] = useState('');
  const [scriptSuccess, setScriptSuccess] = useState('');

  // Visual & Background
  const [renderEngine, setRenderEngine] = useState<VideoRenderEngine>('hyperframes');
  const [gsapStyle, setGsapStyle] = useState<GsapAnimationStyle>('pop_dynamic');
  const [hyperframesQuality, setHyperframesQuality] = useState<HyperframesQuality>('standard');
  const [localBackgroundFile, setLocalBackgroundFile] = useState<File | null>(null);
  const [serverBackgrounds, setServerBackgrounds] = useState<LocalBackgroundAsset[]>([]);
  const [loadingServerBgs, setLoadingServerBgs] = useState(false);
  const [uploadingServerBg, setUploadingServerBg] = useState(false);
  const serverBgFileInputRef = useRef<HTMLInputElement | null>(null);

  // Sound Design & Biblioteca Local SFX
  const [sfxLibrary, setSfxLibrary] = useState<LocalSfxAsset[]>([]);
  const [loadingSfxLibrary, setLoadingSfxLibrary] = useState(false);
  const [sfxConfig, setSfxConfig] = useState<StudioSfxConfig>({
    enabled: true,
    autoDucking: true,
    exportSfxWav: true,
  });

  const [zipExporting, setZipExporting] = useState(false);
  const [zipError, setZipError] = useState('');
  const [hyperframesPreviewError, setHyperframesPreviewError] = useState('');
  const zipObjectUrlRef = useRef<string | null>(null);
  const zipRevokeTimerRef = useRef<number | null>(null);

  const [visualMode, setVisualMode] = useState<VisualReadingMode>('hook_card_captions');
  const [cardTheme, setCardTheme] = useState<RedditCardTheme>('dark');
  const [accentColor, setAccentColor] = useState<string>(ACCENT_COLOR_OPTIONS[0].hex);
  const [background, setBackground] = useState<BackgroundConfig>({
    type: 'none',
    dimOverlay: 0.42,
  });
  const [externalBgUrlInput, setExternalBgUrlInput] = useState('');
  const [externalBgLabelInput, setExternalBgLabelInput] = useState('');
  const [customBgPresets, setCustomBgPresets] = useState<CustomExternalBgPreset[]>(() =>
    loadCustomExternalBgPresets(),
  );
  const [corsWarning, setCorsWarning] = useState('');
  const localVideoObjectUrlRef = useRef<string | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  // Narração (AI TTS vs Microfone)
  const [narrationMode, setNarrationMode] = useState<NarrationSourceMode>('ai_tts');
  const [voiceName, setVoiceName] = useState<StudioVoiceName>(SAMPLE_STUDIO_SCRIPT.suggestedVoice);
  const [modelTier, setModelTier] = useState<'flash' | 'flash-lite'>('flash');
  const [generatingTts, setGeneratingTts] = useState(false);
  const [ttsError, setTtsError] = useState('');
  const [ttsSuccess, setTtsSuccess] = useState('');
  const [ttsAudioBlob, setTtsAudioBlob] = useState<Blob | null>(null);
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [importedAudioLabel, setImportedAudioLabel] = useState<string | null>(null);
  const [audioDurationSec, setAudioDurationSec] = useState<number>(0);
  const ttsAudioUrlRef = useRef<string | null>(null);
  const ttsAudioFileInputRef = useRef<HTMLInputElement | null>(null);
  const quickAudioFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioProbeRef = useRef<HTMLAudioElement | null>(null);

  const voiceRecorder = useVoiceRecorder();

  // Rascunhos (CRUD)
  const [drafts, setDrafts] = useState<SavedVideoProject[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftsError, setDraftsError] = useState('');
  const [draftsNotice, setDraftsNotice] = useState('');
  const [draftsLoadedOnce, setDraftsLoadedOnce] = useState(false);

  // Preview Playback
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const canvasHandleRef = useRef<RedditVideoCanvasHandle | null>(null);
  const thumbnailCanvasHandleRef = useRef<ThumbnailPreviewCanvasHandle | null>(null);
  const playRafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);

  // Thumbnails Dinâmicas
  const [thumbnailVariants, setThumbnailVariants] = useState<ThumbnailConceptVariant[]>(
    SAMPLE_THUMBNAIL_CONCEPTS,
  );
  const [activeThumbnailVariantId, setActiveThumbnailVariantId] = useState<string>(
    SAMPLE_THUMBNAIL_CONCEPTS[0].id,
  );
  const [thumbnailSettings, setThumbnailSettings] = useState<ThumbnailVisualSettings>({
    aspectRatio: '9:16',
    backdropMode: 'video_frame',
    blurPx: 16,
    dimOverlay: 0.38,
    showMetrics: true,
    accentColor: ACCENT_COLOR_OPTIONS[0].hex,
    cardTheme: 'dark',
  });
  const [thumbnailModelTier, setThumbnailModelTier] = useState<ThumbnailModelTier>('balanced');
  const [generatingThumbConcepts, setGeneratingThumbConcepts] = useState(false);
  const [generatingThumbImage, setGeneratingThumbImage] = useState(false);
  const [thumbConceptsError, setThumbConceptsError] = useState('');
  const [thumbConceptsSuccess, setThumbConceptsSuccess] = useState('');
  const [thumbImageError, setThumbImageError] = useState('');
  const [thumbImageSuccess, setThumbImageSuccess] = useState('');
  const [aiThumbnailBackdropUrl, setAiThumbnailBackdropUrl] = useState<string | null>(null);
  const [videoFrameBackdropDataUrl, setVideoFrameBackdropDataUrl] = useState<string | null>(null);
  const [customThumbnailBackdropUrl, setCustomThumbnailBackdropUrl] = useState<string | null>(null);
  const [customThumbnailLabel, setCustomThumbnailLabel] = useState<string>('');
  const aiThumbnailBackdropUrlRef = useRef<string | null>(null);
  const customThumbnailBackdropUrlRef = useRef<string | null>(null);
  const autoFrameCaptureSuppressedRef = useRef<boolean>(false);

  // Produção Rápida (1 Clique)
  const [quickSelection, setQuickSelection] = useState<QuickProductionSelection>({
    script: true,
    concepts: true,
    tts: true,
    backdrop: true,
  });
  const [quickSteps, setQuickSteps] = useState<QuickProductionStepState[]>(INITIAL_QUICK_STEPS);
  const [quickRunning, setQuickRunning] = useState(false);

  // Exportadores (HyperFrames & Fallback Canvas)
  const exporter = useCanvasVideoExporter();
  const hyperframes = useHyperframesRenderer();

  // Limpa erros de validação ao trocar de etapa
  useEffect(() => {
    setStepValidationError('');
  }, [activeStage]);

  // Áudio ativo conforme modo escolhido (ou fallback para o outro se só um existir)
  const activeAudioBlob = useMemo<Blob | null>(() => {
    if (narrationMode === 'user_mic' && voiceRecorder.audioBlob) return voiceRecorder.audioBlob;
    if (narrationMode === 'ai_tts' && ttsAudioBlob) return ttsAudioBlob;
    return ttsAudioBlob ?? voiceRecorder.audioBlob;
  }, [narrationMode, ttsAudioBlob, voiceRecorder.audioBlob]);

  const activeAudioUrl = useMemo<string | null>(() => {
    if (narrationMode === 'user_mic' && voiceRecorder.audioUrl) return voiceRecorder.audioUrl;
    if (narrationMode === 'ai_tts' && ttsAudioUrl) return ttsAudioUrl;
    return ttsAudioUrl ?? voiceRecorder.audioUrl;
  }, [narrationMode, ttsAudioUrl, voiceRecorder.audioUrl]);

  const activeAudioSourceLabel = useMemo<string>(() => {
    if (narrationMode === 'user_mic' && voiceRecorder.audioUrl) {
      return 'Sua Voz';
    }
    if (importedAudioLabel) {
      return `Arquivo Local • ${importedAudioLabel}`;
    }
    if (activeAudioUrl) {
      return `Gemini TTS • ${voiceName}`;
    }
    return 'Preview simulado (sem áudio)';
  }, [activeAudioUrl, importedAudioLabel, narrationMode, voiceName, voiceRecorder.audioUrl]);

  const activeAudioDownloadExt = useMemo<string>(() => {
    if (narrationMode === 'user_mic' && voiceRecorder.audioUrl) {
      return 'webm';
    }
    const resolved = resolveHyperframesAudioFilename(activeAudioBlob);
    const ext = resolved.split('.').pop();
    return ext || 'wav';
  }, [activeAudioBlob, narrationMode, voiceRecorder.audioUrl]);

  const fallbackDurationSec = useMemo(
    () => computeFallbackTotalDuration(script.segments),
    [script.segments],
  );

  const totalDurationSec = useMemo(() => {
    if (activeAudioUrl && audioDurationSec > 0.2) {
      return audioDurationSec;
    }
    return fallbackDurationSec;
  }, [activeAudioUrl, audioDurationSec, fallbackDurationSec]);

  const timedSegments = useMemo(
    () => buildTimedTimeline(script.segments, totalDurationSec),
    [script.segments, totalDurationSec],
  );

  const sfxAssetById = useMemo(
    () => new Map(sfxLibrary.map((asset) => [asset.id, asset])),
    [sfxLibrary],
  );

  const resolvedSfxCues = useMemo(
    () => resolveTimedSfxCues(script.sfxCues, timedSegments, totalDurationSec, sfxAssetById),
    [script.sfxCues, sfxAssetById, timedSegments, totalDurationSec],
  );

  const activeHyperframesSfxTracks = useMemo<HyperframesSfxTrack[]>(() => {
    if (!sfxConfig.enabled) return [];
    return resolvedSfxCues
      .filter((cue) => cue.enabled && cue.assetId && cue.assetUrl)
      .map((cue) => ({
        id: cue.id,
        src: resolveApiUrl(cue.assetUrl!),
        startSec: cue.resolvedStartSec,
        durationSec: 2.5,
        volume: cue.volume,
        filename: sfxAssetById.get(cue.assetId!)?.filename,
      }));
  }, [resolvedSfxCues, sfxAssetById, sfxConfig.enabled]);

  const hyperframesPreviewHtml = useMemo(
    () =>
      buildHyperframesHtml({
        aspectRatio,
        script,
        timedSegments,
        totalDurationSec,
        visualMode,
        cardTheme,
        accentColor,
        gsapStyle,
        background,
        audioSrc: activeAudioUrl,
        backgroundVideoSrc:
          background.type !== 'none' ? (background.videoUrl ?? null) : null,
        sfxTracks: activeHyperframesSfxTracks,
      }),
    [
      accentColor,
      activeAudioUrl,
      activeHyperframesSfxTracks,
      aspectRatio,
      background,
      cardTheme,
      gsapStyle,
      script,
      timedSegments,
      totalDurationSec,
      visualMode,
    ],
  );

  const snapshot = useMemo(
    () => getTimelineSnapshot(timedSegments, currentTimeSec, 6),
    [timedSegments, currentTimeSec],
  );

  const activeThumbnailVariant = useMemo<ThumbnailConceptVariant>(
    () =>
      thumbnailVariants.find((item) => item.id === activeThumbnailVariantId) ??
      thumbnailVariants[0] ??
      SAMPLE_THUMBNAIL_CONCEPTS[0],
    [activeThumbnailVariantId, thumbnailVariants],
  );

  const activeThumbnailBackdrop = useMemo<{ src: string | null; label: string }>(() => {
    if (thumbnailSettings.backdropMode === 'video_frame' && videoFrameBackdropDataUrl) {
      return { src: videoFrameBackdropDataUrl, label: 'Frame limpo do vídeo' };
    }
    if (thumbnailSettings.backdropMode === 'custom_image' && customThumbnailBackdropUrl) {
      return {
        src: customThumbnailBackdropUrl,
        label: customThumbnailLabel || 'Imagem local enviada',
      };
    }
    if (thumbnailSettings.backdropMode === 'ai_art' && aiThumbnailBackdropUrl) {
      return { src: aiThumbnailBackdropUrl, label: 'Arte IA gerada' };
    }
    if (aiThumbnailBackdropUrl) {
      return { src: aiThumbnailBackdropUrl, label: 'Arte IA gerada' };
    }
    if (videoFrameBackdropDataUrl) {
      return { src: videoFrameBackdropDataUrl, label: 'Frame limpo do vídeo' };
    }
    if (customThumbnailBackdropUrl) {
      return {
        src: customThumbnailBackdropUrl,
        label: customThumbnailLabel || 'Imagem local enviada',
      };
    }
    return { src: null, label: '' };
  }, [
    aiThumbnailBackdropUrl,
    customThumbnailBackdropUrl,
    customThumbnailLabel,
    thumbnailSettings.backdropMode,
    videoFrameBackdropDataUrl,
  ]);

  const activeTensionLabel = useMemo(
    () => TENSION_OPTIONS.find((opt) => opt.id === tensionLevel)?.label ?? tensionLevel,
    [tensionLevel],
  );

  const thumbnailRedditMeta = useMemo(
    () => ({
      subreddit: script.redditCard.subreddit || postSubreddit || 'r/stories',
      author: script.redditCard.author || postAuthor || 'u/anonimo',
      upsLabel: script.redditCard.upsLabel || formatCompactCount(postUps),
      commentsLabel: script.redditCard.commentsLabel || formatCompactCount(postComments),
    }),
    [
      postAuthor,
      postComments,
      postSubreddit,
      postUps,
      script.redditCard.author,
      script.redditCard.commentsLabel,
      script.redditCard.subreddit,
      script.redditCard.upsLabel,
    ],
  );

  // Sincroniza aspectRatio da thumbnail sempre que o formato do vídeo mudar
  useEffect(() => {
    setThumbnailSettings((prev) =>
      prev.aspectRatio === aspectRatio ? prev : { ...prev, aspectRatio },
    );
  }, [aspectRatio]);

  // Libera nova auto-captura ao trocar background ou proporção da thumbnail
  useEffect(() => {
    autoFrameCaptureSuppressedRef.current = false;
    setVideoFrameBackdropDataUrl(null);
  }, [background.type, background.videoUrl, thumbnailSettings.aspectRatio]);

  // Auto-captura inteligente do frame limpo do vídeo ao abrir etapa Thumbnail ou preview Thumbnail
  useEffect(() => {
    const isThumbnailActive =
      activeStage === 'thumbnail' ||
      (activeStage === 'render' && renderPreviewMode === 'thumbnail');
    if (!isThumbnailActive) return;
    if (videoFrameBackdropDataUrl || autoFrameCaptureSuppressedRef.current) return;

    const rafId = window.requestAnimationFrame(() => {
      const dataUrl = canvasHandleRef.current?.captureBackgroundFrameDataUrl(
        thumbnailSettings.aspectRatio,
      );
      if (dataUrl) {
        setVideoFrameBackdropDataUrl(dataUrl);
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    activeStage,
    renderPreviewMode,
    thumbnailSettings.aspectRatio,
    videoFrameBackdropDataUrl,
  ]);

  const loadSfxLibrary = useCallback(async () => {
    setLoadingSfxLibrary(true);
    try {
      const res = await api.get<SfxLibraryResponse>('/studio/sfx/library');
      setSfxLibrary(res.items);
      setScript((prev) => ({
        ...prev,
        sfxCues: hydrateSfxCuesWithLibrary(prev.sfxCues, res.items, prev.archetype),
      }));
    } catch {
      // Silencioso quando o servidor local ainda está iniciando.
    } finally {
      setLoadingSfxLibrary(false);
    }
  }, []);

  const loadServerBackgrounds = useCallback(async () => {
    setLoadingServerBgs(true);
    try {
      const res = await api.get<BackgroundLibraryResponse>('/studio/backgrounds/library');
      setServerBackgrounds(res.items);
    } catch {
      // Silencioso quando o servidor local ainda está iniciando.
    } finally {
      setLoadingServerBgs(false);
    }
  }, []);

  useEffect(() => {
    void loadSfxLibrary();
    void loadServerBackgrounds();
  }, [loadServerBackgrounds, loadSfxLibrary]);

  const handleLibraryAssetAdded = useCallback((asset: LocalSfxAsset) => {
    setSfxLibrary((prev) => [asset, ...prev.filter((item) => item.id !== asset.id)]);
  }, []);

  const handleUpdateSfxConfig = useCallback((patch: Partial<StudioSfxConfig>) => {
    setSfxConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleAutoBuildSfxCues = useCallback(() => {
    setScript((prev) => ({
      ...prev,
      sfxCues: buildAutoSfxCuesForScript(prev, sfxLibrary),
    }));
  }, [sfxLibrary]);

  const handleAddSfxCue = useCallback(() => {
    setScript((prev) => {
      const targetSeg = prev.segments[0];
      if (!targetSeg) return prev;
      const nextCue: StudioSfxCue = {
        id: `sfx-${Date.now().toString(36)}`,
        segmentId: targetSeg.id,
        trigger: 'segment_start',
        offsetSec: 0,
        category: 'whoosh',
        label: 'Novo Efeito Sonoro',
        searchQuery: 'whoosh transition',
        volume: 0.35,
        enabled: true,
      };
      return {
        ...prev,
        sfxCues: [...(prev.sfxCues ?? []), nextCue],
      };
    });
  }, []);

  const handleUpdateSfxCue = useCallback((id: string, patch: Partial<StudioSfxCue>) => {
    setScript((prev) => ({
      ...prev,
      sfxCues: (prev.sfxCues ?? []).map((cue) => (cue.id === id ? { ...cue, ...patch } : cue)),
    }));
  }, []);

  const handleRemoveSfxCue = useCallback((id: string) => {
    setScript((prev) => ({
      ...prev,
      sfxCues: (prev.sfxCues ?? []).filter((cue) => cue.id !== id),
    }));
  }, []);

  async function handleServerBackgroundUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingServerBg(true);
    setCorsWarning('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const saved = await api.postForm<LocalBackgroundAsset>('/studio/backgrounds/upload', formData);
      setServerBackgrounds((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      setLocalBackgroundFile(null);
      setBackground((prev) => ({
        ...prev,
        type: 'server_local',
        localAssetId: saved.id,
        videoUrl: resolveApiUrl(saved.url),
        videoLabel: saved.name,
      }));
    } catch (err: unknown) {
      setCorsWarning(
        err instanceof Error ? err.message : 'Falha ao salvar vídeo em media/backgrounds/.',
      );
    } finally {
      setUploadingServerBg(false);
      event.target.value = '';
    }
  }

  // Cleanup de ObjectURLs ao desmontar
  useEffect(() => {
    return () => {
      if (audioProbeRef.current) {
        audioProbeRef.current.onloadedmetadata = null;
        audioProbeRef.current.ondurationchange = null;
        audioProbeRef.current.onerror = null;
        audioProbeRef.current.removeAttribute('src');
        audioProbeRef.current = null;
      }
      if (ttsAudioUrlRef.current) {
        URL.revokeObjectURL(ttsAudioUrlRef.current);
        ttsAudioUrlRef.current = null;
      }
      if (localVideoObjectUrlRef.current) {
        URL.revokeObjectURL(localVideoObjectUrlRef.current);
        localVideoObjectUrlRef.current = null;
      }
      if (aiThumbnailBackdropUrlRef.current) {
        URL.revokeObjectURL(aiThumbnailBackdropUrlRef.current);
        aiThumbnailBackdropUrlRef.current = null;
      }
      if (customThumbnailBackdropUrlRef.current) {
        URL.revokeObjectURL(customThumbnailBackdropUrlRef.current);
        customThumbnailBackdropUrlRef.current = null;
      }
      if (zipRevokeTimerRef.current !== null) {
        window.clearTimeout(zipRevokeTimerRef.current);
        zipRevokeTimerRef.current = null;
      }
      if (zipObjectUrlRef.current) {
        URL.revokeObjectURL(zipObjectUrlRef.current);
        zipObjectUrlRef.current = null;
      }
    };
  }, []);

  // Recebe post enviado da aba RedditManager
  useEffect(() => {
    if (!incomingPost) return;
    const normalizedSub = normalizeSubreddit(incomingPost.subreddit || 'r/reddit');
    const normalizedAuthor = incomingPost.author || 'u/anonimo';
    const normalizedUps = incomingPost.ups || 0;
    const normalizedComments = incomingPost.num_comments || 0;

    setPostSubreddit(normalizedSub);
    setPostAuthor(normalizedAuthor);
    setPostTitle(incomingPost.title || '');
    setPostSelftext(incomingPost.selftext || '');
    setPostUps(normalizedUps);
    setPostComments(normalizedComments);
    setPostTopComments(incomingPost.top_comments);
    setScript((prev) => ({
      ...prev,
      title: incomingPost.title || prev.title,
      redditCard: {
        ...prev.redditCard,
        subreddit: normalizedSub,
        author: normalizedAuthor,
        upsLabel: formatCompactCount(normalizedUps),
        commentsLabel: formatCompactCount(normalizedComments),
        hookTitle: incomingPost.title || prev.redditCard.hookTitle,
      },
    }));
    setHasConfirmedOrigin(true);
    setHasEditedScript(false);
    setScriptInnerTab('segments');
    setActiveProjectId(undefined);
    setDraftsNotice('');
    setShowDraftsPanel(false);
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setScriptSuccess(
      `História "${incomingPost.title.slice(0, 60)}${incomingPost.title.length > 60 ? '...' : ''}" importada do Reddit! Clique em "Gerar Roteiro Viral com IA".`,
    );
    setScriptError('');
    setStepValidationError('');
    setRenderPreviewMode('video');
    onIncomingPostConsumed?.();
  }, [incomingPost, onIncomingPostConsumed]);

  // Reseta duração de áudio se trocar o áudio ativo
  useEffect(() => {
    if (!activeAudioUrl) {
      setAudioDurationSec(0);
    }
  }, [activeAudioUrl]);

  // Loop de playback (sincronizado ao <audio> ou relógio simulado)
  useEffect(() => {
    if (!isPlaying) {
      if (playRafRef.current !== null) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = null;
      }
      return;
    }

    const audioEl = previewAudioRef.current;
    if (activeAudioUrl && audioEl) {
      audioEl.currentTime = currentTimeSec >= totalDurationSec - 0.1 ? 0 : currentTimeSec;
      void audioEl.play().catch(() => {
        setIsPlaying(false);
      });

      const syncFromAudio = () => {
        if (!audioEl) return;
        const t = audioEl.currentTime;
        setCurrentTimeSec(t);
        if (audioEl.ended || (totalDurationSec > 0 && t >= totalDurationSec)) {
          setIsPlaying(false);
          setCurrentTimeSec(totalDurationSec);
          return;
        }
        playRafRef.current = requestAnimationFrame(syncFromAudio);
      };
      playRafRef.current = requestAnimationFrame(syncFromAudio);

      return () => {
        if (playRafRef.current !== null) {
          cancelAnimationFrame(playRafRef.current);
          playRafRef.current = null;
        }
        audioEl.pause();
      };
    }

    // Relógio simulado (sem áudio carregado)
    lastFrameTimeRef.current = performance.now();
    const tick = (now: number) => {
      const deltaSec = Math.max(0, (now - lastFrameTimeRef.current) / 1000);
      lastFrameTimeRef.current = now;
      setCurrentTimeSec((prev) => {
        const next = prev + deltaSec;
        if (next >= totalDurationSec) {
          setIsPlaying(false);
          return totalDurationSec;
        }
        return next;
      });
      playRafRef.current = requestAnimationFrame(tick);
    };
    playRafRef.current = requestAnimationFrame(tick);

    return () => {
      if (playRafRef.current !== null) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, activeAudioUrl, totalDurationSec]);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && currentTimeSec >= totalDurationSec - 0.08) {
        setCurrentTimeSec(0);
      }
      return !prev;
    });
  }, [currentTimeSec, totalDurationSec]);

  const handleScrub = useCallback(
    (nextTime: number) => {
      const clamped = Math.max(0, Math.min(totalDurationSec, nextTime));
      setCurrentTimeSec(clamped);
      if (previewAudioRef.current && activeAudioUrl) {
        try {
          previewAudioRef.current.currentTime = clamped;
        } catch {
          // Ignora se ainda carregando metadata.
        }
      }
    },
    [activeAudioUrl, totalDurationSec],
  );

  function applyStoryOrigin(story: RedditStoryItem, source: StoryOriginSource) {
    const normalizedSub = normalizeSubreddit(story.subreddit || 'r/stories');
    const normalizedAuthor = story.author || 'u/anonimo';
    const normalizedUps = story.ups || 0;
    const normalizedComments = story.num_comments || 0;

    setPostSubreddit(normalizedSub);
    setPostAuthor(normalizedAuthor);
    setPostTitle(story.title || '');
    setPostSelftext(story.selftext || '');
    setPostUps(normalizedUps);
    setPostComments(normalizedComments);
    setPostTopComments(story.top_comments);

    if (source === 'sample') {
      setScript(SAMPLE_STUDIO_SCRIPT);
      setThumbnailVariants(SAMPLE_THUMBNAIL_CONCEPTS);
      setActiveThumbnailVariantId(SAMPLE_THUMBNAIL_CONCEPTS[0].id);
      setThumbnailSettings((prev) => ({
        ...prev,
        accentColor: SAMPLE_THUMBNAIL_CONCEPTS[0].recommendedAccentHex,
      }));
      setVoiceName(SAMPLE_STUDIO_SCRIPT.suggestedVoice);
      setScriptSuccess('História e roteiro de exemplo carregados!');
    } else {
      setScript((prev) => ({
        ...prev,
        title: story.title || prev.title,
        redditCard: {
          ...prev.redditCard,
          subreddit: normalizedSub,
          author: normalizedAuthor,
          upsLabel: formatCompactCount(normalizedUps),
          commentsLabel: formatCompactCount(normalizedComments),
          hookTitle: story.title || prev.redditCard.hookTitle,
        },
      }));
      const sourceLabel = source === 'link' ? 'link do Reddit' : 'biblioteca local';
      setScriptSuccess(
        `História "${story.title.slice(0, 60)}${story.title.length > 60 ? '...' : ''}" confirmada (${sourceLabel})!`,
      );
    }

    setActiveProjectId(undefined);
    setHasEditedScript(false);
    setHasConfirmedOrigin(true);
    setScriptInnerTab('segments');
    setDraftsNotice('');
    setShowDraftsPanel(false);
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setScriptError('');
    setStepValidationError('');
    setRenderPreviewMode('video');
    onCompleteStepAndAdvance('origin');
  }

  function handleLoadSampleStory() {
    setPostSubreddit(SAMPLE_REDDIT_POST.subreddit);
    setPostAuthor(SAMPLE_REDDIT_POST.author);
    setPostTitle(SAMPLE_REDDIT_POST.title);
    setPostSelftext(SAMPLE_REDDIT_POST.selftext);
    setPostUps(SAMPLE_REDDIT_POST.ups);
    setPostComments(SAMPLE_REDDIT_POST.num_comments);
    setPostTopComments(SAMPLE_REDDIT_POST.top_comments);
    setScript(SAMPLE_STUDIO_SCRIPT);
    setThumbnailVariants(SAMPLE_THUMBNAIL_CONCEPTS);
    setActiveThumbnailVariantId(SAMPLE_THUMBNAIL_CONCEPTS[0].id);
    setThumbnailSettings((prev) => ({
      ...prev,
      accentColor: SAMPLE_THUMBNAIL_CONCEPTS[0].recommendedAccentHex,
    }));
    setVoiceName(SAMPLE_STUDIO_SCRIPT.suggestedVoice);
    setActiveProjectId(undefined);
    setHasConfirmedOrigin(true);
    setHasEditedScript(false);
    setDraftsNotice('');
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setScriptError('');
    setStepValidationError('');
    setScriptSuccess('História e roteiro de exemplo carregados!');
  }

  const requestGeneratedScript = useCallback(async (): Promise<GeneratedStudioScript> => {
    if (!postTitle.trim()) {
      throw new Error('Informe ao menos o título da história antes de gerar o roteiro.');
    }

    const sanitizedComments = postTopComments
      ?.filter((c) => c.author.trim().length > 0 && c.body.trim().length > 0)
      .slice(0, 5)
      .map((c) => ({
        author: c.author.trim().slice(0, 120),
        body: c.body.trim().slice(0, 800),
        ups: Math.max(0, Math.floor(c.ups || 0)),
      }));

    const generated = await api.post<GeneratedStudioScript>('/studio/generate-script', {
      post: {
        subreddit: (postSubreddit.trim() || 'r/stories').slice(0, 100),
        title: postTitle.trim().slice(0, 400),
        author: (postAuthor.trim() || 'u/anonimo').slice(0, 120),
        ups: Math.max(0, Math.floor(postUps || 0)),
        num_comments: Math.max(0, Math.floor(postComments || 0)),
        selftext: postSelftext.trim() ? postSelftext.trim().slice(0, 12000) : undefined,
        top_comments:
          sanitizedComments && sanitizedComments.length > 0 ? sanitizedComments : undefined,
      },
      options: {
        aspectRatio,
        targetDuration,
        tensionLevel,
        language,
      },
    });

    setScript((prev) => ({
      ...generated,
      thumbnailConcepts: prev.thumbnailConcepts ?? thumbnailVariants,
    }));
    setHasEditedScript(true);
    setVoiceName(generated.suggestedVoice);
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setStepValidationError('');
    setScriptSuccess(
      `Roteiro gerado (${generated.segments.length} segmentos) com voz sugerida: ${generated.suggestedVoice}.`,
    );
    return generated;
  }, [
    aspectRatio,
    language,
    postAuthor,
    postComments,
    postSelftext,
    postSubreddit,
    postTitle,
    postTopComments,
    postUps,
    targetDuration,
    tensionLevel,
    thumbnailVariants,
  ]);

  async function handleGenerateScript() {
    setGeneratingScript(true);
    setScriptError('');
    setScriptSuccess('');

    try {
      await requestGeneratedScript();
    } catch (err: unknown) {
      setScriptError(
        err instanceof Error ? err.message : 'Não foi possível gerar o roteiro via IA.',
      );
    } finally {
      setGeneratingScript(false);
    }
  }

  function handleUpdateSegment(
    id: string,
    patch: Partial<
      Pick<StudioScriptSegment, 'phase' | 'displayText' | 'ttsTranscript' | 'estimatedDurationSec'>
    >,
  ) {
    setHasEditedScript(true);
    setScript((prev) => {
      const updatedSegments = prev.segments.map((seg) =>
        seg.id === id ? { ...seg, ...patch } : seg,
      );
      const firstSeg = updatedSegments[0];
      return {
        ...prev,
        segments: updatedSegments,
        redditCard:
          firstSeg && patch.displayText !== undefined && prev.segments[0]?.id === id
            ? { ...prev.redditCard, hookTitle: firstSeg.displayText }
            : prev.redditCard,
      };
    });
  }

  function handleAddSegment() {
    setHasEditedScript(true);
    setScript((prev) => {
      if (prev.segments.length >= 12) return prev;
      return {
        ...prev,
        segments: [
          ...prev.segments,
          {
            id: createSegmentId(),
            phase: 'tension',
            displayText: 'Novo bloco de narração para manter a tensão alta...',
            ttsTranscript: 'Novo bloco de narração para manter a tensão alta...',
            estimatedDurationSec: 6,
          },
        ],
      };
    });
  }

  function handleRemoveSegment(id: string) {
    setHasEditedScript(true);
    setScript((prev) => {
      if (prev.segments.length <= 1) return prev;
      return {
        ...prev,
        segments: prev.segments.filter((s) => s.id !== id),
      };
    });
  }

  const probeAudioDuration = useCallback((url: string) => {
    if (audioProbeRef.current) {
      audioProbeRef.current.onloadedmetadata = null;
      audioProbeRef.current.ondurationchange = null;
      audioProbeRef.current.onerror = null;
      audioProbeRef.current.removeAttribute('src');
      audioProbeRef.current = null;
    }

    const probe = new Audio();
    probe.preload = 'metadata';
    audioProbeRef.current = probe;

    const cleanupProbe = () => {
      probe.onloadedmetadata = null;
      probe.ondurationchange = null;
      probe.onerror = null;
      probe.removeAttribute('src');
      if (audioProbeRef.current === probe) {
        audioProbeRef.current = null;
      }
    };

    const applyDurationIfValid = () => {
      if (
        ttsAudioUrlRef.current === url &&
        Number.isFinite(probe.duration) &&
        probe.duration > 0
      ) {
        setAudioDurationSec(probe.duration);
      }
      cleanupProbe();
    };

    probe.onloadedmetadata = () => {
      if (probe.duration === Infinity) {
        probe.ondurationchange = () => {
          if (Number.isFinite(probe.duration) && probe.duration > 0) {
            applyDurationIfValid();
          }
        };
        probe.currentTime = 1e101;
        return;
      }
      applyDurationIfValid();
    };

    probe.onerror = cleanupProbe;
    probe.src = url;
  }, []);

  const requestGeneratedTts = useCallback(
    async (targetScript: GeneratedStudioScript, targetVoice: StudioVoiceName): Promise<void> => {
      const fullTranscript = targetScript.segments
        .map((s) => s.ttsTranscript.trim() || s.displayText.trim())
        .filter(Boolean)
        .join(' ');

      if (!fullTranscript) {
        throw new Error('O roteiro está vazio. Adicione texto antes de gerar a voz.');
      }

      if (fullTranscript.length > 6000) {
        throw new Error(
          `O roteiro tem ${fullTranscript.length} caracteres (máximo permitido: 6000). Encurte alguns blocos antes de gerar a voz.`,
        );
      }

      const blob = await api.postBlob('/studio/tts', {
        transcript: fullTranscript,
        voice: targetVoice,
        style: targetScript.ttsStyleInstruction.trim().slice(0, 300) || undefined,
        modelTier,
      });

      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      if (ttsAudioUrlRef.current) {
        URL.revokeObjectURL(ttsAudioUrlRef.current);
      }
      const url = URL.createObjectURL(blob);
      ttsAudioUrlRef.current = url;
      setAudioDurationSec(0);
      setTtsAudioBlob(blob);
      setTtsAudioUrl(url);
      setImportedAudioLabel(null);
      setNarrationMode('ai_tts');
      setCurrentTimeSec(0);
      setIsPlaying(false);
      setTtsSuccess(`Narração gerada com sucesso (${targetVoice} • ${modelTier}).`);
      probeAudioDuration(url);
    },
    [modelTier, probeAudioDuration],
  );

  async function handleGenerateTts(): Promise<boolean> {
    setGeneratingTts(true);
    setTtsError('');
    setTtsSuccess('');

    try {
      await requestGeneratedTts(script, voiceName);
      return true;
    } catch (err: unknown) {
      setTtsError(err instanceof Error ? err.message : 'Erro ao gerar áudio TTS com o Gemini.');
      return false;
    } finally {
      setGeneratingTts(false);
    }
  }

  const requestThumbnailConcepts = useCallback(
    async (sourceScript: GeneratedStudioScript): Promise<ThumbnailConceptVariant[]> => {
      const titleValue = (
        sourceScript.title.trim() ||
        postTitle.trim() ||
        'História Viral do Reddit'
      ).slice(0, 200);
      const subredditValue = (
        sourceScript.redditCard.subreddit.trim() ||
        postSubreddit.trim() ||
        'r/stories'
      ).slice(0, 100);
      const authorValue = (
        sourceScript.redditCard.author.trim() ||
        postAuthor.trim() ||
        'u/anonimo'
      ).slice(0, 120);
      const hookTitleValue = (
        sourceScript.redditCard.hookTitle.trim() ||
        postTitle.trim() ||
        titleValue
      ).slice(0, 400);

      const payload: GenerateThumbnailConceptsRequest = {
        context: {
          title: titleValue,
          subreddit: subredditValue,
          author: authorValue,
          upsLabel: (sourceScript.redditCard.upsLabel || formatCompactCount(postUps)).slice(0, 40),
          commentsLabel: (
            sourceScript.redditCard.commentsLabel || formatCompactCount(postComments)
          ).slice(0, 40),
          hookTitle: hookTitleValue,
          archetype: sourceScript.archetype,
          tensionLevel,
          aspectRatio: thumbnailSettings.aspectRatio,
          language,
          accentColor: thumbnailSettings.accentColor.slice(0, 20),
          cardTheme: thumbnailSettings.cardTheme,
          segmentsSummary: buildSegmentsSummary(sourceScript.segments),
        },
      };

      const response = await api.post<GeneratedThumbnailConceptsResponse>(
        '/studio/generate-thumbnail-concepts',
        payload,
      );

      if (!Array.isArray(response.variants) || response.variants.length === 0) {
        throw new Error('A IA não retornou variações válidas de thumbnail.');
      }

      const sanitized = sanitizeThumbnailVariants(response.variants);
      setThumbnailVariants(sanitized);
      setActiveThumbnailVariantId(sanitized[0].id);
      setThumbnailSettings((prev) => ({
        ...prev,
        accentColor: sanitized[0].recommendedAccentHex,
      }));
      setScript((prev) => ({
        ...prev,
        thumbnailConcepts: sanitized,
      }));
      setThumbConceptsSuccess(
        `${sanitized.length} variações dinâmicas (A/B/C) geradas com sucesso!`,
      );
      return sanitized;
    },
    [
      language,
      postAuthor,
      postComments,
      postSubreddit,
      postTitle,
      postUps,
      tensionLevel,
      thumbnailSettings.accentColor,
      thumbnailSettings.aspectRatio,
      thumbnailSettings.cardTheme,
    ],
  );

  async function handleGenerateThumbnailConcepts() {
    setGeneratingThumbConcepts(true);
    setThumbConceptsError('');
    setThumbConceptsSuccess('');

    try {
      await requestThumbnailConcepts(script);
    } catch (err: unknown) {
      setThumbConceptsError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar os conceitos de thumbnail.',
      );
    } finally {
      setGeneratingThumbConcepts(false);
    }
  }

  const requestThumbnailAiImage = useCallback(
    async (
      promptText: string,
      targetRatio: AspectRatio,
      tier: ThumbnailModelTier,
    ): Promise<void> => {
      const sanitizedPrompt = promptText.trim().slice(0, 1200);
      if (sanitizedPrompt.length < 10) {
        throw new Error(
          'O prompt visual deve ter pelo menos 10 caracteres antes de gerar a arte IA.',
        );
      }

      const payload: GenerateThumbnailImageRequest = {
        prompt: sanitizedPrompt,
        aspectRatio: targetRatio,
        modelTier: tier,
      };

      const blob = await api.postBlob('/studio/generate-thumbnail-image', payload);
      if (aiThumbnailBackdropUrlRef.current) {
        URL.revokeObjectURL(aiThumbnailBackdropUrlRef.current);
      }
      const objectUrl = URL.createObjectURL(blob);
      aiThumbnailBackdropUrlRef.current = objectUrl;
      setAiThumbnailBackdropUrl(objectUrl);
      setThumbnailSettings((prev) => ({
        ...prev,
        backdropMode: 'ai_art',
      }));
      setThumbImageSuccess(
        `Arte de fundo IA gerada (${tier === 'balanced' ? 'Balanced' : 'Fast'} • ${targetRatio}).`,
      );
    },
    [],
  );

  async function handleGenerateThumbnailImage() {
    setGeneratingThumbImage(true);
    setThumbImageError('');
    setThumbImageSuccess('');

    try {
      await requestThumbnailAiImage(
        activeThumbnailVariant.imagePrompt,
        thumbnailSettings.aspectRatio,
        thumbnailModelTier,
      );
    } catch (err: unknown) {
      setThumbImageError(err instanceof Error ? err.message : 'Erro ao gerar arte de fundo IA.');
    } finally {
      setGeneratingThumbImage(false);
    }
  }

  function handleSelectThumbnailVariant(variantId: string) {
    setActiveThumbnailVariantId(variantId);
    const chosen = thumbnailVariants.find((v) => v.id === variantId);
    if (chosen) {
      setThumbnailSettings((prev) => ({
        ...prev,
        accentColor: chosen.recommendedAccentHex,
      }));
    }
  }

  function handleUpdateThumbnailVariant(
    variantId: string,
    patch: Partial<
      Pick<
        ThumbnailConceptVariant,
        'headline' | 'highlightWord' | 'badgeText' | 'subtext' | 'layoutPreset' | 'imagePrompt'
      >
    >,
  ) {
    setThumbnailVariants((prev) => {
      const updated = prev.map((item) => (item.id === variantId ? { ...item, ...patch } : item));
      setScript((prevScript) => ({
        ...prevScript,
        thumbnailConcepts: updated,
      }));
      return updated;
    });
  }

  function handleUpdateThumbnailSettings(patch: Partial<ThumbnailVisualSettings>) {
    setThumbnailSettings((prev) => ({ ...prev, ...patch }));
  }

  function handleCaptureVideoFrameForThumbnail() {
    setThumbImageError('');
    setThumbImageSuccess('');

    const handle = canvasHandleRef.current;
    if (!handle) {
      setThumbImageError('O canvas de vídeo ainda não está pronto para captura.');
      return;
    }

    const dataUrl = handle.captureBackgroundFrameDataUrl(thumbnailSettings.aspectRatio);
    if (!dataUrl) {
      setThumbImageError('Não foi possível capturar o frame atual do background.');
      return;
    }

    autoFrameCaptureSuppressedRef.current = false;
    setVideoFrameBackdropDataUrl(dataUrl);
    setThumbnailSettings((prev) => ({
      ...prev,
      backdropMode: 'video_frame',
    }));
    setThumbImageSuccess('Frame limpo do vídeo aplicado em blur no fundo da thumbnail!');
  }

  function handleUploadCustomThumbnailImage(file: File) {
    setThumbImageError('');
    setThumbImageSuccess('');

    if (customThumbnailBackdropUrlRef.current) {
      URL.revokeObjectURL(customThumbnailBackdropUrlRef.current);
    }
    const objectUrl = URL.createObjectURL(file);
    customThumbnailBackdropUrlRef.current = objectUrl;
    setCustomThumbnailBackdropUrl(objectUrl);
    setCustomThumbnailLabel(file.name);
    setThumbnailSettings((prev) => ({
      ...prev,
      backdropMode: 'custom_image',
    }));
    setThumbImageSuccess(`Imagem local "${file.name}" aplicada como fundo.`);
  }

  function handleClearThumbnailBackdrop() {
    setThumbImageError('');
    setThumbImageSuccess('');
    autoFrameCaptureSuppressedRef.current = true;

    if (aiThumbnailBackdropUrlRef.current) {
      URL.revokeObjectURL(aiThumbnailBackdropUrlRef.current);
      aiThumbnailBackdropUrlRef.current = null;
    }
    if (customThumbnailBackdropUrlRef.current) {
      URL.revokeObjectURL(customThumbnailBackdropUrlRef.current);
      customThumbnailBackdropUrlRef.current = null;
    }
    setAiThumbnailBackdropUrl(null);
    setCustomThumbnailBackdropUrl(null);
    setCustomThumbnailLabel('');
    setVideoFrameBackdropDataUrl(null);
  }

  function handleDownloadThumbnail(format: 'png' | 'jpeg') {
    setThumbImageError('');
    const baseName = `${script.redditCard.subreddit || 'reddit'}-${activeThumbnailVariant.angle}`;
    thumbnailCanvasHandleRef.current?.downloadThumbnail(format, baseName);
  }

  function handleToggleQuickStep(stepId: QuickProductionStepId) {
    setQuickSelection((prev) => ({
      ...prev,
      [stepId]: !prev[stepId],
    }));
  }

  async function handleRunQuickProduction() {
    if (quickRunning) return;

    setQuickRunning(true);
    setScriptError('');
    setTtsError('');
    setThumbConceptsError('');
    setThumbImageError('');

    if (activeStage === 'origin') {
      setHasConfirmedOrigin(true);
      onMarkStepsCompleted(['origin']);
    }

    const updateStep = (
      id: QuickProductionStepId,
      status: QuickProductionStepState['status'],
      errorMessage?: string,
    ) => {
      setQuickSteps((prev) =>
        prev.map((step) => (step.id === id ? { ...step, status, errorMessage } : step)),
      );
    };

    setQuickSteps(
      INITIAL_QUICK_STEPS.map((step) => ({
        ...step,
        status: 'idle',
        errorMessage: undefined,
      })),
    );

    let workingScript: GeneratedStudioScript = script;
    let workingVoice: StudioVoiceName = voiceName;
    let workingVariant: ThumbnailConceptVariant = activeThumbnailVariant;

    try {
      if (quickSelection.script) {
        updateStep('script', 'running');
        setGeneratingScript(true);
        try {
          const generated = await requestGeneratedScript();
          workingScript = generated;
          workingVoice = generated.suggestedVoice;
          updateStep('script', 'done');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Falha ao gerar roteiro.';
          setScriptError(msg);
          updateStep('script', 'error', msg);
        } finally {
          setGeneratingScript(false);
        }
      }

      if (quickSelection.concepts) {
        updateStep('concepts', 'running');
        setGeneratingThumbConcepts(true);
        try {
          const variants = await requestThumbnailConcepts(workingScript);
          if (variants[0]) {
            workingVariant = variants[0];
          }
          updateStep('concepts', 'done');
        } catch (err: unknown) {
          const msg =
            err instanceof Error ? err.message : 'Falha ao gerar conceitos de thumbnail.';
          setThumbConceptsError(msg);
          updateStep('concepts', 'error', msg);
        } finally {
          setGeneratingThumbConcepts(false);
        }
      }

      if (quickSelection.tts) {
        updateStep('tts', 'running');
        setGeneratingTts(true);
        try {
          await requestGeneratedTts(workingScript, workingVoice);
          updateStep('tts', 'done');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Falha ao gerar voz TTS.';
          setTtsError(msg);
          updateStep('tts', 'error', msg);
        } finally {
          setGeneratingTts(false);
        }
      }

      if (quickSelection.backdrop) {
        updateStep('backdrop', 'running');
        setGeneratingThumbImage(true);
        try {
          await requestThumbnailAiImage(
            workingVariant.imagePrompt,
            thumbnailSettings.aspectRatio,
            thumbnailModelTier,
          );
          updateStep('backdrop', 'done');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Falha ao gerar arte de fundo IA.';
          setThumbImageError(msg);
          updateStep('backdrop', 'error', msg);
        } finally {
          setGeneratingThumbImage(false);
        }
      }
    } finally {
      setQuickRunning(false);
    }
  }

  function handleLocalAudioUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const normalizedMime = file.type.toLowerCase();
    const hasAudioMime = normalizedMime.startsWith('audio/');
    const hasSupportedExt = /\.(wav|mp3|m4a|ogg|webm)$/i.test(file.name);

    if (file.size === 0 || (!hasAudioMime && !hasSupportedExt)) {
      setTtsError(
        'Arquivo inválido. Selecione um áudio local nos formatos .wav, .mp3, .m4a, .ogg ou .webm.',
      );
      setTtsSuccess('');
      e.target.value = '';
      return;
    }

    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    if (ttsAudioUrlRef.current) {
      URL.revokeObjectURL(ttsAudioUrlRef.current);
      ttsAudioUrlRef.current = null;
    }

    const audioFile = file.type
      ? file
      : new File([file], file.name, {
          type: inferAudioMimeFromFilename(file.name),
          lastModified: file.lastModified,
        });

    const url = URL.createObjectURL(audioFile);
    ttsAudioUrlRef.current = url;
    setAudioDurationSec(0);
    setTtsAudioBlob(audioFile);
    setTtsAudioUrl(url);
    setImportedAudioLabel(file.name);
    setNarrationMode('ai_tts');
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setTtsError('');
    setTtsSuccess(`Áudio local "${file.name}" carregado e sincronizado ao roteiro.`);
    probeAudioDuration(url);
    e.target.value = '';
  }

  function handleClearTtsAudio() {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    if (audioProbeRef.current) {
      audioProbeRef.current.onloadedmetadata = null;
      audioProbeRef.current.ondurationchange = null;
      audioProbeRef.current.onerror = null;
      audioProbeRef.current.removeAttribute('src');
      audioProbeRef.current = null;
    }
    if (ttsAudioUrlRef.current) {
      URL.revokeObjectURL(ttsAudioUrlRef.current);
      ttsAudioUrlRef.current = null;
    }
    setTtsAudioBlob(null);
    setTtsAudioUrl(null);
    setImportedAudioLabel(null);
    setAudioDurationSec(0);
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setTtsSuccess('');
    setTtsError('');
  }

  function handleClearBackgroundVideo() {
    setCorsWarning('');
    setLocalBackgroundFile(null);
    if (localVideoObjectUrlRef.current) {
      URL.revokeObjectURL(localVideoObjectUrlRef.current);
      localVideoObjectUrlRef.current = null;
    }
    setBackground((prev) => ({
      ...prev,
      type: 'none',
      videoUrl: undefined,
      videoLabel: undefined,
      localAssetId: undefined,
    }));
  }

  function handleLocalBackgroundUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (localVideoObjectUrlRef.current) {
      URL.revokeObjectURL(localVideoObjectUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    localVideoObjectUrlRef.current = url;
    setLocalBackgroundFile(file);
    setCorsWarning('');
    setBackground((prev) => ({
      ...prev,
      type: 'local_file',
      videoUrl: url,
      videoLabel: file.name,
    }));
    event.target.value = '';
  }

  function handleSaveExternalBgPreset() {
    const url = externalBgUrlInput.trim();
    if (!url) return;
    const updated = saveCustomExternalBgPreset(externalBgLabelInput || 'Loop Externo', url);
    setCustomBgPresets(updated);
    setLocalBackgroundFile(null);
    setCorsWarning('');
    setBackground((prev) => ({
      ...prev,
      type: 'external_url',
      videoUrl: url,
      videoLabel: externalBgLabelInput.trim() || 'Loop Externo',
    }));
    setExternalBgLabelInput('');
    setExternalBgUrlInput('');
  }

  function handleRemoveExternalPreset(id: string) {
    setCustomBgPresets(removeCustomExternalBgPreset(id));
  }

  const handleCorsFallback = useCallback(() => {
    setCorsWarning(
      'Este vídeo externo bloqueou leitura CORS no Canvas. Usando fundo escuro neutro para manter o preview e a exportação funcionando.',
    );
  }, []);

  const loadDrafts = useCallback(async () => {
    setLoadingDrafts(true);
    setDraftsError('');
    try {
      const list = await api.get<SavedVideoProject[]>('/studio/projects');
      setDrafts(list);
      setDraftsLoadedOnce(true);
    } catch (err: unknown) {
      setDraftsError(
        err instanceof Error
          ? `${err.message} (verifique se a migration do banco foi aplicada).`
          : 'Não foi possível carregar os rascunhos salvos.',
      );
    } finally {
      setLoadingDrafts(false);
    }
  }, []);

  useEffect(() => {
    if (showDraftsPanel && !draftsLoadedOnce && !loadingDrafts) {
      void loadDrafts();
    }
  }, [draftsLoadedOnce, showDraftsPanel, loadDrafts, loadingDrafts]);

  async function handleSaveDraft() {
    setSavingDraft(true);
    setDraftsError('');
    setDraftsNotice('');

    const normalizedScript: GeneratedStudioScript = {
      ...script,
      title: (script.title.trim() || postTitle.trim() || 'Projeto sem título').slice(0, 200),
      ttsStyleInstruction: script.ttsStyleInstruction.slice(0, 300),
      redditCard: {
        ...script.redditCard,
        subreddit: (script.redditCard.subreddit || postSubreddit || 'r/stories').slice(0, 100),
        author: (script.redditCard.author.trim() || postAuthor.trim() || 'u/anonimo').slice(0, 120),
        upsLabel: (script.redditCard.upsLabel.trim() || '0').slice(0, 30),
        commentsLabel: (script.redditCard.commentsLabel.trim() || '0').slice(0, 30),
        hookTitle: (
          script.redditCard.hookTitle.trim() ||
          postTitle.trim() ||
          'História viral do Reddit'
        ).slice(0, 300),
      },
      segments: script.segments.slice(0, 12).map((seg) => ({
        ...seg,
        displayText: seg.displayText.slice(0, 2500),
        ttsTranscript: seg.ttsTranscript.slice(0, 3000),
      })),
      thumbnailConcepts: sanitizeThumbnailVariants(thumbnailVariants),
    };

    const payload: SaveVideoProjectRequest = {
      ...(activeProjectId ? { id: activeProjectId } : {}),
      title: normalizedScript.title,
      subreddit: normalizedScript.redditCard.subreddit,
      aspectRatio,
      visualMode,
      voiceName,
      scriptData: normalizedScript,
    };

    try {
      const saved = await api.post<SavedVideoProject>('/studio/projects', payload);
      setActiveProjectId(saved.id);
      setDrafts((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      setDraftsNotice(`Rascunho "${saved.title}" salvo com sucesso!`);
    } catch (err: unknown) {
      setDraftsError(
        err instanceof Error
          ? `${err.message} (se o banco ainda não estiver migrado, execute as migrations Prisma).`
          : 'Falha ao salvar rascunho no servidor.',
      );
    } finally {
      setSavingDraft(false);
    }
  }

  function handleOpenDraft(project: SavedVideoProject) {
    const restoredConcepts =
      Array.isArray(project.scriptData.thumbnailConcepts) &&
      project.scriptData.thumbnailConcepts.length > 0
        ? sanitizeThumbnailVariants(project.scriptData.thumbnailConcepts)
        : SAMPLE_THUMBNAIL_CONCEPTS;

    setActiveProjectId(project.id);
    setScript({
      ...project.scriptData,
      thumbnailConcepts: restoredConcepts,
    });
    setThumbnailVariants(restoredConcepts);
    setActiveThumbnailVariantId(restoredConcepts[0].id);
    setThumbnailSettings((prev) => ({
      ...prev,
      aspectRatio: project.aspectRatio,
      accentColor: restoredConcepts[0].recommendedAccentHex,
    }));
    setAspectRatio(project.aspectRatio);
    setVisualMode(project.visualMode);
    setVoiceName(project.voiceName);
    setPostSubreddit(project.subreddit);
    setPostAuthor(project.scriptData.redditCard.author || 'u/anonimo');
    setPostTitle(project.scriptData.redditCard.hookTitle || project.title);
    setPostSelftext('');
    setPostTopComments(undefined);
    setHasConfirmedOrigin(true);
    setHasEditedScript(true);
    setScriptInnerTab('segments');
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setDraftsNotice(`Rascunho "${project.title}" aberto no editor.`);
    setShowDraftsPanel(false);
    setRenderPreviewMode('video');
    onNavigateWithCompleted('script', ['origin']);
  }

  async function handleDeleteDraft(id: string) {
    setDraftsError('');
    setDraftsNotice('');
    try {
      await api.delete<DeleteProjectResponse>(`/studio/projects/${id}`);
      setDrafts((prev) => prev.filter((item) => item.id !== id));
      if (activeProjectId === id) {
        setActiveProjectId(undefined);
      }
      setDraftsNotice('Rascunho excluído.');
    } catch (err: unknown) {
      setDraftsError(err instanceof Error ? err.message : 'Não foi possível excluir o rascunho.');
    }
  }

  const handleHyperframesPreviewError = useCallback((message: string) => {
    setHyperframesPreviewError(message);
  }, []);

  async function handleStartHyperframesRender() {
    setIsPlaying(false);
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    setZipError('');

    const audioFilename = activeAudioBlob
      ? resolveHyperframesAudioFilename(activeAudioBlob)
      : undefined;
    const requestedBgAsset =
      background.type === 'server_local' && background.localAssetId
        ? serverBackgrounds.find((item) => item.id === background.localAssetId)
        : undefined;
    const attachedBgFile = background.type === 'local_file' ? localBackgroundFile : null;
    const bgFilename = attachedBgFile
      ? resolveHyperframesBackgroundFilename(attachedBgFile)
      : requestedBgAsset?.filename;

    const renderHtml = buildHyperframesHtml({
      aspectRatio,
      script,
      timedSegments,
      totalDurationSec,
      visualMode,
      cardTheme,
      accentColor,
      gsapStyle,
      background,
      audioSrc: audioFilename ? `assets/${audioFilename}` : null,
      backgroundVideoSrc: bgFilename
        ? `assets/${bgFilename}`
        : background.type === 'external_url'
          ? (background.videoUrl ?? null)
          : null,
    });

    const sfxTracksForBackend = sfxConfig.enabled
      ? resolvedSfxCues
          .filter((cue) => cue.enabled && cue.assetId)
          .map((cue) => ({
            assetId: cue.assetId!,
            startSec: cue.resolvedStartSec,
            volume: cue.volume,
          }))
      : [];

    await hyperframes.startHyperframesRender({
      html: renderHtml,
      hyperframesJson: buildHyperframesProjectJson(),
      fps: 30,
      quality: hyperframesQuality,
      format: 'mp4',
      titleHint: script.title || script.redditCard.subreddit,
      audioBlob: activeAudioBlob,
      audioFilename,
      backgroundVideoFile: attachedBgFile,
      backgroundFilename: bgFilename,
      localBackgroundId: background.type === 'server_local' ? background.localAssetId : undefined,
      sfxConfig: {
        enabled: sfxConfig.enabled && sfxTracksForBackend.length > 0,
        autoDucking: sfxConfig.autoDucking,
        exportSfxWav: sfxConfig.exportSfxWav,
        tracks: sfxTracksForBackend,
      },
    });
  }

  async function handleDownloadHyperframesZip() {
    if (zipExporting) return;
    setZipExporting(true);
    setZipError('');

    try {
      const audioFilename = activeAudioBlob
        ? resolveHyperframesAudioFilename(activeAudioBlob)
        : undefined;
      const attachedBgFile = background.type === 'local_file' ? localBackgroundFile : null;
      const bgFilename = attachedBgFile
        ? resolveHyperframesBackgroundFilename(attachedBgFile)
        : undefined;

      const zipBlob = await exportHyperframesZip({
        aspectRatio,
        script,
        timedSegments,
        totalDurationSec,
        visualMode,
        cardTheme,
        accentColor,
        gsapStyle,
        background,
        audioBlob: activeAudioBlob,
        audioFilename,
        backgroundVideoFile: attachedBgFile,
        backgroundFilename: bgFilename,
        sfxTracks: activeHyperframesSfxTracks,
      });

      if (zipRevokeTimerRef.current !== null) {
        window.clearTimeout(zipRevokeTimerRef.current);
        zipRevokeTimerRef.current = null;
      }
      if (zipObjectUrlRef.current) {
        URL.revokeObjectURL(zipObjectUrlRef.current);
      }

      const url = URL.createObjectURL(zipBlob);
      zipObjectUrlRef.current = url;

      const safeSub = (script.redditCard.subreddit || 'reddit').replace(/[^\w-]/g, '_');
      const link = document.createElement('a');
      link.href = url;
      link.download = `hyperframes-${safeSub}-${aspectRatio.replace(':', 'x')}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      zipRevokeTimerRef.current = window.setTimeout(() => {
        zipRevokeTimerRef.current = null;
        if (zipObjectUrlRef.current === url) {
          URL.revokeObjectURL(url);
          zipObjectUrlRef.current = null;
        }
      }, 2000);
    } catch (err: unknown) {
      setZipError(
        err instanceof Error
          ? err.message
          : 'Não foi possível empacotar o projeto HyperFrames (.zip).',
      );
    } finally {
      setZipExporting(false);
    }
  }

  async function handleStartVideoExport() {
    setIsPlaying(false);
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }

    await exporter.startExport({
      aspectRatio,
      script,
      totalDurationSec,
      visualMode,
      cardTheme,
      accentColor,
      background,
      audioBlob: activeAudioBlob,
      backgroundVideoEl: canvasHandleRef.current?.getVideoElement() ?? null,
      sfxTracks: sfxConfig.enabled
        ? resolvedSfxCues
            .filter((cue) => cue.enabled && cue.assetUrl)
            .map((cue) => ({
              url: resolveApiUrl(cue.assetUrl!),
              startSec: cue.resolvedStartSec,
              volume: cue.volume,
            }))
        : [],
      autoDucking: sfxConfig.autoDucking,
      onCorsFallback: handleCorsFallback,
    });
  }

  // ===== Linear Step Validation & Navigation Handlers =====
  function handleAdvanceFromScript() {
    const hasTitle = Boolean(script.title.trim() || postTitle.trim());
    const hasSegment = script.segments.some(
      (s) => s.displayText.trim().length > 0 || s.ttsTranscript.trim().length > 0,
    );
    if (!hasTitle) {
      setStepValidationError('Informe um título para a história antes de avançar para a narração.');
      return;
    }
    if (!hasSegment) {
      setStepValidationError(
        'Adicione pelo menos 1 segmento com texto antes de avançar para a narração.',
      );
      return;
    }
    setStepValidationError('');
    onCompleteStepAndAdvance('script');
  }

  async function handleAdvanceFromNarration() {
    setStepValidationError('');
    if (activeAudioUrl) {
      onCompleteStepAndAdvance('narration');
      return;
    }
    if (narrationMode === 'ai_tts') {
      const ok = await handleGenerateTts();
      if (ok) {
        onCompleteStepAndAdvance('narration');
      }
      return;
    }
    setStepValidationError(
      'Grave sua voz com o microfone acima ou clique em "Continuar sem áudio (preview simulado) →".',
    );
  }

  function handleAdvanceFromSfx() {
    setStepValidationError('');
    onCompleteStepAndAdvance('sfx');
  }

  function handleAdvanceFromVisual() {
    setStepValidationError('');
    const dataUrl = canvasHandleRef.current?.captureBackgroundFrameDataUrl(
      thumbnailSettings.aspectRatio,
    );
    if (dataUrl) {
      autoFrameCaptureSuppressedRef.current = false;
      setVideoFrameBackdropDataUrl(dataUrl);
    }
    onCompleteStepAndAdvance('visual');
  }

  function handleAdvanceFromThumbnail() {
    if (!activeThumbnailVariant.headline.trim()) {
      setStepValidationError(
        'Informe um título para a thumbnail antes de avançar para a renderização.',
      );
      return;
    }
    setStepValidationError('');
    onCompleteStepAndAdvance('thumbnail');
  }

  function handleCompleteProduction() {
    setStepValidationError('');
    onNavigateWithCompleted('complete', ALL_STEP_IDS);
  }

  function handleStartNewVideo() {
    hyperframes.cleanupRender();
    exporter.cleanupExport();
    setHasConfirmedOrigin(false);
    setHasEditedScript(false);
    setScriptInnerTab('segments');
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setRenderPreviewMode('video');
    setStepValidationError('');
    setDraftsNotice('');
    onResetFlow();
  }

  const activePhaseLabel = snapshot.activeSegment
    ? PHASE_LABELS[snapshot.activeSegment.phase]
    : 'Gancho';
  const progressPercent = Math.max(0, Math.min(100, snapshot.progress * 100));
  const activeSfxCuesCount = resolvedSfxCues.filter((c) => c.enabled).length;
  const isRenderDone =
    hyperframes.renderState === 'done' || exporter.exportState === 'done';

  const isCanvasVisuallyShown =
    (activeStage === 'visual' && renderEngine === 'canvas_fallback') ||
    (activeStage === 'render' &&
      renderPreviewMode === 'video' &&
      renderEngine === 'canvas_fallback');

  const showPreviewAudioInline = activeStage !== 'narration' && Boolean(activeAudioUrl);

  // Reusable timeline scrubber block (Steps 4 & 6)
  const renderTimelineScrubber = () => (
    <div
      data-vgui-surface="groupbox"
      className="space-y-2 rounded-xl border border-white/[0.08] bg-[#08090C] p-3"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleTogglePlay}
          data-vgui-variant="primary"
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-[#C41E28] text-sm font-bold text-white shadow transition hover:bg-[#D92632]"
          aria-label={isPlaying ? 'Pausar preview' : 'Reproduzir preview'}
        >
          {isPlaying ? '❚❚' : '▶'}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <input
            type="range"
            min={0}
            max={Math.max(0.1, totalDurationSec)}
            step={0.05}
            value={Math.min(currentTimeSec, totalDurationSec)}
            onChange={(e) => handleScrub(Number(e.target.value))}
            className="w-full cursor-pointer accent-[#C41E28]"
          />
          <div
            data-vgui-timeline-track="true"
            className="flex gap-0.5 overflow-hidden rounded-full bg-[#1C1F26] p-0.5"
          >
            {timedSegments.map((seg) => {
              const widthPct =
                totalDurationSec > 0 ? (seg.durationSec / totalDurationSec) * 100 : 20;
              const isSegActive = snapshot.activeSegmentIndex === seg.index;
              return (
                <button
                  key={seg.id}
                  type="button"
                  title={`${PHASE_LABELS[seg.phase]} (${formatClock(seg.startSec)})`}
                  onClick={() => handleScrub(seg.startSec + 0.05)}
                  data-vgui-timeline-seg="true"
                  data-vgui-active={isSegActive ? 'true' : undefined}
                  style={{ width: `${widthPct}%` }}
                  className={`h-2 cursor-pointer rounded-full transition ${
                    isSegActive ? 'bg-[#C41E28]' : 'bg-[#363B45] hover:bg-[#525866]'
                  }`}
                />
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-[#8E929B]">
        <span>
          Fase: <strong className="text-[#E5E7EB]">{activePhaseLabel}</strong>
        </span>
        <span>
          {formatClock(currentTimeSec)} / {formatClock(totalDurationSec)} •{' '}
          {Math.round(progressPercent)}%
        </span>
      </div>
    </div>
  );

  // Reusable video engine switcher
  const renderEngineSwitcher = (includeThumbnail: boolean) => (
    <div
      data-vgui-tablist="compact"
      className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#08090C] p-1"
    >
      <button
        type="button"
        onClick={() => {
          setRenderPreviewMode('video');
          setRenderEngine('hyperframes');
        }}
        data-vgui-tab="true"
        data-vgui-active={
          (!includeThumbnail || renderPreviewMode === 'video') && renderEngine === 'hyperframes'
            ? 'true'
            : undefined
        }
        className={`cursor-pointer rounded-md px-2.5 py-1.5 text-[11px] font-bold transition ${
          (!includeThumbnail || renderPreviewMode === 'video') && renderEngine === 'hyperframes'
            ? 'bg-[#C41E28] text-white'
            : 'text-[#8E929B] hover:text-white'
        }`}
      >
        HyperFrames
      </button>
      <button
        type="button"
        onClick={() => {
          setRenderPreviewMode('video');
          setRenderEngine('canvas_fallback');
        }}
        data-vgui-tab="true"
        data-vgui-active={
          (!includeThumbnail || renderPreviewMode === 'video') &&
          renderEngine === 'canvas_fallback'
            ? 'true'
            : undefined
        }
        className={`cursor-pointer rounded-md px-2.5 py-1.5 text-[11px] font-bold transition ${
          (!includeThumbnail || renderPreviewMode === 'video') &&
          renderEngine === 'canvas_fallback'
            ? 'bg-[#D4A037] text-[#050507]'
            : 'text-[#8E929B] hover:text-white'
        }`}
      >
        Canvas
      </button>
      {includeThumbnail && (
        <button
          type="button"
          onClick={() => setRenderPreviewMode('thumbnail')}
          data-vgui-tab="true"
          data-vgui-active={renderPreviewMode === 'thumbnail' ? 'true' : undefined}
          className={`cursor-pointer rounded-md px-2.5 py-1.5 text-[11px] font-bold transition ${
            renderPreviewMode === 'thumbnail'
              ? 'bg-white text-[#050507]'
              : 'text-[#8E929B] hover:text-white'
          }`}
        >
          Thumbnail
        </button>
      )}
    </div>
  );

  // Reusable step header
  const renderStepHeader = (
    stepNum: number,
    titlePrefix: string,
    titleAccent: string,
    description: string,
  ) => (
    <div className="space-y-1 border-b border-white/[0.06] pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold tracking-[0.14em] text-[#C41E28] uppercase">
          Etapa {stepNum} de 7
        </span>
        {completedSteps.includes(STUDIO_LINEAR_STEPS[stepNum - 1].id) && (
          <span
            data-vgui-badge="true"
            data-vgui-status="success"
            className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300"
          >
            ✓ Concluída
          </span>
        )}
      </div>
      <h2 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
        {titlePrefix} <span className="text-[#C41E28]">{titleAccent}</span>
      </h2>
      <p className="text-xs leading-relaxed text-[#8E929B] sm:text-sm">{description}</p>
    </div>
  );

  // Reusable Quick Production Bar & Drafts Panel (shared between Step 1 Origin & Step 2 Script)
  const draftsCountLabel = draftsLoadedOnce ? ` (${drafts.length})` : '';
  const originReadingEstimate = estimateReadingTime(postTitle, postSelftext);

  const quickBarNode = (
    <QuickProductionBar
      selection={quickSelection}
      onToggleStep={handleToggleQuickStep}
      steps={quickSteps}
      isRunning={quickRunning}
      onRun={() => void handleRunQuickProduction()}
      activeSummary={{
        subreddit: postSubreddit || script.redditCard.subreddit,
        aspectRatio,
        tensionLabel: activeTensionLabel,
        language,
        tensionLevel,
      }}
    />
  );

  const draftsPanelNode = (
    <div
      data-vgui-surface="groupbox"
      className="space-y-3 rounded-xl border border-white/10 bg-[#08090C] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-white">Rascunhos do Studio</h3>
          <p className="text-[11px] text-[#8E929B]">
            Abra um projeto salvo no SQLite local para continuar editando.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loadingDrafts}
            onClick={() => void loadDrafts()}
            className="cursor-pointer rounded-lg border border-white/10 bg-[#14171D] px-3 py-1.5 text-xs font-semibold text-[#E5E7EB] hover:bg-[#1E222B] disabled:opacity-60"
          >
            {loadingDrafts ? 'Atualizando...' : '↻ Atualizar'}
          </button>
          <button
            type="button"
            disabled={savingDraft}
            onClick={() => void handleSaveDraft()}
            className="cursor-pointer rounded-lg bg-[#C41E28] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#D92632] disabled:opacity-60"
          >
            {savingDraft
              ? 'Salvando...'
              : activeProjectId
                ? '💾 Atualizar'
                : '💾 Salvar'}
          </button>
        </div>
      </div>

      {draftsError && (
        <div
          data-vgui-status="error"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
        >
          {draftsError}
        </div>
      )}

      {drafts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-white/10 py-6 text-center text-xs text-[#8E929B]">
          {loadingDrafts ? 'Carregando projetos...' : 'Nenhum rascunho encontrado ainda.'}
        </p>
      ) : (
        <div data-vgui-surface="inset" className="max-h-60 space-y-2 overflow-y-auto pr-1">
          {drafts.map((proj) => (
            <div
              key={proj.id}
              data-vgui-selected={activeProjectId === proj.id ? 'true' : undefined}
              className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${
                activeProjectId === proj.id
                  ? 'border-[#C41E28]/60 bg-[#C41E28]/10'
                  : 'border-white/[0.07] bg-[#101216]'
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span
                    data-vgui-badge="true"
                    className="rounded-full bg-[#C41E28]/20 px-2 py-0.5 font-semibold text-[#FF7A82]"
                  >
                    {proj.subreddit}
                  </span>
                  <span
                    data-vgui-badge="true"
                    className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[#E5E7EB]"
                  >
                    {proj.aspectRatio}
                  </span>
                  <span
                    data-vgui-badge="true"
                    className="rounded-full bg-white/[0.07] px-2 py-0.5 text-cyan-300"
                  >
                    Voz: {proj.voiceName}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs font-bold text-white">{proj.title}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenDraft(proj)}
                  className="cursor-pointer rounded-lg bg-[#1C2028] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#272C36]"
                >
                  Abrir
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteDraft(proj.id)}
                  data-vgui-variant="danger"
                  className="cursor-pointer rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/15"
                >
                  Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Input oculto compartilhado para importar áudio rápido */}
      <input
        ref={quickAudioFileInputRef}
        type="file"
        accept="audio/wav,audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/ogg,audio/webm,audio/*"
        onChange={handleLocalAudioUpload}
        className="hidden"
      />

      {/* Audio element oculto fora da etapa Narração para playback no preview das etapas 4 e 6 */}
      {showPreviewAudioInline && (
        <audio
          ref={previewAudioRef}
          src={activeAudioUrl ?? undefined}
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0) {
              setAudioDurationSec(dur);
            }
          }}
          onEnded={() => setIsPlaying(false)}
          className="hidden"
        />
      )}

      {/* Canvas oculto quando não exibido visualmente para garantir captura instantânea na Thumb */}
      {!isCanvasVisuallyShown && (
        <div className="hidden" aria-hidden="true">
          <RedditVideoCanvas
            ref={canvasHandleRef}
            aspectRatio={aspectRatio}
            script={script}
            timedSegments={timedSegments}
            currentTimeSec={currentTimeSec}
            isPlaying={false}
            visualMode={visualMode}
            cardTheme={cardTheme}
            accentColor={accentColor}
            background={background}
            onCorsFallback={handleCorsFallback}
          />
        </div>
      )}

      {/* ThumbnailPreviewCanvas oculto no resumo final para permitir downloads PNG/JPG diretos */}
      {activeStage === 'complete' && (
        <div className="hidden" aria-hidden="true">
          <ThumbnailPreviewCanvas
            ref={thumbnailCanvasHandleRef}
            variant={activeThumbnailVariant}
            settings={thumbnailSettings}
            redditMeta={thumbnailRedditMeta}
            backdropSrc={activeThumbnailBackdrop.src}
            onExportError={(msg) => setThumbImageError(msg)}
          />
        </div>
      )}

      {/* ============ ETAPA 1: ORIGEM DA HISTÓRIA ============ */}
      {activeStage === 'origin' && (
        <StoryOriginStep
          completed={completedSteps.includes('origin')}
          currentStoryTitle={postTitle}
          currentStorySubreddit={postSubreddit}
          hasConfirmedOrigin={hasConfirmedOrigin}
          hasEditedScript={hasEditedScript}
          sampleStory={SAMPLE_REDDIT_POST}
          showQuickBar={showQuickBar}
          onToggleQuickBar={() => setShowQuickBar((prev) => !prev)}
          quickBarContent={quickBarNode}
          showDraftsPanel={showDraftsPanel}
          onToggleDraftsPanel={() => setShowDraftsPanel((prev) => !prev)}
          draftsCountLabel={draftsCountLabel}
          draftsPanelContent={draftsPanelNode}
          onConfirmStory={applyStoryOrigin}
          onOpenRedditTab={onOpenRedditTab}
        />
      )}

      {/* ============ ETAPA 2: HISTÓRIA & ROTEIRO ============ */}
      {activeStage === 'script' && (
        <section
          key="step-script"
          data-vgui-tabpanel="true"
          data-vgui-surface="window"
          className="studio-step-enter space-y-5 rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
        >
          {renderStepHeader(
            2,
            'História &',
            'Roteiro',
            'Revise a história selecionada, configure formato/tensão e ajuste os segmentos narrativos.',
          )}

          {/* Barras colapsáveis: Produção Rápida & Rascunhos */}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              onClick={() => setShowQuickBar((prev) => !prev)}
              aria-expanded={showQuickBar}
              className={`flex min-h-[44px] flex-1 cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:flex-none sm:gap-3 ${
                showQuickBar
                  ? 'border-[#C41E28]/50 bg-[#C41E28]/10 text-white'
                  : 'border-white/10 bg-[#08090C] text-[#E5E7EB] hover:border-white/25'
              }`}
            >
              <span>⚡ Produção Rápida (1 Clique)</span>
              <span className="text-[#8E929B]">{showQuickBar ? '−' : '+'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDraftsPanel((prev) => !prev)}
              aria-expanded={showDraftsPanel}
              className={`flex min-h-[44px] flex-1 cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:flex-none sm:gap-3 ${
                showDraftsPanel
                  ? 'border-[#C41E28]/50 bg-[#C41E28]/10 text-white'
                  : 'border-white/10 bg-[#08090C] text-[#E5E7EB] hover:border-white/25'
              }`}
            >
              <span>📂 Rascunhos Salvos{draftsCountLabel}</span>
              <span className="text-[#8E929B]">{showDraftsPanel ? '−' : '+'}</span>
            </button>
          </div>

          {showQuickBar && quickBarNode}
          {showDraftsPanel && draftsPanelNode}

          {activeProjectId && (
            <div
              data-vgui-status="success"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-emerald-200">
                  {draftsNotice || `Editando rascunho: "${script.title}"`}
                </p>
                <p className="text-[11px] text-emerald-300/80">
                  {activeAudioUrl
                    ? `✓ Narração ativa: ${activeAudioSourceLabel}`
                    : 'Você pode importar um áudio local já salvo direto na etapa Narração.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => quickAudioFileInputRef.current?.click()}
                className="cursor-pointer rounded-lg border border-emerald-400/40 bg-[#08090C] px-3 py-1.5 text-xs font-bold text-emerald-200 hover:bg-[#101216]"
              >
                📂 Importar Áudio
              </button>
            </div>
          )}

          {/* Compact Origin Banner */}
          <div
            data-vgui-surface="groupbox"
            className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#08090C] p-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  data-vgui-badge="true"
                  className="rounded-full bg-[#C41E28]/20 px-2.5 py-0.5 font-bold text-[#FF8A91]"
                >
                  {normalizeSubreddit(postSubreddit)}
                </span>
                <span className="text-[#8E929B]">{postAuthor}</span>
                <span className="text-[#8E929B]">▲ {formatCompactCount(postUps)}</span>
                <span className="text-[#8E929B]">💬 {formatCompactCount(postComments)}</span>
                <span
                  data-vgui-badge="true"
                  className="rounded-full border border-[#D4A037]/40 bg-[#D4A037]/10 px-2 py-0.5 font-semibold text-[#D4A037]"
                >
                  {originReadingEstimate.label}
                </span>
              </div>
              <p className="text-xs font-bold leading-snug text-white sm:text-sm">
                {postTitle || script.title}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectStage('origin')}
              className="min-h-[38px] shrink-0 cursor-pointer rounded-lg border border-white/15 bg-[#14171D] px-3 py-1.5 text-xs font-bold text-[#E5E7EB] transition hover:border-[#C41E28]/50 hover:text-white"
            >
              Trocar história
            </button>
          </div>

          {/* Controles de geração — grid-cols-1 sm:grid-cols-2 para nunca cortar labels! */}
          <div
            data-vgui-surface="groupbox"
            className="grid grid-cols-1 gap-3.5 rounded-xl border border-white/[0.08] bg-[#08090C] p-4 sm:grid-cols-2"
          >
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold tracking-wider text-[#8E929B] uppercase">
                Formato
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['9:16', '16:9'] as AspectRatio[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspectRatio(ratio)}
                    data-vgui-selected={aspectRatio === ratio ? 'true' : undefined}
                    className={`min-h-[40px] cursor-pointer rounded-lg py-2 text-xs font-bold transition ${
                      aspectRatio === ratio
                        ? 'bg-[#C41E28] text-white'
                        : 'bg-[#14171D] text-[#E5E7EB] hover:bg-[#1E222B]'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold tracking-wider text-[#8E929B] uppercase">
                Idioma
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'pt-BR', label: 'PT-BR' },
                    { id: 'en-US', label: 'EN-US' },
                  ] as Array<{ id: ScriptLanguage; label: string }>
                ).map((lang) => (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => setLanguage(lang.id)}
                    data-vgui-selected={language === lang.id ? 'true' : undefined}
                    className={`min-h-[40px] cursor-pointer rounded-lg py-2 text-xs font-bold transition ${
                      language === lang.id
                        ? 'bg-[#C41E28] text-white'
                        : 'bg-[#14171D] text-[#E5E7EB] hover:bg-[#1E222B]'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="space-y-1.5">
              <span className="text-[11px] font-bold tracking-wider text-[#8E929B] uppercase">
                Duração Alvo
              </span>
              <select
                value={targetDuration}
                onChange={(e) => setTargetDuration(e.target.value as TargetDuration)}
                className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#14171D] px-3 py-2 text-xs font-semibold text-white outline-none focus:border-[#C41E28]"
              >
                {DURATION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} — {opt.hint}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="text-[11px] font-bold tracking-wider text-[#8E929B] uppercase">
                Nível de Tensão
              </span>
              <select
                value={tensionLevel}
                onChange={(e) => setTensionLevel(e.target.value as TensionLevel)}
                className="min-h-[42px] w-full rounded-lg border border-white/10 bg-[#14171D] px-3 py-2 text-xs font-semibold text-white outline-none focus:border-[#C41E28]"
              >
                {TENSION_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Abas internas da Etapa 2: Segmentos vs Texto Original (Reddit) */}
          <div
            data-vgui-tablist="script-inner"
            role="tablist"
            aria-label="Edição de roteiro"
            className="grid grid-cols-2 gap-2 rounded-xl border border-white/[0.08] bg-[#08090C] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={scriptInnerTab === 'segments'}
              data-vgui-tab="true"
              data-vgui-active={scriptInnerTab === 'segments' ? 'true' : undefined}
              onClick={() => setScriptInnerTab('segments')}
              className={`min-h-[42px] cursor-pointer rounded-lg px-3 py-2 text-xs font-bold transition ${
                scriptInnerTab === 'segments'
                  ? 'bg-[#C41E28] text-white'
                  : 'text-[#8E929B] hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              Roteiro em Segmentos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scriptInnerTab === 'original'}
              data-vgui-tab="true"
              data-vgui-active={scriptInnerTab === 'original' ? 'true' : undefined}
              onClick={() => setScriptInnerTab('original')}
              className={`min-h-[42px] cursor-pointer rounded-lg px-3 py-2 text-xs font-bold transition ${
                scriptInnerTab === 'original'
                  ? 'bg-[#C41E28] text-white'
                  : 'text-[#8E929B] hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              Texto Original (Reddit)
            </button>
          </div>

          {scriptInnerTab === 'segments' && (
            <div className="space-y-4">
              <button
                type="button"
                disabled={generatingScript}
                onClick={() => void handleGenerateScript()}
                data-vgui-variant="primary"
                className="flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C41E28]/60 bg-[#C41E28]/15 px-5 py-3 text-sm font-bold text-white transition hover:bg-[#C41E28]/25 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {generatingScript
                  ? 'Gerando roteiro viral com Gemini...'
                  : '⚡ Gerar Roteiro Viral com IA'}
              </button>

              {scriptError && (
                <div
                  data-vgui-status="error"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-300"
                >
                  {scriptError}
                </div>
              )}
              {scriptSuccess && !scriptError && (
                <div
                  data-vgui-status="success"
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-300"
                >
                  {scriptSuccess}
                </div>
              )}

              {/* Editor Inline dos Segmentos */}
              <div className="space-y-3 border-t border-white/[0.06] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Segmentos do Roteiro ({script.segments.length})
                    </h3>
                    <p className="text-xs text-[#8E929B]">
                      Edite texto na tela e transcrição TTS com pausas dramáticas (`...`, `!`).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={script.segments.length >= 12}
                    onClick={handleAddSegment}
                    className="cursor-pointer rounded-lg border border-white/10 bg-[#14171D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E222B] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    + Adicionar ({script.segments.length}/12)
                  </button>
                </div>

            <div className="space-y-3">
              {script.segments.map((seg, idx) => (
                <div
                  key={seg.id}
                  data-vgui-selected={snapshot.activeSegmentIndex === idx ? 'true' : undefined}
                  data-vgui-surface={snapshot.activeSegmentIndex === idx ? undefined : 'inset'}
                  className={`rounded-xl border p-3.5 transition ${
                    snapshot.activeSegmentIndex === idx
                      ? 'border-[#C41E28]/50 bg-[#08090C]'
                      : 'border-white/[0.07] bg-[#08090C]/70'
                  }`}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-vgui-badge="true"
                        className="rounded-md bg-[#1C2028] px-2 py-0.5 text-[11px] font-bold text-[#E5E7EB]"
                      >
                        #{idx + 1}
                      </span>
                      <select
                        value={seg.phase}
                        onChange={(e) =>
                          handleUpdateSegment(seg.id, { phase: e.target.value as ScriptPhase })
                        }
                        className="rounded-lg border border-white/10 bg-[#14171D] px-2 py-1 text-xs font-semibold text-[#FF7A82] outline-none focus:border-[#C41E28]"
                      >
                        {(Object.keys(PHASE_LABELS) as ScriptPhase[]).map((phaseKey) => (
                          <option key={phaseKey} value={phaseKey}>
                            {PHASE_LABELS[phaseKey]}
                          </option>
                        ))}
                      </select>
                      <label className="flex items-center gap-1 text-[11px] text-[#8E929B]">
                        <span>Dur(s):</span>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          step={0.5}
                          value={seg.estimatedDurationSec}
                          onChange={(e) =>
                            handleUpdateSegment(seg.id, {
                              estimatedDurationSec: Math.max(1, Number(e.target.value) || 4),
                            })
                          }
                          className="w-14 rounded-md border border-white/10 bg-[#14171D] px-1.5 py-0.5 text-xs text-white outline-none focus:border-[#C41E28]"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={script.segments.length <= 1}
                      onClick={() => handleRemoveSegment(seg.id)}
                      data-vgui-variant="danger"
                      className="cursor-pointer rounded-md px-2 py-1 text-xs font-semibold text-[#8E929B] transition hover:bg-red-500/15 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Remover
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[#8E929B]">
                        Texto na Tela (Card / Legenda)
                      </span>
                      <textarea
                        rows={2}
                        value={seg.displayText}
                        onChange={(e) => {
                          setStepValidationError('');
                          handleUpdateSegment(seg.id, { displayText: e.target.value });
                        }}
                        className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#14171D] px-2.5 py-2 text-xs leading-relaxed text-white outline-none focus:border-[#C41E28]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[#8E929B]">
                        Transcrição TTS (Pausas / Emoção)
                      </span>
                      <textarea
                        rows={2}
                        value={seg.ttsTranscript}
                        onChange={(e) => {
                          setStepValidationError('');
                          handleUpdateSegment(seg.id, { ttsTranscript: e.target.value });
                        }}
                        className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#14171D] px-2.5 py-2 text-xs leading-relaxed text-cyan-100 outline-none focus:border-cyan-500"
                      />
                    </label>
                  </div>
                </div>
              ))}
                </div>
              </div>
            </div>
          )}

          {scriptInnerTab === 'original' && (
            <div
              data-vgui-surface="groupbox"
              className="space-y-4 rounded-xl border border-white/[0.08] bg-[#08090C] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold tracking-wider text-[#8E929B] uppercase">
                  Campos Originais do Post
                </span>
                <button
                  type="button"
                  onClick={handleLoadSampleStory}
                  className="cursor-pointer rounded-xl border border-[#D4A037]/40 bg-[#D4A037]/10 px-3.5 py-2 text-xs font-semibold text-[#D4A037] transition hover:bg-[#D4A037]/20"
                >
                  ✨ Carregar História de Exemplo
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#E5E7EB]">Subreddit</span>
                  <input
                    type="text"
                    value={postSubreddit}
                    onChange={(e) => {
                      const value = e.target.value;
                      setPostSubreddit(value);
                      setScript((prev) => ({
                        ...prev,
                        redditCard: { ...prev.redditCard, subreddit: value },
                      }));
                    }}
                    className="w-full rounded-xl border border-white/10 bg-[#101216] px-3 py-2.5 text-sm text-white outline-none focus:border-[#C41E28]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#E5E7EB]">Autor</span>
                  <input
                    type="text"
                    value={postAuthor}
                    onChange={(e) => {
                      const value = e.target.value;
                      setPostAuthor(value);
                      setScript((prev) => ({
                        ...prev,
                        redditCard: { ...prev.redditCard, author: value },
                      }));
                    }}
                    className="w-full rounded-xl border border-white/10 bg-[#101216] px-3 py-2.5 text-sm text-white outline-none focus:border-[#C41E28]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#E5E7EB]">Título do Post</span>
                <input
                  type="text"
                  value={postTitle}
                  onChange={(e) => {
                    const value = e.target.value;
                    setPostTitle(value);
                    setStepValidationError('');
                    setScript((prev) => ({
                      ...prev,
                      redditCard: { ...prev.redditCard, hookTitle: value },
                    }));
                  }}
                  placeholder="Ex: Descobri que meu vizinho..."
                  className="w-full rounded-xl border border-white/10 bg-[#101216] px-3 py-2.5 text-sm text-white outline-none focus:border-[#C41E28]"
                />
              </label>

              <label className="block space-y-1">
                <span className="flex items-center justify-between text-xs font-semibold text-[#E5E7EB]">
                  <span>Texto da História (selftext)</span>
                  <span className="font-normal text-[#8E929B]">
                    ▲ {formatCompactCount(postUps)} • 💬 {formatCompactCount(postComments)}
                  </span>
                </span>
                <textarea
                  rows={8}
                  value={postSelftext}
                  onChange={(e) => setPostSelftext(e.target.value)}
                  placeholder="Cole o relato completo para a IA adaptar em roteiro de retenção..."
                  className="w-full resize-y rounded-xl border border-white/10 bg-[#101216] px-3 py-2.5 text-sm leading-relaxed text-[#E5E7EB] outline-none focus:border-[#C41E28]"
                />
              </label>
            </div>
          )}

          {stepValidationError && (
            <div
              data-vgui-status="error"
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300"
            >
              {stepValidationError}
            </div>
          )}

          <div
            data-vgui-divider="true"
            className="flex flex-col-reverse gap-2.5 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <button
              type="button"
              onClick={() => onSelectStage('origin')}
              className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/10 bg-[#14171D] px-5 py-2.5 text-sm font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] sm:w-auto"
            >
              ← Voltar para Origem
            </button>
            <button
              type="button"
              onClick={handleAdvanceFromScript}
              data-vgui-variant="primary"
              className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] sm:w-auto"
            >
              Confirmar Roteiro &amp; Continuar →
            </button>
          </div>
        </section>
      )}

      {/* ============ ETAPA 3: NARRAÇÃO ============ */}
      {activeStage === 'narration' && (
        <section
          key="step-narration"
          data-vgui-tabpanel="true"
          data-vgui-surface="window"
          className="studio-step-enter space-y-5 rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
        >
          {renderStepHeader(
            3,
            'Voz &',
            'Narração',
            'Sintetize a voz dramática com Gemini 3.8 TTS, grave pelo microfone ou importe um áudio local.',
          )}

          <div
            data-vgui-tablist="narration-mode"
            className="grid grid-cols-2 gap-2 rounded-xl border border-white/[0.08] bg-[#08090C] p-1"
          >
            <button
              type="button"
              onClick={() => setNarrationMode('ai_tts')}
              data-vgui-tab="true"
              data-vgui-active={narrationMode === 'ai_tts' ? 'true' : undefined}
              className={`min-h-[42px] cursor-pointer rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm ${
                narrationMode === 'ai_tts'
                  ? 'bg-[#C41E28] text-white shadow'
                  : 'text-[#8E929B] hover:text-white'
              }`}
            >
              🤖 IA (Gemini TTS)
            </button>
            <button
              type="button"
              onClick={() => setNarrationMode('user_mic')}
              data-vgui-tab="true"
              data-vgui-active={narrationMode === 'user_mic' ? 'true' : undefined}
              className={`min-h-[42px] cursor-pointer rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm ${
                narrationMode === 'user_mic'
                  ? 'bg-[#C41E28] text-white shadow'
                  : 'text-[#8E929B] hover:text-white'
              }`}
            >
              🎙️ Gravar Voz
            </button>
          </div>

          {narrationMode === 'ai_tts' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white sm:text-base">
                    Síntese de Voz Dramática
                  </h3>
                  <p className="text-xs text-[#8E929B]">
                    Escolha a voz e instrua o tom narrativo para prender nos primeiros 3s.
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#08090C] p-1">
                  {(['flash', 'flash-lite'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setModelTier(tier)}
                      data-vgui-selected={modelTier === tier ? 'true' : undefined}
                      className={`cursor-pointer rounded-md px-3 py-1 text-xs font-bold transition ${
                        modelTier === tier
                          ? 'bg-[#C41E28] text-white'
                          : 'text-[#8E929B] hover:text-white'
                      }`}
                    >
                      {tier === 'flash' ? 'Flash' : 'Flash-Lite'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {GEMINI_VOICE_OPTIONS.map((v) => (
                  <button
                    key={v.name}
                    type="button"
                    onClick={() => setVoiceName(v.name)}
                    data-vgui-selected={voiceName === v.name ? 'true' : undefined}
                    className={`cursor-pointer rounded-xl border p-3 text-left transition ${
                      voiceName === v.name
                        ? 'border-[#C41E28] bg-[#C41E28]/10 ring-1 ring-[#C41E28]/40'
                        : 'border-white/[0.08] bg-[#08090C] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">{v.label}</span>
                      <span
                        data-vgui-badge="true"
                        className="rounded-full bg-[#1C2028] px-2 py-0.5 text-[10px] font-semibold text-[#E5E7EB]"
                      >
                        {v.genderLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#8E929B]">{v.profile}</p>
                    <p className="mt-1 text-[11px] font-medium text-[#FF7A82]">
                      Ideal: {v.recommendedFor}
                    </p>
                  </button>
                ))}
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#E5E7EB]">
                  Direção de Interpretação / Estilo TTS
                </span>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={script.ttsStyleInstruction}
                  onChange={(e) =>
                    setScript((prev) => ({ ...prev, ttsStyleInstruction: e.target.value }))
                  }
                  className="w-full rounded-xl border border-white/10 bg-[#08090C] px-3 py-2 text-xs text-white outline-none focus:border-[#C41E28]"
                />
              </label>

              <button
                type="button"
                disabled={generatingTts}
                onClick={() => void handleGenerateTts()}
                data-vgui-variant="primary"
                className="flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C41E28]/60 bg-[#C41E28]/15 px-5 py-3 text-sm font-bold text-white transition hover:bg-[#C41E28]/25 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {generatingTts
                  ? 'Sintetizando voz com Gemini TTS...'
                  : `🔊 Gerar Voz com Tensão (${voiceName})`}
              </button>

              {ttsError && (
                <div
                  data-vgui-status="error"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-300"
                >
                  {ttsError}
                </div>
              )}
              {ttsSuccess && !ttsError && (
                <div
                  data-vgui-status="success"
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-300"
                >
                  {ttsSuccess}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white sm:text-base">
                    Gravação com Teleprompter
                  </h3>
                  <p className="text-xs text-[#8E929B]">
                    Grave sua própria narração lendo o roteiro sincronizado abaixo.
                  </p>
                </div>
                {voiceRecorder.state === 'recording' && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-3 py-1 text-xs font-bold text-red-300 ring-1 ring-red-500/40">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                    REC {formatClock(voiceRecorder.elapsedSec)}
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#08090C] p-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={voiceRecorder.selectedDeviceId}
                    onChange={(e) => voiceRecorder.setSelectedDeviceId(e.target.value)}
                    disabled={voiceRecorder.state === 'recording'}
                    className="min-h-[42px] min-w-[180px] flex-1 rounded-lg border border-white/10 bg-[#14171D] px-3 py-2 text-xs text-white outline-none focus:border-[#C41E28] disabled:opacity-60"
                  >
                    {voiceRecorder.devices.length === 0 ? (
                      <option value="">Microfone padrão do sistema</option>
                    ) : (
                      voiceRecorder.devices.map((dev) => (
                        <option key={dev.deviceId} value={dev.deviceId}>
                          {dev.label}
                        </option>
                      ))
                    )}
                  </select>

                  {voiceRecorder.state !== 'recording' ? (
                    <button
                      type="button"
                      disabled={voiceRecorder.state === 'requesting'}
                      onClick={() => void voiceRecorder.startRecording()}
                      className="min-h-[42px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-5 py-2 text-xs font-bold text-white shadow transition hover:bg-[#D92632] disabled:opacity-60 sm:w-auto"
                    >
                      {voiceRecorder.state === 'requesting'
                        ? 'Solicitando microfone...'
                        : '● Iniciar Gravação'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={voiceRecorder.stopRecording}
                      className="min-h-[42px] w-full cursor-pointer rounded-xl bg-white px-5 py-2 text-xs font-bold text-[#050507] shadow transition hover:bg-[#E5E7EB] sm:w-auto"
                    >
                      ■ Parar Gravação
                    </button>
                  )}

                  {voiceRecorder.audioUrl && voiceRecorder.state !== 'recording' && (
                    <button
                      type="button"
                      onClick={voiceRecorder.resetRecording}
                      className="min-h-[42px] cursor-pointer rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-[#E5E7EB] hover:bg-white/[0.05]"
                    >
                      Descartar
                    </button>
                  )}
                </div>

                {/* Medidor de nível de áudio */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[#8E929B]">
                    <span>Nível de entrada</span>
                    <span>{Math.round(voiceRecorder.audioLevel * 100)}%</span>
                  </div>
                  <div
                    data-vgui-progress-track="true"
                    className="h-2 w-full overflow-hidden rounded-full bg-[#1C2028]"
                  >
                    <div
                      data-vgui-progress-fill="true"
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-[#D4A037] to-[#C41E28] transition-[width] duration-75"
                      style={{ width: `${Math.round(voiceRecorder.audioLevel * 100)}%` }}
                    />
                  </div>
                </div>
              </div>

              {voiceRecorder.errorMessage && (
                <div
                  data-vgui-status="error"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-300"
                >
                  {voiceRecorder.errorMessage}
                </div>
              )}

              {/* Teleprompter */}
              <div
                data-vgui-surface="inset"
                className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#08090C] p-4 sm:p-5"
              >
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <span className="text-xs font-bold tracking-wider text-[#C41E28] uppercase">
                    Teleprompter
                  </span>
                  <span className="text-[11px] text-[#8E929B]">Leia no ritmo das pausas</span>
                </div>
                <div className="max-h-72 space-y-4 overflow-y-auto pr-2">
                  {script.segments.map((seg, idx) => (
                    <div key={seg.id} className="space-y-1">
                      <span className="text-[10px] font-bold tracking-wider text-[#D4A037] uppercase">
                        {idx + 1}. {PHASE_LABELS[seg.phase]}
                      </span>
                      <p className="text-base leading-relaxed font-medium text-white">
                        {seg.ttsTranscript || seg.displayText}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Player de áudio ativo */}
          <div className="rounded-xl border border-white/[0.08] bg-[#08090C] p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 truncate text-xs font-bold text-white">
                {activeAudioUrl
                  ? `Áudio Ativo (${activeAudioSourceLabel})`
                  : 'Nenhum áudio gerado/gravado ainda'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={ttsAudioFileInputRef}
                  type="file"
                  accept="audio/wav,audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/ogg,audio/webm,audio/*"
                  onChange={handleLocalAudioUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => ttsAudioFileInputRef.current?.click()}
                  className="cursor-pointer rounded-lg border border-[#C41E28]/40 bg-[#C41E28]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#FF7A82] transition hover:bg-[#C41E28]/20"
                >
                  📂 Importar (.wav/.mp3)
                </button>
                {activeAudioUrl && (
                  <a
                    href={activeAudioUrl}
                    download={`narracao-${script.redditCard.subreddit.replace(/[^\w-]/g, '_')}.${activeAudioDownloadExt}`}
                    className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-300 transition hover:bg-white/[0.05]"
                  >
                    ⬇ Baixar Áudio
                  </a>
                )}
                {ttsAudioUrl && narrationMode === 'ai_tts' && (
                  <button
                    type="button"
                    onClick={handleClearTtsAudio}
                    className="cursor-pointer rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#8E929B] transition hover:bg-white/[0.05] hover:text-red-300"
                  >
                    {importedAudioLabel ? 'Remover' : 'Limpar TTS'}
                  </button>
                )}
              </div>
            </div>

            {activeAudioUrl ? (
              <audio
                ref={previewAudioRef}
                src={activeAudioUrl}
                controls
                onLoadedMetadata={(e) => {
                  const dur = e.currentTarget.duration;
                  if (Number.isFinite(dur) && dur > 0) {
                    setAudioDurationSec(dur);
                  }
                }}
                onEnded={() => setIsPlaying(false)}
                className="w-full"
              />
            ) : (
              <p className="text-xs text-[#8E929B]">
                Sem áudio, o preview funciona com relógio simulado (
                {formatClock(fallbackDurationSec)}). Gere a voz acima, importe um arquivo local ou
                continue sem áudio.
              </p>
            )}
          </div>

          {stepValidationError && (
            <div
              data-vgui-status="error"
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300"
            >
              {stepValidationError}
            </div>
          )}

          <div
            data-vgui-divider="true"
            className="flex flex-col-reverse gap-2.5 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <button
              type="button"
              onClick={() => onSelectStage('script')}
              className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/15 bg-[#14171D] px-5 py-2.5 text-sm font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] sm:w-auto"
            >
              ← Etapa Anterior
            </button>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {!activeAudioUrl && (
                <button
                  type="button"
                  onClick={() => onCompleteStepAndAdvance('narration')}
                  className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/15 bg-transparent px-4 py-2.5 text-xs font-bold text-[#8E929B] transition hover:bg-white/[0.05] hover:text-white sm:w-auto"
                >
                  Continuar sem áudio (preview simulado) →
                </button>
              )}
              <button
                type="button"
                disabled={generatingTts}
                onClick={() => void handleAdvanceFromNarration()}
                data-vgui-variant="primary"
                className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] disabled:opacity-60 sm:w-auto"
              >
                {generatingTts
                  ? 'Gerando voz...'
                  : activeAudioUrl
                    ? 'Confirmar Narração →'
                    : narrationMode === 'ai_tts'
                      ? 'Gerar Voz & Continuar →'
                      : 'Confirmar Narração →'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ============ ETAPA 4: SFX ============ */}
      {activeStage === 'sfx' && (
        <section
          key="step-sfx"
          data-vgui-tabpanel="true"
          data-vgui-surface="window"
          className="studio-step-enter space-y-5 rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
        >
          {renderStepHeader(
            4,
            'Sound Design &',
            'SFX',
            'Configure os cues sincronizados, auto-ducking FFmpeg e busque efeitos na biblioteca local ou Openverse.',
          )}

          <SoundDesignPanel
            segments={script.segments}
            resolvedCues={resolvedSfxCues}
            config={sfxConfig}
            onChangeConfig={handleUpdateSfxConfig}
            library={sfxLibrary}
            loadingLibrary={loadingSfxLibrary}
            onRefreshLibrary={loadSfxLibrary}
            onLibraryAssetAdded={handleLibraryAssetAdded}
            onAutoBuildCues={handleAutoBuildSfxCues}
            onAddCue={handleAddSfxCue}
            onUpdateCue={handleUpdateSfxCue}
            onRemoveCue={handleRemoveSfxCue}
            earshotReady={Boolean(hyperframes.engineStatus.earshotReady)}
            earshotHint={hyperframes.engineStatus.earshotHint}
            lastSavedRenderPath={hyperframes.savedVideoPath}
          />

          <div
            data-vgui-divider="true"
            className="flex flex-col-reverse gap-2.5 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <button
              type="button"
              onClick={() => onSelectStage('narration')}
              className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/15 bg-[#14171D] px-5 py-2.5 text-sm font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] sm:w-auto"
            >
              ← Etapa Anterior
            </button>
            <button
              type="button"
              onClick={handleAdvanceFromSfx}
              data-vgui-variant="primary"
              className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] sm:w-auto"
            >
              Confirmar SFX &amp; Continuar →
            </button>
          </div>
        </section>
      )}

      {/* ============ ETAPA 5: VISUAL + LIVE PREVIEW ============ */}
      {activeStage === 'visual' && (
        <section
          key="step-visual"
          data-vgui-tabpanel="true"
          data-vgui-surface="window"
          className="studio-step-enter space-y-5 rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
        >
          {renderStepHeader(
            5,
            'Visual &',
            'Background',
            'Ajuste o estilo das legendas, vídeo de fundo, velocidade e veja o resultado em tempo real.',
          )}

          {/* Embedded Live Preview */}
          <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#08090C] p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Preview ao Vivo</h3>
                <p className="text-[11px] text-[#8E929B]">
                  {aspectRatio === '9:16' ? '1080×1920' : '1920×1080'} •{' '}
                  {renderEngine === 'hyperframes' ? 'HyperFrames (GSAP)' : 'Canvas Fallback'}
                </p>
              </div>
              {renderEngineSwitcher(false)}
            </div>

            {renderEngine === 'hyperframes' ? (
              <div className="space-y-2">
                <HyperframesPreviewPlayer
                  html={hyperframesPreviewHtml}
                  aspectRatio={aspectRatio}
                  onError={handleHyperframesPreviewError}
                />
                {hyperframesPreviewError && (
                  <div
                    data-vgui-status="warning"
                    className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200"
                  >
                    {hyperframesPreviewError}
                  </div>
                )}
              </div>
            ) : (
              <RedditVideoCanvas
                ref={canvasHandleRef}
                aspectRatio={aspectRatio}
                script={script}
                timedSegments={timedSegments}
                currentTimeSec={currentTimeSec}
                isPlaying={isPlaying}
                visualMode={visualMode}
                cardTheme={cardTheme}
                accentColor={accentColor}
                background={background}
                onCorsFallback={handleCorsFallback}
              />
            )}

            {corsWarning && (
              <div
                data-vgui-status="warning"
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-300"
              >
                {corsWarning}
              </div>
            )}

            {renderEngine === 'canvas_fallback' && renderTimelineScrubber()}
          </div>

          {/* Modo visual */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-white">Modo de Leitura Visual</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setVisualMode('hook_card_captions')}
                data-vgui-selected={visualMode === 'hook_card_captions' ? 'true' : undefined}
                className={`cursor-pointer rounded-xl border p-4 text-left transition ${
                  visualMode === 'hook_card_captions'
                    ? 'border-[#C41E28] bg-[#C41E28]/10 ring-1 ring-[#C41E28]/40'
                    : 'border-white/[0.08] bg-[#08090C] hover:border-white/20'
                }`}
              >
                <p className="text-sm font-bold text-white">
                  Card no Gancho + Palavra por Palavra
                </p>
                <p className="mt-1 text-xs text-[#8E929B]">
                  Mostra o card do Reddit no início e depois legendas virais sincronizadas.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setVisualMode('reading_in_card')}
                data-vgui-selected={visualMode === 'reading_in_card' ? 'true' : undefined}
                className={`cursor-pointer rounded-xl border p-4 text-left transition ${
                  visualMode === 'reading_in_card'
                    ? 'border-[#C41E28] bg-[#C41E28]/10 ring-1 ring-[#C41E28]/40'
                    : 'border-white/[0.08] bg-[#08090C] hover:border-white/20'
                }`}
              >
                <p className="text-sm font-bold text-white">Leitura Dentro do Card</p>
                <p className="mt-1 text-xs text-[#8E929B]">
                  Mantém o card do Reddit fixo com auto-scroll suave e destaque palavra por palavra.
                </p>
              </button>
            </div>
          </div>

          {/* Estilo de Animação GSAP (HyperFrames) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">
                Estilo de Animação GSAP (HyperFrames)
              </h3>
              <span
                data-vgui-badge="true"
                className="rounded-full bg-[#C41E28]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#FF7A82]"
              >
                Motor HTML + GSAP
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {GSAP_ANIMATION_OPTIONS.map((opt) => {
                const isActive = gsapStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setGsapStyle(opt.id)}
                    data-vgui-selected={isActive ? 'true' : undefined}
                    className={`cursor-pointer rounded-xl border p-3.5 text-left transition ${
                      isActive
                        ? 'border-[#C41E28] bg-[#C41E28]/10 ring-1 ring-[#C41E28]/40'
                        : 'border-white/[0.08] bg-[#08090C] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">{opt.name}</span>
                      <span
                        data-vgui-badge="true"
                        className="shrink-0 rounded-full bg-[#1C2028] px-2 py-0.5 text-[10px] font-semibold text-[#D4A037]"
                      >
                        {opt.badge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-snug text-[#8E929B]">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tema do Card & Cor de Destaque */}
          <div
            data-vgui-surface="groupbox"
            className="grid grid-cols-1 gap-4 rounded-xl border border-white/[0.08] bg-[#08090C] p-4 sm:grid-cols-2"
          >
            <div className="space-y-2">
              <span className="text-xs font-bold tracking-wider text-[#8E929B] uppercase">
                Tema do Card Reddit
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'dark', label: '🌙 Dark' },
                    { id: 'light', label: '☀️ Light' },
                  ] as Array<{ id: RedditCardTheme; label: string }>
                ).map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => setCardTheme(theme.id)}
                    data-vgui-selected={cardTheme === theme.id ? 'true' : undefined}
                    className={`min-h-[40px] cursor-pointer rounded-lg py-2 text-xs font-bold transition ${
                      cardTheme === theme.id
                        ? 'bg-[#C41E28] text-white'
                        : 'bg-[#14171D] text-[#E5E7EB] hover:bg-[#1E222B]'
                    }`}
                  >
                    {theme.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold tracking-wider text-[#8E929B] uppercase">
                Cor de Destaque (Palavra Ativa)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_COLOR_OPTIONS.map((color) => (
                  <button
                    key={color.hex}
                    type="button"
                    onClick={() => setAccentColor(color.hex)}
                    title={color.label}
                    data-vgui-selected={accentColor === color.hex ? 'true' : undefined}
                    className={`cursor-pointer rounded-lg border px-2.5 py-2 text-[11px] font-bold transition ${
                      accentColor === color.hex
                        ? 'border-white bg-[#1C2028] text-white ring-2 ring-white/40'
                        : 'border-white/10 bg-[#14171D] text-[#E5E7EB] hover:border-white/30'
                    }`}
                  >
                    <span
                      data-vgui-swatch="true"
                      className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle ${color.dotClass}`}
                    />
                    {color.label.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Escurecimento */}
          <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#08090C] p-4">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-[#E5E7EB]">Escurecimento do Background</span>
              <span className="font-mono text-[#FF7A82]">
                {Math.round(background.dimOverlay * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={80}
              value={Math.round(background.dimOverlay * 100)}
              onChange={(e) =>
                setBackground((prev) => ({
                  ...prev,
                  dimOverlay: Number(e.target.value) / 100,
                }))
              }
              className="w-full cursor-pointer accent-[#C41E28]"
            />
          </div>

          {/* Status do Fundo Ativo */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#08090C] p-4">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold tracking-wider text-[#8E929B] uppercase">
                Background Ativo
              </p>
              <p className="mt-0.5 truncate text-sm font-bold text-white">
                {background.type === 'none'
                  ? 'Fundo escuro neutro (sem vídeo)'
                  : background.videoLabel || 'Vídeo de fundo selecionado'}
              </p>
              <p className="text-xs text-[#8E929B]">
                {background.type === 'none'
                  ? 'Selecione um vídeo local, envie um arquivo ou informe uma URL abaixo.'
                  : background.type === 'server_local'
                    ? 'Origem: media/backgrounds/'
                    : background.type === 'local_file'
                      ? 'Origem: arquivo local desta sessão'
                      : 'Origem: URL externa'}
              </p>
            </div>
            {background.type !== 'none' && (
              <button
                type="button"
                onClick={handleClearBackgroundVideo}
                data-vgui-variant="danger"
                className="shrink-0 cursor-pointer rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs font-bold text-red-300 transition hover:bg-red-500/20"
              >
                ✕ Remover Vídeo
              </button>
            )}
          </div>

          {/* Biblioteca Local media/backgrounds/ */}
          <div
            data-vgui-surface="groupbox"
            className="space-y-3 rounded-xl border border-emerald-500/25 bg-[#08090C] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Pasta Local (<code className="text-emerald-300">media/backgrounds/</code>)
                </h3>
                <p className="text-xs text-[#8E929B]">
                  Vídeos salvos no disco e reutilizados sem reenviar upload.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loadingServerBgs}
                  onClick={() => void loadServerBackgrounds()}
                  className="cursor-pointer rounded-xl border border-white/10 bg-[#14171D] px-2.5 py-2 text-xs font-semibold text-[#E5E7EB] hover:bg-[#1E222B] disabled:opacity-60"
                >
                  ↻
                </button>
                <input
                  ref={serverBgFileInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/*"
                  onChange={(e) => void handleServerBackgroundUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingServerBg}
                  onClick={() => serverBgFileInputRef.current?.click()}
                  className="cursor-pointer rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  {uploadingServerBg ? 'Salvando...' : '💾 Salvar na Pasta'}
                </button>
              </div>
            </div>
            {serverBackgrounds.length === 0 ? (
              <p className="text-xs text-[#8E929B]">
                Nenhum vídeo na pasta local ainda. Salve acima ou copie MP4s para{' '}
                <code className="text-[#E5E7EB]">media/backgrounds/</code>.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {serverBackgrounds.map((bg) => {
                  const isSelected =
                    background.type === 'server_local' && background.localAssetId === bg.id;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      data-vgui-selected={isSelected ? 'true' : undefined}
                      onClick={() => {
                        setLocalBackgroundFile(null);
                        setCorsWarning('');
                        setBackground((prev) => ({
                          ...prev,
                          type: 'server_local',
                          localAssetId: bg.id,
                          videoUrl: resolveApiUrl(bg.url),
                          videoLabel: bg.name,
                        }));
                      }}
                      className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-500/15 ring-1 ring-emerald-500/40'
                          : 'border-white/[0.08] bg-[#14171D] hover:border-white/25'
                      }`}
                    >
                      <p className="truncate text-xs font-bold text-white">{bg.name}</p>
                      <p className="truncate text-[10px] text-[#8E929B]">
                        {bg.filename} • {(bg.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upload de Vídeo Local */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#08090C] p-4">
            <div>
              <h3 className="text-sm font-bold text-white">Vídeo Local (.mp4 / .webm)</h3>
              <p className="text-xs text-[#8E929B]">
                Use seu próprio gameplay sem depender de internet ou CORS.
              </p>
            </div>
            <input
              ref={bgFileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/*"
              onChange={handleLocalBackgroundUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => bgFileInputRef.current?.click()}
              className="min-h-[42px] cursor-pointer rounded-xl border border-white/15 bg-[#14171D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E222B]"
            >
              📁 Enviar Vídeo Local
            </button>
          </div>

          {/* Velocidade e In-Point do Vídeo de Fundo */}
          {background.type !== 'none' && (
            <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#08090C] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Velocidade do Vídeo de Fundo</h3>
                  <p className="text-xs text-[#8E929B]">
                    Sincronizado no preview Canvas, exportação do navegador e HyperFrames.
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-[#FF7A82]">
                  {(background.videoPlaybackRate ?? 1).toFixed(2)}x
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
                {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((preset) => {
                  const currentRate = background.videoPlaybackRate ?? 1;
                  const isActive = Math.abs(currentRate - preset) < 0.005;
                  return (
                    <button
                      key={preset}
                      type="button"
                      data-vgui-selected={isActive ? 'true' : undefined}
                      onClick={() =>
                        setBackground((prev) => ({
                          ...prev,
                          videoPlaybackRate: preset,
                        }))
                      }
                      className={`cursor-pointer rounded-lg py-1.5 text-xs font-bold transition ${
                        isActive
                          ? 'bg-[#C41E28] text-white'
                          : 'bg-[#14171D] text-[#E5E7EB] hover:bg-[#1E222B]'
                      }`}
                    >
                      {preset}x
                    </button>
                  );
                })}
              </div>

              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={background.videoPlaybackRate ?? 1}
                onChange={(e) =>
                  setBackground((prev) => ({
                    ...prev,
                    videoPlaybackRate: Number(e.target.value),
                  }))
                }
                className="w-full cursor-pointer accent-[#C41E28]"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold text-[#E5E7EB]">
                    Iniciar Vídeo em (s)
                  </span>
                  <p className="text-[11px] text-[#8E929B]">
                    Define o ponto inicial (in-point) do loop no preview e no HyperFrames.
                  </p>
                </div>
                <input
                  type="number"
                  min={0}
                  max={36000}
                  step={0.5}
                  value={background.videoStartOffsetSec ?? 0}
                  onChange={(e) =>
                    setBackground((prev) => ({
                      ...prev,
                      videoStartOffsetSec: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-28 rounded-lg border border-white/10 bg-[#14171D] px-2.5 py-1.5 text-right font-mono text-xs text-white outline-none focus:border-[#C41E28]"
                />
              </div>
            </div>
          )}

          {/* URL Externa & Presets */}
          <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#08090C] p-4">
            <div>
              <h3 className="text-sm font-bold text-white">
                URL Externa (.mp4 / .webm) &amp; Presets Salvos
              </h3>
              <p className="text-xs text-[#8E929B]">
                Salvos localmente em <code className="text-[#E5E7EB]">localStorage</code>.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.6fr_auto]">
              <input
                type="text"
                placeholder="Nome do preset"
                value={externalBgLabelInput}
                onChange={(e) => setExternalBgLabelInput(e.target.value)}
                className="rounded-lg border border-white/10 bg-[#14171D] px-3 py-2 text-xs text-white outline-none focus:border-[#C41E28]"
              />
              <input
                type="url"
                placeholder="https://exemplo.com/parkour.mp4"
                value={externalBgUrlInput}
                onChange={(e) => setExternalBgUrlInput(e.target.value)}
                className="rounded-lg border border-white/10 bg-[#14171D] px-3 py-2 text-xs text-white outline-none focus:border-[#C41E28]"
              />
              <button
                type="button"
                onClick={handleSaveExternalBgPreset}
                className="min-h-[38px] cursor-pointer rounded-lg bg-[#1C2028] px-3 py-2 text-xs font-bold text-[#D4A037] hover:bg-[#272C36]"
              >
                Salvar &amp; Usar
              </button>
            </div>

            {customBgPresets.length > 0 && (
              <div className="space-y-1.5">
                {customBgPresets.map((preset) => (
                  <div
                    key={preset.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#14171D] px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setCorsWarning('');
                        setLocalBackgroundFile(null);
                        setBackground((prev) => ({
                          ...prev,
                          type: 'external_url',
                          videoUrl: preset.url,
                          videoLabel: preset.label,
                        }));
                      }}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                    >
                      <p className="truncate text-xs font-bold text-white">{preset.label}</p>
                      <p className="truncate text-[11px] text-[#8E929B]">{preset.url}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveExternalPreset(preset.id)}
                      className="cursor-pointer rounded px-2 py-1 text-xs text-[#8E929B] hover:bg-red-500/15 hover:text-red-300"
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div
            data-vgui-divider="true"
            className="flex flex-col-reverse gap-2.5 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <button
              type="button"
              onClick={() => onSelectStage('sfx')}
              className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/15 bg-[#14171D] px-5 py-2.5 text-sm font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] sm:w-auto"
            >
              ← Etapa Anterior
            </button>
            <button
              type="button"
              onClick={handleAdvanceFromVisual}
              data-vgui-variant="primary"
              className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] sm:w-auto"
            >
              Confirmar Visual &amp; Ir para Thumb →
            </button>
          </div>
        </section>
      )}

      {/* ============ ETAPA 6: THUMBNAIL ============ */}
      {activeStage === 'thumbnail' && (
        <section
          key="step-thumbnail"
          data-vgui-tabpanel="true"
          data-vgui-surface="window"
          className="studio-step-enter space-y-5 rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
        >
          {renderStepHeader(
            6,
            'Thumbnail',
            'Minimalista',
            'Personalize o card minimalista de capa com frame em blur, badge da parte e variações A/B/C com IA.',
          )}

          {/* Live Thumbnail Preview + Quick Downloads */}
          <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#08090C] p-3.5 sm:p-4">
            <ThumbnailPreviewCanvas
              ref={thumbnailCanvasHandleRef}
              variant={activeThumbnailVariant}
              settings={thumbnailSettings}
              redditMeta={thumbnailRedditMeta}
              backdropSrc={activeThumbnailBackdrop.src}
              onExportError={(msg) => setThumbImageError(msg)}
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleDownloadThumbnail('png')}
                data-vgui-variant="primary"
                className="min-h-[44px] cursor-pointer rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white transition hover:bg-emerald-500"
              >
                ⬇ Baixar PNG ({thumbnailSettings.aspectRatio})
              </button>
              <button
                type="button"
                onClick={() => handleDownloadThumbnail('jpeg')}
                className="min-h-[44px] cursor-pointer rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-extrabold text-emerald-200 transition hover:bg-emerald-500/25"
              >
                ⬇ Baixar JPG ({thumbnailSettings.aspectRatio})
              </button>
            </div>
            <button
              type="button"
              onClick={handleCaptureVideoFrameForThumbnail}
              className="min-h-[44px] w-full cursor-pointer rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/20"
            >
              🎞️ Capturar Frame Atual do Vídeo ({formatClock(currentTimeSec)})
            </button>
          </div>

          <ThumbnailStudioPanel
            inheritedFilters={{
              subreddit: script.redditCard.subreddit || postSubreddit,
              archetype: script.archetype,
              tensionLabel: activeTensionLabel,
              language,
            }}
            defaultPostTitle={script.redditCard.hookTitle || postTitle}
            variants={thumbnailVariants}
            activeVariantId={activeThumbnailVariant.id}
            onSelectVariant={handleSelectThumbnailVariant}
            onUpdateVariant={(id, patch) => {
              setStepValidationError('');
              handleUpdateThumbnailVariant(id, patch);
            }}
            settings={thumbnailSettings}
            onUpdateSettings={handleUpdateThumbnailSettings}
            modelTier={thumbnailModelTier}
            onChangeModelTier={setThumbnailModelTier}
            generatingConcepts={generatingThumbConcepts}
            generatingImage={generatingThumbImage}
            conceptsError={thumbConceptsError}
            conceptsSuccess={thumbConceptsSuccess}
            imageError={thumbImageError}
            imageSuccess={thumbImageSuccess}
            hasActiveBackdrop={Boolean(activeThumbnailBackdrop.src)}
            activeBackdropLabel={activeThumbnailBackdrop.label}
            onGenerateConcepts={() => void handleGenerateThumbnailConcepts()}
            onGenerateAiImage={() => void handleGenerateThumbnailImage()}
            onCaptureVideoFrame={handleCaptureVideoFrameForThumbnail}
            onUploadCustomImage={handleUploadCustomThumbnailImage}
            onClearBackdrop={handleClearThumbnailBackdrop}
            onDownload={handleDownloadThumbnail}
          />

          {stepValidationError && (
            <div
              data-vgui-status="error"
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300"
            >
              {stepValidationError}
            </div>
          )}

          <div
            data-vgui-divider="true"
            className="flex flex-col-reverse gap-2.5 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <button
              type="button"
              onClick={() => onSelectStage('visual')}
              className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/15 bg-[#14171D] px-5 py-2.5 text-sm font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] sm:w-auto"
            >
              ← Etapa Anterior
            </button>
            <button
              type="button"
              onClick={handleAdvanceFromThumbnail}
              data-vgui-variant="primary"
              className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] sm:w-auto"
            >
              Confirmar Thumbnail &amp; Ir para Render →
            </button>
          </div>
        </section>
      )}

      {/* ============ ETAPA 7: RENDER ============ */}
      {activeStage === 'render' && (
        <section
          key="step-render"
          data-vgui-tabpanel="true"
          data-vgui-surface="window"
          className="studio-step-enter space-y-5 rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
        >
          {renderStepHeader(
            7,
            'Render &',
            'Exportação',
            'Revise o preview final, renderize em MP4 HD pelo motor local HyperFrames ou exporte o pacote .zip.',
          )}

          {/* Live Preview */}
          <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#08090C] p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {renderPreviewMode === 'thumbnail'
                    ? 'Preview da Thumbnail'
                    : renderEngine === 'hyperframes'
                      ? 'Preview HyperFrames (GSAP)'
                      : 'Preview Canvas Fallback'}
                </h3>
                <p className="text-[11px] text-[#8E929B]">
                  {renderPreviewMode === 'thumbnail'
                    ? `${thumbnailSettings.aspectRatio === '9:16' ? '1080×1920' : '1280×720'} • ${activeThumbnailVariant.angleLabel}`
                    : `${aspectRatio === '9:16' ? '1080×1920 (Shorts/TikTok)' : '1920×1080 (YouTube)'} • ${activePhaseLabel}`}
                </p>
              </div>
              {renderEngineSwitcher(true)}
            </div>

            {renderPreviewMode === 'video' && renderEngine === 'hyperframes' && (
              <div className="space-y-2">
                <HyperframesPreviewPlayer
                  html={hyperframesPreviewHtml}
                  aspectRatio={aspectRatio}
                  onError={handleHyperframesPreviewError}
                />
                {hyperframesPreviewError && (
                  <div
                    data-vgui-status="warning"
                    className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200"
                  >
                    {hyperframesPreviewError}
                  </div>
                )}
              </div>
            )}

            {renderPreviewMode === 'video' && renderEngine === 'canvas_fallback' && (
              <RedditVideoCanvas
                ref={canvasHandleRef}
                aspectRatio={aspectRatio}
                script={script}
                timedSegments={timedSegments}
                currentTimeSec={currentTimeSec}
                isPlaying={isPlaying}
                visualMode={visualMode}
                cardTheme={cardTheme}
                accentColor={accentColor}
                background={background}
                onCorsFallback={handleCorsFallback}
              />
            )}

            {renderPreviewMode === 'thumbnail' && (
              <ThumbnailPreviewCanvas
                ref={thumbnailCanvasHandleRef}
                variant={activeThumbnailVariant}
                settings={thumbnailSettings}
                redditMeta={thumbnailRedditMeta}
                backdropSrc={activeThumbnailBackdrop.src}
                onExportError={(msg) => setThumbImageError(msg)}
              />
            )}

            {(renderPreviewMode === 'thumbnail' || renderEngine === 'canvas_fallback') &&
              renderTimelineScrubber()}
          </div>

          {/* Motor Local HyperFrames */}
          <div
            data-vgui-surface="groupbox"
            className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#08090C] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white">
                  {hyperframes.engineStatus.online ? '🟢 Online' : '⚪ Offline'}
                </span>
                <span className="text-[11px] text-[#8E929B]">
                  Motor Local HyperFrames
                  {hyperframes.engineStatus.version ? ` v${hyperframes.engineStatus.version}` : ''}
                </span>
              </div>
              <button
                type="button"
                disabled={hyperframes.checkingEngine}
                onClick={() => void hyperframes.checkEngineHealth()}
                className="cursor-pointer rounded-lg border border-white/10 bg-[#14171D] px-2.5 py-1.5 text-[11px] font-semibold text-[#E5E7EB] transition hover:bg-[#1E222B] disabled:opacity-60"
              >
                {hyperframes.checkingEngine ? 'Verificando...' : '↻ Verificar'}
              </button>
            </div>

            {!hyperframes.engineStatus.online && (
              <p className="rounded-lg border border-white/[0.06] bg-[#101216] px-3 py-2 font-mono text-[10px] text-[#8E929B]">
                Inicie o backend com: npm run dev (na raiz do projeto)
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#8E929B]">Qualidade do MP4</span>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/10 bg-[#101216] p-0.5">
                {(
                  [
                    { id: 'draft', label: 'Draft' },
                    { id: 'standard', label: 'Standard' },
                    { id: 'high', label: 'High' },
                  ] as Array<{ id: HyperframesQuality; label: string }>
                ).map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setHyperframesQuality(q.id)}
                    data-vgui-selected={hyperframesQuality === q.id ? 'true' : undefined}
                    className={`cursor-pointer rounded-md px-3 py-1.5 text-[11px] font-bold transition ${
                      hyperframesQuality === q.id
                        ? 'bg-[#C41E28] text-white'
                        : 'text-[#8E929B] hover:text-white'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            {hyperframes.renderState === 'rendering' ? (
              <div
                data-vgui-status="warning"
                className="space-y-2 rounded-xl border border-[#C41E28]/40 bg-[#C41E28]/10 p-3"
              >
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span className="truncate">
                    {hyperframes.renderMessage || 'Renderizando MP4 HD...'}
                  </span>
                  <span className="ml-2 shrink-0 font-mono text-[#FF7A82]">
                    {hyperframes.renderProgress}%
                  </span>
                </div>
                <div
                  data-vgui-progress-track="true"
                  className="h-2.5 w-full overflow-hidden rounded-full bg-[#1C2028]"
                >
                  <div
                    data-vgui-progress-fill="true"
                    className="h-full rounded-full bg-gradient-to-r from-[#C41E28] to-[#D4A037] transition-[width] duration-150"
                    style={{ width: `${hyperframes.renderProgress}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={hyperframes.cancelRender}
                  data-vgui-variant="danger"
                  className="min-h-[40px] w-full cursor-pointer rounded-lg border border-white/15 bg-[#101216] py-1.5 text-xs font-semibold text-[#E5E7EB] hover:bg-[#1A1E26]"
                >
                  Cancelar Renderização
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!hyperframes.engineStatus.online}
                onClick={() => void handleStartHyperframesRender()}
                data-vgui-variant="primary"
                className="flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C41E28]/60 bg-[#C41E28]/15 px-4 py-3 text-sm font-bold text-white transition hover:bg-[#C41E28]/25 disabled:cursor-not-allowed disabled:opacity-45"
              >
                🎬 Renderizar MP4 HD (HyperFrames)
              </button>
            )}

            {hyperframes.renderError && (
              <div
                data-vgui-status="error"
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300"
              >
                {hyperframes.renderError}
              </div>
            )}

            {hyperframes.renderState === 'done' && hyperframes.renderedUrl && (
              <div
                data-vgui-status="success"
                className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-emerald-300">
                      MP4 HD pronto (.{hyperframes.renderedFormat.toUpperCase()})
                    </p>
                    <p className="truncate text-[10px] text-emerald-200/80">
                      HyperFrames {aspectRatio} • {hyperframesQuality}
                      {sfxConfig.enabled ? ' • SFX Mixado' : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <a
                      href={hyperframes.renderedUrl}
                      download={`dope-hyperframes-${aspectRatio.replace(':', 'x')}.${hyperframes.renderedFormat}`}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-[#050507] hover:bg-emerald-400"
                    >
                      ⬇ Baixar
                    </a>
                    <button
                      type="button"
                      onClick={hyperframes.cleanupRender}
                      className="cursor-pointer rounded-lg border border-emerald-500/30 px-2 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/10"
                    >
                      Limpar
                    </button>
                  </div>
                </div>
                {hyperframes.savedVideoPath && (
                  <p className="break-all font-mono text-[10px] text-emerald-200/90">
                    Salvo: {hyperframes.savedVideoPath}
                  </p>
                )}
                {hyperframes.savedSfxWavPath && (
                  <p className="break-all font-mono text-[10px] text-cyan-200/90">
                    SFX WAV: {hyperframes.savedSfxWavPath}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Ações complementares: ZIP, Browser Export, Salvar Rascunho */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              disabled={zipExporting}
              onClick={() => void handleDownloadHyperframesZip()}
              className="flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-2.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-60"
            >
              {zipExporting ? 'Empacotando...' : '📦 Baixar Projeto .zip'}
            </button>

            <button
              type="button"
              disabled={exporter.exportState === 'exporting'}
              onClick={() => void handleStartVideoExport()}
              className="flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-[#14171D] px-3 py-2.5 text-xs font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] disabled:opacity-60"
            >
              ⚡ Exportar Rápido Navegador
            </button>

            <button
              type="button"
              disabled={savingDraft}
              onClick={() => void handleSaveDraft()}
              className="flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-xl border border-[#D4A037]/40 bg-[#D4A037]/10 px-3 py-2.5 text-xs font-bold text-[#D4A037] transition hover:bg-[#D4A037]/20 disabled:opacity-60"
            >
              {savingDraft ? 'Salvando...' : '💾 Salvar Rascunho'}
            </button>
          </div>

          {zipError && (
            <div
              data-vgui-status="error"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              {zipError}
            </div>
          )}

          {draftsError && (
            <div
              data-vgui-status="error"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              {draftsError}
            </div>
          )}

          {draftsNotice && !draftsError && (
            <div
              data-vgui-status="success"
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
            >
              {draftsNotice}
            </div>
          )}

          {exporter.exportState === 'exporting' && (
            <div
              data-vgui-status="warning"
              className="space-y-2 rounded-xl border border-[#C41E28]/40 bg-[#C41E28]/10 p-3"
            >
              <div className="flex items-center justify-between text-xs font-bold text-white">
                <span>Renderizando no Navegador (30 FPS)...</span>
                <span className="font-mono text-[#FF7A82]">{exporter.exportProgress}%</span>
              </div>
              <div
                data-vgui-progress-track="true"
                className="h-2.5 w-full overflow-hidden rounded-full bg-[#1C2028]"
              >
                <div
                  data-vgui-progress-fill="true"
                  className="h-full rounded-full bg-gradient-to-r from-[#C41E28] to-[#D4A037] transition-[width] duration-150"
                  style={{ width: `${exporter.exportProgress}%` }}
                />
              </div>
              <button
                type="button"
                onClick={exporter.cancelExport}
                data-vgui-variant="danger"
                className="min-h-[40px] w-full cursor-pointer rounded-lg border border-white/15 bg-[#101216] py-1.5 text-xs font-semibold text-[#E5E7EB] hover:bg-[#1A1E26]"
              >
                Cancelar Renderização
              </button>
            </div>
          )}

          {exporter.exportError && (
            <div
              data-vgui-status="error"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              {exporter.exportError}
            </div>
          )}

          {exporter.exportState === 'done' && exporter.exportedUrl && (
            <div
              data-vgui-status="success"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-300">
                  Vídeo pronto (.{exporter.exportedExtension.toUpperCase()})
                </p>
                <p className="truncate text-[10px] text-emerald-200/80">
                  {exporter.exportMimeType}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={exporter.exportedUrl}
                  download={`dope-reddit-${aspectRatio.replace(':', 'x')}.${exporter.exportedExtension}`}
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-[#050507] hover:bg-emerald-400"
                >
                  ⬇ Baixar
                </a>
                <button
                  type="button"
                  onClick={exporter.cleanupExport}
                  className="cursor-pointer rounded-lg border border-emerald-500/30 px-2 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/10"
                >
                  Limpar
                </button>
              </div>
            </div>
          )}

          <div
            data-vgui-divider="true"
            className="flex flex-col-reverse gap-2.5 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <button
              type="button"
              onClick={() => onSelectStage('thumbnail')}
              className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/15 bg-[#14171D] px-5 py-2.5 text-sm font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] sm:w-auto"
            >
              ← Etapa Anterior
            </button>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {!isRenderDone && hyperframes.engineStatus.online && (
                <button
                  type="button"
                  onClick={handleCompleteProduction}
                  className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/15 bg-transparent px-4 py-2.5 text-xs font-bold text-[#8E929B] transition hover:bg-white/[0.05] hover:text-white sm:w-auto"
                >
                  Concluir sem Render →
                </button>
              )}

              {isRenderDone ? (
                <button
                  type="button"
                  onClick={handleCompleteProduction}
                  data-vgui-variant="primary"
                  className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#D4A037] px-6 py-2.5 text-sm font-extrabold text-[#050507] shadow-[0_0_20px_rgba(212,160,55,0.45)] transition hover:brightness-110 sm:w-auto"
                >
                  Concluir Produção 🏆
                </button>
              ) : hyperframes.engineStatus.online ? (
                <button
                  type="button"
                  disabled={hyperframes.renderState === 'rendering'}
                  onClick={() => void handleStartHyperframesRender()}
                  data-vgui-variant="primary"
                  className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] disabled:opacity-60 sm:w-auto"
                >
                  {hyperframes.renderState === 'rendering'
                    ? `Renderizando (${hyperframes.renderProgress}%)...`
                    : 'Renderizar MP4 HD'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCompleteProduction}
                  data-vgui-variant="primary"
                  className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] sm:w-auto"
                >
                  Concluir Produção →
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ============ ETAPA FINAL: PRONTO (TROFÉU) ============ */}
      {activeStage === 'complete' && (
        <StudioCompletionCard
          summary={{
            title: script.title.trim() || postTitle.trim() || 'Projeto sem título',
            subreddit: script.redditCard.subreddit || postSubreddit || 'r/stories',
            aspectRatio,
            durationLabel: formatClock(totalDurationSec),
            segmentsCount: script.segments.length,
            audioLabel: activeAudioSourceLabel,
            sfxCount: activeSfxCuesCount,
            sfxEnabled: sfxConfig.enabled,
            quality: hyperframesQuality,
            renderEngineLabel:
              hyperframes.renderState === 'done'
                ? 'HyperFrames MP4 HD'
                : exporter.exportState === 'done'
                  ? 'Exportador Canvas Navegador'
                  : 'Pronto para Render / .zip',
          }}
          hyperframesUrl={hyperframes.renderedUrl}
          hyperframesFormat={hyperframes.renderedFormat}
          savedVideoPath={hyperframes.savedVideoPath}
          savedSfxWavPath={hyperframes.savedSfxWavPath}
          browserExportUrl={exporter.exportedUrl}
          browserExportExt={exporter.exportedExtension}
          zipExporting={zipExporting}
          onDownloadZip={() => void handleDownloadHyperframesZip()}
          onDownloadThumbnail={handleDownloadThumbnail}
          onSaveDraft={() => void handleSaveDraft()}
          savingDraft={savingDraft}
          draftNotice={draftsNotice}
          draftError={draftsError}
          onReviewStep={(step) => onSelectStage(step)}
          onStartNewVideo={handleStartNewVideo}
        />
      )}
    </div>
  );
}
