// The Standard MIDI File (SMF 1.0) layout, written from the specification
// rather than from this repository's encoder or parser. Both oracles read it:
// `packages/json-to-midi/oracles` for the bytes `jsonToMidi` owes, and
// `packages/midi-to-json/oracles` to write the files whose events `midiToJson` owes.
// It registers no tests, so either oracle can import it from
// `@midi-json-tools/test-utils`.

import type { MidiEvent } from '@midi-json-tools/types';
import fc from 'fast-check';

export type Bytes = Array<number>;
export type Event = MidiEvent;

/**
 * One field of an event, with the values its bytes in the file can hold. The
 * same table generates valid events and names the invalid ones.
 */
export type Field =
  | { path: string; type: 'int'; min: number; max: number }
  | { path: string; type: 'oneOf'; values: ReadonlyArray<number | string> }
  | { path: string; type: 'pow2'; maxExponent: number }
  | { path: string; type: 'hex' }
  | { path: string; type: 'text' };

/**
 * One event kind: the key that names it in the JSON, the fields its bytes
 * hold, and the bytes the specification gives for it after the delta time.
 */
export interface Kind {
  key: string;
  fields: ReadonlyArray<Field>;
  bytes: (event: Event) => Bytes;
}

// A variable-length quantity: seven bits per byte, most significant first,
// every byte but the last with its top bit set (SMF 1.0, "Conventions").
export function vlq(value: number): Bytes {
  const out = [value % 128];
  for (
    let rest = Math.floor(value / 128);
    rest > 0;
    rest = Math.floor(rest / 128)
  ) {
    out.unshift((rest % 128) | 0x80);
  }
  return out;
}

const utf8 = (text: string): Bytes => [...new TextEncoder().encode(text)];
const fromHex = (hex: string): Bytes =>
  (hex.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16));
export const get = (event: unknown, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (value, key) => (value as Record<string, unknown> | undefined)?.[key],
      event,
    );
const num = (event: Event, path: string) => get(event, path) as number;

const int = (path: string, min: number, max: number): Field => ({
  path,
  type: 'int',
  min,
  max,
});
const DATA = 127; // a data byte of a channel message keeps its top bit clear
const BYTE = 255;

/** A delta time: at most four bytes of variable-length quantity. */
export const DELTA = {
  path: 'delta',
  type: 'int',
  min: 0,
  max: 0x0fffffff,
} as const;

// A channel message: its status nibble and channel, then its data bytes.
const channelKind = (
  key: string,
  status: number,
  data: ReadonlyArray<string>,
): Kind => ({
  key,
  fields: [
    int('channel', 0, 15),
    ...data.map((name) => int(`${key}.${name}`, 0, DATA)),
  ],
  bytes: (event) => [
    status | num(event, 'channel'),
    ...data.map((name) => num(event, `${key}.${name}`)),
  ],
});

// A meta event: FF, its type, the length of its data as a variable-length
// quantity, then the data.
const meta = (type: number, data: Bytes): Bytes => [
  0xff,
  type,
  ...vlq(data.length),
  ...data,
];

const textKind = (key: string, type: number): Kind => ({
  key,
  fields: [{ path: key, type: 'text' }],
  bytes: (event) => meta(type, utf8(get(event, key) as string)),
});

const metaKind = (
  key: string,
  type: number,
  fields: ReadonlyArray<Field>,
  data: (event: Event) => Bytes,
): Kind => ({
  key,
  fields,
  bytes: (event) => meta(type, data(event)),
});

const FRAME_RATE_BITS: Record<number, number> = {
  24: 0x00,
  25: 0x20,
  29: 0x40,
  30: 0x60,
};

/**
 * Every event kind. `unknownText` (keyed by `metaTypeByte`) comes before
 * `text`, because its JSON also has a `text` key.
 */
/**
 * The meta event types that have their own kind. A meta event of any other
 * type is `unknownMeta`, which keeps its type and its bytes (SMF 1.0:
 * readers ignore meta events they do not know; this library keeps them).
 */
