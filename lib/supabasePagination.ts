export interface PagedQueryResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

export interface FetchAllPagedOptions {
  pageSize?: number;
  maxPages?: number;
  label?: string;
}

/**
 * Esegue automaticamente tutte le pagine `.range(from, to)` superando il tetto
 * predefinito di 1.000 righe per risposta di PostgREST / Supabase.
 */
export async function fetchAllPaged<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PagedQueryResult<T>>,
  options?: FetchAllPagedOptions,
): Promise<T[]> {
  const pageSize = Math.min(1000, Math.max(50, options?.pageSize ?? 1000));
  const maxPages = Math.min(100, Math.max(1, options?.maxPages ?? 50));
  const label = options?.label || "Supabase paged query";

  const rows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);

    if (error) {
      console.error(`[${label}] Errore paginazione (pagina ${page}):`, error.message);
      if (rows.length === 0) return [];
      break;
    }

    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }

  return rows;
}
