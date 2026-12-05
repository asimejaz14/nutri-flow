"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { Button } from "./button";
import { Input } from "./field";
import { Sheet } from "./sheet";

interface ConfirmOptions {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  /** Require the user to type this word to enable the confirm button. */
  typeToConfirm?: string;
}

const Ctx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [typed, setTyped] = useState("");
  const resolver = useRef<(v: boolean) => void>(undefined);

  const confirm = useCallback((o: ConfirmOptions) => {
    setTyped("");
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (v: boolean) => {
    resolver.current?.(v);
    setOpts(null);
  };

  const blocked = !!opts?.typeToConfirm && typed !== opts.typeToConfirm;

  return (
    <Ctx.Provider value={confirm}>
      {children}
      <Sheet
        open={!!opts}
        onOpenChange={(o) => !o && close(false)}
        title={opts?.title ?? ""}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button variant={opts?.destructive ? "danger" : "primary"} disabled={blocked} onClick={() => close(true)}>
              {opts?.confirmLabel ?? "Confirm"}
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-sm text-ink-2">
          {opts?.message ? <div>{opts.message}</div> : null}
          {opts?.typeToConfirm ? (
            <div className="space-y-1.5">
              <p className="text-xs text-muted">
                Type <span className="font-bold text-ink">{opts.typeToConfirm}</span> to confirm.
              </p>
              <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Confirmation word" />
            </div>
          ) : null}
        </div>
      </Sheet>
    </Ctx.Provider>
  );
}

export const useConfirm = () => useContext(Ctx);
