import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  LocalMediaService,
  SFX_CATEGORIES,
  type SfxCategory,
} from './local-media.service';
import {
  thumbnailConceptVariantSchema,
  type ThumbnailConceptVariant,
} from './studio-thumbnail.service';

export const SCRIPT_PHASES = ['hook', 'setup', 'tension', 'climax', 'cta'] as const;
export const SFX_TRIGGERS = [
  'segment_start',
  'segment_mid',
  'segment_end',
  'hook_exit',
] as const;
export const STUDIO_VOICES = [
  'Algenib',
  'Enceladus',
  'Fenrir',
  'Kore',
  'Charon',
  'Sulafat',
  'Zephyr',
  'Puck',
] as const;
export const STORY_ARCHETYPES = [
  'revenge',
  'ulpt',
  'confession',
  'boru',
  'mystery',
  'general',
] as const;

export type ScriptPhase = (typeof SCRIPT_PHASES)[number];
export type SfxTrigger = (typeof SFX_TRIGGERS)[number];
export type StudioVoiceName = (typeof STUDIO_VOICES)[number];
export type StoryArchetype = (typeof STORY_ARCHETYPES)[number];

export interface StudioScriptSegment {
  id: string;
  phase: ScriptPhase;
  displayText: string;
  ttsTranscript: string;
  estimatedDurationSec: number;
}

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

export const studioSfxCueSchema = z.object({
  id: z.string().min(1).max(60),
  segmentId: z.string().min(1).max(60),
  trigger: z.enum(SFX_TRIGGERS),
  offsetSec: z.number().finite().min(-10).max(120).default(0),
  category: z.enum(SFX_CATEGORIES),
  label: z.string().min(1).max(120),
  searchQuery: z.string().min(1).max(120),
  volume: z.number().finite().min(0).max(1.5).default(0.35),
  assetId: z.string().max(512).optional(),
  assetName: z.string().max(160).optional(),
  enabled: z.boolean().default(true),
});

export const redditTopCommentSchema = z.object({
  author: z.string().min(1).max(120),
  body: z.string().min(1).max(1200),
  ups: z.number().finite().optional().default(0),
});

export const generateScriptRequestSchema = z.object({
  post: z.object({
    subreddit: z.string().min(1).max(100),
    title: z.string().min(1).max(400),
    author: z.string().min(1).max(120),
    ups: z.number().finite().nonnegative().optional(),
    num_comments: z.number().finite().nonnegative().optional(),
    selftext: z.string().max(12000).optional(),
    top_comments: z.array(redditTopCommentSchema).max(5).optional(),
  }),
  options: z.object({
    aspectRatio: z.enum(['9:16', '16:9']),
    targetDuration: z.enum(['short_60', 'medium_120', 'long_180']),
    tensionLevel: z.enum(['high_suspense', 'explosive_drama', 'cold_revenge', 'mystery_creep']),
    language: z.enum(['pt-BR', 'en-US']),
  }),
});

export type GenerateScriptRequest = z.infer<typeof generateScriptRequestSchema>;

const rawSfxCueSchema = z.object({
  id: z.string().optional(),
  segmentId: z.string().optional(),
  trigger: z.enum(SFX_TRIGGERS).catch('segment_start'),
  offsetSec: z.number().finite().catch(0),
  category: z.enum(SFX_CATEGORIES).catch('whoosh'),
  label: z.string().min(1).catch('Efeito Sonoro'),
  searchQuery: z.string().min(1).catch('whoosh transition'),
  volume: z.number().finite().catch(0.35),
  enabled: z.boolean().optional(),
});

