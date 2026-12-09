import { z } from 'zod';

/** Printable day-by-day plan or routine (§12.1 calendarios/rutinas). */
export const CalendarSpec = z.object({
  title: z.string().min(3).max(120),
  subtitle: z.string().max(200).optional(),
  editionLabel: z.string().min(3).max(80),
  disclaimers: z.array(z.string().min(10).max(800)).max(4).default([]),
  /** How to use it, shown before the plan. */
  howTo: z.array(z.string().min(3).max(300)).min(1).max(8),
  /** Day-by-day plan (e.g. 30-day plan, weekly routine). */
  days: z
    .array(
      z.object({
        label: z.string().min(1).max(30), // "Día 1", "Lunes"
        title: z.string().min(1).max(80),
        tasks: z.array(z.string().min(1).max(160)).min(1).max(8),
      }),
    )
    .min(1)
    .max(120),
  /** Optional blank weekly tracker pages with these row labels (habits, meals…). */
  tracker: z
    .object({
      title: z.string().min(1).max(80),
      rows: z.array(z.string().min(1).max(40)).min(1).max(14),
      weeks: z.number().int().min(1).max(8),
    })
    .optional(),
});
export type CalendarSpec = z.infer<typeof CalendarSpec>;
