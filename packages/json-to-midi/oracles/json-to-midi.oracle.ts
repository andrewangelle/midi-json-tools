/**
 * This oracle owns `jsonToMidi`'s promise to write the Standard MIDI File
 * that a MIDI-file JSON describes, checked on the bytes it returns and on what
 * `midiToJson` reads back from them, and its promise to refuse JSON it cannot
 * write. It owns `jsonToMidi`, `encodeMidiEvent`, and the type guards that
 * pick each event's kind.
 *
 * ```ts
 * jsonToMidi(file) // → MThd(format, tracks, division), then per track MTrk: delta + full status byte + data, per event
 * midiToJson(jsonToMidi(file)) // → file, with a velocity-0 noteOn read back as noteOff
 * jsonToMidi(fileWith({ channel: 0, delta: 0, noteOn: { noteNumber: 200, velocity: 64 } })) // → throws naming "noteOn.noteNumber", its index and its track's
 * jsonToMidi(fileWith({ delta: 5, nope: 1 })) // → throws naming the event's index and its track's
 * jsonToMidi({ format: 0, tracks: [] }) // → throws 'The given JSON object seems to be invalid.'
 * ```
 *
 * A note number of 200 looks harmless: write it as the byte C8 and read it
 * back as the byte C8, and the round trip holds. But C8 has its top bit set,
 * and every other MIDI reader takes it for a program-change status. So the
 * round trip alone cannot judge the encoder; the bytes must also be the
 * specification's, and a value that no byte of the file can hold must be
 * refused rather than written.
 *
 * Three parts carry the promise. The layout: a header chunk, then one track
 * chunk per track, each event a variable-length delta time followed by the
 * event with its full status byte. The field ranges: each number in the JSON
 * goes into a fixed number of bits (seven for a channel message's data, four
 * for a channel, a signed byte for a key signature), so each has the range
 * those bits hold. The position: an event is named by its index and its
 * track's index.
 *
 * `bytes`: for every MIDI-file JSON whose values all fit their fields,
 * `jsonToMidi` returns, without throwing, exactly the SMF 1.0 layout. Hex
 * payloads may use either case. `round trip`: for every such file, with hex
 * in upper case, `midiToJson(jsonToMidi(file))` deep-equals the file, except
 * that a noteOn with velocity 0 reads back as a noteOff. The README promises
 * to convert "a binary MIDI file to JSON and back again". A string with a
 * replacement character, "�", must come back as it was: the parser's Latin-1
 * fallback is for bytes that are not UTF-8. `invalid value`: for every file
 * with one event whose field holds a value outside its range (too large, too
 * small, a fraction, NaN, the wrong type, or missing), `jsonToMidi` throws an
 * error whose message says "<value> for "<path>"", the value as JSON when it
 * is a string and as JavaScript prints it otherwise, and "event at index i of
 * the track at index t". `unencodable event`: for every file with one entry
 * that is no event (not an object, or an object with no event's key), it
 * throws a message with that same position and the words "Unencodable
 * event". A meta event of a type that has no kind of its own is
 * `unknownMeta`, and its type must be one of those: `{ type: '51' }` would
 * read back as a setTempo. `invalid file`: for every
 * input that is not a MIDI-file object (not an object, a binary file, a
 * division or format outside an unsigned 16-bit integer, tracks that are not
 * an array of arrays), it throws 'The given JSON object seems to be invalid.'
 *
 * The model is the SMF model in `@midi-json-tools/test-utils`: the layout and
 * the field table written from the specification, independent of the
 * encoder. The histories are generated files (up to four tracks of twelve
 * events of every kind, deltas over the whole four-byte range, text of any
 * string without lone surrogates); the invalid ones take a valid file and
 * break exactly one thing: every field of every kind, each way. Constructed
 * histories reach a four-byte delta, a payload whose length needs two bytes,
 * a file with no tracks, an F7 escape event, lower-case hex, the largest
 * denominator (2^255), a replacement character, a velocity-0 noteOn, and an
 * unknown meta event.
 * The driver records the bytes or the error's message; the check compares
 * them with the model.
 *
 * Limits: a string with a lone surrogate cannot be written as UTF-8, so it is
 * not generated. Upper-case hex is what `midiToJson` returns, so lower-case
 * hex is outside the round trip. An event with the keys of two kinds, an
 * event with keys of no kind beside its own, an `endOfTrack` other than
 * `true`, and a file of more than 65535 tracks are not generated. A format-0
 * file with several tracks is written as given.
 */

