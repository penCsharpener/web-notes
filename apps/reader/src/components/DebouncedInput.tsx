import { type InputHTMLAttributes, type Ref, useEffect, useRef, useState } from "react";
import { TextInput } from "./ui";

/** Text input that commits to the URL state 300 ms after the last keystroke (or on Enter/blur). */
export function DebouncedInput({
  value,
  onCommit,
  delay = 300,
  inputRef,
  ...rest
}: {
  value: string;
  onCommit: (v: string) => void;
  delay?: number;
  inputRef?: Ref<HTMLInputElement>;
  small?: boolean;
  mono?: boolean;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [text, setText] = useState(value);
  const committed = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // External change (reset, back/forward): adopt it.
  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      setText(value);
    }
  }, [value]);

  function commit(v: string) {
    clearTimeout(timer.current);
    if (v !== committed.current) {
      committed.current = v;
      onCommit(v);
    }
  }

  return (
    <TextInput
      {...rest}
      ref={inputRef}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        clearTimeout(timer.current);
        const v = e.target.value;
        timer.current = setTimeout(() => commit(v), delay);
      }}
      onKeyDown={(e) => {
        rest.onKeyDown?.(e);
        if (e.key === "Enter") commit(text);
      }}
      onBlur={(e) => {
        rest.onBlur?.(e);
        commit(text);
      }}
    />
  );
}
