/**
 * The model and driver shared by the oracles that own `midiToJson`'s promise
 * to read every Standard MIDI File into the events it holds, checked on the
 * JSON it returns for files written the ways the specification allows. They
 * own `midiToJson` and its parsers in `packages/midi-to-json/src`.
 *
 * Three parts carry the promise. The status: each channel message's status
 * byte, written or carried over by running status. The chunks: a header chunk
 * whose length the reader honors, track chunks, and chunks of any other type
 * that the reader skips. The events: each event's JSON, as `smf-model` in
 * `@midi-json-tools/test-utils` describes it, with F7 events as `escape` and
 * meta events of a type with no kind of their own as `unknownMeta`.
 *
 * Each law has its own file: `parse` in `smf-spec.oracle.ts`, `chunks` in
 * `transform-round-trip.oracle.ts`, `latin-1 text` in
 * `latin-1-text.oracle.ts`, and `not a midi file` in
 * `non-midi-file.oracle.ts`.
 *
 * The model is the generated events themselves: a history is a list of
 * tracks, each event with a request to use running status, and `smf-model`
 * writes the file, leaving out a status byte only where the specification
 * allows it (after a channel message with the same status; a meta, sysex, or
 * escape event cancels running status). The expected JSON is the events, with
 * each velocity-0 noteOn as a noteOff. The driver calls `midiToJson` on the
 * bytes and records its JSON or its error.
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
import type { Observation } from '@tanstack/oracles';
import fc from 'fast-check';

export type Step = { event: Event; running: boolean };
export type Track = Array<Step>;
type Alien = { id: string; data: Array<number> };
export type Song = { format: number; division: number; tracks: Array<Track> };
export type Container = Song & {
  headerExtra: Array<number>;
  aliens: Array<{ before: number; alien: Alien }>;
};

const stepArb = fc.record({ event: eventArb('upper'), running: fc.boolean() });

const trackArb = fc.array(stepArb, { maxLength: MAX_EVENTS });

export const songShape = {
  format: fc.integer({ min: 0, max: 0xffff }),
  division: fc.integer({ min: 0, max: 0xffff }),
  tracks: fc.array(trackArb, { maxLength: 4 }),
};

/** The file: the header, then the tracks, with each unknown chunk before the track it names. */
export function bytesOf(
  song: Song,
  headerExtra: Bytes = [],
  aliens: Container['aliens'] = [],
): Bytes {
  const out = header(
    song.format,
    song.tracks.length,
    song.division,
    headerExtra,
  );
  for (let i = 0; i <= song.tracks.length; i++) {
    for (const { before, alien } of aliens) {
      if (Math.min(before, song.tracks.length) === i) {
        out.push(...chunk(alien.id, alien.data));
      }
    }
    if (i < song.tracks.length) {
      const steps = song.tracks[i];
      out.push(
        ...track(
          steps.map((s) => s.event),
          steps.map((s) => s.running),
        ),
      );
    }
  }
  return out;
}

// The model: the events the history holds, as `midiToJson` owes them.
export function expectedOf(song: Song) {
  return {
    division: song.division,
    format: song.format,
    tracks: song.tracks.map((steps) => steps.map((s) => parsed(s.event))),
  };
}

export function read(
  bytes: Bytes,
  observe: (checkpoint: string, value: unknown) => void,
) {
  try {
    observe('file', midiToJson(new Uint8Array(bytes).buffer));
  } catch (error) {
    observe('error', error instanceof Error ? error.message : String(error));
  }
}

export function seen(trace: ReadonlyArray<Observation>, checkpoint: string) {
  return trace.find((observation) => observation.checkpoint === checkpoint)
    ?.value;
}

export const OWNS_NOTE = 'midiToJson and its parsers';