const rawScriptResponseSchema = z.object({
  title: z.string().min(1),
  archetype: z.enum(STORY_ARCHETYPES).catch('general'),
  suggestedVoice: z.enum(STUDIO_VOICES).catch('Algenib'),
  ttsStyleInstruction: z.string().min(1),
  redditCard: z.object({
    subreddit: z.string().optional(),
    author: z.string().optional(),
    upsLabel: z.string().optional(),
    commentsLabel: z.string().optional(),
    hookTitle: z.string().min(1),
  }),
  segments: z
    .array(
      z.object({
        id: z.string().optional(),
        phase: z.enum(SCRIPT_PHASES).catch('tension'),
        displayText: z.string().min(1),
        ttsTranscript: z.string().min(1),
        estimatedDurationSec: z.number().finite().positive().catch(12),
      }),
    )
    .min(1)
    .max(12),
  sfxCues: z.array(rawSfxCueSchema).max(16).optional(),
  thumbnailConcepts: z.array(thumbnailConceptVariantSchema).max(6).optional(),
});

export const generatedStudioScriptSchema = z.object({
  title: z.string().min(1).max(200),
  archetype: z.enum(STORY_ARCHETYPES),
  suggestedVoice: z.enum(STUDIO_VOICES),
  ttsStyleInstruction: z.string().min(1).max(300),
  redditCard: z.object({
    subreddit: z.string().min(1).max(100),
    author: z.string().min(1).max(120),
    upsLabel: z.string().min(1).max(30),
    commentsLabel: z.string().min(1).max(30),
    hookTitle: z.string().min(1).max(300),
  }),
  segments: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        phase: z.enum(SCRIPT_PHASES),
        displayText: z.string().min(1).max(2500),
        ttsTranscript: z.string().min(1).max(3000),
        estimatedDurationSec: z.number().finite().positive().max(180),
      }),
    )
    .min(1)
    .max(12),
  sfxCues: z.array(studioSfxCueSchema).max(24).optional(),
  thumbnailConcepts: z.array(thumbnailConceptVariantSchema).max(6).optional(),
});

const STUDIO_SCRIPT_JSON_SCHEMA = {
  type: 'object',
  required: [
    'title',
    'archetype',
    'suggestedVoice',
    'ttsStyleInstruction',
    'redditCard',
    'segments',
    'sfxCues',
  ],
  properties: {
    title: {
      type: 'string',
      description: 'Short viral video title in the requested language (max 90 chars).',
    },
    archetype: {
      type: 'string',
      enum: [...STORY_ARCHETYPES],
      description: 'Narrative archetype matching the subreddit.',
    },
    suggestedVoice: {
      type: 'string',
      enum: [...STUDIO_VOICES],
      description: 'Best matching voice persona for the story tone.',
    },
    ttsStyleInstruction: {
      type: 'string',
      description: 'Concise turn-level TTS delivery style in English (max 200 chars).',
    },
    redditCard: {
      type: 'object',
      required: ['subreddit', 'author', 'upsLabel', 'commentsLabel', 'hookTitle'],
      properties: {
        subreddit: { type: 'string' },
        author: { type: 'string' },
        upsLabel: { type: 'string' },
        commentsLabel: { type: 'string' },
        hookTitle: {
          type: 'string',
          description: 'Punchy hook title displayed inside the Reddit card overlay.',
        },
      },
    },
    segments: {
      type: 'array',
      description: 'Ordered narration segments covering hook, setup, tension, climax, and cta.',
      items: {
        type: 'object',
        required: ['id', 'phase', 'displayText', 'ttsTranscript', 'estimatedDurationSec'],
        properties: {
          id: { type: 'string' },
          phase: { type: 'string', enum: [...SCRIPT_PHASES] },
          displayText: {
            type: 'string',
            description: 'Clean on-screen caption text WITHOUT any <...> vocal tags.',
          },
          ttsTranscript: {
            type: 'string',
            description:
              'Spoken narration text using UPPERCASE emphasis, ellipses "...", and inline vocal tags like <short pause>, <long pause>, <breath>, <sigh>.',
          },
          estimatedDurationSec: {
            type: 'number',
            description: 'Estimated spoken duration of this segment in seconds.',
          },
        },
      },
    },
    sfxCues: {
      type: 'array',
      description:
        '4 to 8 subtle, punchy sound-design cues synced to narration beats and transitions.',
      items: {
        type: 'object',
        required: ['id', 'segmentId', 'trigger', 'offsetSec', 'category', 'label', 'searchQuery', 'volume'],
        properties: {
          id: { type: 'string' },
          segmentId: {
            type: 'string',
            description: 'Target segment id matching segments[].id (e.g. seg-1, seg-2).',
          },
          trigger: { type: 'string', enum: [...SFX_TRIGGERS] },
          offsetSec: { type: 'number', description: 'Fine offset in seconds (usually 0).' },
          category: { type: 'string', enum: [...SFX_CATEGORIES] },
          label: { type: 'string', description: 'Short human-readable label for the cue.' },
          searchQuery: {
            type: 'string',
            description: 'English keyword(s) for Openverse/local library matching (e.g. "whoosh", "notification ping", "dramatic impact").',
          },
          volume: { type: 'number', description: 'Gain between 0.18 and 0.55.' },
        },
      },
    },
  },
};

