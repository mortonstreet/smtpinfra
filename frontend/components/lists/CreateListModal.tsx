"use client";

import { useState } from "react";
import { useCreateList } from "@/hooks/api/useLists";
import { Modal } from '@/components/ui/modal';
import { Button } from "@/components/ui/button";
import { Input } from '@/components/ui/input';
import { toast } from "sonner";

interface CreateListModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function CreateListModal({ isOpen, onClose, onSuccess }: CreateListModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const createList = useCreateList();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      toast.error("Name is required");
      return;
    }

    try {
      await createList.mutateAsync({
        name: name.trim(),
        description: description.trim() || undefined,
      });
      toast.success("List created successfully");
      setName("");
      setDescription("");
      onSuccess?.();
      onClose();
    } catch {
      toast.error("Failed to create list");
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Create New List">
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
          <Button type="submit" disabled={createList.isPending}>
            {createList.isPending ? "Creating..." : "Create List"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
