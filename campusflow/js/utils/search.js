// PostgREST `or=(…)` filters are comma/parenthesis delimited, and ilike treats % and _ as wildcards.
// Strip everything that could change the filter's structure before interpolating user text.
export const sanitizeSearch = (term) => String(term ?? '').replace(/[,()%*_\\"'`;:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
