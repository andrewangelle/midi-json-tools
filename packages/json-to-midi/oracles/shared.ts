/**
 * The model and driver shared by the oracles that own `jsonToMidi`'s promise
 * to write the Standard MIDI File that a MIDI-file JSON describes, checked on
 * the bytes it returns and on what `midiToJson` reads back from them, and its
 * promise to refuse JSON it cannot write. They own `jsonToMidi`,
 * `encodeMidiEvent`, and the type guards that pick each event's kind.
 *
 * Three parts carry the promise. The layout: a header chunk, then one track
 * chunk per track, each event a variable-length delta time followed by the
 * event with its full status byte. The field ranges: each number in the JSON
 * goes into a fixed number of bits (seven for a channel message's data, four
 * for a channel, a signed byte for a key signature), so each has the range
 * those bits hold. The position: an event is named by its index and its
 * track's index.
 *
 * Each law has its own file: `bytes` in `smf-spec.oracle.ts`, `round trip` in
 * `round-trip.oracle.ts`, `invalid value` in `invalid-value.oracle.ts`,
 * `unencodable event` in `unencodable-event.oracle.ts`, and `invalid file` in
 * `invalid-file.oracle.ts`.
 *
 * The model is the SMF model in `@midi-json-tools/test-utils`: the layout and
 * the field table written from the specification, independent of the
 * encoder. The histories are generated files (up to four tracks of twelve
 * events of every kind, deltas over the whole four-byte range, text of any
 * string without lone surrogates). The driver, `write`, records the bytes or
 * the error's message; each check compares them with the model.
 */

import { jsonToMidi } from '@midi-json-tools/json-to-midi';
import { type Event, type File, withFirst } from '@midi-json-tools/test-utils';
import type { Observation } from '@tanstack/oracles';

// Calls the real `jsonToMidi` and records its bytes, or its error's message:
// a throw is an observation the check judges, not a crash.
export function write(
  input: unknown,
  observe: (checkpoint: string, value: unknown) => void,
) {
  try {
    observe('bytes', [...new Uint8Array(jsonToMidi(input as File as never))]);
  } catch (error) {
    observe('error', error instanceof Error ? error.message : String(error));
  }
}

export function seen(trace: ReadonlyArray<Observation>, checkpoint: string) {
  return trace.find((observation) => observation.checkpoint === checkpoint)
    ?.value;
}

const events = (file: File) => file.tracks.flat();

const textOf = (event: Event) =>
  Object.values(event).filter(
    (value): value is string => typeof value === 'string',
  );

// The states `bytes` and `round trip` declare, as a valid file reaches them.
export function fileStates(file: File): Array<string> {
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
export function boundary(name: string, event: Event) {
  return {
    name,
    enters: [name],
    build: (file: File): File => withFirst(file, event),
  };
}

export const LONG_TEXT = '€'.repeat(43); // 129 bytes of UTF-8: the length needs two bytes

// Picks the entry at `track`/`index` of a file whose tracks all hold events.
export function position(file: File, track: number, index: number) {
  const t = track % file.tracks.length;
  return { t, i: index % file.tracks[t].length };
}

export function replaced(
  file: File,
  t: number,
  i: number,
  entry: unknown,
): unknown {
  return {
    ...file,
    tracks: file.tracks.map((events, k) =>
      k === t ? events.map((event, j) => (j === i ? entry : event)) : events,
    ),
  };
}

export function where(t: number, i: number) {
  return `event at index ${i} of the track at index ${t}`;
}
