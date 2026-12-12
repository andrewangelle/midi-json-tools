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
 * midiToJson(file([lyric bytes A9])) // → [{ delta: 0, lyric: '©' }]: not UTF-8, so Latin-1
 * midiToJson(bytes 'RIFF…') // → throws 'Unexpected characters "RIFF" found instead of "MThd"'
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
 * `@midi-json-tools/test-utils` describes it, with F7 events as `escape` and
 * meta events of a type with no kind of their own as `unknownMeta`.
 *
 * `parse`: for every list of tracks of valid events, written as an SMF 1.0
 * file in which any channel message may leave out a status byte that repeats
 * the channel message before it, `midiToJson` returns, without throwing, the
 * format, the division, and those tracks of events, with a velocity-0 noteOn
 * read as a noteOff. `chunks`: for every such file with chunks of unknown type
 * before, between, or after its tracks, and a header longer than six bytes,
 * `midiToJson` returns what it returns for the file without them. The
 * specification says readers must skip chunks they do not know and honor the
 * header's length. `latin-1 text`: for every text meta event, `midiToJson`
 * reads its bytes as UTF-8 when they are valid UTF-8, and as Latin-1
 * otherwise, so the single byte A9 of an older file reads as "©". `not a midi
 * file`: for every byte string that is not a MIDI file (fewer than 14 bytes,
 * not starting with "MThd", a header length below 6, or an event whose status
 * byte the reader cannot use: F1 to F6, F8 to FE, or a data byte with no
 * status before it), `midiToJson` throws an Error naming what it found: the
 * number of bytes, the four characters, the length, or the byte in hex.
 *
 * The model is the generated events themselves: a history is a list of
 * tracks, each event with a request to use running status, and `smf-model`
 * writes the file, leaving out a status byte only where the specification
 * allows it (after a channel message with the same status; a meta, sysex, or
 * escape event cancels running status). The expected JSON is the events, with
 * each velocity-0 noteOn as a noteOff. The driver calls `midiToJson` on the
 * bytes and records its JSON or its error. Constructed histories reach running
 * status, running status across a velocity-0 noteOn, an escape event, an
 * unknown meta event, a replacement character in text, and unknown chunks
 * before and after the tracks with a longer header. The text histories are
 * byte strings, mostly not UTF-8, written as the event's data; the model
 * decodes them with the platform's UTF-8 and Latin-1 decoders. The histories
 * of things that are not MIDI files each break one part of a valid file.
 *
 * Limits: unknown chunk types starting with "M" are not generated. Running
 * status across a meta or sysex event, which the specification does not
 * allow, is not generated. Files with a wrong chunk length or a truncated
 * event are not generated. The four characters of a file that does not start
 * with "MThd" are printable ASCII.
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
  vlq,
} from '@midi-json-tools/test-utils';
import { differs, type Observation, oracleProperty, pass, type Verdict, violation } from '@tanstack/oracles';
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
      if ('unknownMeta' in step.event) states.add('unknown meta event');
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
        name: 'unknown meta event',
        enters: ['unknown meta event'],
        build: (song: Song): Song =>
          first(song, [{ event: { delta: 0, unknownMeta: { type: '00', data: '0001' } } as Event, running: false }]),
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

// ---- latin-1 text ----------------------------------------------------------

// Each text meta type and the JSON of its event: the nine named kinds, then
// the unknown text types 0A to 0F.
const TEXT_TYPES: ReadonlyArray<[number, (text: string) => Record<string, string>]> = [
  ...(
    ['text', 'copyrightNotice', 'trackName', 'instrumentName', 'lyric', 'marker', 'cuePoint', 'programName', 'deviceName'] as const
  ).map((key, i): [number, (text: string) => Record<string, string>] => [i + 1, (text) => ({ [key]: text })]),
  ...[0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f].map((type): [number, (text: string) => Record<string, string>] => [
    type,
    (text) => ({ metaTypeByte: type.toString(16).toUpperCase().padStart(2, '0'), text }),
  ]),
];

type RawText = { type: number; bytes: Array<number> };

