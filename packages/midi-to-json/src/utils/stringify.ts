const utf8 = new TextDecoder('utf-8', { fatal: true });
const latin1 = new TextDecoder('iso-8859-1');

/**
 * @name stringify
 * @description This function turns a part of a given ArrayBuffer into a String.
 * @param {DataView} dataView
 * @param {number} offset
 * @param {number} length
 * @returns {string}
 */
export function stringify(
  dataView: DataView,
  offset = 0,
  length = dataView.byteLength - (offset - dataView.byteOffset),
): string {
  const byteOffset = offset + dataView.byteOffset;
  const raw = new Uint8Array(dataView.buffer, byteOffset, length);

  // Bytes that are not valid UTF-8 fall back to iso-8859-1 (latin-1) encoding.
  // This could happen with older MIDI files (e.g., copyright symbol © as single byte 0xA9).
  // A valid UTF-8 replacement character (U+FFFD) is text like any other.
  try {
    return utf8.decode(raw);
  } catch {
    return latin1.decode(raw);
  }
}
