"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { ApiError, api } from "@/lib/api";
import { FREE_AUDIT } from "./landing-content";

const MESSAGES: Record<string, string> = {
  VALIDATION_ERROR: "That doesn't look like a website address. Try something like example.com.",
  RATE_LIMITED: "You've run a lot of free checks in the last hour. Try again later, or create an account to audit your whole site.",
};

/**
 * The free one-page check: a URL field that starts an audit and opens its report. No account needed.
 * `size="lg"` is the hero version; the default sits inside a section.
 */
export function FreeAuditForm({ size = "md", className = "" }: { size?: "md" | "lg"; className?: string }) {
  const router = useRouter();
  const id = useId();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = url.trim();
    if (!value) {
      setError("Enter the address of a page to check.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ id: string }>("/api/public/free-audits", { method: "POST", body: { url: value } });
      router.push(`/free-audit/${res.id}`);
    } catch (err) {
      setBusy(false);
      setError(err instanceof ApiError ? (MESSAGES[err.code] ?? err.message) : "Couldn't start the check. Please try again.");
    }
  }

  const lg = size === "lg";
  return (
    <form onSubmit={submit} noValidate className={className} aria-describedby={`${id}-note`}>
      <label htmlFor={`${id}-url`} className="sr-only">
        Page address to check
      </label>
      <div
        className={`flex items-center gap-2 rounded-[14px] border bg-lp-panel p-1.5 shadow-[0_1px_2px_oklch(0_0_0/0.05)] transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-tint ${
          error ? "border-lp-bad/60" : "border-lp-line"
        }`}
      >
        <span aria-hidden="true" className={`hidden select-none pl-3 font-lp-mono text-lp-ink3 min-[420px]:inline ${lg ? "text-[14px]" : "text-[13px]"}`}>
          https://
        </span>
        <input
          id={`${id}-url`}
          type="text"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={FREE_AUDIT.placeholder}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-errormessage={error ? `${id}-err` : undefined}
          className={`min-w-0 flex-1 bg-transparent px-2 font-[480] tracking-[-0.02em] text-lp-ink outline-none placeholder:text-lp-ink3/70 min-[420px]:pl-0 ${
            lg ? "h-12 text-[17px]" : "h-11 text-[16px]"
          }`}
        />
        <button
          type="submit"
          disabled={busy}
          className={`group inline-flex shrink-0 items-center gap-2 rounded-[10px] bg-brand-btn font-[580] tracking-[-0.015em] text-on-brand transition-[filter,transform] duration-200 hover:brightness-110 active:scale-[0.98] disabled:opacity-60 ${
            lg ? "h-12 px-5 text-[15.5px]" : "h-11 px-4 text-[15px]"
          }`}
        >
          {busy ? "Starting…" : FREE_AUDIT.button}
          {!busy && (
            <span aria-hidden="true" className="inline-block transition-transform duration-200 group-hover:translate-x-0.5">
              →
            </span>
          )}
        </button>
      </div>
      {error ? (
        <p id={`${id}-err`} role="alert" className="mt-2.5 text-[14px] text-lp-bad">
          {error}
        </p>
      ) : (
        <p id={`${id}-note`} className="mt-3 font-lp-mono text-[12px] text-lp-ink3">
          {FREE_AUDIT.note}
        </p>
      )}
    </form>
  );
}
