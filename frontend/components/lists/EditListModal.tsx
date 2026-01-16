"use client";

import { useState } from "react";
import { useUpdateList } from "@/hooks/api/useLists";
import { Modal } from '@/components/ui/modal';
import { Button } from "@/components/ui/button";
import { Input } from '@/components/ui/input';
import { toast } from "sonner";
import { ListResponse } from "@shared/types/src";

interface EditListModalProps {
  isOpen: boolean;
  onClose: () => void;
  list: ListResponse;
}

export function EditListModal({ isOpen, onClose, list }: EditListModalProps) {
  // Initialize from props - parent should use key={list.id} to reset state when list changes
  const [name, setName] = useState(list.name);
  const [description, setDescription] = useState(list.description || "");
  const updateList = useUpdateList(list.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      toast.error("Name is required");
      return;
    }

    try {
      await updateList.mutateAsync({
        name: name.trim(),
        description: description.trim() || undefined,
      });
      toast.success("List updated successfully");
      onClose();
    } catch {
      toast.error("Failed to update list");
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Edit List">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="name" className="block text-sm font-medium mb-1">
            Name *
          </label>
          <Input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Q1 Outreach"
            autoFocus
          />
        </div>

        <div>
          <label htmlFor="description" className="block text-sm font-medium mb-1">
            Description
          </label>
          <Input
            id="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description..."
          />
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={updateList.isPending}>
            {updateList.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
