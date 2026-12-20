import { CircleHelp, Laptop, School, Split } from 'lucide-react';

// Plain-English labels for the four frozen decision modes. The hybrid label
// keeps the feasibility condition in full, as the brief requires. Colour is
// always paired with an icon and words; it never carries the meaning alone.
export const MODES = {
  online_only: {
    label: 'Online only',
    shortLabel: 'Online only',
    action: 'Keep your child at home and join classes online.',
    icon: Laptop,
    band: 'bg-[#0b6391] text-white',
    soft: 'bg-navy-soft text-navy',
    dot: 'bg-[#0b6391]',
    ring: 'border-[#0b6391]',
  },
  hybrid_where_feasible: {
    label: 'Hybrid where online learning is feasible',
    shortLabel: 'Hybrid (where feasible)',
    action:
      'Follow the school’s hybrid arrangement for this class where online learning is feasible.',
    icon: Split,
    band: 'bg-[#9a6200] text-white',
    soft: 'bg-ochre-soft text-ochre',
    dot: 'bg-[#c07f00]',
    ring: 'border-[#c07f00]',
  },
  in_person: {
    label: 'In person',
    shortLabel: 'In person',
    action: 'Send your child to school as usual.',
    icon: School,
    band: 'bg-[#117a4b] text-white',
    soft: 'bg-leaf-soft text-leaf',
    dot: 'bg-[#117a4b]',
    ring: 'border-[#117a4b]',
  },
  needs_review: {
    label: 'Needs review — check with the school',
    shortLabel: 'Needs review',
    action: 'Do not assume physical attendance. Check with the school first.',
    icon: CircleHelp,
    band: 'bg-[#c23424] text-white',
    soft: 'bg-rust-soft text-rust',
    dot: 'bg-[#c23424]',
    ring: 'border-[#c23424]',
  },
};

export function modeMeta(mode) {
  return MODES[mode] ?? MODES.needs_review;
}

// Official source URLs from data/bellproof.json, keyed by circular ID.
// Evidence in API responses carries only the ID, so the web app resolves
// the link here; a document URL in a preview response takes precedence.
export const SOURCE_URLS = {
  1054: 'https://www.edudel.nic.in/upload/upload_2025_26/1054_dt_13122025a.pdf',
  1056: 'https://edudel.nic.in/upload/upload_2025_26/1056_dt_15122025.pdf',
  1071: 'https://edudel.nic.in/upload/upload_2025_26/1071_dt_24122025.PDF',
};

export const SAMPLES = [
  {
    id: '1056',
    date: '2025-12-15',
    title: 'Circular 1056',
    description: 'Classes I–V move online; VI–XII continue under 1054.',
  },
  {
    id: '1071',
    date: '2025-12-24',
    title: 'Circular 1071',
    description: 'Classes I–V hybrid; VI–XII return in person.',
  },
];

export const TIMELINE = [
  { id: '1054', date: '2025-12-13', label: 'Initial instruction' },
  { id: '1056', date: '2025-12-15', label: 'Classes I–V online' },
  { id: '1071', date: '2025-12-24', label: 'Updated instruction' },
];
