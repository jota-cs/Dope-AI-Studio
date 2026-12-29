import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ApiError, api } from '../../services/api';
import type {
  RedditExtractorStatus,
  RedditPostSource,
  RedditStoryItem,
} from '../../types/studio.types';
import {
  estimateReadingTime,
  extractRedditPostViaPython,
  fetchAllLocalRedditStories,
  isValidRedditUrl,
  normalizeSubreddit,
  syncLocalRedditStories,
  type LocalRedditStoryItem,
} from '../../utils/redditOrigin';
import { formatCompactCount } from '../../utils/timelineSync';

export type StoryOriginSource = 'link' | 'local' | 'sample';
type OriginMode = 'link' | 'local';
type LocalSortMode = 'recent' | 'upvotes' | 'shortest' | 'longest';
type LocalSourceFilter = 'all' | RedditPostSource;

interface StoryOriginStepProps {
  completed: boolean;
  currentStoryTitle: string;
  currentStorySubreddit: string;
  hasConfirmedOrigin: boolean;
  hasEditedScript: boolean;
  sampleStory: RedditStoryItem;
  showQuickBar: boolean;
  onToggleQuickBar: () => void;
  quickBarContent?: ReactNode;
  showDraftsPanel: boolean;
  onToggleDraftsPanel: () => void;
  draftsCountLabel?: string;
  draftsPanelContent?: ReactNode;
  onConfirmStory: (story: RedditStoryItem, source: StoryOriginSource) => void;
  onOpenRedditTab: () => void;
}

interface PendingOverwriteState {
  story: RedditStoryItem;
  source: StoryOriginSource;
}

