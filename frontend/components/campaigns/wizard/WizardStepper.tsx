'use client';

import { cn } from '@/lib/utils';
import { Check } from 'lucide-react';

export type WizardStep = 'import' | 'sequences' | 'setup' | 'review';

const STEPS: { id: WizardStep; label: string; number: number }[] = [
  { id: 'import', label: 'Import Leads', number: 1 },
  { id: 'sequences', label: 'Sequences', number: 2 },
  { id: 'setup', label: 'Setup', number: 3 },
  { id: 'review', label: 'Review', number: 4 },
];

interface WizardStepperProps {
  currentStep: WizardStep;
  completedSteps: WizardStep[];
  onStepClick?: (step: WizardStep) => void;
}

export function WizardStepper({ currentStep, completedSteps, onStepClick }: WizardStepperProps) {
  const currentIndex = STEPS.findIndex((s) => s.id === currentStep);

  return (
    <nav aria-label="Progress">
      <ol className="flex items-center">
        {STEPS.map((step, index) => {
          const isCompleted = completedSteps.includes(step.id);
          const isCurrent = step.id === currentStep;
          const isPast = index < currentIndex;
          const canClick = onStepClick && (isCompleted || isPast);

          return (
            <li key={step.id} className="flex items-center">
              <button
                type="button"
                onClick={() => canClick && onStepClick(step.id)}
                disabled={!canClick}
                className={cn(
                  'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isCurrent && 'bg-primary text-primary-foreground',
                  isCompleted && !isCurrent && 'text-green-600 hover:bg-green-50',
                  !isCurrent && !isCompleted && 'text-muted-foreground',
                  canClick && 'cursor-pointer hover:bg-accent',
                  !canClick && !isCurrent && 'cursor-default'
                )}
              >
                <span
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold',
                    isCurrent && 'bg-primary-foreground text-primary',
                    isCompleted && !isCurrent && 'bg-green-100 text-green-600',
                    !isCurrent && !isCompleted && 'bg-muted text-muted-foreground'
                  )}
                >
                  {isCompleted && !isCurrent ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    step.number
                  )}
                </span>
                <span className="hidden sm:inline">{step.label}</span>
              </button>
              {index < STEPS.length - 1 && (
                <div
                  className={cn(
                    'mx-2 h-px w-8 sm:w-12',
                    index < currentIndex || isCompleted
                      ? 'bg-green-300'
                      : 'bg-border'
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function getStepIndex(step: WizardStep): number {
  return STEPS.findIndex((s) => s.id === step);
}

export function getNextStep(step: WizardStep): WizardStep | null {
  const index = getStepIndex(step);
  return index < STEPS.length - 1 ? STEPS[index + 1].id : null;
}

export function getPrevStep(step: WizardStep): WizardStep | null {
  const index = getStepIndex(step);
  return index > 0 ? STEPS[index - 1].id : null;
}
