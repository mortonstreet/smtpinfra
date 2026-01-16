'use client';

import {
  Users,
  Mail,
  Calendar,
  Settings,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { ImportLeadsData } from './ImportLeadsStep';
import { SequenceStepData } from './SequencesStep';
import { SetupData } from './SetupStep';

interface ReviewStepProps {
  importData: ImportLeadsData;
  sequences: SequenceStepData[];
  setupData: SetupData;
  campaignName: string;
}

interface ValidationItem {
  id: string;
  label: string;
  status: 'pass' | 'fail' | 'warning';
  message?: string;
}

export function ReviewStep({
  importData,
  sequences,
  setupData,
  campaignName,
}: ReviewStepProps) {
  // Validate all steps
  const validations: ValidationItem[] = [
    {
      id: 'name',
      label: 'Campaign name is set',
      status: campaignName.trim() ? 'pass' : 'fail',
      message: !campaignName.trim() ? 'Please set a campaign name' : undefined,
    },
    {
      id: 'leads',
      label: 'Leads are imported',
      status:
        importData.listId || (importData.csvContent && importData.rowCount && importData.rowCount > 0)
          ? 'pass'
          : 'fail',
      message:
        !importData.listId && !importData.csvContent
          ? 'Please import leads or select a list'
          : undefined,
    },
    {
      id: 'email-mapping',
      label: 'Email field is mapped',
      status:
        importData.source === 'list' || Object.values(importData.columnMapping).includes('email')
          ? 'pass'
          : 'fail',
      message:
        importData.source === 'csv' && !Object.values(importData.columnMapping).includes('email')
          ? 'Map a column to the email field'
          : undefined,
    },
    {
      id: 'sequences',
      label: 'At least one sequence step',
      status: sequences.length > 0 ? 'pass' : 'fail',
      message: sequences.length === 0 ? 'Add at least one email step' : undefined,
    },
    {
      id: 'subjects',
      label: 'All subjects are set',
      status: sequences.every((seq) => seq.variants.every((v) => v.subject.trim()))
        ? 'pass'
        : 'fail',
      message: sequences.some((seq) => seq.variants.some((v) => !v.subject.trim()))
        ? 'Some email subjects are empty'
        : undefined,
    },
    {
      id: 'bodies',
      label: 'All email bodies are set',
      status: sequences.every((seq) => seq.variants.every((v) => v.body.trim()))
        ? 'pass'
        : 'fail',
      message: sequences.some((seq) => seq.variants.some((v) => !v.body.trim()))
        ? 'Some email bodies are empty'
        : undefined,
    },
    {
      id: 'inboxes',
      label: 'Sender accounts selected',
      status: setupData.selectedInboxIds.length > 0 ? 'pass' : 'fail',
      message:
        setupData.selectedInboxIds.length === 0 ? 'Select at least one sender account' : undefined,
    },
    {
      id: 'schedule',
      label: 'Schedule configured',
      status: setupData.schedule.sendingDays && setupData.schedule.sendingDays.length > 0
        ? 'pass'
        : 'warning',
      message:
        !setupData.schedule.sendingDays || setupData.schedule.sendingDays.length === 0
          ? 'No sending days selected'
          : undefined,
    },
  ];

  const passCount = validations.filter((v) => v.status === 'pass').length;
  const failCount = validations.filter((v) => v.status === 'fail').length;
  const isReady = failCount === 0;

  const getDaysString = () => {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return (setupData.schedule.sendingDays || []).map((d) => dayNames[d]).join(', ');
  };

  const getVariantCount = () => {
    return sequences.reduce((sum, seq) => sum + seq.variants.length, 0);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold">Review & Launch</h2>
        <p className="mt-1 text-muted-foreground">
          Review your campaign configuration before launching
        </p>
      </div>

      {/* Summary Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Leads Summary */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              <CardTitle className="text-base">Leads</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{importData.rowCount?.toLocaleString() || 0}</p>
            <CardDescription>
              {importData.source === 'csv'
                ? `From CSV: ${importData.csvFile?.name || 'Unknown'}`
                : `From list: ${importData.listName || 'Unknown'}`}
            </CardDescription>
          </CardContent>
        </Card>

        {/* Sequences Summary */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-primary" />
              <CardTitle className="text-base">Sequences</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{sequences.length}</p>
            <CardDescription>
              {sequences.length} step{sequences.length !== 1 ? 's' : ''} with {getVariantCount()}{' '}
              variant{getVariantCount() !== 1 ? 's' : ''}
            </CardDescription>
          </CardContent>
        </Card>

        {/* Inboxes Summary */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-primary" />
              <CardTitle className="text-base">Sender Accounts</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{setupData.selectedInboxIds.length}</p>
            <CardDescription>
              {setupData.selectedInboxIds.length} inbox
              {setupData.selectedInboxIds.length !== 1 ? 'es' : ''} selected
            </CardDescription>
          </CardContent>
        </Card>

        {/* Schedule Summary */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              <CardTitle className="text-base">Schedule</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-semibold">
              {setupData.schedule.sendingWindow?.start || '09:00'} -{' '}
              {setupData.schedule.sendingWindow?.end || '17:00'}
            </p>
            <CardDescription>{getDaysString() || 'No days selected'}</CardDescription>
          </CardContent>
        </Card>
      </div>

      {/* Settings Summary */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">Campaign Settings</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Rate limit:</span>
              <span className="font-medium">{setupData.settings.throttlePerInbox || 30}/hr per inbox</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Daily limit:</span>
              <span className="font-medium">{setupData.settings.dailyLimitPerInbox || 50}/inbox/day</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Track opens:</span>
              <span className="font-medium">{setupData.settings.trackOpens !== false ? 'Yes' : 'No'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Track clicks:</span>
              <span className="font-medium">{setupData.settings.trackClicks !== false ? 'Yes' : 'No'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Stop on reply:</span>
              <span className="font-medium">{setupData.settings.stopOnReply !== false ? 'Yes' : 'No'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Smart distribution:</span>
              <span className="font-medium">
                {setupData.settings.useSmartDistribution !== false ? 'Yes' : 'No'}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Validation Checklist */}
      <Card className={cn(isReady ? 'border-green-200 bg-green-50/50' : 'border-destructive/30')}>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-lg">Pre-Launch Checklist</CardTitle>
            <span
              className={cn(
                'rounded-full px-3 py-1 text-sm font-medium',
                isReady
                  ? 'bg-green-100 text-green-700'
                  : 'bg-destructive/10 text-destructive'
              )}
            >
              {passCount}/{validations.length} passed
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {validations.map((item) => (
              <div
                key={item.id}
                className={cn(
                  'flex items-start gap-3 rounded-lg p-2',
                  item.status === 'fail' && 'bg-destructive/5'
                )}
              >
                {item.status === 'pass' && (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-600" />
                )}
                {item.status === 'fail' && (
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
                )}
                {item.status === 'warning' && (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-yellow-600" />
                )}
                <div>
                  <p
                    className={cn(
                      'font-medium',
                      item.status === 'pass' && 'text-green-700',
                      item.status === 'fail' && 'text-destructive',
                      item.status === 'warning' && 'text-yellow-700'
                    )}
                  >
                    {item.label}
                  </p>
                  {item.message && (
                    <p className="text-sm text-muted-foreground">{item.message}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {!isReady && (
        <p className="text-center text-sm text-muted-foreground">
          Please fix the issues above before launching your campaign.
        </p>
      )}
    </div>
  );
}

export function isReadyToLaunch(
  importData: ImportLeadsData,
  sequences: SequenceStepData[],
  setupData: SetupData,
  campaignName: string
): boolean {
  // Check campaign name
  if (!campaignName.trim()) return false;

  // Check leads
  if (!importData.listId && !importData.csvContent) return false;

  // Check email mapping for CSV
  if (
    importData.source === 'csv' &&
    !Object.values(importData.columnMapping).includes('email')
  ) {
    return false;
  }

  // Check sequences
  if (sequences.length === 0) return false;

  // Check all subjects and bodies
  const allEmailsComplete = sequences.every((seq) =>
    seq.variants.every((v) => v.subject.trim() && v.body.trim())
  );
  if (!allEmailsComplete) return false;

  // Check inboxes
  if (setupData.selectedInboxIds.length === 0) return false;

  return true;
}
