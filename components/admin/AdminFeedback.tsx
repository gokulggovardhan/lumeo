"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  formatAdminFeedback,
  type AdminActionState,
} from "@/lib/admin/form-action";

// One shared save-feedback surface for the protected admin (A1).
// The banner lives in the layout, not inside each form, so the result
// survives revalidation unmounting the form that produced it (deleting
// an announcement/SEO record, acknowledging an error, …). Last result
// wins; success auto-dismisses, errors stay until dismissed.

type AdminFeedbackContextValue = {
  showFeedback: (state: AdminActionState) => void;
  setFormPending: (formId: string, pending: boolean) => void;
  pendingFormIds: ReadonlySet<string>;
};

const AdminFeedbackContext = createContext<AdminFeedbackContextValue | null>(
  null,
);

const SUCCESS_DISMISS_MS = 6000;

export function AdminFeedbackProvider({ children }: { children: ReactNode }) {
  const [feedback, setFeedback] = useState<{
    state: AdminActionState;
    nonce: number;
  } | null>(null);
  const [pendingCounts, setPendingCounts] = useState<Record<string, number>>(
    {},
  );
  const nonceRef = useRef(0);

  const showFeedback = useCallback((state: AdminActionState) => {
    nonceRef.current += 1;
    setFeedback({ state, nonce: nonceRef.current });
  }, []);

  const setFormPending = useCallback((formId: string, pending: boolean) => {
    setPendingCounts((current) => {
      const next = { ...current };
      const count = (next[formId] ?? 0) + (pending ? 1 : -1);
      if (count <= 0) delete next[formId];
      else next[formId] = count;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!feedback?.state.ok) return;
    const timer = window.setTimeout(() => setFeedback(null), SUCCESS_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const value = useMemo<AdminFeedbackContextValue>(
    () => ({
      showFeedback,
      setFormPending,
      pendingFormIds: new Set(Object.keys(pendingCounts)),
    }),
    [pendingCounts, setFormPending, showFeedback],
  );

  const text = feedback ? formatAdminFeedback(feedback.state) : "";
  const isError = feedback ? !feedback.state.ok : false;

  return (
    <AdminFeedbackContext.Provider value={value}>
      {children}
      {/* Live regions stay mounted so screen readers announce changes;
          only the matching region carries text. */}
      <div className="sr-only" role="status" aria-live="polite">
        {feedback && !isError ? text : ""}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive">
        {feedback && isError ? text : ""}
      </div>
      {feedback ? (
        <div
          key={feedback.nonce}
          className={`fixed inset-x-4 z-50 mx-auto flex max-w-md items-start gap-3 rounded-[var(--radius-md)] border px-4 py-3 text-sm font-semibold shadow-lg sm:inset-x-auto sm:right-6 ${
            isError
              ? "border-[var(--border-danger)] bg-[var(--surface-danger)] text-[var(--text-danger)]"
              : "border-[var(--border-subtle)] bg-[var(--surface-success)] text-[var(--text-success)]"
          }`}
          style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <p className="min-w-0 flex-1 leading-6">{text}</p>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setFeedback(null)}
            className="min-h-11 min-w-11 shrink-0 rounded-[var(--radius-md)] text-base leading-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[rgba(var(--lumeo-aura-rgb),0.18)]"
          >
            ×
          </button>
        </div>
      ) : null}
    </AdminFeedbackContext.Provider>
  );
}

export function useAdminFeedback(): AdminFeedbackContextValue {
  const context = useContext(AdminFeedbackContext);
  // Forms rendered outside the provider (isolated previews/tests) must
  // still submit; they simply have nowhere to announce the result.
  return (
    context ?? {
      showFeedback: () => {},
      setFormPending: () => {},
      pendingFormIds: new Set<string>(),
    }
  );
}
