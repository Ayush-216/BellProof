import { useState } from 'react';
import { CalendarDays, ChevronDown, History, Lock } from 'lucide-react';
import EvidenceChain from './EvidenceChain.jsx';
import { classLabel, formatDate } from '../lib/format.js';
import { modeMeta } from '../lib/modes.js';

export default function ChildCard({ child, decision, asOf, previousMode }) {
  const [whyOpen, setWhyOpen] = useState(false);
  const meta = modeMeta(decision?.mode);
  const Icon = meta.icon;
  const changed = previousMode && decision && previousMode !== decision.mode;
  const displayName = child.name.trim() || child.label;
  return (
    <article className="panel overflow-hidden">
      <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-leaf-soft text-lg font-extrabold text-leaf"
          >
            {displayName.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <p className="text-xs font-extrabold tracking-wide text-muted">STUDENT NAME</p>
            <h3 className="text-lg font-extrabold">{displayName}</h3>
          </div>
        </div>
        <div className="text-right">
          <p className="text-xl font-extrabold">{classLabel(child.grade)}</p>
          <p className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-muted">
            <Lock className="h-3.5 w-3.5" /> Locked profile
          </p>
        </div>
      </div>
      <div className="px-5 py-5 sm:px-6">
        <div
          className={`flex items-start gap-3.5 rounded-xl border-l-4 px-4 py-4 ${meta.soft} ${meta.ring}`}
          aria-live="polite"
        >
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${meta.dot}`}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-lg font-extrabold">{meta.label}</p>
            <p className="mt-1 font-medium text-ink">{meta.action}</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1.5 text-muted">
            <CalendarDays className="h-3.5 w-3.5" /> Advisory dated {formatDate(asOf)}
          </span>
          {changed && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-ochre-soft px-2.5 py-1.5 text-ochre">
              <History className="h-3.5 w-3.5" /> Changed from {modeMeta(previousMode).shortLabel}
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
          className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-1.5 text-left text-sm font-extrabold text-primary-text"
        >
          <span>Why this instruction?</span>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-muted">
            {decision?.evidence?.length ?? 0} source{decision?.evidence?.length === 1 ? '' : 's'}
            <ChevronDown
              className={`h-4 w-4 transition-transform ${whyOpen ? 'rotate-180' : ''}`}
            />
          </span>
        </button>
        <div className="evidence-reveal" data-open={whyOpen}>
          <div>
            <div className="pt-3 pb-2">
              <EvidenceChain evidence={decision?.evidence} />
              <p className="mt-3 text-xs text-muted">
                Notes are accurate paraphrases, not quotations. The linked PDF is the official
                source.
              </p>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
