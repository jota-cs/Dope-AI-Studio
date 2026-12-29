import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { PHASE_LABELS } from '../../constants/backgroundPresets';
import { api, resolveApiUrl } from '../../services/api';
import type {
  EarshotCritiqueResponse,
  LocalSfxAsset,
  OpenverseAudioResult,
  OpenverseSearchResponse,
  SfxCategory,
  StudioScriptSegment,
  StudioSfxConfig,
  StudioSfxCue,
} from '../../types/studio.types';
import {
  SFX_CATEGORY_LABELS,
  SFX_TRIGGER_LABELS,
  type ResolvedSfxCue,
} from '../../utils/sfxTimeline';
import { formatClock } from '../../utils/timelineSync';

type SourceTab = 'library' | 'openverse' | 'earshot';

interface SoundDesignPanelProps {
  segments: StudioScriptSegment[];
  resolvedCues: ResolvedSfxCue[];
  config: StudioSfxConfig;
  onChangeConfig: (patch: Partial<StudioSfxConfig>) => void;
  library: LocalSfxAsset[];
  loadingLibrary: boolean;
  onRefreshLibrary: () => Promise<void>;
  onLibraryAssetAdded: (asset: LocalSfxAsset) => void;
  onAutoBuildCues: () => void;
  onAddCue: () => void;
  onUpdateCue: (id: string, patch: Partial<StudioSfxCue>) => void;
  onRemoveCue: (id: string) => void;
  earshotReady: boolean;
  earshotHint?: string;
  lastSavedRenderPath?: string | null;
}

const ALL_CATEGORIES = Object.keys(SFX_CATEGORY_LABELS) as SfxCategory[];

