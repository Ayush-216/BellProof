import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { ArrowRight, CalendarDays, CircleHelp, Plus, ShieldCheck } from 'lucide-react';
import ChildCard from '../components/ChildCard.jsx';
import { classLabel, formatDate } from '../lib/format.js';
import { modeMeta } from '../lib/modes.js';
import { randomId } from '../lib/id.js';

const CHILDREN_KEY = 'bellproof:children';
const MAX_CHILDREN = 4;
const DEFAULT_CHILDREN = [
  { id: 'child-1', label: 'Child 1', name: 'Aarav', grade: 3 },
  { id: 'child-2', label: 'Child 2', name: 'Meera', grade: 8 },
];

function normalizeChildren(value) {
  if (!Array.isArray(value) || value.length === 0) return DEFAULT_CHILDREN;
  const seen = new Set();
  const normalized = value.slice(0, MAX_CHILDREN).map((child, index) => {
    let id = typeof child?.id === 'string' && child.id ? child.id : `child-${index + 1}`;
    while (seen.has(id)) id = `${id}-${index + 1}`;
    seen.add(id);
    const grade = Number(child?.grade);
    return {
      id,
      label: `Child ${index + 1}`,
      name:
        typeof child?.name === 'string'
          ? child.name.slice(0, 24)
          : typeof child?.label === 'string'
            ? child.label.slice(0, 24)
            : `Child ${index + 1}`,
      grade: Number.isInteger(grade) && grade >= 1 && grade <= 12 ? grade : 1,
    };
  });
  return normalized.length ? normalized : DEFAULT_CHILDREN;
}

function readChildren() {
  try {
    return normalizeChildren(JSON.parse(localStorage.getItem(CHILDREN_KEY)));
  } catch {
    return DEFAULT_CHILDREN;
  }
}

