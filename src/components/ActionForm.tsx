"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { ActionState } from "@/lib/actions/helpers";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

const PendingContext = createContext(false);

/**
 * A form bound to a server action; shows the translated error or "Saved".
 * Submitted by hand so the fields keep their values when the server reports an error
 * (React clears a form after its action by default).
 */
export function ActionForm({
  action,
  children,
  className = "space-y-3",
  showSaved = false,
  resetOnSuccess = false,
  result,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  showSaved?: boolean;
  resetOnSuccess?: boolean;
  /** Render something from a successful result (e.g. a link shown once). */
  result?: (data: Record<string, string>) => ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const t = useTranslations();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
        startTransition(() => formAction(data));
      }}
    >
      <PendingContext value={pending}>{children}</PendingContext>
      {state.error && (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {t(`errors.${state.error}`)}
        </p>
      )}
      {state.ok && showSaved && <p role="status" className="text-sm text-ok">{t("common.saved")}</p>}
      {state.ok && state.data && result?.(state.data)}
    </form>
  );
}

export function SubmitButton({ children, className = "btn btn-primary" }: { children: ReactNode; className?: string }) {
  const pending = useContext(PendingContext);
  return (
    <button type="submit" disabled={pending} className={className}>
      {children}
    </button>
  );
}

/** A small button that asks for confirmation before submitting its form. */
export function ConfirmButton({ children, message, className = "btn btn-danger" }: { children: ReactNode; message: string; className?: string }) {
  return (
    <button
      type="submit"
      className={className}
      onClick={(event) => {
        if (!window.confirm(message)) event.preventDefault();
      }}
    >
      {children}
    </button>
  );
}

export function CopyField({ value }: { value: string }) {
  const t = useTranslations("common");
  return (
    <div className="flex gap-2">
      <input readOnly dir="ltr" value={value} className="input font-mono text-sm" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="btn shrink-0" onClick={() => navigator.clipboard?.writeText(value)}>
        {t("copy")}
      </button>
    </div>
  );
}
