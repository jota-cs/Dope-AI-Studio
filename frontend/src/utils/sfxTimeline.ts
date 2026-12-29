import type {
  GeneratedStudioScript,
  LocalSfxAsset,
  SfxCategory,
  StoryArchetype,
  StudioSfxCue,
} from '../types/studio.types';
import type { TimedSegment } from './timelineSync';

export interface ResolvedSfxCue extends StudioSfxCue {
  resolvedStartSec: number;
  assetUrl?: string;
}

export const SFX_CATEGORY_LABELS: Record<SfxCategory, string> = {
  whoosh: 'Whoosh / Transição',
  pop: 'Pop / Clique',
  impact: 'Impacto / Hit',
  riser: 'Riser / Tensão',
  notification: 'Notificação',
  glitch: 'Glitch / Digital',
  tension: 'Suspense / Drone',
  reveal: 'Revelação / Final',
  ambient: 'Ambiente',
};

export const SFX_TRIGGER_LABELS: Record<StudioSfxCue['trigger'], string> = {
  segment_start: 'Início do bloco',
  segment_mid: 'Meio do bloco',
  hook_exit: 'Saída do card',
  segment_end: 'Fim do bloco',
};

const ARCHETYPE_THEME_PREF: Record<StoryArchetype, string> = {
  revenge: 'cinematic',
  mystery: 'cinematic',
  confession: 'studio',
  boru: 'studio',
  ulpt: 'arcade',
  general: 'minimal',
};

export function pickAssetFromLibrary(
  library: LocalSfxAsset[],
  category: SfxCategory,
  queryHint?: string,
  preferredTheme?: string,
): LocalSfxAsset | undefined {
  if (library.length === 0) return undefined;
  const tokens = (queryHint || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  const themeLower = preferredTheme?.toLowerCase();

  let best: LocalSfxAsset | undefined;
  let bestScore = -1;

  for (const item of library) {
    let score = 0;
    if (item.category === category) score += 20;
    if (item.pack === 'custom') score += 4;
    if (item.pack === 'openverse') score += 3;
    if (themeLower && item.theme?.toLowerCase() === themeLower) score += 8;

    const hay = `${item.name} ${item.filename} ${item.theme || ''}`.toLowerCase();
    for (const token of tokens) {
      if (hay.includes(token)) score += 6;
    }

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return best;
}

export function resolveTimedSfxCues(
  cues: StudioSfxCue[] | undefined,
  timedSegments: TimedSegment[],
  totalDurationSec: number,
  assetById: Map<string, LocalSfxAsset>,
): ResolvedSfxCue[] {
  if (!cues || cues.length === 0 || timedSegments.length === 0) return [];
  const safeMax = Math.max(0.1, totalDurationSec - 0.1);

  return cues.map((cue) => {
    const seg =
      timedSegments.find((s) => s.id === cue.segmentId) ?? timedSegments[0];

    let baseSec = seg.startSec;
    if (cue.trigger === 'segment_mid') {
      baseSec = seg.startSec + seg.durationSec * 0.5;
    } else if (cue.trigger === 'hook_exit') {
      baseSec = Math.max(0, (timedSegments[0]?.endSec ?? seg.endSec) - 0.3);
    } else if (cue.trigger === 'segment_end') {
      baseSec = Math.max(seg.startSec, seg.endSec - 0.35);
    }

    const resolvedStartSec = Math.max(
      0,
      Math.min(safeMax, Number((baseSec + (cue.offsetSec || 0)).toFixed(3))),
    );
    const asset = cue.assetId ? assetById.get(cue.assetId) : undefined;

    return {
      ...cue,
      resolvedStartSec,
      assetUrl: asset?.url,
      assetName: asset?.name || cue.assetName,
    };
  });
}

export function hydrateSfxCuesWithLibrary(
  cues: StudioSfxCue[] | undefined,
  library: LocalSfxAsset[],
  archetype: StoryArchetype,
): StudioSfxCue[] {
  if (!cues || cues.length === 0) return [];
  if (library.length === 0) return cues;
  const preferredTheme = ARCHETYPE_THEME_PREF[archetype];
  const byId = new Map(library.map((item) => [item.id, item]));

  return cues.map((cue) => {
    if (cue.assetId && byId.has(cue.assetId)) {
      const existing = byId.get(cue.assetId)!;
      return { ...cue, assetName: existing.name };
    }
    const matched = pickAssetFromLibrary(library, cue.category, cue.searchQuery, preferredTheme);
    if (!matched) return cue;
    return {
      ...cue,
      assetId: matched.id,
      assetName: matched.name,
    };
  });
}

export function buildAutoSfxCuesForScript(
  script: GeneratedStudioScript,
  library: LocalSfxAsset[],
): StudioSfxCue[] {
  const segments = script.segments;
  if (segments.length === 0) return [];
  const preferredTheme = ARCHETYPE_THEME_PREF[script.archetype];

  const templates: Array<{
    segmentId: string;
    trigger: StudioSfxCue['trigger'];
    offsetSec: number;
    category: SfxCategory;
    label: string;
    searchQuery: string;
    volume: number;
  }> = [];

  templates.push({
    segmentId: segments[0].id,
    trigger: 'segment_start',
    offsetSec: 0,
    category: 'pop',
    label: 'Entrada do Card Reddit',
    searchQuery: 'select press pop',
    volume: 0.34,
  });

  if (segments.length > 1) {
    templates.push({
      segmentId: segments[0].id,
      trigger: 'hook_exit',
      offsetSec: 0,
      category: 'whoosh',
      label: 'Transição para Legendas',
      searchQuery: 'swipe open whoosh',
      volume: 0.32,
    });
  }

  const tensionSeg = segments.find((s) => s.phase === 'tension');
  if (tensionSeg) {
    templates.push({
      segmentId: tensionSeg.id,
      trigger: 'segment_start',
      offsetSec: 0,
      category: 'riser',
      label: 'Subida de Tensão',
      searchQuery: 'loading connecting riser',
      volume: 0.28,
    });
  }

  const climaxSeg = segments.find((s) => s.phase === 'climax');
  if (climaxSeg) {
    templates.push({
      segmentId: climaxSeg.id,
      trigger: 'segment_start',
      offsetSec: 0,
      category: 'impact',
      label: 'Impacto do Clímax',
      searchQuery: 'warning blocked impact',
      volume: 0.42,
    });
  }

  const ctaSeg = segments.find((s) => s.phase === 'cta');
  if (ctaSeg) {
    templates.push({
      segmentId: ctaSeg.id,
      trigger: 'segment_start',
      offsetSec: 0,
      category: 'reveal',
      label: 'Fechamento / CTA',
      searchQuery: 'complete reward reveal',
      volume: 0.3,
    });
  }

  return templates.map((tpl, idx) => {
    const asset = pickAssetFromLibrary(library, tpl.category, tpl.searchQuery, preferredTheme);
    return {
      id: `sfx-auto-${idx + 1}-${Date.now().toString(36)}`,
      ...tpl,
      assetId: asset?.id,
      assetName: asset?.name,
      enabled: true,
    };
  });
}
