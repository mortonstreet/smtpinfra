"use client";

import { format } from "date-fns";
import { AlertTriangle, Copy } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { LogLevelBadge } from "./LogLevelBadge";
import { LogTypeBadge } from "./LogTypeBadge";
import { SendStatusBadge } from "./SendStatusBadge";
import { BounceTypeBadge } from "./BounceTypeBadge";
import { toast } from "sonner";
import {
  DBLog,
  DBEmailSendLog,
  DBServerConnectionLog,
  DBBounceLog,
} from "@shared/types/src";

type LogType =
  | { type: "general"; log: DBLog }
  | { type: "email"; log: DBEmailSendLog }
  | { type: "server"; log: DBServerConnectionLog }
  | { type: "bounce"; log: DBBounceLog };

interface LogDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  logData: LogType | null;
}

/* ── Shared building blocks ── */

function DetailField({
  label,
  value,
  mono,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
        {label}
      </p>
      <p
        className={`mt-1 text-sm text-foreground ${
          mono ? "font-mono text-xs" : ""
        }`}
      >
        {value || "—"}
      </p>
    </div>
  );
}

function MetadataBlock({ metadata }: { metadata: unknown }) {
  if (
    !metadata ||
    typeof metadata !== "object" ||
    Object.keys(metadata as object).length === 0
  ) {
    return null;
  }

  const formatted = JSON.stringify(metadata, null, 2);

  const copyMetadata = async () => {
    await navigator.clipboard.writeText(formatted);
    toast.success("Metadata copied to clipboard");
  };

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
          Metadata
        </p>
        <button
          type="button"
          onClick={copyMetadata}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Copy className="h-3 w-3" />
          Copy
        </button>
      </div>
      <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-foreground/80">
        {formatted}
      </pre>
    </div>
  );
}

