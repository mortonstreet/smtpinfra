"use client";

import { X } from "lucide-react";
import { format } from "date-fns";
import { LogLevelBadge } from "./LogLevelBadge";
import { LogTypeBadge } from "./LogTypeBadge";
import { SendStatusBadge } from "./SendStatusBadge";
import { BounceTypeBadge } from "./BounceTypeBadge";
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

export function LogDetailModal({
  isOpen,
  onClose,
  logData,
}: LogDetailModalProps) {
  if (!isOpen || !logData) return null;

  const renderGeneralLog = (log: DBLog) => (
    <>
      <div className="flex items-center gap-4 mb-4">
        <LogTypeBadge type={log.category} />
        <LogLevelBadge level={log.level} />
      </div>

      <div className="space-y-4">
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Message
          </label>
          <div className="mt-1 p-3 bg-muted/50 rounded-lg text-sm">
            {log.message}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Timestamp
            </label>
            <p className="mt-1 text-sm">
              {format(new Date(log.createdAt), "PPpp")}
            </p>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Category
            </label>
            <p className="mt-1 text-sm capitalize">{log.category}</p>
          </div>
        </div>

        {log.metadata && Object.keys(log.metadata as object).length > 0 ? (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Metadata
            </label>
            <pre className="mt-1 p-3 bg-muted/50 rounded-lg text-xs overflow-auto max-h-48">
              {JSON.stringify(log.metadata, null, 2)}
            </pre>
          </div>
        ) : null}
      </div>
    </>
  );

  const renderEmailLog = (log: DBEmailSendLog) => (
    <>
      <div className="flex items-center gap-4 mb-4">
        <SendStatusBadge status={log.status} />
        {log.provider && (
          <span className="text-xs text-muted-foreground">
            via {log.provider}
          </span>
        )}
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              To
            </label>
            <p className="mt-1 text-sm">{log.toEmail}</p>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Sent At
            </label>
            <p className="mt-1 text-sm">
              {log.sentAt ? format(new Date(log.sentAt), "PPpp") : "-"}
            </p>
          </div>
        </div>

        {log.subject && (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Subject
            </label>
            <p className="mt-1 text-sm">{log.subject}</p>
          </div>
        )}

        {log.messageId && (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Message ID
            </label>
            <p className="mt-1 text-sm font-mono text-xs">{log.messageId}</p>
          </div>
        )}

        {log.status === "failed" && log.errorMessage && (
          <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-lg">
            <label className="text-xs font-medium text-destructive uppercase tracking-wider">
              Error
            </label>
            <p className="mt-1 text-sm text-destructive">{log.errorMessage}</p>

            <div className="mt-4 pt-4 border-t border-destructive/20">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Suggested Actions
              </label>
              <ul className="mt-2 text-sm text-muted-foreground space-y-1">
                <li>Check inbox SMTP credentials in Settings</li>
                <li>Verify server allows less secure app access</li>
                <li>Test connection from Servers page</li>
              </ul>
            </div>
          </div>
        )}

        {log.metadata && Object.keys(log.metadata as object).length > 0 ? (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Metadata
            </label>
            <pre className="mt-1 p-3 bg-muted/50 rounded-lg text-xs overflow-auto max-h-48">
              {JSON.stringify(log.metadata, null, 2)}
            </pre>
          </div>
        ) : null}
      </div>
    </>
  );

  const renderServerLog = (log: DBServerConnectionLog) => (
    <>
      <div className="flex items-center gap-4 mb-4">
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
            log.status === "success"
              ? "bg-green-500/10 text-green-600 border-green-500/20"
              : "bg-destructive/10 text-destructive border-destructive/20"
          }`}
        >
          {log.status === "success" ? "Success" : "Failed"}
        </span>
        <span className="text-xs text-muted-foreground uppercase">
          {log.connectionType}
        </span>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Server ID
            </label>
            <p className="mt-1 text-sm font-mono">{log.serverId || "-"}</p>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Timestamp
            </label>
            <p className="mt-1 text-sm">
              {format(new Date(log.createdAt), "PPpp")}
            </p>
          </div>
        </div>

        {log.responseTime && (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Response Time
            </label>
            <p className="mt-1 text-sm">{log.responseTime}ms</p>
          </div>
        )}

        {log.errorMessage && (
          <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-lg">
            <label className="text-xs font-medium text-destructive uppercase tracking-wider">
              Error
            </label>
            <p className="mt-1 text-sm text-destructive">{log.errorMessage}</p>
          </div>
        )}

        {log.metadata && Object.keys(log.metadata as object).length > 0 ? (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Metadata
            </label>
            <pre className="mt-1 p-3 bg-muted/50 rounded-lg text-xs overflow-auto max-h-48">
              {JSON.stringify(log.metadata, null, 2)}
            </pre>
          </div>
        ) : null}
      </div>
    </>
  );

  const renderBounceLog = (log: DBBounceLog) => (
    <>
      <div className="flex items-center gap-4 mb-4">
        <BounceTypeBadge type={log.bounceType} />
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Recipient
            </label>
            <p className="mt-1 text-sm">{log.recipientEmail}</p>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Timestamp
            </label>
            <p className="mt-1 text-sm">
              {format(new Date(log.createdAt), "PPpp")}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          {log.bounceCode && (
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Bounce Code
              </label>
              <p className="mt-1 text-sm font-mono">{log.bounceCode}</p>
            </div>
          )}
          {log.inboxId && (
            <div>
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Inbox ID
              </label>
              <p className="mt-1 text-sm font-mono">{log.inboxId}</p>
            </div>
          )}
        </div>

        {log.bounceMessage && (
          <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-lg">
            <label className="text-xs font-medium text-amber-600 uppercase tracking-wider">
              Bounce Message
            </label>
            <p className="mt-1 text-sm">{log.bounceMessage}</p>
          </div>
        )}

        {log.bounceType === "hard" && (
          <div className="p-4 bg-muted/50 rounded-lg">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Recommended Action
            </label>
            <p className="mt-1 text-sm text-muted-foreground">
              This is a hard bounce. The email address is permanently invalid
              and should be removed from your mailing list to maintain sender
              reputation.
            </p>
          </div>
        )}

        {log.metadata && Object.keys(log.metadata as object).length > 0 ? (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Metadata
            </label>
            <pre className="mt-1 p-3 bg-muted/50 rounded-lg text-xs overflow-auto max-h-48">
              {JSON.stringify(log.metadata, null, 2)}
            </pre>
          </div>
        ) : null}
      </div>
    </>
  );

  const getTitle = () => {
    switch (logData.type) {
      case "email":
        return "Email Log Details";
      case "server":
        return "Server Connection Log";
      case "bounce":
        return "Bounce Log Details";
      default:
        return "Log Details";
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="relative bg-card border border-border rounded-2xl shadow-xl w-full max-w-lg max-h-[80vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="text-lg font-semibold">{getTitle()}</h2>
          <button
            onClick={onClose}
            className="p-1 hover:bg-muted rounded-lg transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[calc(80vh-8rem)]">
          {logData.type === "general" && renderGeneralLog(logData.log)}
          {logData.type === "email" && renderEmailLog(logData.log)}
          {logData.type === "server" && renderServerLog(logData.log)}
          {logData.type === "bounce" && renderBounceLog(logData.log)}
        </div>

        {/* Footer */}
        <div className="flex justify-end px-6 py-4 border-t border-border">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-muted hover:bg-muted/80 rounded-lg text-sm font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default LogDetailModal;
