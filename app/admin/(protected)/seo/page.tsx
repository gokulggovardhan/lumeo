import Link from "next/link";
import { AdminDataTable } from "@/components/admin/AdminDataTable";
import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminFormField } from "@/components/admin/AdminFormField";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { AdminSectionCard } from "@/components/admin/AdminSectionCard";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { AdminSubmitButton } from "@/components/admin/AdminSubmitButton";
import { requireAdmin } from "@/lib/admin/auth";
import { getSeoSettings } from "@/lib/admin/data";
import { AdminActionForm } from "@/components/admin/AdminActionForm";
import { canManageSeo } from "@/lib/admin/permissions";
import { formatAdminDate } from "@/lib/admin/timezone";
import { PUBLIC_ROUTE_PATHS } from "@/lib/public-site/routes";
import { deleteSeoSetting, saveSeoSetting } from "@/app/admin/(protected)/seo/actions";

const publicRoutes = PUBLIC_ROUTE_PATHS;

export default async function SeoPage({
  searchParams,
}: {
  searchParams?: Promise<{ route?: string }>;
}) {
  const admin = await requireAdmin();
  const seo = await getSeoSettings();
  const canEdit = canManageSeo(admin.role);
  const params = (await searchParams) ?? {};

  if (seo.error) {
    return (
      <div className="space-y-7">
        <AdminPageHeader
          eyebrow="Search foundation"
          title="SEO"
          description="Manage optional SEO overrides. Code defaults keep serving every route."
        />
        <AdminEmptyState
          title="SEO records are unavailable"
          description="Override status cannot be verified, so editing is disabled until the data service recovers. Code defaults keep serving."
        />
      </div>
    );
  }
  const overrideRoutes = new Set(seo.data.map((record) => record.route));
  const overrideCount = publicRoutes.filter((route) => overrideRoutes.has(route)).length;
  const defaultCount = publicRoutes.length - overrideCount;
  const prefillRoute = params.route && publicRoutes.includes(params.route) ? params.route : "/";
  const existing = seo.data.find((record) => record.route === prefillRoute);

  return (
    <div className="space-y-7">
      <AdminPageHeader
        eyebrow="Search foundation"
        title="SEO"
        description="Code defaults serve every route. A saved record is an optional override for that route only."
      />

      <AdminSectionCard
        title={`SEO truth — ${overrideCount} override${overrideCount === 1 ? "" : "s"} · ${defaultCount}/${publicRoutes.length} on code defaults`}
        description={
          overrideCount === 0
            ? "No database overrides. Every route serves its complete code-default title, description, and social preview — nothing is missing."
            : "Routes without an override serve their complete code defaults. Add an override only to change a route."
        }
      >
        <p className="text-sm text-[var(--text-secondary)]">
          {canEdit
            ? "Pick a route below to add or edit its override. Deleting an override returns that route to its code defaults."
            : "Analyst access is read-only. Existing overrides are listed below."}
        </p>
      </AdminSectionCard>

      {canEdit && (
        <AdminSectionCard title={existing ? `Edit override "${prefillRoute}"` : "Add an override"} description="Optional. Saving replaces this route's code defaults live. Title maximum 70 characters. Description maximum 170 characters.">
          <AdminActionForm action={saveSeoSetting} className="grid gap-4 md:grid-cols-2">
            <label className="block text-sm font-semibold text-[var(--text-primary)]">
              Route
              <select name="route" defaultValue={prefillRoute} className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-base sm:text-sm">
                {publicRoutes.map((route) => (
                  <option key={route} value={route}>
                    {route} {overrideRoutes.has(route) ? "— override" : "— code default"}
                  </option>
                ))}
              </select>
            </label>
            <AdminFormField label="Canonical path" name="canonical_path" defaultValue={existing?.canonical_path ?? prefillRoute} />
            <AdminFormField label="Title" name="title" defaultValue={existing?.title ?? ""} />
            <AdminFormField label="Description" name="description" defaultValue={existing?.description ?? ""} />
            <AdminFormField label="Open Graph title" name="open_graph_title" defaultValue={existing?.open_graph_title ?? ""} />
            <AdminFormField label="Open Graph description" name="open_graph_description" defaultValue={existing?.open_graph_description ?? ""} />
            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-[var(--text-primary)]"><input type="checkbox" name="robots_index" defaultChecked={existing?.robots_index ?? true} className="h-4 w-4" />Index</label>
            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-[var(--text-primary)]"><input type="checkbox" name="robots_follow" defaultChecked={existing?.robots_follow ?? true} className="h-4 w-4" />Follow</label>
            <div className="md:col-span-2"><AdminSubmitButton pendingLabel="Saving override...">Save override</AdminSubmitButton></div>
          </AdminActionForm>
        </AdminSectionCard>
      )}
      <AdminSectionCard title="Overrides" description={canEdit ? "Owner and admin roles can update or delete overrides." : "Analyst access is read-only."}>
        <AdminDataTable
          columns={["Route", "Title", "Description", "Robots", "Updated (IST)", "Action"]}
          rows={seo.data.map((record) => [
            record.route,
            record.title,
            record.description,
            <AdminStatusBadge key="robots" tone={record.robots_index ? "success" : "warning"}>{record.robots_index ? "Index" : "Noindex"} / {record.robots_follow ? "Follow" : "Nofollow"}</AdminStatusBadge>,
            formatAdminDate(record.updated_at),
            canEdit ? (
              <div key="actions" className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/seo?route=${encodeURIComponent(record.route)}`}
                  className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-subtle)]"
                >
                  Edit
                </Link>
                <AdminActionForm action={deleteSeoSetting}>
                  <input type="hidden" name="route" value={record.route} />
                  <AdminSubmitButton
                    variant="secondary"
                    pendingLabel="Deleting..."
                    confirmMessage={`Delete the SEO override for "${record.route}"? The route returns to its code defaults.`}
                  >
                    Delete
                  </AdminSubmitButton>
                </AdminActionForm>
              </div>
            ) : "Read-only",
          ])}
          empty={<AdminEmptyState title="No overrides" description={`All ${publicRoutes.length} routes serve code defaults. Overrides will appear here after they are created.`} />}
        />
      </AdminSectionCard>
    </div>
  );
}
