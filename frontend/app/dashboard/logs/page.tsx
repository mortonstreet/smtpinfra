"use client";

import { useState } from "react";
import { useActiveOrganization } from "@/lib/auth-client";
import { Download, Trash2 } from "lucide-react";
import {
  useLogs,
  useEmailSendLogs,
  useServerConnectionLogs,
  useBounceLogs,
  useLogStats,
  useCleanupLogs,
  useExportLogs,
  LogFilters as LogFilterType,
  EmailSendLogFilters,
  ServerConnectionLogFilters,
  BounceLogFilters,
} from "@/hooks/api/useLogs";
import {
  LogFilters,
  LogsList,
  EmailSendLogsList,
  ServerLogsList,
  BounceLogsList,
  LogDetailModal,
} from "@/components/logs";
import {
  DBLog,
  DBEmailSendLog,
  DBServerConnectionLog,
  DBBounceLog,
} from "@shared/types/src";
import { toast } from "sonner";
import { Page } from "@/components/dashboard/Page";

type TabType = "all" | "email" | "server" | "bounce";

type SelectedLog =
  | { type: "general"; log: DBLog }
  | { type: "email"; log: DBEmailSendLog }
  | { type: "server"; log: DBServerConnectionLog }
  | { type: "bounce"; log: DBBounceLog };

export default function LogsPage() {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  const [activeTab, setActiveTab] = useState<TabType>("all");
  const [filters, setFilters] = useState<
    LogFilterType | EmailSendLogFilters | ServerConnectionLogFilters | BounceLogFilters
  >({
    page: 1,
    limit: 20,
  });
  const [selectedLog, setSelectedLog] = useState<SelectedLog | null>(null);

  // Queries
  const logsQuery = useLogs(orgId, activeTab === "all" ? filters : undefined);
  const emailLogsQuery = useEmailSendLogs(
    orgId,
    activeTab === "email" ? (filters as EmailSendLogFilters) : undefined
  );
  const serverLogsQuery = useServerConnectionLogs(
    orgId,
    activeTab === "server" ? (filters as ServerConnectionLogFilters) : undefined
  );
  const bounceLogsQuery = useBounceLogs(
    orgId,
    activeTab === "bounce" ? (filters as BounceLogFilters) : undefined
  );
  const statsQuery = useLogStats(orgId);

  // Mutations
  const cleanupMutation = useCleanupLogs(orgId);
  const exportMutation = useExportLogs(orgId);

  const handleTabChange = (tab: TabType) => {
    setActiveTab(tab);
    setFilters({ page: 1, limit: 20 });
  };

  const handleFiltersChange = (newFilters: typeof filters) => {
    setFilters({ ...newFilters, page: 1, limit: 20 });
  };

  const handlePageChange = (page: number) => {
    setFilters((prev) => ({ ...prev, page }));
  };

  const handleExport = async () => {
    try {
      const blob = await exportMutation.mutateAsync({
        type: activeTab === "all" ? "all" : activeTab,
      });

      // Download the file
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `logs_${activeTab}_${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast.success("Logs exported successfully");
    } catch {
      toast.error("Failed to export logs");
    }
  };

  const handleCleanup = async () => {
    if (!confirm("Are you sure you want to delete logs older than 30 days?")) {
      return;
    }

    try {
      const result = await cleanupMutation.mutateAsync({ olderThanDays: 30 });
      toast.success(result.message);
    } catch {
      toast.error("Failed to cleanup logs");
    }
  };

  const getCurrentQuery = () => {
    switch (activeTab) {
      case "email":
        return emailLogsQuery;
      case "server":
        return serverLogsQuery;
      case "bounce":
        return bounceLogsQuery;
      default:
        return logsQuery;
    }
  };

  const currentQuery = getCurrentQuery();
  const pagination = currentQuery.data?.pagination;

  const tabs: { value: TabType; label: string }[] = [
    { value: "all", label: "All Logs" },
    { value: "email", label: "Sending" },
    { value: "bounce", label: "Bounces" },
    { value: "server", label: "Server" },
  ];

  return (
    <Page title="Logs" description="View and manage system logs">
      {/* Stats Cards */}
      {statsQuery.data?.totalLogs !== undefined && statsQuery.data?.recentActivity && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wider">
              Total Logs
            </p>
            <p className="text-2xl font-semibold mt-1">
              {statsQuery.data.totalLogs.toLocaleString()}
            </p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wider">
              Emails Sent (24h)
            </p>
            <p className="text-2xl font-semibold mt-1 text-green-600">
              {(statsQuery.data.recentActivity.emailsSent ?? 0).toLocaleString()}
            </p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wider">
              Failed (24h)
            </p>
            <p className="text-2xl font-semibold mt-1 text-destructive">
              {(statsQuery.data.recentActivity.emailsFailed ?? 0).toLocaleString()}
            </p>
          </div>
          <div className="bg-card border border-border rounded-xl p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wider">
              Bounces (24h)
            </p>
            <p className="text-2xl font-semibold mt-1 text-amber-600">
              {(statsQuery.data.recentActivity.bounces ?? 0).toLocaleString()}
            </p>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center justify-between mb-6">
        {/* Tabs */}
        <div className="flex gap-1 p-1 bg-muted/50 rounded-xl">
          {tabs.map((tab) => (
            <button
              key={tab.value}
              onClick={() => handleTabChange(tab.value)}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                activeTab === tab.value
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="flex gap-2">
          <button
            onClick={handleExport}
            disabled={exportMutation.isPending}
            className="flex items-center gap-2 px-4 py-2 bg-muted hover:bg-muted/80 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button
            onClick={handleCleanup}
            disabled={cleanupMutation.isPending}
            className="flex items-center gap-2 px-4 py-2 text-destructive hover:bg-destructive/10 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            Cleanup
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-6">
        <LogFilters
          filters={filters}
          onFiltersChange={handleFiltersChange}
          variant={activeTab === "all" ? "general" : activeTab}
        />
      </div>

      {/* List */}
      <div className="mb-6">
        {activeTab === "all" && (
          <LogsList
            logs={logsQuery.data?.data || []}
            isLoading={logsQuery.isLoading}
            onSelectLog={(log) => setSelectedLog({ type: "general", log })}
          />
        )}
        {activeTab === "email" && (
          <EmailSendLogsList
            logs={emailLogsQuery.data?.data || []}
            isLoading={emailLogsQuery.isLoading}
            onSelectLog={(log) => setSelectedLog({ type: "email", log })}
          />
        )}
        {activeTab === "server" && (
          <ServerLogsList
            logs={serverLogsQuery.data?.data || []}
            isLoading={serverLogsQuery.isLoading}
            onSelectLog={(log) => setSelectedLog({ type: "server", log })}
          />
        )}
        {activeTab === "bounce" && (
          <BounceLogsList
            logs={bounceLogsQuery.data?.data || []}
            isLoading={bounceLogsQuery.isLoading}
            onSelectLog={(log) => setSelectedLog({ type: "bounce", log })}
          />
        )}
      </div>

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total}{" "}
            total)
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => handlePageChange(pagination.page - 1)}
              disabled={!pagination.hasPrevPage}
              className="px-4 py-2 bg-muted hover:bg-muted/80 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <button
              onClick={() => handlePageChange(pagination.page + 1)}
              disabled={!pagination.hasNextPage}
              className="px-4 py-2 bg-muted hover:bg-muted/80 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      <LogDetailModal
        isOpen={!!selectedLog}
        onClose={() => setSelectedLog(null)}
        logData={selectedLog}
      />
    </Page>
  );
}
