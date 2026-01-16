'use client';

import { useState, useCallback } from 'react';
import { Upload, FileText, Settings, ChevronRight, X, List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useLists } from '@/hooks/api/useLists';
import { ListResponse, ColumnMapping, DeduplicationOptions } from '@shared/types/src';

const LEAD_FIELDS = [
  { value: 'email', label: 'Email *', required: true },
  { value: 'firstName', label: 'First Name' },
  { value: 'lastName', label: 'Last Name' },
  { value: 'company', label: 'Company' },
  { value: 'phone', label: 'Phone' },
  { value: 'website', label: 'Website' },
  { value: 'location', label: 'Location' },
  { value: 'skip', label: 'Skip this column' },
];

export interface ImportLeadsData {
  source: 'csv' | 'list';
  listId?: string;
  listName?: string;
  csvFile?: File;
  csvContent?: string;
  headers?: string[];
  rowCount?: number;
  columnMapping: ColumnMapping;
  importSettings: DeduplicationOptions;
}

interface ImportLeadsStepProps {
  data: ImportLeadsData;
  onChange: (data: ImportLeadsData) => void;
  organizationId: string;
}

export function ImportLeadsStep({ data, onChange, organizationId }: ImportLeadsStepProps) {
  const [showSettings, setShowSettings] = useState(false);
  const [activeTab, setActiveTab] = useState<'csv' | 'list'>(data.source);
  const { data: listsData } = useLists({ limit: 100 });

  const handleFileSelect = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file || !file.name.endsWith('.csv')) return;

      const content = await file.text();
      const lines = content.split('\n').filter((line) => line.trim());
      const headers = lines[0]?.split(',').map((h) => h.trim().replace(/^"|"$/g, '')) || [];
      const rowCount = Math.max(0, lines.length - 1);

      // Auto-map columns
      const mapping: ColumnMapping = {};
      headers.forEach((header) => {
        const lowerHeader = header.toLowerCase().replace(/[^a-z]/g, '');
        if (lowerHeader.includes('email')) mapping[header] = 'email';
        else if (lowerHeader.includes('firstname') || lowerHeader === 'first')
          mapping[header] = 'firstName';
        else if (lowerHeader.includes('lastname') || lowerHeader === 'last')
          mapping[header] = 'lastName';
        else if (lowerHeader.includes('company') || lowerHeader.includes('organization'))
          mapping[header] = 'company';
        else if (lowerHeader.includes('phone') || lowerHeader.includes('mobile'))
          mapping[header] = 'phone';
        else if (lowerHeader.includes('website') || lowerHeader.includes('url'))
          mapping[header] = 'website';
        else if (
          lowerHeader.includes('location') ||
          lowerHeader.includes('city') ||
          lowerHeader.includes('country')
        )
          mapping[header] = 'location';
        else mapping[header] = 'skip';
      });

      onChange({
        ...data,
        source: 'csv',
        csvFile: file,
        csvContent: content,
        headers,
        rowCount,
        columnMapping: mapping,
        listId: undefined,
        listName: undefined,
      });
    },
    [data, onChange]
  );

  const handleSelectList = (list: ListResponse) => {
    onChange({
      ...data,
      source: 'list',
      listId: list.id,
      listName: list.name,
      csvFile: undefined,
      csvContent: undefined,
      headers: undefined,
      rowCount: list.leadCount,
      columnMapping: {},
    });
  };

  const handleRemoveFile = () => {
    onChange({
      ...data,
      csvFile: undefined,
      csvContent: undefined,
      headers: undefined,
      rowCount: undefined,
      columnMapping: {},
    });
  };

  const handleMappingChange = (header: string, field: string) => {
    onChange({
      ...data,
      columnMapping: {
        ...data.columnMapping,
        [header]: field,
      },
    });
  };

  const updateSettings = (updates: Partial<DeduplicationOptions>) => {
    onChange({
      ...data,
      importSettings: {
        ...data.importSettings,
        ...updates,
      },
    });
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold">Import Leads</h2>
        <p className="mt-1 text-muted-foreground">
          Upload a CSV file or select an existing list to add leads to your campaign
        </p>
      </div>

      <Tabs defaultValue="csv" value={activeTab} onValueChange={(v) => setActiveTab(v as 'csv' | 'list')}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="csv">
            <Upload className="mr-2 h-4 w-4" />
            Upload CSV
          </TabsTrigger>
          <TabsTrigger value="list">
            <List className="mr-2 h-4 w-4" />
            Existing List
          </TabsTrigger>
        </TabsList>

        {/* CSV Upload Tab */}
        <TabsContent value="csv">
          <Card>
            <CardContent className="pt-6">
              {!data.csvFile ? (
                <div className="rounded-lg border-2 border-dashed p-8 text-center">
                  <input
                    type="file"
                    accept=".csv"
                    onChange={handleFileSelect}
                    className="hidden"
                    id="csv-upload"
                  />
                  <label
                    htmlFor="csv-upload"
                    className="flex cursor-pointer flex-col items-center gap-3"
                  >
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                      <Upload className="h-8 w-8 text-primary" />
                    </div>
                    <div>
                      <p className="font-medium">Click to browse or drag and drop</p>
                      <p className="text-sm text-muted-foreground">
                        Upload a CSV file with your leads
                      </p>
                    </div>
                  </label>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* File Info */}
                  <div className="flex items-center justify-between rounded-lg border bg-muted/50 p-4">
                    <div className="flex items-center gap-3">
                      <FileText className="h-10 w-10 text-muted-foreground" />
                      <div>
                        <p className="font-medium">{data.csvFile.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {formatFileSize(data.csvFile.size)} &middot; {data.rowCount?.toLocaleString()} rows
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => setShowSettings(true)}>
                        <Settings className="mr-2 h-4 w-4" />
                        Settings
                      </Button>
                      <Button variant="ghost" size="icon" onClick={handleRemoveFile}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Column Mapping */}
                  {data.headers && data.headers.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="font-semibold">Map Columns to Lead Fields</h3>
                      <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border p-4">
                        {data.headers.map((header) => (
                          <div key={header} className="flex items-center gap-4">
                            <span className="w-1/3 truncate text-sm font-medium">{header}</span>
                            <ChevronRight className="h-4 w-4 text-muted-foreground" />
                            <select
                              value={data.columnMapping[header] || 'skip'}
                              onChange={(e) => handleMappingChange(header, e.target.value)}
                              className="flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm"
                            >
                              {LEAD_FIELDS.map((field) => (
                                <option key={field.value} value={field.value}>
                                  {field.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                      {!Object.values(data.columnMapping).includes('email') && (
                        <p className="text-sm text-destructive">
                          Please map at least one column to Email
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Existing List Tab */}
        <TabsContent value="list">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Select a List</CardTitle>
              <CardDescription>Choose an existing list to use for this campaign</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="max-h-80 space-y-2 overflow-y-auto">
                {listsData?.data?.map((list) => (
                  <button
                    key={list.id}
                    onClick={() => handleSelectList(list)}
                    className={`w-full rounded-lg border p-4 text-left transition-colors hover:bg-accent ${
                      data.listId === list.id ? 'border-primary bg-primary/5' : ''
                    }`}
                  >
                    <p className="font-medium">{list.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {list.leadCount.toLocaleString()} leads
                    </p>
                  </button>
                ))}
                {(!listsData?.data || listsData.data.length === 0) && (
                  <div className="py-8 text-center text-muted-foreground">
                    No lists available. Upload a CSV file instead.
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Summary */}
      {(data.csvFile || data.listId) && (
        <Card>
          <CardContent className="flex items-center justify-between py-4">
            <div>
              <p className="font-medium">
                {data.source === 'csv' ? 'CSV Import' : 'Existing List'}
              </p>
              <p className="text-sm text-muted-foreground">
                {data.source === 'csv' ? data.csvFile?.name : data.listName} &middot;{' '}
                {data.rowCount?.toLocaleString()} leads
              </p>
            </div>
            {data.source === 'csv' && (
              <Button variant="outline" size="sm" onClick={() => setShowSettings(true)}>
                <Settings className="mr-2 h-4 w-4" />
                Import Settings
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Import Settings Modal */}
      <Modal isOpen={showSettings} onClose={() => setShowSettings(false)} title="Import Settings">
        <div className="space-y-4 py-4">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={!data.importSettings.skipBlockedEmails}
              onChange={(e) => updateSettings({ skipBlockedEmails: !e.target.checked })}
              className="h-4 w-4 rounded border-gray-300"
            />
            <div>
              <span className="text-sm font-medium">Import even if in global blocklist</span>
              <p className="text-xs text-muted-foreground">
                Include leads that are on your blocklist
              </p>
            </div>
          </label>

          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={!data.importSettings.skipUnsubscribedEmails}
              onChange={(e) => updateSettings({ skipUnsubscribedEmails: !e.target.checked })}
              className="h-4 w-4 rounded border-gray-300"
            />
            <div>
              <span className="text-sm font-medium">Import even if unsubscribed</span>
              <p className="text-xs text-muted-foreground">
                Include leads that have unsubscribed
              </p>
            </div>
          </label>

          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={!data.importSettings.skipDuplicatesWithinList}
              onChange={(e) => updateSettings({ skipDuplicatesWithinList: !e.target.checked })}
              className="h-4 w-4 rounded border-gray-300"
            />
            <div>
              <span className="text-sm font-medium">Import even if bounced</span>
              <p className="text-xs text-muted-foreground">
                Include leads that have previously bounced
              </p>
            </div>
          </label>

          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={data.importSettings.skipDuplicatesGlobally}
              onChange={(e) => updateSettings({ skipDuplicatesGlobally: e.target.checked })}
              className="h-4 w-4 rounded border-gray-300"
            />
            <div>
              <span className="text-sm font-medium">Ignore leads in another campaign</span>
              <p className="text-xs text-muted-foreground">
                Skip leads already active in other campaigns
              </p>
            </div>
          </label>
        </div>
        <div className="flex justify-end pt-4">
          <Button onClick={() => setShowSettings(false)}>Done</Button>
        </div>
      </Modal>
    </div>
  );
}

export function getDefaultImportData(): ImportLeadsData {
  return {
    source: 'csv',
    columnMapping: {},
    importSettings: {
      skipDuplicatesWithinList: true,
      skipDuplicatesGlobally: false,
      skipBlockedEmails: true,
      skipUnsubscribedEmails: true,
    },
  };
}
