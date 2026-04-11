'use client';

import { useState } from 'react';
import { X, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface SnoozeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSnooze: (until: Date) => void;
  threadSubject?: string;
}

const QUICK_OPTIONS = [
  { label: 'Later today', hours: 4 },
  { label: 'Tomorrow morning', days: 1, setTime: '09:00' },
  { label: 'Tomorrow afternoon', days: 1, setTime: '14:00' },
  { label: 'This weekend', daysUntilWeekend: true, setTime: '10:00' },
  { label: 'Next week', days: 7, setTime: '09:00' },
  { label: 'In 2 weeks', days: 14, setTime: '09:00' },
];

function getSnoozeDate(option: (typeof QUICK_OPTIONS)[0]): Date {
  const now = new Date();
  const result = new Date(now);

  if (option.hours) {
    result.setHours(result.getHours() + option.hours);
  } else if (option.days) {
    result.setDate(result.getDate() + option.days);
    if (option.setTime) {
      const [hours, minutes] = option.setTime.split(':').map(Number);
      result.setHours(hours, minutes, 0, 0);
    }
  } else if (option.daysUntilWeekend) {
    // Calculate days until Saturday
    const dayOfWeek = result.getDay();
    const daysUntilSaturday = (6 - dayOfWeek + 7) % 7 || 7;
    result.setDate(result.getDate() + daysUntilSaturday);
    if (option.setTime) {
      const [hours, minutes] = option.setTime.split(':').map(Number);
      result.setHours(hours, minutes, 0, 0);
    }
  }

  return result;
}

export function SnoozeModal({ isOpen, onClose, onSnooze, threadSubject }: SnoozeModalProps) {
  const [customDate, setCustomDate] = useState('');
  const [customTime, setCustomTime] = useState('09:00');

  if (!isOpen) return null;

  const handleQuickOption = (option: (typeof QUICK_OPTIONS)[0]) => {
    const snoozeUntil = getSnoozeDate(option);
    onSnooze(snoozeUntil);
    onClose();
  };

  const handleCustomSnooze = () => {
    if (!customDate) return;
    const [year, month, day] = customDate.split('-').map(Number);
    const [hours, minutes] = customTime.split(':').map(Number);
    const snoozeUntil = new Date(year, month - 1, day, hours, minutes);
    onSnooze(snoozeUntil);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-full max-w-md rounded-lg bg-card shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-muted-foreground" />
            <h3 className="font-semibold text-foreground">Snooze</h3>
          </div>
          <button onClick={onClose} className="rounded p-1 hover:bg-muted">
            <X className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4">
          {threadSubject && (
            <p className="mb-4 text-sm text-muted-foreground">
              Snooze &ldquo;{threadSubject.substring(0, 50)}
              {threadSubject.length > 50 ? '...' : ''}&rdquo;
            </p>
          )}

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
                  {getSnoozeDate(option).toLocaleDateString('en-US', {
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
                min={new Date().toISOString().split('T')[0]}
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
              onClick={handleCustomSnooze}
              disabled={!customDate}
              className="mt-2 w-full"
              size="sm"
            >
              Snooze until custom time
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
