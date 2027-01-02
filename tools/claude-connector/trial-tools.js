/* THROWAWAY. Tools on a test document, to find out whether the connector works from
   every Claude app inside Cloudflare's free limits. The real tools replace this. */

import { addDays, toISO } from '../../site/assets/coach/dates.js';
import { applyRows } from '../../site/assets/coach/build.js';
import { loadSeason, newSeason, startDraft } from '../../site/assets/coach/store.js';

export const trialTools = (store) => [
  {
    name: 'read_trial_note',
    description: 'Read the yootri test note. Use it when asked to test the yootri connection.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: async () => ({ note: (await store.read())?.value?.note || '(nothing written yet)' }),
  },
  {
    name: 'write_trial_note',
    description: 'Replace the yootri test note with new text. Use it when asked to test the yootri connection.',
    inputSchema: {
      type: 'object',
      properties: { note: { type: 'string', maxLength: 500 } },
      required: ['note'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async ({ note }) => {
      if (typeof note !== 'string' || !note.trim() || note.length > 500) throw new Error('note must be 1 to 500 characters of text.');
      const before = await store.read();
      await store.write({ note }, before?.version ?? null);
      return { saved: note };
    },
  },
  {
    /* As much work as the real season build will ever do in one request: a 30-week
       IRONMAN draft, made up, saved and read back, with one block of rows checked. */
    name: 'test_full_season',
    description: 'Check that the yootri server can handle a full-size season. It uses a made-up season and the test note, never the real plan.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async () => {
      const today = toISO(new Date());
      const saved = await store.read();
      let season = loadSeason(saved?.value?.season);
      if (!season?.draft || season.start < toISO(addDays(new Date(), -7))) {
        const date = toISO(addDays(new Date(), 30 * 7));
        season = startDraft(newSeason({ today, race: { type: 'ironman', date, expectedMinutes: 720 } }), today);
      }
      const rows = season.draft.sessions.filter((s) => s.workoutId).slice(15, 48)
        .map((s) => ({ id: s.id, workout: s.workoutId, ...(s.step != null ? { step: s.step + 1 } : {}) }));
      const { sessions, accepted } = applyRows(season, season.draft.sessions, rows, { today });
      await store.write({ note: saved?.value?.note ?? '', season: { ...season, draft: { ...season.draft, sessions } } }, saved?.version ?? null);
      return { weeks: season.weeks.length, sessions: sessions.length, rowsChecked: rows.length, rowsAccepted: accepted.length };
    },
  },
];