import { jsonToMidi } from '@midi-json-tools/json-to-midi';
import { midiToJson } from '@midi-json-tools/midi-to-json';
import {
  DELTA,
  type Event,
  type Field,
  type File,
  fileArb,
  fileBytes,
  KINDS,
  type Kind,
  kindOf,
  parsed,
  withFirst,
} from '@midi-json-tools/test-utils';
import {
  differs,
  type Observation,
  oracleProperty,
  pass,
  type Verdict,
  violation,
} from '@tanstack/oracles';
import fc from 'fast-check';

const AUTHORITY_LAYOUT =
  'README.md:2 ("convert a binary MIDI file to JSON and back again"); the exact-byte fixture tests in packages/json-to-midi/src/index.spec.ts:9; the SMF 1.0 specification, adopted as authority by Andrew Angelle (GitHub andrewangelle), 2026-12-12.';

// ---- The driver ------------------------------------------------------------

// Calls the real `jsonToMidi` and records its bytes, or its error's message:
// a throw is an observation the check judges, not a crash.
function write(
  input: unknown,
  observe: (checkpoint: string, value: unknown) => void,
) {
  try {
    observe('bytes', [...new Uint8Array(jsonToMidi(input as File as never))]);
  } catch (error) {
    observe('error', error instanceof Error ? error.message : String(error));
  }
}

const seen = (trace: ReadonlyArray<Observation>, checkpoint: string) =>
  trace.find((observation) => observation.checkpoint === checkpoint)?.value;

// ---- States the laws need --------------------------------------------------

const events = (file: File) => file.tracks.flat();
const textOf = (event: Event) =>
  Object.values(event).filter(
    (value): value is string => typeof value === 'string',
  );

function fileStates(file: File): Array<string> {
  const all = events(file);
  const states: Array<string> = [];
  if (file.tracks.length === 0) {
    states.push('no tracks');
  }
  if (all.some((event) => event.delta >= 2 ** 21)) {
    states.push('four-byte delta');
  }
  if (
    all.some((event) =>
      textOf(event).some(
        (text) => new TextEncoder().encode(text).length >= 128,
      ),
    )
  ) {
    states.push('payload of 128 bytes or more');
  }
  if (all.some((event) => 'escape' in event)) {
    states.push('escape event');
  }
  if (all.some((event) => 'unknownMeta' in event)) {
    states.push('unknown meta event');
  }
  if (
    all.some(
      (event) =>
        (event as { timeSignature?: { denominator: number } }).timeSignature
          ?.denominator ===
        2 ** 255,
    )
  ) {
    states.push('largest denominator');
  }
  if (
    all.some((event) =>
      /[a-f]/.test(String((event as Record<string, unknown>).sysex ?? '')),
    )
  ) {
    states.push('lower-case hex');
  }
  if (all.some((event) => textOf(event).some((text) => text.includes('�')))) {
    states.push('replacement character');
  }
  if (
    all.some(
      (event) =>
        (event as { noteOn?: { velocity: number } }).noteOn?.velocity === 0,
    )
  ) {
    states.push('noteOn with velocity 0');
  }
  return states;
}

// Each constructed history puts one boundary event first in the first track
// of a generated file.
const boundary = (name: string, event: Event) => ({
  name,
  enters: [name],
  build: (file: File): File => withFirst(file, event),
});
const LONG_TEXT = '€'.repeat(43); // 129 bytes of UTF-8: the length needs two bytes

// ---- bytes -----------------------------------------------------------------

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

// ---- round trip ------------------------------------------------------------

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

// ---- Invalid JSON ----------------------------------------------------------

// The ways to break a field: a value outside its range, a fraction, not a
// number, the wrong type, or missing, and for a field inside an object (such
// as `noteOn.noteNumber`) that object set to null. A kind's own key is never
// removed: without it the entry is no event at all, which `unencodable event`
// covers.
type Break = { label: string; value: unknown; parentNull?: boolean };

