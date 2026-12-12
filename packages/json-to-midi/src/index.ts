import type { MidiFile } from '@midi-json-tools/types';
import { encodeHeaderChunk } from '~/utils/encode-header-chunk';
import { encodeTrackChunk } from '~/utils/encode-track-chunk';
import { JSONToMidiError } from '~/utils/errors';
import { joinArrayBuffers } from '~/utils/join-array-buffers';

const isUint16 = (value: unknown) =>
  Number.isInteger(value) && <number>value >= 0 && <number>value <= 0xffff;

/**
 * Whether the value has the shape of a MidiFile whose header fields fit the
 * header chunk: a division and a format of 16 bits, and up to 65535 tracks.
 */
function isMidiFile(value: unknown): value is MidiFile {
  const { division, format, tracks } = <Partial<MidiFile>>(value ?? {});

  return (
    typeof value === 'object' &&
    isUint16(division) &&
    isUint16(format) &&
    Array.isArray(tracks) &&
    isUint16(tracks.length) &&
    tracks.every((track) => Array.isArray(track))
  );
}

/**
 * This function takes in a JSON representation of a MIDI file and encodes it to binary
 */
export function jsonToMidi(midiFile: MidiFile): ArrayBufferLike {
  if (!isMidiFile(midiFile)) {
    throw new JSONToMidiError('The given JSON object seems to be invalid.');
  }

  const { division, format, tracks } = midiFile;

  return joinArrayBuffers([
    encodeHeaderChunk(division, format, tracks),
    ...tracks.map((track, index) => encodeTrackChunk(track, index)),
  ]);
}
