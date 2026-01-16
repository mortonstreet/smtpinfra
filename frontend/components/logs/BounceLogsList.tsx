"use client";

import { DBBounceLog } from "@shared/types/src";
import { BounceTypeBadge } from "./BounceTypeBadge";
import { ChevronRight, AlertTriangle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface BounceLogsListProps {
  logs: DBBounceLog[];
  isLoading?: boolean;
  onSelectLog?: (log: DBBounceLog) => void;
}

export function BounceLogsList({
  logs,
  isLoading,
  onSelectLog,
}: BounceLogsListProps) {
  if (isLoading) {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-muted-foreground">
          Loading bounce logs...
        </div>
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-muted-foreground">
          <AlertTriangle className="h-8 w-8 mx-auto mb-2 opacity-50" />
          <p>No bounce logs found</p>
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
              Recipient
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Type
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Code
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Message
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
                {log.recipientEmail}
              </td>
              <td className="px-4 py-3">
                <BounceTypeBadge type={log.bounceType} />
              </td>
              <td className="px-4 py-3 text-sm text-muted-foreground font-mono">
                {log.bounceCode || "-"}
              </td>
              <td className="px-4 py-3 text-sm text-foreground max-w-xs truncate">
                {log.bounceMessage || "-"}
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

export default BounceLogsList;
