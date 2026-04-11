'use client';

import { useState, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Play, Pause, Square, Copy } from 'lucide-react';
import {
  useCampaign,
  useCampaignSequences,
  useStartCampaign,
  usePauseCampaign,
  useResumeCampaign,
  useStopCampaign,
  useDuplicateCampaign,
  useSaveSequences,
  useUpdateSchedule,
  useUpdateSettings,
} from '@/hooks/api/useCampaigns';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/dashboard/Page';
import {
  CampaignStatusBadge,
  CampaignStats,
  CampaignLeadsList,
  CampaignInboxSelector,
  CampaignListSelector,
  CampaignScheduleEditor,
  CampaignSettingsEditor,
  SequenceBuilder,
  SequenceInput,
} from '@/components/campaigns';
import { CampaignSchedule, CampaignSettings } from '@shared/types/src';
import { toast } from 'sonner';

type TabType = 'overview' | 'sequences' | 'inboxes' | 'leads' | 'schedule' | 'settings';

const DEFAULT_SCHEDULE: CampaignSchedule = {
  timezone: 'America/New_York',
  sendingDays: [1, 2, 3, 4, 5],
  sendingWindow: { start: '09:00', end: '17:00' },
};

const DEFAULT_SETTINGS: CampaignSettings = {
  throttlePerInbox: 30,
  dailyLimitPerInbox: 100,
  trackOpens: true,
  trackClicks: true,
  stopOnReply: true,
  stopOnClick: false,
  useSmartDistribution: true,
};

const DEFAULT_SEQUENCE: SequenceInput = {
  stepNumber: 1,
  delayDays: 0,
  delayHours: 0,
  variants: [{ label: 'A', weight: 100, subject: '', body: '' }],
};

