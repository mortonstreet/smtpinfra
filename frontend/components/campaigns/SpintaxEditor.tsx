'use client';

import { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { usePreviewSpintax, useValidateSpintax } from '@/hooks/api/useCampaigns';

interface SpintaxEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  mergeFields?: string[];
  label?: string;
}

export function SpintaxEditor({
  value,
  onChange,
  placeholder,
  rows = 4,
  mergeFields = ['firstName', 'lastName', 'email', 'company', 'title'],
  label,
}: SpintaxEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [preview, setPreview] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const previewSpintax = usePreviewSpintax();
  const validateSpintax = useValidateSpintax();

  const insertAtCursor = (text: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newValue = value.substring(0, start) + text + value.substring(end);
    onChange(newValue);

    // Restore cursor position
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + text.length, start + text.length);
    }, 0);
  };

  const insertMergeField = (field: string) => {
    insertAtCursor(`{{${field}}}`);
  };

  const insertSpintax = () => {
    insertAtCursor('{option1|option2|option3}');
  };

  const handlePreview = async () => {
    const result = await previewSpintax.mutateAsync({
      subject: '',
      body: value,
      sampleData: {
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@example.com',
        company: 'Acme Inc',
        title: 'CEO',
      },
    });
    setPreview(result.body);
    setShowPreview(true);
  };

  const handleValidate = async () => {
    const result = await validateSpintax.mutateAsync(value);
    if (result.isValid) {
      setValidationError(null);
    } else {
      setValidationError(result.errors.join(', '));
    }
  };

  return (
    <div className="space-y-2">
      {label && (
        <label className="block text-sm font-medium text-gray-700">{label}</label>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-t-md border border-b-0 bg-gray-50 px-3 py-2">
        <span className="text-xs font-medium text-gray-500">Merge Fields:</span>
        {mergeFields.map((field) => (
          <button
            key={field}
            type="button"
            onClick={() => insertMergeField(field)}
            className="rounded bg-white px-2 py-0.5 text-xs text-gray-700 shadow-sm ring-1 ring-gray-200 hover:bg-gray-100"
          >
            {`{{${field}}}`}
          </button>
        ))}
        <div className="mx-2 h-4 w-px bg-gray-300" />
        <button
          type="button"
          onClick={insertSpintax}
          className="rounded bg-neutral-100 px-2 py-0.5 text-xs text-neutral-700 ring-1 ring-neutral-300 hover:bg-neutral-200"
        >
          + Spintax
        </button>
      </div>

      {/* Textarea */}
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        className="w-full rounded-b-md border border-gray-300 px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
      />

      {/* Validation Error */}
      {validationError && (
        <p className="text-sm text-red-600">{validationError}</p>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleValidate}
          disabled={validateSpintax.isPending}
        >
          Validate
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handlePreview}
          disabled={previewSpintax.isPending}
        >
          Preview
        </Button>
      </div>

      {/* Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-2xl rounded-lg bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold">Preview</h3>
              <button
                onClick={() => setShowPreview(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                ✕
              </button>
            </div>
            <div className="rounded-md border bg-gray-50 p-4">
              <pre className="whitespace-pre-wrap text-sm">{preview}</pre>
            </div>
            <div className="mt-4 flex justify-end">
              <Button onClick={() => setShowPreview(false)}>Close</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
