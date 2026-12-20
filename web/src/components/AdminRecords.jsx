import { useEffect, useState } from 'react';
import { api } from '../api/client.js';

const labels = { seed: 'Initial advisory', publish: 'Published', reset: 'Restored earlier advisory' };

export function ServerHistory() {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    api.getHistory().then(
      (rows) => {
        if (active) setEvents(rows);
      },
      (err) => {
        if (active) setError(err.message);
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);
  if (error)
    return (
      <p role="alert" className="my-3 text-sm text-rust">
        {error}{' '}
        <button
          type="button"
          className="font-bold underline"
          onClick={() => {
            setError('');
            setAttempt((n) => n + 1);
          }}
        >
          Retry history
        </button>
      </p>
    );
  if (!events) return <p role="status">Loading history...</p>;
  return (
    <ul className="mt-4 max-h-80 space-y-2 overflow-auto">
      {events
        .slice()
        .reverse()
        .map((event) => (
          <li
            key={event.revision}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm"
          >
            <strong>Revision {event.revision}</strong>
            <span>
              {labels[event.action]} &middot; Circular {event.circularId}
            </span>
            <span className="ml-auto text-xs text-muted">
              {new Date(/Z$|[+-]\d\d:\d\d$/.test(event.createdAt) ? event.createdAt : event.createdAt.replace(' ', 'T') + 'Z').toLocaleString('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Asia/Kolkata',
              })}{' '}
              IST
            </span>
          </li>
        ))}
    </ul>
  );
}

export function Verification({ report }) {
  if (!report) return null;
  const blocked = report.status === 'REVIEW_REQUIRED';
  const checks = Object.entries(report.checks);
  return (
    <details
      open={blocked}
      className="mb-4 rounded-2xl border border-line bg-surface-2 p-4 text-sm"
    >
      <summary className="cursor-pointer font-extrabold">
        {blocked ? 'Extraction needs review' : 'Extraction verified for review'} &middot;{' '}
        {checks.filter(([, state]) => state === 'pass').length} checks passed
      </summary>
      {report.header?.supplied && (
        <p className="mt-3 font-semibold">The circular header was verified separately.</p>
      )}
      {report.findings.map((finding, i) => (
        <p key={i} className="mt-2 text-rust">
          {Number.isInteger(finding.grade) && 'Grade ' + finding.grade + ' - '}
          {finding.message}
        </p>
      ))}
      <ul className="my-3 flex flex-wrap gap-2">
        {checks.map(([name, state]) => (
          <li key={name} className="rounded-lg border border-line px-2 py-1 text-xs">
            {name} &middot; {state.replaceAll('_', ' ')}
          </li>
        ))}
      </ul>
      {report.evidence.map((item, i) => (
        <blockquote key={i} className="mt-3 border-l-2 border-line pl-3">
          <strong>
            Page {item.page} &middot; Grades {item.grades.join(', ')}
          </strong>
          <p className="mt-1 break-words">{item.quote ?? 'No matching source passage found.'}</p>
        </blockquote>
      ))}
    </details>
  );
}
