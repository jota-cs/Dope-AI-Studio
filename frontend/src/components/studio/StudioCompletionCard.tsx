import type { AspectRatio, HyperframesQuality } from '../../types/studio.types';
import type { StudioStepId } from './LinearStepper';

export interface StudioCompletionSummary {
  title: string;
  subreddit: string;
  aspectRatio: AspectRatio;
  durationLabel: string;
  segmentsCount: number;
  audioLabel: string;
  sfxCount: number;
  sfxEnabled: boolean;
  quality: HyperframesQuality;
  renderEngineLabel: string;
}

interface StudioCompletionCardProps {
  summary: StudioCompletionSummary;
  hyperframesUrl: string | null;
  hyperframesFormat: string;
  savedVideoPath: string | null;
  savedSfxWavPath: string | null;
  browserExportUrl: string | null;
  browserExportExt: string;
  zipExporting: boolean;
  onDownloadZip: () => void;
  onDownloadThumbnail: (format: 'png' | 'jpeg') => void;
  onSaveDraft: () => void;
  savingDraft: boolean;
  draftNotice: string;
  draftError: string;
  onReviewStep: (step: StudioStepId) => void;
  onStartNewVideo: () => void;
}

function BigTrophyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="h-8 w-8 sm:h-9 sm:w-9"
    >
      <path
        d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17 6h2a2 2 0 0 1 0 4h-2M7 6H5a2 2 0 0 0 0 4h2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StudioCompletionCard({
  summary,
  hyperframesUrl,
  hyperframesFormat,
  savedVideoPath,
  savedSfxWavPath,
  browserExportUrl,
  browserExportExt,
  zipExporting,
  onDownloadZip,
  onDownloadThumbnail,
  onSaveDraft,
  savingDraft,
  draftNotice,
  draftError,
  onReviewStep,
  onStartNewVideo,
}: StudioCompletionCardProps) {
  const safeRatioSlug = summary.aspectRatio.replace(':', 'x');

  return (
    <section
      data-vgui-completion="true"
      data-vgui-surface="window"
      className="studio-step-enter space-y-6 rounded-[18px] border border-[#D4A037]/40 bg-[#101216] p-5 shadow-2xl shadow-black/50 sm:p-7"
    >
      {/* Header Troféu */}
      <div className="flex flex-col items-center space-y-3 text-center">
        <div
          data-vgui-trophy="true"
          data-vgui-trophy-unlocked="true"
          className="flex h-16 w-16 items-center justify-center rounded-full border border-[#D4A037] bg-[#D4A037]/15 text-[#D4A037] shadow-[0_0_28px_rgba(212,160,55,0.45)] sm:h-[72px] sm:w-[72px]"
        >
          <BigTrophyIcon />
        </div>
        <div className="space-y-1.5">
          <span
            data-vgui-badge="true"
            className="inline-flex items-center rounded-full border border-[#D4A037]/40 bg-[#D4A037]/10 px-3 py-0.5 text-[10px] font-bold tracking-[0.14em] text-[#D4A037] uppercase"
          >
            6 de 6 Etapas Concluídas
          </span>
          <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Produção <span className="text-[#D4A037]">Concluída</span>
          </h2>
          <p className="mx-auto max-w-lg text-sm text-[#8E929B]">
            Seu vídeo está pronto para download, revisão ou arquivamento local no Dope AI Video
            Studio.
          </p>
        </div>
      </div>

      {/* Grade de Resumo Factual */}
      <div
        data-vgui-surface="inset"
        className="grid grid-cols-1 gap-3 rounded-2xl border border-white/[0.08] bg-[#08090C] p-4 sm:grid-cols-2"
      >
        <div className="sm:col-span-2">
          <p className="text-[10px] font-bold tracking-wider text-[#8E929B] uppercase">
            Título do Projeto
          </p>
          <p className="mt-0.5 text-sm font-bold text-white">{summary.title}</p>
        </div>

        <div>
          <p className="text-[10px] font-bold tracking-wider text-[#8E929B] uppercase">
            Origem &amp; Formato
          </p>
          <p className="mt-0.5 text-xs font-semibold text-[#E5E7EB]">
            {summary.subreddit} • {summary.aspectRatio}
          </p>
        </div>

        <div>
          <p className="text-[10px] font-bold tracking-wider text-[#8E929B] uppercase">
            Duração &amp; Roteiro
          </p>
          <p className="mt-0.5 text-xs font-semibold text-[#E5E7EB]">
            {summary.durationLabel} • {summary.segmentsCount} segmento(s)
          </p>
        </div>

        <div>
          <p className="text-[10px] font-bold tracking-wider text-[#8E929B] uppercase">
            Narração
          </p>
          <p className="mt-0.5 text-xs font-semibold text-[#E5E7EB]">{summary.audioLabel}</p>
        </div>

        <div>
          <p className="text-[10px] font-bold tracking-wider text-[#8E929B] uppercase">
            Sound Design (SFX)
          </p>
          <p className="mt-0.5 text-xs font-semibold text-[#E5E7EB]">
            {summary.sfxEnabled ? `${summary.sfxCount} cue(s) ativo(s)` : 'Desativado'}
          </p>
        </div>

        <div className="sm:col-span-2">
          <p className="text-[10px] font-bold tracking-wider text-[#8E929B] uppercase">
            Motor &amp; Qualidade
          </p>
          <p className="mt-0.5 text-xs font-semibold text-[#E5E7EB]">
            {summary.renderEngineLabel} • {summary.quality.toUpperCase()}
          </p>
        </div>
      </div>

      {/* Caminhos Locais Salvos */}
      {(savedVideoPath || savedSfxWavPath) && (
        <div
          data-vgui-surface="groupbox"
          className="space-y-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4"
        >
          <p className="text-[11px] font-bold tracking-wider text-emerald-300 uppercase">
            Arquivos Salvos no Host Local
          </p>
          {savedVideoPath && (
            <div className="space-y-0.5">
              <span className="text-[10px] font-semibold text-[#8E929B]">Vídeo MP4:</span>
              <p className="break-all rounded-lg border border-white/[0.06] bg-[#08090C] px-2.5 py-1.5 font-mono text-[11px] text-emerald-200">
                {savedVideoPath}
              </p>
            </div>
          )}
          {savedSfxWavPath && (
            <div className="space-y-0.5">
              <span className="text-[10px] font-semibold text-[#8E929B]">Faixa SFX (.wav):</span>
              <p className="break-all rounded-lg border border-white/[0.06] bg-[#08090C] px-2.5 py-1.5 font-mono text-[11px] text-cyan-200">
                {savedSfxWavPath}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Downloads */}
      <div className="space-y-3">
        <p className="text-xs font-bold tracking-wider text-[#8E929B] uppercase">
          Downloads Disponíveis
        </p>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {hyperframesUrl && (
            <a
              href={hyperframesUrl}
              download={`dope-hyperframes-${safeRatioSlug}.${hyperframesFormat}`}
              data-vgui-btn="true"
              data-vgui-variant="primary"
              className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-[#C41E28] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#D92632]"
            >
              ⬇ Baixar MP4 HD (.{hyperframesFormat.toUpperCase()})
            </a>
          )}

          {browserExportUrl && (
            <a
              href={browserExportUrl}
              download={`dope-reddit-${safeRatioSlug}.${browserExportExt}`}
              data-vgui-btn="true"
              className="flex min-h-[46px] w-full items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-sm font-bold text-emerald-200 transition hover:bg-emerald-500/25"
            >
              ⬇ Baixar Vídeo (.{browserExportExt.toUpperCase()})
            </a>
          )}

          <button
            type="button"
            disabled={zipExporting}
            onClick={onDownloadZip}
            className="flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-[#161920] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#1E222B] disabled:opacity-60"
          >
            {zipExporting ? 'Empacotando .zip...' : '📦 Projeto HyperFrames (.zip)'}
          </button>

          <button
            type="button"
            onClick={() => onDownloadThumbnail('png')}
            className="flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-[#161920] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#1E222B]"
          >
            🖼️ Baixar Thumbnail PNG
          </button>

          <button
            type="button"
            onClick={() => onDownloadThumbnail('jpeg')}
            className="flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-[#161920] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#1E222B]"
          >
            🖼️ Baixar Thumbnail JPG
          </button>

          <button
            type="button"
            disabled={savingDraft}
            onClick={onSaveDraft}
            className="flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-xl border border-[#D4A037]/40 bg-[#D4A037]/10 px-4 py-3 text-sm font-bold text-[#D4A037] transition hover:bg-[#D4A037]/20 disabled:opacity-60"
          >
            {savingDraft ? 'Salvando...' : '💾 Salvar Rascunho'}
          </button>
        </div>

        {draftError && (
          <div
            data-vgui-status="error"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-300"
          >
            {draftError}
          </div>
        )}
        {draftNotice && !draftError && (
          <div
            data-vgui-status="success"
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-300"
          >
            {draftNotice}
          </div>
        )}
      </div>

      {/* Rodapé de Navegação */}
      <div
        data-vgui-divider="true"
        className="flex flex-col-reverse gap-2.5 border-t border-white/[0.08] pt-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            onClick={() => onReviewStep('render')}
            className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/15 bg-[#161920] px-5 py-2.5 text-sm font-bold text-[#E5E7EB] transition hover:bg-[#1F232C] sm:w-auto"
          >
            ← Revisar Render
          </button>
          <button
            type="button"
            onClick={() => onReviewStep('script')}
            className="min-h-[46px] w-full cursor-pointer rounded-xl border border-white/10 bg-transparent px-4 py-2.5 text-sm font-semibold text-[#8E929B] transition hover:bg-white/[0.04] hover:text-white sm:w-auto"
          >
            Revisar Roteiro
          </button>
        </div>

        <button
          type="button"
          onClick={onStartNewVideo}
          data-vgui-variant="primary"
          className="min-h-[46px] w-full cursor-pointer rounded-xl bg-[#C41E28] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#D92632] sm:w-auto"
        >
          ＋ Iniciar Novo Vídeo
        </button>
      </div>
    </section>
  );
}
