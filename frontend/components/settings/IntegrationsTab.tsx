"use client";

import { useState } from "react";
import Card from '@/components/ui/card';
import Input from '@/components/ui/input';
import Button from "@/components/ui/button";
import { toast } from "sonner";
import {
  useIntegrations,
  useCreateIntegration,
  useUpdateIntegration,
  useDeleteIntegration,
  useVerifyIntegration,
} from "@/hooks/api/useSettings";
import { IntegrationProvider, Integration } from "@shared/types/src";

interface IntegrationCardProps {
  provider: IntegrationProvider;
  title: string;
  description: string;
  integration?: Integration;
  onConnect: (apiKey: string) => void;
  onDisconnect: () => void;
  onVerify: () => void;
  isConnecting: boolean;
  isDisconnecting: boolean;
  isVerifying: boolean;
}

function IntegrationCard({
  title,
  description,
  integration,
  onConnect,
  onDisconnect,
  onVerify,
  isConnecting,
  isDisconnecting,
  isVerifying,
}: IntegrationCardProps) {
  const [apiKey, setApiKey] = useState("");
  const [showInput, setShowInput] = useState(false);
  const isConnected = !!integration?.isActive;

  const handleConnect = () => {
    if (!apiKey.trim()) {
      toast.error("Please enter an API key");
      return;
    }
    onConnect(apiKey);
    setApiKey("");
    setShowInput(false);
  };

  return (
    <div className="border border-border rounded-lg p-4">
      <div className="flex items-start justify-between mb-4">
        <div>
          <h4 className="text-lg font-semibold text-foreground">{title}</h4>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <span
          className={`flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded-full ${
            isConnected
              ? "bg-green-100 text-green-700"
              : "bg-muted text-muted-foreground"
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isConnected ? "bg-green-500" : "bg-muted-foreground"
            }`}
          />
          {isConnected ? "Connected" : "Not Connected"}
        </span>
      </div>

      {isConnected ? (
        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              API Key
            </label>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value="••••••••••••••••••••••••••"
                disabled
                className="flex-1 px-4 py-2 border border-border rounded-lg text-sm text-muted-foreground bg-muted"
              />
            </div>
          </div>
          {integration?.lastVerifiedAt && (
            <p className="text-xs text-muted-foreground">
              Last verified: {new Date(integration.lastVerifiedAt).toLocaleString()}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onVerify}
              disabled={isVerifying}
            >
              {isVerifying ? "Testing..." : "Test Connection"}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={onDisconnect}
              disabled={isDisconnecting}
            >
              {isDisconnecting ? "Disconnecting..." : "Disconnect"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {showInput ? (
            <>
              <Input
                label="API Key"
                type="password"
                placeholder={`Enter your ${title} API key...`}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={handleConnect} disabled={isConnecting}>
                  {isConnecting ? "Connecting..." : "Connect"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShowInput(false);
                    setApiKey("");
                  }}
                >
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <Button size="sm" onClick={() => setShowInput(true)}>
              Connect
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export default function IntegrationsTab() {
  const { data: integrations, isLoading } = useIntegrations();
  const createIntegration = useCreateIntegration();
  const updateIntegration = useUpdateIntegration();
  const deleteIntegration = useDeleteIntegration();
  const verifyIntegration = useVerifyIntegration();

  const [actionProvider, setActionProvider] = useState<IntegrationProvider | null>(null);

  const getIntegration = (provider: IntegrationProvider) =>
    integrations?.find((i) => i.provider === provider);

  const handleConnect = async (provider: IntegrationProvider, apiKey: string) => {
    setActionProvider(provider);
    const existing = getIntegration(provider);

    if (existing) {
      updateIntegration.mutate(
        { provider, apiKey, isActive: true },
        {
          onSuccess: () => {
            toast.success(`${provider} connected successfully`);
            setActionProvider(null);
          },
          onError: () => {
            toast.error(`Failed to connect ${provider}`);
            setActionProvider(null);
          },
        }
      );
    } else {
      createIntegration.mutate(
        { provider, apiKey },
        {
          onSuccess: () => {
            toast.success(`${provider} connected successfully`);
            setActionProvider(null);
          },
          onError: () => {
            toast.error(`Failed to connect ${provider}`);
            setActionProvider(null);
          },
        }
      );
    }
  };

  const handleDisconnect = async (provider: IntegrationProvider) => {
    setActionProvider(provider);
    deleteIntegration.mutate(provider, {
      onSuccess: () => {
        toast.success(`${provider} disconnected`);
        setActionProvider(null);
      },
      onError: () => {
        toast.error(`Failed to disconnect ${provider}`);
        setActionProvider(null);
      },
    });
  };

  const handleVerify = async (provider: IntegrationProvider) => {
    setActionProvider(provider);
    verifyIntegration.mutate(provider, {
      onSuccess: (result) => {
        if (result.success) {
          toast.success(result.message);
        } else {
          toast.error(result.message);
        }
        setActionProvider(null);
      },
      onError: () => {
        toast.error(`Failed to verify ${provider}`);
        setActionProvider(null);
      },
    });
  };

  if (isLoading) {
    return (
      <Card title="Integrations">
        <div className="text-center py-8 text-muted-foreground">
          Loading integrations...
        </div>
      </Card>
    );
  }

  return (
    <Card title="Warmup Services">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Connect your warmup service accounts to sync inbox warmup data.
        </p>

        <div className="space-y-4">
          <IntegrationCard
            provider="instantly"
            title="Instantly"
            description="Email warmup and outreach automation platform"
            integration={getIntegration("instantly")}
            onConnect={(apiKey) => handleConnect("instantly", apiKey)}
            onDisconnect={() => handleDisconnect("instantly")}
            onVerify={() => handleVerify("instantly")}
            isConnecting={
              actionProvider === "instantly" &&
              (createIntegration.isPending || updateIntegration.isPending)
            }
            isDisconnecting={
              actionProvider === "instantly" && deleteIntegration.isPending
            }
            isVerifying={
              actionProvider === "instantly" && verifyIntegration.isPending
            }
          />

          <IntegrationCard
            provider="smartlead"
            title="Smartlead"
            description="Cold email automation with unlimited sender accounts"
            integration={getIntegration("smartlead")}
            onConnect={(apiKey) => handleConnect("smartlead", apiKey)}
            onDisconnect={() => handleDisconnect("smartlead")}
            onVerify={() => handleVerify("smartlead")}
            isConnecting={
              actionProvider === "smartlead" &&
              (createIntegration.isPending || updateIntegration.isPending)
            }
            isDisconnecting={
              actionProvider === "smartlead" && deleteIntegration.isPending
            }
            isVerifying={
              actionProvider === "smartlead" && verifyIntegration.isPending
            }
          />
        </div>
      </div>
    </Card>
  );
}
