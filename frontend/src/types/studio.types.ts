export interface RedditTopComment {
  author: string;
  body: string;
  ups: number;
}

export interface RedditStoryItem {
  id: string;
  subreddit: string;
  title: string;
  author: string;
  ups: number;
  num_comments: number;
  permalink: string;
  selftext: string;
  top_comments?: RedditTopComment[];
}

export type AspectRatio = '9:16' | '16:9';
export type TargetDuration = 'short_60' | 'medium_120' | 'long_180';
export type TensionLevel =
  | 'high_suspense'
  | 'explosive_drama'
  | 'cold_revenge'
  | 'mystery_creep';
export type ScriptLanguage = 'pt-BR' | 'en-US';

export interface GenerateScriptRequest {
  post: {
    subreddit: string;
    title: string;
    author: string;
    ups?: number;
    num_comments?: number;
    selftext?: string;
    top_comments?: RedditTopComment[];
  };
  options: {
    aspectRatio: AspectRatio;
    targetDuration: TargetDuration;
    tensionLevel: TensionLevel;
    language: ScriptLanguage;
  };
}

export type ScriptPhase = 'hook' | 'setup' | 'tension' | 'climax' | 'cta';

export type StudioVoiceName =
  | 'Algenib'
  | 'Enceladus'
  | 'Fenrir'
  | 'Kore'
  | 'Charon'
  | 'Sulafat'
  | 'Zephyr'
  | 'Puck';

export type StoryArchetype =
  | 'revenge'
  | 'ulpt'
  | 'confession'
  | 'boru'
  | 'mystery'
  | 'general';

export type SfxCategory =
  | 'whoosh'
  | 'pop'
  | 'impact'
  | 'riser'
  | 'notification'
  | 'glitch'
  | 'tension'
  | 'reveal'
  | 'ambient';

export type SfxTrigger = 'segment_start' | 'segment_mid' | 'segment_end' | 'hook_exit';
export type SfxPack = 'starter' | 'openverse' | 'custom';

export interface StudioSfxCue {
  id: string;
  segmentId: string;
  trigger: SfxTrigger;
  offsetSec: number;
  category: SfxCategory;
  label: string;
  searchQuery: string;
  volume: number;
  assetId?: string;
  assetName?: string;
  enabled: boolean;
}

export interface StudioSfxConfig {
  enabled: boolean;
  autoDucking: boolean;
  exportSfxWav: boolean;
}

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

export interface SfxLibraryResponse {
  count: number;
  themes: string[];
  categories: SfxCategory[];
  items: LocalSfxAsset[];
}

export interface OpenverseAudioResult {
  id: string;
  title: string;
  creator: string;
  license: string;
  licenseVersion: string;
  attribution: string;
  durationMs: number;
  audioUrl: string;
  filetype: string;
  source: string;
  cachedAsset?: LocalSfxAsset;
}

export interface OpenverseSearchResponse {
  count: number;
  page: number;
  pageCount: number;
  results: OpenverseAudioResult[];
}

export interface EarshotStatusResponse {
  available: boolean;
  binary: string;
  installHint: string;
}

export interface EarshotCritiqueResponse {
  filePath: string;
  output: string;
}

export interface LocalBackgroundAsset {
  id: string;
  name: string;
  filename: string;
  url: string;
  sizeBytes: number;
}

export interface BackgroundLibraryResponse {
  count: number;
  items: LocalBackgroundAsset[];
}

export type VisualReadingMode = 'hook_card_captions' | 'reading_in_card';
export type RedditCardTheme = 'dark' | 'light';

export type ThumbnailLayoutPreset = 'reddit_spotlight' | 'split_drama' | 'viral_shock';
export type ThumbnailAngle = 'shock' | 'tension' | 'mystery';
export type ThumbnailModelTier = 'balanced' | 'fast';
export type ThumbnailBackdropMode = 'ai_art' | 'video_frame' | 'custom_image';

export interface ThumbnailConceptVariant {
  id: string;
  angle: ThumbnailAngle;
  angleLabel: string;
  headline: string;
  highlightWord: string;
  badgeText: string;
  subtext: string;
  layoutPreset: ThumbnailLayoutPreset;
  recommendedAccentHex: string;
  imagePrompt: string;
}

export interface GenerateThumbnailConceptsRequest {
  context: {
    title: string;
    subreddit: string;
    author: string;
    upsLabel?: string;
    commentsLabel?: string;
    hookTitle: string;
    archetype: StoryArchetype;
    tensionLevel: TensionLevel;
    aspectRatio: AspectRatio;
    language: ScriptLanguage;
    accentColor?: string;
    cardTheme?: RedditCardTheme;
    segmentsSummary: string;
  };
}

export interface GeneratedThumbnailConceptsResponse {
  variants: ThumbnailConceptVariant[];
}