const ARCHETYPE_VOICE_FALLBACK: Record<StoryArchetype, StudioVoiceName> = {
  revenge: 'Fenrir',
  ulpt: 'Puck',
  confession: 'Enceladus',
  boru: 'Algenib',
  mystery: 'Charon',
  general: 'Zephyr',
};

const ARCHETYPE_SFX_THEME: Record<StoryArchetype, string> = {
  revenge: 'cinematic',
  mystery: 'cinematic',
  confession: 'studio',
  boru: 'studio',
  ulpt: 'arcade',
  general: 'minimal',
};

const DURATION_GUIDANCE: Record<GenerateScriptRequest['options']['targetDuration'], string> = {
  short_60: '55-65 seconds total (~140-165 spoken words, 5 tight segments).',
  medium_120: '110-130 seconds total (~280-330 spoken words, 5-7 punchy segments).',
  long_180: '165-190 seconds total (~420-480 spoken words, 7-9 rich segments).',
};

const TENSION_GUIDANCE: Record<GenerateScriptRequest['options']['tensionLevel'], string> = {
  high_suspense: 'escalating suspense, crisp pacing, strategic pauses before every reveal',
  explosive_drama: 'explosive emotional drama, sharp disbelief, vivid confrontation beats',
  cold_revenge: 'calm, calculating, icy poetic-justice delivery with devastating payoff',
  mystery_creep: 'low, unsettling, eerie atmosphere focusing on uncanny details and lingering dread',
};

function formatSubreddit(subreddit: string): string {
  const clean = subreddit.trim();
  if (!clean) return 'r/reddit';
  return clean.startsWith('r/') ? clean : `r/${clean.replace(/^\/?r\//i, '')}`;
}

function formatCompactCount(count: number | undefined, fallbackLabel?: string): string {
  if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
    if (count >= 1_000_000) {
      return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
    }
    if (count >= 1_000) {
      return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
    }
    return String(Math.round(count));
  }
  return (fallbackLabel || '0').trim() || '0';
}

