import type { MidiMetaEvent } from '@midi-json-tools/types';
import { isMidiStatusEvent } from '@midi-json-tools/types';
import { parseEvent } from '~/utils/parse-event';

/**
 * @name parseTrackChunk
 * @description This function handles parsing the track chunk (MTrk) that starts at the given offset of a midi file
 * @param {DataView} dataView
 * @param {number} offset
 * @returns {object}
 */
export function parseTrackChunk(
  dataView: DataView,
  offset: number,
): {
  offset: number;
  track: MidiMetaEvent[];
} {
  const events = [];
  const length = dataView.getUint32(offset + 4) + offset + 8;

  let lastStatusByte: null | number = null;
  let nextOffset = offset + 8;

  while (nextOffset < length) {
    const result = parseEvent(dataView, nextOffset, lastStatusByte);
    const { event, eventTypeByte } = result;

    events.push(event);
    nextOffset = result.offset;

    if (isMidiStatusEvent(event) && (eventTypeByte & 0x80) > 0) {
      lastStatusByte = eventTypeByte;
    }
  }

  return {
    offset: nextOffset,
    track: events,
  };
}
