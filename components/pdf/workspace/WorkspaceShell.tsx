"use client";

// Desktop workspace shell (Premium Refinement V1.0, Batch A): mounts
// the thumbnails rail and right contextual panel beside the tool
// content on workspace routes only. Never Merge/Split/creator/
// standalone/Finish, and never below lg — mobile keeps its existing
// layout and bottom navigation untouched (sheets are Batch B).
// Rail/panel are lazy client chunks (ssr:false) so they add no SSR
// weight and never enter the Merge/Split route bundles. Collapsed
// state is in-memory only.

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  isWorkspacePanelRoute,
  isWorkspaceRailRoute,
} from "@/lib/pdf/workspace/presentation";
import { useWorkspaceDocument } from "./WorkspaceDocumentProvider";

const WorkspaceThumbnailRail = dynamic(
  () =>
    import("./WorkspaceThumbnailRail").then(
      (module) => module.WorkspaceThumbnailRail,
    ),
  { ssr: false },
);

const WorkspaceContextPanel = dynamic(
  () =>
    import("./WorkspaceContextPanel").then(
      (module) => module.WorkspaceContextPanel,
    ),
  { ssr: false },
);

const DESKTOP_QUERY = "(min-width: 1024px)";

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { document: workspaceDocument } = useWorkspaceDocument();
  const [desktop, setDesktop] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(DESKTOP_QUERY);
    const update = () => setDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const showRail =
    desktop && Boolean(workspaceDocument) && isWorkspaceRailRoute(pathname);
  const showPanel =
    desktop && Boolean(workspaceDocument) && isWorkspacePanelRoute(pathname);

  const active = showRail || showPanel;
  // The DOM structure NEVER changes shape: only classes flip between
  // display:contents (inactive: Merge/Split/standalone/Finish/mobile
  // layout byte-identical) and the flex shell. Returning a fragment
  // when inactive would remount the tool children the moment a
  // document appears or the viewport crosses lg, destroying tool-local
  // state (proven by the Compress discovery regression).
  return (
    <div
      data-workspace-shell={active ? "" : undefined}
      className={
        active
          ? "mx-auto flex w-full max-w-[1720px] items-start gap-4 px-4 sm:px-6 lg:px-6"
          : "contents"
      }
    >
      {showRail ? (
        <WorkspaceThumbnailRail
          collapsed={railCollapsed}
          onToggleCollapsed={() => setRailCollapsed((value) => !value)}
        />
      ) : null}
      <div className={active ? "min-w-0 flex-1" : "contents"}>{children}</div>
      {showPanel ? (
        <WorkspaceContextPanel
          collapsed={panelCollapsed}
          onToggleCollapsed={() => setPanelCollapsed((value) => !value)}
        />
      ) : null}
    </div>
  );
}
