import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ModeSelector } from '../src/renderer/components/ModeSelector';
import { ModeLatencySummary } from '../src/shared/types';

describe('ModeSelector UI', () => {
  it('renders all 3 speed-of-thought modes and switches on click', () => {
    const onSelect = vi.fn();
    const metrics: ModeLatencySummary[] = [
      { mode: 'hybrid', runs: 3, avgTtfaMs: 145, avgTotalMs: 210, p95TtfaMs: 170 },
      { mode: 'live-stream', runs: 0, avgTtfaMs: 0, avgTotalMs: 0, p95TtfaMs: 0 },
      { mode: 'fast-path', runs: 5, avgTtfaMs: 62, avgTotalMs: 80, p95TtfaMs: 75 },
    ];

    render(<ModeSelector activeMode="hybrid" metrics={metrics} onSelect={onSelect} />);

    const hybridBtn = screen.getByRole('radio', { name: /Hybrid/i });
    const liveBtn = screen.getByRole('radio', { name: /Live Stream/i });
    const fastBtn = screen.getByRole('radio', { name: /Fast-Path/i });

    expect(hybridBtn).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('145ms')).toBeInTheDocument();
    expect(screen.getByText('62ms')).toBeInTheDocument();

    fireEvent.click(liveBtn);
    expect(onSelect).toHaveBeenCalledWith('live-stream');

    fireEvent.click(fastBtn);
    expect(onSelect).toHaveBeenCalledWith('fast-path');
  });
});
