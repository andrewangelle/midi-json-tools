/**
 * Law `invalid value`: for every file with one event whose field holds a
 * value outside its range (too large, too small, a fraction, NaN, the wrong
 * type, or missing), `jsonToMidi` throws an error whose message says
 * "<value> for "<path>"", the value as JSON when it is a string and as
 * JavaScript prints it otherwise, and "event at index i of the track at
 * index t".
 *
 * ```ts
 * jsonToMidi(fileWith({ channel: 0, delta: 0, noteOn: { noteNumber: 200, velocity: 64 } })) // → throws naming "noteOn.noteNumber", its index and its track's
 * ```
 *
 * A note number of 200 written as the byte C8 reads back as C8, but every
 * other MIDI reader takes C8 for a program-change status, so a value that no
 * byte of the file can hold must be refused rather than written. A meta event
 * of a type that has no kind of its own is `unknownMeta`, and its type must
 * be one of those: `{ type: '51' }` would read back as a setTempo.
 *
 * The histories take a valid file and break exactly one thing; the
 * constructed ones break every field of every kind, each way. The driver,
 * `write`, is shared in `shared.ts`.
 */

import {
  DELTA,
  type Event,
  type Field,
  type File,
  fileArb,
  KINDS,
  type Kind,
  kindOf,
  withFirst,
} from '@midi-json-tools/test-utils';
import {
  oracleProperty,
  pass,
  type Verdict,
  violation,
} from '@tanstack/oracles';
import fc from 'fast-check';
import { position, replaced, seen, where, write } from '~oracles/shared';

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
