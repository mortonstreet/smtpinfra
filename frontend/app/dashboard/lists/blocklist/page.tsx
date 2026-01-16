"use client";

import { useState } from "react";
import { Plus, Search, Trash2, Ban, Globe } from "lucide-react";
import { useBlocklist, useAddToBlocklist, useRemoveFromBlocklist } from "@/hooks/api/useLists";
import { Button } from "@/components/ui/button";
import { Input } from '@/components/ui/input';
import { Page } from "@/components/dashboard/Page";
import { Modal } from '@/components/ui/modal';
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { BlockListEntryType } from "@shared/types/src";

export default function BlockListPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<BlockListEntryType | undefined>();
  const [showAddModal, setShowAddModal] = useState(false);
  const [newEntry, setNewEntry] = useState({ type: "email" as BlockListEntryType, value: "", reason: "" });

  const { data, isLoading } = useBlocklist({
    page,
    limit: 50,
    type: typeFilter,
    search: search || undefined,
  });

  const addToBlocklist = useAddToBlocklist();
  const removeFromBlocklist = useRemoveFromBlocklist();

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!newEntry.value.trim()) {
      toast.error("Value is required");
      return;
    }

    try {
      await addToBlocklist.mutateAsync({
        type: newEntry.type,
        value: newEntry.value.trim(),
        reason: newEntry.reason.trim() || undefined,
      });
      toast.success("Added to block list");
      setNewEntry({ type: "email", value: "", reason: "" });
      setShowAddModal(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to add to block list";
      toast.error(message);
    }
  };

  const handleRemove = async (id: string, value: string) => {
    if (!confirm(`Remove "${value}" from the block list?`)) return;

    try {
      await removeFromBlocklist.mutateAsync(id);
      toast.success("Removed from block list");
    } catch {
      toast.error("Failed to remove from block list");
    }
  };

  return (
    <Page
      title="Block List"
      description="Blocked emails and domains will be excluded from all campaigns"
      actions={
        <Button onClick={() => setShowAddModal(true)}>
          <Plus className="w-4 h-4 mr-2" />
          Add Entry
        </Button>
      }
    >
      <div className="space-y-4">
        {/* Filters */}
        <div className="flex items-center gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>
          <div className="flex gap-2">
            <Button
              variant={typeFilter === undefined ? "default" : "secondary"}
              size="sm"
              onClick={() => setTypeFilter(undefined)}
            >
              All
            </Button>
            <Button
              variant={typeFilter === "email" ? "default" : "secondary"}
              size="sm"
              onClick={() => setTypeFilter("email")}
            >
              <Ban className="w-4 h-4 mr-1" />
              Emails
            </Button>
            <Button
              variant={typeFilter === "domain" ? "default" : "secondary"}
              size="sm"
              onClick={() => setTypeFilter("domain")}
            >
              <Globe className="w-4 h-4 mr-1" />
              Domains
            </Button>
          </div>
        </div>

        {/* Table */}
        <div className="border rounded-lg overflow-hidden">
          <table className="w-full">
            <thead className="bg-secondary/50">
              <tr>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Type
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Value
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Reason
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Added
                </th>
                <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    Loading...
                  </td>
                </tr>
              ) : data?.data?.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <Ban className="w-12 h-12 text-muted-foreground/50" />
                      <div>
                        <p className="font-medium">No blocked entries</p>
                        <p className="text-sm text-muted-foreground">
                          Add emails or domains to block them from campaigns
                        </p>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                data?.data?.map((entry) => (
                  <tr key={entry.id} className="hover:bg-secondary/30 transition-colors">
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium capitalize ${
                          entry.type === "email"
                            ? "bg-neutral-100 text-neutral-700"
                            : "bg-purple-100 text-purple-700"
                        }`}
                      >
                        {entry.type === "email" ? (
                          <Ban className="w-3 h-3" />
                        ) : (
                          <Globe className="w-3 h-3" />
                        )}
                        {entry.type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-sm">{entry.value}</td>
                    <td className="px-4 py-3 text-muted-foreground">{entry.reason || "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground text-sm">
                      {formatDistanceToNow(new Date(entry.createdAt), { addSuffix: true })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemove(entry.id, entry.value)}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data?.pagination && data.pagination.totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Showing {(page - 1) * 50 + 1} to{" "}
              {Math.min(page * 50, data.pagination.total)} of {data.pagination.total} entries
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= data.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Add Modal */}
      <Modal isOpen={showAddModal} onClose={() => setShowAddModal(false)} title="Add to Block List">
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Type</label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={newEntry.type === "email" ? "default" : "secondary"}
                onClick={() => setNewEntry((prev) => ({ ...prev, type: "email" }))}
              >
                <Ban className="w-4 h-4 mr-2" />
                Email
              </Button>
              <Button
                type="button"
                variant={newEntry.type === "domain" ? "default" : "secondary"}
                onClick={() => setNewEntry((prev) => ({ ...prev, type: "domain" }))}
              >
                <Globe className="w-4 h-4 mr-2" />
                Domain
              </Button>
            </div>
          </div>

          <div>
            <label htmlFor="value" className="block text-sm font-medium mb-1">
              {newEntry.type === "email" ? "Email Address" : "Domain"} *
            </label>
            <Input
              id="value"
              value={newEntry.value}
              onChange={(e) => setNewEntry((prev) => ({ ...prev, value: e.target.value }))}
              placeholder={newEntry.type === "email" ? "user@example.com" : "example.com"}
            />
          </div>

          <div>
            <label htmlFor="reason" className="block text-sm font-medium mb-1">
              Reason (optional)
            </label>
            <Input
              id="reason"
              value={newEntry.reason}
              onChange={(e) => setNewEntry((prev) => ({ ...prev, reason: e.target.value }))}
              placeholder="Why is this blocked?"
            />
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="secondary" onClick={() => setShowAddModal(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={addToBlocklist.isPending}>
              {addToBlocklist.isPending ? "Adding..." : "Add to Block List"}
            </Button>
          </div>
        </form>
      </Modal>
    </Page>
  );
}
