import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { api } from '../services/api';
import type {
  ExtractorBatchPost,
  ExtractorJsonBatch,
  RedditExtractorBatchesResponse,
  RedditExtractorBatchSummary,
  RedditExtractorStatus,
  RedditStoryItem,
} from '../types/studio.types';
import { formatCompactCount } from '../utils/timelineSync';

interface RedditManagerProps {
  onSelectPostForStudio?: (post: RedditStoryItem) => void;
}

type FilterMode = 'all' | 'popular' | 'discussed' | 'with_text';

function normalizeSubreddit(raw?: string): string {
  const cleaned = (raw ?? 'r/stories').trim();
  if (!cleaned) return 'r/stories';
  if (cleaned.startsWith('r/')) return cleaned;
  return `r/${cleaned.replace(/^\/+/, '')}`;
}

function sanitizeTopComments(raw: unknown): RedditStoryItem['top_comments'] {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((c) => {
      const author =
        typeof c.author === 'string' && c.author.trim() ? c.author.trim().slice(0, 120) : 'u/anonimo';
      const body = typeof c.body === 'string' ? c.body.trim().slice(0, 800) : '';
      const ups =
        typeof c.ups === 'number' && Number.isFinite(c.ups) && c.ups >= 0 ? Math.floor(c.ups) : 0;
      return { author, body, ups };
    })
    .filter((c) => c.body.length > 0)
    .slice(0, 5);
  return cleaned.length > 0 ? cleaned : undefined;
}

function parseExtractorJson(raw: unknown): RedditStoryItem[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .slice(0, 50)
      .map((item, idx) => ({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim().slice(0, 100)
            : `json_arr_${Date.now()}_${idx}`,
        subreddit: normalizeSubreddit(
          typeof item.subreddit === 'string' ? item.subreddit : 'r/reddit',
        ).slice(0, 100),
        title: (typeof item.title === 'string' ? item.title.trim() : 'Sem título').slice(0, 400),
        author: (
          typeof item.author === 'string' && item.author.trim() ? item.author.trim() : 'u/anonimo'
        ).slice(0, 120),
        ups:
          typeof item.ups === 'number' && Number.isFinite(item.ups)
            ? Math.max(0, Math.floor(item.ups))
            : 0,
        num_comments:
          typeof item.num_comments === 'number' && Number.isFinite(item.num_comments)
            ? Math.max(0, Math.floor(item.num_comments))
            : 0,
        permalink: typeof item.permalink === 'string' ? item.permalink : 'https://www.reddit.com',
        selftext: (typeof item.selftext === 'string' ? item.selftext.trim() : '').slice(0, 12000),
        top_comments: sanitizeTopComments(item.top_comments),
      }));
  }

  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Formato JSON inválido. Esperado objeto com "posts_relevantes" ou array de posts.');
  }

  const batch = raw as ExtractorJsonBatch;
  if (!Array.isArray(batch.posts_relevantes)) {
    throw new Error(
      'O arquivo JSON não contém o campo "posts_relevantes" esperado do extrator Python.',
    );
  }

  const subreddit = normalizeSubreddit(batch.subreddit).slice(0, 100);

  return batch.posts_relevantes.slice(0, 50).map((post: ExtractorBatchPost, idx: number) => ({
    id: post.reddit_id?.trim().slice(0, 100) || `extractor_${Date.now()}_${idx}`,
    subreddit,
    title: (post.titulo?.trim() || 'História sem título').slice(0, 400),
    author: (post.autor?.trim() || 'u/anonimo').slice(0, 120),
    ups:
      typeof post.upvotes === 'number' && Number.isFinite(post.upvotes)
        ? Math.max(0, Math.floor(post.upvotes))
        : 0,
    num_comments:
      typeof post.comentarios === 'number' && Number.isFinite(post.comentarios)
        ? Math.max(0, Math.floor(post.comentarios))
        : 0,
    permalink: post.link?.trim() || `https://www.reddit.com/${subreddit}`,
    selftext: (post.texto_apoio?.trim() || '').slice(0, 12000),
    top_comments: sanitizeTopComments(post.top_comments),
  }));
}

function formatBatchDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function RedditManager({ onSelectPostForStudio }: RedditManagerProps) {
  const [url, setUrl] = useState('');
  const [posts, setPosts] = useState<RedditStoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Extrator Python local (roda na máquina host)
  const [extractorStatus, setExtractorStatus] = useState<RedditExtractorStatus | null>(null);
  const [selectedSubs, setSelectedSubs] = useState<string[]>([]);
  const [batches, setBatches] = useState<RedditExtractorBatchSummary[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [loadingBatchName, setLoadingBatchName] = useState<string | null>(null);
  const [startingExtractor, setStartingExtractor] = useState(false);
  const [stoppingExtractor, setStoppingExtractor] = useState(false);
  const [extractorNotice, setExtractorNotice] = useState('');
  const [extractorError, setExtractorError] = useState('');
  const logsEndRef = useRef<HTMLDivElement | null>(null);
  const prevRunningRef = useRef<boolean>(false);

  const loadBatches = useCallback(async () => {
    setLoadingBatches(true);
    try {
      const res = await api.get<RedditExtractorBatchesResponse>('/reddit/extractor/batches');
      setBatches(res.items);
    } catch (err: unknown) {
      setExtractorError(
        err instanceof Error ? err.message : 'Não foi possível listar lotes em output_lotes/.',
      );
    } finally {
      setLoadingBatches(false);
    }
  }, []);

  const loadExtractorStatus = useCallback(async () => {
    try {
      const st = await api.get<RedditExtractorStatus>('/reddit/extractor/status');
      const wasRunning = prevRunningRef.current;
      prevRunningRef.current = st.running;
      setExtractorStatus(st);

      if (wasRunning && !st.running) {
        setExtractorNotice(
          st.exitCode === 0
            ? 'Extração Python concluída! Lotes atualizados abaixo.'
            : `Extração encerrada (código ${st.exitCode ?? 'manual'}).`,
        );
        void loadBatches();
      }
    } catch {
      // Silencioso durante polling transitório.
    }
  }, [loadBatches]);

  useEffect(() => {
    void loadExtractorStatus();
    void loadBatches();
  }, [loadBatches, loadExtractorStatus]);

  useEffect(() => {
    if (!extractorStatus?.running) return;
    const timer = window.setInterval(() => {
      void loadExtractorStatus();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [extractorStatus?.running, loadExtractorStatus]);

  useEffect(() => {
    if (extractorStatus?.logs.length) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [extractorStatus?.logs.length]);

  function toggleSubreddit(name: string) {
    setSelectedSubs((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
    );
  }

  async function handleRunExtractor() {
    setStartingExtractor(true);
    setExtractorError('');
    setExtractorNotice('');
    try {
      const st = await api.post<RedditExtractorStatus>('/reddit/extractor/run', {
        subreddits: selectedSubs.length > 0 ? selectedSubs : undefined,
      });
      prevRunningRef.current = st.running;
      setExtractorStatus(st);
      setExtractorNotice(
        'Extrator iniciado na máquina host (o Chromium abrirá na tela do servidor).',
      );
    } catch (err: unknown) {
      setExtractorError(
        err instanceof Error ? err.message : 'Não foi possível iniciar o extrator Python.',
      );
    } finally {
      setStartingExtractor(false);
    }
  }

  async function handleStopExtractor() {
    setStoppingExtractor(true);
    setExtractorError('');
    try {
      const st = await api.post<RedditExtractorStatus>('/reddit/extractor/stop', {});
      prevRunningRef.current = st.running;
      setExtractorStatus(st);
      setExtractorNotice('Extração encerrada manualmente.');
      void loadBatches();
    } catch (err: unknown) {
      setExtractorError(
        err instanceof Error ? err.message : 'Não foi possível parar o extrator Python.',
      );
    } finally {
      setStoppingExtractor(false);
    }
  }

  async function handleLoadServerBatch(batch: RedditExtractorBatchSummary) {
    setLoadingBatchName(batch.filename);
    setError('');
    setStatusMessage('');
    try {
      const raw = await api.get<unknown>(
        `/reddit/extractor/batches/${encodeURIComponent(batch.filename)}`,
      );
      const imported = parseExtractorJson(raw);
      setPosts(imported);
      setFilter('with_text');
      setStatusMessage(
        `Lote "${batch.subreddit}" carregado (${imported.length} história(s) de ${batch.filename}).`,
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : `Erro ao carregar o lote ${batch.filename}.`,
      );
    } finally {
      setLoadingBatchName(null);
    }
  }

  async function handleFetchReddit(event: FormEvent) {
    event.preventDefault();
    if (!url.trim()) return;

    setLoading(true);
    setError('');
    setStatusMessage('');
    try {
      const data = await api.post<RedditStoryItem[]>('/reddit/fetch', { url: url.trim() });
      setPosts(data);
      setStatusMessage(`${data.length} história(s) carregada(s) da URL.`);
      if (data.length === 0) {
        setError('Nenhum post encontrado para essa URL.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Falha ao buscar dados do Reddit.');
    } finally {
      setLoading(false);
    }
  }

  async function handleImportJsonFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setError('');
    setStatusMessage('');
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const imported = parseExtractorJson(parsed);
      setPosts(imported);
      setFilter('with_text');
      setStatusMessage(`Lote importado: ${imported.length} história(s) de "${file.name}".`);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? `Erro ao ler JSON: ${err.message}`
          : 'Não foi possível importar o arquivo JSON selecionado.',
      );
    } finally {
      event.target.value = '';
    }
  }

  const filteredPosts = useMemo(() => {
    const base =
      filter === 'with_text' ? posts.filter((p) => p.selftext.trim().length > 40) : [...posts];

    if (filter === 'popular') {
      return base.sort((a, b) => b.ups - a.ups);
    }
    if (filter === 'discussed') {
      return base.sort((a, b) => b.num_comments - a.num_comments);
    }
    if (filter === 'with_text') {
      return base.sort((a, b) => b.selftext.length - a.selftext.length);
    }
    return base;
  }, [filter, posts]);

  const availableSubs = extractorStatus?.availableSubreddits ?? [];
  const isRunning = Boolean(extractorStatus?.running);
  const canRun = Boolean(extractorStatus?.hasEnvFile) && !isRunning && !startingExtractor;

  return (
    <div className="space-y-6">
      {/* Cabeçalho & Formulário URL */}
      <section
        data-vgui-surface="window"
        className="rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
      >
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <span
              data-vgui-badge="true"
              data-vgui-status="warning"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#C41E28]/35 bg-[#C41E28]/15 px-3 py-1 text-xs font-semibold text-[#FF7A82]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#C41E28]" />
              Curadoria de Histórias
            </span>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-white">
              Módulo <span className="text-[#C41E28]">Reddit</span>: Extrator Local &amp; Lotes JSON
            </h2>
            <p className="mt-1 text-sm text-[#8E929B]">
              Dispare o{' '}
              <span className="font-mono text-xs text-[#E5E7EB]">
                RedditUltimateContentExtractor
              </span>{' '}
              direto na máquina host, carregue lotes salvos ou cole uma URL do Reddit.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJsonFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#14171D] px-4 py-2.5 text-sm font-semibold text-white transition hover:border-[#C41E28]/50 hover:bg-[#1E222B] md:w-auto"
            >
              <span>📥</span>
              Importar JSON Externo
            </button>
          </div>
        </div>

        <form onSubmit={handleFetchReddit} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            placeholder="https://www.reddit.com/r/MaliciousCompliance"
            required
            disabled={loading}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="min-h-[46px] flex-1 rounded-xl border border-white/10 bg-[#08090C] px-4 py-3 text-sm text-white placeholder-[#8E929B] transition outline-none focus:border-[#C41E28] focus:ring-2 focus:ring-[#C41E28]/20 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={loading}
            data-vgui-variant="primary"
            className="min-h-[46px] cursor-pointer rounded-xl bg-[#C41E28] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#D92632] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? 'Coletando...' : 'Coletar da URL'}
          </button>
        </form>

        {error && (
          <div
            data-vgui-status="error"
            className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-300"
          >
            {error}
          </div>
        )}

        {statusMessage && !error && (
          <div
            data-vgui-status="success"
            className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-300"
          >
            {statusMessage}
          </div>
        )}
      </section>

      {/* Painel de Execução do Extrator Python na Máquina Host */}
      <section
        data-vgui-surface="window"
        className="space-y-4 rounded-[18px] border border-[#C41E28]/30 bg-[#101216] p-4 shadow-2xl shadow-black/40 sm:p-6"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-white">
                Extrator Python na Máquina Host
              </h3>
              <span
                data-vgui-badge="true"
                data-vgui-status={
                  isRunning
                    ? 'warning'
                    : extractorStatus?.hasEnvFile
                      ? 'success'
                      : 'error'
                }
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  isRunning
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                    : extractorStatus?.hasEnvFile
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-red-500/15 text-red-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isRunning
                      ? 'animate-pulse bg-amber-400'
                      : extractorStatus?.hasEnvFile
                        ? 'bg-emerald-400'
                        : 'bg-red-400'
                  }`}
                />
                {isRunning
                  ? `Extraindo (PID ${extractorStatus?.pid ?? '—'})`
                  : extractorStatus?.hasEnvFile
                    ? 'Pronto p/ executar'
                    : '.env ausente'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Qualquer dispositivo na rede pode disparar a coleta — o Python/Chromium roda sempre na
              máquina servidor usando <code className="text-slate-300">.env</code> local (credenciais
              nunca saem do host).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRunning ? (
              <button
                type="button"
                disabled={stoppingExtractor}
                onClick={() => void handleStopExtractor()}
                data-vgui-variant="danger"
                className="cursor-pointer rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-red-500 disabled:opacity-60"
              >
                {stoppingExtractor ? 'Encerrando...' : '■ Parar Extração'}
              </button>
            ) : (
              <button
                type="button"
                disabled={!canRun}
                onClick={() => void handleRunExtractor()}
                data-vgui-variant="primary"
                className="cursor-pointer rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg shadow-cyan-950/50 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {startingExtractor
                  ? 'Iniciando...'
                  : selectedSubs.length > 0
                    ? `▶ Rodar Extrator (${selectedSubs.length} sub)`
                    : `▶ Rodar Extrator (Todos ${availableSubs.length || 12})`}
              </button>
            )}
          </div>
        </div>

        {/* Seletor de Subreddits */}
        {availableSubs.length > 0 && (
          <div
            data-vgui-surface="groupbox"
            className="space-y-2 rounded-xl border border-white/[0.08] bg-[#08090C] p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-300">
                Subreddits alvo (deixe vazio para rodar todos)
              </span>
              {selectedSubs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedSubs([])}
                  className="cursor-pointer text-[11px] font-semibold text-cyan-300 hover:underline"
                >
                  Limpar seleção (rodar todos)
                </button>
              )}
            </div>
            <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1 sm:max-h-none sm:overflow-visible">
              {availableSubs.map((sub) => {
                const active = selectedSubs.includes(sub);
                return (
                  <button
                    key={sub}
                    type="button"
                    disabled={isRunning}
                    onClick={() => toggleSubreddit(sub)}
                    data-vgui-selected={active ? 'true' : undefined}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                      active
                        ? 'bg-cyan-600 text-white shadow-sm'
                        : 'border border-white/[0.08] bg-[#14171D] text-[#E5E7EB] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    r/{sub}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {extractorError && (
          <div
            data-vgui-status="error"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-300"
          >
            {extractorError}
          </div>
        )}
        {extractorNotice && !extractorError && (
          <div
            data-vgui-status="warning"
            className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs font-medium text-cyan-200"
          >
            {extractorNotice}
          </div>
        )}

        {/* Console de Logs ao Vivo */}
        {extractorStatus && extractorStatus.logs.length > 0 && (
          <div
            data-vgui-surface="deep"
            className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#08090C]"
          >
            <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-1.5 text-[11px] text-[#8E929B]">
              <span className="font-mono font-semibold text-slate-300">
                Console ao Vivo ({extractorStatus.pythonBin})
              </span>
              <span>{extractorStatus.logs.length} linha(s)</span>
            </div>
            <pre
              data-vgui-surface="deep"
              className="max-h-48 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed text-emerald-200/90"
            >
              {extractorStatus.logs.join('\n')}
              <div ref={logsEndRef} />
            </pre>
          </div>
        )}

        {/* Lotes salvos em output_lotes/ */}
        <div className="space-y-2.5 border-t border-white/[0.06] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-white">
              Lotes salvos em <code className="text-orange-300">output_lotes/</code> ({batches.length})
            </h4>
            <button
              type="button"
              disabled={loadingBatches}
              onClick={() => void loadBatches()}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-60"
            >
              {loadingBatches ? 'Atualizando...' : '↻ Atualizar Lotes'}
            </button>
          </div>

          {batches.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-[#8E929B]">
              Nenhum lote JSON encontrado ainda. Clique em <strong>Rodar Extrator</strong> acima para
              gerar os arquivos.
            </p>
          ) : (
            <div
              data-vgui-surface="inset"
              className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
            >
              {batches.map((batch) => (
                <div
                  key={batch.filename}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#08090C] px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-slate-100">r/{batch.subreddit}</p>
                    <p className="truncate text-[10px] text-slate-400">
                      {batch.totalPosts} post(s) • {batch.method} • {formatBatchDate(batch.updatedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loadingBatchName === batch.filename}
                    onClick={() => void handleLoadServerBatch(batch)}
                    className="shrink-0 cursor-pointer rounded-lg bg-[#C41E28] px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#D92632] disabled:opacity-60"
                  >
                    {loadingBatchName === batch.filename ? '...' : 'Carregar'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Filtros & Lista de Histórias */}
      {posts.length > 0 ? (
        <section className="space-y-4">
          <div
            data-vgui-surface="groupbox"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-white/[0.08] bg-[#101216] px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs font-semibold tracking-wider text-slate-400 uppercase">
                Ordenar / Filtrar:
              </span>
              {(
                [
                  { id: 'all', label: 'Padrão' },
                  { id: 'popular', label: '🔥 Mais Populares' },
                  { id: 'discussed', label: '💬 Mais Discutidos' },
                  { id: 'with_text', label: '📝 Com Texto' },
                ] as Array<{ id: FilterMode; label: string }>
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setFilter(option.id)}
                  data-vgui-selected={filter === option.id ? 'true' : undefined}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    filter === option.id
                      ? 'bg-[#C41E28] text-white shadow-sm'
                      : 'bg-[#14171D] text-[#E5E7EB] hover:bg-[#1E222B] hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <span className="text-xs font-medium text-slate-400">
              Exibindo {filteredPosts.length} de {posts.length}
            </span>
          </div>

          <div data-vgui-surface="inset" className="grid gap-4">
            {filteredPosts.map((post) => {
              const isExpanded = expandedPostId === post.id;
              const hasSelftext = post.selftext.trim().length > 0;
              const previewText = hasSelftext
                ? isExpanded
                  ? post.selftext
                  : post.selftext.slice(0, 260) + (post.selftext.length > 260 ? '...' : '')
                : '';

              return (
                <article
                  key={post.id}
                  className="group rounded-[18px] border border-[#C41E28]/25 bg-[#101216] p-4 transition hover:border-[#C41E28]/50 sm:p-5"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          data-vgui-badge="true"
                          className="rounded-full bg-[#C41E28]/15 px-2.5 py-0.5 font-semibold text-[#FF7A82]"
                        >
                          {post.subreddit}
                        </span>
                        <span className="text-slate-400">{post.author}</span>
                        <span className="text-slate-600">•</span>
                        <span className="font-medium text-slate-300">
                          ▲ {formatCompactCount(post.ups)}
                        </span>
                        <span className="text-slate-600">•</span>
                        <span className="font-medium text-slate-300">
                          💬 {formatCompactCount(post.num_comments)}
                        </span>
                        {!hasSelftext && (
                          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
                            Apenas título
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-bold leading-snug text-slate-100">
                        <a
                          href={post.permalink}
                          target="_blank"
                          rel="noreferrer"
                          className="transition hover:text-orange-400"
                        >
                          {post.title}
                        </a>
                      </h3>

                      {hasSelftext && (
                        <div
                          data-vgui-surface="inset"
                          className="rounded-xl border border-white/[0.06] bg-[#08090C] p-3 text-sm leading-relaxed text-[#E5E7EB]"
                        >
                          <p className="whitespace-pre-wrap">{previewText}</p>
                          {post.selftext.length > 260 && (
                            <button
                              type="button"
                              onClick={() => setExpandedPostId(isExpanded ? null : post.id)}
                              className="mt-2 cursor-pointer text-xs font-semibold text-orange-400 hover:text-orange-300"
                            >
                              {isExpanded ? 'Recolher texto' : 'Ler história completa'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-row gap-2 lg:flex-col lg:items-end">
                      {onSelectPostForStudio && (
                        <button
                          type="button"
                          onClick={() => onSelectPostForStudio(post)}
                          data-vgui-variant="primary"
                          className="min-h-[44px] flex-1 cursor-pointer rounded-xl bg-[#C41E28] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] lg:flex-none"
                        >
                          🎬 Criar Vídeo no Studio
                        </button>
                      )}
                      <a
                        href={post.permalink}
                        target="_blank"
                        rel="noreferrer"
                        data-vgui-btn="true"
                        className="rounded-xl border border-slate-700 px-3.5 py-2 text-center text-xs font-semibold text-slate-300 transition hover:border-slate-500 hover:text-white"
                      >
                        Abrir no Reddit ↗
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : (
        <div
          data-vgui-surface="inset"
          className="rounded-[18px] border border-dashed border-white/10 bg-[#101216] px-6 py-12 text-center"
        >
          <p className="text-3xl">🔥</p>
          <h3 className="mt-2 text-base font-semibold text-slate-200">
            Nenhuma história carregada ainda
          </h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
            Carregue um lote salvo acima, rode o extrator Python ou cole uma URL do Reddit para
            enviar histórias direto ao Video Studio com 1 clique.
          </p>
        </div>
      )}
    </div>
  );
}
