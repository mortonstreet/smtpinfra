"use client";

import { DBServerConnectionLog } from "@shared/types/src";
import { ChevronRight, Server, CheckCircle, XCircle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface ServerLogsListProps {
  logs: DBServerConnectionLog[];
  isLoading?: boolean;
  onSelectLog?: (log: DBServerConnectionLog) => void;
}

export function ServerLogsList({
  logs,
  isLoading,
  onSelectLog,
}: ServerLogsListProps) {
  if (isLoading) {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-muted-foreground">
          Loading server logs...
        </div>
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-muted-foreground">
          <Server className="h-8 w-8 mx-auto mb-2 opacity-50" />
          <p>No server connection logs found</p>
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
              Server
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Type
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Status
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Response Time
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Error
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
                {log.serverId || "Unknown"}
              </td>
              <td className="px-4 py-3 text-sm text-muted-foreground uppercase">
                {log.connectionType}
              </td>
              <td className="px-4 py-3">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${
                    log.status === "success"
                      ? "bg-green-500/10 text-green-600 border-green-500/20"
                      : "bg-destructive/10 text-destructive border-destructive/20"
                  }`}
                >
                  {log.status === "success" ? (
                    <CheckCircle className="h-3 w-3" />
                  ) : (
                    <XCircle className="h-3 w-3" />
                  )}
                  {log.status}
                </span>
              </td>
              <td className="px-4 py-3 text-sm text-muted-foreground">
                {log.responseTime ? `${log.responseTime}ms` : "-"}
              </td>
              <td className="px-4 py-3 text-sm text-destructive max-w-xs truncate">
                {log.errorMessage || "-"}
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

export default ServerLogsList;
