import {
  createArrayBufferWithDataView,
  encodeMidiEvent,
  writeVariableLengthQuantity,
} from '@midi-json-tools/encode-midi-event';
import type { MidiEvent } from '@midi-json-tools/types';
import { JSONToMidiError } from '~/utils/errors';
import { joinArrayBuffers } from '~/utils/join-array-buffers';

/**
 * @name encodeDelta
 * @description This function encodes a delta time, which a variable-length quantity of at most four bytes holds
 * @param {unknown} delta
 * @returns {ArrayBuffer}
 */
function encodeDelta(delta: unknown): ArrayBuffer {
  if (
    !Number.isInteger(delta) ||
    <number>delta < 0 ||
    <number>delta > 0x0fffffff
  ) {
    throw new Error(
      `Invalid value ${typeof delta === 'string' ? JSON.stringify(delta) : String(delta)} for "delta".`,
    );
  }

  return writeVariableLengthQuantity(<number>delta);
}

/**
 * @name encodeTrackChunk
 * @description This function encodes a JSON representation of a midi track to binary
 * @param {MidiEvent[]} track
 * @param {number} trackIndex
 * @returns {ArrayBufferLIke}
 */
export function encodeTrackChunk(
  track: MidiEvent[],
  trackIndex: number,
): ArrayBufferLike {
  const { arrayBuffer, dataView } = createArrayBufferWithDataView(8);

  const arrayBuffers = [arrayBuffer];

  let byteLength = 0;

  // Write MTrk as number.
  dataView.setUint32(0, 1297379947);

  track.forEach((message, index) => {
    try {
      const messageArrayBuffer = encodeMidiEvent(message);
      const deltaArrayBuffer = encodeDelta(message.delta);

      byteLength += deltaArrayBuffer.byteLength + messageArrayBuffer.byteLength;

      arrayBuffers.push(deltaArrayBuffer, messageArrayBuffer);
    } catch (err) {
      throw new JSONToMidiError(
        `Cannot encode the event at index ${index} of the track at index ${trackIndex}. ${(err as Error).message}`,
      );
    }
  });

  dataView.setUint32(4, byteLength);

  return joinArrayBuffers(arrayBuffers);
}
