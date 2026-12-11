import { Check, ChevronDown } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

// --- Tooltip -------------------------------------------------------------------------------
let lastTooltipAt = 0;

export function Tooltip({
  label,
  shortcut,
  children,
  side = "top",
}: {
  label: string;
  shortcut?: string;
  children: ReactNode;
  side?: "top" | "bottom";
}) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wrap = useRef<HTMLSpanElement>(null);
  const show = useCallback(() => {
    clearTimeout(timer.current);
    const delay = Date.now() - lastTooltipAt < 800 ? 0 : 500;
    timer.current = setTimeout(() => {
      const r = wrap.current?.getBoundingClientRect();
      if (!r) return;
      lastTooltipAt = Date.now();
      setPos({ x: r.left + r.width / 2, y: side === "top" ? r.top - 6 : r.bottom + 6 });
    }, delay);
  }, [side]);
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    if (pos) lastTooltipAt = Date.now();
    setPos(null);
  }, [pos]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <span
      ref={wrap}
      style={{ display: "inline-flex" }}
      onPointerEnter={show}
      onPointerLeave={hide}
      onFocus={show}
      onBlur={hide}
      onPointerDown={hide}
    >
      {children}
      {pos && (
        <span
          role="tooltip"
          className="wn-tip"
          style={{
            position: "fixed",
            left: pos.x,
            top: pos.y,
            transform: `translate(-50%, ${side === "top" ? "-100%" : "0"})`,
          }}
        >
          {label}
          {shortcut && <kbd>{shortcut}</kbd>}
        </span>
      )}
    </span>
  );
}

// --- Buttons -------------------------------------------------------------------------------
type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-fill";

export function Button({
  variant = "ghost",
  small,
  className = "",
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; small?: boolean }) {
  const v = variant === "ghost" ? "" : variant;
  return (
    <button type={type} className={`wn-btn ${v} ${small ? "sm" : ""} ${className}`} {...rest} />
  );
}

export function IconButton({
  label,
  shortcut,
  active,
  toolbar,
  children,
  className = "",
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  shortcut?: string;
  active?: boolean;
  toolbar?: boolean;
}) {
  return (
    <Tooltip label={label} shortcut={shortcut}>
      <button
        type={type}
        aria-label={label}
        className={`wn-ibtn ${toolbar ? "t" : ""} ${active ? "on" : ""} ${className}`}
        {...rest}
      >
        {children}
      </button>
    </Tooltip>
  );
}

// --- Form controls -------------------------------------------------------------------------
export function Switch({
  checked,
  onChange,
  label,
  help,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  help?: ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        className="wn-switch-row"
        onClick={() => onChange(!checked)}
      >
        <span id={id}>{label}</span>
        <span className={`wn-switch ${checked ? "on" : ""}`} aria-hidden="true" />
      </button>
      {help && <div className="wn-sm wn-muted">{help}</div>}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
}) {
  return (
    <label className="wn-cb">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i className={checked ? "on" : ""}>{checked && <Check size={12} strokeWidth={2.5} />}</i>
      {label}
    </label>
  );
}

export function Select({
  className = "",
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`wn-select ${className}`} {...rest}>
      {children}
    </select>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  full,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
  full?: boolean;
}) {
  const move = (dir: 1 | -1) => {
    const i = options.findIndex((o) => o.value === value);
    const next = options[(i + dir + options.length) % options.length];
    if (next) onChange(next.value);
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`wn-seg ${full ? "full" : ""}`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          move(1);
        } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
          e.preventDefault();
          move(-1);
        }
      }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Disclosure({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="wn-btn"
      aria-expanded={open}
      onClick={onToggle}
      style={{ justifyContent: "flex-start", paddingLeft: 4 }}
    >
      <ChevronDown size={16} style={{ transform: open ? "rotate(180deg)" : "none" }} />
      {children}
    </button>
  );
}
