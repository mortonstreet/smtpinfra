'use client';

import { useState } from 'react';
import { Users, Calendar, Settings, Check, ChevronRight, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { CampaignScheduleEditor } from '@/components/campaigns/CampaignScheduleEditor';
import { CampaignSettingsEditor } from '@/components/campaigns/CampaignSettingsEditor';
import { useCampaignInboxes } from '@/hooks/api/useCampaigns';
import { CampaignSchedule, CampaignSettings, InboxForCampaign } from '@shared/types/src';
import { cn } from '@/lib/utils';

export interface SetupData {
  selectedInboxIds: string[];
  schedule: CampaignSchedule;
  settings: CampaignSettings;
}

interface SetupStepProps {
  data: SetupData;
  onChange: (data: SetupData) => void;
  campaignId: string;
  organizationId: string;
}

export function SetupStep({ data, onChange, campaignId, organizationId }: SetupStepProps) {
  const [showInboxModal, setShowInboxModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const { data: inboxes } = useCampaignInboxes(campaignId, organizationId);

  const selectedInboxes = inboxes?.filter((inbox) => data.selectedInboxIds.includes(inbox.id)) || [];

  const toggleInbox = (inboxId: string) => {
    const newIds = data.selectedInboxIds.includes(inboxId)
      ? data.selectedInboxIds.filter((id) => id !== inboxId)
      : [...data.selectedInboxIds, inboxId];
    onChange({ ...data, selectedInboxIds: newIds });
  };

  const getDaysString = () => {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return (data.schedule.sendingDays || []).map((d) => dayNames[d]).join(', ');
  };

  const hasInboxes = data.selectedInboxIds.length > 0;
  const hasSchedule = data.schedule.sendingDays && data.schedule.sendingDays.length > 0;
  const hasSettings = true; // Settings always have defaults

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold">Campaign Setup</h2>
        <p className="mt-1 text-muted-foreground">
          Configure sender accounts, schedule, and campaign settings
        </p>
      </div>

      {/* Sender Accounts Card */}
      <Card className={cn(!hasInboxes && 'border-dashed')}>
        <CardHeader>
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full',
                  hasInboxes ? 'bg-green-100 text-green-600' : 'bg-muted text-muted-foreground'
                )}
              >
                {hasInboxes ? <Check className="h-4 w-4" /> : <Users className="h-4 w-4" />}
              </div>
              <div>
                <CardTitle className="text-lg">Sender Accounts</CardTitle>
                <CardDescription>
                  {hasInboxes
                    ? `${data.selectedInboxIds.length} inbox${data.selectedInboxIds.length > 1 ? 'es' : ''} selected`
                    : 'Select which inboxes will send emails for this campaign'}
                </CardDescription>
              </div>
            </div>
            <Button variant="outline" onClick={() => setShowInboxModal(true)}>
              {hasInboxes ? 'Edit' : 'Select'}
              <ChevronRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        {hasInboxes && (
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {selectedInboxes.slice(0, 5).map((inbox) => (
                <span
                  key={inbox.id}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-3 py-1 text-sm"
                >
                  <Mail className="h-3 w-3" />
                  {inbox.email}
                </span>
              ))}
              {selectedInboxes.length > 5 && (
                <span className="inline-flex items-center rounded-full bg-muted px-3 py-1 text-sm">
                  +{selectedInboxes.length - 5} more
                </span>
              )}
            </div>
          </CardContent>
        )}
      </Card>

      {/* Schedule Card */}
      <Card className={cn(!hasSchedule && 'border-dashed')}>
        <CardHeader>
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full',
                  hasSchedule ? 'bg-green-100 text-green-600' : 'bg-muted text-muted-foreground'
                )}
              >
                {hasSchedule ? <Check className="h-4 w-4" /> : <Calendar className="h-4 w-4" />}
              </div>
              <div>
                <CardTitle className="text-lg">Schedule</CardTitle>
                <CardDescription>
                  {hasSchedule
                    ? `${getDaysString()}, ${data.schedule.sendingWindow?.start || '09:00'} - ${data.schedule.sendingWindow?.end || '17:00'} (${data.schedule.timezone || 'America/New_York'})`
                    : 'Set when your emails will be sent'}
                </CardDescription>
              </div>
            </div>
            <Button variant="outline" onClick={() => setShowScheduleModal(true)}>
              {hasSchedule ? 'Edit' : 'Configure'}
              <ChevronRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
      </Card>

      {/* Settings Card */}
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-green-100 text-green-600">
                <Check className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-lg">Settings</CardTitle>
                <CardDescription>
                  {data.settings.throttlePerInbox || 30}/hr per inbox, daily limit{' '}
                  {data.settings.dailyLimitPerInbox || 50}
                  {data.settings.stopOnReply && ', stop on reply'}
                  {data.settings.trackOpens && ', track opens'}
                </CardDescription>
              </div>
            </div>
            <Button variant="outline" onClick={() => setShowSettingsModal(true)}>
              Edit
              <ChevronRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
      </Card>

      {/* Inbox Selection Modal */}
      <Modal
        isOpen={showInboxModal}
        onClose={() => setShowInboxModal(false)}
        title="Select Sender Accounts"
        className="max-w-2xl"
      >
        <div className="max-h-96 space-y-2 overflow-y-auto py-4">
          {inboxes?.map((inbox) => (
            <label
              key={inbox.id}
              className={cn(
                'flex cursor-pointer items-center justify-between rounded-lg border p-4 transition-colors hover:bg-accent',
                data.selectedInboxIds.includes(inbox.id) && 'border-primary bg-primary/5'
              )}
            >
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={data.selectedInboxIds.includes(inbox.id)}
                  onChange={() => toggleInbox(inbox.id)}
                  className="h-4 w-4 rounded border-gray-300"
                />
                <div>
                  <p className="font-medium">{inbox.email}</p>
                  <p className="text-sm text-muted-foreground">{inbox.displayName}</p>
                </div>
              </div>
              <div className="text-right text-sm">
                <p className="font-medium">{inbox.warmupProgress || 0}% warmed</p>
                <p className="text-muted-foreground">{inbox.status}</p>
              </div>
            </label>
          ))}
          {(!inboxes || inboxes.length === 0) && (
            <div className="py-8 text-center text-muted-foreground">
              No inboxes available. Add inboxes in the Servers section first.
            </div>
          )}
        </div>
        <div className="flex justify-between pt-4">
          <p className="text-sm text-muted-foreground">
            {data.selectedInboxIds.length} selected
          </p>
          <Button onClick={() => setShowInboxModal(false)}>Done</Button>
        </div>
      </Modal>

      {/* Schedule Modal */}
      <Modal
        isOpen={showScheduleModal}
        onClose={() => setShowScheduleModal(false)}
        title="Configure Schedule"
        className="max-w-lg"
      >
        <div className="py-4">
          <CampaignScheduleEditor
            schedule={data.schedule}
            onChange={(schedule) => onChange({ ...data, schedule })}
          />
        </div>
        <div className="flex justify-end pt-4">
          <Button onClick={() => setShowScheduleModal(false)}>Done</Button>
        </div>
      </Modal>

      {/* Settings Modal */}
      <Modal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        title="Campaign Settings"
        className="max-w-lg"
      >
        <div className="py-4">
          <CampaignSettingsEditor
            settings={data.settings}
            onChange={(settings) => onChange({ ...data, settings })}
          />
        </div>
        <div className="flex justify-end pt-4">
          <Button onClick={() => setShowSettingsModal(false)}>Done</Button>
        </div>
      </Modal>
    </div>
  );
}

export function getDefaultSetupData(): SetupData {
  return {
    selectedInboxIds: [],
    schedule: {
      timezone: 'America/New_York',
      sendingDays: [1, 2, 3, 4, 5],
      sendingWindow: { start: '09:00', end: '17:00' },
    },
    settings: {
      throttlePerInbox: 30,
      dailyLimitPerInbox: 50,
      trackOpens: true,
      trackClicks: true,
      stopOnReply: true,
      stopOnClick: false,
      useSmartDistribution: true,
    },
  };
}
