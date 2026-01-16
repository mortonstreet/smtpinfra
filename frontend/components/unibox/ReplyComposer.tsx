'use client';

import { useState, useRef, useCallback } from 'react';
import { Send, X, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { useSendReply, useCreateDraft, useUpdateDraft, useDeleteDraft } from '@/hooks/api/useUnibox';
import { SpintaxToolbar } from './SpintaxToolbar';
import {
  previewSpintax,
  insertMergeFieldAtCursor,
} from '@/lib/spintax';
import type { DBInboundEmail } from '@shared/types/src';

interface ReplyComposerProps {
  organizationId: string;
  threadId: string;
  toAddress: string;
  lastEmail?: DBInboundEmail;
  onClose: () => void;
  draftId?: string;
  initialSubject?: string;
  initialBody?: string;
}

export function ReplyComposer({
  organizationId,
  threadId,
  toAddress,
  lastEmail,
  onClose,
  draftId,
  initialSubject = '',
  initialBody = '',
}: ReplyComposerProps) {
  const [subject, setSubject] = useState(
    initialSubject || (lastEmail ? `Re: ${lastEmail.subject}` : ''),
  );
  const [body, setBody] = useState(initialBody);
  const [inboxId] = useState(''); // TODO: Allow inbox selection
  const [showPreview, setShowPreview] = useState(false);

  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const subjectInputRef = useRef<HTMLInputElement>(null);

  const sendReply = useSendReply(organizationId);
  const createDraft = useCreateDraft(organizationId);
  const updateDraft = useUpdateDraft(organizationId);
  const deleteDraft = useDeleteDraft(organizationId);

  const isSending = sendReply.isPending;
  const isSavingDraft = createDraft.isPending || updateDraft.isPending;

  // Get preview data
  const preview = previewSpintax(subject, body);

  const handleInsertSpintax = useCallback((spintax: string) => {
    const textarea = bodyTextareaRef.current;
    if (textarea) {
      const cursorPos = textarea.selectionStart || 0;
      const newBody = body.slice(0, cursorPos) + spintax + body.slice(cursorPos);
      setBody(newBody);
      // Set cursor after inserted spintax
      setTimeout(() => {
        textarea.focus();
        const newPos = cursorPos + spintax.length;
        textarea.setSelectionRange(newPos, newPos);
      }, 0);
    } else {
      setBody(body + spintax);
    }
  }, [body]);

  const handleInsertMergeField = useCallback((fieldName: string) => {
    const textarea = bodyTextareaRef.current;
    if (textarea) {
      const cursorPos = textarea.selectionStart || 0;
      const { newText, newCursorPosition } = insertMergeFieldAtCursor(
        body,
        cursorPos,
        fieldName
      );
      setBody(newText);
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(newCursorPosition, newCursorPosition);
      }, 0);
    } else {
      setBody(body + `{{${fieldName}}}`);
    }
  }, [body]);

  const handleSend = async () => {
    if (!body.trim() || !subject.trim()) return;

    try {
      await sendReply.mutateAsync({
        threadId,
        inboxId: inboxId || 'default', // TODO: Use actual inbox selection
        toAddress,
        subject,
        body,
        inReplyTo: lastEmail?.messageId ?? undefined,
      });

      // Delete draft if exists
      if (draftId) {
        await deleteDraft.mutateAsync(draftId);
      }

      onClose();
    } catch (error) {
      console.error('Failed to send reply:', error);
    }
  };

  const handleSaveDraft = async () => {
    if (!body.trim() && !subject.trim()) return;

    try {
      if (draftId) {
        await updateDraft.mutateAsync({
          draftId,
          subject,
          body,
        });
      } else {
        await createDraft.mutateAsync({
          threadId,
          inboxId: inboxId || 'default', // TODO: Use actual inbox selection
          toAddress,
          subject,
          body,
          inReplyTo: lastEmail?.messageId ?? undefined,
        });
      }
    } catch (error) {
      console.error('Failed to save draft:', error);
    }
  };

  const handleDiscard = () => {
    if (draftId) {
      deleteDraft.mutate(draftId);
    }
    onClose();
  };

  return (
    <div className="border-t bg-background">
      <div className="p-4 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <h3 className="font-medium">Reply to {toAddress}</h3>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Spintax Toolbar */}
        <SpintaxToolbar
          onInsertSpintax={handleInsertSpintax}
          onInsertMergeField={handleInsertMergeField}
          text={subject + body}
          showPreview={showPreview}
          onTogglePreview={() => setShowPreview(!showPreview)}
        />

        {showPreview ? (
          /* Preview Mode */
          <Card className="p-4 space-y-4 bg-muted/50">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Subject Preview</Label>
              <div className="font-medium">{preview.subject || '(empty)'}</div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Message Preview</Label>
              <div className="whitespace-pre-wrap text-sm">
                {preview.body || '(empty)'}
              </div>
            </div>
            {preview.mergeFields.length > 0 && (
              <div className="text-xs text-muted-foreground">
                Merge fields used: {preview.mergeFields.join(', ')}
              </div>
            )}
            <p className="text-xs text-muted-foreground italic">
              This is a preview with sample data. Spintax options are randomly selected.
              Click Preview again to see another variation.
            </p>
          </Card>
        ) : (
          /* Edit Mode */
          <>
            {/* Subject */}
            <div className="space-y-2">
              <Label htmlFor="subject">Subject</Label>
              <Input
                ref={subjectInputRef}
                id="subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Email subject (supports spintax and merge fields)"
              />
            </div>

            {/* Body */}
            <div className="space-y-2">
              <Label htmlFor="body">Message</Label>
              <Textarea
                ref={bodyTextareaRef}
                id="body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write your reply... Use {option1|option2} for spintax and {{field_name}} for merge fields"
                className="min-h-[150px] resize-none font-mono text-sm"
              />
            </div>
          </>
        )}

        {/* Actions */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" disabled>
              <Paperclip className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={handleDiscard}
              disabled={isSending}
            >
              Discard
            </Button>
            <Button
              variant="outline"
              onClick={handleSaveDraft}
              disabled={isSending || isSavingDraft || (!body.trim() && !subject.trim())}
            >
              {isSavingDraft ? 'Saving...' : 'Save Draft'}
            </Button>
            <Button
              onClick={handleSend}
              disabled={isSending || !body.trim() || !subject.trim()}
            >
              {isSending ? (
                'Sending...'
              ) : (
                <>
                  <Send className="mr-2 h-4 w-4" />
                  Send
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
