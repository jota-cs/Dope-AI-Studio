import { useEffect, useRef, type KeyboardEvent } from 'react';

export type StudioStepId =
  | 'origin'
  | 'script'
  | 'narration'
  | 'sfx'
  | 'visual'
  | 'thumbnail'
  | 'render';

export type StudioFlowStage = StudioStepId | 'complete';

export interface StudioLinearStepDef {
  id: StudioStepId;
  number: number;
  label: string;
}

export const STUDIO_LINEAR_STEPS: ReadonlyArray<StudioLinearStepDef> = [
  { id: 'origin', number: 1, label: 'Origem' },
  { id: 'script', number: 2, label: 'Roteiro' },
  { id: 'narration', number: 3, label: 'Narração' },
  { id: 'sfx', number: 4, label: 'SFX' },
  { id: 'visual', number: 5, label: 'Visual' },
  { id: 'thumbnail', number: 6, label: 'Thumb' },
  { id: 'render', number: 7, label: 'Render' },
];

interface LinearStepperProps {
  activeStage: StudioFlowStage;
  completedSteps: StudioStepId[];
  onSelectStage: (stage: StudioFlowStage) => void;
}

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="h-3 w-3 md:h-4 md:w-4"
    >
      <path
        d="M3.2 8.4L6.4 11.6L12.8 4.8"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="h-3.5 w-3.5 md:h-[18px] md:w-[18px]"
    >
      <path
        d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17 6h2a2 2 0 0 1 0 4h-2M7 6H5a2 2 0 0 0 0 4h2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LinearStepper({
  activeStage,
  completedSteps,
  onSelectStage,
}: LinearStepperProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const completedSet = new Set<StudioStepId>(completedSteps);
  const allCompleted = STUDIO_LINEAR_STEPS.every((s) => completedSet.has(s.id));

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || container.scrollWidth <= container.clientWidth) return;
    const activeIndex =
      activeStage === 'complete'
        ? STUDIO_LINEAR_STEPS.length
        : STUDIO_LINEAR_STEPS.findIndex((s) => s.id === activeStage);
    if (activeIndex < 0) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    buttonRefs.current[activeIndex]?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
  }, [activeStage]);

  const firstIncompleteIndex = STUDIO_LINEAR_STEPS.findIndex(
    (s) => !completedSet.has(s.id),
  );
  const frontierIndex =
    firstIncompleteIndex === -1 ? STUDIO_LINEAR_STEPS.length : firstIncompleteIndex;

  const isStageUnlocked = (index: number): boolean => {
    if (index === STUDIO_LINEAR_STEPS.length) {
      return allCompleted;
    }
    const step = STUDIO_LINEAR_STEPS[index];
    if (!step) return false;
    return (
      completedSet.has(step.id) ||
      index === frontierIndex ||
      activeStage === step.id
    );
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const totalNodes = STUDIO_LINEAR_STEPS.length + 1;
    const unlockedIndices: number[] = [];
    for (let i = 0; i < totalNodes; i += 1) {
      if (isStageUnlocked(i)) unlockedIndices.push(i);
    }
    if (unlockedIndices.length <= 1) return;

    const currentFocusIndex = buttonRefs.current.findIndex(
      (btn) => btn === document.activeElement,
    );
    const pos = unlockedIndices.indexOf(currentFocusIndex);
    if (pos === -1) return;

    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    const nextPos = (pos + delta + unlockedIndices.length) % unlockedIndices.length;
    const nextIndex = unlockedIndices[nextPos];
    buttonRefs.current[nextIndex]?.focus();
  };

  return (
    <div
      ref={scrollContainerRef}
      className="no-scrollbar w-full overflow-x-auto scroll-smooth"
    >
      <nav
        aria-label="Etapas de produção do vídeo"
        data-vgui-stepper="true"
        onKeyDown={handleKeyDown}
        className="mx-auto flex w-full min-w-[460px] max-w-[820px] items-start justify-between px-1 md:min-w-0 md:px-0"
      >
      {STUDIO_LINEAR_STEPS.map((step, index) => {
        const isCurrent = activeStage === step.id;
        const isCompleted = completedSet.has(step.id);
        const unlocked = isStageUnlocked(index);
        const state: 'completed' | 'current' | 'pending' = isCurrent
          ? 'current'
          : isCompleted
            ? 'completed'
            : 'pending';

        const isLastStep = index === STUDIO_LINEAR_STEPS.length - 1;
        const lineFilled = isCompleted;

        return (
          <div
            key={step.id}
            className="flex min-w-0 flex-1 items-start last:flex-none"
          >
            <button
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              type="button"
              disabled={!unlocked}
              aria-current={isCurrent ? 'step' : undefined}
              aria-label={`Etapa ${step.number}: ${step.label}${
                isCurrent ? ' (atual)' : isCompleted ? ' (concluída)' : ' (bloqueada)'
              }`}
              data-vgui-step-state={state}
              onClick={() => {
                if (unlocked) onSelectStage(step.id);
              }}
              className={`group flex w-[42px] shrink-0 flex-col items-center gap-1 focus-visible:outline-none sm:w-[56px] md:w-[68px] ${
                unlocked ? 'cursor-pointer' : 'cursor-not-allowed'
              }`}
            >
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition md:h-9 md:w-9 md:text-xs ${
                  state === 'current'
                    ? 'bg-[#C41E28] text-white shadow-[0_0_16px_rgba(196,30,40,0.6)] ring-2 ring-[#C41E28]/40'
                    : state === 'completed'
                      ? 'bg-[#C41E28] text-white group-hover:bg-[#D92632] group-hover:ring-2 group-hover:ring-[#C41E28]/40'
                      : 'bg-[#2D3035] text-[#6E737D]'
                } group-focus-visible:ring-2 group-focus-visible:ring-[#D4A037]/80`}
              >
                {state === 'completed' ? <CheckIcon /> : step.number}
              </span>
              <span
                className={`whitespace-nowrap text-center text-[9px] leading-tight tracking-tight md:text-[11px] md:tracking-normal ${
                  state === 'current'
                    ? 'font-bold text-[#D92632]'
                    : state === 'completed'
                      ? 'font-medium text-[#E5E7EB]'
                      : 'font-medium text-[#6E737D]'
                }`}
              >
                {step.label}
              </span>
            </button>

            {/* Connecting line to next step (or Trophy) */}
            <div
              aria-hidden="true"
              className={`mt-[11px] h-[2px] min-w-[2px] flex-1 transition-colors md:mt-[17px] ${
                isLastStep && allCompleted
                  ? 'bg-[#D4A037]'
                  : lineFilled
                    ? 'bg-[#C41E28]'
                    : 'bg-[#26292E]'
              }`}
            />
          </div>
        );
      })}

      {/* Trophy node (Completion) */}
      {(() => {
        const isCurrent = activeStage === 'complete';
        const trophyIndex = STUDIO_LINEAR_STEPS.length;
        return (
          <button
            ref={(el) => {
              buttonRefs.current[trophyIndex] = el;
            }}
            type="button"
            disabled={!allCompleted}
            aria-current={isCurrent ? 'step' : undefined}
            aria-label={`Produção concluída${
              allCompleted ? ' (desbloqueada)' : ' (bloqueada)'
            }`}
            data-vgui-trophy="true"
            data-vgui-trophy-unlocked={allCompleted ? 'true' : 'false'}
            onClick={() => {
              if (allCompleted) onSelectStage('complete');
            }}
            className={`group flex w-[42px] shrink-0 flex-col items-center gap-1 focus-visible:outline-none sm:w-[56px] md:w-[68px] ${
              allCompleted ? 'cursor-pointer' : 'cursor-not-allowed'
            }`}
          >
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full border transition md:h-9 md:w-9 ${
                allCompleted
                  ? `border-[#D4A037] bg-[#D4A037]/20 text-[#D4A037] shadow-[0_0_20px_rgba(212,160,55,0.55)] ${
                      isCurrent ? 'ring-2 ring-[#D4A037]/60' : 'group-hover:bg-[#D4A037]/30'
                    }`
                  : 'border-[#D4A037]/75 bg-[#14161B] text-[#D4A037]'
              } group-focus-visible:ring-2 group-focus-visible:ring-[#D4A037]/80`}
            >
              <TrophyIcon />
            </span>
            <span
              className={`whitespace-nowrap text-center text-[9px] leading-tight tracking-tight md:text-[11px] md:tracking-normal ${
                allCompleted
                  ? 'font-bold text-[#D4A037]'
                  : 'font-medium text-[#8E929B]'
              }`}
            >
              Pronto
            </span>
          </button>
        );
      })()}
      </nav>
    </div>
  );
}
