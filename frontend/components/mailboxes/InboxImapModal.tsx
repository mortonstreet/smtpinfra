"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useUpdateServer } from "@/hooks/api/useServers";

interface InboxImapModalProps {
  isOpen: boolean;
  onClose: () => void;
  serverId: string;
  serverName: string;
}

export default function InboxImapModal({
  isOpen,
  onClose,
  serverId,
  serverName,
}: InboxImapModalProps) {
  const updateServer = useUpdateServer();

  const [form, setForm] = useState({
    host: "",
    port: 993,
    username: "",
    password: "",
    secure: true,
  });

  const set = (key: keyof typeof form, value: string | number | boolean) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.host || !form.username || !form.password) {
      toast.error("Host, master user and password are required");
      return;
    }
    try {
      await updateServer.mutateAsync({
        serverId,
        data: {
          imapConfig: {
            host: form.host,
            port: form.port,
            username: form.username,
            password: form.password,
            secure: form.secure,
          },
        },
      });
      toast.success("IMAP master credentials saved");
      onClose();
    } catch {
      toast.error("Failed to save IMAP credentials");
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Configure IMAP — {serverName}</DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground -mt-2 mb-1">
          Set the Dovecot master user credentials for this server. All mailboxes on this server will be synced using these credentials.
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
                checked={form.secure}
                onChange={(e) => set("secure", e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <label htmlFor="tls" className="text-sm font-medium">Use TLS/SSL</label>
            </div>
          </div>

          {/* Username */}
          <div>
            <label className="block text-sm font-medium mb-1">Dovecot Master User</label>
            <input
              type="text"
              value={form.username}
              onChange={(e) => set("username", e.target.value)}
              placeholder="imapmaster"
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
            <Button type="submit" disabled={updateServer.isPending}>
              {updateServer.isPending ? "Saving…" : "Save Credentials"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
