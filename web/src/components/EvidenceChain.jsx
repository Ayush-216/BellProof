import { useState } from 'react';
import toast from 'react-hot-toast';
import { api, apiMode, s3DocumentsEnabled } from '../api/client.js';
import { ArrowUpRight, FileText } from 'lucide-react';
import { SOURCE_URLS } from '../lib/modes.js';

const linkClass =
  'mt-2 inline-flex items-center gap-1 text-sm font-extrabold text-primary-text underline decoration-2 underline-offset-3 hover:text-accent';

export function SourceDownload({ id }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const url = await api.sourceUrl(id);
      const link = document.createElement('a');
      link.href = url;
      link.rel = 'noreferrer';
      link.click();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className={linkClass} onClick={download} disabled={busy}>
      {busy ? 'Preparing download...' : 'Download the official circular'}
      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}

// Evidence newest first. An inherited decision shows both circulars: the
// one that refers back, then the one that set the rule.
export default function EvidenceChain({ evidence, documentUrl }) {
  if (!evidence?.length) {
    return (
      <p className="rounded-xl bg-rust-soft px-3 py-2.5 text-sm font-semibold text-rust">
        No supporting circular is available for this grade.
      </p>
    );
  }

  return (
    <ol className="relative space-y-3 before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-px before:bg-line">
      {evidence.map((item, index) => {
        const url = SOURCE_URLS[item.id] ?? documentUrl;
        return (
          <li key={`${item.id}-${index}`} className="relative flex gap-3">
            <span
              aria-hidden="true"
              className="z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-xs font-extrabold text-primary-text shadow-sm"
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1 rounded-2xl border border-line bg-surface px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-sm font-extrabold">
                <FileText className="h-4 w-4 text-primary-text" aria-hidden="true" />
                Circular {item.id}, page {item.page}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-muted">{item.note}</p>
              {apiMode === 'http' && s3DocumentsEnabled ? (
                <SourceDownload id={item.id} />
              ) : (
                url && (
                  <a href={url} target="_blank" rel="noreferrer" className={linkClass}>
                    Read the official circular
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
