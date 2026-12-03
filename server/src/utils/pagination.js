/** Query-string parsing for list endpoints (page/pageSize/sort). */
import { z } from 'zod';

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.string().max(60).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

/**
 * @returns {{ page: number, pageSize: number, skip: number, take: number, sortBy?: string, sortOrder: 'asc'|'desc' }}
 */
export function toPrismaPagination({ page, pageSize, sortBy, sortOrder }) {
  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    take: pageSize,
    sortBy,
    sortOrder,
  };
}