function breaks(field: Field, kindKey: string): Array<Break> {
  const values = (...list: Array<unknown>) =>
    list.map((value) => ({ label: 'value', value }));
  const missing =
    field.path === kindKey ? [] : [{ label: 'missing', value: undefined }];
  const parentNull = field.path.includes('.')
    ? [{ label: 'parent null', value: null, parentNull: true }]
    : [];
  switch (field.type) {
    case 'int':
      return [
        ...values(
          field.min - 1,
          field.max + 1,
          field.min + 0.5,
          Number.NaN,
          Number.POSITIVE_INFINITY,
          String(field.min),
        ),
        ...missing,
        ...parentNull,
      ];
    case 'oneOf':
      // Values outside the field's list: for a number, another number and a
      // string; for a string, a number and strings that are not listed (a
      // lower-case type, or a meta type that has a kind of its own).
      return [
        ...(typeof field.values[0] === 'number'
          ? values(23, '24')
          : values(
              ...['10', '51', '0a', 10].filter(
                (v) => !field.values.includes(v),
              ),
            )),
        ...missing,
        ...parentNull,
      ];
    case 'pow2':
      return [
        ...values(3, 0.5, 2 ** 256, Number.NaN, '4'),
        ...missing,
        ...parentNull,
      ];
    case 'hex':
      return [...values('ABC', 'ZZ', 5), ...missing];
    case 'text':
      return [...values(5), ...missing];
  }
}

const setPath = (
  event: Record<string, unknown>,
  path: string,
  value: unknown,
): Record<string, unknown> => {
  const [head, ...rest] = path.split('.');
  if (rest.length === 0) {
    const { [head]: _old, ...others } = event;
    return value === undefined ? others : { ...others, [head]: value };
  }
  return {
    ...event,
    [head]: setPath(
      event[head] as Record<string, unknown>,
      rest.join('.'),
      value,
    ),
  };
};

// Picks the entry at `track`/`index` of a file whose tracks all hold events.
const position = (file: File, track: number, index: number) => {
  const t = track % file.tracks.length;
  return { t, i: index % file.tracks[t].length };
};
const replaced = (
  file: File,
  t: number,
  i: number,
  entry: unknown,
): unknown => ({
  ...file,
  tracks: file.tracks.map((events, k) =>
    k === t ? events.map((event, j) => (j === i ? entry : event)) : events,
  ),
});
const where = (t: number, i: number) =>
  `event at index ${i} of the track at index ${t}`;
const shown = (value: unknown) =>
  typeof value === 'string' ? JSON.stringify(value) : String(value);

type InvalidValue = {
  file: File;
  track: number;
  index: number;
  field: number;
  bad: number;
};

const fieldsOf = (kind: Kind | undefined) => [
  DELTA as Field,
  ...(kind?.fields ?? []),
];

// A valid event of each kind, every field at its first value: the event that
// the constructed histories break, one field and one way at a time.
const template = (kind: Kind): Event =>
  kind.key === 'endOfTrack'
    ? ({ delta: 0, endOfTrack: true } as Event)
    : (kind.fields.reduce<Record<string, unknown>>(
        (event, field) =>
          setPath(
            event,
            field.path,
            field.type === 'int'
              ? field.min
              : field.type === 'oneOf'
                ? field.values[0]
                : field.type === 'pow2'
                  ? 1
                  : '',
          ),
        Object.fromEntries(
          kind.fields
            .filter((f) => f.path.includes('.'))
            .map((f) => [f.path.split('.')[0], {}]),
        ),
      ) as Event);
const withDelta = (event: Event): Event => ({ ...event, delta: 0 });

// Which way a break goes, as a declared state.
function stateOf({ value, parentNull }: Break): string {
  if (parentNull) {
    return 'parent null';
  }
  if (value === undefined) {
    return 'missing';
  }
  if (typeof value !== 'number') {
    return 'wrong type';
  }
  if (Number.isNaN(value)) {
    return 'not a number';
  }
  if (!Number.isInteger(value) && Number.isFinite(value)) {
    return 'fraction';
  }
  return value < 0 ? 'below its range' : 'above its range';
}

// Every field of every kind, broken every way.
const EVERY_BREAK = KINDS.flatMap((kind) =>
  fieldsOf(kind).flatMap((field, f) =>
    breaks(field, kind.key).map((b, k) => ({
      kind,
      field: f,
      bad: k,
      state: stateOf(b),
      name: `${kind.key}: ${field.path}, ${b.label} ${typeof b.value === 'string' ? JSON.stringify(b.value) : String(b.value)}`,
    })),
  ),
);

