import type { MidiEscapeEvent, MidiSysexEvent } from '@midi-json-tools/types';
import { hexify } from '~/utils/hexify';
import { readVariableLengthQuantity } from '~/utils/read-variable-length-quantity';

/**
 * @name parseBytes
 * @description This function reads a variable-length quantity and that many bytes after it as a hexadecimal String
 * @param {DataView} dataView
 * @param {number} offset
 * @returns {object}
 */
function parseBytes(
  dataView: DataView,
  offset: number,
): { bytes: string; offset: number } {
  const { offset: nextOffset, value: length } = readVariableLengthQuantity(
    dataView,
    offset,
  );

  return {
    bytes: hexify(dataView, nextOffset, length),
    offset: nextOffset + length,
  };
}

/**
 * @name parseSysexEvent
 * @description This function handles parsing system exclusive messages for a midi event
 * @param {DataView} dataView
 * @param {number} offset
 * @returns {object}
 */
export function parseSysexEvent(
  dataView: DataView,
  offset: number,
): { event: MidiSysexEvent; offset: number } {
  const { bytes, offset: nextOffset } = parseBytes(dataView, offset);

  return { event: <MidiSysexEvent>{ sysex: bytes }, offset: nextOffset };
}

/**
 * @name parseEscapeEvent
 * @description This function handles parsing an F7 event, whose bytes are sent as they are
 * @param {DataView} dataView
 * @param {number} offset
 * @returns {object}
 */
export function parseEscapeEvent(
  dataView: DataView,
  offset: number,
): { event: MidiEscapeEvent; offset: number } {
  const { bytes, offset: nextOffset } = parseBytes(dataView, offset);

  return { event: <MidiEscapeEvent>{ escape: bytes }, offset: nextOffset };
}
