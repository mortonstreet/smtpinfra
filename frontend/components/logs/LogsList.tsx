"use client";

import { DBLog } from "@shared/types/src";
import { LogLevelBadge } from "./LogLevelBadge";
import { LogTypeBadge } from "./LogTypeBadge";
import { ChevronRight } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface LogsListProps {
  logs: DBLog[];
  isLoading?: boolean;
  onSelectLog?: (log: DBLog) => void;
}

export function LogsList({ logs, isLoading, onSelectLog }: LogsListProps) {
  if (isLoading) {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-muted-foreground">
          Loading logs...
        </div>
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-muted-foreground">
          No logs found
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
              Category
            </th>
            <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Level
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
              <td className="px-4 py-3">
                <LogTypeBadge type={log.category} />
              </td>
              <td className="px-4 py-3">
                <LogLevelBadge level={log.level} />
              </td>
              <td className="px-4 py-3 text-sm text-foreground max-w-md truncate">
                {log.message}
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

export default LogsList;
