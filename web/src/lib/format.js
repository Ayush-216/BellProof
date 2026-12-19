const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function roman(grade) {
  return ROMAN[grade - 1] ?? String(grade);
}

export function classLabel(grade) {
  return `Class ${roman(grade)}`;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatDate(isoDate) {
  if (!isoDate) return '';
  const [year, month, day] = isoDate.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

// [1,2,3,4,5] -> "Classes I–V"; [1,2,4] -> "Classes I, II, IV"
export function gradeRange(grades) {
  if (!grades?.length) return '';
  const sorted = [...grades].sort((a, b) => a - b);
  const contiguous = sorted.every((grade, index) => index === 0 || grade === sorted[index - 1] + 1);
  if (contiguous && sorted.length > 2) {
    return `Classes ${roman(sorted[0])}–${roman(sorted[sorted.length - 1])}`;
  }
  const labels = sorted.map(roman);
  return `${sorted.length === 1 ? 'Class' : 'Classes'} ${labels.join(', ')}`;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
