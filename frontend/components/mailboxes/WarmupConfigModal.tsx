'use client';

import { useState, useEffect } from 'react';
import { X, Flame, TrendingUp, Clock, Percent } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { DialogTitle } from '@/components/ui/dialog';
import type { WarmupConfig } from '@/hooks/api/useMailboxes';

interface WarmupConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  mailboxEmail: string;
  currentConfig?: WarmupConfig | null;
  onSave: (config: Partial<WarmupConfig>) => Promise<void>;
}

export function WarmupConfigModal({
  isOpen,
  onClose,
  mailboxEmail,
  currentConfig,
  onSave,
}: WarmupConfigModalProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [enabled, setEnabled] = useState(currentConfig?.enabled ?? false);
  const [dailyTarget, setDailyTarget] = useState(currentConfig?.dailyTarget ?? 50);
  const [totalWarmupPerDay, setTotalWarmupPerDay] = useState(currentConfig?.totalWarmupPerDay ?? 40);
  const [dailyRampUp, setDailyRampUp] = useState(currentConfig?.dailyRampUp ?? 3);
  const [replyRatePercent, setReplyRatePercent] = useState(currentConfig?.replyRatePercent ?? 30);

  useEffect(() => {
    if (currentConfig) {
      setEnabled(currentConfig.enabled);
      setDailyTarget(currentConfig.dailyTarget ?? 50);
      setTotalWarmupPerDay(currentConfig.totalWarmupPerDay ?? 40);
      setDailyRampUp(currentConfig.dailyRampUp ?? 3);
      setReplyRatePercent(currentConfig.replyRatePercent ?? 30);
    }
  }, [currentConfig]);

  const handleSave = async () => {
    setIsLoading(true);
    try {
      await onSave({
        enabled,
        dailyTarget,
        totalWarmupPerDay,
        dailyRampUp,
        replyRatePercent,
      });
      onClose();
    } finally {
      setIsLoading(false);
    }
  };

  const warmupDays = dailyTarget > 0 && dailyRampUp > 0
    ? Math.ceil(dailyTarget / dailyRampUp)
    : 0;

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <DialogTitle className="sr-only">Warmup Configuration</DialogTitle>
      <div className="p-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100">
              <Flame className="h-5 w-5 text-orange-600" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Warmup Configuration</h2>
              <p className="text-sm text-gray-500">{mailboxEmail}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6">
          {/* Enable/Disable Toggle */}
          <div className="flex items-center justify-between rounded-lg border p-4">
            <div>
              <p className="font-medium text-gray-900">Enable Warmup</p>
              <p className="text-sm text-gray-500">
                Automatically warm up this mailbox to improve deliverability
              </p>
            </div>
            <button
              onClick={() => setEnabled(!enabled)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                enabled ? 'bg-green-500' : 'bg-gray-300'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                  enabled ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          {enabled && (
            <>
              {/* Daily Target */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <TrendingUp className="h-4 w-4" />
                  Daily Target (emails/day)
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={dailyTarget}
                  onChange={(e) => setDailyTarget(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Maximum emails to send per day when fully warmed up
                </p>
              </div>

              {/* Warmup Emails Per Day */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <Flame className="h-4 w-4" />
                  Warmup Emails Per Day
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={totalWarmupPerDay}
                  onChange={(e) => setTotalWarmupPerDay(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Number of warmup emails to exchange with seed accounts daily
                </p>
              </div>

              {/* Daily Ramp Up */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <Clock className="h-4 w-4" />
                  Daily Increase
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={dailyRampUp}
                  onChange={(e) => setDailyRampUp(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  How many additional emails to send each day
                </p>
              </div>

              {/* Reply Rate */}
              <div>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
                  <Percent className="h-4 w-4" />
                  Reply Rate (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={replyRatePercent}
                  onChange={(e) => setReplyRatePercent(Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-500"
                />
                <p className="mt-1 text-xs text-gray-500">
                  Percentage of warmup emails that will receive replies
                </p>
              </div>

              {/* Estimated Duration */}
              <div className="rounded-lg bg-blue-50 p-4">
                <p className="text-sm font-medium text-blue-900">
                  Estimated warmup duration: ~{warmupDays} days
                </p>
                <p className="text-xs text-blue-700 mt-1">
                  Starting from {dailyRampUp} emails/day, increasing by {dailyRampUp} daily until reaching {dailyTarget} emails/day
                </p>
              </div>
            </>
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
