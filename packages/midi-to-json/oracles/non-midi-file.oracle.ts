/**
 * Law `not a midi file`: for every byte string that is not a MIDI file (fewer
 * than 14 bytes, not starting with "MThd", a header length below 6, or an
 * event whose status byte the reader cannot use: F1 to F6, F8 to FE, or a
 * data byte with no status before it), `midiToJson` throws an Error naming
 * what it found: the number of bytes, the four characters, the length, or the
 * byte in hex.
 *
 * ```ts
 * midiToJson(bytes 'RIFF…') // → throws 'Unexpected characters "RIFF" found instead of "MThd"'
 * ```
 *
 * The histories each break one part of a valid file, written by `bytesOf` in
 * `shared.ts`.
 *
 * Limits: files with a wrong chunk length or a truncated event are not
 * generated. The four characters of a file that does not start with "MThd"
 * are printable ASCII.
 */

import { midiToJson } from '@midi-json-tools/midi-to-json';
import { type Bytes, chunk, header, track } from '@midi-json-tools/test-utils';
import {
  oracleProperty,
  pass,
  type Verdict,
  violation,
} from '@tanstack/oracles';
import fc from 'fast-check';
import {
  bytesOf,
  OWNS_NOTE,
  type Song,
  seen,
  songShape,
} from '~oracles/shared';

// The ways a byte string is not a MIDI file, each made from a valid file.
const NOT_MIDI = [
  'fewer than 14 bytes',
  'not MThd',
  'header length below 6',
  'unusable status byte',
] as const;
// Status bytes the reader cannot use: F1 to F6, F8 to FE (F0, F7, and FF
// start sysex, escape, and meta events), and data bytes with no status before.
const UNUSABLE_STATUS = [
  ...[
    0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf8, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd,
    0xfe,
  ],
  ...Array.from({ length: 128 }, (_, b) => b),
];

type NotMidi = { song: Song; variant: number; n: number; chars: string };

const printable = fc.integer({ min: 0x20, max: 0x7e }).map(
  (code) => String.fromCharCode(code),
  (char) => {
    if (typeof char !== 'string' || char.length !== 1) {
      throw new Error('not a character');
    }
    return char.charCodeAt(0);
  },
);
const hex = (byte: number) => byte.toString(16).toUpperCase().padStart(2, '0');
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function notMidi(h: NotMidi): {
  bytes: Bytes;
  kind: (typeof NOT_MIDI)[number];
  names: Array<string>;
} {
  const file = bytesOf(h.song);
  const kind = NOT_MIDI[h.variant % NOT_MIDI.length];
  switch (kind) {
    case 'fewer than 14 bytes': {
      const length = h.n % 14;
      return { bytes: file.slice(0, length), kind, names: [`\\b${length}\\b`] };
    }
    case 'not MThd': {
      const chars = h.chars === 'MThd' ? 'MThe' : h.chars;
      const bytes = [
        ...[...chars].map((c) => c.charCodeAt(0)),
        ...file.slice(4),
      ];
      return {
        bytes,
        kind,
        names: [
          literal(`Unexpected characters "${chars}" found instead of "MThd"`),
        ],
      };
    }
    case 'header length below 6': {
      const length = h.n % 6;
      return {
        bytes: [...file.slice(0, 7), length, ...file.slice(8)],
        kind,
        names: [literal(`length of ${length}`)],
      };
    }
    case 'unusable status byte': {
      const byte = UNUSABLE_STATUS[h.n % UNUSABLE_STATUS.length];
      const tracks = h.song.tracks.length;
      // The first track starts with the byte, where no status came before.
      const bytes = [
        ...header(h.song.format, Math.max(tracks, 1), h.song.division),
        ...chunk('MTrk', [0x00, byte, 0x00, 0x00]),
        ...h.song.tracks.slice(1).flatMap((steps) =>
          track(
            steps.map((s) => s.event),
            steps.map((s) => s.running),
          ),
        ),
      ];
      return { bytes, kind, names: [literal(`"${hex(byte)}"`)] };
    }
  }
}

