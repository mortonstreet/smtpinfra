"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  Upload,
  Search,
  Trash2,
  Eye,
  Ban,
  Mail,
  X,
  FileSpreadsheet,
  Users,
  Pencil,
  MoreHorizontal,
  Download,
  Loader2,
  FolderInput,
  Tag,
} from "lucide-react";
import {
  useList,
  useListStats,
  useLeads,
  useDeleteLead,
  useBulkLeadAction,
  useBlockLead,
  useUnsubscribeLead,
  useExportLeads,
  useLists,
} from "@/hooks/api/useLists";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreateLeadModal } from "@/components/lists/CreateLeadModal";
import { LeadDetailModal } from "@/components/lists/LeadDetailModal";
import { CsvImportModal } from "@/components/lists/CsvImportModal";
import { EditListModal } from "@/components/lists/EditListModal";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { LeadStatus, LeadResponse } from "@shared/types/src";
import { cn } from "@/lib/utils";

const STATUS_COLORS: Record<LeadStatus, { bg: string; text: string; border: string }> = {
  new: { bg: "bg-neutral-500/10", text: "text-neutral-600", border: "border-neutral-500/20" },
  contacted: { bg: "bg-yellow-500/10", text: "text-yellow-600", border: "border-yellow-500/20" },
  opened: { bg: "bg-green-500/10", text: "text-green-600", border: "border-green-500/20" },
  clicked: { bg: "bg-purple-500/10", text: "text-purple-600", border: "border-purple-500/20" },
  replied: { bg: "bg-emerald-500/10", text: "text-emerald-600", border: "border-emerald-500/20" },
  bounced: { bg: "bg-red-500/10", text: "text-red-600", border: "border-red-500/20" },
  unsubscribed: { bg: "bg-gray-500/10", text: "text-gray-600", border: "border-gray-500/20" },
  blocked: { bg: "bg-red-500/10", text: "text-red-600", border: "border-red-500/20" },
};

