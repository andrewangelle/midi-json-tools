/**
 * Law `parse`: for every list of tracks of valid events, written as an SMF 1.0
 * file in which any channel message may leave out a status byte that repeats
 * the channel message before it, `midiToJson` returns, without throwing, the
 * format, the division, and those tracks of events, with a velocity-0 noteOn
 * read as a noteOff.
 *
 * ```ts
 * midiToJson(file(events, { runningStatus })) // → { format, division, tracks: events }, a velocity-0 noteOn as noteOff
 * midiToJson(file([{ delta: 0, escape: 'F301' }])) // → [{ delta: 0, escape: 'F301' }]
 * ```
 *
 * Why does `90 3C 40 00 3E 40` hold two note-ons? The second event has no
 * status byte: a file may leave it out when it repeats the status of the
 * channel message just before (running status), so the byte 3E is a note
 * number, not a status. A reader that takes each event's first byte for its
 * status reads such files wrong.
 *
 * The model, `expectedOf`, and the driver, `read`, are shared in
 * `midi-to-json.oracle.ts`. Constructed histories reach running status,
 * running status across a velocity-0 noteOn, an escape event, an unknown meta
 * event, and a replacement character in text.
 *
 * Limits: running status across a meta or sysex event, which the
 * specification does not allow, is not generated. Files with a wrong chunk
 * length or a truncated event are not generated.
 */

import { type Event, MAX_EVENTS } from '@midi-json-tools/test-utils';
import { differs, oracleProperty, pass, type Verdict } from '@tanstack/oracles';
import fc from 'fast-check';
import {
  bytesOf,
  expectedOf,
  OWNS_NOTE,
  read,
  type Song,
  type Step,
  seen,
  songShape,
  type Track,
} from '~oracles/shared';

const first = (song: Song, steps: Track): Song => ({
  ...song,
  tracks: [
    [...steps, ...(song.tracks[0] ?? [])].slice(0, MAX_EVENTS),
    ...song.tracks.slice(1),
  ],
});

const note = (
  noteNumber: number,
  velocity: number,
  running: boolean,
): Step => ({
  event: { channel: 3, delta: 0, noteOn: { noteNumber, velocity } } as Event,
  running,
});

const isChannel = (event: Event) => 'channel' in event;

const statusOf = (event: Event) =>
  `${Object.keys(event).find((k) => k !== 'channel' && k !== 'delta')}:${(event as { channel: number }).channel}`;

// Running status is used where a channel message asks for it and repeats
// the status of the channel message just before it.
function songStates(song: Song): Array<string> {
  const states = new Set<string>();
  for (const steps of song.tracks) {
    steps.forEach((step, i) => {
      const previous = steps[i - 1]?.event;
      const same =
        previous !== undefined &&
        isChannel(step.event) &&
        isChannel(previous) &&
        statusOf(step.event) === statusOf(previous);
      if (step.running && same) {
        states.add('running status');
        if (
          (step.event as { noteOn?: { velocity: number } }).noteOn?.velocity ===
          0
        ) {
          states.add('running status into a velocity-0 noteOn');
        }
      }
      if ('escape' in step.event) {
        states.add('escape event');
      }
      if ('unknownMeta' in step.event) {
        states.add('unknown meta event');
      }
      if (
        Object.values(step.event).some(
          (v) => typeof v === 'string' && v.includes('�'),
        )
      ) {
        states.add('replacement character');
      }
    });
  }
  return [...states];
}

oracleProperty({
  id: 'parse',
  law: {
    statement:
      'For every list of tracks of valid events, written as an SMF 1.0 file in which any channel message may leave out a status byte that repeats the channel message before it, midiToJson returns, without throwing, the format, the division, and those tracks of events, with a velocity-0 noteOn read as a noteOff.',
    authority:
      'README.md:2 ("convert a binary MIDI file to JSON"); the fixture parse tests, packages/midi-to-json/src/index.spec.ts:8; the SMF 1.0 specification ("Running status", "sysex events"), adopted as authority by Andrew Angelle (GitHub andrewangelle), 2026-12-12. Decision by Andrew Angelle (GitHub andrewangelle), 2026-12-12: an F7 event reads as { delta, escape: <hex> }, and a velocity-0 noteOn reads as a noteOff.',
    limits: `Text is written as UTF-8 only. Running status across a meta or sysex event and malformed files are not generated. Owns ${OWNS_NOTE}.`,
  },
  owns: [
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
    'packages/types/src/guards.ts',
  ],
  histories: {
    arbitrary: fc.record(songShape),
    runs: 100,
    fixedSeeds: [1],
    states: [
      'running status',
      'running status into a velocity-0 noteOn',
      'escape event',
      'unknown meta event',
      'replacement character',
    ],
    constructed: [
      {
        name: 'running status',
        enters: ['running status'],
        build: (song: Song): Song =>
          first(song, [
            note(60, 64, false),
            note(62, 64, true),
            note(64, 1, true),
          ]),
      },
      {
        name: 'running status into a velocity-0 noteOn',
        enters: ['running status', 'running status into a velocity-0 noteOn'],
        build: (song: Song): Song =>
          first(song, [note(60, 64, false), note(60, 0, true)]),
      },
      {
        name: 'escape event',
        enters: ['escape event'],
        build: (song: Song): Song =>
          first(song, [
            { event: { delta: 0, escape: 'F301' } as Event, running: false },
          ]),
      },
      {
        name: 'unknown meta event',
        enters: ['unknown meta event'],
        build: (song: Song): Song =>
          first(song, [
            {
              event: {
                delta: 0,
                unknownMeta: { type: '00', data: '0001' },
              } as Event,
              running: false,
            },
          ]),
      },
      {
        name: 'replacement character',
        enters: ['replacement character'],
        build: (song: Song): Song =>
          first(song, [
            { event: { delta: 0, lyric: 'x � y é' } as Event, running: false },
          ]),
      },
    ],
  },
  model: (song) => expectedOf(song),
  reached: (song) => songStates(song),
  driver: (song, observe) => read(bytesOf(song), observe),
  check: (_song, trace, expected): Verdict =>
    differs(
      'file',
      'parse',
      seen(trace, 'file') ?? { threw: seen(trace, 'error') },
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: 'a running-status note read on the wrong channel',
      law: 'parse',
      history: { constructed: 'running status' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'file') {
            return o;
          }
          const file = structuredClone(o.value) as {
            tracks: Array<Array<{ channel?: number }>>;
          };
          file.tracks[0][1].channel = 0;
          return { ...o, value: file };
        }),
    },
  ],
});