const KNOWN_META_TYPES = [
  0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d,
  0x0e, 0x0f, 0x20, 0x21, 0x2f, 0x51, 0x54, 0x58, 0x59, 0x7f,
];
export const UNKNOWN_META_TYPES = Array.from({ length: 256 }, (_, type) => type)
  .filter((type) => !KNOWN_META_TYPES.includes(type))
  .map((type) => type.toString(16).toUpperCase().padStart(2, '0'));

export const KINDS: ReadonlyArray<Kind> = [
  channelKind('noteOff', 0x80, ['noteNumber', 'velocity']),
  channelKind('noteOn', 0x90, ['noteNumber', 'velocity']),
  channelKind('keyPressure', 0xa0, ['noteNumber', 'pressure']),
  channelKind('controlChange', 0xb0, ['type', 'value']),
  channelKind('programChange', 0xc0, ['programNumber']),
  channelKind('channelPressure', 0xd0, ['pressure']),
  {
    key: 'pitchBend',
    fields: [int('channel', 0, 15), int('pitchBend', 0, 16383)],
    // Fourteen bits, least significant seven first.
    bytes: (event) => [
      0xe0 | num(event, 'channel'),
      num(event, 'pitchBend') % 128,
      Math.floor(num(event, 'pitchBend') / 128),
    ],
  },
  {
    key: 'sysex',
    fields: [{ path: 'sysex', type: 'hex' }],
    bytes: (event) => {
      const data = fromHex(get(event, 'sysex') as string);
      return [0xf0, ...vlq(data.length), ...data];
    },
  },
  {
    // An F7 event: any bytes, sent as they are (SMF 1.0, "sysex events").
    key: 'escape',
    fields: [{ path: 'escape', type: 'hex' }],
    bytes: (event) => {
      const data = fromHex(get(event, 'escape') as string);
      return [0xf7, ...vlq(data.length), ...data];
    },
  },
  {
    key: 'metaTypeByte',
    fields: [
      {
        path: 'metaTypeByte',
        type: 'oneOf',
        values: ['0A', '0B', '0C', '0D', '0E', '0F'],
      },
      { path: 'text', type: 'text' },
    ],
    bytes: (event) =>
      meta(
        Number.parseInt(get(event, 'metaTypeByte') as string, 16),
        utf8(get(event, 'text') as string),
      ),
  },
  textKind('text', 0x01),
  textKind('copyrightNotice', 0x02),
  textKind('trackName', 0x03),
  textKind('instrumentName', 0x04),
  textKind('lyric', 0x05),
  textKind('marker', 0x06),
  textKind('cuePoint', 0x07),
  textKind('programName', 0x08),
  textKind('deviceName', 0x09),
  metaKind('channelPrefix', 0x20, [int('channelPrefix', 0, BYTE)], (event) => [
    num(event, 'channelPrefix'),
  ]),
  metaKind('midiPort', 0x21, [int('midiPort', 0, BYTE)], (event) => [
    num(event, 'midiPort'),
  ]),
  metaKind('endOfTrack', 0x2f, [], () => []),
  metaKind(
    'setTempo',
    0x51,
    [int('setTempo.microsecondsPerQuarter', 0, 0xffffff)],
    (event) => {
      const tempo = num(event, 'setTempo.microsecondsPerQuarter');
      return [
        Math.floor(tempo / 65536),
        Math.floor(tempo / 256) % 256,
        tempo % 256,
      ];
    },
  ),
  metaKind(
    'smpteOffset',
    0x54,
    [
      {
        path: 'smpteOffset.frameRate',
        type: 'oneOf',
        values: [24, 25, 29, 30],
      },
      int('smpteOffset.hour', 0, 31),
      int('smpteOffset.minutes', 0, BYTE),
      int('smpteOffset.seconds', 0, BYTE),
      int('smpteOffset.frame', 0, BYTE),
      int('smpteOffset.subFrame', 0, BYTE),
    ],
    // The frame rate shares the hour's byte, in its top bits.
    (event) => [
      FRAME_RATE_BITS[num(event, 'smpteOffset.frameRate')] |
        num(event, 'smpteOffset.hour'),
      ...['minutes', 'seconds', 'frame', 'subFrame'].map((name) =>
        num(event, `smpteOffset.${name}`),
      ),
    ],
  ),
  metaKind(
    'timeSignature',
    0x58,
    [
      int('timeSignature.numerator', 0, BYTE),
      { path: 'timeSignature.denominator', type: 'pow2', maxExponent: BYTE },
      int('timeSignature.metronome', 0, BYTE),
      int('timeSignature.thirtyseconds', 0, BYTE),
    ],
    // The file stores the denominator as its power of two.
    (event) => [
      num(event, 'timeSignature.numerator'),
      Math.log2(num(event, 'timeSignature.denominator')),
      num(event, 'timeSignature.metronome'),
      num(event, 'timeSignature.thirtyseconds'),
    ],
  ),
  // Key and scale are signed bytes: -7 is seven flats.
  metaKind(
    'keySignature',
    0x59,
    [int('keySignature.key', -128, 127), int('keySignature.scale', -128, 127)],
    (event) => [
      num(event, 'keySignature.key') & 0xff,
      num(event, 'keySignature.scale') & 0xff,
    ],
  ),
  metaKind(
    'sequencerSpecificData',
    0x7f,
    [{ path: 'sequencerSpecificData', type: 'hex' }],
    (event) => fromHex(get(event, 'sequencerSpecificData') as string),
  ),
  {
    key: 'unknownMeta',
    fields: [
      { path: 'unknownMeta.type', type: 'oneOf', values: UNKNOWN_META_TYPES },
      { path: 'unknownMeta.data', type: 'hex' },
    ],
    bytes: (event) =>
      meta(
        Number.parseInt(get(event, 'unknownMeta.type') as string, 16),
        fromHex(get(event, 'unknownMeta.data') as string),
      ),
  },
];

