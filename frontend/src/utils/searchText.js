// Keep the visible search input unchanged; fold only comparisons/cache keys.
// Mirrors the backend's search-only Latin normalization.
const foldSearchText = value => typeof value === 'string'
  ? value.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
      .normalize('NFC').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
  : '';
export const normalizeSearchText = value => foldSearchText(typeof value === 'string' ? value.trim() : '');

export const matchesSearchText = (value, query) =>
  normalizeSearchText(value).includes(normalizeSearchText(query));

// Map the folded search positions back to the original characters. This keeps
// accents and ligatures intact when highlighting a found title.
export function splitSearchHighlights(text, query) {
  if (typeof text !== 'string') return [];
  const term = normalizeSearchText(query);
  if (!term) return [{ text, match: false }];
  let folded = '';
  const offsets = [];
  for (const segment of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const value = foldSearchText(segment[0]);
    folded += value;
    for (let i = 0; i < value.length; i++) offsets.push([segment.index, segment.index + segment[0].length]);
  }
  const parts = [];
  let cursor = 0, from = 0;
  while (from < folded.length) {
    const at = folded.indexOf(term, from);
    if (at < 0) break;
    const start = offsets[at][0], end = offsets[at + term.length - 1][1];
    from = at + term.length;
    if (start < cursor) continue;
    if (start > cursor) parts.push({text:text.slice(cursor,start),match:false});
    parts.push({text:text.slice(start,end),match:true});
    cursor = end;
  }
  if (cursor < text.length) parts.push({text:text.slice(cursor),match:false});
  return parts.length ? parts : [{ text, match:false }];
}

// Version only text-search snapshots so a previously cached zero-result
// spelling cannot survive the new matching semantics.
export const searchSnapshotTerm = value => {
  const term = normalizeSearchText(value);
  return term ? `latin-v1:${encodeURIComponent(term)}` : 'none';
};
