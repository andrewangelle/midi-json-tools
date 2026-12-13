/**
 * Law `round trip`: for every MIDI-file JSON whose values all fit their
 * fields, with hex in upper case, `midiToJson(jsonToMidi(file))` deep-equals
 * the file, except that a noteOn with velocity 0 reads back as a noteOff.
 *
 * ```ts
 * midiToJson(jsonToMidi(file)) // → file, with a velocity-0 noteOn read back as noteOff
 * ```
 *
 * The README promises to convert "a binary MIDI file to JSON and back
 * again". A string with a replacement character, "�", must come back as it
 * was: the parser's Latin-1 fallback is for bytes that are not UTF-8.
 *
 * The model is the file itself, with each velocity-0 noteOn as the noteOff it
 * reads back as; the driver calls `jsonToMidi`, then `midiToJson`.
 * Constructed histories reach a four-byte delta, a payload whose length needs
 * two bytes, an F7 escape event, a replacement character, a velocity-0
 * noteOn, and an unknown meta event.
 *
 * Limits: upper-case hex is what `midiToJson` returns, so lower-case hex is
 * outside the round trip. A string with a lone surrogate cannot be written as
 * UTF-8, so it is not generated.
 */

import { jsonToMidi } from '@midi-json-tools/json-to-midi';
import { midiToJson } from '@midi-json-tools/midi-to-json';
import { type Event, fileArb, parsed } from '@midi-json-tools/test-utils';
import { differs, oracleProperty, pass, type Verdict } from '@tanstack/oracles';
import { boundary, fileStates, LONG_TEXT, seen } from '~oracles/shared';

oracleProperty({
  id: 'round trip',
  law: {
    statement:
      'For every MIDI-file JSON whose values all fit their fields, with hex in upper case, midiToJson(jsonToMidi(file)) deep-equals the file, except that a noteOn with velocity 0 reads back as a noteOff.',
    authority: `README.md:2 ("convert a binary MIDI file to JSON and back again"). Decision by Andrew Angelle (GitHub andrewangelle), 2026-12-12: text with a replacement character must come back unchanged, and a velocity-0 noteOn keeps reading back as noteOff.`,
    limits:
      'Lower-case hex comes back upper case, so it is not generated here. Lone surrogates are not generated.',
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
    'packages/midi-to-json/src/index.ts',
    'packages/midi-to-json/src/utils/parse-header-chunk.ts',
    'packages/midi-to-json/src/utils/parse-track-chunk.ts',
    'packages/midi-to-json/src/utils/parse-event.ts',
    'packages/midi-to-json/src/utils/parse-meta-event.ts',
    'packages/midi-to-json/src/utils/parse-midi-event.ts',
    'packages/midi-to-json/src/utils/parse-sysex-event.ts',
    'packages/midi-to-json/src/utils/read-variable-length-quantity.ts',
    'packages/midi-to-json/src/utils/stringify.ts',
    'packages/midi-to-json/src/utils/hexify.ts',
    'packages/midi-to-json/src/utils/hexify-number.ts',
  ],
  histories: {
    arbitrary: fileArb('upper'),
    runs: 100,
    fixedSeeds: [1],
    states: [
      'four-byte delta',
      'payload of 128 bytes or more',
      'escape event',
      'replacement character',
      'noteOn with velocity 0',
      'unknown meta event',
    ],
    measured: ['no tracks', 'largest denominator'],
    constructed: [
      boundary('four-byte delta', {
        delta: 0x0fffffff,
        endOfTrack: true,
      } as Event),
      boundary('payload of 128 bytes or more', {
        delta: 0,
        lyric: LONG_TEXT,
      } as Event),
      boundary('escape event', { delta: 0, escape: 'F301' } as Event),
      boundary('replacement character', {
        delta: 0,
        lyric: 'x � y é',
      } as Event),
      boundary('noteOn with velocity 0', {
        channel: 0,
        delta: 0,
        noteOn: { noteNumber: 60, velocity: 0 },
      } as Event),
      boundary('unknown meta event', {
        delta: 0,
        unknownMeta: { type: '00', data: '0001' },
      } as Event),
    ],
  },
  // The file itself, with each velocity-0 noteOn as the noteOff it reads back as.
  model: (file) => ({
    division: file.division,
    format: file.format,
    tracks: file.tracks.map((track) => track.map(parsed)),
  }),
  reached: (file) => fileStates(file),
  driver: (file, observe) => {
    try {
      observe('file', midiToJson(jsonToMidi(file as never) as ArrayBuffer));
    } catch (error) {
      observe('error', error instanceof Error ? error.message : String(error));
    }
  },
  check: (_file, trace, expected): Verdict =>
    differs(
      'file',
      'round trip',
      seen(trace, 'file') ?? { threw: seen(trace, 'error') },
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: 'text read back as Latin-1',
      law: 'round trip',
      history: { constructed: 'replacement character' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'file') {
            return o;
          }
          const file = structuredClone(o.value) as {
            tracks: Array<Array<Record<string, unknown>>>;
          };
          file.tracks[0][0].lyric = 'x ï¿½ y Ã©';
          return { ...o, value: file };
        }),
    },
  ],
});
