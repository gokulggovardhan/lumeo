import type { ReactNode } from "react";
import { ResumeRecovery } from "@/components/ResumeRecovery";
import { WorkspaceDocumentProvider } from "@/components/pdf/workspace/WorkspaceDocumentProvider";
import { WorkspaceBeforeUnloadProtection } from "@/components/pdf/workspace/WorkspaceBeforeUnloadProtection";
import { WorkspaceHeader } from "@/components/pdf/workspace/WorkspaceHeader";
import { WorkspaceStatusBar } from "@/components/pdf/workspace/WorkspaceStatusBar";
import { WorkspaceDocumentHealth } from "@/components/pdf/workspace/WorkspaceDocumentHealth";
import { WorkspaceShell } from "@/components/pdf/workspace/WorkspaceShell";
import { WorkspaceMobileNav } from "@/components/pdf/workspace/WorkspaceMobileNav";

export default function PdfToolsLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceDocumentProvider>
      <WorkspaceBeforeUnloadProtection />
      <ResumeRecovery />
      <WorkspaceHeader />
      <WorkspaceDocumentHealth />
      <WorkspaceStatusBar />
      <WorkspaceShell>{children}</WorkspaceShell>
      <WorkspaceMobileNav />
    </WorkspaceDocumentProvider>
  );
}
