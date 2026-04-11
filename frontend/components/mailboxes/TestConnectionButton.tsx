'use client';

import { useState } from 'react';
import { TestTube, Check, X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTestMailboxConnection } from '@/hooks/api/useMailboxes';

interface TestConnectionButtonProps {
  inboxId: string;
  variant?: 'default' | 'compact';
  onResult?: (result: { smtp: boolean; imap: boolean }) => void;
}

export function TestConnectionButton({
  inboxId,
  variant = 'default',
  onResult,
}: TestConnectionButtonProps) {
  const [result, setResult] = useState<{
    smtp: { success: boolean; error?: string };
    imap: { success: boolean; error?: string };
  } | null>(null);
  const testConnection = useTestMailboxConnection();

  const handleTest = async () => {
    setResult(null);
    try {
      const response = await testConnection.mutateAsync(inboxId);
      setResult(response);
      onResult?.({ smtp: response.smtp.success, imap: response.imap.success });
    } catch {
      setResult({
        smtp: { success: false, error: 'Test failed' },
        imap: { success: false, error: 'Test failed' },
      });
      onResult?.({ smtp: false, imap: false });
    }
  };

  if (variant === 'compact') {
    return (
      <button
        onClick={handleTest}
        disabled={testConnection.isPending}
        className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-50"
      >
        {testConnection.isPending ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <TestTube className="h-3 w-3" />
        )}
        Test
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <Button
        onClick={handleTest}
        disabled={testConnection.isPending}
        variant="outline"
        className="w-full"
      >
        {testConnection.isPending ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Testing...
          </>
        ) : (
          <>
            <TestTube className="mr-2 h-4 w-4" />
            Test Connection
          </>
        )}
      </Button>

      {result && (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">SMTP</span>
            <div className="flex items-center gap-1">
              {result.smtp.success ? (
                <>
                  <Check className="h-4 w-4 text-green-500" />
                  <span className="text-xs text-green-600">Connected</span>
                </>
              ) : (
                <>
                  <X className="h-4 w-4 text-red-500" />
                  <span className="text-xs text-destructive">{result.smtp.error || 'Failed'}</span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">IMAP</span>
            <div className="flex items-center gap-1">
              {result.imap.success ? (
                <>
                  <Check className="h-4 w-4 text-green-500" />
                  <span className="text-xs text-green-600">Connected</span>
                </>
              ) : (
                <>
                  <X className="h-4 w-4 text-red-500" />
                  <span className="text-xs text-destructive">{result.imap.error || 'Failed'}</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