// Bytes of an older file: printable ASCII mixed with bytes above 7F, which are
// rarely valid UTF-8.
const rawTextArb = fc.record({
  type: fc.nat({ max: TEXT_TYPES.length - 1 }),
  bytes: fc.array(fc.oneof(fc.integer({ min: 0x20, max: 0x7e }), fc.integer({ min: 0x80, max: 0xff })), { maxLength: 16 }),
});

const isUtf8 = (bytes: ReadonlyArray<number>) => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    return true;
  } catch {
    return false;
  }
};
// The text the bytes hold: UTF-8 when they are valid UTF-8, Latin-1 otherwise.
const textOf = (bytes: ReadonlyArray<number>) =>
  new TextDecoder(isUtf8(bytes) ? 'utf-8' : 'iso-8859-1').decode(new Uint8Array(bytes));

const rawTextFile = (texts: ReadonlyArray<RawText>): Bytes => [
  ...header(0, 1, 96),
  ...chunk(
    'MTrk',
    texts.flatMap(({ type, bytes }) => [0x00, 0xff, TEXT_TYPES[type][0], ...vlq(bytes.length), ...bytes]),
  ),
];

oracleProperty({
  id: 'latin-1 text',
  law: {
    statement:
      'For every text meta event (types 01 to 0F), midiToJson reads its bytes as UTF-8 when they are valid UTF-8, and as Latin-1 (ISO-8859-1) otherwise.',
    authority:
      'packages/midi-to-json/src/utils/stringify.ts:19-20 ("older MIDI files (e.g., copyright symbol © as single byte 0xA9)") and the fix fb733bf, "Issue #25 Fix incorrect charset". Adopted by Andrew Angelle (GitHub andrewangelle), 2026-12-12.',
    limits: `The 'iso-8859-1' label of TextDecoder decodes windows-1252, which differs from ISO-8859-1 for the bytes 80 to 9F; the law means that decoder. Owns ${OWNS_NOTE}; only the decoding of text is judged here.`,
  },
  owns: [
    'packages/midi-to-json/src/utils/stringify.ts',
    'packages/midi-to-json/src/utils/parse-meta-event.ts',
  ],
  histories: {
    arbitrary: fc.array(rawTextArb, { minLength: 1, maxLength: 6 }),
    runs: 100,
    fixedSeeds: [1],
    states: ['not UTF-8', 'UTF-8 beyond ASCII'],
    constructed: [
      {
        name: 'a single A9 byte',
        enters: ['not UTF-8'],
        build: (texts: Array<RawText>): Array<RawText> => [{ type: 1, bytes: [0xa9] }, ...texts.slice(0, 5)],
      },
      {
        name: '© in UTF-8',
        enters: ['UTF-8 beyond ASCII'],
        build: (texts: Array<RawText>): Array<RawText> => [{ type: 1, bytes: [0xc2, 0xa9] }, ...texts.slice(0, 5)],
      },
    ],
  },
  model: (texts) => ({
    division: 96,
    format: 0,
    tracks: [texts.map(({ type, bytes }) => ({ delta: 0, ...TEXT_TYPES[type][1](textOf(bytes)) }))],
  }),
  reached: (texts) => [
    ...(texts.some(({ bytes }) => !isUtf8(bytes)) ? ['not UTF-8'] : []),
    ...(texts.some(({ bytes }) => isUtf8(bytes) && bytes.some((b) => b > 0x7f)) ? ['UTF-8 beyond ASCII'] : []),
  ],
  driver: (texts, observe) => read(rawTextFile(texts), observe),
  check: (_texts, trace, expected): Verdict =>
    differs('file', 'latin-1 text', seen(trace, 'file') ?? { threw: seen(trace, 'error') }, expected) ?? pass,
  calibrations: [
    {
      name: 'A9 read as UTF-8',
      law: 'latin-1 text',
      history: { constructed: 'a single A9 byte' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'file') return o;
          const file = structuredClone(o.value) as { tracks: Array<Array<Record<string, unknown>>> };
          file.tracks[0][0].copyrightNotice = '\uFFFD';
          return { ...o, value: file };
        }),
    },
  ],
});

