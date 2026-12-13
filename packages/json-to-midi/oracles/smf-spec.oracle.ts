/**
 * Law `bytes`: for every MIDI-file JSON whose values all fit their fields,
 * `jsonToMidi` returns, without throwing, exactly the SMF 1.0 layout. Hex
 * payloads may use either case.
 *
 * ```ts
 * jsonToMidi(file) // → MThd(format, tracks, division), then per track MTrk: delta + full status byte + data, per event
 * ```
 *
 * A note number of 200 looks harmless: write it as the byte C8 and read it
 * back as the byte C8, and the round trip holds. But C8 has its top bit set,
 * and every other MIDI reader takes it for a program-change status. So the
 * round trip alone cannot judge the encoder; the bytes must also be the
 * specification's.
 *
 * The model is `fileBytes` from the SMF model, and the driver, `write`, is
 * shared in `shared.ts`. Constructed histories reach a four-byte delta, a
 * payload whose length needs two bytes, a file with no tracks, an F7 escape
 * event, lower-case hex, and the largest denominator (2^255).
 *
 * Limits: a string with a lone surrogate cannot be written as UTF-8, so it is
 * not generated. An event with the keys of two kinds, an event with keys of
 * no kind beside its own, an `endOfTrack` other than `true`, and a file of
 * more than 65535 tracks are not generated. A format-0 file with several
 * tracks is written as given.
 */

import {
  type Event,
  type File,
  fileArb,
  fileBytes,
} from '@midi-json-tools/test-utils';
import { differs, oracleProperty, pass, type Verdict } from '@tanstack/oracles';
import { boundary, fileStates, LONG_TEXT, seen, write } from '~oracles/shared';

const AUTHORITY_LAYOUT =
  'README.md:2 ("convert a binary MIDI file to JSON and back again"); the exact-byte fixture tests in packages/json-to-midi/src/index.spec.ts:9; the SMF 1.0 specification, adopted as authority by Andrew Angelle (GitHub andrewangelle), 2026-12-12.';

oracleProperty({
  id: 'bytes',
  law: {
    statement:
      'For every MIDI-file JSON whose values all fit their fields, jsonToMidi returns, without throwing, exactly the SMF 1.0 layout: MThd with length 6, the format, the number of tracks and the division; then per track MTrk with its length and, per event, the delta as a variable-length quantity and the event with its full status byte.',
    authority: AUTHORITY_LAYOUT,
    limits:
      'Lone surrogates, events with the keys of two kinds or of no kind beside their own, endOfTrack other than true, and more than 65535 tracks are not generated.',
  },
  owns: [
    'packages/json-to-midi/src/index.ts',
    'packages/json-to-midi/src/utils/encode-header-chunk.ts',
    'packages/json-to-midi/src/utils/encode-track-chunk.ts',
    'packages/json-to-midi/src/utils/join-array-buffers.ts',
    'packages/encode-midi-event/src/encode-midi-event.ts',
    'packages/encode-midi-event/src/utils/create-encode-midi-event.ts',
    'packages/encode-midi-event/src/utils/validate.ts',
    'packages/encode-midi-event/src/utils/encode-midi-meta-event-with-text.ts',
    'packages/encode-midi-event/src/utils/write-variable-length-quantity.ts',
    'packages/encode-midi-event/src/utils/join-array-buffers.ts',
    'packages/encode-midi-event/src/utils/create-array-buffer-with-data-view.ts',
    'packages/types/src/guards.ts',
  ],
  histories: {
    arbitrary: fileArb('any'),
    runs: 100,
    fixedSeeds: [1],
    states: [
      'no tracks',
      'four-byte delta',
      'payload of 128 bytes or more',
      'escape event',
      'lower-case hex',
      'largest denominator',
    ],
    measured: [
      'replacement character',
      'noteOn with velocity 0',
      'unknown meta event',
    ],
    constructed: [
      {
        name: 'no tracks',
        enters: ['no tracks'],
        build: (file: File): File => ({ ...file, tracks: [] }),
      },
      boundary('four-byte delta', {
        delta: 0x0fffffff,
        endOfTrack: true,
      } as Event),
      boundary('payload of 128 bytes or more', {
        delta: 0,
        lyric: LONG_TEXT,
      } as Event),
      boundary('escape event', { delta: 0, escape: 'F301' } as Event),
      boundary('lower-case hex', { delta: 0, sysex: 'f07e7f' } as Event),
      boundary('largest denominator', {
        delta: 0,
        timeSignature: {
          numerator: 4,
          denominator: 2 ** 255,
          metronome: 24,
          thirtyseconds: 8,
        },
      } as Event),
    ],
  },
  model: (file) => fileBytes(file),
  reached: (file) => fileStates(file),
  driver: (file, observe) => write(file, observe),
  check: (_file, trace, expected): Verdict =>
    differs(
      'bytes',
      'bytes',
      seen(trace, 'bytes') ?? { threw: seen(trace, 'error') },
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: 'a wrong last byte',
      law: 'bytes',
      history: { constructed: 'escape event' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'bytes'
            ? {
                ...o,
                value: [...(o.value as Array<number>).slice(0, -1), 0x7f],
              }
            : o,
        ),
    },
  ],
});
