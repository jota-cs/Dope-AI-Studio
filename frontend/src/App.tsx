import { useCallback, useState } from 'react';
import {
  LinearStepper,
  STUDIO_LINEAR_STEPS,
  type StudioFlowStage,
  type StudioStepId,
} from './components/studio/LinearStepper';
import { useVisualTheme } from './hooks/useVisualTheme';
import { RedditManager } from './pages/RedditManager';
import { VideoStudio } from './pages/VideoStudio';
import type { RedditStoryItem } from './types/studio.types';

type AppTab = 'studio' | 'reddit';

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'reddit', label: 'Reddit' },
];

export default function App() {
  const { isSteamVgui2, toggleTheme } = useVisualTheme();
  const [activeTab, setActiveTab] = useState<AppTab>('studio');
  const [activeStage, setActiveStage] = useState<StudioFlowStage>('origin');
  const [completedSteps, setCompletedSteps] = useState<StudioStepId[]>([]);
  const [selectedRedditPost, setSelectedRedditPost] = useState<RedditStoryItem | null>(null);

  const scrollToTopSmooth = useCallback(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({
      top: 0,
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
  }, []);

  const markStepsCompleted = useCallback((stepIds: StudioStepId[]) => {
    setCompletedSteps((prev) => {
      const next = new Set(prev);
      for (const id of stepIds) next.add(id);
      return Array.from(next);
    });
  }, []);

  const navigateToStageWithCompleted = useCallback(
    (targetStage: StudioFlowStage, stepsToMarkCompleted: StudioStepId[]) => {
      setCompletedSteps((prev) => {
        const next = new Set(prev);
        for (const id of stepsToMarkCompleted) next.add(id);
        return Array.from(next);
      });
      setActiveStage(targetStage);
      scrollToTopSmooth();
    },
    [scrollToTopSmooth],
  );

  const completeStepAndAdvance = useCallback(
    (stepId: StudioStepId) => {
      const nextCompleted = completedSteps.includes(stepId)
        ? completedSteps
        : [...completedSteps, stepId];
      setCompletedSteps(nextCompleted);

      const idx = STUDIO_LINEAR_STEPS.findIndex((s) => s.id === stepId);
      if (idx >= 0 && idx < STUDIO_LINEAR_STEPS.length - 1) {
        setActiveStage(STUDIO_LINEAR_STEPS[idx + 1].id);
      } else {
        const firstIncomplete = STUDIO_LINEAR_STEPS.find(
          (s) => !nextCompleted.includes(s.id),
        );
        setActiveStage(firstIncomplete ? firstIncomplete.id : 'complete');
      }
      scrollToTopSmooth();
    },
    [completedSteps, scrollToTopSmooth],
  );

  const goToStage = useCallback(
    (stage: StudioFlowStage) => {
      const allCompleted = STUDIO_LINEAR_STEPS.every((s) =>
        completedSteps.includes(s.id),
      );
      if (stage === 'complete') {
        if (!allCompleted) return;
        setActiveStage('complete');
        scrollToTopSmooth();
        return;
      }

      const targetIndex = STUDIO_LINEAR_STEPS.findIndex((s) => s.id === stage);
      if (targetIndex === -1) return;

      const firstIncompleteIndex = STUDIO_LINEAR_STEPS.findIndex(
        (s) => !completedSteps.includes(s.id),
      );
      const frontierIndex =
        firstIncompleteIndex === -1
          ? STUDIO_LINEAR_STEPS.length - 1
          : firstIncompleteIndex;

      const unlocked =
        completedSteps.includes(stage) ||
        targetIndex === frontierIndex ||
        activeStage === stage;

      if (!unlocked) return;
      setActiveStage(stage);
      scrollToTopSmooth();
    },
    [activeStage, completedSteps, scrollToTopSmooth],
  );

  const resetLinearFlow = useCallback(() => {
    setCompletedSteps([]);
    setActiveStage('origin');
    scrollToTopSmooth();
  }, [scrollToTopSmooth]);

  const handleSelectPostForStudio = useCallback(
    (post: RedditStoryItem) => {
      setSelectedRedditPost(post);
      setActiveTab('studio');
      setCompletedSteps(['origin']);
      setActiveStage('script');
      scrollToTopSmooth();
    },
    [scrollToTopSmooth],
  );

  const handleIncomingPostConsumed = useCallback(() => {
    setSelectedRedditPost(null);
  }, []);

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#050507] text-[#E5E7EB]">
      {/* Unified Sticky Top Header */}
      <header
        data-vgui-surface="window"
        className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#0A0B0E]/95 backdrop-blur"
      >
        <div className="mx-auto w-full max-w-[1040px] px-3 py-2.5 sm:px-6 sm:py-3">
          {/* Row 1: Brand + Nav + Theme Toggle */}
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  data-vgui-brand="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#C41E28] text-sm font-black text-white shadow-[0_0_16px_rgba(196,30,40,0.45)] sm:h-9 sm:w-9 sm:text-base"
                >
                  D
                </div>
                <h1 className="truncate text-sm font-extrabold tracking-tight text-white sm:text-base">
                  Dope AI <span className="text-[#C41E28]">Studio</span>
                </h1>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-pressed={isSteamVgui2}
                data-vgui-toggle="true"
                data-vgui-selected={isSteamVgui2 ? 'true' : undefined}
                title="Alternar tema clássico Steam (VGUI2 2004)"
                className="shrink-0 cursor-pointer whitespace-nowrap rounded-lg border border-white/10 bg-[#14161B] px-2.5 py-1.5 text-[11px] font-bold text-[#E5E7EB] transition hover:border-[#C41E28]/50 hover:text-white md:hidden"
              >
                {isSteamVgui2 ? 'VGUI2: ON' : 'Tema: VGUI2'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <nav
                data-vgui-tablist="top"
                aria-label="Navegação principal"
                className="grid w-full grid-cols-2 gap-1 rounded-xl border border-white/[0.06] bg-[#101216] p-1 md:flex md:w-auto md:items-center"
              >
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    data-vgui-tab="true"
                    data-vgui-active={activeTab === item.id ? 'true' : undefined}
                    className={`cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1.5 text-center text-xs font-bold transition md:px-3.5 ${
                      activeTab === item.id
                        ? 'bg-[#C41E28] text-white shadow-[0_0_12px_rgba(196,30,40,0.4)]'
                        : 'text-[#8E929B] hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </nav>

              <button
                type="button"
                onClick={toggleTheme}
                aria-pressed={isSteamVgui2}
                data-vgui-toggle="true"
                data-vgui-selected={isSteamVgui2 ? 'true' : undefined}
                title="Alternar tema clássico Steam (VGUI2 2004)"
                className="hidden shrink-0 cursor-pointer whitespace-nowrap rounded-lg border border-white/10 bg-[#14161B] px-3 py-1.5 text-xs font-bold text-[#E5E7EB] transition hover:border-[#C41E28]/50 hover:text-white md:inline-flex"
              >
                {isSteamVgui2 ? 'VGUI2: ON' : 'Tema: VGUI2'}
              </button>
            </div>
          </div>

          {/* Row 2: Linear Stepper (Studio Tab Only) */}
          {activeTab === 'studio' && (
            <div className="mt-2.5 border-t border-white/[0.06] pt-2.5">
              <LinearStepper
                activeStage={activeStage}
                completedSteps={completedSteps}
                onSelectStage={goToStage}
              />
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main
        className={
          activeTab === 'studio'
            ? 'mx-auto w-full max-w-[820px] px-4 py-5 sm:px-6 sm:py-7'
            : 'mx-auto w-full max-w-4xl px-4 py-5 sm:px-6 sm:py-6'
        }
      >
        {activeTab === 'studio' && (
          <VideoStudio
            incomingPost={selectedRedditPost}
            onIncomingPostConsumed={handleIncomingPostConsumed}
            activeStage={activeStage}
            completedSteps={completedSteps}
            onSelectStage={goToStage}
            onCompleteStepAndAdvance={completeStepAndAdvance}
            onMarkStepsCompleted={markStepsCompleted}
            onNavigateWithCompleted={navigateToStageWithCompleted}
            onOpenRedditTab={() => setActiveTab('reddit')}
            onResetFlow={resetLinearFlow}
          />
        )}

        {activeTab === 'reddit' && (
          <RedditManager onSelectPostForStudio={handleSelectPostForStudio} />
        )}
      </main>
    </div>
  );
}
