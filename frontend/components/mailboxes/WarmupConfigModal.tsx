'use client';

import { useState, useEffect } from 'react';
import { X, Flame, TrendingUp, Clock, Percent, Zap, Sparkles, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { DialogTitle } from '@/components/ui/dialog';
import Link from 'next/link';
import type { WarmupConfig } from '@/hooks/api/useMailboxes';

type WarmupProvider = 'seed_pool' | 'smartlead';

interface WarmupConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  mailboxEmail: string;
  currentConfig?: WarmupConfig | null;
  onSave: (config: Partial<WarmupConfig>) => Promise<void>;
}

const PROVIDER_OPTIONS: { value: WarmupProvider; label: string; description: string; icon: React.ReactNode }[] = [
  {
    value: 'seed_pool',
    label: 'Seed Pool',
    description: 'Use our built-in seed network for warmup',
    icon: <Zap className="h-4 w-4" />,
  },
  {
    value: 'smartlead',
    label: 'Smartlead',
    description: 'Managed warmup via Smartlead.ai',
    icon: <Sparkles className="h-4 w-4" />,
  },
];

export function WarmupConfigModal({
  isOpen,
  onClose,
  mailboxEmail,
  currentConfig,
  onSave,
}: WarmupConfigModalProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [enabled, setEnabled] = useState(currentConfig?.enabled ?? false);
  const [provider, setProvider] = useState<WarmupProvider>(currentConfig?.provider ?? 'seed_pool');
  const [dailyTarget, setDailyTarget] = useState(currentConfig?.dailyTarget ?? 50);
  const [totalWarmupPerDay, setTotalWarmupPerDay] = useState(currentConfig?.totalWarmupPerDay ?? 15);
  const [dailyRampUp, setDailyRampUp] = useState(currentConfig?.dailyRampUp ?? 5);
  const [replyRatePercent, setReplyRatePercent] = useState(currentConfig?.replyRatePercent ?? 30);

  useEffect(() => {
    if (currentConfig) {
      setEnabled(currentConfig.enabled);
      setProvider(currentConfig.provider ?? 'seed_pool');
      setDailyTarget(currentConfig.dailyTarget ?? 50);
      setTotalWarmupPerDay(currentConfig.totalWarmupPerDay ?? 15);
      setDailyRampUp(currentConfig.dailyRampUp ?? 5);
      setReplyRatePercent(currentConfig.replyRatePercent ?? 30);
    }
  }, [currentConfig]);

  const handleSave = async () => {
    setIsLoading(true);
    try {
      await onSave({
        enabled,
        provider,
        totalWarmupPerDay,
        dailyRampUp,
        replyRatePercent,
        ...(provider === 'seed_pool' ? { dailyTarget } : {}),
      });
      onClose();
    } finally {
      setIsLoading(false);
    }
  };

  const warmupDays =
    dailyTarget > 0 && dailyRampUp > 0 ? Math.ceil(dailyTarget / dailyRampUp) : 0;

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <DialogTitle className="sr-only">Warmup Configuration</DialogTitle>
      <div className="p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100">
              <Flame className="h-5 w-5 text-orange-600" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-foreground">Warmup Configuration</h2>
              <p className="text-sm text-muted-foreground">{mailboxEmail}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6">
          {/* Enable/Disable Toggle */}
          <div className="flex items-center justify-between rounded-lg border p-4">
            <div>
              <p className="font-medium text-foreground">Enable Warmup</p>
              <p className="text-sm text-muted-foreground">
                Automatically warm up this mailbox to improve deliverability
              </p>
            </div>
            <button
              onClick={() => setEnabled(!enabled)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                enabled ? 'bg-green-500' : 'bg-border'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-card shadow-sm transition-transform ${
                  enabled ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          {/* Provider Selection */}
          <div>
            <p className="text-sm font-medium text-foreground mb-3">Warmup Provider</p>
            <div className="grid grid-cols-2 gap-3">
              {PROVIDER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => setProvider(opt.value)}
                  className={`flex flex-col items-start gap-1.5 rounded-lg border-2 p-4 text-left transition-colors ${
                    provider === opt.value
                      ? 'border-primary bg-muted/50'
                      : 'border-border hover:border-border'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={provider === opt.value ? 'text-primary' : 'text-muted-foreground'}>
                      {opt.icon}
                    </span>
                    <span className="text-sm font-medium text-foreground">{opt.label}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{opt.description}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Provider-specific settings */}
          {provider === 'seed_pool' && enabled && (
            <>
              {/* Daily Target */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-2">
                  <TrendingUp className="h-4 w-4" />
                  Daily Target (emails/day)
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={dailyTarget}
                  onChange={(e) => setDailyTarget(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full rounded-lg border border-border px-3 py-2 focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Maximum emails to send per day when fully warmed up
                </p>
              </div>

              {/* Warmup Emails Per Day */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-2">
                  <Flame className="h-4 w-4" />
                  Warmup Emails Per Day
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={totalWarmupPerDay}
                  onChange={(e) => setTotalWarmupPerDay(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full rounded-lg border border-border px-3 py-2 focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Number of warmup emails to exchange with seed accounts daily
                </p>
              </div>

              {/* Daily Ramp Up */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-2">
                  <Clock className="h-4 w-4" />
                  Daily Increase
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={dailyRampUp}
                  onChange={(e) => setDailyRampUp(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full rounded-lg border border-border px-3 py-2 focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  How many additional emails to send each day
                </p>
              </div>

              {/* Reply Rate */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-2">
                  <Percent className="h-4 w-4" />
                  Reply Rate (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={replyRatePercent}
                  onChange={(e) =>
                    setReplyRatePercent(Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))
                  }
                  className="w-full rounded-lg border border-border px-3 py-2 focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Percentage of warmup emails that will receive replies
                </p>
              </div>

              {/* Estimated Duration */}
              <div className="rounded-lg bg-blue-500/10 p-4">
                <p className="text-sm font-medium text-blue-900">
                  Estimated warmup duration: ~{warmupDays} days
                </p>
                <p className="text-xs text-blue-700 mt-1">
                  Starting from {dailyRampUp} emails/day, increasing by {dailyRampUp} daily until
                  reaching {dailyTarget} emails/day
                </p>
              </div>
            </>
          )}

          {provider === 'smartlead' && (
            <div className="space-y-4">
              <div className="rounded-lg border border-purple-200 bg-purple-50 p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <Sparkles className="h-5 w-5 text-purple-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-purple-900">Managed by Smartlead.ai</p>
                    <p className="text-sm text-purple-700 mt-1">
                      When enabled, this inbox will be registered in your Smartlead account and warmup
                      will be handled automatically. Stats are synced back here every 15 minutes.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-purple-600">
                  <span>Requires a Smartlead API key in</span>
                  <Link
                    href="/dashboard/settings"
                    className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:text-purple-800"
                    onClick={onClose}
                  >
                    Settings <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              </div>

              {/* Smartlead warmup params — sent to Smartlead when registering the account */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-foreground mb-1.5">
                    <Flame className="h-3.5 w-3.5" />
                    Emails/day
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={totalWarmupPerDay}
                    onChange={(e) => setTotalWarmupPerDay(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full rounded-lg border border-border px-3 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-foreground mb-1.5">
                    <TrendingUp className="h-3.5 w-3.5" />
                    Daily ramp-up
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={20}
                    value={dailyRampUp}
                    onChange={(e) => setDailyRampUp(Math.max(5, parseInt(e.target.value) || 5))}
                    className="w-full rounded-lg border border-border px-3 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-foreground mb-1.5">
                    <Percent className="h-3.5 w-3.5" />
                    Reply rate %
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={100}
                    value={replyRatePercent}
                    onChange={(e) =>
                      setReplyRatePercent(Math.max(20, Math.min(100, parseInt(e.target.value) || 20)))
                    }
                    className="w-full rounded-lg border border-border px-3 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isLoading}>
            {isLoading ? 'Saving...' : 'Save Configuration'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
