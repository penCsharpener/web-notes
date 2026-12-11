import { TriangleAlert } from "lucide-react";
import { type FormEvent, useState } from "react";
import { checkMe } from "../api/check";
import { ApiError } from "../api/client";
import { isGuid, normalizeGuid } from "../lib/guid";
import { Button, Checkbox, TextInput } from "./ui";
import { Wordmark } from "./Wordmark";

type Problem = "invalid" | "unknown" | "network" | null;

export function GuidGate({
  onOpen,
  onCancel,
}: {
  onOpen: (userId: string, remember: boolean) => void;
  onCancel?: () => void;
}) {
  const [value, setValue] = useState("");
  const [remember, setRemember] = useState(true);
  const [problem, setProblem] = useState<Problem>(null);
  const [checking, setChecking] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const id = normalizeGuid(value);
    if (!isGuid(id)) {
      setProblem("invalid");
      return;
    }
    setChecking(true);
    setProblem(null);
    try {
      await checkMe(id);
      onOpen(id, remember);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setProblem("unknown");
      else setProblem("network");
      setChecking(false);
    }
  }

  const err =
    problem === "invalid"
      ? "That is not a valid ID. It looks like 8-4-4-4-12 hexadecimal characters."
      : problem === "unknown"
        ? "No notes found for this ID. Check that the extension has synced at least once."
        : problem === "network"
          ? "Could not reach the server. Try again in a moment."
          : null;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-14 shrink-0 items-center border-b border-line bg-surface px-5 max-[719px]:px-3">
        <Wordmark />
      </header>
      <main className="flex flex-1 justify-center px-5 pt-[18vh] pb-12 max-[719px]:pt-[10vh]">
        <form onSubmit={submit} className="flex w-full max-w-110 flex-col" noValidate>
          <h1 className="mb-2 text-display font-semibold">Open your notes</h1>
          <p className="mb-6 max-w-[52ch] text-muted">
            Paste the sync ID from the extension. You find it under Settings, Sync ID.
          </p>
          <label htmlFor="sync-id" className="mb-1.5 text-sm font-semibold">
            Sync ID
          </label>
          <TextInput
            id="sync-id"
            mono
            autoFocus
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (problem) setProblem(null);
            }}
            placeholder="00000000-0000-0000-0000-000000000000"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={problem === "invalid" || problem === "unknown" ? true : undefined}
            aria-describedby={err ? "sync-id-err" : undefined}
            className="h-11"
          />
          {err && (
            <div
              id="sync-id-err"
              role="alert"
              className="mt-1.5 flex items-start gap-1.5 text-sm text-danger"
            >
              <TriangleAlert
                size={16}
                strokeWidth={1.75}
                className="mt-px shrink-0"
                aria-hidden="true"
              />
              <span>{err}</span>
            </div>
          )}
          <div className="mt-3.5">
            <Checkbox checked={remember} onChange={setRemember}>
              Remember on this device
            </Checkbox>
          </div>
          <Button type="submit" variant="primary" disabled={checking} className="mt-4 h-11 w-full">
            {checking ? "Opening…" : "Open notes"}
          </Button>
          {problem === "unknown" && (
            <Button
              variant="ghost"
              className="mt-2 h-11 w-full"
              onClick={() => onOpen(normalizeGuid(value), remember)}
            >
              Open anyway
            </Button>
          )}
          {onCancel && (
            <Button variant="ghost" className="mt-2 w-full" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <p className="mt-3 mb-0 text-center text-sm text-muted">
            Your ID is only stored in this browser.
          </p>
        </form>
      </main>
    </div>
  );
}
