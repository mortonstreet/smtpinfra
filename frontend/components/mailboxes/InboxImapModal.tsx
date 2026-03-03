"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useUpdateInbox } from "@/hooks/api/useServers";

interface InboxImapModalProps {
  isOpen: boolean;
  onClose: () => void;
  inboxId: string;
  inboxEmail: string;
}

export default function InboxImapModal({
  isOpen,
  onClose,
  inboxId,
  inboxEmail,
}: InboxImapModalProps) {
  const updateInbox = useUpdateInbox();

  const [form, setForm] = useState({
    host: "",
    port: 993,
    user: inboxEmail,
    password: "",
    tls: true,
  });

  const set = (key: keyof typeof form, value: string | number | boolean) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.host || !form.user || !form.password) {
      toast.error("Host, username and password are required");
      return;
    }
    try {
      await updateInbox.mutateAsync({
        inboxId,
        data: {
          imapCredentials: {
            host: form.host,
            port: form.port,
            user: form.user,
            password: form.password,
            tls: form.tls,
          },
        },
      });
      toast.success("IMAP credentials saved");
      onClose();
    } catch {
      toast.error("Failed to save IMAP credentials");
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Configure IMAP — {inboxEmail}</DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground -mt-2 mb-1">
          IMAP credentials are used to pull incoming replies into the Unified Inbox.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Host */}
          <div>
            <label className="block text-sm font-medium mb-1">IMAP Host</label>
            <input
              type="text"
              value={form.host}
              onChange={(e) => set("host", e.target.value)}
              placeholder="mail.example.com"
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              required
            />
          </div>

          {/* Port + TLS */}
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1">Port</label>
              <input
                type="number"
                value={form.port}
                onChange={(e) => set("port", Number(e.target.value))}
                className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                required
              />
            </div>
            <div className="flex items-end pb-2 gap-2">
              <input
                id="tls"
                type="checkbox"
                checked={form.tls}
                onChange={(e) => set("tls", e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <label htmlFor="tls" className="text-sm font-medium">Use TLS/SSL</label>
            </div>
          </div>

          {/* Username */}
          <div>
            <label className="block text-sm font-medium mb-1">Username</label>
            <input
              type="text"
              value={form.user}
              onChange={(e) => set("user", e.target.value)}
              placeholder={inboxEmail}
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              required
            />
          </div>

          {/* Password */}
          <div>
            <label className="block text-sm font-medium mb-1">Password</label>
            <input
              type="password"
              value={form.password}
              onChange={(e) => set("password", e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              required
            />
          </div>

          <p className="text-xs text-muted-foreground">
            Common ports: 993 (IMAPS/TLS) · 143 (STARTTLS)
          </p>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={updateInbox.isPending}>
              {updateInbox.isPending ? "Saving…" : "Save Credentials"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
