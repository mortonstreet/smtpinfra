"use client";

import { DBServerConnectionLog } from "@shared/types/src";
import { ChevronRight, Server, CheckCircle, XCircle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface ServerLogsListProps {
  logs: DBServerConnectionLog[];
  isLoading?: boolean;
  serverLabels?: Record<string, string>;
  onSelectLog?: (log: DBServerConnectionLog) => void;
}

export function ServerLogsList({
  logs,
  isLoading,
  serverLabels,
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
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[760px] table-fixed">
        <thead>
          <tr className="border-b border-border bg-muted/50">
            <th className="w-36 px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Time
            </th>
            <th className="w-44 px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Server
            </th>
            <th className="w-32 px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Type
            </th>
            <th className="w-32 px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Status
            </th>
            <th className="w-32 px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Response Time
            </th>
            <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Error
            </th>
            <th className="w-12 px-4 py-3"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {logs.map((log) => {
            const serverLabel =
              (log.serverId && serverLabels?.[log.serverId]) ||
              log.serverId ||
              "Unknown";

            return (
              <tr
                key={log.id}
                className="cursor-pointer transition-colors hover:bg-muted/30"
                onClick={() => onSelectLog?.(log)}
              >
                <td className="whitespace-nowrap px-4 py-3 text-sm text-muted-foreground">
                  {formatDistanceToNow(new Date(log.createdAt), {
                    addSuffix: true,
                  })}
                </td>
                <td className="px-4 py-3 text-sm text-foreground">
                  <span className="block truncate" title={serverLabel}>
                    {serverLabel}
                  </span>
                </td>
                <td className="px-4 py-3 text-sm uppercase text-muted-foreground">
                  {log.connectionType}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${
                      log.status === "success"
                        ? "border-green-500/20 bg-green-500/10 text-green-600"
                        : "border-destructive/20 bg-destructive/10 text-destructive"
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
                <td className="px-4 py-3 text-sm text-destructive">
                  <span className="block truncate" title={log.errorMessage || "-"}>
                    {log.errorMessage || "-"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default ServerLogsList;
