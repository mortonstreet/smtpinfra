"use client";

import { useState, useMemo } from "react";
import Card from '@/components/ui/card';
import Input from '@/components/ui/input';
import Button from "@/components/ui/button";
import { toast } from "sonner";
import { useActiveOrganization } from "@/lib/auth-client";
import { useWorkspaceSettings, useUpdateWorkspaceSettings } from "@/hooks/api/useSettings";
import { WorkspaceSettings } from "@shared/types/src";

const TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Asia/Dubai",
  "Australia/Sydney",
  "UTC",
];

const DAYS = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

const DEFAULT_SETTINGS: Partial<WorkspaceSettings> = {
  timezone: "America/New_York",
  defaultThrottlePerInbox: 30,
  defaultDailyLimitPerInbox: 50,
  defaultSendingWindow: { start: "09:00", end: "17:00" },
  defaultSendingDays: [1, 2, 3, 4, 5],
};

export default function GeneralSettingsTab() {
  const { data: activeOrganization } = useActiveOrganization();
  const { data: settings, isLoading } = useWorkspaceSettings();
  const updateSettings = useUpdateWorkspaceSettings();

  // Derive initial form data from settings, using defaults as fallback
  const initialFormData = useMemo(() => settings || DEFAULT_SETTINGS, [settings]);
  const [formData, setFormData] = useState<Partial<WorkspaceSettings>>(initialFormData);

  // Update form data when settings load for the first time
  const [hasInitialized, setHasInitialized] = useState(false);
  if (settings && !hasInitialized) {
    setFormData(settings);
    setHasInitialized(true);
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    updateSettings.mutate(formData, {
      onSuccess: () => {
        toast.success("Settings saved successfully");
      },
      onError: () => {
        toast.error("Failed to save settings");
      },
    });
  };

  const handleDayToggle = (day: number) => {
    const currentDays = formData.defaultSendingDays || [];
    const newDays = currentDays.includes(day)
      ? currentDays.filter((d) => d !== day)
      : [...currentDays, day].sort((a, b) => a - b);
    setFormData({ ...formData, defaultSendingDays: newDays });
  };

  if (isLoading) {
    return (
      <Card title="General Settings">
        <div className="text-center py-8 text-muted-foreground">Loading settings...</div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card title="Organization">
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              Organization Name
            </label>
            <p className="text-foreground">{activeOrganization?.name || "N/A"}</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              Timezone
            </label>
            <select
              value={formData.timezone}
              onChange={(e) => setFormData({ ...formData, timezone: e.target.value })}
              className="w-full px-4 py-2 border border-border rounded-lg text-sm text-foreground bg-card focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] focus:border-transparent"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      <Card title="Default Sending Settings">
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Emails per Hour (per inbox)"
              type="number"
              min={1}
              max={100}
              value={formData.defaultThrottlePerInbox || 30}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  defaultThrottlePerInbox: parseInt(e.target.value) || 30,
                })
              }
            />
            <Input
              label="Daily Limit (per inbox)"
              type="number"
              min={1}
              max={500}
              value={formData.defaultDailyLimitPerInbox || 50}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  defaultDailyLimitPerInbox: parseInt(e.target.value) || 50,
                })
              }
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              Sending Window
            </label>
            <div className="flex items-center gap-2">
              <input
                type="time"
                value={formData.defaultSendingWindow?.start || "09:00"}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    defaultSendingWindow: {
                      ...formData.defaultSendingWindow,
                      start: e.target.value,
                      end: formData.defaultSendingWindow?.end || "17:00",
                    },
                  })
                }
                className="px-4 py-2 border border-border rounded-lg text-sm text-foreground bg-card focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] focus:border-transparent"
              />
              <span className="text-muted-foreground">to</span>
              <input
                type="time"
                value={formData.defaultSendingWindow?.end || "17:00"}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    defaultSendingWindow: {
                      start: formData.defaultSendingWindow?.start || "09:00",
                      end: e.target.value,
                    },
                  })
                }
                className="px-4 py-2 border border-border rounded-lg text-sm text-foreground bg-card focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] focus:border-transparent"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground mb-2">
              Sending Days
            </label>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((day) => (
                <button
                  key={day.value}
                  type="button"
                  onClick={() => handleDayToggle(day.value)}
                  className={`px-3 py-1.5 text-sm font-medium rounded-md border transition-colors ${
                    formData.defaultSendingDays?.includes(day.value)
                      ? "bg-[var(--color-primary)] text-white border-[var(--color-primary)]"
                      : "bg-card text-foreground border-border hover:bg-muted"
                  }`}
                >
                  {day.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={updateSettings.isPending}>
              {updateSettings.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
