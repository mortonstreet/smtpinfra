'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { WizardHeader } from './WizardHeader';
import { WizardNavigation } from './WizardNavigation';
import { WizardStep, getNextStep, getPrevStep } from './WizardStepper';
import { ImportLeadsStep, ImportLeadsData, getDefaultImportData } from './steps/ImportLeadsStep';
import { SequencesStep, SequenceStepData, getDefaultSequences } from './steps/SequencesStep';
import { SetupStep, SetupData, getDefaultSetupData } from './steps/SetupStep';
import { ReviewStep, isReadyToLaunch } from './steps/ReviewStep';
import {
  useCreateCampaign,
  useCampaign,
  useUpdateCampaign,
  useSaveSequences,
  useAssignInboxes,
  useUpdateSchedule,
  useUpdateSettings,
  useStartCampaign,
  useAssignList,
} from '@/hooks/api/useCampaigns';
import { useCreateList, useExecuteImport } from '@/hooks/api/useLists';
import { CampaignWithRelations } from '@shared/types/src';

interface CampaignWizardProps {
  organizationId: string;
}

export function CampaignWizard({ organizationId }: CampaignWizardProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftId = searchParams.get('draft');

  // Campaign state
  const [campaignId, setCampaignId] = useState<string | null>(draftId);
  const [campaignName, setCampaignName] = useState('New Campaign');
  const [currentStep, setCurrentStep] = useState<WizardStep>('import');
  const [completedSteps, setCompletedSteps] = useState<WizardStep[]>([]);

  // Step data
  const [importData, setImportData] = useState<ImportLeadsData>(getDefaultImportData());
  const [sequences, setSequences] = useState<SequenceStepData[]>(getDefaultSequences());
  const [setupData, setSetupData] = useState<SetupData>(getDefaultSetupData());

  // Loading states
  const [isSaving, setIsSaving] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);

  // Mutations
  const createCampaign = useCreateCampaign();
  const updateCampaign = useUpdateCampaign(campaignId || '');
  const saveSequences = useSaveSequences(campaignId || '');
  const assignInboxes = useAssignInboxes(campaignId || '');
  const updateSchedule = useUpdateSchedule(campaignId || '');
  const updateSettings = useUpdateSettings(campaignId || '');
  const startCampaign = useStartCampaign();
  const createList = useCreateList();
  const executeImport = useExecuteImport('temp'); // Will be replaced with actual list ID
  const assignList = useAssignList(campaignId || '');

  // Load existing campaign if resuming
  const { data: existingCampaign } = useCampaign(draftId || undefined);

  useEffect(() => {
    if (existingCampaign) {
      setCampaignName(existingCampaign.name);
      // Load sequences if they exist
      if (existingCampaign.sequences && existingCampaign.sequences.length > 0) {
        setSequences(
          existingCampaign.sequences.map((seq) => ({
            id: seq.id,
            stepNumber: seq.stepNumber,
            delayDays: seq.delayDays,
            delayHours: seq.delayHours,
            variants: seq.variants.map((v) => ({
              id: v.id,
              label: v.label as 'A' | 'B' | 'C',
              weight: v.weight,
              subject: v.subject,
              body: v.body,
            })),
          }))
        );
      }
      // Load list if assigned
      if (existingCampaign.list) {
        setImportData((prev) => ({
          ...prev,
          source: 'list',
          listId: existingCampaign.list!.id,
          listName: existingCampaign.list!.name,
          rowCount: existingCampaign.list!.leadCount,
        }));
      }
    }
  }, [existingCampaign]);

  // Create draft campaign on mount if no draft ID
  useEffect(() => {
    if (campaignId || draftId) return;

    let cancelled = false;
    const createDraft = async () => {
      try {
        const campaign = await createCampaign.mutateAsync({
          name: 'New Campaign',
          organizationId,
        });
        if (!cancelled) {
          setCampaignId(campaign.id);
          // Update URL with draft ID for resume capability
          const url = new URL(window.location.href);
          url.searchParams.set('draft', campaign.id);
          window.history.replaceState({}, '', url.toString());
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Failed to create draft campaign:', error);
          toast.error('Failed to create campaign draft');
        }
      }
    };
    createDraft();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNameChange = useCallback(
    async (name: string) => {
      setCampaignName(name);
      if (campaignId) {
        try {
          await updateCampaign.mutateAsync({ name });
        } catch (error) {
          console.error('Failed to update campaign name:', error);
        }
      }
    },
    [campaignId, updateCampaign]
  );

  const saveCurrentStep = async (): Promise<boolean> => {
    if (!campaignId) return false;

    setIsSaving(true);
    try {
      switch (currentStep) {
        case 'import': {
          // If using existing list, assign it
          if (importData.source === 'list' && importData.listId) {
            await assignList.mutateAsync(importData.listId);
          }
          // CSV import will be handled at launch time
          break;
        }
        case 'sequences': {
          await saveSequences.mutateAsync(
            sequences.map((seq) => ({
              id: seq.id,
              stepNumber: seq.stepNumber,
              delayDays: seq.delayDays,
              delayHours: seq.delayHours,
              variants: seq.variants.map((v) => ({
                id: v.id,
                label: v.label,
                weight: v.weight,
                subject: v.subject,
                body: v.body,
              })),
            }))
          );
          break;
        }
        case 'setup': {
          // Save inboxes, schedule, and settings
          await Promise.all([
            assignInboxes.mutateAsync(setupData.selectedInboxIds),
            updateSchedule.mutateAsync(setupData.schedule),
            updateSettings.mutateAsync(setupData.settings),
          ]);
          break;
        }
      }
      return true;
    } catch (error) {
      console.error('Failed to save step:', error);
      toast.error('Failed to save progress');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const canContinue = (): boolean => {
    switch (currentStep) {
      case 'import':
        if (importData.source === 'csv') {
          return (
            !!importData.csvContent &&
            Object.values(importData.columnMapping).includes('email')
          );
        }
        return !!importData.listId;
      case 'sequences':
        return (
          sequences.length > 0 &&
          sequences.every((seq) =>
            seq.variants.every((v) => v.subject.trim() && v.body.trim())
          )
        );
      case 'setup':
        return setupData.selectedInboxIds.length > 0;
      case 'review':
        return isReadyToLaunch(importData, sequences, setupData, campaignName);
      default:
        return true;
    }
  };

  const handleContinue = async () => {
    const saved = await saveCurrentStep();
    if (!saved) return;

    // Mark current step as completed
    if (!completedSteps.includes(currentStep)) {
      setCompletedSteps([...completedSteps, currentStep]);
    }

    const nextStep = getNextStep(currentStep);
    if (nextStep) {
      setCurrentStep(nextStep);
    }
  };

  const handleBack = () => {
    const prevStep = getPrevStep(currentStep);
    if (prevStep) {
      setCurrentStep(prevStep);
    }
  };

  const handleStepClick = (step: WizardStep) => {
    // Only allow navigating to completed steps or the current step
    if (completedSteps.includes(step) || step === currentStep) {
      setCurrentStep(step);
    }
  };

  const handleBackToList = () => {
    router.push('/dashboard/campaigns');
  };

  const handleLaunch = async () => {
    if (!campaignId) return;

    setIsLaunching(true);
    try {
      // If CSV import, create list and import leads first
      if (importData.source === 'csv' && importData.csvContent) {
        // Create a new list for this campaign
        const list = await createList.mutateAsync({
          name: `${campaignName} - Leads`,
        });

        // Import leads to the list
        await executeImport.mutateAsync({
          fileName: importData.csvFile?.name || 'import.csv',
          fileContent: importData.csvContent,
          columnMapping: importData.columnMapping,
          deduplicationOptions: importData.importSettings,
        });

        // Assign list to campaign
        await assignList.mutateAsync(list.id);
      }

      // Save all data one final time
      await saveCurrentStep();

      // Start the campaign
      await startCampaign.mutateAsync(campaignId);

      toast.success('Campaign launched successfully!');
      router.push(`/dashboard/campaigns/${campaignId}`);
    } catch (error) {
      console.error('Failed to launch campaign:', error);
      toast.error('Failed to launch campaign');
    } finally {
      setIsLaunching(false);
    }
  };

  const canLaunch = isReadyToLaunch(importData, sequences, setupData, campaignName);

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <WizardHeader
        campaignName={campaignName}
        onNameChange={handleNameChange}
        currentStep={currentStep}
        completedSteps={completedSteps}
        onStepClick={handleStepClick}
        onBack={handleBackToList}
      />

      <main className="flex-1 overflow-auto px-4 py-8 sm:px-6 lg:px-8">
        {currentStep === 'import' && (
          <ImportLeadsStep
            data={importData}
            onChange={setImportData}
            organizationId={organizationId}
          />
        )}
        {currentStep === 'sequences' && (
          <SequencesStep sequences={sequences} onChange={setSequences} />
        )}
        {currentStep === 'setup' && campaignId && (
          <SetupStep
            data={setupData}
            onChange={setSetupData}
            campaignId={campaignId}
            organizationId={organizationId}
          />
        )}
        {currentStep === 'review' && (
          <ReviewStep
            importData={importData}
            sequences={sequences}
            setupData={setupData}
            campaignName={campaignName}
          />
        )}
      </main>

      <WizardNavigation
        currentStep={currentStep}
        onBack={handleBack}
        onContinue={handleContinue}
        onLaunch={handleLaunch}
        canContinue={canContinue()}
        canLaunch={canLaunch}
        isSaving={isSaving}
        isLaunching={isLaunching}
      />
    </div>
  );
}
