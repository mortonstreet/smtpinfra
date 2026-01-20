"use client";

import { useState } from "react";

export const dynamic = "force-dynamic";
import { Plus, Search, Trash2, MailX } from "lucide-react";
import { useUnsubscribes, useAddToUnsubscribes, useRemoveFromUnsubscribes } from "@/hooks/api/useLists";
import { Button } from "@/components/ui/button";
import { Input } from '@/components/ui/input';
import { Page } from "@/components/dashboard/Page";
import { Modal } from '@/components/ui/modal';
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

export default function UnsubscribesPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [newEntry, setNewEntry] = useState({ email: "", reason: "" });

  const { data, isLoading } = useUnsubscribes({
    page,
    limit: 50,
    search: search || undefined,
  });

  const addToUnsubscribes = useAddToUnsubscribes();
  const removeFromUnsubscribes = useRemoveFromUnsubscribes();

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!newEntry.email.trim()) {
      toast.error("Email is required");
      return;
    }

    try {
      await addToUnsubscribes.mutateAsync({
        email: newEntry.email.trim(),
        reason: newEntry.reason.trim() || undefined,
      });
      toast.success("Added to unsubscribe list");
      setNewEntry({ email: "", reason: "" });
      setShowAddModal(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to add to unsubscribe list";
      toast.error(message);
    }
  };

  const handleRemove = async (id: string, email: string) => {
    if (!confirm(`Remove "${email}" from the unsubscribe list? They will be able to receive emails again.`)) return;

    try {
      await removeFromUnsubscribes.mutateAsync(id);
      toast.success("Removed from unsubscribe list");
    } catch {
      toast.error("Failed to remove from unsubscribe list");
    }
  };

  return (
    <Page
      title="Unsubscribe List"
      description="Emails that have unsubscribed from your campaigns"
      actions={
        <Button onClick={() => setShowAddModal(true)}>
          <Plus className="w-4 h-4 mr-2" />
          Add Email
        </Button>
      }
    >
      <div className="space-y-4">
        {/* Search */}
        <div className="flex items-center gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search emails..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>
        </div>

        {/* Table */}
        <div className="border rounded-lg overflow-hidden">
          <table className="w-full">
            <thead className="bg-secondary/50">
              <tr>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Email
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Reason
                </th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Unsubscribed
                </th>
                <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                    Loading...
                  </td>
                </tr>
              ) : data?.data?.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <MailX className="w-12 h-12 text-muted-foreground/50" />
                      <div>
                        <p className="font-medium">No unsubscribes yet</p>
                        <p className="text-sm text-muted-foreground">
                          Leads who unsubscribe will appear here
                        </p>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                data?.data?.map((entry) => (
                  <tr key={entry.id} className="hover:bg-secondary/30 transition-colors">
                    <td className="px-4 py-3 font-mono text-sm">{entry.email}</td>
                    <td className="px-4 py-3 text-muted-foreground">{entry.reason || "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground text-sm">
                      {formatDistanceToNow(new Date(entry.unsubscribedAt), { addSuffix: true })}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemove(entry.id, entry.email)}
                        className="text-destructive hover:text-destructive"
                        title="Remove from unsubscribe list"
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
      <Modal isOpen={showAddModal} onClose={() => setShowAddModal(false)} title="Add to Unsubscribe List">
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium mb-1">
              Email Address *
            </label>
            <Input
              id="email"
              type="email"
              value={newEntry.email}
              onChange={(e) => setNewEntry((prev) => ({ ...prev, email: e.target.value }))}
              placeholder="user@example.com"
              autoFocus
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
              placeholder="Why did they unsubscribe?"
            />
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="secondary" onClick={() => setShowAddModal(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={addToUnsubscribes.isPending}>
              {addToUnsubscribes.isPending ? "Adding..." : "Add to Unsubscribe List"}
            </Button>
          </div>
        </form>
      </Modal>
    </Page>
  );
}
