/**
 * Law `chunks`: for every file that `parse` covers, with chunks of unknown type
 * before, between, or after its tracks, and a header longer than six bytes,
 * `midiToJson` returns what it returns for the file without them. The
 * specification says readers must skip chunks they do not know and honor the
 * header's length.
 *
 * ```ts
 * midiToJson(file(events, { unknownChunks, longerHeader })) // → the same JSON as without them
 * ```
 *
 * A reader that stops at a chunk it does not know, or at a header longer than
 * six bytes, refuses files that other software writes.
 *
 * The model, `expectedOf`, and the driver, `read`, are shared in
 * `midi-to-json.oracle.ts`. The constructed history reaches unknown chunks
 * before and after the tracks with a longer header.
 *
 * Limits: unknown chunk types starting with "M" are not generated.
 */

import { differs, oracleProperty, pass, type Verdict } from '@tanstack/oracles';
import fc from 'fast-check';
import {
  bytesOf,
  type Container,
  expectedOf,
  OWNS_NOTE,
  read,
  seen,
  songShape,
} from '~oracles/shared';

const byteArb = fc.integer({ min: 0, max: 255 });
const letter = (from: string) => fc.constantFrom(...from);
const LETTERS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

// A chunk type of four ASCII characters; none starting with "M" collides with MThd or MTrk.
const alienArb = fc.record({
  id: fc
    .tuple(
      letter(LETTERS.replace('M', '')),
      letter(LETTERS),
      letter(LETTERS),
      letter(LETTERS),
    )
    .map(
      (chars) => chars.join(''),
      (id) => {
        const chars = [...(id as string)];
        if (chars.length !== 4) {
          throw new Error('not a chunk type');
        }
        return chars as [string, string, string, string];
      },
    ),
  data: fc.array(byteArb, { maxLength: 8 }),
});

oracleProperty({
  id: 'chunks',
  law: {
    statement:
      'For every file that `parse` covers, with chunks of unknown type before, between, or after its tracks and a header longer than six bytes, midiToJson returns what it returns for the file without them.',
    authority:
      'The SMF 1.0 specification ("Chunks": readers skip chunk types they do not know; "Header chunk": honor the length, even if it is longer than 6). Decision by Andrew Angelle (GitHub andrewangelle), 2026-12-12: skip unknown chunks and honor longer headers.',
    limits: `Unknown chunk types starting with "M" are not generated. Owns ${OWNS_NOTE}.`,
  },
  owns: [
    'packages/midi-to-json/src/index.ts',
    'packages/midi-to-json/src/utils/parse-header-chunk.ts',
    'packages/midi-to-json/src/utils/parse-track-chunk.ts',
  ],
  histories: {
    arbitrary: fc.record({
      ...songShape,
      headerExtra: fc.array(byteArb, { maxLength: 6 }),
      aliens: fc.array(
        fc.record({ before: fc.nat({ max: 4 }), alien: alienArb }),
        { maxLength: 3 },
      ),
    }),
    runs: 100,
    fixedSeeds: [1],
    states: [
      'unknown chunk before the first track',
      'unknown chunk after the last track',
      'longer header',
    ],
    constructed: [
      {
        name: 'unknown chunks around the tracks, longer header',
        enters: [
          'unknown chunk before the first track',
          'unknown chunk after the last track',
          'longer header',
        ],
        build: (c: Container): Container => ({
          ...c,
          tracks: c.tracks.length > 0 ? c.tracks : [[]],
          headerExtra: [0, 1],
          aliens: [
            { before: 0, alien: { id: 'XFIH', data: [1, 2, 3] } },
            { before: 4, alien: { id: 'XFKM', data: [] } },
          ],
        }),
      },
    ],
  },
  model: (c) => expectedOf(c),
  reached: (c) => [
    ...(c.headerExtra.length > 0 ? ['longer header'] : []),
    ...(c.tracks.length > 0 && c.aliens.some((a) => a.before === 0)
      ? ['unknown chunk before the first track']
      : []),
    ...(c.tracks.length > 0 && c.aliens.some((a) => a.before >= c.tracks.length)
      ? ['unknown chunk after the last track']
      : []),
  ],
  driver: (c, observe) => read(bytesOf(c, c.headerExtra, c.aliens), observe),
  check: (_c, trace, expected): Verdict =>
    differs(
      'file',
      'chunks',
      seen(trace, 'file') ?? { threw: seen(trace, 'error') },
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: 'an unknown chunk read as an empty track',
      law: 'chunks',
      history: {
        constructed: 'unknown chunks around the tracks, longer header',
      },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'file') {
            return o;
          }
          const file = structuredClone(o.value) as { tracks: Array<unknown> };
          file.tracks.unshift([]);
          return { ...o, value: file };
        }),
    },
  ],
});
