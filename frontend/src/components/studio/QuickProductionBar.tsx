import type { AspectRatio, ScriptLanguage, TensionLevel } from '../../types/studio.types';

export type QuickProductionStepId = 'script' | 'concepts' | 'tts' | 'backdrop';
export type QuickProductionStepStatus = 'idle' | 'running' | 'done' | 'error';

export interface QuickProductionSelection {
  script: boolean;
  concepts: boolean;
  tts: boolean;
  backdrop: boolean;
}

export interface QuickProductionStepState {
  id: QuickProductionStepId;
  label: string;
  status: QuickProductionStepStatus;
  errorMessage?: string;
}

interface QuickProductionBarProps {
  selection: QuickProductionSelection;
  onToggleStep: (stepId: QuickProductionStepId) => void;
  steps: QuickProductionStepState[];
  isRunning: boolean;
  onRun: () => void;
  activeSummary: {
    subreddit: string;
    aspectRatio: AspectRatio;
    tensionLabel: string;
    language: ScriptLanguage;
    tensionLevel: TensionLevel;
  };
  disabled?: boolean;
}

const STEP_CHECKBOXES: Array<{ id: QuickProductionStepId; label: string }> = [
  { id: 'script', label: 'Roteiro IA' },
  { id: 'concepts', label: '3 Conceitos de Thumbnail' },
  { id: 'tts', label: 'Voz Gemini TTS' },
  { id: 'backdrop', label: 'Arte de Fundo IA' },
];

function getStatusClasses(status: QuickProductionStepStatus): string {
  switch (status) {
    case 'running':
      return 'border-amber-500/50 bg-amber-500/15 text-amber-300';
    case 'done':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'error':
      return 'border-red-500/40 bg-red-500/15 text-red-300';
    case 'idle':
    default:
      return 'border-white/10 bg-[#08090C] text-[#8E929B]';
  }
}

function getStatusSymbol(status: QuickProductionStepStatus): string {
  switch (status) {
    case 'running':
      return '⏳';
    case 'done':
      return '✓';
    case 'error':
      return '!';
    case 'idle':
    default:
      return '•';
  }
}

export function QuickProductionBar({
  selection,
  onToggleStep,
  steps,
  isRunning,
  onRun,
  activeSummary,
  disabled = false,
}: QuickProductionBarProps) {
  const hasAnySelected =
    selection.script || selection.concepts || selection.tts || selection.backdrop;
  const visibleSteps = steps.filter((step) => step.status !== 'idle');
  const failedSteps = steps.filter((step) => step.status === 'error' && step.errorMessage);

  return (
    <section
      data-vgui-surface="groupbox"
      className="rounded-2xl border border-[#C41E28]/30 bg-[#08090C] p-3.5 sm:p-4"
    >
      <div className="flex flex-col gap-3">
        {/* Título + filtros herdados */}
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-extrabold tracking-tight text-white">
              ⚡ Produção Rápida (1 Clique)
            </h3>
            <span
              data-vgui-badge="true"
              className="rounded-full border border-white/10 bg-[#101216] px-2 py-0.5 text-[10px] font-semibold text-[#E5E7EB]"
            >
              {activeSummary.subreddit || 'r/stories'}
            </span>
            <span
              data-vgui-badge="true"
              className="rounded-full border border-[#C41E28]/35 bg-[#C41E28]/10 px-2 py-0.5 text-[10px] font-semibold text-[#FF7A82]"
            >
              {activeSummary.aspectRatio}
            </span>
            <span
              data-vgui-badge="true"
              className="rounded-full border border-white/10 bg-[#101216] px-2 py-0.5 text-[10px] font-semibold text-cyan-300"
            >
              {activeSummary.language.toUpperCase()}
            </span>
            <span
              data-vgui-badge="true"
              className="rounded-full border border-[#D4A037]/30 bg-[#D4A037]/10 px-2 py-0.5 text-[10px] font-semibold text-[#D4A037]"
            >
              {activeSummary.tensionLabel}
            </span>
          </div>
          <p className="text-xs text-[#8E929B]">
            Dispare em sequência usando os filtros ativos do vídeo. Se uma etapa falhar, o que já
            foi gerado permanece salvo.
          </p>
        </div>

        {/* Checkboxes + CTA */}
        <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            {STEP_CHECKBOXES.map((item) => {
              const checked = selection[item.id];
              return (
                <label
                  key={item.id}
                  className={`flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition select-none sm:text-xs ${
                    checked
                      ? 'border-[#C41E28]/50 bg-[#C41E28]/10 text-white'
                      : 'border-white/10 bg-[#101216] text-[#8E929B] hover:border-white/25'
                  } ${isRunning ? 'cursor-not-allowed opacity-70' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isRunning}
                    onChange={() => onToggleStep(item.id)}
                    className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded accent-[#C41E28]"
                  />
                  <span className="truncate">{item.label}</span>
                </label>
              );
            })}
          </div>

          <button
            type="button"
            disabled={disabled || isRunning || !hasAnySelected}
            onClick={onRun}
            data-vgui-variant="primary"
            className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C41E28] px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#D92632] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            {isRunning ? 'Produzindo...' : '⚡ Produzir Tudo'}
          </button>
        </div>
      </div>

      {/* Status em tempo real */}
      {visibleSteps.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
          {steps.map((step) => (
            <span
              key={step.id}
              data-vgui-badge="true"
              data-vgui-status={
                step.status === 'done'
                  ? 'success'
                  : step.status === 'running'
                    ? 'warning'
                    : step.status === 'error'
                      ? 'error'
                      : undefined
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${getStatusClasses(step.status)}`}
            >
              <span className={step.status === 'running' ? 'animate-pulse' : ''}>
                {getStatusSymbol(step.status)}
              </span>
              <span>{step.label}</span>
            </span>
          ))}
        </div>
      )}

      {/* Erros individuais por etapa */}
      {failedSteps.length > 0 && (
        <div className="mt-2.5 space-y-1.5">
          {failedSteps.map((step) => (
            <div
              key={`${step.id}-error`}
              data-vgui-status="error"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300"
            >
              <strong className="text-red-200">{step.label}:</strong> {step.errorMessage}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
