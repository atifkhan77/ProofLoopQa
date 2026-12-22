import type { TestCaseFilter, TestCasePageQuery, TestCaseSort } from '@/lib/api/test-cases';
import { AUTOMATION_STATUSES, PRIORITIES, TEST_TYPES } from './labels';

export const PAGE_SIZE = 50;

export const SORT_OPTIONS = [
  { value: 'createdAt-desc', label: 'Newest first' },
  { value: 'updatedAt-desc', label: 'Recently updated' },
  { value: 'tcId-asc', label: 'ID' },
  { value: 'title-asc', label: 'Title' },
  { value: 'priority-desc', label: 'Priority, high to low' },
] as const;

const ALLOWED: Record<string, readonly string[]> = {
  priority: PRIORITIES,
  testType: TEST_TYPES,
  automationStatus: AUTOMATION_STATUSES,
};
const FILTER_KEYS = ['q', 'priority', 'testType', 'automationStatus', 'requirementId', 'tag'] as const;

/** Filters from the page URL. Values the API would reject (edited or outdated links) are ignored. */
export function readFilter(params: URLSearchParams): TestCaseFilter {
  const entries = FILTER_KEYS.flatMap((key) => {
    const value = params.get(key)?.trim().slice(0, 100);
    return value && (!ALLOWED[key] || ALLOWED[key].includes(value)) ? [[key, value]] : [];
  });
  return Object.fromEntries(entries);
}

export const readSort = (params: URLSearchParams): string =>
  SORT_OPTIONS.find((option) => option.value === params.get('sort'))?.value ?? SORT_OPTIONS[0].value;

export const readPage = (params: URLSearchParams): number => {
  const page = Number(params.get('page'));
  return Number.isSafeInteger(page) && page > 1 && page < 100_000 ? page : 1;
};

export function toQuery(params: URLSearchParams): TestCasePageQuery {
  const [sort, order] = readSort(params).split('-') as [TestCaseSort, 'asc' | 'desc'];
  return { ...readFilter(params), sort, order, limit: PAGE_SIZE, offset: (readPage(params) - 1) * PAGE_SIZE };
}

/** Copy with one value set (or removed when empty). Everything but paging returns to page 1. */
export function withParam(params: URLSearchParams, key: string, value: string): URLSearchParams {
  const next = new URLSearchParams(params);
  if (key !== 'page') next.delete('page');
  if (value) next.set(key, value);
  else next.delete(key);
  return next;
}
