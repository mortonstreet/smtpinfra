"use client";

import { DBEmailSendLog } from "@shared/types/src";
import { SendStatusBadge } from "./SendStatusBadge";
import { ChevronRight, Mail } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface EmailSendLogsListProps {
  logs: DBEmailSendLog[];
  isLoading?: boolean;
  onSelectLog?: (log: DBEmailSendLog) => void;
}

export function EmailSendLogsList({
  logs,
  isLoading,
  onSelectLog,
}: EmailSendLogsListProps) {
  if (isLoading) {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-muted-foreground">
          Loading email logs...
        </div>
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-muted-foreground">
          <Mail className="h-8 w-8 mx-auto mb-2 opacity-50" />
          <p>No email logs found</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <table className="w-full">
        <thead>
          <tr className="border-b border-border bg-muted/50">
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Time
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              To
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Subject
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Status
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Provider
            </th>
            <th className="px-4 py-3"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {logs.map((log) => (
            <tr
              key={log.id}
              className="hover:bg-muted/30 transition-colors cursor-pointer"
              onClick={() => onSelectLog?.(log)}
            >
              <td className="px-4 py-3 text-sm text-muted-foreground whitespace-nowrap">
                {formatDistanceToNow(new Date(log.createdAt), {
                  addSuffix: true,
                })}
              </td>
              <td className="px-4 py-3 text-sm text-foreground">
                {log.toEmail}
              </td>
              <td className="px-4 py-3 text-sm text-foreground max-w-xs truncate">
                {log.subject || "-"}
              </td>
              <td className="px-4 py-3">
                <SendStatusBadge status={log.status} />
              </td>
              <td className="px-4 py-3 text-sm text-muted-foreground">
                {log.provider || "-"}
              </td>
              <td className="px-4 py-3">
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default EmailSendLogsList;
