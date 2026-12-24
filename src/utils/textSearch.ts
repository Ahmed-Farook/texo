/** Where `term` appears in `text`, ignoring case. The same rule as the search in regular notes. */
export function findMatches(text: string, term: string): number[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return [];
  const haystack = text.toLowerCase();
  const found: number[] = [];
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) found.push(at);
  return found;
}
