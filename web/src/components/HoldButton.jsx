import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';

// Deliberate-action button: press and hold to confirm. The fill shows how
// far through the hold you are; releasing, leaving, cancelling the pointer,
// or losing focus cancels. Works with pointer and with Space/Enter held.
export default function HoldButton({
  onConfirm,
  busy = false,
  busyLabel,
  disabled = false,
  holdMs = 700,
  className = '',
  children,
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  const generation = useRef(0);
  const isHolding = holding && !disabled && !busy;

  const cancel = useCallback(() => {
    generation.current += 1;
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  }, []);

  const start = useCallback(() => {
    if (disabled || busy || timer.current) return;
    const currentGeneration = generation.current;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      if (generation.current === currentGeneration) onConfirm();
    }, holdMs);
  }, [busy, disabled, holdMs, onConfirm]);

  useEffect(() => {
    if (!disabled && !busy) return;
    generation.current += 1;
    clearTimeout(timer.current);
    timer.current = null;
  }, [busy, disabled]);

  useEffect(
    () => () => {
      generation.current += 1;
      clearTimeout(timer.current);
    },
    [],
  );

  return (
    <button
      type="button"
      disabled={disabled || busy}
      aria-label={`${typeof children === 'string' ? children : 'Confirm'} — press and hold`}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onBlur={cancel}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault();
          start();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') cancel();
      }}
      onContextMenu={(event) => event.preventDefault()}
      className={`relative overflow-hidden select-none disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 bg-white/25"
        style={{
          width: isHolding ? '100%' : '0%',
          transition: isHolding ? `width ${holdMs}ms linear` : 'width 120ms ease-out',
        }}
      />
      <span className="relative inline-flex items-center justify-center gap-2">
        {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {busy && busyLabel ? busyLabel : children}
      </span>
    </button>
  );
}
