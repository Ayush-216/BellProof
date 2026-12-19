import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HoldButton from './HoldButton.jsx';

afterEach(() => {
  vi.useRealTimers();
});

describe('HoldButton', () => {
  it('confirms only after a complete hold', () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();
    render(
      <HoldButton onConfirm={onConfirm} holdMs={700}>
        Publish
      </HoldButton>,
    );
    const button = screen.getByRole('button', { name: /publish/i });

    fireEvent.pointerDown(button);
    vi.advanceTimersByTime(699);
    expect(onConfirm).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cancels when the pointer leaves before the hold completes', () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();
    render(
      <HoldButton onConfirm={onConfirm} holdMs={700}>
        Publish
      </HoldButton>,
    );
    const button = screen.getByRole('button', { name: /publish/i });

    fireEvent.pointerDown(button);
    vi.advanceTimersByTime(400);
    fireEvent.pointerLeave(button);
    vi.advanceTimersByTime(500);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
