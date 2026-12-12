import type { MidiEvent, MidiFile } from '@midi-json-tools/types';
import { parseHeaderChunk } from '~/utils/parse-header-chunk';
import { parseTrackChunk } from '~/utils/parse-track-chunk';
import { stringify } from '~/utils/stringify';

/**
 * @name midiToJson
 * @description This function takes in an array buffer and returns a JSON representation of MIDI data
 * @param {ArrayBuffer} arrayBuffer
 * @returns {MidiFile}
 */
export function midiToJson(arrayBuffer: ArrayBuffer): MidiFile {
  const dataView = new DataView(arrayBuffer);

  const header = parseHeaderChunk(dataView);

  let offset = 8 + header.length;

  const tracks: MidiEvent[][] = [];

  while (tracks.length < header.numberOfTracks) {
    // Chunks of any type other than MTrk are skipped, as the SMF spec asks.
    if (stringify(dataView, offset, 4) === 'MTrk') {
      let track: MidiEvent[];

      ({ offset, track } = parseTrackChunk(dataView, offset));

      tracks.push(track);
    } else {
      offset += 8 + dataView.getUint32(offset + 4);
    }
  }

  return {
    division: header.division,
    format: header.format,
    tracks,
  };
}