export function SoundDesignPanel({
  segments,
  resolvedCues,
  config,
  onChangeConfig,
  library,
  loadingLibrary,
  onRefreshLibrary,
  onLibraryAssetAdded,
  onAutoBuildCues,
  onAddCue,
  onUpdateCue,
  onRemoveCue,
  earshotReady,
  earshotHint,
  lastSavedRenderPath,
}: SoundDesignPanelProps) {
  const [sourceTab, setSourceTab] = useState<SourceTab>('library');
  const [selectedCueId, setSelectedCueId] = useState<string | null>(
    resolvedCues[0]?.id ?? null,
  );
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  // Biblioteca Local
  const [libCategoryFilter, setLibCategoryFilter] = useState<SfxCategory | 'all'>('all');
  const [libQuery, setLibQuery] = useState('');
  const [uploadingSfx, setUploadingSfx] = useState(false);
  const [libError, setLibError] = useState('');
  const [libSuccess, setLibSuccess] = useState('');

  // Openverse
  const [ovQuery, setOvQuery] = useState('whoosh transition');
  const [ovLicense, setOvLicense] = useState<'cc0' | 'commercial'>('cc0');
  const [ovResults, setOvResults] = useState<OpenverseAudioResult[]>([]);
  const [ovSearching, setOvSearching] = useState(false);
  const [ovImportingId, setOvImportingId] = useState<string | null>(null);
  const [ovError, setOvError] = useState('');
  const [ovSuccess, setOvSuccess] = useState('');

  // Earshot opcional
  const [earshotPrompt, setEarshotPrompt] = useState('dramatic cinematic bass hit impact');
  const [earshotGenerating, setEarshotGenerating] = useState(false);
  const [earshotCritiquing, setEarshotCritiquing] = useState(false);
  const [earshotReport, setEarshotReport] = useState<EarshotCritiqueResponse | null>(null);
  const [earshotError, setEarshotError] = useState('');
  const [earshotSuccess, setEarshotSuccess] = useState('');

  useEffect(() => {
    if (resolvedCues.length === 0) {
      setSelectedCueId(null);
      return;
    }
    if (!selectedCueId || !resolvedCues.some((c) => c.id === selectedCueId)) {
      setSelectedCueId(resolvedCues[0].id);
    }
  }, [resolvedCues, selectedCueId]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current.removeAttribute('src');
        previewAudioRef.current = null;
      }
    };
  }, []);

  function handleTogglePreview(key: string, url: string) {
    if (playingKey === key && previewAudioRef.current) {
      previewAudioRef.current.pause();
      setPlayingKey(null);
      return;
    }

    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.onended = () => setPlayingKey(null);
      previewAudioRef.current.onerror = () => setPlayingKey(null);
    }

    previewAudioRef.current.pause();
    previewAudioRef.current.src = resolveApiUrl(url);
    previewAudioRef.current.currentTime = 0;
    setPlayingKey(key);
    void previewAudioRef.current.play().catch(() => {
      setPlayingKey(null);
    });
  }

  function applyAssetToSelectedCue(asset: LocalSfxAsset) {
    if (!selectedCueId) {
      setLibError('Selecione ou adicione um cue na lista acima antes de aplicar um som.');
      return;
    }
    onUpdateCue(selectedCueId, {
      assetId: asset.id,
      assetName: asset.name,
      category: asset.category,
      enabled: true,
    });
    setLibError('');
    setLibSuccess(`Som "${asset.name}" aplicado ao cue selecionado!`);
  }

  async function handleCustomSfxUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingSfx(true);
    setLibError('');
    setLibSuccess('');

    try {
      const formData = new FormData();
      formData.append('file', file);
      if (libCategoryFilter !== 'all') {
        formData.append('category', libCategoryFilter);
      }
      const saved = await api.postForm<LocalSfxAsset>('/studio/sfx/upload', formData);
      onLibraryAssetAdded(saved);
      if (selectedCueId) {
        onUpdateCue(selectedCueId, {
          assetId: saved.id,
          assetName: saved.name,
          category: saved.category,
          enabled: true,
        });
      }
      setLibSuccess(`SFX "${saved.name}" salvo em media/sfx/custom/!`);
    } catch (err: unknown) {
      setLibError(err instanceof Error ? err.message : 'Falha ao enviar SFX.');
    } finally {
      setUploadingSfx(false);
      event.target.value = '';
    }
  }

  async function handleSearchOpenverse() {
    if (!ovQuery.trim()) return;
    setOvSearching(true);
    setOvError('');
    setOvSuccess('');
    try {
      const data = await api.get<OpenverseSearchResponse>(
        `/studio/sfx/openverse/search?q=${encodeURIComponent(ovQuery.trim())}&license=${ovLicense}&pageSize=10`,
      );
      setOvResults(data.results);
      if (data.results.length === 0) {
        setOvError('Nenhum efeito encontrado para esse termo. Tente palavras em inglês (ex.: whoosh, slam, bell).');
      }
    } catch (err: unknown) {
      setOvError(err instanceof Error ? err.message : 'Erro ao buscar no Openverse.');
    } finally {
      setOvSearching(false);
    }
  }

  async function handleImportOpenverse(item: OpenverseAudioResult) {
    setOvImportingId(item.id);
    setOvError('');
    setOvSuccess('');
    try {
      const selectedCue = resolvedCues.find((c) => c.id === selectedCueId);
      const asset = await api.post<LocalSfxAsset>('/studio/sfx/openverse/import', {
        openverseId: item.id,
        title: item.title,
        audioUrl: item.audioUrl,
        creator: item.creator,
        license: item.license,
        attribution: item.attribution,
        category: selectedCue?.category,
        filetype: item.filetype,
      });
      onLibraryAssetAdded(asset);
      setOvResults((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, cachedAsset: asset } : row)),
      );
      if (selectedCueId) {
        onUpdateCue(selectedCueId, {
          assetId: asset.id,
          assetName: asset.name,
          enabled: true,
        });
      }
      setOvSuccess(`"${asset.name}" salvo em media/sfx/openverse/ e vinculado ao cue!`);
    } catch (err: unknown) {
      setOvError(err instanceof Error ? err.message : 'Falha ao baixar áudio do Openverse.');
    } finally {
      setOvImportingId(null);
    }
  }

  async function handleGenerateEarshotSfx() {
    if (!earshotPrompt.trim()) return;
    setEarshotGenerating(true);
    setEarshotError('');
    setEarshotSuccess('');
    try {
      const selectedCue = resolvedCues.find((c) => c.id === selectedCueId);
      const asset = await api.post<LocalSfxAsset>('/studio/sfx/earshot/generate', {
        prompt: earshotPrompt.trim(),
        category: selectedCue?.category,
      });
      onLibraryAssetAdded(asset);
      if (selectedCueId) {
        onUpdateCue(selectedCueId, {
          assetId: asset.id,
          assetName: asset.name,
          category: asset.category,
          enabled: true,
        });
      }
      setEarshotSuccess(`SFX "${asset.name}" gerado localmente e aplicado!`);
    } catch (err: unknown) {
      setEarshotError(err instanceof Error ? err.message : 'Falha ao gerar SFX com Earshot.');
    } finally {
      setEarshotGenerating(false);
    }
  }

  async function handleCritiqueRender() {
    setEarshotCritiquing(true);
    setEarshotError('');
    try {
      const report = await api.post<EarshotCritiqueResponse>('/studio/sfx/earshot/critique', {
        filePath: lastSavedRenderPath || undefined,
      });
      setEarshotReport(report);
    } catch (err: unknown) {
      setEarshotError(err instanceof Error ? err.message : 'Falha ao auditar render.');
    } finally {
      setEarshotCritiquing(false);
    }
  }

  const filteredLibrary = library
    .filter((asset) => {
      if (libCategoryFilter !== 'all' && asset.category !== libCategoryFilter) return false;
      if (libQuery.trim()) {
        const hay = `${asset.name} ${asset.theme || ''} ${asset.category} ${asset.pack}`.toLowerCase();
        if (!hay.includes(libQuery.trim().toLowerCase())) return false;
      }
      return true;
    })
    .slice(0, 60);

  return (
    <div
      data-vgui-tabpanel="true"
      className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#08090C] p-3.5 sm:space-y-5 sm:p-5"
    >
      {/* Cabeçalho e Toggles Globais */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white">Cues &amp; Biblioteca de Efeitos</h3>
          <p className="text-xs text-[#8E929B]">
            Cues sincronizados com as fases da história, biblioteca local em{' '}
            <code className="text-[#FF7A82]">media/sfx/</code>, busca Openverse e auto-ducking FFmpeg.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={onAutoBuildCues}
            data-vgui-variant="primary"
            className="min-h-[44px] flex-1 cursor-pointer rounded-xl border border-[#C41E28]/50 bg-[#C41E28]/15 px-3 py-2 text-center text-xs font-bold text-white transition hover:bg-[#C41E28]/25 sm:flex-none"
          >
            ⚡ Auto-Montar SFX
          </button>
          <button
            type="button"
            onClick={onAddCue}
            className="min-h-[44px] flex-1 cursor-pointer rounded-xl border border-white/10 bg-[#14171D] px-3 py-2 text-center text-xs font-bold text-[#E5E7EB] transition hover:bg-[#1E222B] sm:flex-none"
          >
            + Adicionar Cue
          </button>
        </div>
      </div>

      {/* Controles globais FFmpeg */}
      <div
        data-vgui-surface="groupbox"
        className="grid grid-cols-1 gap-2.5 rounded-xl border border-white/[0.08] bg-[#101216] p-3.5 sm:grid-cols-3"
      >
        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#E5E7EB]">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => onChangeConfig({ enabled: e.target.checked })}
            className="h-4 w-4 rounded accent-[#C41E28]"
          />
          <span>SFX Ativos no Render</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#E5E7EB]">
          <input
            type="checkbox"
            checked={config.autoDucking}
            onChange={(e) => onChangeConfig({ autoDucking: e.target.checked })}
            className="h-4 w-4 rounded accent-cyan-500"
          />
          <span>Auto-Ducking sob a Voz</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#E5E7EB]">
          <input
            type="checkbox"
            checked={config.exportSfxWav}
            onChange={(e) => onChangeConfig({ exportSfxWav: e.target.checked })}
            className="h-4 w-4 rounded accent-emerald-500"
          />
          <span>Salvar faixa .sfx.wav</span>
        </label>
      </div>

      {/* Lista Editável de Cues */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-slate-200">
            Cues na Timeline ({resolvedCues.length})
          </span>
          <span className="text-slate-500">
            Clique em um cue para vincular um som abaixo
          </span>
        </div>

        {resolvedCues.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-[#101216] px-4 py-6 text-center text-xs text-[#8E929B]">
            Nenhum cue adicionado. Clique em <strong>⚡ Auto-Montar SFX</strong> ou gere um novo roteiro com IA.
          </div>
        ) : (
          <div className="space-y-2.5">
            {resolvedCues.map((cue) => {
              const isSelected = cue.id === selectedCueId;
              const previewKey = `cue-${cue.id}`;
              return (
                <div
                  key={cue.id}
                  onClick={() => setSelectedCueId(cue.id)}
                  data-vgui-selected={isSelected ? 'true' : undefined}
                  data-vgui-surface={isSelected ? undefined : 'inset'}
                  className={`cursor-pointer rounded-xl border p-3 transition ${
                    isSelected
                      ? 'border-[#C41E28]/70 bg-[#C41E28]/[0.08] ring-1 ring-[#C41E28]/30'
                      : 'border-white/[0.08] bg-[#101216] hover:border-white/20'
                  } ${!cue.enabled ? 'opacity-55' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cue.enabled}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onUpdateCue(cue.id, { enabled: e.target.checked })}
                        className="h-4 w-4 shrink-0 accent-[#C41E28]"
                      />
                      <span className="shrink-0 rounded-md bg-[#1C2028] px-2 py-0.5 font-mono text-[11px] font-bold text-[#D4A037]">
                        {formatClock(cue.resolvedStartSec)}
                      </span>
                      <input
                        type="text"
                        value={cue.label}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onUpdateCue(cue.id, { label: e.target.value })}
                        className="min-w-[120px] flex-1 rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-bold text-white outline-none focus:border-white/20 focus:bg-[#14171D]"
                      />
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {cue.assetUrl && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTogglePreview(previewKey, cue.assetUrl!);
                          }}
                          className="cursor-pointer rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/20"
                        >
                          {playingKey === previewKey ? '■ Parar' : '▶ Ouvir'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveCue(cue.id);
                        }}
                        data-vgui-variant="danger"
                        className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-400 hover:bg-red-500/15 hover:text-red-300"
                      >
                        Remover
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <select
                      value={cue.segmentId}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => onUpdateCue(cue.id, { segmentId: e.target.value })}
                      className="rounded-lg border border-white/10 bg-[#14171D] px-2 py-1.5 text-[11px] text-white outline-none focus:border-[#C41E28]"
                    >
                      {segments.map((seg, idx) => (
                        <option key={seg.id} value={seg.id}>
                          #{idx + 1} {PHASE_LABELS[seg.phase]}
                        </option>
                      ))}
                    </select>

                    <select
                      value={cue.trigger}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onUpdateCue(cue.id, { trigger: e.target.value as StudioSfxCue['trigger'] })
                      }
                      className="rounded-lg border border-white/10 bg-[#14171D] px-2 py-1.5 text-[11px] text-white outline-none focus:border-[#C41E28]"
                    >
                      {(Object.keys(SFX_TRIGGER_LABELS) as StudioSfxCue['trigger'][]).map((t) => (
                        <option key={t} value={t}>
                          {SFX_TRIGGER_LABELS[t]}
                        </option>
                      ))}
                    </select>

                    <select
                      value={cue.category}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onUpdateCue(cue.id, { category: e.target.value as SfxCategory })
                      }
                      className="rounded-lg border border-white/10 bg-[#14171D] px-2 py-1.5 text-[11px] text-[#FF7A82] outline-none focus:border-[#C41E28]"
                    >
                      {ALL_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {SFX_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#14171D] px-2 py-1">
                      <span className="text-[10px] font-semibold text-slate-400">Vol</span>
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={Math.round(cue.volume * 100)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          onUpdateCue(cue.id, { volume: Number(e.target.value) / 100 })
                        }
                        className="w-full cursor-pointer accent-[#C41E28]"
                      />
                      <span className="w-8 text-right font-mono text-[10px] text-slate-200">
                        {Math.round(cue.volume * 100)}%
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-slate-400">
                      Som vinculado:{' '}
                      <strong className={cue.assetName ? 'text-emerald-300' : 'text-amber-300'}>
                        {cue.assetName || 'Nenhum som vinculado ainda'}
                      </strong>
                    </span>
                    <label
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1 text-slate-400"
                    >
                      <span>Ajuste(s):</span>
                      <input
                        type="number"
                        step={0.1}
                        min={-5}
                        max={30}
                        value={cue.offsetSec}
                        onChange={(e) =>
                          onUpdateCue(cue.id, { offsetSec: Number(e.target.value) || 0 })
                        }
                        className="w-16 rounded border border-white/10 bg-[#14171D] px-1.5 py-0.5 text-right font-mono text-[11px] text-white outline-none focus:border-[#C41E28]"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Fontes de Áudio (Biblioteca Local / Openverse / Earshot) */}
      <div data-vgui-divider="true" className="space-y-3 border-t border-white/[0.06] pt-4">
        <div
          data-vgui-tablist="sfx-sources"
          className="grid grid-cols-1 gap-1.5 rounded-xl border border-white/[0.08] bg-[#101216] p-1 sm:grid-cols-3"
        >
          {(
            [
              { id: 'library', label: `📂 Biblioteca (${library.length})` },
              { id: 'openverse', label: '🌐 Openverse' },
              { id: 'earshot', label: earshotReady ? '🎧 Earshot Online' : '🎧 Earshot (Opcional)' },
            ] as Array<{ id: SourceTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSourceTab(tab.id)}
              data-vgui-tab="true"
              data-vgui-active={sourceTab === tab.id ? 'true' : undefined}
              className={`min-h-[40px] cursor-pointer rounded-lg px-2 py-2 text-[11px] font-bold transition sm:text-xs ${
                sourceTab === tab.id
                  ? 'bg-[#C41E28] text-white'
                  : 'text-[#8E929B] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* ABA BIBLIOTECA LOCAL */}
        {sourceTab === 'library' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Filtrar por nome ou tema (cinematic, studio, swipe...)"
                value={libQuery}
                onChange={(e) => setLibQuery(e.target.value)}
                className="min-w-[180px] flex-1 rounded-xl border border-white/10 bg-[#101216] px-3 py-2 text-xs text-white outline-none focus:border-[#C41E28]"
              />
              <select
                value={libCategoryFilter}
                onChange={(e) => setLibCategoryFilter(e.target.value as SfxCategory | 'all')}
                className="rounded-xl border border-white/10 bg-[#101216] px-2.5 py-2 text-xs text-white outline-none focus:border-[#C41E28]"
              >
                <option value="all">Todas categorias</option>
                {ALL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {SFX_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={loadingLibrary}
                onClick={() => void onRefreshLibrary()}
                className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-60"
              >
                ↻
              </button>
              <input
                ref={uploadInputRef}
                type="file"
                accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/webm,audio/*"
                onChange={(e) => void handleCustomSfxUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingSfx}
                onClick={() => uploadInputRef.current?.click()}
                className="cursor-pointer rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
              >
                {uploadingSfx ? 'Enviando...' : '+ Enviar SFX'}
              </button>
            </div>

            {libError && (
              <div
                data-vgui-status="error"
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
              >
                {libError}
              </div>
            )}
            {libSuccess && !libError && (
              <div
                data-vgui-status="success"
                className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
              >
                {libSuccess}
              </div>
            )}

            <div
              data-vgui-surface="inset"
              className="max-h-64 space-y-1.5 overflow-y-auto pr-1"
            >
              {filteredLibrary.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  {loadingLibrary
                    ? 'Carregando biblioteca local...'
                    : 'Nenhum efeito encontrado com esse filtro.'}
                </p>
              ) : (
                filteredLibrary.map((asset) => {
                  const key = `lib-${asset.id}`;
                  return (
                    <div
                      key={asset.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#101216] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-slate-100">{asset.name}</p>
                        <p className="truncate text-[10px] text-slate-400">
                          {SFX_CATEGORY_LABELS[asset.category]}
                          {asset.theme ? ` • ${asset.theme}` : ''} • {asset.pack}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleTogglePreview(key, asset.url)}
                          className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-slate-700"
                        >
                          {playingKey === key ? '■' : '▶'}
                        </button>
                        <button
                          type="button"
                          onClick={() => applyAssetToSelectedCue(asset)}
                          className="cursor-pointer rounded-lg bg-[#C41E28] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#D92632]"
                        >
                          Usar no Cue
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ABA OPENVERSE */}
        {sourceTab === 'openverse' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Buscar no Openverse (ex.: whoosh, boom, door slam)"
                value={ovQuery}
                onChange={(e) => setOvQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearchOpenverse();
                  }
                }}
                className="min-w-[180px] flex-1 rounded-xl border border-white/10 bg-[#101216] px-3 py-2 text-xs text-white outline-none focus:border-[#C41E28]"
              />
              <select
                value={ovLicense}
                onChange={(e) => setOvLicense(e.target.value as 'cc0' | 'commercial')}
                className="rounded-xl border border-white/10 bg-[#101216] px-2.5 py-2 text-xs text-white outline-none focus:border-[#C41E28]"
              >
                <option value="cc0">CC0 (Livre)</option>
                <option value="commercial">Uso Comercial</option>
              </select>
                <button
                  type="button"
                  disabled={ovSearching}
                  onClick={() => void handleSearchOpenverse()}
                  data-vgui-variant="primary"
                  className="cursor-pointer rounded-xl bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-60"
                >
                  {ovSearching ? 'Buscando...' : 'Buscar'}
                </button>
            </div>

            {ovError && (
              <div
                data-vgui-status="error"
                className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
              >
                {ovError}
              </div>
            )}
            {ovSuccess && !ovError && (
              <div
                data-vgui-status="success"
                className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
              >
                {ovSuccess}
              </div>
            )}

            <div
              data-vgui-surface="inset"
              className="max-h-64 space-y-2 overflow-y-auto pr-1"
            >
              {ovResults.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Pesquise efeitos reais no catálogo público do Openverse (sem chave de API).
                </p>
              ) : (
                ovResults.map((item) => {
                  const key = `ov-${item.id}`;
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-white/[0.08] bg-[#101216] p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-slate-100">{item.title}</p>
                          <p className="truncate text-[10px] text-slate-400">
                            {item.creator} • {item.license} {item.licenseVersion} •{' '}
                            {item.durationMs > 0 ? `${(item.durationMs / 1000).toFixed(1)}s` : 'áudio'}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleTogglePreview(key, item.audioUrl)}
                            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-slate-700"
                          >
                            {playingKey === key ? '■' : '▶'}
                          </button>
                          <button
                            type="button"
                            disabled={ovImportingId === item.id}
                            onClick={() => void handleImportOpenverse(item)}
                            className="cursor-pointer rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                          >
                            {ovImportingId === item.id
                              ? 'Baixando...'
                              : item.cachedAsset
                                ? 'Usar (Cache)'
                                : '⬇ Baixar & Usar'}
                          </button>
                        </div>
                      </div>
                      {item.attribution && item.license !== 'CC0' && (
                        <p className="mt-1.5 truncate text-[10px] text-amber-300/80">
                          Crédito: {item.attribution}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ABA EARSHOT OPCIONAL */}
        {sourceTab === 'earshot' && (
          <div
            data-vgui-surface="groupbox"
            className="space-y-3 rounded-xl border border-white/[0.08] bg-[#101216] p-4"
          >
            {!earshotReady ? (
              <div className="space-y-2 text-xs text-[#E5E7EB]">
                <p className="font-bold text-[#D4A037]">
                  Earshot não detectado nesta máquina (módulo opcional)
                </p>
                <p className="text-[#8E929B]">
                  Quando instalado localmente, o Earshot libera geração de SFX por texto na CPU e auditoria de áudio dos MP4s em{' '}
                  <code className="text-[#E5E7EB]">renders/studio/</code>.
                </p>
                <code className="block rounded-lg border border-white/[0.08] bg-[#14171D] px-3 py-2 font-mono text-[11px] text-cyan-200">
                  {earshotHint || 'git clone https://github.com/Leonxlnx/earshot && pip install -e .'}
                </code>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-emerald-300">
                    Gerar SFX Localmente por Texto (CPU)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={earshotPrompt}
                      onChange={(e) => setEarshotPrompt(e.target.value)}
                      placeholder="Ex.: soft wooden door knock with echo"
                      className="min-w-[180px] flex-1 rounded-xl border border-white/10 bg-[#14171D] px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={earshotGenerating}
                      onClick={() => void handleGenerateEarshotSfx()}
                      className="cursor-pointer rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                    >
                      {earshotGenerating ? 'Gerando...' : 'Gerar & Aplicar'}
                    </button>
                  </div>
                </div>

                <div className="border-t border-white/[0.06] pt-3">
                  <button
                    type="button"
                    disabled={earshotCritiquing}
                    onClick={() => void handleCritiqueRender()}
                    className="cursor-pointer rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3.5 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-60"
                  >
                    {earshotCritiquing ? 'Analisando áudio...' : '🔍 Auditar Último Render'}
                  </button>
                </div>

                {earshotError && (
                  <div
                    data-vgui-status="error"
                    className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
                  >
                    {earshotError}
                  </div>
                )}
                {earshotSuccess && !earshotError && (
                  <div
                    data-vgui-status="success"
                    className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
                  >
                    {earshotSuccess}
                  </div>
                )}
                {earshotReport && (
                  <div
                    data-vgui-surface="deep"
                    className="space-y-1 rounded-lg border border-white/[0.08] bg-[#14171D] p-3"
                  >
                    <p className="truncate font-mono text-[10px] text-slate-400">
                      {earshotReport.filePath}
                    </p>
                    <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] text-slate-200">
                      {earshotReport.output}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
