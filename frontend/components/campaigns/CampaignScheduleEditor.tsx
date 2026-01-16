'use client';

import { CampaignSchedule } from '@shared/types/src';
import { Input } from '@/components/ui/input';

interface CampaignScheduleEditorProps {
  schedule: CampaignSchedule;
  onChange: (schedule: CampaignSchedule) => void;
  disabled?: boolean;
}

const DAYS_OF_WEEK = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Phoenix',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Australia/Sydney',
  'Pacific/Auckland',
  'UTC',
];

export function CampaignScheduleEditor({
  schedule,
  onChange,
  disabled,
}: CampaignScheduleEditorProps) {
  const toggleDay = (day: number) => {
    const days = schedule.sendingDays || [];
    const newDays = days.includes(day)
      ? days.filter((d) => d !== day)
      : [...days, day].sort();
    onChange({ ...schedule, sendingDays: newDays });
  };

  return (
    <div className="space-y-6">
      {/* Timezone */}
      <div>
        <label className="mb-2 block text-sm font-medium text-gray-700">Timezone</label>
        <select
          value={schedule.timezone || 'America/New_York'}
          onChange={(e) => onChange({ ...schedule, timezone: e.target.value })}
          disabled={disabled}
          className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
        >
          {TIMEZONES.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replace('_', ' ')}
            </option>
          ))}
        </select>
      </div>

      {/* Sending Days */}
      <div>
        <label className="mb-2 block text-sm font-medium text-gray-700">Sending Days</label>
        <div className="flex gap-2">
          {DAYS_OF_WEEK.map((day) => (
            <button
              key={day.value}
              type="button"
              onClick={() => toggleDay(day.value)}
              disabled={disabled}
              className={`flex h-10 w-10 items-center justify-center rounded-md text-sm font-medium transition-colors ${
                (schedule.sendingDays || []).includes(day.value)
                  ? 'bg-neutral-900 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {day.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sending Window */}
      <div>
        <label className="mb-2 block text-sm font-medium text-gray-700">Sending Window</label>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-sm text-gray-500">From</label>
            <Input
              type="time"
              value={schedule.sendingWindow?.start || '09:00'}
              onChange={(e) =>
                onChange({
                  ...schedule,
                  sendingWindow: { ...schedule.sendingWindow, start: e.target.value },
                })
              }
              disabled={disabled}
              className="w-32"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-sm text-gray-500">To</label>
            <Input
              type="time"
              value={schedule.sendingWindow?.end || '17:00'}
              onChange={(e) =>
                onChange({
                  ...schedule,
                  sendingWindow: { ...schedule.sendingWindow, end: e.target.value },
                })
              }
              disabled={disabled}
              className="w-32"
            />
          </div>
        </div>
        <p className="mt-1 text-xs text-gray-500">
          Emails will only be sent during this time window in the selected timezone.
        </p>
      </div>
    </div>
  );
}