export interface GenerateThumbnailImageRequest {
  prompt: string;
  aspectRatio: AspectRatio;
  modelTier?: ThumbnailModelTier;
}

export interface ThumbnailVisualSettings {
  aspectRatio: AspectRatio;
  backdropMode: ThumbnailBackdropMode;
  blurPx: number;
  dimOverlay: number;
  showMetrics: boolean;
  accentColor: string;
  cardTheme: RedditCardTheme;
}

export interface StudioScriptSegment {
  id: string;
  phase: ScriptPhase;
  displayText: string;
  ttsTranscript: string;
  estimatedDurationSec: number;
}

export interface GeneratedStudioScript {
  title: string;
  archetype: StoryArchetype;
  suggestedVoice: StudioVoiceName;
  ttsStyleInstruction: string;
  redditCard: {
    subreddit: string;
    author: string;
    upsLabel: string;
    commentsLabel: string;
    hookTitle: string;
  };
  segments: StudioScriptSegment[];
  sfxCues?: StudioSfxCue[];
  thumbnailConcepts?: ThumbnailConceptVariant[];
}

export interface StudioTtsRequest {
  transcript: string;
  voice: StudioVoiceName;
  style?: string;
  modelTier?: 'flash' | 'flash-lite';
}

export interface SaveVideoProjectRequest {
  id?: string;
  title: string;
  subreddit: string;
  aspectRatio: AspectRatio;
  visualMode: VisualReadingMode;
  voiceName: StudioVoiceName;
  scriptData: GeneratedStudioScript;
}

export interface SavedVideoProject {
  id: string;
  title: string;
  subreddit: string;
  aspectRatio: AspectRatio;
  visualMode: VisualReadingMode;
  voiceName: StudioVoiceName;
  scriptData: GeneratedStudioScript;
  createdAt?: string;
  updatedAt?: string;
}

export interface DeleteProjectResponse {
  deleted: true;
}

export interface BackgroundConfig {
  type: 'none' | 'local_file' | 'server_local' | 'external_url';
  videoUrl?: string;
  videoLabel?: string;
  localAssetId?: string;
  dimOverlay: number;
  videoPlaybackRate?: number;
  videoStartOffsetSec?: number;
}

export interface CustomExternalBgPreset {
  id: string;
  label: string;
  url: string;
  createdAt: string;
}

export interface VoiceOption {
  name: StudioVoiceName;
  label: string;
  profile: string;
  recommendedFor: string;
  genderLabel: 'Grave' | 'Neutra' | 'Expressiva' | 'Suave';
}

export interface ExtractorBatchPost {
  reddit_id?: string;
  titulo: string;
  autor?: string;
  upvotes?: number;
  comentarios?: number;
  texto_apoio?: string;
  link?: string;
  top_comments?: RedditTopComment[];
}

export interface ExtractorJsonBatch {
  subreddit?: string;
  posts_relevantes?: ExtractorBatchPost[];
}

export type VideoRenderEngine = 'hyperframes' | 'canvas_fallback';
export type GsapAnimationStyle = 'pop_dynamic' | 'editorial_smooth' | 'kinetic_tension';
export type HyperframesQuality = 'draft' | 'standard' | 'high';

export interface HyperframesEngineStatus {
  online: boolean;
  mode?: string;
  version?: string;
  ffmpegReady?: boolean;
  earshotReady?: boolean;
  earshotHint?: string;
  busy?: boolean;
  nodeVersion?: string;
  frontendServed?: boolean;
  networkUrls?: string[];
  mediaDir?: string;
  rendersDir?: string;
}

export interface RedditExtractorStatus {
  running: boolean;
  pid: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  selectedSubreddits: string[];
  logs: string[];
  pythonBin: string;
  hasEnvFile: boolean;
  availableSubreddits: string[];
}

export interface RedditExtractorBatchSummary {
  filename: string;
  subreddit: string;
  totalPosts: number;
  method: string;
  extractedAt: string | null;
  sizeBytes: number;
  updatedAt: string;
}

export interface RedditExtractorBatchesResponse {
  count: number;
  items: RedditExtractorBatchSummary[];
}

export type RedditPostSource = 'batch' | 'single_link';

export interface SavedRedditPostItem extends RedditStoryItem {
  dbId: string;
  redditId: string;
  source: RedditPostSource;
  sourceFile: string | null;
  extractedAt: string;
  usedCount: number;
}

export interface RedditPostsLibraryResponse {
  count: number;
  subreddits: string[];
  items: SavedRedditPostItem[];
}

export interface ExtractSingleRedditUrlResponse {
  post: SavedRedditPostItem;
  logs: string[];
}

export interface SyncRedditPostsResponse {
  syncedFiles: number;
  upsertedPosts: number;
  totalPosts: number;
}
