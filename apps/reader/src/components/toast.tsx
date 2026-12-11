import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";

type ToastFn = (message: string) => void;
const ToastContext = createContext<ToastFn>(() => {});

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback((m: string) => {
    setMessage(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 4000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 left-4 z-70 max-[719px]:right-4"
      >
        {message && (
          <div className="inline-flex h-10 items-center rounded-md bg-ink-900 px-4 text-sm text-ink-0 shadow-pop dark:bg-ink-100 dark:text-ink-950">
            {message}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
