/**
 * Law `invalid file`: for every input that is not a MIDI-file object (not an
 * object, a binary file, a division or format outside an unsigned 16-bit
 * integer, tracks that are not an array of arrays), `jsonToMidi` throws 'The
 * given JSON object seems to be invalid.'
 *
 * ```ts
 * jsonToMidi({ format: 0, tracks: [] }) // → throws 'The given JSON object seems to be invalid.'
 * ```
 *
 * The histories each break one part of a valid file. The driver, `write`, is
 * shared in `shared.ts`.
 *
 * Limits: a file of more than 65535 tracks is not generated.
 */

import { type File, fileArb, fileBytes } from '@midi-json-tools/test-utils';
import { differs, oracleProperty, pass, type Verdict } from '@tanstack/oracles';
import fc from 'fast-check';
import { seen, write } from '~oracles/shared';

// Inputs that are no MIDI-file object, each made from a valid file.
const NOT_FILES: ReadonlyArray<(file: File) => unknown> = [
  () => null,
  () => undefined,
  () => 42,
  () => 'MThd',
  () => [],
  (file) => new Uint8Array(fileBytes(file)).buffer,
  ({ division: _d, ...file }) => file,
  (file) => ({ ...file, division: -1 }),
  (file) => ({ ...file, division: 0x10000 }),
  (file) => ({ ...file, division: 96.5 }),
  (file) => ({ ...file, division: '96' }),
  ({ format: _f, ...file }) => file,
  (file) => ({ ...file, format: -1 }),
  (file) => ({ ...file, format: 0x10000 }),
  (file) => ({ ...file, format: Number.NaN }),
  ({ tracks: _t, ...file }) => file,
  (file) => ({ ...file, tracks: 'tracks' }),
  (file) => ({ ...file, tracks: [...file.tracks, 5] }),
  (file) => ({ ...file, tracks: [...file.tracks, null] }),
];
const INVALID_FILE = 'The given JSON object seems to be invalid.';

oracleProperty({
  id: 'invalid file',
  law: {
    statement:
      "For every input that is not a MIDI-file object (not an object, a binary file, a division or format that is not an unsigned 16-bit integer, or tracks that are not an array of arrays), jsonToMidi throws 'The given JSON object seems to be invalid.'",
    authority:
      'packages/json-to-midi/src/index.ts:20 and its test, packages/json-to-midi/src/index.spec.ts:28. Decision by Andrew Angelle (GitHub andrewangelle), 2026-12-12: every malformed top-level input throws this error.',
    limits: 'More than 65535 tracks is not generated.',
  },
  owns: [
    'packages/json-to-midi/src/index.ts',
    'packages/json-to-midi/src/utils/encode-header-chunk.ts',
  ],
  histories: {
    arbitrary: fc.record({
      file: fileArb('any'),
      variant: fc.nat({ max: NOT_FILES.length - 1 }),
    }),
    runs: 100,
    fixedSeeds: [1],
    states: ['binary file', 'division missing', 'track not an array'],
    measured: [
      'not an object',
      'division out of range',
      'format out of range',
      'format missing',
      'tracks missing',
      'tracks not an array',
    ],
    constructed: [
      {
        name: 'binary file',
        enters: ['binary file'],
        build: (h: { file: File; variant: number }) => ({ ...h, variant: 5 }),
      },
      {
        name: 'division missing',
        enters: ['division missing'],
        build: (h: { file: File; variant: number }) => ({ ...h, variant: 6 }),
      },
      {
        name: 'track not an array',
        enters: ['track not an array'],
        build: (h: { file: File; variant: number }) => ({ ...h, variant: 17 }),
      },
    ],
  },
  resolve: (h: { file: File; variant: number }) => ({
    input: NOT_FILES[h.variant](h.file),
    variant: h.variant,
  }),
  model: () => INVALID_FILE,
  reached: (plan) => [
    [
      'not an object',
      'not an object',
      'not an object',
      'not an object',
      'not an object',
      'binary file',
      'division missing',
      'division out of range',
      'division out of range',
      'division out of range',
      'division out of range',
      'format missing',
      'format out of range',
      'format out of range',
      'format out of range',
      'tracks missing',
      'tracks not an array',
      'track not an array',
      'track not an array',
    ][plan.variant],
  ],
  driver: (plan, observe) => write(plan.input, observe),
  check: (_plan, trace, expected): Verdict =>
    differs(
      'error',
      'invalid file',
      seen(trace, 'error') ?? { returned: seen(trace, 'bytes') },
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: 'a RangeError from the header',
      law: 'invalid file',
      history: { constructed: 'track not an array' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'error'
            ? { ...o, value: 'Offset is outside the bounds of the DataView' }
            : o,
        ),
    },
  ],
});