function stripVocalTags(text: string): string {
  return text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function detectArchetype(subreddit: string): StoryArchetype {
  const normalized = subreddit.toLowerCase();
  if (
    normalized.includes('maliciouscompliance') ||
    normalized.includes('prorevenge') ||
    normalized.includes('nuclearrevenge') ||
    normalized.includes('pettyrevenge')
  ) {
    return 'revenge';
  }
  if (normalized.includes('unethicallifeprotips') || normalized.includes('ulpt')) {
    return 'ulpt';
  }
  if (
    normalized.includes('amithedevil') ||
    normalized.includes('confession') ||
    normalized.includes('trueoffmychest') ||
    normalized.includes('amitheasshole')
  ) {
    return 'confession';
  }
  if (normalized.includes('bestofredditorupdates') || normalized.includes('adultery')) {
    return 'boru';
  }
  if (
    normalized.includes('letsnotmeet') ||
    normalized.includes('scams') ||
    normalized.includes('glitch_in_the_matrix') ||
    normalized.includes('nosleep')
  ) {
    return 'mystery';
  }
  return 'general';
}

function parseJsonResponse(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(cleaned);
}

function buildFallbackSfxCues(segments: StudioScriptSegment[]): Array<{
  segmentId: string;
  trigger: SfxTrigger;
  offsetSec: number;
  category: SfxCategory;
  label: string;
  searchQuery: string;
  volume: number;
}> {
  const cues: Array<{
    segmentId: string;
    trigger: SfxTrigger;
    offsetSec: number;
    category: SfxCategory;
    label: string;
    searchQuery: string;
    volume: number;
  }> = [];

  const first = segments[0];
  if (first) {
    cues.push({
      segmentId: first.id,
      trigger: 'segment_start',
      offsetSec: 0,
      category: 'pop',
      label: 'Entrada do Card Reddit',
      searchQuery: 'soft pop click',
      volume: 0.34,
    });
    if (segments.length > 1) {
      cues.push({
        segmentId: first.id,
        trigger: 'hook_exit',
        offsetSec: 0,
        category: 'whoosh',
        label: 'Transição para Legendas',
        searchQuery: 'whoosh swipe',
        volume: 0.32,
      });
    }
  }

  const tensionSeg = segments.find((s) => s.phase === 'tension');
  if (tensionSeg) {
    cues.push({
      segmentId: tensionSeg.id,
      trigger: 'segment_start',
      offsetSec: 0,
      category: 'riser',
      label: 'Subida de Tensão',
      searchQuery: 'tension riser build',
      volume: 0.28,
    });
  }

  const climaxSeg = segments.find((s) => s.phase === 'climax');
  if (climaxSeg) {
    cues.push({
      segmentId: climaxSeg.id,
      trigger: 'segment_start',
      offsetSec: 0,
      category: 'impact',
      label: 'Impacto do Clímax',
      searchQuery: 'dramatic hit impact',
      volume: 0.42,
    });
  }

  const ctaSeg = segments.find((s) => s.phase === 'cta');
  if (ctaSeg) {
    cues.push({
      segmentId: ctaSeg.id,
      trigger: 'segment_start',
      offsetSec: 0,
      category: 'reveal',
      label: 'Fechamento / CTA',
      searchQuery: 'complete reveal chime',
      volume: 0.3,
    });
  }

  return cues;
}

function buildPrompt(request: GenerateScriptRequest): string {
  const { post, options } = request;
  const subreddit = formatSubreddit(post.subreddit);
  const detectedArchetype = detectArchetype(subreddit);
  const languageLabel =
    options.language === 'pt-BR' ? 'Brazilian Portuguese (pt-BR)' : 'US English (en-US)';
  const commentsBlock =
    post.top_comments && post.top_comments.length > 0
      ? post.top_comments
          .map(
            (comment, idx) =>
              `${idx + 1}. u/${comment.author} (${comment.ups ?? 0} ups): ${comment.body}`,
          )
          .join('\n')
      : 'No top comments provided.';

  return [
    'You are an elite viral Reddit storytelling scriptwriter, TTS voice director, and sound designer.',
    'Adapt the source Reddit post into a high-retention narrated video script following the JSON schema strictly.',
    '',
    '## Retention Narrative Archetypes (from subreddit curation playbook)',
    '- revenge (r/MaliciousCompliance, r/ProRevenge, r/NuclearRevenge): Open the first 5 seconds with the exact abusive order or betrayal quote. Build patience step-by-step so the arrogant villain gets crushed by their own rule. Poetic-justice climax.',
    '- ulpt (r/UnethicalLifeProTips): Top comments carry the gold. Frame the hook as an impossible everyday problem and reveal the coldest loopholes/social-engineering solutions the internet gave.',
    '- confession (r/AmITheDevil, r/confession, r/TrueOffMyChest): Lean into cognitive dissonance or the heavy weight of a secret. Either open with the present-day fallout before rewinding, or keep the narrator chillingly self-righteous so viewers flood the comments.',
    '- boru (r/BestofRedditorUpdates, r/Adultery): Crisp chronological escalation from a tiny suspicious clue to chaotic updates, cold strategic maneuvers, and shocking fallout.',
    '- mystery (r/LetsNotMeet, r/Scams, r/Glitch_in_the_Matrix): Highlight the subtle detail that saved the narrator, unsettling psychological discomfort, or social-engineering breakdown. End with an open-ended question that makes viewers rewatch.',
    '- general: Strong pattern-interrupt hook, clear stakes, escalating tension, satisfying payoff, debate-provoking CTA.',
    '',
    '## Voice & TTS Rules',
    '- Write ALL spoken narration (`displayText`, `ttsTranscript`), `title`, `redditCard.hookTitle`, and `sfxCues[].label` in: ' + languageLabel + '.',
    '- Write `ttsStyleInstruction` in concise English (e.g., "dramatic, suspenseful Reddit storyteller building tension").',
    '- `displayText` MUST be clean subtitle-ready prose with NO `<...>` tags.',
    '- `ttsTranscript` MUST carry the SAME story words as `displayText`, enhanced for Gemini 3.8 TTS using occasional UPPERCASE emphasis on key words, ellipses "...", and inline vocal tags `<short pause>`, `<long pause>`, `<breath>`, `<sigh>`. Do NOT put non-vocal sound effects.',
    '- Suggest the best voice from: Algenib, Enceladus, Fenrir, Kore, Charon, Sulafat, Zephyr, Puck.',
    '',
    '## Sound Design (SFX Cues) Rules',
    '- Include 4 to 8 `sfxCues` aligned with key emotional beats and visual transitions.',
    '- Reference `segmentId` strictly as "seg-1", "seg-2", ... matching the index of `segments` (1-based).',
    '- Use `trigger`: "segment_start", "segment_mid", "hook_exit", or "segment_end".',
    '- Use `category` strictly from: whoosh, pop, impact, riser, notification, glitch, tension, reveal, ambient.',
    '- Keep `volume` subtle between 0.18 and 0.55 so SFX never drown out narration.',
    '- Put English descriptive terms in `searchQuery` (e.g., "swipe whoosh", "warning impact", "message notification").',
    '',
    '## Production Parameters',
    `- Aspect Ratio: ${options.aspectRatio}`,
    `- Target Duration: ${DURATION_GUIDANCE[options.targetDuration]}`,
    `- Tension Direction: ${TENSION_GUIDANCE[options.tensionLevel]}`,
    `- Suggested Archetype Hint: ${detectedArchetype}`,
    '',
    '## Source Reddit Post',
    `Subreddit: ${subreddit}`,
    `Author: u/${post.author}`,
    `Upvotes: ${post.ups ?? 0} | Comments: ${post.num_comments ?? 0}`,
    `Title: ${post.title}`,
    'Body:',
    (post.selftext || '').trim() ||
      '(Title-only post — expand faithfully based on title and comments without fabricating unrelated subplots.)',
    '',
    'Top Comments:',
    commentsBlock,
  ].join('\n');
}

export class StudioScriptService {
  private ai: GoogleGenAI;
  private localMedia: LocalMediaService;

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('Chave de API do Gemini não configurada.');
    }
    this.ai = new GoogleGenAI({ apiKey });
    this.localMedia = new LocalMediaService();
  }

  async execute(input: GenerateScriptRequest): Promise<GeneratedStudioScript> {
    const prompt = buildPrompt(input);
    const subreddit = formatSubreddit(input.post.subreddit);
    const fallbackArchetype = detectArchetype(subreddit);

    const interaction = await this.ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: STUDIO_SCRIPT_JSON_SCHEMA,
      },
    });

    const rawOutput = interaction.output_text;
    if (!rawOutput) {
      throw new Error('O Gemini não retornou nenhum roteiro estruturado.');
    }

    let parsedJson: unknown;
    try {
      parsedJson = parseJsonResponse(rawOutput);
    } catch {
      throw new Error('O Gemini retornou um JSON inválido para o roteiro.');
    }

    const rawResult = rawScriptResponseSchema.parse(parsedJson);
    const normalizedArchetype: StoryArchetype = rawResult.archetype || fallbackArchetype;
    const normalizedVoice: StudioVoiceName = STUDIO_VOICES.includes(rawResult.suggestedVoice)
      ? rawResult.suggestedVoice
      : ARCHETYPE_VOICE_FALLBACK[normalizedArchetype];

    const normalizedSegments: StudioScriptSegment[] = rawResult.segments.map((segment, index) => {
      const cleanDisplayText = stripVocalTags(segment.displayText);
      const safeDisplayText =
        cleanDisplayText || stripVocalTags(segment.ttsTranscript) || segment.displayText.trim();
      return {
        id: `seg-${index + 1}`,
        phase: segment.phase,
        displayText: safeDisplayText,
        ttsTranscript: segment.ttsTranscript.trim(),
        estimatedDurationSec: Math.max(1, Math.min(180, Math.round(segment.estimatedDurationSec))),
      };
    });

    const validSegmentIds = new Set(normalizedSegments.map((s) => s.id));
    const preferredTheme = ARCHETYPE_SFX_THEME[normalizedArchetype];
    const sourceCues =
      rawResult.sfxCues && rawResult.sfxCues.length > 0
        ? rawResult.sfxCues
        : buildFallbackSfxCues(normalizedSegments);

    const normalizedSfxCues: StudioSfxCue[] = sourceCues.map((cue, index) => {
      const targetSegId =
        cue.segmentId && validSegmentIds.has(cue.segmentId)
          ? cue.segmentId
          : normalizedSegments[Math.min(index, normalizedSegments.length - 1)].id;
      const matchedAsset = this.localMedia.pickBestLocalSfx(
        cue.category,
        cue.searchQuery,
        preferredTheme,
      );

      return {
        id: `sfx-${index + 1}`,
        segmentId: targetSegId,
        trigger: cue.trigger,
        offsetSec: Math.max(-5, Math.min(30, Number(cue.offsetSec.toFixed(2)) || 0)),
        category: cue.category,
        label: cue.label.trim().slice(0, 120),
        searchQuery: cue.searchQuery.trim().slice(0, 120),
        volume: Math.max(0.05, Math.min(1, Number(cue.volume.toFixed(2)) || 0.35)),
        assetId: matchedAsset?.id,
        assetName: matchedAsset?.name,
        enabled: true,
      };
    });

    return {
      title: rawResult.title.trim().slice(0, 200),
      archetype: normalizedArchetype,
      suggestedVoice: normalizedVoice,
      ttsStyleInstruction: rawResult.ttsStyleInstruction.trim().slice(0, 300),
      redditCard: {
        subreddit,
        author: input.post.author.replace(/^u\//i, '').trim() || 'anonymous',
        upsLabel: formatCompactCount(input.post.ups, rawResult.redditCard.upsLabel),
        commentsLabel: formatCompactCount(
          input.post.num_comments,
          rawResult.redditCard.commentsLabel,
        ),
        hookTitle:
          stripVocalTags(rawResult.redditCard.hookTitle).slice(0, 300) ||
          input.post.title.slice(0, 300),
      },
      segments: normalizedSegments,
      sfxCues: normalizedSfxCues,
    };
  }
}
