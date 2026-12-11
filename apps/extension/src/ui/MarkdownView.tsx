import { renderMarkdown } from "@wn/shared";
import { useEffect, useMemo, useRef } from "react";

/** Sanitized markdown (shared renderer). With `onToggleTask`, checklist boxes are clickable. */
export function MarkdownView({
  source,
  onToggleTask,
  className = "",
}: {
  source: string;
  onToggleTask?: (index: number) => void;
  className?: string;
}) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    for (const i of root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      i.disabled = !onToggleTask;
      if (onToggleTask) i.style.cursor = "pointer";
    }
  }, [html, onToggleTask]);
  return (
    <div
      ref={ref}
      className={`wn-prose ${className}`}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by DOMPurify in renderMarkdown
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        if (!onToggleTask || t.tagName !== "INPUT") return;
        const boxes = [...(ref.current?.querySelectorAll('input[type="checkbox"]') ?? [])];
        const i = boxes.indexOf(t);
        if (i >= 0) onToggleTask(i);
      }}
    />
  );
}