// ---- not a midi file -------------------------------------------------------

// The ways a byte string is not a MIDI file, each made from a valid file.
const NOT_MIDI = ['fewer than 14 bytes', 'not MThd', 'header length below 6', 'unusable status byte'] as const;
// Status bytes the reader cannot use: F1 to F6, F8 to FE (F0, F7, and FF
// start sysex, escape, and meta events), and data bytes with no status before.
const UNUSABLE_STATUS = [
  ...[0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf8, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd, 0xfe],
  ...Array.from({ length: 128 }, (_, b) => b),
];

type NotMidi = { song: Song; variant: number; n: number; chars: string };

const printable = fc.integer({ min: 0x20, max: 0x7e }).map(
  (code) => String.fromCharCode(code),
  (char) => {
    if (typeof char !== 'string' || char.length !== 1) throw new Error('not a character');
    return char.charCodeAt(0);
  },
);
const hex = (byte: number) => byte.toString(16).toUpperCase().padStart(2, '0');
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function notMidi(h: NotMidi): { bytes: Bytes; kind: (typeof NOT_MIDI)[number]; names: Array<string> } {
  const file = bytesOf(h.song);
  const kind = NOT_MIDI[h.variant % NOT_MIDI.length];
  switch (kind) {
    case 'fewer than 14 bytes': {
      const length = h.n % 14;
      return { bytes: file.slice(0, length), kind, names: [`\\b${length}\\b`] };
    }
    case 'not MThd': {
      const chars = h.chars === 'MThd' ? 'MThe' : h.chars;
      const bytes = [...[...chars].map((c) => c.charCodeAt(0)), ...file.slice(4)];
      return { bytes, kind, names: [literal(`Unexpected characters "${chars}" found instead of "MThd"`)] };
    }
    case 'header length below 6': {
      const length = h.n % 6;
      return { bytes: [...file.slice(0, 7), length, ...file.slice(8)], kind, names: [literal(`length of ${length}`)] };
    }
    case 'unusable status byte': {
      const byte = UNUSABLE_STATUS[h.n % UNUSABLE_STATUS.length];
      const tracks = h.song.tracks.length;
      // The first track starts with the byte, where no status came before.
      const bytes = [
        ...header(h.song.format, Math.max(tracks, 1), h.song.division),
        ...chunk('MTrk', [0x00, byte, 0x00, 0x00]),
        ...h.song.tracks.slice(1).flatMap((steps) => track(steps.map((s) => s.event), steps.map((s) => s.running))),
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
          if (chars.length !== 4) throw new Error('not four characters');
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
    ...(plan.kind === 'unusable status byte' && plan.names[0].startsWith('"') && /"[0-7][0-9A-F]"/.test(plan.names[0])
      ? ['data byte with no status']
      : []),
  ],
  driver: (plan, observe) => {
    try {
      observe('file', midiToJson(new Uint8Array(plan.bytes).buffer));
    } catch (error) {
      observe('error', { isError: error instanceof Error, message: error instanceof Error ? error.message : String(error) });
    }
  },
  check: (_plan, trace, expected): Verdict => {
    const error = seen(trace, 'error') as { isError: boolean; message: string } | undefined;
    if (error === undefined)
      return violation('error', 'midiToJson returned instead of throwing', 'not a midi file', { actual: seen(trace, 'file'), expected });
    if (!error.isError) return violation('error', 'midiToJson threw something that is not an Error', 'not a midi file', { actual: error, expected });
    const missing = expected.names.filter((pattern) => !new RegExp(pattern).test(error.message));
    return missing.length === 0
      ? pass
      : violation('error', `the message does not name ${missing.join(' or ')}`, 'not a midi file', { actual: error.message, expected });
  },
  calibrations: [
    {
      name: 'the upper nibble in place of the byte',
      law: 'not a midi file',
      history: { constructed: 'unusable status byte' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'error' ? { ...o, value: { isError: true, message: 'Cannot parse a midi event with a type of "0F"' } } : o,
        ),
    },
  ],
});
