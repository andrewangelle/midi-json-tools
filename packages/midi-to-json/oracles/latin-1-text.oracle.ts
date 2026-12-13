/**
 * Law `latin-1 text`: for every text meta event, `midiToJson` reads its bytes as
 * UTF-8 when they are valid UTF-8, and as Latin-1 otherwise, so the single
 * byte A9 of an older file reads as "©".
 *
 * ```ts
 * midiToJson(file([lyric bytes A9])) // → [{ delta: 0, lyric: '©' }]: not UTF-8, so Latin-1
 * ```
 *
 * The histories are byte strings, mostly not UTF-8, written as the event's
 * data; the model decodes them with the platform's UTF-8 and Latin-1
 * decoders. The driver, `read`, is shared in `midi-to-json.oracle.ts`.
 */

import { type Bytes, chunk, header, vlq } from '@midi-json-tools/test-utils';
import { differs, oracleProperty, pass, type Verdict } from '@tanstack/oracles';
import fc from 'fast-check';
import { OWNS_NOTE, read, seen } from '~oracles/shared';

// Each text meta type and the JSON of its event: the nine named kinds, then
// the unknown text types 0A to 0F.
const TEXT_TYPES: ReadonlyArray<
  [number, (text: string) => Record<string, string>]
> = [
  ...(
    [
      'text',
      'copyrightNotice',
      'trackName',
      'instrumentName',
      'lyric',
      'marker',
      'cuePoint',
      'programName',
      'deviceName',
    ] as const
  ).map((key, i): [number, (text: string) => Record<string, string>] => [
    i + 1,
    (text) => ({ [key]: text }),
  ]),
  ...[0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f].map(
    (type): [number, (text: string) => Record<string, string>] => [
      type,
      (text) => ({
        metaTypeByte: type.toString(16).toUpperCase().padStart(2, '0'),
        text,
      }),
    ],
  ),
];

type RawText = { type: number; bytes: Array<number> };

// Bytes of an older file: printable ASCII mixed with bytes above 7F, which are
// rarely valid UTF-8.
const rawTextArb = fc.record({
  type: fc.nat({ max: TEXT_TYPES.length - 1 }),
  bytes: fc.array(
    fc.oneof(
      fc.integer({ min: 0x20, max: 0x7e }),
      fc.integer({ min: 0x80, max: 0xff }),
    ),
    { maxLength: 16 },
  ),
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
  new TextDecoder(isUtf8(bytes) ? 'utf-8' : 'iso-8859-1').decode(
    new Uint8Array(bytes),
  );

const rawTextFile = (texts: ReadonlyArray<RawText>): Bytes => [
  ...header(0, 1, 96),
  ...chunk(
    'MTrk',
    texts.flatMap(({ type, bytes }) => [
      0x00,
      0xff,
      TEXT_TYPES[type][0],
      ...vlq(bytes.length),
      ...bytes,
    ]),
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
        build: (texts: Array<RawText>): Array<RawText> => [
          { type: 1, bytes: [0xa9] },
          ...texts.slice(0, 5),
        ],
      },
      {
        name: '© in UTF-8',
        enters: ['UTF-8 beyond ASCII'],
        build: (texts: Array<RawText>): Array<RawText> => [
          { type: 1, bytes: [0xc2, 0xa9] },
          ...texts.slice(0, 5),
        ],
      },
    ],
  },
  model: (texts) => ({
    division: 96,
    format: 0,
    tracks: [
      texts.map(({ type, bytes }) => ({
        delta: 0,
        ...TEXT_TYPES[type][1](textOf(bytes)),
      })),
    ],
  }),
  reached: (texts) => [
    ...(texts.some(({ bytes }) => !isUtf8(bytes)) ? ['not UTF-8'] : []),
    ...(texts.some(({ bytes }) => isUtf8(bytes) && bytes.some((b) => b > 0x7f))
      ? ['UTF-8 beyond ASCII']
      : []),
  ],
  driver: (texts, observe) => read(rawTextFile(texts), observe),
  check: (_texts, trace, expected): Verdict =>
    differs(
      'file',
      'latin-1 text',
      seen(trace, 'file') ?? { threw: seen(trace, 'error') },
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: 'A9 read as UTF-8',
      law: 'latin-1 text',
      history: { constructed: 'a single A9 byte' },
      corrupt: (trace) =>
        trace.map((o) => {
          if (o.checkpoint !== 'file') {
            return o;
          }
          const file = structuredClone(o.value) as {
            tracks: Array<Array<Record<string, unknown>>>;
          };
          file.tracks[0][0].copyrightNotice = '\uFFFD';
          return { ...o, value: file };
        }),
    },
  ],
});
