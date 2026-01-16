'use client';

import { ArrowLeft, ArrowRight, Rocket, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WizardStep } from './WizardStepper';

interface WizardNavigationProps {
  currentStep: WizardStep;
  onBack: () => void;
  onContinue: () => void;
  onLaunch?: () => void;
  canContinue?: boolean;
  canLaunch?: boolean;
  isSaving?: boolean;
  isLaunching?: boolean;
}

export function WizardNavigation({
  currentStep,
  onBack,
  onContinue,
  onLaunch,
  canContinue = true,
  canLaunch = false,
  isSaving = false,
  isLaunching = false,
}: WizardNavigationProps) {
  const isFirstStep = currentStep === 'import';
  const isLastStep = currentStep === 'review';

  return (
    <footer className="border-t bg-white">
      <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between">
          {/* Back button */}
          <Button
            variant="outline"
            onClick={onBack}
            disabled={isFirstStep || isSaving || isLaunching}
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back
          </Button>

          {/* Right side buttons */}
          <div className="flex items-center gap-3">
            {isLastStep ? (
              <Button
                onClick={onLaunch}
                disabled={!canLaunch || isLaunching}
                size="lg"
                className="gap-2"
              >
                {isLaunching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Launching...
                  </>
                ) : (
                  <>
                    <Rocket className="h-4 w-4" />
                    Launch Campaign
                  </>
                )}
              </Button>
            ) : (
              <Button
                onClick={onContinue}
                disabled={!canContinue || isSaving}
                size="lg"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    Continue
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
