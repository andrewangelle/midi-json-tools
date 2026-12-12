/**
 * This oracle owns `midiToJson`'s promise to read every Standard MIDI File
 * into the events it holds, checked on the JSON it returns for files written
 * the ways the specification allows. It owns `midiToJson` and its parsers in
 * `packages/midi-to-json/src`.
 *
 * ```ts
 * midiToJson(file(events, { runningStatus })) // → { format, division, tracks: events }, a velocity-0 noteOn as noteOff
 * midiToJson(file(events, { unknownChunks, longerHeader })) // → the same JSON as without them
 * midiToJson(file([{ delta: 0, escape: 'F301' }])) // → [{ delta: 0, escape: 'F301' }]
 * ```
 *
 * Why does `90 3C 40 00 3E 40` hold two note-ons? The second event has no
 * status byte: a file may leave it out when it repeats the status of the
 * channel message just before (running status), so the byte 3E is a note
 * number, not a status. A reader that takes each event's first byte for its
 * status reads such files wrong, and a reader that stops at a chunk it does
 * not know, or at a header longer than six bytes, refuses files that other
 * software writes.
 *
 * Three parts carry the promise. The status: each channel message's status
 * byte, written or carried over by running status. The chunks: a header chunk
 * whose length the reader honors, track chunks, and chunks of any other type
 * that the reader skips. The events: each event's JSON, as `smf-model` in
 * `@midi-json-tools/test-utils` describes it, with F7 events as `escape`.
 *
 * `parse`: for every list of tracks of valid events, written as an SMF 1.0
 * file in which any channel message may leave out a status byte that repeats
 * the channel message before it, `midiToJson` returns, without throwing, the
 * format, the division, and those tracks of events, with a velocity-0 noteOn
 * read as a noteOff. `chunks`: for every such file with chunks of unknown type
 * before, between, or after its tracks, and a header longer than six bytes,
 * `midiToJson` returns what it returns for the file without them. The
 * specification says readers must skip chunks they do not know and honor the
 * header's length.
 *
 * The model is the generated events themselves: a history is a list of
 * tracks, each event with a request to use running status, and `smf-model`
 * writes the file, leaving out a status byte only where the specification
 * allows it (after a channel message with the same status; a meta, sysex, or
 * escape event cancels running status). The expected JSON is the events, with
 * each velocity-0 noteOn as a noteOff. The driver calls `midiToJson` on the
 * bytes and records its JSON or its error. Constructed histories reach running
 * status, running status across a velocity-0 noteOn, an escape event, a
 * replacement character in text, and unknown chunks before and after the
 * tracks with a longer header.
 *
 * Limits: text is written as UTF-8, so the Latin-1 fallback for older files
 * is not checked. Unknown chunk types starting with "M" are not generated.
 * Running status across a meta or sysex event, which the specification does
 * not allow, and malformed files (a wrong chunk length, a truncated event)
 * are not generated.
 */

import { midiToJson } from '@midi-json-tools/midi-to-json';
import {
  type Bytes,
  chunk,
  type Event,
  eventArb,
  header,
  MAX_EVENTS,
  parsed,
  track,
} from '@midi-json-tools/test-utils';
import { differs, type Observation, oracleProperty, pass, type Verdict } from '@tanstack/oracles';
import fc from 'fast-check';

type Step = { event: Event; running: boolean };
type Track = Array<Step>;
type Alien = { id: string; data: Array<number> };
type Song = { format: number; division: number; tracks: Array<Track> };
type Container = Song & { headerExtra: Array<number>; aliens: Array<{ before: number; alien: Alien }> };

const stepArb = fc.record({ event: eventArb('upper'), running: fc.boolean() });
const trackArb = fc.array(stepArb, { maxLength: MAX_EVENTS });
const songShape = {
  format: fc.integer({ min: 0, max: 0xffff }),
  division: fc.integer({ min: 0, max: 0xffff }),
  tracks: fc.array(trackArb, { maxLength: 4 }),
};
const byteArb = fc.integer({ min: 0, max: 255 });
const letter = (from: string) => fc.constantFrom(...from);
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

// A chunk type of four ASCII characters; none starting with "M" collides with MThd or MTrk.
const alienArb = fc.record({
  id: fc
    .tuple(letter(LETTERS.replace('M', '')), letter(LETTERS), letter(LETTERS), letter(LETTERS))
    .map(
      (chars) => chars.join(''),
      (id) => {
        const chars = [...(id as string)];
        if (chars.length !== 4) throw new Error('not a chunk type');
        return chars as [string, string, string, string];
      },
    ),
  data: fc.array(byteArb, { maxLength: 8 }),
});

/** The file: the header, then the tracks, with each unknown chunk before the track it names. */
function bytesOf(song: Song, headerExtra: Bytes = [], aliens: Container['aliens'] = []): Bytes {
  const out = header(song.format, song.tracks.length, song.division, headerExtra);
  for (let i = 0; i <= song.tracks.length; i++) {
    for (const { before, alien } of aliens) if (Math.min(before, song.tracks.length) === i) out.push(...chunk(alien.id, alien.data));
    if (i < song.tracks.length) {
      const steps = song.tracks[i];
      out.push(...track(steps.map((s) => s.event), steps.map((s) => s.running)));
    }
  }
  return out;
}