function ErrorBlock({
  message,
  suggestions,
}: {
  message: string;
  suggestions?: string[];
}) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-4">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-widest text-red-600">
            Error
          </p>
          <p className="mt-1 text-sm text-red-800">{message}</p>
        </div>
      </div>
      {suggestions && suggestions.length > 0 && (
        <div className="mt-3 border-t border-red-200 pt-3">
          <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            Suggested Actions
          </p>
          <ul className="mt-1.5 space-y-1">
            {suggestions.map((s, i) => (
              <li
                key={i}
                className="flex items-baseline gap-2 text-sm text-red-700/80"
              >
                <span className="text-red-400">&#x2022;</span>
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function WarningBlock({
  label,
  message,
}: {
  label: string;
  message: string;
}) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <p className="text-[10px] font-medium uppercase tracking-widest text-amber-700">
        {label}
      </p>
      <p className="mt-1 text-sm text-amber-800">{message}</p>
    </div>
  );
}

function SectionDivider() {
  return <div className="border-t border-border/60" />;
}

/* ── Log type renderers ── */

function GeneralLogContent({ log }: { log: DBLog }) {
  return (
    <div className="space-y-4">
      {/* Badges */}
      <div className="flex items-center gap-2">
        <LogTypeBadge type={log.category} />
        <LogLevelBadge level={log.level} />
      </div>

      {/* Message */}
      <div>
        <p className="mb-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
          Message
        </p>
        <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm leading-relaxed text-foreground">
          {log.message}
        </div>
      </div>

      {/* Timestamp / Category row */}
      <div className="grid grid-cols-2 gap-4">
        <DetailField
          label="Timestamp"
          value={format(new Date(log.createdAt), "PPpp")}
        />
        <DetailField label="Category" value={<span className="capitalize">{log.category}</span>} />
      </div>

      <SectionDivider />
      <MetadataBlock metadata={log.metadata} />
    </div>
  );
}

function EmailLogContent({ log }: { log: DBEmailSendLog }) {
  return (
    <div className="space-y-4">
      {/* Badges */}
      <div className="flex items-center gap-2">
        <SendStatusBadge status={log.status} />
        {log.provider && (
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            via {log.provider}
          </span>
        )}
      </div>

      {/* To / Sent row */}
      <div className="grid grid-cols-2 gap-4">
        <DetailField label="To" value={log.toEmail} mono />
        <DetailField
          label="Sent At"
          value={
            log.sentAt ? format(new Date(log.sentAt), "PPpp") : undefined
          }
        />
      </div>

      {log.subject && <DetailField label="Subject" value={log.subject} />}

      {log.messageId && (
        <DetailField label="Message ID" value={log.messageId} mono />
      )}

      {log.status === "failed" && log.errorMessage && (
        <>
          <SectionDivider />
          <ErrorBlock
            message={log.errorMessage}
            suggestions={[
              "Check inbox SMTP credentials in Settings",
              "Verify server allows less secure app access",
              "Test connection from Servers page",
            ]}
          />
        </>
      )}

      <SectionDivider />
      <MetadataBlock metadata={log.metadata} />
    </div>
  );
}

function ServerLogContent({ log }: { log: DBServerConnectionLog }) {
  return (
    <div className="space-y-4">
      {/* Badges */}
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${
            log.status === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {log.status === "success" ? "Success" : "Failed"}
        </span>
        <span className="rounded-md bg-muted px-2 py-0.5 text-xs uppercase text-muted-foreground">
          {log.connectionType}
        </span>
      </div>

      {/* Server ID / Timestamp */}
      <div className="grid grid-cols-2 gap-4">
        <DetailField label="Server ID" value={log.serverId} mono />
        <DetailField
          label="Timestamp"
          value={format(new Date(log.createdAt), "PPpp")}
        />
      </div>

      {log.responseTime && (
        <DetailField label="Response Time" value={`${log.responseTime}ms`} />
      )}

      {log.errorMessage && (
        <>
          <SectionDivider />
          <ErrorBlock message={log.errorMessage} />
        </>
      )}

      <SectionDivider />
      <MetadataBlock metadata={log.metadata} />
    </div>
  );
}

function BounceLogContent({ log }: { log: DBBounceLog }) {
  return (
    <div className="space-y-4">
      {/* Badge */}
      <div className="flex items-center gap-2">
        <BounceTypeBadge type={log.bounceType} />
      </div>

      {/* Recipient / Timestamp */}
      <div className="grid grid-cols-2 gap-4">
        <DetailField label="Recipient" value={log.recipientEmail} mono />
        <DetailField
          label="Timestamp"
          value={format(new Date(log.createdAt), "PPpp")}
        />
      </div>

      {/* Bounce code / Inbox */}
      <div className="grid grid-cols-2 gap-4">
        {log.bounceCode && (
          <DetailField label="Bounce Code" value={log.bounceCode} mono />
        )}
        {log.inboxId && (
          <DetailField label="Inbox ID" value={log.inboxId} mono />
        )}
      </div>

      {log.bounceMessage && (
        <>
          <SectionDivider />
          <WarningBlock label="Bounce Message" message={log.bounceMessage} />
        </>
      )}

      {log.bounceType === "hard" && (
        <div className="rounded-lg border border-border bg-muted/40 p-4">
          <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
            Recommended Action
          </p>
          <p className="mt-1 text-sm text-foreground/80">
            This is a hard bounce. The email address is permanently invalid and
            should be removed from your mailing list to maintain sender
            reputation.
          </p>
        </div>
      )}

      <SectionDivider />
      <MetadataBlock metadata={log.metadata} />
    </div>
  );
}

const TITLE_MAP: Record<LogType["type"], string> = {
  general: "Log Details",
  email: "Email Log Details",
  server: "Server Connection Log",
  bounce: "Bounce Log Details",
};

/* ── Main modal ── */

export function LogDetailModal({
  isOpen,
  onClose,
  logData,
}: LogDetailModalProps) {
  if (!logData) return null;

  const title = TITLE_MAP[logData.type] || TITLE_MAP.general;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      className="max-w-lg"
    >
      <div className="max-h-[calc(80vh-8rem)] overflow-y-auto pr-1">
        {logData.type === "general" && (
          <GeneralLogContent log={logData.log} />
        )}
        {logData.type === "email" && <EmailLogContent log={logData.log} />}
        {logData.type === "server" && (
          <ServerLogContent log={logData.log} />
        )}
        {logData.type === "bounce" && (
          <BounceLogContent log={logData.log} />
        )}
      </div>
    </Modal>
  );
}

export default LogDetailModal;
