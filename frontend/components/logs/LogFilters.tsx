"use client";

import { Search, X } from "lucide-react";

export interface LogFilterValues {
  level?: string;
  category?: string;
  status?: string;
  bounceType?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
}

interface LogFiltersProps {
  filters: LogFilterValues;
  onFiltersChange: (filters: LogFilterValues) => void;
  variant?: "general" | "email" | "server" | "bounce";
}

const LEVEL_OPTIONS = [
  { value: "", label: "All Levels" },
  { value: "info", label: "Info" },
  { value: "warning", label: "Warning" },
  { value: "error", label: "Error" },
];

const CATEGORY_OPTIONS = [
  { value: "", label: "All Categories" },
  { value: "email", label: "Email" },
  { value: "server", label: "Server" },
  { value: "dns", label: "DNS" },
  { value: "warmup", label: "Warmup" },
  { value: "campaign", label: "Campaign" },
  { value: "system", label: "System" },
];

const STATUS_OPTIONS = [
  { value: "", label: "All Statuses" },
  { value: "sent", label: "Sent" },
  { value: "delivered", label: "Delivered" },
  { value: "failed", label: "Failed" },
  { value: "bounced", label: "Bounced" },
];

const BOUNCE_TYPE_OPTIONS = [
  { value: "", label: "All Types" },
  { value: "hard", label: "Hard Bounce" },
  { value: "soft", label: "Soft Bounce" },
];

const DATE_RANGE_OPTIONS = [
  { value: "", label: "All Time" },
  { value: "1", label: "Last 24 hours" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];

export function LogFilters({
  filters,
  onFiltersChange,
  variant = "general",
}: LogFiltersProps) {
  const handleChange = (key: keyof LogFilterValues, value: string) => {
    onFiltersChange({ ...filters, [key]: value || undefined });
  };

  const handleDateRangeChange = (days: string) => {
    if (!days) {
      onFiltersChange({ ...filters, startDate: undefined, endDate: undefined });
      return;
    }

    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - parseInt(days));

    onFiltersChange({
      ...filters,
      startDate: start.toISOString().split("T")[0],
      endDate: end.toISOString().split("T")[0],
    });
  };

  const clearFilters = () => {
    onFiltersChange({});
  };

  const hasActiveFilters = Object.values(filters).some(
    (v) => v !== undefined && v !== ""
  );

  return (
    <div className="bg-card border border-border rounded-xl p-4 space-y-4">
      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <input
          type="text"
          placeholder="Search logs..."
          value={filters.search || ""}
          onChange={(e) => handleChange("search", e.target.value)}
          className="w-full pl-10 pr-4 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
        />
      </div>

      {/* Filter Row */}
      <div className="flex flex-wrap gap-3">
        {/* Level Filter (for general logs) */}
        {variant === "general" && (
          <select
            value={filters.level || ""}
            onChange={(e) => handleChange("level", e.target.value)}
            className="px-3 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
          >
            {LEVEL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Category Filter (for general logs) */}
        {variant === "general" && (
          <select
            value={filters.category || ""}
            onChange={(e) => handleChange("category", e.target.value)}
            className="px-3 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Status Filter (for email logs) */}
        {variant === "email" && (
          <select
            value={filters.status || ""}
            onChange={(e) => handleChange("status", e.target.value)}
            className="px-3 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Bounce Type Filter (for bounce logs) */}
        {variant === "bounce" && (
          <select
            value={filters.bounceType || ""}
            onChange={(e) => handleChange("bounceType", e.target.value)}
            className="px-3 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
          >
            {BOUNCE_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {/* Date Range */}
        <select
          value={
            filters.startDate
              ? Math.ceil(
                  (new Date().getTime() -
                    new Date(filters.startDate).getTime()) /
                    (1000 * 60 * 60 * 24)
                ).toString()
              : ""
          }
          onChange={(e) => handleDateRangeChange(e.target.value)}
          className="px-3 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
        >
          {DATE_RANGE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {/* Clear Filters */}
        {hasActiveFilters && (
          <button
            onClick={clearFilters}
            className="flex items-center gap-1 px-3 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

export default LogFilters;
