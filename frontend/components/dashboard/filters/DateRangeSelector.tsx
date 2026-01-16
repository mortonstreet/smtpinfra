'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { DatePreset } from '@shared/types/src';

interface DateRangeSelectorProps {
  preset: DatePreset;
  start: string;
  end: string;
  comparePrevious: boolean;
  onPresetChange: (preset: DatePreset) => void;
  onDateChange: (start: string, end: string) => void;
  onCompareChange: (compare: boolean) => void;
}

const presets: { label: string; value: DatePreset }[] = [
  { label: 'Today', value: 'today' },
  { label: '7 Days', value: '7d' },
  { label: '30 Days', value: '30d' },
  { label: '90 Days', value: '90d' },
];

function getDateRangeForPreset(preset: DatePreset): { start: string; end: string } {
  const end = new Date();
  end.setHours(23, 59, 59, 999);

  const start = new Date();
  start.setHours(0, 0, 0, 0);

  switch (preset) {
    case 'today':
      break;
    case '7d':
      start.setDate(start.getDate() - 6);
      break;
    case '30d':
      start.setDate(start.getDate() - 29);
      break;
    case '90d':
      start.setDate(start.getDate() - 89);
      break;
    default:
      break;
  }

  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

export function DateRangeSelector({
  preset,
  comparePrevious,
  onPresetChange,
  onDateChange,
  onCompareChange,
}: DateRangeSelectorProps) {
  const handlePresetClick = (newPreset: DatePreset) => {
    const range = getDateRangeForPreset(newPreset);
    onPresetChange(newPreset);
    onDateChange(range.start, range.end);
  };

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2">
        {presets.map((p) => (
          <Button
            key={p.value}
            variant={preset === p.value ? 'default' : 'outline'}
            size="sm"
            onClick={() => handlePresetClick(p.value)}
          >
            {p.label}
          </Button>
        ))}
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={comparePrevious}
          onChange={(e) => onCompareChange(e.target.checked)}
          className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
        />
        <span className="text-muted-foreground">Compare with previous period</span>
      </label>
    </div>
  );
}

export function useDateRange(initialPreset: DatePreset = '7d') {
  const initialRange = getDateRangeForPreset(initialPreset);
  const [preset, setPreset] = useState<DatePreset>(initialPreset);
  const [start, setStart] = useState(initialRange.start);
  const [end, setEnd] = useState(initialRange.end);
  const [comparePrevious, setComparePrevious] = useState(false);

  const handleDateChange = (newStart: string, newEnd: string) => {
    setStart(newStart);
    setEnd(newEnd);
  };

  return {
    preset,
    start,
    end,
    comparePrevious,
    setPreset,
    setDateRange: handleDateChange,
    setComparePrevious,
  };
}
