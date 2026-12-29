// Search-only folding: preserve the original spelling in stored records and UI.
// Latin accents (including decomposed Unicode) and French ligatures compare
// identically, without deleting meaningful combining marks in other scripts.
export const MAX_SEARCH_LENGTH = 200;
export const normalizeSearchText = value => typeof value === 'string'
  ? value.trim().normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
      .normalize('NFC').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
  : '';

const escapeLiteral = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Precompute the Latin diacritic equivalents once. The matcher operates on
// the existing MongoDB strings; no migration or lossy data rewrite is needed.
const equivalents = new Map([...Array.from('abcdefghijklmnopqrstuvwxyz', c => [c, new Set([c])]), ['oe', new Set(['œ'])], ['ae', new Set(['æ'])]]);
for (const [start, end] of [[0x00c0, 0x024f], [0x1e00, 0x1eff]]) {
  for (let cp = start; cp <= end; cp++) {
    const char = String.fromCodePoint(cp);
    const folded = normalizeSearchText(char);
    if (equivalents.has(folded) && Array.from(char).length === 1) equivalents.get(folded).add(char);
  }
}
// Combining accents are disjoint from the following literal Latin letter,
// so the fixed classes cannot turn user input into an arbitrary regex.
const marks = '[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]*';
const latinPattern = new Map([...equivalents].map(([base, chars]) => [
  base, `[${[...chars].join('')}]${marks}`
]));
const letter = char => latinPattern.get(char) || escapeLiteral(char);

export function buildSearchRegex(value, { exact = false } = {}) {
  if (typeof value !== 'string' || value.length > MAX_SEARCH_LENGTH || value.includes('\0')) return null;
  const normalized = normalizeSearchText(value);
  if (!normalized) return null;
  const chars = Array.from(normalized);
  let pattern = '';
  for (let i = 0; i < chars.length; i++) {
    const pair = chars[i] + (chars[i + 1] || '');
    if (pair === 'oe' || pair === 'ae') {
      pattern += `(?:${letter(chars[i])}${letter(chars[i + 1])}|${latinPattern.get(pair)})`;
      i++;
    } else {
      pattern += letter(chars[i]);
    }
  }
  return new RegExp(exact ? `^${pattern}$` : pattern, 'i');
}

// Version only search-bearing cache entries; preserve all other filters,
// pagination and the surrounding request's user/country scope.
export function normalizeSearchCacheQuery(query = {}) {
  const normalized = {...query};
  let changed = false;
  for (const name of ['q', 'search', 'category']) {
    if (typeof query[name] === 'string' && query[name].length <= MAX_SEARCH_LENGTH && query[name].trim()) {
      normalized[name] = normalizeSearchText(query[name]);
      changed = true;
    }
  }
  return changed ? {...normalized, _searchSemantics: 'latin-v1', ...(normalized.category ? { _categoryBrowse: 'v2' } : {})} : normalized;
}