export default function CampaignDetailPage() {
  const params = useParams();
  const router = useRouter();
  const campaignId = params.campaignId as string;
  const { organization } = useAuth();

  const [activeTab, setActiveTab] = useState<TabType>('overview');

  const { data: campaign, isLoading } = useCampaign(campaignId);
  const { data: campaignSequences } = useCampaignSequences(campaignId);

  // Derive sequences from API data using useMemo
  const initialSequences = useMemo<SequenceInput[]>(() => {
    if (campaignSequences && campaignSequences.length > 0) {
      return campaignSequences.map((seq) => ({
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
      }));
    }
    return [DEFAULT_SEQUENCE];
  }, [campaignSequences]);

  // Derive schedule from campaign data
  const campaignSchedule = campaign?.schedule;
  const initialSchedule = useMemo<CampaignSchedule>(() => {
    if (campaignSchedule) {
      return typeof campaignSchedule === 'string'
        ? JSON.parse(campaignSchedule)
        : campaignSchedule;
    }
    return DEFAULT_SCHEDULE;
  }, [campaignSchedule]);

  // Derive settings from campaign data
  const campaignSettings = campaign?.settings;
  const initialSettings = useMemo<CampaignSettings>(() => {
    if (campaignSettings) {
      return typeof campaignSettings === 'string'
        ? JSON.parse(campaignSettings)
        : campaignSettings;
    }
    return DEFAULT_SETTINGS;
  }, [campaignSettings]);

  const [sequences, setSequences] = useState<SequenceInput[]>(initialSequences);
  const [schedule, setSchedule] = useState<CampaignSchedule>(initialSchedule);
  const [settings, setSettings] = useState<CampaignSettings>(initialSettings);

  // Track previous values to detect when API data changes
  const [prevCampaignSequences, setPrevCampaignSequences] = useState(campaignSequences);
  const [prevCampaignSchedule, setPrevCampaignSchedule] = useState(campaignSchedule);
  const [prevCampaignSettings, setPrevCampaignSettings] = useState(campaignSettings);

  // Adjust state during render when source data changes (React recommended pattern)
  if (campaignSequences !== prevCampaignSequences) {
    setPrevCampaignSequences(campaignSequences);
    setSequences(initialSequences);
  }

  if (campaignSchedule !== prevCampaignSchedule) {
    setPrevCampaignSchedule(campaignSchedule);
    setSchedule(initialSchedule);
  }

  if (campaignSettings !== prevCampaignSettings) {
    setPrevCampaignSettings(campaignSettings);
    setSettings(initialSettings);
  }

  const startCampaign = useStartCampaign();
  const pauseCampaign = usePauseCampaign();
  const resumeCampaign = useResumeCampaign();
  const stopCampaign = useStopCampaign();
  const duplicateCampaign = useDuplicateCampaign();
  const saveSequences = useSaveSequences(campaignId);
  const updateSchedule = useUpdateSchedule(campaignId);
  const updateSettings = useUpdateSettings(campaignId);

  const handleStart = async () => {
    try {
      await startCampaign.mutateAsync(campaignId);
      toast.success('Campaign started');
    } catch {
      toast.error('Failed to start campaign');
    }
  };

  const handlePause = async () => {
    try {
      await pauseCampaign.mutateAsync(campaignId);
      toast.success('Campaign paused');
    } catch {
      toast.error('Failed to pause campaign');
    }
  };

  const handleResume = async () => {
    try {
      await resumeCampaign.mutateAsync(campaignId);
      toast.success('Campaign resumed');
    } catch {
      toast.error('Failed to resume campaign');
    }
  };

  const handleStop = async () => {
    if (!confirm('Are you sure you want to stop this campaign? This cannot be undone.')) return;
    try {
      await stopCampaign.mutateAsync(campaignId);
      toast.success('Campaign stopped');
    } catch {
      toast.error('Failed to stop campaign');
    }
  };

  const handleDuplicate = async () => {
    try {
      const newCampaign = await duplicateCampaign.mutateAsync({ campaignId });
      toast.success('Campaign duplicated');
      router.push(`/dashboard/campaigns/${newCampaign.id}`);
    } catch {
      toast.error('Failed to duplicate campaign');
    }
  };

  const handleSaveSequences = async () => {
    try {
      await saveSequences.mutateAsync(sequences);
      toast.success('Sequences saved');
    } catch {
      toast.error('Failed to save sequences');
    }
  };

  const handleSaveSchedule = async () => {
    try {
      await updateSchedule.mutateAsync(schedule);
      toast.success('Schedule saved');
    } catch {
      toast.error('Failed to save schedule');
    }
  };

  const handleSaveSettings = async () => {
    try {
      await updateSettings.mutateAsync(settings);
      toast.success('Settings saved');
    } catch {
      toast.error('Failed to save settings');
    }
  };

  if (isLoading) {
    return (
      <Page title="Loading..." subtitle="">
        <div className="animate-pulse text-muted-foreground">Loading campaign...</div>
      </Page>
    );
  }

  if (!campaign) {
    return (
      <Page title="Campaign Not Found" subtitle="">
        <div className="text-center">
          <p className="mb-4 text-muted-foreground">The campaign you&apos;re looking for doesn&apos;t exist.</p>
          <Link href="/dashboard/campaigns">
            <Button variant="outline">Back to Campaigns</Button>
          </Link>
        </div>
      </Page>
    );
  }

  const isActive = campaign.status === 'active';
  const isPaused = campaign.status === 'paused';
  const isDraft = campaign.status === 'draft';
  const canEdit = isDraft;

  const tabs: { id: TabType; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'sequences', label: 'Sequences' },
    { id: 'inboxes', label: 'Inboxes' },
    { id: 'leads', label: 'Leads' },
    { id: 'schedule', label: 'Schedule' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <Page title="" subtitle="">
      {/* Header */}
      <div className="mb-6">
        <Link
          href="/dashboard/campaigns"
          className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Campaigns
        </Link>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h1 className="text-2xl font-semibold">{campaign.name}</h1>
            <CampaignStatusBadge status={campaign.status} />
          </div>
          <div className="flex items-center gap-2">
            {isDraft && (
              <Button onClick={handleStart} disabled={startCampaign.isPending}>
                <Play className="mr-2 h-4 w-4" />
                Start
              </Button>
            )}
            {isActive && (
              <Button variant="outline" onClick={handlePause} disabled={pauseCampaign.isPending}>
                <Pause className="mr-2 h-4 w-4" />
                Pause
              </Button>
            )}
            {isPaused && (
              <>
                <Button onClick={handleResume} disabled={resumeCampaign.isPending}>
                  <Play className="mr-2 h-4 w-4" />
                  Resume
                </Button>
                <Button
                  variant="outline"
                  onClick={handleStop}
                  disabled={stopCampaign.isPending}
                  className="text-red-600"
                >
                  <Square className="mr-2 h-4 w-4" />
                  Stop
                </Button>
              </>
            )}
            <Button variant="outline" onClick={handleDuplicate} disabled={duplicateCampaign.isPending}>
              <Copy className="mr-2 h-4 w-4" />
              Duplicate
            </Button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-6 border-b">
        <nav className="-mb-px flex gap-4">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-1 py-3 text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? 'border-foreground text-foreground'
                  : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <CampaignStats campaignId={campaignId} />
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-lg border bg-card p-4">
                <h3 className="mb-3 font-medium">Lead List</h3>
                <CampaignListSelector
                  campaignId={campaignId}
                  organizationId={organization?.id || ''}
                  currentListId={campaign.listId}
                  currentListName={campaign.list?.name}
                  currentLeadCount={campaign.list?.leadCount}
                  disabled={!canEdit}
                />
              </div>
              <div className="rounded-lg border bg-card p-4">
                <h3 className="mb-3 font-medium">Quick Stats</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Sequences:</span>
                    <span className="font-medium">{campaignSequences?.length || 0}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Created:</span>
                    <span className="font-medium">
                      {new Date(campaign.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  {campaign.startedAt && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Started:</span>
                      <span className="font-medium">
                        {new Date(campaign.startedAt).toLocaleDateString()}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'sequences' && (
          <div className="space-y-4">
            <SequenceBuilder
              sequences={sequences}
              onChange={setSequences}
              disabled={!canEdit}
            />
            {canEdit && (
              <div className="flex justify-end">
                <Button onClick={handleSaveSequences} disabled={saveSequences.isPending}>
                  Save Sequences
                </Button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'inboxes' && (
          <CampaignInboxSelector
            campaignId={campaignId}
            organizationId={organization?.id || ''}
            disabled={!canEdit}
          />
        )}

        {activeTab === 'leads' && <CampaignLeadsList campaignId={campaignId} />}

        {activeTab === 'schedule' && (
          <div className="max-w-2xl space-y-4">
            <div className="rounded-lg border bg-card p-6">
              <CampaignScheduleEditor
                schedule={schedule}
                onChange={setSchedule}
                disabled={!canEdit}
              />
            </div>
            {canEdit && (
              <div className="flex justify-end">
                <Button onClick={handleSaveSchedule} disabled={updateSchedule.isPending}>
                  Save Schedule
                </Button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="max-w-2xl space-y-4">
            <div className="rounded-lg border bg-card p-6">
              <CampaignSettingsEditor
                settings={settings}
                onChange={setSettings}
                disabled={!canEdit}
              />
            </div>
            {canEdit && (
              <div className="flex justify-end">
                <Button onClick={handleSaveSettings} disabled={updateSettings.isPending}>
                  Save Settings
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}
