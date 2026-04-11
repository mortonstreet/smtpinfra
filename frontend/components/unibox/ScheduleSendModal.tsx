'use client';

import { useState } from 'react';
import { X, Calendar, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ScheduleSendModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSchedule: (at: Date) => void;
}

const QUICK_OPTIONS = [
  { label: 'Tomorrow morning', days: 1, setTime: '09:00' },
  { label: 'Tomorrow afternoon', days: 1, setTime: '14:00' },
  { label: 'Monday morning', daysUntilMonday: true, setTime: '09:00' },
];

function getScheduleDate(option: (typeof QUICK_OPTIONS)[0]): Date {
  const now = new Date();
  const result = new Date(now);

  if (option.days) {
    result.setDate(result.getDate() + option.days);
    if (option.setTime) {
      const [hours, minutes] = option.setTime.split(':').map(Number);
      result.setHours(hours, minutes, 0, 0);
    }
  } else if (option.daysUntilMonday) {
    // Calculate days until next Monday
    const dayOfWeek = result.getDay();
    const daysUntilMonday = ((1 - dayOfWeek + 7) % 7) || 7;
    result.setDate(result.getDate() + daysUntilMonday);
    if (option.setTime) {
      const [hours, minutes] = option.setTime.split(':').map(Number);
      result.setHours(hours, minutes, 0, 0);
    }
  }

  return result;
}

export function ScheduleSendModal({ isOpen, onClose, onSchedule }: ScheduleSendModalProps) {
  const [customDate, setCustomDate] = useState('');
  const [customTime, setCustomTime] = useState('09:00');

  if (!isOpen) return null;

  const handleQuickOption = (option: (typeof QUICK_OPTIONS)[0]) => {
    const scheduleAt = getScheduleDate(option);
    onSchedule(scheduleAt);
    onClose();
  };

  const handleCustomSchedule = () => {
    if (!customDate) return;
    const [year, month, day] = customDate.split('-').map(Number);
    const [hours, minutes] = customTime.split(':').map(Number);
    const scheduleAt = new Date(year, month - 1, day, hours, minutes);
    onSchedule(scheduleAt);
    onClose();
  };

  // Get minimum date (tomorrow)
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const minDate = tomorrow.toISOString().split('T')[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-full max-w-md rounded-lg bg-card shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-muted-foreground" />
            <h3 className="font-semibold text-foreground">Schedule Send</h3>
          </div>
          <button onClick={onClose} className="rounded p-1 hover:bg-muted">
            <X className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4">
          <p className="mb-4 text-sm text-muted-foreground">
            Choose when to send your reply. The email will be sent automatically at the scheduled time.
          </p>

          {/* Quick Options */}
          <div className="space-y-1">
            {QUICK_OPTIONS.map((option, index) => (
              <button
                key={index}
                onClick={() => handleQuickOption(option)}
                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-sm hover:bg-muted/50"
              >
                <span className="font-medium text-foreground">{option.label}</span>
                <span className="text-muted-foreground">
                  {getScheduleDate(option).toLocaleDateString('en-US', {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              </button>
            ))}
          </div>

          {/* Custom Date/Time */}
          <div className="mt-4 border-t pt-4">
            <p className="mb-2 text-sm font-medium text-foreground">Pick date and time</p>
            <div className="flex gap-2">
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                min={minDate}
                className="flex-1 rounded-md border border-border px-3 py-2 text-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <input
                type="time"
                value={customTime}
                onChange={(e) => setCustomTime(e.target.value)}
                className="rounded-md border border-border px-3 py-2 text-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            <Button
              onClick={handleCustomSchedule}
              disabled={!customDate}
              className="mt-2 w-full"
              size="sm"
            >
              Schedule for this time
            </Button>
          </div>

          {/* Timezone Note */}
          <p className="mt-4 text-center text-xs text-muted-foreground">
            <Clock className="mr-1 inline h-3 w-3" />
            Times shown in your local timezone
          </p>
        </div>
      </div>
    </div>
  );
}