export default function FamilyPage() {
  const { board, previousModes, loading, loadError, refresh } = useOutletContext();
  const [children, setChildren] = useState(readChildren);

  useEffect(() => {
    localStorage.setItem(CHILDREN_KEY, JSON.stringify(children));
  }, [children]);

  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== CHILDREN_KEY || !event.newValue) return;
      try {
        setChildren(normalizeChildren(JSON.parse(event.newValue)));
      } catch {
        // Keep the profiles already on screen if another tab wrote bad data.
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const decisionsByGrade = useMemo(
    () => new Map((board?.decisions ?? []).map((decision) => [decision.grade, decision])),
    [board],
  );
  const summaries = children.map((child) => ({
    child,
    decision: decisionsByGrade.get(child.grade),
  }));
  const modesDiffer = new Set(summaries.map(({ decision }) => decision?.mode)).size > 1;
  const changedCount = summaries.filter(
    ({ child, decision }) =>
      previousModes[child.grade] && decision && previousModes[child.grade] !== decision.mode,
  ).length;
  const reviewCount = summaries.filter(({ decision }) => decision?.mode === 'needs_review').length;

  const changeName = (id, name) =>
    setChildren((current) =>
      current.map((child) => (child.id === id ? { ...child, name } : child)),
    );

  const changeGrade = (id, grade) =>
    setChildren((current) =>
      current.map((child) => (child.id === id ? { ...child, grade } : child)),
    );

  const addChild = (grade = 10) =>
    setChildren((current) => {
      if (current.length >= MAX_CHILDREN) return current;
      return [
        ...current,
        {
          id: randomId('child'),
          label: `Child ${current.length + 1}`,
          name: 'New student',
          grade,
        },
      ];
    });

  const removeChild = (id) =>
    setChildren((current) =>
      current.length <= 1
        ? current
        : current
            .filter((child) => child.id !== id)
            .map((child, index) => ({ ...child, label: `Child ${index + 1}` })),
    );

  if (loading && !board) {
    return (
      <section aria-busy="true" aria-label="Loading the published advisory">
        <div className="skeleton h-64 w-full" />
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <div className="skeleton h-80 w-full" />
          <div className="skeleton h-80 w-full" />
        </div>
      </section>
    );
  }

  if (!board) {
    return (
      <section className="panel mx-auto max-w-2xl p-6 sm:p-8">
        <h1 className="font-display text-3xl font-bold">The advisory could not be loaded</h1>
        <p className="mt-2 leading-relaxed text-muted">
          {loadError?.message ?? 'Something went wrong.'}
        </p>
        <button
          type="button"
          onClick={refresh}
          className="mt-5 rounded-xl bg-primary px-4 py-2.5 text-sm font-extrabold text-white hover:bg-primary-strong"
        >
          Try again
        </button>
      </section>
    );
  }

  return (
    <section>
      <div className="hero-panel rise-in">
        <div className="hero-content grid gap-8 px-6 py-8 sm:px-9 sm:py-10 lg:grid-cols-[1fr_320px] lg:items-end">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold tracking-wide text-[#ffe1a8]">
              <span className="status-dot h-2 w-2 rounded-full bg-accent" />
              PUBLISHED ADVISORY · REVISION {board.revision}
            </p>
            <h1 className="mt-5 max-w-2xl font-display text-4xl leading-[1.03] font-bold tracking-tight sm:text-5xl lg:text-6xl">
              Does my child go to school?
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#d8eee5] sm:text-lg">
              One clear answer for every child, with the official circular behind it. No forwards,
              no guessing, and no instruction without evidence.
            </p>
          </div>

          <aside className="rounded-3xl bg-surface p-5 text-ink shadow-xl">
            <p className="flex items-center gap-2 text-xs font-extrabold tracking-wide text-muted">
              <CalendarDays className="h-4 w-4 text-primary-text" aria-hidden="true" />
              EFFECTIVE FROM
            </p>
            <p className="mt-2 font-display text-3xl font-bold">{formatDate(board.asOf)}</p>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl bg-surface-2 px-2 py-3">
                <strong className="block text-xl">{children.length}</strong>
                <span className="text-[11px] font-bold text-muted">CHILDREN</span>
              </div>
              <div className="rounded-2xl bg-surface-2 px-2 py-3">
                <strong className="block text-xl">{changedCount}</strong>
                <span className="text-[11px] font-bold text-muted">CHANGED</span>
              </div>
              <div className="rounded-2xl bg-surface-2 px-2 py-3">
                <strong className="block text-xl">{reviewCount}</strong>
                <span className="text-[11px] font-bold text-muted">REVIEW</span>
              </div>
            </div>
            <p className="mt-4 flex items-start gap-2 text-sm leading-relaxed text-muted">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-leaf" aria-hidden="true" />
              Only published information appears here. Drafts stay in Admin until approved.
            </p>
          </aside>
        </div>
      </div>

      <div className="panel mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4">
        {summaries.map(({ child, decision }) => {
          const meta = modeMeta(decision?.mode);
          return (
            <span key={child.id} className="inline-flex items-center gap-2 text-sm">
              <span className={`h-2.5 w-2.5 rounded-full ${meta.dot}`} aria-hidden="true" />
              <strong>
                {child.name.trim() || child.label} · {classLabel(child.grade)}:
              </strong>
              <span className="font-semibold text-muted">{meta.shortLabel}</span>
            </span>
          );
        })}
        {modesDiffer && (
          <span className="text-sm text-muted">
            Different instructions because the circulars treat these classes differently.
          </span>
        )}
      </div>

      <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl font-bold tracking-tight">Your children</h2>
          <p className="mt-1 text-muted">
            Names are fictional demo profiles stored only in this browser.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!children.some((child) => child.grade === 10) && children.length < MAX_CHILDREN && (
            <button
              type="button"
              onClick={() => addChild(10)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-primary bg-surface px-3.5 py-2.5 text-sm font-extrabold text-primary-text transition-colors hover:bg-leaf-soft"
            >
              Inspect Class X
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {children.length < MAX_CHILDREN && (
            <button
              type="button"
              onClick={() => addChild(1)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-primary-strong"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add a child
            </button>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {children.map((child) => (
          <ChildCard
            key={child.id}
            child={child}
            decision={decisionsByGrade.get(child.grade)}
            asOf={board.asOf}
            previousMode={previousModes[child.grade]}
            onGradeChange={changeGrade}
            onNameChange={changeName}
            onRemove={removeChild}
            canRemove={children.length > 1}
          />
        ))}
      </div>

      {!children.some((child) => child.grade === 10) && (
        <button
          type="button"
          onClick={() => children.length < MAX_CHILDREN && addChild(10)}
          disabled={children.length >= MAX_CHILDREN}
          className="panel mt-5 flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rust-soft text-rust">
            <CircleHelp className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex-1">
            <strong className="block">Have a Class X student?</strong>
            <span className="text-sm text-muted">
              Inspect the grade the early circulars leave unresolved. BellProof says “check with the
              school” instead of inventing an answer.
            </span>
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-primary-text" aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
