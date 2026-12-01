import { lazy, Suspense, type ReactNode } from "react";

import { AgentPanel } from "@/components/agent/agent-panel";
import { AppTopNav } from "@/components/layout/app-top-nav";
import { useExternalAgentBridge } from "@/hooks/use-external-agent-bridge";
import { useConfigStore } from "@/stores/use-config-store";

const AppConfigModal = lazy(() => import("@/components/layout/app-config-modal").then((mod) => ({ default: mod.AppConfigModal })));

export default function UserLayout({ children }: { children: ReactNode }) {
    useExternalAgentBridge();
    const isConfigOpen = useConfigStore((state) => state.isConfigOpen);

    return (
        <div className="flex h-dvh overflow-clip bg-background text-foreground">
            <AppTopNav />
            <div className="min-h-0 min-w-0 flex-1 overflow-clip">{children}</div>
            <AgentPanel />
            {isConfigOpen ? <Suspense fallback={null}><AppConfigModal /></Suspense> : null}
        </div>
    );
}
