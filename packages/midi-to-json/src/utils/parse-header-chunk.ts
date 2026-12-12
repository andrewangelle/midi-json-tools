import { stringify } from '~/utils/stringify';

/**
 * @name parseHeaderChunk
 * @description This function handles parsing the header information for a midi file
 * @param {DataView} dataView
 * @returns {Record<string, number>}
 */
export function parseHeaderChunk(dataView: DataView): {
  division: number;
  format: number;
  length: number;
  numberOfTracks: number;
} {
  if (dataView.byteLength < 14) {
    throw new Error(
      `Expected at least 14 bytes instead of ${dataView.byteLength}`,
    );
  }

  if (stringify(dataView, 0, 4) !== 'MThd') {
    throw new Error(
      `Unexpected characters "${stringify(dataView, 0, 4)}" found instead of "MThd"`,
    );
  }

  // A longer header may carry parameters added after SMF 1.0: read past them.
  const length = dataView.getUint32(4);

  if (length < 6) {
    throw new Error(
      `The header has an unexpected length of ${length} instead of at least 6`,
    );
  }

  const format = dataView.getUint16(8);

  const numberOfTracks = dataView.getUint16(10);

  const division = dataView.getUint16(12);

  return {
    division,
    format,
    length,
    numberOfTracks,
  };
}