export default function ListDetailPage() {
  const params = useParams();
  const router = useRouter();
  const listId = params.listId as string;

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [selectedStatus, setSelectedStatus] = useState<LeadStatus[]>([]);
  const [selectedLeads, setSelectedLeads] = useState<Set<string>>(new Set());
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [showBulkMoveModal, setShowBulkMoveModal] = useState(false);
  const [showBulkTagModal, setShowBulkTagModal] = useState(false);
  const [moveTargetListId, setMoveTargetListId] = useState("");
  const [bulkTagInput, setBulkTagInput] = useState("");

  const { data: list, isLoading: isLoadingList } = useList(listId);
  const { data: stats } = useListStats(listId);
  const { data: leadsData, isLoading: isLoadingLeads } = useLeads({
    listId,
    page,
    limit: 50,
    search: search || undefined,
    status: selectedStatus.length > 0 ? selectedStatus : undefined,
  });

  const deleteLead = useDeleteLead();
  const bulkAction = useBulkLeadAction();
  const blockLead = useBlockLead();
  const unsubscribeLead = useUnsubscribeLead();
  const exportLeads = useExportLeads();
  const { data: allListsData } = useLists({ page: 1, limit: 200 });

  const handleSelectAll = () => {
    if (selectedLeads.size === leadsData?.data?.length) {
      setSelectedLeads(new Set());
    } else {
      setSelectedLeads(new Set(leadsData?.data?.map((l) => l.id) || []));
    }
  };

  const handleSelectLead = (leadId: string) => {
    const newSelected = new Set(selectedLeads);
    if (newSelected.has(leadId)) {
      newSelected.delete(leadId);
    } else {
      newSelected.add(leadId);
    }
    setSelectedLeads(newSelected);
  };

  const handleBulkDelete = async () => {
    if (!confirm(`Delete ${selectedLeads.size} selected leads?`)) return;

    try {
      await bulkAction.mutateAsync({
        ids: Array.from(selectedLeads),
        action: "delete",
      });
      setSelectedLeads(new Set());
      toast.success("Leads deleted successfully");
    } catch {
      toast.error("Failed to delete leads");
    }
  };

  const handleBulkMove = async () => {
    if (!moveTargetListId) {
      toast.error("Select a destination list");
      return;
    }
    try {
      await bulkAction.mutateAsync({
        ids: Array.from(selectedLeads),
        action: "move",
        targetListId: moveTargetListId,
      });
      setSelectedLeads(new Set());
      setShowBulkMoveModal(false);
      setMoveTargetListId("");
      toast.success("Leads moved successfully");
    } catch {
      toast.error("Failed to move leads");
    }
  };

  const handleBulkTag = async () => {
    const tags = bulkTagInput.split(",").map(t => t.trim()).filter(Boolean);
    if (tags.length === 0) {
      toast.error("Enter at least one tag");
      return;
    }
    try {
      await bulkAction.mutateAsync({
        ids: Array.from(selectedLeads),
        action: "tag",
        tags,
      });
      setSelectedLeads(new Set());
      setShowBulkTagModal(false);
      setBulkTagInput("");
      toast.success("Tags added successfully");
    } catch {
      toast.error("Failed to add tags");
    }
  };

  const handleExportCsv = async () => {
    try {
      await exportLeads.mutateAsync({
        listId,
        fileName: `${list?.name ?? "leads"}.csv`,
      });
      toast.success("Export downloaded");
    } catch {
      toast.error("Failed to export leads");
    }
  };

  const handleDeleteLead = async (leadId: string) => {
    if (!confirm("Delete this lead?")) return;

    try {
      await deleteLead.mutateAsync(leadId);
      toast.success("Lead deleted");
    } catch {
      toast.error("Failed to delete lead");
    }
  };

  const handleBlockLead = async (lead: LeadResponse) => {
    if (!confirm(`Block ${lead.email}?`)) return;

    try {
      await blockLead.mutateAsync({ leadId: lead.id });
      toast.success("Lead blocked");
    } catch {
      toast.error("Failed to block lead");
    }
  };

  const handleUnsubscribeLead = async (lead: LeadResponse) => {
    if (!confirm(`Unsubscribe ${lead.email}?`)) return;

    try {
      await unsubscribeLead.mutateAsync({ leadId: lead.id });
      toast.success("Lead unsubscribed");
    } catch {
      toast.error("Failed to unsubscribe lead");
    }
  };

  if (isLoadingList) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!list) {
    return (
      <div className="text-center py-12">
        <h2 className="text-lg font-medium">List not found</h2>
        <p className="text-muted-foreground mb-4">This list doesn&apos;t exist or was deleted.</p>
        <Link href="/dashboard/lists">
          <Button variant="link">Go back to lists</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-start gap-4">
          <Link href="/dashboard/lists">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>

          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
              <FileSpreadsheet className="w-6 h-6 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">{list.name}</h1>
              {list.description && (
                <p className="text-muted-foreground mt-1">{list.description}</p>
              )}
              <div className="flex items-center gap-4 mt-2 text-sm text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Users className="w-4 h-4" />
                  {stats?.stats.total?.toLocaleString() || list.leadCount?.toLocaleString() || 0} leads
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowImportModal(true)}
          >
            <Upload className="w-4 h-4 mr-2" />
            Import CSV
          </Button>
          <Button
            size="sm"
            onClick={() => setShowCreateModal(true)}
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Lead
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setShowEditModal(true)}>
                <Pencil className="w-4 h-4 mr-2" />
                Edit List
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleExportCsv} disabled={exportLeads.isPending}>
                <Download className="w-4 h-4 mr-2" />
                {exportLeads.isPending ? "Exporting..." : "Export CSV"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
        <div className="p-4 border rounded-xl bg-card">
          <p className="text-2xl font-bold">{stats?.stats.total || 0}</p>
          <p className="text-sm text-muted-foreground">Total</p>
        </div>
        {Object.entries(stats?.stats.byStatus || {}).map(([status, count]) => (
          <div key={status} className="p-4 border rounded-xl bg-card">
            <p className="text-2xl font-bold">{count}</p>
            <p className="text-sm text-muted-foreground capitalize">{status}</p>
          </div>
        ))}
      </div>

      {/* Filters & Search */}
      <div className="flex items-center gap-4 flex-wrap">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search leads..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9"
          />
        </div>

        <div className="flex gap-2 flex-wrap">
          {(["new", "contacted", "opened", "clicked", "replied", "bounced"] as LeadStatus[]).map(
            (status) => (
              <button
                key={status}
                onClick={() => {
                  setSelectedStatus((prev) =>
                    prev.includes(status)
                      ? prev.filter((s) => s !== status)
                      : [...prev, status]
                  );
                }}
                className={cn(
                  "px-3 py-1.5 text-xs font-medium rounded-md border transition-colors capitalize",
                  selectedStatus.includes(status)
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground border-border hover:bg-muted"
                )}
              >
                {status}
              </button>
            )
          )}
          {selectedStatus.length > 0 && (
            <button
              onClick={() => setSelectedStatus([])}
              className="px-2 py-1.5 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Bulk Actions */}
      {selectedLeads.size > 0 && (
        <div className="flex items-center gap-4 p-4 bg-muted/50 rounded-xl border">
          <span className="text-sm font-medium">
            {selectedLeads.size} leads selected
          </span>
          <Button variant="destructive" size="sm" onClick={handleBulkDelete}>
            <Trash2 className="w-4 h-4 mr-2" />
            Delete Selected
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowBulkMoveModal(true)}>
            <FolderInput className="w-4 h-4 mr-2" />
            Move to List
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowBulkTagModal(true)}>
            <Tag className="w-4 h-4 mr-2" />
            Add Tags
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelectedLeads(new Set())}
          >
            Clear Selection
          </Button>
        </div>
      )}

      {/* Leads Table */}
      <div className="border rounded-xl bg-card overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b bg-muted/30">
              <th className="text-left px-4 py-3 w-12">
                <input
                  type="checkbox"
                  checked={
                    (leadsData?.data?.length ?? 0) > 0 &&
                    selectedLeads.size === (leadsData?.data?.length ?? 0)
                  }
                  onChange={handleSelectAll}
                  className="rounded border-border"
                />
              </th>
              <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">
                Email
              </th>
              <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">
                Name
              </th>
              <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">
                Company
              </th>
              <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">
                Status
              </th>
              <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">
                Tags
              </th>
              <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">
                Added
              </th>
              <th className="w-[50px]"></th>
            </tr>
          </thead>
          <tbody>
            {isLoadingLeads ? (
              <tr>
                <td colSpan={8} className="p-8 text-center text-muted-foreground">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                  Loading...
                </td>
              </tr>
            ) : leadsData?.data?.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-12 text-center">
                  <div className="flex flex-col items-center gap-3">
                    <Mail className="w-12 h-12 text-muted-foreground/50" />
                    <div>
                      <p className="font-medium">No leads yet</p>
                      <p className="text-sm text-muted-foreground">
                        Add leads manually or import from CSV
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => setShowCreateModal(true)}>
                        <Plus className="w-4 h-4 mr-2" />
                        Add Lead
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setShowImportModal(true)}>
                        <Upload className="w-4 h-4 mr-2" />
                        Import CSV
                      </Button>
                    </div>
                  </div>
                </td>
              </tr>
            ) : (
              leadsData?.data?.map((lead) => (
                <tr
                  key={lead.id}
                  className="border-b last:border-b-0 hover:bg-muted/30 transition-colors group"
                >
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedLeads.has(lead.id)}
                      onChange={() => handleSelectLead(lead.id)}
                      className="rounded border-border"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => setSelectedLeadId(lead.id)}
                      className="font-medium hover:text-primary transition-colors"
                    >
                      {lead.email}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-sm">
                    {lead.firstName || lead.lastName
                      ? `${lead.firstName || ""} ${lead.lastName || ""}`.trim()
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-sm text-muted-foreground">
                    {lead.company || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-xs capitalize",
                        STATUS_COLORS[lead.status as LeadStatus]?.bg,
                        STATUS_COLORS[lead.status as LeadStatus]?.text,
                        STATUS_COLORS[lead.status as LeadStatus]?.border
                      )}
                    >
                      {lead.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    {lead.tags && lead.tags.length > 0 ? (
                      <div className="flex gap-1 flex-wrap">
                        {lead.tags.slice(0, 2).map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 bg-muted rounded-full text-xs"
                          >
                            {tag}
                          </span>
                        ))}
                        {lead.tags.length > 2 && (
                          <span className="px-2 py-0.5 bg-muted rounded-full text-xs">
                            +{lead.tags.length - 2}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-muted-foreground">
                    {formatDistanceToNow(new Date(lead.createdAt), { addSuffix: true })}
                  </td>
                  <td className="px-4 py-3">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button className="w-8 h-8 flex items-center justify-center rounded border border-border bg-background hover:bg-muted transition-colors">
                          <MoreHorizontal className="w-4 h-4 text-muted-foreground" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => setSelectedLeadId(lead.id)}>
                          <Eye className="w-4 h-4 mr-2" />
                          View Details
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => handleUnsubscribeLead(lead)}>
                          <Mail className="w-4 h-4 mr-2" />
                          Unsubscribe
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleBlockLead(lead)}>
                          <Ban className="w-4 h-4 mr-2" />
                          Block
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => handleDeleteLead(lead.id)}
                        >
                          <Trash2 className="w-4 h-4 mr-2" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {leadsData?.pagination && leadsData.pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Showing {(page - 1) * 50 + 1} to{" "}
            {Math.min(page * 50, leadsData.pagination.total)} of{" "}
            {leadsData.pagination.total} leads
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= leadsData.pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      <CreateLeadModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        listId={listId}
      />

      <CsvImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        listId={listId}
      />

      <EditListModal
        isOpen={showEditModal}
        onClose={() => setShowEditModal(false)}
        list={list}
      />

      {selectedLeadId && (
        <LeadDetailModal
          isOpen={!!selectedLeadId}
          onClose={() => setSelectedLeadId(null)}
          leadId={selectedLeadId}
        />
      )}

      {/* Bulk Move Modal */}
      <Dialog open={showBulkMoveModal} onOpenChange={setShowBulkMoveModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Move {selectedLeads.size} Leads</DialogTitle>
            <DialogDescription>
              Select a destination list to move the selected leads into.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Destination List</Label>
              <Select value={moveTargetListId} onValueChange={setMoveTargetListId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a list..." />
                </SelectTrigger>
                <SelectContent>
                  {allListsData?.data
                    ?.filter((l) => l.id !== listId)
                    .map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowBulkMoveModal(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleBulkMove}
              disabled={!moveTargetListId || bulkAction.isPending}
            >
              {bulkAction.isPending ? "Moving..." : "Move Leads"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Bulk Tag Modal */}
      <Dialog open={showBulkTagModal} onOpenChange={setShowBulkTagModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Tags to {selectedLeads.size} Leads</DialogTitle>
            <DialogDescription>
              Enter tags separated by commas to add to all selected leads.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Tags</Label>
              <Input
                value={bulkTagInput}
                onChange={(e) => setBulkTagInput(e.target.value)}
                placeholder="e.g. warm, q1, vip"
                onKeyDown={(e) => e.key === "Enter" && handleBulkTag()}
              />
              <p className="text-xs text-muted-foreground">Separate multiple tags with commas</p>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowBulkTagModal(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleBulkTag}
              disabled={!bulkTagInput.trim() || bulkAction.isPending}
            >
              {bulkAction.isPending ? "Adding..." : "Add Tags"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