// The model: the events the history holds, as `midiToJson` owes them.
const expectedOf = (song: Song) => ({
  division: song.division,
  format: song.format,
  tracks: song.tracks.map((steps) => steps.map((s) => parsed(s.event))),
});

function read(bytes: Bytes, observe: (checkpoint: string, value: unknown) => void) {
  try {
    observe('file', midiToJson(new Uint8Array(bytes).buffer));
  } catch (error) {
    observe('error', error instanceof Error ? error.message : String(error));
  }
}

const seen = (trace: ReadonlyArray<Observation>, checkpoint: string) =>
  trace.find((observation) => observation.checkpoint === checkpoint)?.value;

const isChannel = (event: Event) => 'channel' in event;
// Running status is used where a channel message asks for it and repeats
// the status of the channel message just before it.
function songStates(song: Song): Array<string> {
  const states = new Set<string>();
  for (const steps of song.tracks) {
    steps.forEach((step, i) => {
      const previous = steps[i - 1]?.event;
      const same =
        previous !== undefined && isChannel(step.event) && isChannel(previous) && statusOf(step.event) === statusOf(previous);
      if (step.running && same) {
        states.add('running status');
        if ((step.event as { noteOn?: { velocity: number } }).noteOn?.velocity === 0) states.add('running status into a velocity-0 noteOn');
      }
      if ('escape' in step.event) states.add('escape event');
      if (Object.values(step.event).some((v) => typeof v === 'string' && v.includes('�'))) states.add('replacement character');
    });
  }
  return [...states];
}
const statusOf = (event: Event) => `${Object.keys(event).find((k) => k !== 'channel' && k !== 'delta')}:${(event as { channel: number }).channel}`;

const first = (song: Song, steps: Track): Song => ({
  ...song,
  tracks: [[...steps, ...(song.tracks[0] ?? [])].slice(0, MAX_EVENTS), ...song.tracks.slice(1)],
});
const note = (noteNumber: number, velocity: number, running: boolean): Step => ({
  event: { channel: 3, delta: 0, noteOn: { noteNumber, velocity } } as Event,
  running,
});

const OWNS_NOTE = 'midiToJson and its parsers';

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
    states: ['running status', 'running status into a velocity-0 noteOn', 'escape event', 'replacement character'],
    constructed: [
      {
        name: 'running status',
        enters: ['running status'],
        build: (song: Song): Song => first(song, [note(60, 64, false), note(62, 64, true), note(64, 1, true)]),
      },
      {
        name: 'running status into a velocity-0 noteOn',
        enters: ['running status', 'running status into a velocity-0 noteOn'],
        build: (song: Song): Song => first(song, [note(60, 64, false), note(60, 0, true)]),
      },
      {
        name: 'escape event',
        enters: ['escape event'],
        build: (song: Song): Song => first(song, [{ event: { delta: 0, escape: 'F301' } as Event, running: false }]),
      },
      {
        name: 'replacement character',
        enters: ['replacement character'],
        build: (song: Song): Song => first(song, [{ event: { delta: 0, lyric: 'x � y é' } as Event, running: false }]),
      },
    ],
  },
  model: (song) => expectedOf(song),
  reached: (song) => songStates(song),
  driver: (song, observe) => read(bytesOf(song), observe),
  check: (_song, trace, expected): Verdict =>
    differs('file', 'parse', seen(trace, 'file') ?? { threw: seen(trace, 'error') }, expected) ?? pass,
  calibrations: [
    {
      name: 'a running-status note read on the wrong channel',
      law: 'parse',
      history: { constructed: 'running status' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'file') return o;
          const file = structuredClone(o.value) as { tracks: Array<Array<{ channel?: number }>> };
          file.tracks[0][1].channel = 0;
          return { ...o, value: file };
        }),
    },
  ],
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
      aliens: fc.array(fc.record({ before: fc.nat({ max: 4 }), alien: alienArb }), { maxLength: 3 }),
    }),
    runs: 100,
    fixedSeeds: [1],
    states: ['unknown chunk before the first track', 'unknown chunk after the last track', 'longer header'],
    constructed: [
      {
        name: 'unknown chunks around the tracks, longer header',
        enters: ['unknown chunk before the first track', 'unknown chunk after the last track', 'longer header'],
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
    ...(c.tracks.length > 0 && c.aliens.some((a) => a.before === 0) ? ['unknown chunk before the first track'] : []),
    ...(c.tracks.length > 0 && c.aliens.some((a) => a.before >= c.tracks.length) ? ['unknown chunk after the last track'] : []),
  ],
  driver: (c, observe) => read(bytesOf(c, c.headerExtra, c.aliens), observe),
  check: (_c, trace, expected): Verdict =>
    differs('file', 'chunks', seen(trace, 'file') ?? { threw: seen(trace, 'error') }, expected) ?? pass,
  calibrations: [
    {
      name: 'an unknown chunk read as an empty track',
      law: 'chunks',
      history: { constructed: 'unknown chunks around the tracks, longer header' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'file') return o;
          const file = structuredClone(o.value) as { tracks: Array<unknown> };
          file.tracks.unshift([]);
          return { ...o, value: file };
        }),
    },
  ],
});
