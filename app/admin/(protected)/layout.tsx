import type { ReactNode } from "react";
import { AdminFeedbackProvider } from "@/components/admin/AdminFeedback";
import { ControlCenterShell } from "@/components/admin/ControlCenterShell";
import { requireAdmin } from "@/lib/admin/auth";
import { getUnreadInboxCount } from "@/lib/admin/data";

export const metadata = {
  title: "Lumeo Admin",
  robots: {
    index: false,
    follow: false,
  },
};

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const admin = await requireAdmin();
  const unreadInbox = await getUnreadInboxCount();
  const environment = process.env.LUMEO_DEPLOYMENT_ENV ?? "local";
  const revision = process.env.LUMEO_BUILD_SHA ?? null;

  return (
    <ControlCenterShell
      email={admin.email}
      role={admin.role}
      unreadInboxCount={unreadInbox.data}
      environment={environment}
      revision={revision}
    >
      <AdminFeedbackProvider>{children}</AdminFeedbackProvider>
    </ControlCenterShell>
  );
}
