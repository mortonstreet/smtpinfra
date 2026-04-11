'use client';

import { useState } from 'react';
import { X, Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface ReminderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSetReminder: (at: Date, note?: string) => void;
  threadSubject?: string;
}

const QUICK_OPTIONS = [
  { label: 'In 1 hour', hours: 1 },
  { label: 'In 4 hours', hours: 4 },
  { label: 'Tomorrow morning', days: 1, setTime: '09:00' },
  { label: 'In 2 days', days: 2, setTime: '09:00' },
  { label: 'In 1 week', days: 7, setTime: '09:00' },
];

function getReminderDate(option: (typeof QUICK_OPTIONS)[0]): Date {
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
  }

  return result;
}

export function ReminderModal({ isOpen, onClose, onSetReminder, threadSubject }: ReminderModalProps) {
  const [customDate, setCustomDate] = useState('');
  const [customTime, setCustomTime] = useState('09:00');
  const [note, setNote] = useState('');

  if (!isOpen) return null;

  const handleQuickOption = (option: (typeof QUICK_OPTIONS)[0]) => {
    const reminderAt = getReminderDate(option);
    onSetReminder(reminderAt, note || undefined);
    onClose();
  };

  const handleCustomReminder = () => {
    if (!customDate) return;
    const [year, month, day] = customDate.split('-').map(Number);
    const [hours, minutes] = customTime.split(':').map(Number);
    const reminderAt = new Date(year, month - 1, day, hours, minutes);
    onSetReminder(reminderAt, note || undefined);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-full max-w-md rounded-lg bg-card shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-muted-foreground" />
            <h3 className="font-semibold text-foreground">Set Reminder</h3>
          </div>
          <button onClick={onClose} className="rounded p-1 hover:bg-muted">
            <X className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4">
          {threadSubject && (
            <p className="mb-4 text-sm text-muted-foreground">
              Remind me about &ldquo;{threadSubject.substring(0, 50)}
              {threadSubject.length > 50 ? '...' : ''}&rdquo;
            </p>
          )}

          {/* Note */}
          <div className="mb-4">
            <label className="mb-1 block text-sm font-medium text-foreground">
              Reminder note (optional)
            </label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Follow up on their questions..."
            />
          </div>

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
                  {getReminderDate(option).toLocaleDateString('en-US', {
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
              onClick={handleCustomReminder}
              disabled={!customDate}
              className="mt-2 w-full"
              size="sm"
            >
              Set reminder
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