oracleProperty({
  id: 'not a midi file',
  law: {
    statement:
      'For every byte string that is not a MIDI file (fewer than 14 bytes, not starting with "MThd", a header length below 6, or an event whose status byte the reader cannot use: F1 to F6, F8 to FE, or a data byte with no status before it), midiToJson throws an Error naming what it found: the number of bytes, the four characters as "Unexpected characters "…" found instead of "MThd"", the length, or the byte in hex in quotes.',
    authority:
      'packages/midi-to-json/src/index.spec.ts:16 (\'Unexpected characters "{\\n  " found instead of "MThd"\'). Decision by Andrew Angelle (GitHub andrewangelle), 2026-12-12: midiToJson throws an Error naming what it found for input that is not a MIDI file.',
    limits: `The four characters are printable ASCII. Wrong chunk lengths and truncated events are not generated. Owns ${OWNS_NOTE}.`,
  },
  owns: [
    'packages/midi-to-json/src/index.ts',
    'packages/midi-to-json/src/utils/parse-header-chunk.ts',
    'packages/midi-to-json/src/utils/parse-event.ts',
    'packages/midi-to-json/src/utils/parse-midi-event.ts',
  ],
  histories: {
    arbitrary: fc.record({
      song: fc.record(songShape),
      variant: fc.nat({ max: NOT_MIDI.length - 1 }),
      n: fc.nat({ max: 1000 }),
      chars: fc.tuple(printable, printable, printable, printable).map(
        (chars) => chars.join(''),
        (text) => {
          const chars = [...(text as string)];
          if (chars.length !== 4) {
            throw new Error('not four characters');
          }
          return chars as [string, string, string, string];
        },
      ),
    }),
    runs: 100,
    fixedSeeds: [1],
    states: [...NOT_MIDI, 'data byte with no status'],
    constructed: [
      ...NOT_MIDI.map((kind, variant) => ({
        name: kind,
        enters: [kind],
        // n = 1 picks F2 among the status bytes.
        build: (h: NotMidi): NotMidi => ({ ...h, variant, n: 1 }),
      })),
      {
        name: 'data byte with no status',
        enters: ['unusable status byte', 'data byte with no status'],
        build: (h: NotMidi): NotMidi => ({ ...h, variant: 3, n: 13 + 0x3c }),
      },
    ],
  },
  resolve: (h: NotMidi) => notMidi(h),
  model: (plan) => ({ isError: true, names: plan.names }),
  reached: (plan) => [
    plan.kind,
    ...(plan.kind === 'unusable status byte' &&
    plan.names[0].startsWith('"') &&
    /"[0-7][0-9A-F]"/.test(plan.names[0])
      ? ['data byte with no status']
      : []),
  ],
  driver: (plan, observe) => {
    try {
      observe('file', midiToJson(new Uint8Array(plan.bytes).buffer));
    } catch (error) {
      observe('error', {
        isError: error instanceof Error,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  },
  check: (_plan, trace, expected): Verdict => {
    const error = seen(trace, 'error') as
      | { isError: boolean; message: string }
      | undefined;
    if (error === undefined) {
      return violation(
        'error',
        'midiToJson returned instead of throwing',
        'not a midi file',
        { actual: seen(trace, 'file'), expected },
      );
    }
    if (!error.isError) {
      return violation(
        'error',
        'midiToJson threw something that is not an Error',
        'not a midi file',
        { actual: error, expected },
      );
    }
    const missing = expected.names.filter(
      (pattern) => !new RegExp(pattern).test(error.message),
    );
    return missing.length === 0
      ? pass
      : violation(
          'error',
          `the message does not name ${missing.join(' or ')}`,
          'not a midi file',
          { actual: error.message, expected },
        );
  },
  calibrations: [
    {
      name: 'the upper nibble in place of the byte',
      law: 'not a midi file',
      history: { constructed: 'unusable status byte' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'error'
            ? {
                ...o,
                value: {
                  isError: true,
                  message: 'Cannot parse a midi event with a type of "0F"',
                },
              }
            : o,
        ),
    },
  ],
});
