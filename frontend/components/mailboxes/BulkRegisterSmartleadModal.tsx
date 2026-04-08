"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { useBulkRegisterSmartlead } from "@/hooks/api/useMailboxes";
import { toast } from "sonner";

interface BulkRegisterSmartleadModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedIds: string[];
}

export function BulkRegisterSmartleadModal({
  isOpen,
  onClose,
  selectedIds,
}: BulkRegisterSmartleadModalProps) {
  const [totalWarmupPerDay, setTotalWarmupPerDay] = useState(40);
  const [dailyRampUp, setDailyRampUp] = useState(5);
  const [replyRatePercent, setReplyRatePercent] = useState(30);
  const [result, setResult] = useState<{
    affected: number;
    failed: number;
    results: Array<{
      inboxId: string;
      email?: string;
      status: "registered" | "failed";
      detail: string;
      smartleadAccountId?: number;
    }>;
  } | null>(null);

  const registerSmartlead = useBulkRegisterSmartlead();

  const handleClose = () => {
    setResult(null);
    onClose();
  };

  const handleSubmit = async () => {
    try {
      const response = await registerSmartlead.mutateAsync({
        inboxIds: selectedIds,
        totalWarmupPerDay,
        dailyRampUp,
        replyRatePercent,
      });

      setResult(response);
      toast.success(
        `Registered ${response.affected} inbox${response.affected === 1 ? "" : "es"} in Smartlead`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Smartlead registration failed");
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Register Inboxes in Smartlead"
      subtitle="This enables Smartlead warmup and syncs SMTP and IMAP credentials for the selected inboxes."
      className="max-w-2xl"
    >
      <div className="space-y-5">
        <div className="rounded-lg border border-border bg-muted/30 p-4">
          <p className="text-sm font-medium text-foreground">
            {selectedIds.length} inbox{selectedIds.length === 1 ? "" : "es"} selected
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Smartlead requires a configured client or workspace API key and valid IMAP credentials for each mailbox.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="space-y-2 text-sm">
            <span className="font-medium text-foreground">Warmup per day</span>
            <input
              type="number"
              min={1}
              max={200}
              value={totalWarmupPerDay}
              onChange={(event) => setTotalWarmupPerDay(Number(event.target.value) || 40)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>

          <label className="space-y-2 text-sm">
            <span className="font-medium text-foreground">Daily ramp up</span>
            <input
              type="number"
              min={1}
              max={20}
              value={dailyRampUp}
              onChange={(event) => setDailyRampUp(Number(event.target.value) || 5)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>

          <label className="space-y-2 text-sm">
            <span className="font-medium text-foreground">Reply rate %</span>
            <input
              type="number"
              min={0}
              max={100}
              value={replyRatePercent}
              onChange={(event) => setReplyRatePercent(Number(event.target.value) || 30)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
        </div>

        {result && (
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">Registered</p>
                <p className="text-2xl font-semibold text-foreground">{result.affected}</p>
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">Failed</p>
                <p className="text-2xl font-semibold text-foreground">{result.failed}</p>
              </div>
            </div>

            <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
              {result.results.map((row) => (
                <div key={row.inboxId} className="flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{row.email ?? row.inboxId}</p>
                    <p className="text-muted-foreground">{row.detail}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      row.status === "registered"
                        ? "bg-green-100 text-green-700"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={selectedIds.length === 0 || registerSmartlead.isPending}
            className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {registerSmartlead.isPending ? "Registering..." : "Register in Smartlead"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
