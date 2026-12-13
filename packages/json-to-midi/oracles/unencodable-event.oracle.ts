/**
 * Law `unencodable event`: for every file with one entry that is no event
 * (not an object, or an object with no event's key), `jsonToMidi` throws a
 * message that says "event at index i of the track at index t" and the words
 * "Unencodable event".
 *
 * ```ts
 * jsonToMidi(fileWith({ delta: 5, nope: 1 })) // → throws naming the event's index and its track's
 * ```
 *
 * The histories take a valid file and replace one entry with something that
 * is no event. The driver, `write`, is shared in `shared.ts`.
 */

import { type Event, type File, fileArb } from '@midi-json-tools/test-utils';
import {
  oracleProperty,
  pass,
  type Verdict,
  violation,
} from '@tanstack/oracles';
import fc from 'fast-check';
import { position, replaced, seen, where, write } from '~oracles/shared';

// Entries that are no event: not an object, or an object with no event's key.
const NOT_EVENTS: ReadonlyArray<(delta: number) => unknown> = [
  () => null,
  () => 5,
  () => 'noteOn',
  () => [],
  (delta) => ({ delta }),
  (delta) => ({ delta, nope: 1 }),
];

type Unencodable = { file: File; track: number; index: number; entry: number };

oracleProperty({
  id: 'unencodable event',
  law: {
    statement:
      'For every MIDI-file JSON with one entry that is no event (not an object, or an object with no event\'s key), jsonToMidi throws an error whose message says "event at index i of the track at index t" and "Unencodable event".',
    authority:
      'Decisions by Andrew Angelle (GitHub andrewangelle), 2026-12-12: errors name the track and the event index, and say "Unencodable event" for an entry that is no event.',
    limits: 'Exactly one entry is broken per file.',
  },
  owns: [
    'packages/json-to-midi/src/index.ts',
    'packages/json-to-midi/src/utils/encode-track-chunk.ts',
    'packages/encode-midi-event/src/utils/create-encode-midi-event.ts',
    'packages/encode-midi-event/src/utils/validate.ts',
    'packages/types/src/guards.ts',
  ],
  // An array is rejected before the kind guards run: the same error, with
  // less work. The bound keeps that shortcut.
  work: { ratio: 1.01 },
  histories: {
    arbitrary: fc.record({
      file: fileArb('any', 1),
      track: fc.nat({ max: 63 }),
      index: fc.nat({ max: 63 }),
      entry: fc.nat({ max: NOT_EVENTS.length - 1 }),
    }),
    runs: 100,
    fixedSeeds: [1],
    states: ['not an object', 'no event key'],
    constructed: [
      {
        name: 'not an object',
        enters: ['not an object'],
        build: (h: Unencodable): Unencodable => ({ ...h, entry: 0 }),
      },
      {
        name: 'no event key in a later track',
        enters: ['no event key'],
        build: (h: Unencodable): Unencodable => ({
          ...h,
          file: {
            ...h.file,
            tracks: [
              ...h.file.tracks.slice(0, 3),
              [
                { delta: 0, endOfTrack: true } as Event,
                { delta: 0, endOfTrack: true } as Event,
              ],
            ],
          },
          track: Math.min(h.file.tracks.length, 3),
          index: 1,
          entry: 5,
        }),
      },
    ],
  },
  resolve: (h: Unencodable) => {
    const { t, i } = position(h.file, h.track, h.index);
    const entry = NOT_EVENTS[h.entry](h.file.tracks[t][i].delta);
    return { input: replaced(h.file, t, i, entry), t, i, entry };
  },
  model: (plan) => ({ names: [where(plan.t, plan.i), 'Unencodable event'] }),
  reached: (plan) =>
    typeof plan.entry === 'object' &&
    plan.entry !== null &&
    !Array.isArray(plan.entry)
      ? ['no event key']
      : ['not an object'],
  driver: (plan, observe) => write(plan.input, observe),
  check: (_plan, trace, expected): Verdict => {
    const message = seen(trace, 'error');
    if (typeof message !== 'string') {
      return violation(
        'error',
        'jsonToMidi returned instead of throwing',
        'unencodable event',
        { actual: seen(trace, 'bytes'), expected },
      );
    }
    const missing = expected.names.filter((name) => !message.includes(name));
    return missing.length === 0
      ? pass
      : violation(
          'error',
          `the message does not say ${missing.join(' or ')}`,
          'unencodable event',
          { actual: message, expected },
        );
  },
  calibrations: [
    {
      name: 'the original message, with the delta only',
      law: 'unencodable event',
      history: { constructed: 'no event key in a later track' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'error'
            ? { ...o, value: 'Unencodable event with a delta of "0".' }
            : o,
        ),
    },
    {
      name: 'a TypeError in place of the reason',
      law: 'unencodable event',
      history: { constructed: 'not an object' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'error'
            ? {
                ...o,
                value:
                  "Cannot encode the event at index 0 of the track at index 0. Cannot read properties of null (reading 'channelPrefix')",
              }
            : o,
        ),
    },
  ],
});
