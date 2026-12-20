import { api, apiMode, s3DocumentsEnabled } from '../api/client.js';
import { useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { CalendarDays, Check, Lock, Pencil, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import ChildCard from '../components/ChildCard.jsx';
import EvidenceChain, { SourceDownload } from '../components/EvidenceChain.jsx';
import { classLabel, formatDate, roman } from '../lib/format.js';
import { SOURCE_URLS, TIMELINE, modeMeta } from '../lib/modes.js';
import { randomId } from '../lib/id.js';

const MAX_CHILDREN = 4;
const DEMO_CHILDREN = [
  { id: 'child-1', label: 'Child 1', name: 'Aarav', grade: 3 },
  { id: 'child-2', label: 'Child 2', name: 'Meera', grade: 8 },
];

function normalizeChildren(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.slice(0, MAX_CHILDREN).map((child, index) => {
    let id = typeof child?.id === 'string' && child.id ? child.id : `child-${index + 1}`;
    while (seen.has(id)) id = `${id}-${index + 1}`;
    seen.add(id);
    const grade = Number(child?.grade);
    return {
      id,
      label: `Child ${index + 1}`,
      name: typeof child?.name === 'string' ? child.name.slice(0, 24) : `Child ${index + 1}`,
      grade: Number.isInteger(grade) && grade >= 1 && grade <= 12 ? grade : 1,
    };
  });
}

function newChild(index) {
  return { id: randomId('child'), label: `Child ${index + 1}`, name: '', grade: '' };
}

function EmptyProfiles({ onAdd }) {
  return (
    <div className="panel mt-4 p-6 sm:p-8">
      <h2 className="text-xl font-extrabold">No children added yet</h2>
      <p className="mt-2 max-w-lg text-muted">
        Add a child and select their class to see its published advisory.
      </p>
      <button
        type="button"
        onClick={onAdd}
        className="mt-5 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-extrabold text-white"
      >
        <Plus className="h-4 w-4" aria-hidden="true" /> Add a child
      </button>
    </div>
  );
}

function PageHeader({ eyebrow, title, description, action }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div>
        <p className="text-xs font-extrabold tracking-widest text-primary-text">{eyebrow}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">{description}</p>
      </div>
      {action}
    </div>
  );
}

export default function FamilyPage({ view = 'overview' }) {
  const { account, board, previousModes, loading, loadError, refresh } = useOutletContext();
  const [children, setChildren] = useState(() => (account ? [] : DEMO_CHILDREN));
  const [version, setVersion] = useState(account ? null : 0);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [draftChildren, setDraftChildren] = useState([]);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!account) return;
    let active = true;
    api.family().then(
      (data) => {
        if (!active) return;
        const profiles = normalizeChildren(data.children);
        setChildren(profiles);
        setVersion(data.version);
      },
      (err) => active && setProblem(err.message),
    );
    return () => {
      active = false;
    };
  }, [account]);

  const decisionsByGrade = useMemo(
    () => new Map((board?.decisions ?? []).map((d) => [d.grade, d])),
    [board],
  );
  const summaries = children.map((child) => ({
    child,
    decision: decisionsByGrade.get(child.grade),
  }));
  const changedCount = summaries.filter(
    ({ child, decision }) =>
      previousModes[child.grade] && decision && previousModes[child.grade] !== decision.mode,
  ).length;
  const reviewCount = summaries.filter(({ decision }) => decision?.mode === 'needs_review').length;
  const draftChanged = JSON.stringify(draftChildren) !== JSON.stringify(children);
  const draftValid =
    draftChildren.length > 0 &&
    draftChildren.every((child) => child.name.trim() && Number.isInteger(child.grade));

  function openEditor() {
    setDraftChildren(children.length ? structuredClone(children) : [newChild(0)]);
    setConfirming(false);
    setProblem('');
    setEditorOpen(true);
  }
  function closeEditor() {
    if (saving) return;
    setEditorOpen(false);
    setConfirming(false);
  }
  async function confirmSave() {
    if (!draftValid || saving) return;
    const profiles = normalizeChildren(draftChildren.map((c) => ({ ...c, name: c.name.trim() })));
    if (!account) {
      setChildren(profiles);
      closeEditor();
      return;
    }
    setSaving(true);
    setProblem('');
    try {
      const result = await api.saveFamily(version, profiles);
      setChildren(normalizeChildren(result.children));
      setVersion(result.version);
      setEditorOpen(false);
      setConfirming(false);
    } catch (err) {
      setProblem(err.message);
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  }

  if (version === null)
    return (
      <p className="panel p-6" role="status">
        {problem || 'Loading family profiles...'}
      </p>
    );
  if (loading && !board)
    return (
      <section aria-busy="true" aria-label="Loading the published advisory">
        <div className="skeleton h-40 w-full" />
        <div className="skeleton mt-5 h-80 w-full" />
      </section>
    );
  if (!board)
    return (
      <section className="panel mx-auto max-w-2xl p-6 sm:p-8">
        <h1 className="text-3xl font-extrabold">The advisory could not be loaded</h1>
        <p className="mt-2 text-muted">{loadError?.message ?? 'Something went wrong.'}</p>
        <button
          type="button"
          onClick={refresh}
          className="mt-5 rounded-lg bg-primary px-4 py-2.5 text-sm font-extrabold text-white"
        >
          Try again
        </button>
      </section>
    );

  const editor = editorOpen && (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-children-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-surface shadow-2xl sm:rounded-2xl">
        <div className="sticky top-0 flex items-start justify-between gap-4 border-b border-line bg-surface px-6 py-5">
          <div>
            <h2 id="edit-children-title" className="text-xl font-extrabold">
              {confirming ? 'Confirm profile changes' : 'Edit student details'}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {confirming
                ? 'Review the locked details that will be saved to your account.'
                : 'Changes are not applied until you review and confirm them.'}
            </p>
          </div>
          <button
            type="button"
            onClick={closeEditor}
            disabled={saving}
            className="rounded-lg border border-line p-2"
            aria-label="Close editor"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {!confirming ? (
          <div className="space-y-4 px-6 py-5">
            {draftChildren.map((child, index) => (
              <fieldset key={child.id} className="rounded-xl border border-line bg-surface-2 p-4">
                <legend className="px-1 text-sm font-extrabold">Student {index + 1}</legend>
                <div className="grid gap-4 sm:grid-cols-[1fr_180px_auto] sm:items-end">
                  <label className="text-sm font-bold">
                    Student name
                    <input
                      value={child.name}
                      maxLength={24}
                      onChange={(e) =>
                        setDraftChildren((rows) =>
                          rows.map((r) => (r.id === child.id ? { ...r, name: e.target.value } : r)),
                        )
                      }
                      className="mt-1.5 block w-full rounded-lg border border-line bg-surface px-3 py-2.5"
                      aria-label={`Student name for child ${index + 1}`}
                    />
                  </label>
                  <label className="text-sm font-bold">
                    Class
                    <select
                      value={child.grade}
                      onChange={(e) =>
                        setDraftChildren((rows) =>
                          rows.map((r) =>
                            r.id === child.id ? { ...r, grade: Number(e.target.value) } : r,
                          ),
                        )
                      }
                      className="mt-1.5 block w-full rounded-lg border border-line bg-surface px-3 py-2.5"
                      aria-label={`Change class for child ${index + 1}`}
                    >
                      <option value="" disabled>
                        Select a class
                      </option>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((grade) => (
                        <option key={grade} value={grade}>
                          Class {roman(grade)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={draftChildren.length <= 1}
                    onClick={() =>
                      setDraftChildren((rows) => rows.filter((r) => r.id !== child.id))
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2.5 text-sm font-bold text-rust disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" /> Remove
                  </button>
                </div>
              </fieldset>
            ))}
            {draftChildren.length < MAX_CHILDREN && (
              <button
                type="button"
                onClick={() => setDraftChildren((rows) => [...rows, newChild(rows.length)])}
                className="inline-flex items-center gap-2 rounded-lg border border-primary px-3.5 py-2.5 text-sm font-extrabold text-primary-text"
              >
                <Plus className="h-4 w-4" /> Add a child
              </button>
            )}
            {problem && (
              <p role="alert" className="text-sm font-bold text-rust">
                {problem}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-5">
              <button
                type="button"
                onClick={closeEditor}
                className="rounded-lg border border-line px-4 py-2.5 text-sm font-extrabold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!draftChanged || !draftValid}
                onClick={() => setConfirming(true)}
                className="rounded-lg bg-primary px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-45"
              >
                Review changes
              </button>
            </div>
          </div>
        ) : (
          <div className="px-6 py-5">
            <div className="overflow-hidden rounded-xl border border-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface-2">
                  <tr>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Class</th>
                    <th className="px-4 py-3">Instruction after save</th>
                  </tr>
                </thead>
                <tbody>
                  {draftChildren.map((child) => {
                    const meta = modeMeta(decisionsByGrade.get(child.grade)?.mode);
                    return (
                      <tr key={child.id} className="border-t border-line">
                        <td className="px-4 py-3 font-extrabold">{child.name.trim()}</td>
                        <td className="px-4 py-3">{classLabel(child.grade)}</td>
                        <td className="px-4 py-3">{meta.shortLabel}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-4 flex gap-2 text-sm text-muted">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" /> After confirmation, these details are
              locked again. You can edit them later from Children.
            </p>
            {problem && (
              <p role="alert" className="mt-3 text-sm font-bold text-rust">
                {problem}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-line pt-5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirming(false)}
                className="rounded-lg border border-line px-4 py-2.5 text-sm font-extrabold"
              >
                Back to editing
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={confirmSave}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-50"
              >
                <Check className="h-4 w-4" /> {saving ? 'Saving...' : 'Confirm and save'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (view === 'children')
    return (
      <section>
        <PageHeader
          eyebrow="FAMILY ACCOUNT"
          title="Children"
          description={
            children.length
              ? 'Edit your saved profiles and review the changes before confirming.'
              : 'Manage the child profiles in your family account.'
          }
          action={
            children.length > 0 && (
              <button
                type="button"
                onClick={openEditor}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-extrabold text-white"
              >
                <Pencil className="h-4 w-4" /> Edit details
              </button>
            )
          }
        />
        {problem && (
          <p role="alert" className="mt-4 font-bold text-rust">
            {problem}
          </p>
        )}
        {children.length ? (
          <div className="panel mt-6 overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 className="font-extrabold">Saved student profiles</h2>
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-muted">
                <Lock className="h-3.5 w-3.5" /> LOCKED
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-surface-2 text-muted">
                  <tr>
                    <th className="px-5 py-3">Student</th>
                    <th className="px-5 py-3">Class</th>
                    <th className="px-5 py-3">Current instruction</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {summaries.map(({ child, decision }) => {
                    const meta = modeMeta(decision?.mode);
                    return (
                      <tr key={child.id} className="border-t border-line">
                        <td className="px-5 py-4 font-extrabold">{child.name}</td>
                        <td className="px-5 py-4">{classLabel(child.grade)}</td>
                        <td className="px-5 py-4">
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${meta.soft}`}
                          >
                            {meta.shortLabel}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-muted">Saved to account</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <EmptyProfiles onAdd={openEditor} />
        )}
        <p className="mt-4 text-sm text-muted">
          Profiles are private to your account and are used only to match each child to the correct
          class instruction.
        </p>
        {editor}
      </section>
    );

  if (view === 'sources')
    return (
      <section>
        <PageHeader
          eyebrow="EVIDENCE"
          title="Official sources"
          description="Every published instruction is tied to the circular and page that supports it."
        />
        <div className="panel mt-6 overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-extrabold">Circulars used in the current advisory</h2>
          </div>
          <ul className="divide-y divide-line">
            {TIMELINE.filter((step) =>
              new Set(
                board.decisions.flatMap((decision) =>
                  decision.evidence.map((item) => String(item.id)),
                ),
              ).has(step.id),
            ).map((step) => (
              <li key={step.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <strong>Circular {step.id}</strong>
                  <p className="text-sm text-muted">
                    {formatDate(step.date)} · {step.label}
                  </p>
                </div>
                {apiMode === 'http' && s3DocumentsEnabled ? (
                  <SourceDownload id={step.id} />
                ) : (
                  <a
                    href={SOURCE_URLS[step.id]}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-primary px-3.5 py-2 text-sm font-extrabold text-primary-text"
                  >
                    Open official PDF
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div className="panel mt-5 overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-extrabold">Instruction for every class</h2>
            <p className="mt-1 text-sm text-muted">Effective from {formatDate(board.asOf)}.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-surface-2 text-muted">
                <tr>
                  <th className="px-5 py-3">Class</th>
                  <th className="px-5 py-3">Instruction</th>
                  <th className="px-5 py-3">Reason</th>
                  <th className="px-5 py-3">Source</th>
                </tr>
              </thead>
              <tbody>
                {board.decisions.map((decision) => {
                  const meta = modeMeta(decision.mode);
                  return (
                    <tr key={decision.grade} className="border-t border-line align-top">
                      <td className="px-5 py-3 font-extrabold">{classLabel(decision.grade)}</td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${meta.soft}`}
                        >
                          {meta.shortLabel}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-muted">{decision.reason}</td>
                      <td className="px-5 py-3">
                        <EvidenceChain evidence={decision.evidence} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    );

  return (
    <section>
      <PageHeader
        eyebrow="FAMILY OVERVIEW"
        title="Does my child go to school?"
        description="The latest published instruction for every child, with the official circular behind it."
        action={
          children.length > 0 && (
            <Link
              to="/family/children"
              className="inline-flex items-center gap-2 rounded-lg border border-primary px-4 py-2.5 text-sm font-extrabold text-primary-text"
            >
              <Pencil className="h-4 w-4" /> Manage children
            </Link>
          )
        }
      />
      <div className="mt-6 grid gap-4 md:grid-cols-4">
        <div className="panel p-5">
          <p className="flex items-center gap-2 text-xs font-extrabold text-muted">
            <CalendarDays className="h-4 w-4" /> EFFECTIVE FROM
          </p>
          <p className="mt-2 text-xl font-extrabold">{formatDate(board.asOf)}</p>
        </div>
        <div className="panel p-5">
          <p className="text-xs font-extrabold text-muted">CHILDREN</p>
          <p className="mt-2 text-xl font-extrabold">{children.length}</p>
        </div>
        <div className="panel p-5">
          <p className="text-xs font-extrabold text-muted">CHANGED</p>
          <p className="mt-2 text-xl font-extrabold">{changedCount}</p>
        </div>
        <div className="panel p-5">
          <p className="text-xs font-extrabold text-muted">NEEDS SCHOOL CONFIRMATION</p>
          <p className="mt-2 text-xl font-extrabold">{reviewCount}</p>
        </div>
      </div>
      <div className="mt-5 flex items-start gap-3 rounded-xl border border-line bg-surface px-5 py-4 text-sm">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-leaf" />
        <p>
          <strong>Published information only.</strong>{' '}
          <span className="text-muted">Unpublished drafts are never shown to families.</span>
        </p>
      </div>
      {problem && (
        <p role="alert" className="mt-4 font-bold text-rust">
          {problem}
        </p>
      )}
      <div className="mt-6 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold">Your children</h2>
          {children.length > 0 && (
            <p className="mt-1 text-sm text-muted">Manage saved profiles from Children.</p>
          )}
        </div>
        <Link to="/family/sources" className="text-sm font-extrabold text-primary-text">
          View official sources
        </Link>
      </div>
      {children.length ? (
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          {summaries.map(({ child, decision }) => (
            <ChildCard
              key={child.id}
              child={child}
              decision={decision}
              asOf={board.asOf}
              previousMode={previousModes[child.grade]}
            />
          ))}
        </div>
      ) : (
        <EmptyProfiles onAdd={openEditor} />
      )}
      {editor}
    </section>
  );
}
