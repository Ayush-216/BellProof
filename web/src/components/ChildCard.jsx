import { useState } from 'react';
import { CalendarDays, ChevronDown, History, X } from 'lucide-react';
import EvidenceChain from './EvidenceChain.jsx';
import { classLabel, formatDate, roman } from '../lib/format.js';
import { modeMeta } from '../lib/modes.js';

export default function ChildCard({
  child,
  decision,
  asOf,
  previousMode,
  onGradeChange,
  onNameChange,
  onRemove,
  canRemove,
}) {
  const [whyOpen, setWhyOpen] = useState(false);
  const meta = modeMeta(decision?.mode);
  const Icon = meta.icon;
  const changed = previousMode && decision && previousMode !== decision.mode;
  const displayName = child.name.trim() || child.label;
  const initial = displayName.slice(0, 1).toUpperCase();

  return (
    <article className="panel rise-in flex flex-col overflow-hidden">
      <div className="flex items-start gap-3 px-5 pt-5 sm:px-6 sm:pt-6">
        <span
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-leaf-soft font-display text-xl font-bold text-leaf"
        >
          {initial}
        </span>

        <div className="min-w-0 flex-1">
          <label className="text-xs font-bold tracking-wide text-muted">
            STUDENT NAME (FICTIONAL)
            <input
              value={child.name}
              onChange={(event) => onNameChange(child.id, event.target.value)}
              maxLength={24}
              className="mt-0.5 block w-full max-w-48 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-lg font-extrabold text-ink transition-colors hover:border-line focus:border-primary focus:bg-surface-2"
              aria-label={`Student name for ${child.label}`}
            />
          </label>
          <h3 className="font-display text-3xl leading-tight font-bold tracking-tight">
            {classLabel(child.grade)}
          </h3>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          <label className="text-right text-xs font-bold text-muted">
            Change class
            <select
              value={child.grade}
              onChange={(event) => onGradeChange(child.id, Number(event.target.value))}
              className="mt-1 block rounded-xl border border-line bg-surface-2 px-2.5 py-2 text-sm font-bold text-ink"
              aria-label={`Change class for ${child.label}`}
            >
              {Array.from({ length: 12 }, (_, index) => index + 1).map((grade) => (
                <option key={grade} value={grade}>
                  Class {roman(grade)}
                </option>
              ))}
            </select>
          </label>
          {canRemove && (
            <button
              type="button"
              onClick={() => onRemove(child.id)}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-muted transition-colors hover:bg-rust-soft hover:text-rust"
              aria-label={`Remove ${displayName}`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Remove
            </button>
          )}
        </div>
      </div>

      <div className="px-5 pt-5 sm:px-6">
        <div
          key={decision?.mode ?? 'needs_review'}
          className={`decision-enter flex items-start gap-3.5 rounded-2xl border-l-4 px-4 py-4 ${meta.soft} ${meta.ring}`}
          aria-live="polite"
        >
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white ${meta.dot}`}
          >
            <Icon className="h-5.5 w-5.5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-lg leading-snug font-extrabold">{meta.label}</p>
            <p className="mt-1 leading-relaxed font-medium text-ink">{meta.action}</p>
          </div>
        </div>
      </div>

      <div className="flex-1 px-5 py-4 sm:px-6">
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1.5 text-muted">
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            Advisory dated {formatDate(asOf)}
          </span>
          {changed && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ochre-soft px-2.5 py-1.5 text-ochre">
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              Changed from {modeMeta(previousMode).shortLabel}
            </span>
          )}
        </div>
        {decision?.reason && <p className="mt-3.5 leading-relaxed text-muted">{decision.reason}</p>}
      </div>

      <div className="border-t border-line bg-surface-2/60 px-5 py-3 sm:px-6">
        <button
          type="button"
          aria-expanded={whyOpen}
          onClick={() => setWhyOpen((open) => !open)}
          className="flex w-full items-center justify-between gap-3 rounded-xl px-1 py-1.5 text-left text-sm font-extrabold text-primary-text"
        >
          <span>Why this instruction?</span>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-muted">
            {decision?.evidence?.length ?? 0} source{decision?.evidence?.length === 1 ? '' : 's'}
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-200 ${whyOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </span>
        </button>
        <div className="evidence-reveal" data-open={whyOpen}>
          <div>
            <div className="pt-3 pb-2">
              <EvidenceChain evidence={decision?.evidence} />
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Notes above are accurate paraphrases, not quotations. The linked PDF is the official
                source.
              </p>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
