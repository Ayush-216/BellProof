import { useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  ArrowRight,
  Check,
  CircleDot,
  Clock3,
  FileSearch,
  FileUp,
  LoaderCircle,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
  X,
} from 'lucide-react';
import { ServerHistory, Verification } from '../components/AdminRecords.jsx';
import { api, apiMode } from '../api/client.js';
import EvidenceChain from '../components/EvidenceChain.jsx';
import HoldButton from '../components/HoldButton.jsx';
import { classLabel, formatBytes, formatDate, gradeRange, roman } from '../lib/format.js';
import { SAMPLES, TIMELINE, modeMeta } from '../lib/modes.js';

const MAX_FILE_BYTES = 15 * 1024 * 1024;

function GradeChips({ grades, tone }) {
  if (!grades.length) return <span className="text-sm text-muted">none</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {grades.map((grade) => (
        <span key={grade} className={`rounded-md px-1.5 py-0.5 text-xs font-extrabold ${tone}`}>
          {roman(grade)}
        </span>
      ))}
    </span>
  );
}

function Workflow({ draft, stale }) {
  const steps = [
    { number: 1, label: 'Choose circular', state: draft ? 'done' : 'active' },
    {
      number: 2,
      label: 'Review impact',
      state: draft ? (stale ? 'blocked' : 'active') : 'waiting',
    },
    {
      number: 3,
      label: stale ? 'Refresh draft' : 'Publish',
      state: draft && !stale ? 'waiting' : 'waiting',
    },
  ];
  return (
    <ol className="mt-5 grid gap-2 sm:grid-cols-3" aria-label="Publication workflow">
      {steps.map((step) => (
        <li
          key={step.number}
          className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${
            step.state === 'active'
              ? 'border-primary bg-primary text-white shadow-sm'
              : step.state === 'blocked'
                ? 'border-rust bg-rust-soft text-rust'
                : 'border-line bg-surface text-muted'
          }`}
        >
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
              step.state === 'active'
                ? 'bg-white text-primary'
                : step.state === 'done'
                  ? 'bg-leaf-soft text-leaf'
                  : 'bg-surface-2 text-muted'
            }`}
          >
            {step.state === 'done' ? <Check className="h-4 w-4" aria-hidden="true" /> : step.number}
          </span>
          <span className="font-extrabold">{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

function GradeStrip({ draft, currentModes }) {
  return (
    <div>
      <div className="grid grid-cols-6 gap-1.5" aria-label="Grade-by-grade impact">
        {draft.board.decisions.map((decision) => {
          const meta = modeMeta(decision.mode);
          const changed = currentModes.get(decision.grade) !== decision.mode;
          return (
            <div
              key={decision.grade}
              title={`${classLabel(decision.grade)}: ${meta.label}${changed ? ' (changed)' : ''}`}
              className={`rounded-xl border px-1 py-2 text-center ${
                changed ? 'border-accent bg-accent-soft' : 'border-line bg-surface-2'
              }`}
            >
              <span className={`mx-auto block h-2.5 w-2.5 rounded-full ${meta.dot}`} />
              <span className="mt-1 block text-[11px] font-extrabold">{roman(decision.grade)}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted">
        Outlined grades change on publish. Colour shows the new mode; the table below carries the
        exact before-and-after wording.
      </p>
    </div>
  );
}

export default function AdminPage({ view = 'review' }) {
  const { board, loading, loadError, refresh, applyBoard, history } = useOutletContext();
  const [draft, setDraft] = useState(null);
  const [lastInput, setLastInput] = useState(null);
  const [previewing, setPreviewing] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState(null);
  const [stale, setStale] = useState(false);
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInput = useRef(null);
  const previewSequence = useRef(0);

  const publishedId = TIMELINE.find((step) => step.date === board?.asOf)?.id;
  const draftStale = Boolean(stale || (draft && board && draft.baseRevision !== board.revision));

  async function runPreview(input) {
    const sequence = ++previewSequence.current;
    setDraft(null);
    setLastInput(null);
    setPreviewing(input.sampleId ?? 'upload');
    setError(null);
    setStale(false);
    try {
      const result = await api.preview({ ...input, role: 'admin' });
      if (sequence !== previewSequence.current) return;
      setDraft(result);
      setLastInput(input);
    } catch (previewError) {
      if (sequence === previewSequence.current) setError(previewError);
    } finally {
      if (sequence === previewSequence.current) setPreviewing(null);
    }
  }

  async function publish() {
    if (!draft || publishing || draftStale) return;
    setPublishing(true);
    setError(null);
    try {
      const published = await api.publish({
        draftId: draft.draftId,
        baseRevision: draft.baseRevision,
        role: 'admin',
      });
      applyBoard(published);
      setDraft(null);
      setLastInput(null);
      toast.success('Advisory published. Parents now see the update.');
    } catch (publishError) {
      setError(publishError);
      if (publishError.code === 'STALE_DRAFT') setStale(true);
    } finally {
      setPublishing(false);
    }
  }

  async function refreshAndRepreview() {
    await refresh();
    if (lastInput) await runPreview(lastInput);
  }

  async function reset() {
    setResetting(true);
    setError(null);
    try {
      const restored = await api.reset('admin');
      applyBoard(restored);
      setDraft(null);
      setLastInput(null);
      setStale(false);
      setConfirmReset(false);
      toast.success('Earlier advisory restored.');
    } catch (resetError) {
      setError(resetError);
    } finally {
      setResetting(false);
    }
  }

  function chooseFile(selected) {
    setFileError(null);
    if (!selected) return setFile(null);
    if (!selected.name.toLowerCase().endsWith('.pdf') && selected.type !== 'application/pdf') {
      setFile(null);
      return setFileError('Choose a PDF file.');
    }
    if (selected.size > MAX_FILE_BYTES) {
      setFile(null);
      return setFileError(`This file is ${formatBytes(selected.size)}. The limit is 15 MiB.`);
    }
    setFile(selected);
  }

  if (loading && !board) {
    return (
      <section aria-busy="true" aria-label="Loading the admin view">
        <div className="skeleton h-64 w-full" />
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="skeleton h-96 w-full" />
          <div className="skeleton h-96 w-full" />
        </div>
      </section>
    );
  }

  if (!board) {
    return (
      <section className="panel mx-auto max-w-2xl p-6 sm:p-8">
        <h1 className="text-3xl font-extrabold">The admin view could not be loaded</h1>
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

  const currentModes = new Map(board.decisions.map((d) => [d.grade, d.mode]));
  const methodLabel =
    draft?.document.method === 'bedrock'
      ? 'AI-assisted extraction'
      : draft?.document.method === 'gemini'
        ? 'AI-assisted extraction'
        : draft?.document.method === 'reviewed_fixture'
          ? 'Verified circular'
          : draft?.document.method;

  return (
    <section>
      {view === 'overview' && (
        <>
          <div className="border-b border-line pb-5">
            <p className="text-xs font-extrabold tracking-widest text-primary-text">
              ADMINISTRATION
            </p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight">Overview</h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
              Current published advisory, circular status, and the next administrative action.
            </p>
          </div>
          <div className="hero-panel mt-6">
            <div className="hero-content grid gap-8 px-6 py-8 sm:px-9 sm:py-10 lg:grid-cols-[1fr_360px] lg:items-end">
              <div>
                <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold tracking-wide text-[#ffe1a8]">
                  <span className="status-dot h-2 w-2 rounded-full bg-accent" />
                  ADMINISTRATOR REVIEW
                </p>
                <h1 className="mt-5 max-w-2xl font-display text-4xl leading-[1.03] font-bold tracking-tight sm:text-5xl lg:text-6xl">
                  Review evidence. Then publish.
                </h1>
                <p className="mt-4 max-w-xl text-base leading-relaxed text-[#d8eee5] sm:text-lg">
                  A preview never changes the family view. Parents see a new advisory only after a
                  deliberate publish.
                </p>
              </div>

              <aside className="rounded-3xl bg-surface p-5 text-ink shadow-xl">
                <p className="text-xs font-extrabold tracking-wide text-muted">
                  CURRENTLY PUBLISHED
                </p>
                <p className="mt-2 text-3xl font-extrabold">{formatDate(board.asOf)}</p>
                <ol className="mt-4 space-y-2" aria-label="Circular timeline">
                  {TIMELINE.map((step) => {
                    const evidenceIds = new Set(
                      board.decisions.flatMap((decision) =>
                        decision.evidence.map((item) => String(item.id)),
                      ),
                    );
                    const state =
                      step.date === board.asOf
                        ? 'Now showing'
                        : evidenceIds.has(step.id)
                          ? 'Used as evidence'
                          : step.date < board.asOf
                            ? 'Not published'
                            : 'Not yet';
                    const Icon =
                      state === 'Used as evidence'
                        ? Check
                        : state === 'Now showing'
                          ? CircleDot
                          : Clock3;
                    return (
                      <li
                        key={step.id}
                        className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${
                          state === 'Now showing' ? 'bg-primary text-white' : 'bg-surface-2'
                        }`}
                      >
                        <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <strong className="block text-sm">
                            {formatDate(step.date)} · Circular {step.id}
                          </strong>
                          <span
                            className={`text-xs ${state === 'Now showing' ? 'text-white/85' : 'text-muted'}`}
                          >
                            {step.label}
                          </span>
                        </span>
                        <span className="text-xs font-extrabold">{state}</span>
                      </li>
                    );
                  })}
                </ol>
                <button
                  type="button"
                  onClick={refresh}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-extrabold hover:border-primary"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Refresh publication
                </button>
              </aside>
            </div>
          </div>

          <div className="panel mt-6 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="font-extrabold">Published instruction by class</h2>
                <p className="mt-1 text-sm text-muted">Effective from {formatDate(board.asOf)}.</p>
              </div>
              <Link
                to="/admin/review"
                className="rounded-lg bg-primary px-4 py-2.5 text-sm font-extrabold text-white"
              >
                Review next circular
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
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
                        <td className="px-5 py-3 text-muted">
                          {decision.evidence
                            .map((item) => `Circular ${item.id}, page ${item.page}`)
                            .join(' → ')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {view === 'review' && (
        <>
          <div className="border-b border-line pb-5">
            <p className="text-xs font-extrabold tracking-widest text-primary-text">
              ADMINISTRATION
            </p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
              Review evidence. Then publish.
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
              A preview never changes the family view. Parents see a new advisory only after a
              deliberate publish.
            </p>
          </div>
          <Workflow draft={draft} stale={draftStale} />

          {error && (
            <div
              role="alert"
              className="mt-5 flex gap-3 rounded-2xl border border-rust bg-rust-soft px-4 py-3.5"
            >
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-rust" aria-hidden="true" />
              <div>
                <p className="font-extrabold text-rust">
                  {error.status ? `${error.status} · ` : ''}
                  {error.code}
                </p>
                <p className="mt-0.5 text-sm leading-relaxed">{error.message}</p>
                <Verification report={error.report} />
                {draftStale && lastInput && (
                  <button
                    type="button"
                    onClick={refreshAndRepreview}
                    disabled={previewing !== null}
                    className="mt-2.5 rounded-xl bg-[#c23424] px-3.5 py-2 text-sm font-extrabold text-white hover:brightness-110 disabled:opacity-50"
                  >
                    Refresh and preview again
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mt-5 grid items-start gap-5 lg:grid-cols-[0.92fr_1.08fr]">
            <section className="panel p-5 sm:p-6" aria-labelledby="choose-circular">
              <p className="text-xs font-extrabold tracking-wide text-primary-text">STEP 1</p>
              <h2 id="choose-circular" className="mt-1 text-2xl font-extrabold">
                Next official circular
              </h2>
              <p className="mt-1.5 leading-relaxed text-muted">
                Select an available circular, or upload the official PDF.
              </p>

              <div className="mt-5 space-y-3">
                {SAMPLES.map((sample) => {
                  const alreadyPublished = sample.date <= board.asOf;
                  const busy = previewing === sample.id;
                  const selected = draft?.document.id === sample.id && !draftStale;
                  return (
                    <button
                      key={sample.id}
                      type="button"
                      disabled={alreadyPublished || previewing !== null || publishing}
                      onClick={() => runPreview({ sampleId: sample.id })}
                      className={`group flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
                        selected
                          ? 'border-primary bg-leaf-soft shadow-sm'
                          : 'border-line bg-surface-2 hover:-translate-y-0.5 hover:border-primary hover:shadow-md'
                      }`}
                    >
                      <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-primary font-mono text-white">
                        <span className="text-[10px] font-bold tracking-wide">CIRCULAR</span>
                        <strong className="text-lg leading-none">{sample.id}</strong>
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="block">
                          {sample.title} · {formatDate(sample.date)}
                        </strong>
                        <span className="mt-0.5 block text-sm leading-relaxed text-muted">
                          {alreadyPublished
                            ? sample.date === board.asOf
                              ? 'Currently published.'
                              : 'Older than the current advisory; cannot be published now.'
                            : sample.description}
                        </span>
                      </span>
                      {busy ? (
                        <LoaderCircle
                          className="h-5 w-5 shrink-0 animate-spin text-primary-text"
                          aria-hidden="true"
                        />
                      ) : (
                        <ArrowRight
                          className="h-5 w-5 shrink-0 text-primary-text transition-transform group-hover:translate-x-1"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 border-t border-line pt-5">
                <h3 className="font-extrabold">Upload the official PDF</h3>
                <p className="mt-1 text-sm text-muted">
                  Maximum 15 MiB. Upload an approved original circular.
                </p>
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragActive(false);
                    chooseFile(event.dataTransfer.files?.[0] ?? null);
                  }}
                  className={`mt-3 rounded-2xl border-2 border-dashed p-4 transition-colors ${
                    dragActive ? 'border-primary bg-leaf-soft' : 'border-line bg-surface-2'
                  }`}
                >
                  <input
                    ref={fileInput}
                    id="circular-upload"
                    type="file"
                    accept="application/pdf,.pdf"
                    className="sr-only"
                    onChange={(event) => {
                      chooseFile(event.target.files?.[0] ?? null);
                      event.target.value = '';
                    }}
                  />
                  {file ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <FileUp className="h-6 w-6 text-primary-text" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-extrabold">{file.name}</p>
                        <p className="text-sm text-muted">
                          {formatBytes(file.size)} · ready to preview
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFile(null)}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-sm font-bold text-muted hover:bg-rust-soft hover:text-rust"
                      >
                        <X className="h-4 w-4" aria-hidden="true" /> Remove
                      </button>
                    </div>
                  ) : (
                    <label
                      htmlFor="circular-upload"
                      className="flex cursor-pointer items-center gap-3"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-primary-text shadow-sm">
                        <FileUp className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span>
                        <strong className="block">Drop the PDF here or choose a file</strong>
                        <span className="text-sm text-muted">
                          A filename alone never qualifies a document.
                        </span>
                      </span>
                    </label>
                  )}
                </div>
                {fileError && (
                  <p role="alert" className="mt-2 text-sm font-bold text-rust">
                    {fileError}
                  </p>
                )}
                <button
                  type="button"
                  disabled={!file || previewing !== null || publishing}
                  onClick={() => runPreview({ file })}
                  className="mt-3 inline-flex min-w-40 items-center justify-center gap-2 rounded-xl border border-primary px-4 py-2.5 text-sm font-extrabold text-primary-text transition-colors hover:bg-leaf-soft disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {previewing === 'upload' ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileUp className="h-4 w-4" aria-hidden="true" />
                  )}
                  {previewing === 'upload' ? 'Reading…' : 'Preview upload'}
                </button>
              </div>
            </section>

            {!draft ? (
              <section className="panel flex min-h-[430px] flex-col items-center justify-center p-8 text-center">
                <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-leaf-soft text-primary-text">
                  <FileSearch className="h-8 w-8" aria-hidden="true" />
                </span>
                <h2 className="mt-5 text-3xl font-extrabold">No draft open</h2>
                <p className="mt-2 max-w-md leading-relaxed text-muted">
                  Preview a circular to see exactly which classes change, which retain their earlier
                  instruction, and which still need school confirmation.
                </p>
                <div className="mt-6 grid w-full max-w-md grid-cols-3 gap-2 text-center text-xs font-extrabold">
                  <span className="rounded-2xl bg-surface-2 px-2 py-3">12 grades compared</span>
                  <span className="rounded-2xl bg-surface-2 px-2 py-3">Evidence retained</span>
                  <span className="rounded-2xl bg-surface-2 px-2 py-3">Parents unchanged</span>
                </div>
                {publishedId === '1071' && (
                  <p className="mt-6 rounded-2xl bg-leaf-soft px-4 py-3 text-sm font-semibold text-leaf">
                    All twelve classes are resolved in the current advisory.
                  </p>
                )}
              </section>
            ) : (
              <section className="panel overflow-hidden" aria-label="Draft impact">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-5 sm:px-6">
                  <div>
                    <p className="text-xs font-extrabold tracking-wide text-primary-text">
                      STEP 2 · REVIEW
                    </p>
                    <h2 className="mt-1 text-3xl font-extrabold">Circular {draft.document.id}</h2>
                    <p className="mt-1 text-sm text-muted">
                      {formatDate(draft.document.date)} · {methodLabel} · ready for review
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1.5 text-xs font-extrabold ${
                      draftStale ? 'bg-rust-soft text-rust' : 'bg-ochre-soft text-ochre'
                    }`}
                  >
                    {draftStale ? 'OUTDATED — DO NOT PUBLISH' : 'READY FOR REVIEW'}
                  </span>
                </div>

                <div className="px-5 py-5 sm:px-6">
                  <Verification report={draft.report} />
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-2xl bg-navy-soft px-2 py-4 text-navy">
                      <strong className="block text-3xl font-extrabold">
                        {draft.diff.changedGrades.length}
                      </strong>
                      <span className="text-xs font-extrabold">CHANGED</span>
                    </div>
                    <div className="rounded-2xl bg-leaf-soft px-2 py-4 text-leaf">
                      <strong className="block text-3xl font-extrabold">
                        {draft.diff.unchangedGrades.length}
                      </strong>
                      <span className="text-xs font-extrabold">RETAINED</span>
                    </div>
                    <div className="rounded-2xl bg-rust-soft px-2 py-4 text-rust">
                      <strong className="block text-3xl font-extrabold">
                        {draft.diff.reviewGrades.length}
                      </strong>
                      <span className="text-xs font-extrabold">NEEDS REVIEW</span>
                    </div>
                  </div>

                  <div className="mt-5">
                    <GradeStrip draft={draft} currentModes={currentModes} />
                  </div>

                  <h3 className="mt-6 text-sm font-extrabold tracking-wide text-muted">
                    PROPOSED RULES
                  </h3>
                  <ul className="mt-2.5 space-y-2.5">
                    {draft.document.rules.map((rule, index) => {
                      const meta = modeMeta(
                        rule.mode === 'inherit' ? 'hybrid_where_feasible' : rule.mode,
                      );
                      return (
                        <li
                          key={index}
                          className="rounded-2xl border border-line bg-surface-2 px-4 py-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-extrabold">
                              {gradeRange(rule.grades)} —{' '}
                              {rule.mode === 'inherit'
                                ? `continue under Circular ${rule.ref}`
                                : meta.label}
                            </p>
                            <span
                              className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${meta.soft}`}
                            >
                              Page {rule.page}
                            </span>
                          </div>
                          <p className="mt-1 text-sm leading-relaxed text-muted">{rule.note}</p>
                        </li>
                      );
                    })}
                  </ul>

                  {draft.issues?.length > 0 && (
                    <div className="mt-4 rounded-2xl bg-rust-soft px-4 py-3">
                      <h3 className="font-extrabold text-rust">Issues to review</h3>
                      <ul className="mt-1 list-disc pl-5 text-sm">
                        {draft.issues.map((issue, index) => (
                          <li key={index}>{typeof issue === 'string' ? issue : issue.message}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="mt-5">
                    <EvidenceChain
                      evidence={[
                        {
                          id: draft.document.id,
                          page: draft.document.rules[0]?.page ?? 1,
                          note: 'Source document for this draft.',
                        },
                      ]}
                      documentUrl={draft.document.url}
                    />
                  </div>
                </div>

                <div className="border-t border-line bg-surface-2 px-5 py-5 sm:px-6">
                  <p className="text-xs font-extrabold tracking-wide text-primary-text">
                    STEP 3 · PUBLISH
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <HoldButton
                      onConfirm={publish}
                      busy={publishing}
                      busyLabel="Publishing…"
                      disabled={draftStale}
                      className="rounded-xl bg-[#117a4b] px-5 py-3 text-sm font-extrabold text-white shadow-sm hover:brightness-110"
                    >
                      Press and hold to publish
                    </HoldButton>
                    {draftStale && lastInput && (
                      <button
                        type="button"
                        onClick={refreshAndRepreview}
                        disabled={previewing !== null}
                        className="rounded-xl bg-[#c23424] px-4 py-3 text-sm font-extrabold text-white hover:brightness-110 disabled:opacity-50"
                      >
                        Refresh and preview again
                      </button>
                    )}
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-muted">
                    {draftStale
                      ? 'A newer advisory is already published. This draft cannot overwrite it.'
                      : 'Publishing checks for newer advisories first. An outdated draft cannot overwrite them.'}
                  </p>
                </div>
              </section>
            )}
          </div>

          {draft && (
            <section className="panel mt-5 overflow-hidden" aria-label="Grade comparison">
              <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-5 sm:px-6">
                <div>
                  <h2 className="text-2xl font-extrabold">All 12 classes, before and after</h2>
                  <p className="mt-1 text-sm text-muted">
                    Changed rows are highlighted. Source shows the evidence chain used for each
                    grade.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 text-sm">
                  <span>
                    <strong>Changed</strong>{' '}
                    <GradeChips grades={draft.diff.changedGrades} tone="bg-navy-soft text-navy" />
                  </span>
                  <span>
                    <strong>Review</strong>{' '}
                    <GradeChips grades={draft.diff.reviewGrades} tone="bg-rust-soft text-rust" />
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto border-t border-line">
                <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                  <thead className="bg-surface-2">
                    <tr className="border-b border-line">
                      <th scope="col" className="px-5 py-3">
                        Class
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Now published
                      </th>
                      <th scope="col" className="px-4 py-3">
                        After publish
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Change
                      </th>
                      <th scope="col" className="px-5 py-3">
                        Source
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {draft.board.decisions.map((decision) => {
                      const changed = currentModes.get(decision.grade) !== decision.mode;
                      const meta = modeMeta(decision.mode);
                      return (
                        <tr
                          key={decision.grade}
                          className={`border-b border-line last:border-0 ${changed ? 'bg-ochre-soft/55' : ''}`}
                        >
                          <th scope="row" className="px-5 py-3 font-extrabold">
                            {classLabel(decision.grade)}
                          </th>
                          <td className="px-4 py-3 text-muted">
                            {modeMeta(currentModes.get(decision.grade)).shortLabel}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-extrabold ${meta.soft}`}
                            >
                              <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
                              {meta.shortLabel}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-bold">
                            {changed ? 'Changed' : 'Retained'}
                          </td>
                          <td className="px-5 py-3 font-mono text-xs text-muted">
                            {decision.evidence
                              .map((item) => `${item.id} p.${item.page}`)
                              .join(' → ')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
      {(view === 'history' || view === 'settings') && (
        <div className="border-b border-line pb-5">
          <p className="text-xs font-extrabold tracking-widest text-primary-text">ADMINISTRATION</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight">
            {view === 'history' ? 'Publication history' : 'Settings'}
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            {view === 'history'
              ? 'Audit record of published and restored advisories.'
              : 'Administrative controls for the published advisory.'}
          </p>
        </div>
      )}
      <div className="mt-6 grid gap-5">
        {view === 'history' && (
          <section className="panel p-5 sm:p-6">
            <h2 className="text-xl font-extrabold">Publication history</h2>
            {apiMode === 'http' ? (
              <ServerHistory key={board.revision} />
            ) : (
              <>
                <p className="mt-1 text-sm text-muted">
                  Revisions this browser has observed. The server audit log remains authoritative.
                </p>
                {history?.length ? (
                  <ul className="mt-4 space-y-2">
                    {history.map((entry) => (
                      <li
                        key={entry.revision}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-surface-2 px-4 py-3 text-sm"
                      >
                        <strong>Revision {entry.revision}</strong>
                        <span>advisory dated {formatDate(entry.asOf)}</span>
                        <span className="ml-auto text-muted">
                          seen{' '}
                          {new Date(entry.at).toLocaleTimeString('en-IN', {
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 text-sm text-muted">
                    No publications seen in this browser yet.
                  </p>
                )}
              </>
            )}
            <p className="mt-4 text-sm text-muted">Parents see only the published advisory.</p>
          </section>
        )}
        {view === 'settings' && (
          <section className="panel p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-xl font-extrabold">
              <ShieldAlert className="h-5 w-5 text-accent" aria-hidden="true" />
              Advisory controls
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Restore the 13 December advisory if a publication needs to be withdrawn.
            </p>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="mt-4 rounded-xl border border-rust px-4 py-2.5 text-sm font-extrabold text-rust transition-colors hover:bg-rust-soft"
              >
                Restore earlier advisory…
              </button>
            ) : (
              <div className="mt-4 rounded-2xl border border-rust bg-rust-soft px-4 py-4">
                <p className="font-extrabold">Restore the Circular 1054 advisory?</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <HoldButton
                    onConfirm={reset}
                    busy={resetting}
                    busyLabel="Resetting…"
                    className="rounded-xl bg-[#c23424] px-4 py-2.5 text-sm font-extrabold text-white hover:brightness-110"
                  >
                    Press and hold to restore
                  </HoldButton>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-extrabold hover:border-primary"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </section>
  );
}