export const kindOf = (event: Event): Kind | undefined =>
  KINDS.find((kind) => kind.key in event);
export const isChannelMessage = (kind: Kind) =>
  kind.fields[0]?.path === 'channel';

const u32 = (n: number): Bytes => [
  n >>> 24,
  (n >>> 16) & 0xff,
  (n >>> 8) & 0xff,
  n & 0xff,
];
const ascii = (id: string): Bytes => [...id].map((c) => c.charCodeAt(0));
export const chunk = (id: string, data: Bytes): Bytes => [
  ...ascii(id),
  ...u32(data.length),
  ...data,
];

/** The header chunk: format, number of tracks, and division, then a longer header's extra bytes. */
export const header = (
  format: number,
  tracks: number,
  division: number,
  extra: Bytes = [],
): Bytes =>
  chunk('MThd', [
    format >> 8,
    format & 0xff,
    tracks >> 8,
    tracks & 0xff,
    division >> 8,
    division & 0xff,
    ...extra,
  ]);

/**
 * A track chunk. `running[i]` asks to leave out event i's status byte, which
 * the file may do when it repeats the status of the channel message just
 * before it (running status). A meta, sysex, or escape event cancels running
 * status (SMF 1.0, "Running status").
 */
export function track(
  events: ReadonlyArray<Event>,
  running: ReadonlyArray<boolean> = [],
): Bytes {
  const body: Bytes = [];
  let status: number | null = null;
  events.forEach((event, i) => {
    const kind = kindOf(event) as Kind;
    const bytes = kind.bytes(event);
    const omit =
      running[i] === true && isChannelMessage(kind) && bytes[0] === status;
    body.push(...vlq(event.delta), ...(omit ? bytes.slice(1) : bytes));
    status = isChannelMessage(kind) ? bytes[0] : null;
  });
  return chunk('MTrk', body);
}

export interface File {
  format: number;
  division: number;
  tracks: ReadonlyArray<ReadonlyArray<Event>>;
}

/** The whole file `jsonToMidi` owes for valid JSON: no running status, no other chunks. */
export const fileBytes = (file: File): Bytes => [
  ...header(file.format, file.tracks.length, file.division),
  ...file.tracks.flatMap((events) => track(events)),
];

/** The JSON `midiToJson` owes for an event: a note-on with velocity 0 reads as a note-off. */
export function parsed(event: Event): Event {
  const noteOn = (event as { noteOn?: { velocity: number } }).noteOn;
  if (noteOn === undefined || noteOn.velocity !== 0) {
    return event;
  }
  const { noteOn: _noteOn, ...rest } = event as Record<string, unknown>;
  return { ...rest, noteOff: noteOn } as unknown as Event;
}

