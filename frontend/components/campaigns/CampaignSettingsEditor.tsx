'use client';

import { Sparkles, Server } from 'lucide-react';
import { CampaignSettings } from '@shared/types/src';
import { Input } from '@/components/ui/input';

interface CampaignSettingsEditorProps {
  settings: CampaignSettings;
  onChange: (settings: CampaignSettings) => void;
  disabled?: boolean;
}

export function CampaignSettingsEditor({
  settings,
  onChange,
  disabled,
}: CampaignSettingsEditorProps) {
  const provider = settings.sendingProvider ?? 'native';
  const isSmartlead = provider === 'smartlead';

  return (
    <div className="space-y-6">
      {/* Sending Provider */}
      <div>
        <h3 className="mb-3 text-sm font-medium text-foreground">Sending Provider</h3>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange({ ...settings, sendingProvider: 'native' })}
            className={`flex flex-col items-start gap-1.5 rounded-lg border-2 p-4 text-left transition-colors ${
              provider === 'native'
                ? 'border-neutral-900 bg-neutral-50'
                : 'border-border hover:border-border'
            } disabled:cursor-not-allowed disabled:opacity-60`}
          >
            <div className="flex items-center gap-2">
              <Server className={`h-4 w-4 ${provider === 'native' ? 'text-primary' : 'text-muted-foreground'}`} />
              <span className="text-sm font-medium text-foreground">Native SMTP</span>
            </div>
            <p className="text-xs text-muted-foreground">Send directly via your provisioned inboxes</p>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange({ ...settings, sendingProvider: 'smartlead' })}
            className={`flex flex-col items-start gap-1.5 rounded-lg border-2 p-4 text-left transition-colors ${
              isSmartlead
                ? 'border-purple-600 bg-purple-50'
                : 'border-border hover:border-border'
            } disabled:cursor-not-allowed disabled:opacity-60`}
          >
            <div className="flex items-center gap-2">
              <Sparkles className={`h-4 w-4 ${isSmartlead ? 'text-purple-600' : 'text-muted-foreground'}`} />
              <span className="text-sm font-medium text-foreground">Smartlead</span>
            </div>
            <p className="text-xs text-muted-foreground">Push to Smartlead for managed sending</p>
          </button>
        </div>
        {isSmartlead && (
          <p className="mt-2 text-xs text-purple-700 bg-purple-50 rounded-md px-3 py-2 border border-purple-200">
            Campaign will be created in Smartlead and sent via your Smartlead-registered inboxes.
            Requires Smartlead API key and inboxes with Smartlead warmup enabled.
          </p>
        )}
      </div>

      {/* Throttle Settings — only relevant for native sending */}
      {!isSmartlead && (
        <div>
          <h3 className="mb-3 text-sm font-medium text-foreground">Throttle Settings</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm text-foreground">Emails per inbox per hour</label>
              <Input
                type="number"
                min={1}
                max={100}
                value={settings.throttlePerInbox || 30}
                onChange={(e) =>
                  onChange({ ...settings, throttlePerInbox: parseInt(e.target.value) || 30 })
                }
                disabled={disabled}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Maximum emails sent per inbox per hour
              </p>
            </div>
            <div>
              <label className="mb-1 block text-sm text-foreground">Daily limit per inbox</label>
              <Input
                type="number"
                min={1}
                max={500}
                value={settings.dailyLimitPerInbox || 100}
                onChange={(e) =>
                  onChange({ ...settings, dailyLimitPerInbox: parseInt(e.target.value) || 100 })
                }
                disabled={disabled}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Maximum emails sent per inbox per day
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Daily limit for Smartlead */}
      {isSmartlead && (
        <div>
          <h3 className="mb-3 text-sm font-medium text-foreground">Sending Limits</h3>
          <div>
            <label className="mb-1 block text-sm text-foreground">Daily limit per inbox</label>
            <Input
              type="number"
              min={1}
              max={500}
              value={settings.dailyLimitPerInbox || 50}
              onChange={(e) =>
                onChange({ ...settings, dailyLimitPerInbox: parseInt(e.target.value) || 50 })
              }
              disabled={disabled}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Max emails per inbox per day sent through Smartlead
            </p>
          </div>
        </div>
      )}

      {/* Tracking Options */}
      <div>
        <h3 className="mb-3 text-sm font-medium text-foreground">Tracking Options</h3>
        <div className="space-y-3">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={settings.trackOpens !== false}
              onChange={(e) => onChange({ ...settings, trackOpens: e.target.checked })}
              disabled={disabled}
              className="h-4 w-4 rounded border-border text-primary focus:ring-ring"
            />
            <div>
              <span className="text-sm font-medium text-foreground">Track Opens</span>
              <p className="text-xs text-muted-foreground">
                Add tracking pixel to detect when emails are opened
              </p>
            </div>
          </label>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={settings.trackClicks !== false}
              onChange={(e) => onChange({ ...settings, trackClicks: e.target.checked })}
              disabled={disabled}
              className="h-4 w-4 rounded border-border text-primary focus:ring-ring"
            />
            <div>
              <span className="text-sm font-medium text-foreground">Track Clicks</span>
              <p className="text-xs text-muted-foreground">
                Track when recipients click links in your emails
              </p>
            </div>
          </label>
        </div>
      </div>

      {/* Behavior Settings */}
      <div>
        <h3 className="mb-3 text-sm font-medium text-foreground">Behavior Settings</h3>
        <div className="space-y-3">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={settings.stopOnReply !== false}
              onChange={(e) => onChange({ ...settings, stopOnReply: e.target.checked })}
              disabled={disabled}
              className="h-4 w-4 rounded border-border text-primary focus:ring-ring"
            />
            <div>
              <span className="text-sm font-medium text-foreground">Stop on Reply</span>
              <p className="text-xs text-muted-foreground">
                Stop sending follow-ups when a lead replies
              </p>
            </div>
          </label>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={settings.stopOnClick !== false}
              onChange={(e) => onChange({ ...settings, stopOnClick: e.target.checked })}
              disabled={disabled}
              className="h-4 w-4 rounded border-border text-primary focus:ring-ring"
            />
            <div>
              <span className="text-sm font-medium text-foreground">Stop on Click</span>
              <p className="text-xs text-muted-foreground">
                Stop sending follow-ups when a lead clicks a link
              </p>
            </div>
          </label>
          {!isSmartlead && (
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={settings.useSmartDistribution !== false}
                onChange={(e) => onChange({ ...settings, useSmartDistribution: e.target.checked })}
                disabled={disabled}
                className="h-4 w-4 rounded border-border text-primary focus:ring-ring"
              />
              <div>
                <span className="text-sm font-medium text-foreground">Smart Distribution</span>
                <p className="text-xs text-muted-foreground">
                  Automatically distribute sends across inboxes based on performance
                </p>
              </div>
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
