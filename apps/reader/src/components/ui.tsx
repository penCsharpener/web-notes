import { Check, ChevronDown } from "lucide-react";
import { type ComponentProps, type ReactNode, useId } from "react";
import { cn } from "../lib/cn";

type ButtonVariant = "primary" | "secondary" | "ghost";

const BTN_BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap " +
  "transition-colors duration-(--duration-fast) ease-(--ease-out) disabled:cursor-not-allowed disabled:opacity-45";
const BTN_VARIANT: Record<ButtonVariant, string> = {
  primary:
    "border-transparent bg-accent text-on-accent enabled:hover:bg-accent-hover enabled:active:bg-accent-pressed",
  secondary: "border-line-strong bg-surface-2 text-fg enabled:hover:bg-surface-hover",
  ghost: "border-transparent bg-transparent text-fg enabled:hover:bg-surface-2",
};

export function Button({
  variant = "secondary",
  small,
  className,
  type = "button",
  ...rest
}: ComponentProps<"button"> & { variant?: ButtonVariant; small?: boolean }) {
  return (
    <button
      type={type}
      className={cn(
        BTN_BASE,
        BTN_VARIANT[variant],
        small ? "h-[30px] px-2.5 text-sm" : "h-9 px-3.5 text-base",
        className,
      )}
      {...rest}
    />
  );
}

export function IconButton({
  className,
  small,
  type = "button",
  ...rest
}: ComponentProps<"button"> & { small?: boolean }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-sm text-muted transition-colors duration-(--duration-fast) ease-(--ease-out) hover:bg-surface-2 hover:text-fg",
        small ? "size-7" : "size-9",
        className,
      )}
      {...rest}
    />
  );
}

export const inputClass =
  "box-border h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-fg " +
  "placeholder:text-faint hover:border-ink-400 focus-visible:border-fg";

export function TextInput({
  small,
  mono,
  className,
  ...rest
}: ComponentProps<"input"> & { small?: boolean; mono?: boolean }) {
  return (
    <input
      className={cn(
        inputClass,
        small && "h-8 text-sm",
        mono && "font-mono text-sm",
        "aria-[invalid=true]:border-danger",
        className,
      )}
      {...rest}
    />
  );
}

export function Select({
  small,
  className,
  children,
  ...rest
}: ComponentProps<"select"> & { small?: boolean }) {
  return (
    <span className={cn("relative inline-block w-full", className)}>
      <select
        className={cn(inputClass, "cursor-pointer appearance-none pr-8", small && "h-8 text-sm")}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-faint"
      />
    </span>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
  count,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  count?: number;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-7 cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden="true"
        className="grid size-4 shrink-0 place-items-center rounded-[4px] border border-line-strong bg-surface text-on-accent peer-checked:border-note-600 peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus [&>svg]:opacity-0 peer-checked:[&>svg]:opacity-100"
      >
        <Check size={12} strokeWidth={2.5} />
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined && <span className="text-muted tabular-nums">{count}</span>}
    </label>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: ReactNode; aria?: string }>;
  onChange: (v: T) => void;
  className?: string;
}) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "inline-flex gap-0.5 rounded-md border border-line bg-surface-2 p-0.5",
        className,
      )}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: segmented control styled as a button radiogroup (UI.md section 3)
          <button
            key={o.value}
            type="button"
            role="radio"
            id={`${name}-${o.value}`}
            aria-checked={selected}
            aria-label={o.aria}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              const i = options.findIndex((x) => x.value === value);
              let next = -1;
              if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % options.length;
              if (e.key === "ArrowLeft" || e.key === "ArrowUp")
                next = (i - 1 + options.length) % options.length;
              const target = options[next];
              if (target) {
                e.preventDefault();
                onChange(target.value);
                document.getElementById(`${name}-${target.value}`)?.focus();
              }
            }}
            className={cn(
              "inline-grid h-7 flex-1 place-items-center rounded-sm px-2.5 text-sm font-medium transition-colors duration-(--duration-base) ease-(--ease-out)",
              selected ? "bg-surface text-fg shadow-pop" : "text-muted hover:text-fg",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