oracleProperty({
  id: 'invalid value',
  law: {
    statement:
      'For every MIDI-file JSON with one event whose field holds a value outside its range (too large, too small, a fraction, NaN, the wrong type, or missing), jsonToMidi throws an error whose message says "<value> for "<path>"" (the value as JSON when it is a string, as JavaScript prints it otherwise) and "event at index i of the track at index t".',
    authority:
      'Decisions by Andrew Angelle (GitHub andrewangelle), 2026-12-12: jsonToMidi throws a clear error for a value its field cannot hold, naming the track, the index, and the field, and showing the value. Ranges from the SMF 1.0 specification.',
    limits:
      'Exactly one value is broken per file. A field inside an object that is null is missing: the message names a field inside that object.',
  },
  owns: [
    'packages/json-to-midi/src/index.ts',
    'packages/json-to-midi/src/utils/encode-track-chunk.ts',
    'packages/encode-midi-event/src/utils/create-encode-midi-event.ts',
    'packages/encode-midi-event/src/utils/encode-midi-meta-event-with-text.ts',
    'packages/encode-midi-event/src/utils/validate.ts',
    'packages/types/src/guards.ts',
  ],
  histories: {
    arbitrary: fc.record({
      file: fileArb('any', 1),
      track: fc.nat({ max: 63 }),
      index: fc.nat({ max: 63 }),
      field: fc.nat({ max: 63 }),
      bad: fc.nat({ max: 63 }),
    }),
    runs: 100,
    fixedSeeds: [1],
    bases: 1,
    states: [
      'above its range',
      'below its range',
      'fraction',
      'not a number',
      'wrong type',
      'missing',
      'parent null',
    ],
    constructed: EVERY_BREAK.map(({ kind, field, bad, state, name }) => ({
      name,
      enters: [state],
      build: (h: InvalidValue): InvalidValue => ({
        ...h,
        file: withFirst(h.file, withDelta(template(kind))),
        track: 0,
        index: 0,
        field,
        bad,
      }),
    })),
  },
  resolve: (h: InvalidValue) => {
    const { t, i } = position(h.file, h.track, h.index);
    const event = h.file.tracks[t][i];
    const kind = kindOf(event);
    const fields = fieldsOf(kind);
    const field = fields[h.field % fields.length];
    const options = breaks(field, kind?.key ?? '');
    const b = options[h.bad % options.length];
    const parent = field.path.split('.')[0];
    const broken = b.parentNull
      ? { ...(event as Record<string, unknown>), [parent]: null }
      : setPath(event as Record<string, unknown>, field.path, b.value);
    return {
      input: replaced(h.file, t, i, broken),
      t,
      i,
      path: field.path,
      parent,
      b,
    };
  },
  // The message shows the value and names the broken field; with its object
  // null, the field inside it is missing.
  model: (plan) => ({
    names: [
      plan.b.parentNull
        ? `undefined for "${plan.parent}.`
        : `${shown(plan.b.value)} for "${plan.path}"`,
      where(plan.t, plan.i),
    ],
  }),
  reached: (plan) => [stateOf(plan.b)],
  driver: (plan, observe) => write(plan.input, observe),
  check: (_plan, trace, expected): Verdict => {
    const message = seen(trace, 'error');
    if (typeof message !== 'string') {
      return violation(
        'error',
        'jsonToMidi returned instead of throwing',
        'invalid value',
        { actual: seen(trace, 'bytes'), expected },
      );
    }
    const missing = expected.names.filter((name) => !message.includes(name));
    return missing.length === 0
      ? pass
      : violation(
          'error',
          `the message does not name ${missing.join(' or ')}`,
          'invalid value',
          { actual: message, expected },
        );
  },
  calibrations: [
    {
      name: 'a message without the position',
      law: 'invalid value',
      history: { constructed: 'noteOn: noteOn.noteNumber, value 128' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'error'
            ? { ...o, value: 'Invalid value 128 for "noteOn.noteNumber".' }
            : o,
        ),
    },
    {
      name: 'a message without the value',
      law: 'invalid value',
      history: { constructed: 'noteOn: noteOn.noteNumber, value 128' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'error'
            ? {
                ...o,
                value:
                  'Cannot encode the event at index 0 of the track at index 0. Invalid value for "noteOn.noteNumber".',
              }
            : o,
        ),
    },
  ],
});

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