function getTimestamp(iso: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isSameOriginStory(
  story: RedditStoryItem,
  currentTitle: string,
  currentSubreddit: string,
): boolean {
  const normalizedTargetTitle = story.title.trim().toLowerCase();
  const normalizedCurrentTitle = currentTitle.trim().toLowerCase();
  const normalizedTargetSub = normalizeSubreddit(story.subreddit).toLowerCase();
  const normalizedCurrentSub = normalizeSubreddit(currentSubreddit).toLowerCase();

  return (
    Boolean(normalizedTargetTitle) &&
    normalizedTargetTitle === normalizedCurrentTitle &&
    normalizedTargetSub === normalizedCurrentSub
  );
}

export function StoryOriginStep({
  completed,
  currentStoryTitle,
  currentStorySubreddit,
  hasConfirmedOrigin,
  hasEditedScript,
  sampleStory,
  showQuickBar,
  onToggleQuickBar,
  quickBarContent,
  showDraftsPanel,
  onToggleDraftsPanel,
  draftsCountLabel = '',
  draftsPanelContent,
  onConfirmStory,
  onOpenRedditTab,
}: StoryOriginStepProps) {
  const [mode, setMode] = useState<OriginMode>('link');

  // Modalidade 1: Extrair por Link (Python)
  const [urlInput, setUrlInput] = useState('');
  const [urlValidationError, setUrlValidationError] = useState('');
  const [fetchingLink, setFetchingLink] = useState(false);
  const [stoppingExtractor, setStoppingExtractor] = useState(false);
  const [linkFetchError, setLinkFetchError] = useState('');
  const [extractLogs, setExtractLogs] = useState<string[]>([]);
  const [showFinalLogs, setShowFinalLogs] = useState(false);
  const [extractedPost, setExtractedPost] = useState<LocalRedditStoryItem | null>(null);
  const [expandFetchedText, setExpandFetchedText] = useState(false);
  const [expandTopComments, setExpandTopComments] = useState(false);
  const liveLogsPreRef = useRef<HTMLPreElement | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  // Modalidade 2: Posts Prontos (Biblioteca SQLite)
  const [localStories, setLocalStories] = useState<LocalRedditStoryItem[]>([]);
  const [localLoadedOnce, setLocalLoadedOnce] = useState(false);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [localError, setLocalError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<LocalSortMode>('recent');
  const [sourceFilter, setSourceFilter] = useState<LocalSourceFilter>('all');
  const [activeSubFilter, setActiveSubFilter] = useState<string>('ALL');
  const [selectedLocalId, setSelectedLocalId] = useState<string | null>(null);

  // Modais
  const [peekStory, setPeekStory] = useState<LocalRedditStoryItem | null>(null);
  const [pendingOverwrite, setPendingOverwrite] = useState<PendingOverwriteState | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
    };
  }, [stopPolling]);

  useEffect(() => {
    if (fetchingLink && liveLogsPreRef.current) {
      liveLogsPreRef.current.scrollTop = liveLogsPreRef.current.scrollHeight;
    }
  }, [extractLogs, fetchingLink]);

  const upsertLocalStory = useCallback((story: LocalRedditStoryItem) => {
    setLocalStories((prev) => {
      const targetKey = story.dbId || story.id;
      const filtered = prev.filter((item) => {
        if (story.dbId && item.dbId === story.dbId) return false;
        if (story.redditId && item.redditId === story.redditId) return false;
        return (item.dbId || item.id) !== targetKey;
      });
      return [story, ...filtered];
    });
  }, []);

  const loadLocalLibrary = useCallback(async () => {
    setLoadingLocal(true);
    setLocalError('');
    try {
      const stories = await fetchAllLocalRedditStories();
      setLocalStories(stories);
      setLocalLoadedOnce(true);
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar a biblioteca local de histórias do Reddit.',
      );
      setLocalLoadedOnce(true);
    } finally {
      setLoadingLocal(false);
    }
  }, []);

  const handleSyncLocalBatches = useCallback(async () => {
    setSyncingLocal(true);
    setLocalError('');
    setSyncNotice('');
    try {
      const { sync, items } = await syncLocalRedditStories();
      setLocalStories(items);
      setLocalLoadedOnce(true);
      setSyncNotice(
        `${sync.totalPosts} post${sync.totalPosts === 1 ? '' : 's'} sincronizado${
          sync.totalPosts === 1 ? '' : 's'
        } de output_lotes/ (${sync.syncedFiles} arquivo${
          sync.syncedFiles === 1 ? '' : 's'
        }, ${sync.upsertedPosts} atualizado${sync.upsertedPosts === 1 ? '' : 's'}).`,
      );
    } catch (err: unknown) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível sincronizar os lotes de output_lotes/.',
      );
    } finally {
      setSyncingLocal(false);
    }
  }, []);

  // Auto-carrega a biblioteca local na primeira troca para Modalidade 2
  useEffect(() => {
    if (mode === 'local' && !localLoadedOnce && !loadingLocal && !syncingLocal) {
      void loadLocalLibrary();
    }
  }, [loadLocalLibrary, loadingLocal, localLoadedOnce, mode, syncingLocal]);

  // Fecha modais com tecla Escape
  useEffect(() => {
    if (!peekStory && !pendingOverwrite) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (pendingOverwrite) {
        setPendingOverwrite(null);
      } else if (peekStory) {
        setPeekStory(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [peekStory, pendingOverwrite]);

  const requestConfirmStory = useCallback(
    (story: RedditStoryItem, source: StoryOriginSource) => {
      const differsFromCurrent = !isSameOriginStory(
        story,
        currentStoryTitle,
        currentStorySubreddit,
      );
      if (hasConfirmedOrigin && hasEditedScript && differsFromCurrent) {
        setPendingOverwrite({ story, source });
        return;
      }
      onConfirmStory(story, source);
    },
    [currentStorySubreddit, currentStoryTitle, hasConfirmedOrigin, hasEditedScript, onConfirmStory],
  );

  const pollExtractorStatus = useCallback(async () => {
    try {
      const status = await api.get<RedditExtractorStatus>('/reddit/extractor/status');
      if (Array.isArray(status.logs) && status.logs.length > 0) {
        setExtractLogs(status.logs);
      }
    } catch {
      // Silencioso durante polling; o resultado principal virá de POST /extract-url
    }
  }, []);

  const handleCancelExtraction = useCallback(async () => {
    setStoppingExtractor(true);
    try {
      const status = await api.post<RedditExtractorStatus>('/reddit/extractor/stop', {});
      if (Array.isArray(status.logs) && status.logs.length > 0) {
        setExtractLogs(status.logs);
      }
    } catch {
      // Mantém estado até o request principal finalizar
    } finally {
      setStoppingExtractor(false);
    }
  }, []);

  const handleFetchRedditLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = urlInput.trim();
    setLinkFetchError('');
    setUrlValidationError('');

    if (!trimmed) {
      setUrlValidationError('Cole uma URL válida de post do Reddit antes de extrair.');
      return;
    }

    if (!isValidRedditUrl(trimmed)) {
      setUrlValidationError(
        'URL inválida. Use um link http(s) de reddit.com, subdomínio *.reddit.com ou redd.it.',
      );
      return;
    }

    setFetchingLink(true);
    setStoppingExtractor(false);
    setExtractedPost(null);
    setExtractLogs(['Iniciando extrator Python (RedditUltimateContentExtractor)...']);
    setShowFinalLogs(false);
    setExpandFetchedText(false);
    setExpandTopComments(false);

    stopPolling();
    void pollExtractorStatus();
    pollTimerRef.current = window.setInterval(() => {
      void pollExtractorStatus();
    }, 1200);

    try {
      const { post, logs } = await extractRedditPostViaPython(trimmed);
      if (logs.length > 0) {
        setExtractLogs(logs);
      }
      setExtractedPost(post);
      upsertLocalStory(post);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.logs && err.logs.length > 0) {
        setExtractLogs(err.logs);
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Falha ao extrair post com o RedditUltimateContentExtractor.';
      setLinkFetchError(message);
    } finally {
      stopPolling();
      setFetchingLink(false);
      setStoppingExtractor(false);
    }
  };

  const fetchedReadingEstimate = useMemo(() => {
    if (!extractedPost) return null;
    return estimateReadingTime(extractedPost.title, extractedPost.selftext);
  }, [extractedPost]);

  const sourceCounts = useMemo(() => {
    let batch = 0;
    let singleLink = 0;
    for (const story of localStories) {
      if (story.source === 'single_link') {
        singleLink += 1;
      } else {
        batch += 1;
      }
    }
    return { all: localStories.length, batch, singleLink };
  }, [localStories]);

  const subredditCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const story of localStories) {
      if (sourceFilter !== 'all' && story.source !== sourceFilter) continue;
      const key = normalizeSubreddit(story.subreddit);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [localStories, sourceFilter]);

  const filteredLocalStories = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = localStories.filter((story) => {
      if (sourceFilter !== 'all' && story.source !== sourceFilter) {
        return false;
      }
      if (activeSubFilter !== 'ALL' && normalizeSubreddit(story.subreddit) !== activeSubFilter) {
        return false;
      }
      if (!query) return true;
      return (
        story.title.toLowerCase().includes(query) ||
        story.selftext.toLowerCase().includes(query) ||
        story.author.toLowerCase().includes(query) ||
        story.subreddit.toLowerCase().includes(query)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortMode === 'upvotes') return b.ups - a.ups;
      if (sortMode === 'shortest') return a.estimatedReadingSec - b.estimatedReadingSec;
      if (sortMode === 'longest') return b.estimatedReadingSec - a.estimatedReadingSec;
      const timeDiff = getTimestamp(b.extractedAt) - getTimestamp(a.extractedAt);
      if (timeDiff !== 0) return timeDiff;
      return b.ups - a.ups;
    });

    return sorted;
  }, [activeSubFilter, localStories, searchQuery, sortMode, sourceFilter]);

  const selectedLocalStory = useMemo(
    () => localStories.find((story) => story.id === selectedLocalId) ?? null,
    [localStories, selectedLocalId],
  );

  const handleCardKeyDown = (event: KeyboardEvent<HTMLElement>, storyId: string) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelectedLocalId(storyId);
    }
  };

  const hasActiveFilters =
    searchQuery.trim().length > 0 || activeSubFilter !== 'ALL' || sourceFilter !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setActiveSubFilter('ALL');
    setSourceFilter('all');
  };

  return (
    <section
      key="step-origin"
      data-vgui-tabpanel="true"
      data-vgui-surface="window"
      className="studio-step-enter space-y-5 rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
    >
      {/* Header */}
      <div className="space-y-1 border-b border-white/[0.06] pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold tracking-[0.14em] text-[#C41E28] uppercase">
            Etapa 1 de 7
          </span>
          {completed && (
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
          Origem da <span className="text-[#C41E28]">História</span>
        </h2>
        <p className="text-xs leading-relaxed text-[#8E929B] sm:text-sm">
          Envie um link do Reddit ou escolha uma história da sua biblioteca local antes de gerar ou
          editar o roteiro na próxima etapa.
        </p>
      </div>

      {/* Quick Actions Bar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          onClick={onToggleQuickBar}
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
          onClick={onToggleDraftsPanel}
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

        <button
          type="button"
          onClick={() => requestConfirmStory(sampleStory, 'sample')}
          className="min-h-[44px] flex-1 cursor-pointer rounded-xl border border-[#D4A037]/40 bg-[#D4A037]/10 px-3.5 py-2 text-xs font-bold text-[#D4A037] transition hover:bg-[#D4A037]/20 sm:flex-none"
        >
          ✨ Carregar História de Exemplo
        </button>
      </div>

      {showQuickBar && quickBarContent}
      {showDraftsPanel && draftsPanelContent}

      {/* Mode Switcher Tabs */}
      <div
        data-vgui-tablist="origin-mode"
        role="tablist"
        aria-label="Modo de origem da história"
        className="grid grid-cols-2 gap-2 rounded-xl border border-white/[0.08] bg-[#08090C] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'link'}
          data-vgui-tab="true"
          data-vgui-active={mode === 'link' ? 'true' : undefined}
          onClick={() => setMode('link')}
          className={`min-h-[44px] cursor-pointer rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm ${
            mode === 'link'
              ? 'bg-[#C41E28] text-white'
              : 'text-[#8E929B] hover:bg-white/[0.04] hover:text-white'
          }`}
        >
          Extrair por Link (Python)
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'local'}
          data-vgui-tab="true"
          data-vgui-active={mode === 'local' ? 'true' : undefined}
          onClick={() => setMode('local')}
          className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm ${
            mode === 'local'
              ? 'bg-[#C41E28] text-white'
              : 'text-[#8E929B] hover:bg-white/[0.04] hover:text-white'
          }`}
        >
          <span>Posts Prontos</span>
          {localLoadedOnce && (
            <span
              data-vgui-badge="true"
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                mode === 'local'
                  ? 'bg-black/25 text-white'
                  : 'bg-white/[0.08] text-[#E5E7EB]'
              }`}
            >
              {localStories.length}
            </span>
          )}
        </button>
      </div>

      {/* ================= MODALIDADE 1: EXTRAIR POR LINK (PYTHON) ================= */}
      {mode === 'link' && (
        <div className="space-y-4">
          <form onSubmit={(e) => void handleFetchRedditLink(e)} className="space-y-3" noValidate>
            <p className="text-xs leading-relaxed text-[#8E929B]">
              Cole o link de um post do Reddit para acionar o{' '}
              <strong className="text-[#E5E7EB]">RedditUltimateContentExtractor</strong>{' '}
              (Python/SeleniumBase) e salvá-lo automaticamente no SQLite local.
            </p>
            <label htmlFor="reddit-origin-url" className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#E5E7EB]">
                URL do post do Reddit
              </span>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  id="reddit-origin-url"
                  type="url"
                  value={urlInput}
                  disabled={fetchingLink}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    if (urlValidationError) setUrlValidationError('');
                  }}
                  placeholder="https://www.reddit.com/r/confession/comments/..."
                  className="min-h-[46px] flex-1 rounded-xl border border-white/10 bg-[#08090C] px-3.5 py-2.5 text-sm text-white outline-none focus:border-[#C41E28] disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={fetchingLink}
                  data-vgui-variant="primary"
                  className="min-h-[46px] w-full shrink-0 cursor-pointer rounded-xl bg-[#C41E28] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {fetchingLink ? 'Extraindo com Python...' : 'Extrair Post (Python)'}
                </button>
              </div>
            </label>

            {urlValidationError && (
              <div
                data-vgui-status="error"
                role="alert"
                className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300"
              >
                {urlValidationError}
              </div>
            )}
          </form>

          {/* Console de logs ao vivo durante extração Python */}
          {fetchingLink && (
            <div
              data-vgui-surface="groupbox"
              className="space-y-2.5 rounded-xl border border-[#C41E28]/35 bg-[#08090C] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#E5E7EB]">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 animate-pulse rounded-full bg-[#D92632]"
                  />
                  <span>Extraindo com Python / SeleniumBase...</span>
                </div>
                <button
                  type="button"
                  data-vgui-variant="danger"
                  disabled={stoppingExtractor}
                  onClick={() => void handleCancelExtraction()}
                  className="min-h-[34px] cursor-pointer rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1 text-[11px] font-bold text-red-300 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {stoppingExtractor ? 'Cancelando...' : 'Cancelar'}
                </button>
              </div>
              <pre
                ref={liveLogsPreRef}
                data-vgui-surface="deep"
                className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.08] bg-[#050507] p-3 font-mono text-[11px] leading-relaxed text-[#E5E7EB]/90"
              >
                {extractLogs.length > 0
                  ? extractLogs.join('\n')
                  : 'Aguardando saída do extrator Python...'}
              </pre>
            </div>
          )}

          {/* Erro de extração */}
          {linkFetchError && !fetchingLink && (
            <div
              data-vgui-status="error"
              role="alert"
              className="space-y-3 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-200"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="font-bold text-red-300">Não foi possível extrair o post</p>
                  <p className="leading-relaxed text-red-200/90">{linkFetchError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMode('local')}
                  className="min-h-[40px] shrink-0 cursor-pointer rounded-lg border border-white/15 bg-[#101216] px-3.5 py-2 text-xs font-bold text-white transition hover:border-[#C41E28]/60 hover:bg-[#191C22]"
                >
                  Ir para Posts Prontos →
                </button>
              </div>

              {extractLogs.length > 0 && (
                <pre
                  data-vgui-surface="deep"
                  className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-red-500/25 bg-[#050507] p-3 font-mono text-[11px] leading-relaxed text-red-200/85"
                >
                  {extractLogs.slice(-20).join('\n')}
                </pre>
              )}
            </div>
          )}

          {/* Preview Card da história extraída */}
          {extractedPost && fetchedReadingEstimate && (
            <article
              data-vgui-origin-card="true"
              data-vgui-surface="groupbox"
              className="space-y-4 rounded-2xl border border-[#C41E28]/40 bg-[#08090C] p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  data-vgui-badge="true"
                  data-vgui-status="success"
                  className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-bold text-emerald-300"
                >
                  Link Extraído
                </span>
                <span
                  data-vgui-badge="true"
                  className="rounded-full bg-[#C41E28]/20 px-2.5 py-0.5 font-bold text-[#FF8A91]"
                >
                  {normalizeSubreddit(extractedPost.subreddit)}
                </span>
                <span className="text-[#8E929B]">
                  por <strong className="text-[#E5E7EB]">{extractedPost.author}</strong>
                </span>
                <span className="text-[#8E929B]">
                  ▲ {formatCompactCount(extractedPost.ups)}
                </span>
                <span className="text-[#8E929B]">
                  💬 {formatCompactCount(extractedPost.num_comments)}
                </span>
                <span
                  data-vgui-badge="true"
                  className="rounded-full border border-[#D4A037]/40 bg-[#D4A037]/10 px-2 py-0.5 font-semibold text-[#D4A037]"
                >
                  {fetchedReadingEstimate.label}
                </span>
              </div>

              <h3 className="text-base font-extrabold leading-snug text-white sm:text-lg">
                {extractedPost.title}
              </h3>

              {extractedPost.selftext.trim() ? (
                <div className="space-y-2">
                  <p
                    className={`whitespace-pre-wrap text-xs leading-relaxed text-[#E5E7EB]/90 sm:text-sm ${
                      expandFetchedText ? '' : 'line-clamp-5'
                    }`}
                  >
                    {extractedPost.selftext}
                  </p>
                  {extractedPost.selftext.length > 280 && (
                    <button
                      type="button"
                      onClick={() => setExpandFetchedText((prev) => !prev)}
                      className="cursor-pointer text-xs font-bold text-[#D92632] transition hover:text-[#FF7A82]"
                    >
                      {expandFetchedText ? 'Recolher texto' : 'Ler texto completo'}
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-xs italic text-[#8E929B]">
                  Este post não possui corpo de texto adicional (apenas título).
                </p>
              )}

              {/* Preview opcional de top_comments */}
              {extractedPost.top_comments && extractedPost.top_comments.length > 0 && (
                <div className="space-y-2 border-t border-white/[0.06] pt-3">
                  <button
                    type="button"
                    aria-expanded={expandTopComments}
                    onClick={() => setExpandTopComments((prev) => !prev)}
                    className="cursor-pointer text-xs font-bold text-[#E5E7EB] transition hover:text-white"
                  >
                    {expandTopComments ? '▾' : '▸'} Principais comentários (
                    {extractedPost.top_comments.length})
                  </button>
                  {expandTopComments && (
                    <div className="space-y-2">
                      {extractedPost.top_comments.map((comment, idx) => (
                        <div
                          key={`${extractedPost.id}-top-${idx}`}
                          data-vgui-surface="inset"
                          className="rounded-xl border border-white/[0.06] bg-[#101216] p-3 text-xs"
                        >
                          <div className="mb-1 flex items-center justify-between text-[11px] text-[#8E929B]">
                            <strong className="text-[#E5E7EB]">{comment.author}</strong>
                            <span>▲ {formatCompactCount(comment.ups)}</span>
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed text-[#E5E7EB]/90">
                            {comment.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Logs finais colapsáveis */}
              {extractLogs.length > 0 && (
                <div className="space-y-2 border-t border-white/[0.06] pt-3">
                  <button
                    type="button"
                    aria-expanded={showFinalLogs}
                    onClick={() => setShowFinalLogs((prev) => !prev)}
                    className="cursor-pointer text-[11px] font-bold text-[#8E929B] transition hover:text-[#E5E7EB]"
                  >
                    {showFinalLogs ? '▾ Ocultar logs da extração' : '▸ Ver logs da extração'} (
                    {extractLogs.length})
                  </button>
                  {showFinalLogs && (
                    <pre
                      data-vgui-surface="deep"
                      className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.08] bg-[#050507] p-3 font-mono text-[11px] leading-relaxed text-[#E5E7EB]/85"
                    >
                      {extractLogs.join('\n')}
                    </pre>
                  )}
                </div>
              )}

              <div
                data-vgui-divider="true"
                className="flex flex-col gap-2 border-t border-white/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="text-[11px] text-[#8E929B]">
                  Salvo automaticamente no SQLite e disponível em{' '}
                  <strong className="text-[#E5E7EB]">Posts Prontos</strong>.
                </span>
                <button
                  type="button"
                  data-vgui-variant="primary"
                  onClick={() => requestConfirmStory(extractedPost, 'link')}
                  className="min-h-[46px] w-full shrink-0 cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] sm:w-auto"
                >
                  Confirmar e ir para o Roteiro →
                </button>
              </div>
            </article>
          )}
        </div>
      )}

      {/* ================= MODALIDADE 2: POSTS PRONTOS (SQLITE) ================= */}
      {mode === 'local' && (
        <div className={`space-y-4 ${selectedLocalStory ? 'pb-24' : ''}`}>
          {/* Barra de Busca, Ordenação, Fonte e Chips de Subreddit */}
          <div
            data-vgui-surface="groupbox"
            className="space-y-3 rounded-xl border border-white/[0.08] bg-[#08090C] p-3.5 sm:p-4"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por título, texto, autor ou subreddit..."
                  aria-label="Buscar posts prontos"
                  className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#101216] px-3.5 py-2 text-xs text-white outline-none focus:border-[#C41E28] sm:text-sm"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as LocalSortMode)}
                  aria-label="Ordenar posts prontos"
                  className="min-h-[42px] flex-1 rounded-xl border border-white/10 bg-[#101216] px-3 py-2 text-xs font-semibold text-white outline-none focus:border-[#C41E28] sm:flex-none"
                >
                  <option value="recent">Mais recentes</option>
                  <option value="upvotes">Mais votados</option>
                  <option value="shortest">Mais curtos</option>
                  <option value="longest">Mais longos</option>
                </select>

                <button
                  type="button"
                  disabled={loadingLocal || syncingLocal}
                  onClick={() => void handleSyncLocalBatches()}
                  className="min-h-[42px] shrink-0 cursor-pointer rounded-xl border border-white/10 bg-[#14171D] px-3 py-2 text-xs font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {syncingLocal ? 'Sincronizando...' : '↻ Sincronizar Lotes'}
                </button>
              </div>
            </div>

            {/* Filtro de Origem (Fonte) */}
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filtrar por origem"
            >
              <span className="mr-1 text-[10px] font-bold tracking-wider text-[#8E929B] uppercase">
                Origem:
              </span>
              {(
                [
                  { id: 'all', label: `Todos (${sourceCounts.all})` },
                  { id: 'batch', label: `Lotes Python (${sourceCounts.batch})` },
                  { id: 'single_link', label: `Links Extraídos (${sourceCounts.singleLink})` },
                ] as const
              ).map((option) => {
                const isActive = sourceFilter === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      setSourceFilter(option.id);
                      setActiveSubFilter('ALL');
                    }}
                    data-vgui-selected={isActive ? 'true' : undefined}
                    className={`min-h-[30px] cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                      isActive
                        ? 'border-[#D4A037] bg-[#D4A037]/20 text-[#D4A037]'
                        : 'border-white/10 bg-[#101216] text-[#E5E7EB] hover:border-white/25'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            {subredditCounts.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Filtrar por subreddit"
              >
                <button
                  type="button"
                  onClick={() => setActiveSubFilter('ALL')}
                  data-vgui-selected={activeSubFilter === 'ALL' ? 'true' : undefined}
                  className={`min-h-[32px] cursor-pointer rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                    activeSubFilter === 'ALL'
                      ? 'border-[#C41E28] bg-[#C41E28] text-white'
                      : 'border-white/10 bg-[#101216] text-[#E5E7EB] hover:border-white/25'
                  }`}
                >
                  Todos (
                  {sourceFilter === 'all'
                    ? sourceCounts.all
                    : sourceFilter === 'batch'
                      ? sourceCounts.batch
                      : sourceCounts.singleLink}
                  )
                </button>

                {subredditCounts.map(([sub, count]) => {
                  const isActive = activeSubFilter === sub;
                  return (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setActiveSubFilter(sub)}
                      data-vgui-selected={isActive ? 'true' : undefined}
                      className={`min-h-[32px] cursor-pointer rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                        isActive
                          ? 'border-[#C41E28] bg-[#C41E28] text-white'
                          : 'border-white/10 bg-[#101216] text-[#E5E7EB] hover:border-white/25'
                      }`}
                    >
                      {sub} ({count})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {syncNotice && (
            <div
              data-vgui-status="success"
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-300"
            >
              <span>{syncNotice}</span>
              <button
                type="button"
                aria-label="Fechar aviso de sincronização"
                onClick={() => setSyncNotice('')}
                className="cursor-pointer px-1 text-xs font-bold text-emerald-200 hover:text-white"
              >
                ×
              </button>
            </div>
          )}

          {localError && (
            <div
              data-vgui-status="error"
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-300"
            >
              {localError}
            </div>
          )}

          {/* Skeleton Loading State */}
          {loadingLocal && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-busy="true">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={`skeleton-${idx}`}
                  data-vgui-surface="inset"
                  className="animate-pulse space-y-3 rounded-2xl border border-white/[0.06] bg-[#08090C] p-4"
                >
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-24 rounded bg-white/10" />
                    <div className="h-3 w-16 rounded bg-white/[0.06]" />
                  </div>
                  <div className="h-4 w-11/12 rounded bg-white/10" />
                  <div className="space-y-1.5">
                    <div className="h-3 w-full rounded bg-white/[0.06]" />
                    <div className="h-3 w-5/6 rounded bg-white/[0.06]" />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <div className="h-3 w-28 rounded bg-white/[0.06]" />
                    <div className="h-7 w-28 rounded-lg bg-white/10" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Estado: Biblioteca local vazia */}
          {!loadingLocal && localLoadedOnce && localStories.length === 0 && !localError && (
            <div
              data-vgui-surface="inset"
              className="space-y-4 rounded-2xl border border-dashed border-white/15 bg-[#08090C] px-5 py-10 text-center"
            >
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-white">
                  Nenhum post pronto encontrado no SQLite ainda
                </h3>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-[#8E929B]">
                  Clique em <strong>Sincronizar Lotes</strong> para importar os arquivos de{' '}
                  <code>output_lotes/</code>, extraia um post por link ou execute o extrator na
                  aba Reddit.
                </p>
              </div>
              <div className="flex flex-col justify-center gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setMode('link')}
                  className="min-h-[42px] cursor-pointer rounded-xl border border-white/15 bg-[#14171D] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#1E222B]"
                >
                  Extrair por Link (Python)
                </button>
                <button
                  type="button"
                  onClick={onOpenRedditTab}
                  data-vgui-variant="primary"
                  className="min-h-[42px] cursor-pointer rounded-xl bg-[#C41E28] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#D92632]"
                >
                  Abrir Aba Reddit
                </button>
              </div>
            </div>
          )}

          {/* Estado: Nenhum resultado para o filtro atual */}
          {!loadingLocal && localStories.length > 0 && filteredLocalStories.length === 0 && (
            <div
              data-vgui-surface="inset"
              className="space-y-3 rounded-2xl border border-dashed border-white/15 bg-[#08090C] px-5 py-8 text-center"
            >
              <p className="text-xs text-[#8E929B]">
                Nenhuma história corresponde aos filtros ou busca atual.
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="min-h-[38px] cursor-pointer rounded-xl border border-white/15 bg-[#14171D] px-4 py-1.5 text-xs font-bold text-white transition hover:bg-[#1E222B]"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          )}

          {/* Grid de Cards */}
          {!loadingLocal && filteredLocalStories.length > 0 && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredLocalStories.map((story) => {
                const isSelected = story.id === selectedLocalId;
                const readEstimate = estimateReadingTime(story.title, story.selftext);
                const isSingleLink = story.source === 'single_link';

                return (
                  <article
                    key={story.dbId || story.id}
                    tabIndex={0}
                    aria-label={`${story.subreddit}: ${story.title}${
                      isSelected ? ' (selecionada)' : ''
                    }`}
                    data-vgui-origin-card="true"
                    data-vgui-selected={isSelected ? 'true' : undefined}
                    onClick={() => setSelectedLocalId(story.id)}
                    onKeyDown={(e) => handleCardKeyDown(e, story.id)}
                    className={`flex cursor-pointer flex-col justify-between gap-3 rounded-2xl border p-4 outline-none transition focus-visible:ring-2 focus-visible:ring-[#D4A037]/80 ${
                      isSelected
                        ? 'border-[#C41E28] bg-[#C41E28]/12 ring-1 ring-[#C41E28]/50'
                        : 'border-white/[0.08] bg-[#08090C] hover:border-white/25 hover:bg-[#0E1015]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span
                          data-vgui-badge="true"
                          className={`rounded-full px-2 py-0.5 font-bold ${
                            isSingleLink
                              ? 'border border-[#D4A037]/40 bg-[#D4A037]/15 text-[#D4A037]'
                              : 'border border-white/15 bg-white/[0.06] text-[#E5E7EB]'
                          }`}
                        >
                          {isSingleLink ? 'Link' : 'Lote'}
                        </span>
                        <span
                          data-vgui-badge="true"
                          className="rounded-full bg-[#C41E28]/20 px-2 py-0.5 font-bold text-[#FF8A91]"
                        >
                          {normalizeSubreddit(story.subreddit)}
                        </span>
                        <span className="truncate text-[#8E929B]">{story.author}</span>
                        {isSelected && (
                          <span
                            data-vgui-badge="true"
                            data-vgui-status="success"
                            className="ml-auto rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-300"
                          >
                            Selecionada
                          </span>
                        )}
                      </div>

                      <h3 className="line-clamp-2 text-sm font-bold leading-snug text-white">
                        {story.title}
                      </h3>

                      <p className="line-clamp-3 text-xs leading-relaxed text-[#8E929B]">
                        {story.selftext || 'Post sem corpo de texto adicional.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#8E929B]">
                        <span>▲ {formatCompactCount(story.ups)}</span>
                        <span>💬 {formatCompactCount(story.num_comments)}</span>
                        <span className="font-semibold text-[#D4A037]">{readEstimate.label}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPeekStory(story);
                        }}
                        className="cursor-pointer rounded-lg border border-white/10 bg-[#14171D] px-2.5 py-1.5 text-[11px] font-bold text-[#E5E7EB] transition hover:border-white/25 hover:text-white"
                      >
                        Espiar texto completo
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Sticky Bottom Action Bar */}
          {selectedLocalStory && (
            <div
              data-vgui-sticky-bar="true"
              className="sticky bottom-3 z-20 flex flex-col gap-3 rounded-2xl border border-[#C41E28]/60 bg-[#0A0B0E]/95 p-3.5 shadow-2xl shadow-black/70 backdrop-blur sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  <span
                    data-vgui-badge="true"
                    className={`rounded-full px-2 py-0.5 font-bold ${
                      selectedLocalStory.source === 'single_link'
                        ? 'border border-[#D4A037]/40 bg-[#D4A037]/15 text-[#D4A037]'
                        : 'border border-white/15 bg-white/[0.06] text-[#E5E7EB]'
                    }`}
                  >
                    {selectedLocalStory.source === 'single_link' ? 'Link' : 'Lote'}
                  </span>
                  <span
                    data-vgui-badge="true"
                    className="rounded-full bg-[#C41E28]/25 px-2 py-0.5 font-bold text-[#FF8A91]"
                  >
                    {normalizeSubreddit(selectedLocalStory.subreddit)}
                  </span>
                  <span className="font-semibold text-[#D4A037]">
                    {estimateReadingTime(selectedLocalStory.title, selectedLocalStory.selftext).label}
                  </span>
                </div>
                <p className="truncate text-xs font-bold text-white sm:text-sm">
                  {selectedLocalStory.title}
                </p>
              </div>
              <button
                type="button"
                data-vgui-variant="primary"
                onClick={() => requestConfirmStory(selectedLocalStory, 'local')}
                className="min-h-[46px] w-full shrink-0 cursor-pointer rounded-xl bg-[#C41E28] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] sm:w-auto"
              >
                Usar esta história e avançar →
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================= MODAL: ESPIAR TEXTO COMPLETO ================= */}
      {peekStory && (
        <div
          data-vgui-modal-backdrop="true"
          onClick={() => setPeekStory(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="peek-story-title"
            data-vgui-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#101216] shadow-2xl"
          >
            <div
              data-vgui-modal-header="true"
              className="flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0A0B0E] px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  data-vgui-badge="true"
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    peekStory.source === 'single_link'
                      ? 'border border-[#D4A037]/40 bg-[#D4A037]/15 text-[#D4A037]'
                      : 'border border-white/15 bg-white/[0.06] text-[#E5E7EB]'
                  }`}
                >
                  {peekStory.source === 'single_link' ? 'Link' : 'Lote'}
                </span>
                <span
                  data-vgui-badge="true"
                  className="shrink-0 rounded-full bg-[#C41E28]/25 px-2 py-0.5 text-[10px] font-bold text-[#FF8A91]"
                >
                  {normalizeSubreddit(peekStory.subreddit)}
                </span>
                <span className="truncate text-xs font-semibold text-[#8E929B]">
                  {peekStory.author}
                </span>
              </div>
              <button
                type="button"
                data-vgui-modal-close="true"
                aria-label="Fechar prévia da história"
                onClick={() => setPeekStory(null)}
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-[#14171D] text-xs font-bold text-[#E5E7EB] transition hover:border-white/30 hover:text-white"
              >
                X
              </button>
            </div>

            <div className="max-h-[65vh] space-y-4 overflow-y-auto p-4 sm:p-5">
              <div className="space-y-2">
                <h3
                  id="peek-story-title"
                  className="text-base font-extrabold leading-snug text-white sm:text-lg"
                >
                  {peekStory.title}
                </h3>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#8E929B]">
                  <span>▲ {formatCompactCount(peekStory.ups)} upvotes</span>
                  <span>💬 {formatCompactCount(peekStory.num_comments)} comentários</span>
                  <span className="font-semibold text-[#D4A037]">
                    {estimateReadingTime(peekStory.title, peekStory.selftext).label}
                  </span>
                </div>
              </div>

              <div
                data-vgui-surface="inset"
                className="rounded-xl border border-white/[0.08] bg-[#08090C] p-4"
              >
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#E5E7EB] sm:text-sm">
                  {peekStory.selftext || 'Este post não possui corpo de texto adicional.'}
                </p>
              </div>

              {peekStory.top_comments && peekStory.top_comments.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-bold tracking-wider text-[#8E929B] uppercase">
                    Principais comentários ({peekStory.top_comments.length})
                  </h4>
                  <div className="space-y-2">
                    {peekStory.top_comments.map((comment, idx) => (
                      <div
                        key={`${peekStory.id}-comment-${idx}`}
                        data-vgui-surface="inset"
                        className="rounded-xl border border-white/[0.06] bg-[#08090C] p-3 text-xs"
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px] text-[#8E929B]">
                          <strong className="text-[#E5E7EB]">{comment.author}</strong>
                          <span>▲ {formatCompactCount(comment.ups)}</span>
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed text-[#E5E7EB]/90">
                          {comment.body}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-white/[0.08] bg-[#0A0B0E] px-4 py-3 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() => setPeekStory(null)}
                className="min-h-[40px] w-full cursor-pointer rounded-xl border border-white/10 bg-[#14171D] px-4 py-2 text-xs font-bold text-[#E5E7EB] hover:bg-[#1E222B] sm:w-auto"
              >
                Fechar
              </button>
              <button
                type="button"
                data-vgui-variant="primary"
                onClick={() => {
                  setSelectedLocalId(peekStory.id);
                  setPeekStory(null);
                }}
                className="min-h-[40px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-5 py-2 text-xs font-bold text-white hover:bg-[#D92632] sm:w-auto"
              >
                Selecionar esta história
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: CONFIRMAR TROCA DE HISTÓRIA ================= */}
      {pendingOverwrite && (
        <div
          data-vgui-modal-backdrop="true"
          onClick={() => setPendingOverwrite(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="overwrite-origin-title"
            data-vgui-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[#C41E28]/50 bg-[#101216] shadow-2xl"
          >
            <div
              data-vgui-modal-header="true"
              className="flex items-center justify-between border-b border-white/[0.08] bg-[#0A0B0E] px-4 py-3"
            >
              <h3 id="overwrite-origin-title" className="text-sm font-bold text-white">
                Substituir história de origem?
              </h3>
              <button
                type="button"
                data-vgui-modal-close="true"
                aria-label="Cancelar troca de história"
                onClick={() => setPendingOverwrite(null)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-[#14171D] text-xs font-bold text-[#E5E7EB] hover:text-white"
              >
                X
              </button>
            </div>

            <div className="space-y-3 p-4 text-xs leading-relaxed text-[#E5E7EB] sm:text-sm">
              <p>
                Você já editou ou gerou um roteiro na etapa 2 (<strong>Roteiro</strong>). Trocar a
                história de origem vai atualizar os dados base do roteiro com a nova história
                selecionada:
              </p>
              <div
                data-vgui-surface="inset"
                className="rounded-xl border border-white/[0.08] bg-[#08090C] p-3 text-xs"
              >
                <p className="font-bold text-[#FF8A91]">
                  {normalizeSubreddit(pendingOverwrite.story.subreddit)}
                </p>
                <p className="mt-0.5 line-clamp-2 font-semibold text-white">
                  {pendingOverwrite.story.title}
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-white/[0.08] bg-[#0A0B0E] px-4 py-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setPendingOverwrite(null)}
                className="min-h-[40px] w-full cursor-pointer rounded-xl border border-white/10 bg-[#14171D] px-4 py-2 text-xs font-bold text-[#E5E7EB] hover:bg-[#1E222B] sm:w-auto"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-vgui-variant="primary"
                onClick={() => {
                  const chosen = pendingOverwrite;
                  setPendingOverwrite(null);
                  onConfirmStory(chosen.story, chosen.source);
                }}
                className="min-h-[40px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-5 py-2 text-xs font-bold text-white hover:bg-[#D92632] sm:w-auto"
              >
                Confirmar troca
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