// ---- Generation ----------------------------------------------------------

/** How hex payloads are spelled: upper case only, or either case. */
export type HexCase = 'upper' | 'any';

const hexArb = (hexCase: HexCase) => {
  const digits = [
    ...(hexCase === 'upper' ? '0123456789ABCDEF' : '0123456789ABCDEFabcdef'),
  ];
  return fc
    .array(fc.tuple(fc.constantFrom(...digits), fc.constantFrom(...digits)), {
      maxLength: 12,
    })
    .map(
      (pairs) => pairs.map(([a, b]) => a + b).join(''),
      (hex) => {
        if (typeof hex !== 'string' || hex.length % 2 !== 0) {
          throw new Error('not a hex payload');
        }
        return (hex.match(/../g) ?? []).map(
          (pair) => [pair[0], pair[1]] as [string, string],
        );
      },
    );
};

// Every string without lone surrogates, control characters included.
const textArb = fc.string({ unit: 'binary', maxLength: 48 });

const fieldArb = (field: Field, hexCase: HexCase): fc.Arbitrary<unknown> => {
  switch (field.type) {
    case 'int':
      return fc.integer({ min: field.min, max: field.max });
    case 'oneOf':
      return fc.constantFrom(...field.values);
    case 'pow2':
      return fc.integer({ min: 0, max: field.maxExponent }).map(
        (exponent) => 2 ** exponent,
        (value) => {
          const exponent = Math.log2(value as number);
          if (!Number.isInteger(exponent)) {
            throw new Error('not a power of two');
          }
          return exponent;
        },
      );
    case 'hex':
      return hexArb(hexCase);
    case 'text':
      return textArb;
  }
};

type Entry = [Array<string>, fc.Arbitrary<unknown>];

// Nests `a.b` paths into records, so an event arbitrary builds the JSON shape.
function recordArb(entries: ReadonlyArray<Entry>): fc.Arbitrary<unknown> {
  const groups = new Map<string, Array<Entry>>();
  for (const [[head, ...rest], arb] of entries) {
    groups.set(head, [...(groups.get(head) ?? []), [rest, arb]]);
  }
  const shape: Record<string, fc.Arbitrary<unknown>> = {};
  for (const [key, group] of groups) {
    shape[key] =
      group.length === 1 && group[0][0].length === 0
        ? group[0][1]
        : recordArb(group);
  }
  return fc.record(shape);
}

// Small deltas are the common case; the wide range reaches every length of
// variable-length quantity.
const deltaArb = fc.oneof(
  fc.integer({ min: 0, max: 200 }),
  fc.integer({ min: DELTA.min, max: DELTA.max }),
);

export const eventArb = (hexCase: HexCase): fc.Arbitrary<Event> =>
  fc.oneof(
    ...KINDS.map(
      (kind) =>
        recordArb([
          [['delta'], deltaArb],
          ...(kind.key === 'endOfTrack'
            ? [[['endOfTrack'], fc.constant(true)] as Entry]
            : kind.fields.map(
                (field): Entry => [
                  field.path.split('.'),
                  fieldArb(field, hexCase),
                ],
              )),
        ]) as fc.Arbitrary<Event>,
    ),
  );

/** A valid file: any format and division a header can hold, up to four tracks. */
export const fileArb = (hexCase: HexCase, minEvents = 0): fc.Arbitrary<File> =>
  fc.record({
    format: fc.integer({ min: 0, max: 0xffff }),
    division: fc.integer({ min: 0, max: 0xffff }),
    tracks: fc.array(
      fc.array(eventArb(hexCase), {
        minLength: minEvents,
        maxLength: MAX_EVENTS,
      }),
      {
        minLength: minEvents > 0 ? 1 : 0,
        maxLength: 4,
      },
    ),
  });

export const MAX_EVENTS = 12;

/** Puts `event` first in the first track, within the arbitrary's bounds. */
export const withFirst = (file: File, event: Event): File => ({
  ...file,
  tracks: [
    [event, ...(file.tracks[0] ?? []).slice(0, MAX_EVENTS - 1)],
    ...file.tracks.slice(1),
  ],
});
