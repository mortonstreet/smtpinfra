"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Search,
  FileSpreadsheet,
  MoreHorizontal,
  Info,
  Pencil,
  Trash2,
  X,
  Loader2,
  Users,
  Upload,
  Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useLists, useCreateList, useDeleteList } from "@/hooks/api/useLists";
import { patch } from "@/lib/api";
import { ENDPOINTS } from "@/lib/config";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";

type TabType = "all" | "recents";

interface DetailsSidebarItem {
  type: "list";
  id: string;
  name: string;
  description?: string;
  leadCount?: number;
  createdAt: string;
}

export default function ListsPage() {
  const router = useRouter();

  // View state
  const [activeTab, setActiveTab] = useState<TabType>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  // Details sidebar
  const [detailsItem, setDetailsItem] = useState<DetailsSidebarItem | null>(null);

  // Create dialog
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");

  // Rename dialog
  const [renamingItem, setRenamingItem] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Data fetching
  const { data: listsData, isLoading } = useLists({
    page,
    limit: 50,
    search: search || undefined,
  });

  const createListMutation = useCreateList();
  const deleteListMutation = useDeleteList();
  const [isRenaming, setIsRenaming] = useState(false);

  const allLists = useMemo(() => listsData?.data ?? [], [listsData?.data]);
  const pagination = listsData?.pagination;

  const recentLists = useMemo(() => {
    const withImport = allLists.filter((l) => l.importedAt);
    const sorted = [...(withImport.length > 0 ? withImport : allLists)].sort((a, b) => {
      const dateA = a.importedAt ?? a.createdAt;
      const dateB = b.importedAt ?? b.createdAt;
      return new Date(dateB).getTime() - new Date(dateA).getTime();
    });
    return sorted.slice(0, 20);
  }, [allLists]);

  const displayedLists = activeTab === "recents" ? recentLists : allLists;

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const navigateToList = (listId: string) => {
    router.push(`/dashboard/lists/${listId}`);
  };

  const handleCreate = async () => {
    if (!newName.trim()) {
      toast.error("Please enter a list name");
      return;
    }

    try {
      await createListMutation.mutateAsync({
        name: newName.trim(),
        description: newDescription.trim() || undefined,
      });
      toast.success("List created!");
      setIsCreateOpen(false);
      setNewName("");
      setNewDescription("");
    } catch {
      toast.error("Failed to create list");
    }
  };

  const handleDelete = async (id: string) => {
    const message = "Delete this list? This cannot be undone.";

    if (!confirm(message)) return;

    try {
      await deleteListMutation.mutateAsync(id);
      toast.success("List deleted");
      if (detailsItem?.id === id) setDetailsItem(null);
    } catch {
      toast.error("Failed to delete list");
    }
  };

  const handleRenameSubmit = async () => {
    if (!renamingItem || !renameValue.trim()) return;
    setIsRenaming(true);
    try {
      await patch(ENDPOINTS.LISTS.UPDATE(renamingItem.id), { name: renameValue.trim() });
      toast.success("List renamed");
      setRenamingItem(null);
      setRenameValue("");
    } catch {
      toast.error("Failed to rename list");
    } finally {
      setIsRenaming(false);
    }
  };

  const openDetails = (list: typeof allLists[0]) => {
    setDetailsItem({
      type: "list",
      id: list.id,
      name: list.name,
      description: list.description ?? undefined,
      leadCount: list.leadCount,
      createdAt: list.createdAt,
    });
  };

  const tabs: { key: TabType; label: string }[] = [
    { key: "all", label: "All Lists" },
    { key: "recents", label: "Recents" },
  ];

  return (
    <div className="flex h-full">
      {/* Main Content */}
      <div className={cn("flex-1 p-6 space-y-4 overflow-auto", detailsItem && "pr-0")}>
        {/* Tabs */}
        <div className="flex items-center gap-1 border rounded-lg p-1 w-fit bg-muted/30">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => {
                setActiveTab(tab.key);
                setSearch("");
                setPage(1);
              }}
              className={cn(
                "px-4 py-1.5 text-sm font-medium rounded-md transition-colors",
                activeTab === tab.key
                  ? "bg-background text-primary shadow-sm border"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Title Row */}
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-foreground">
            {activeTab === "all" ? "All Lists" : "Recent Lists"}
          </h1>

          <div className="flex items-center gap-3">
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="pl-9 h-9 w-64"
              />
            </div>

            {/* + New Button */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="bg-primary hover:bg-primary/90">
                  <Plus className="w-4 h-4 mr-1" />
                  New
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setIsCreateOpen(true)}>
                  <FileSpreadsheet className="w-4 h-4 mr-2" />
                  New List
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Table */}
        <div className="border rounded-lg bg-card overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b bg-muted/30">
                <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3 w-[40%]">Name</th>
                <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3 w-[100px]">Leads</th>
                <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3 w-[140px]">Created</th>
                <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3 w-[140px]">Last Import</th>
                <th className="w-[50px]"></th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-muted-foreground">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                    Loading...
                  </td>
                </tr>
              ) : allLists.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <Users className="w-12 h-12 text-muted-foreground/50" />
                      <div>
                        <p className="font-medium">
                          {search ? "No results found" : "No lists yet"}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {search ? "Try a different search term" : "Create your first list to start managing leads"}
                        </p>
                      </div>
                      {!search && (
                        <Button size="sm" onClick={() => setIsCreateOpen(true)}>
                          <Plus className="w-4 h-4 mr-1" />
                          Create your first list
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                displayedLists.map((list) => (
                  <tr
                    key={list.id}
                    className="border-b last:border-b-0 hover:bg-muted/30 transition-colors group"
                  >
                    {/* Name */}
                    <td className="px-4 py-3">
                      <button
                        onClick={() => navigateToList(list.id)}
                        className="flex items-center gap-3 text-left min-w-0"
                      >
                        <FileSpreadsheet className="w-5 h-5 flex-shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <span className="font-medium truncate group-hover:text-primary transition-colors block">
                            {list.name}
                          </span>
                          {list.description && (
                            <span className="text-xs text-muted-foreground truncate block max-w-md">
                              {list.description}
                            </span>
                          )}
                        </div>
                      </button>
                    </td>

                    {/* Leads */}
                    <td className="px-4 py-3 text-sm">
                      <span className="font-medium">{list.leadCount?.toLocaleString() ?? 0}</span>
                    </td>

                    {/* Created at */}
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      {formatDate(list.createdAt)}
                    </td>

                    {/* Last Import */}
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      {list.importedAt
                        ? formatDistanceToNow(new Date(list.importedAt), { addSuffix: true })
                        : "—"}
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="w-8 h-8 flex items-center justify-center rounded border border-border bg-background hover:bg-muted transition-colors">
                            <MoreHorizontal className="w-4 h-4 text-muted-foreground" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem onClick={() => openDetails(list)}>
                            <Info className="w-4 h-4 mr-2" />
                            List details
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => {
                              setRenamingItem({ id: list.id, name: list.name });
                              setRenameValue(list.name);
                            }}
                          >
                            <Pencil className="w-4 h-4 mr-2" />
                            Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => navigateToList(list.id)}>
                            <Upload className="w-4 h-4 mr-2" />
                            Import CSV
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => handleDelete(list.id)}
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
        {pagination && pagination.totalPages > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Showing {(page - 1) * (pagination.limit || 50) + 1} to{" "}
              {Math.min(page * (pagination.limit || 50), pagination.total)} of{" "}
              {pagination.total} lists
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
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Details Sidebar */}
      {detailsItem && (
        <div className="w-80 border-l bg-card p-4 overflow-auto">
          {/* Header */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <FileSpreadsheet className="w-5 h-5 flex-shrink-0 text-muted-foreground" />
              <span className="font-medium truncate">{detailsItem.name}</span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="w-8 h-8 flex-shrink-0"
              onClick={() => setDetailsItem(null)}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          {/* Description */}
          <div className="space-y-4">
            <div>
              <Label className="text-sm font-medium">Description</Label>
              <p className="text-sm text-muted-foreground mt-1">
                {detailsItem.description || "No description"}
              </p>
            </div>

            {/* Details */}
            <div className="border-t pt-4">
              <Label className="text-sm font-medium mb-2 block">Details</Label>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Lead count</span>
                  <span>{detailsItem.leadCount?.toLocaleString() ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Created</span>
                  <span>{formatDate(detailsItem.createdAt)}</span>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="border-t pt-4">
              <Button
                className="w-full"
                onClick={() => navigateToList(detailsItem.id)}
              >
                View List
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Dialog */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New List</DialogTitle>
            <DialogDescription>
              Create a new list to organize your leads
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g., January Leads"
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label>Description (optional)</Label>
              <Textarea
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Add a description..."
                rows={2}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setIsCreateOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={handleCreate}
                disabled={createListMutation.isPending}
              >
                {createListMutation.isPending ? "Creating..." : "Create"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Rename Dialog */}
      <Dialog open={!!renamingItem} onOpenChange={(open) => { if (!open) { setRenamingItem(null); setRenameValue(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename List</DialogTitle>
            <DialogDescription>
              Enter a new name for &ldquo;{renamingItem?.name}&rdquo;
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleRenameSubmit()}
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => { setRenamingItem(null); setRenameValue(""); }}>
                Cancel
              </Button>
              <Button onClick={handleRenameSubmit} disabled={isRenaming || !renameValue.trim()}>
                {isRenaming ? "Saving..." : "Rename"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
