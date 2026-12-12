import type { EncodeMidiEventFactory } from '@midi-json-tools/types';
import {
  isMidiChannelPrefixEvent,
  isMidiChannelPressureEvent,
  isMidiControlChangeEvent,
  isMidiCopyrightNoticeEvent,
  isMidiCuePointEvent,
  isMidiDeviceNameEvent,
  isMidiEndOfTrackEvent,
  isMidiEscapeEvent,
  isMidiInstrumentNameEvent,
  isMidiKeyPressureEvent,
  isMidiKeySignatureEvent,
  isMidiLyricEvent,
  isMidiMarkerEvent,
  isMidiMidiPortEvent,
  isMidiNoteOffEvent,
  isMidiNoteOnEvent,
  isMidiPitchBendEvent,
  isMidiProgramChangeEvent,
  isMidiProgramNameEvent,
  isMidiSequencerSpecificEvent,
  isMidiSetTempoEvent,
  isMidiSmpteOffsetEvent,
  isMidiSysexEvent,
  isMidiTextEvent,
  isMidiTimeSignatureEvent,
  isMidiTrackNameEvent,
  isMidiUnknownMetaEvent,
  isMidiUnknownTextEvent,
} from '@midi-json-tools/types';
import { hexBytes, integer, invalidValue } from '~/utils/validate';

/**
 * @name createEncodeMidiEvent
 * @description Factory function for EncodeMidiEventFunction
 */
export const createEncodeMidiEvent: EncodeMidiEventFactory = (
  createArrayBufferWithDataView,
  encodeMidiMetaEventWithText,
  joinArrayBuffers,
  writeVariableLengthQuantity,
) => {
  // Bytes of an event, each checked against the values its bits hold.
  const encodeBytes = (bytes: ArrayLike<number>) => {
    const { arrayBuffer, dataView } = createArrayBufferWithDataView(
      bytes.length,
    );

    for (let i = 0; i < bytes.length; i += 1) {
      dataView.setUint8(i, bytes[i]);
    }

    return arrayBuffer;
  };

  // A channel message: its status nibble with the channel, then its data bytes.
  const encodeChannelMessage = (
    status: number,
    channel: unknown,
    data: ReadonlyArray<[unknown, string]>,
  ) =>
    encodeBytes([
      status | integer(channel, 'channel', 0, 15),
      ...data.map(([value, path]) => integer(value, path, 0, 0x7f)),
    ]);

  // An event whose length precedes its bytes: a sysex (F0) or escape (F7)
  // event, or a meta event (FF and its metaTypeByte).
  const encodeWithLength = (prefix: ReadonlyArray<number>, data: Uint8Array) =>
    joinArrayBuffers([
      encodeBytes(prefix),
      writeVariableLengthQuantity(data.length),
      <ArrayBuffer>data.buffer,
    ]);

  const encodeMetaEvent = (metaTypeByte: number, data: ArrayLike<number>) =>
    encodeWithLength([0xff, metaTypeByte], Uint8Array.from(data));

  return (event) => {
    if (typeof event !== 'object' || event === null || Array.isArray(event)) {
      throw new Error('Unencodable event.');
    }

    if (isMidiChannelPrefixEvent(event)) {
      return encodeMetaEvent(0x20, [
        integer(event.channelPrefix, 'channelPrefix', 0, 0xff),
      ]);
    }

    if (isMidiChannelPressureEvent(event)) {
      return encodeChannelMessage(0xd0, event.channel, [
        [event.channelPressure?.pressure, 'channelPressure.pressure'],
      ]);
    }

    if (isMidiControlChangeEvent(event)) {
      return encodeChannelMessage(0xb0, event.channel, [
        [event.controlChange?.type, 'controlChange.type'],
        [event.controlChange?.value, 'controlChange.value'],
      ]);
    }

    if (isMidiCopyrightNoticeEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x02, 'copyrightNotice');
    }

    if (isMidiCuePointEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x07, 'cuePoint');
    }

    if (isMidiDeviceNameEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x09, 'deviceName');
    }

    if (isMidiEndOfTrackEvent(event)) {
      return encodeMetaEvent(0x2f, []);
    }

    if (isMidiInstrumentNameEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x04, 'instrumentName');
    }

    if (isMidiKeyPressureEvent(event)) {
      return encodeChannelMessage(0xa0, event.channel, [
        [event.keyPressure?.noteNumber, 'keyPressure.noteNumber'],
        [event.keyPressure?.pressure, 'keyPressure.pressure'],
      ]);
    }

    if (isMidiKeySignatureEvent(event)) {
      // Key and scale are signed bytes: -7 is seven flats.
      return encodeMetaEvent(0x59, [
        integer(event.keySignature?.key, 'keySignature.key', -128, 127) & 0xff,
        integer(event.keySignature.scale, 'keySignature.scale', -128, 127) &
          0xff,
      ]);
    }

    if (isMidiLyricEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x05, 'lyric');
    }

    if (isMidiMarkerEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x06, 'marker');
    }

    if (isMidiMidiPortEvent(event)) {
      return encodeMetaEvent(0x21, [
        integer(event.midiPort, 'midiPort', 0, 0xff),
      ]);
    }

    if (isMidiNoteOffEvent(event)) {
      return encodeChannelMessage(0x80, event.channel, [
        [event.noteOff?.noteNumber, 'noteOff.noteNumber'],
        [event.noteOff?.velocity, 'noteOff.velocity'],
      ]);
    }

    if (isMidiNoteOnEvent(event)) {
      return encodeChannelMessage(0x90, event.channel, [
        [event.noteOn?.noteNumber, 'noteOn.noteNumber'],
        [event.noteOn?.velocity, 'noteOn.velocity'],
      ]);
    }

    if (isMidiPitchBendEvent(event)) {
      // Fourteen bits, least significant seven first.
      const pitchBend = integer(event.pitchBend, 'pitchBend', 0, 0x3fff);

      return encodeChannelMessage(0xe0, event.channel, [
        [pitchBend & 0x7f, 'pitchBend'],
        [pitchBend >> 7, 'pitchBend'],
      ]);
    }

    if (isMidiProgramChangeEvent(event)) {
      return encodeChannelMessage(0xc0, event.channel, [
        [event.programChange?.programNumber, 'programChange.programNumber'],
      ]);
    }

    if (isMidiProgramNameEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x08, 'programName');
    }

    if (isMidiSequencerSpecificEvent(event)) {
      return encodeMetaEvent(
        0x7f,
        hexBytes(event.sequencerSpecificData, 'sequencerSpecificData'),
      );
    }

    if (isMidiSetTempoEvent(event)) {
      const microsecondsPerQuarter = integer(
        event.setTempo?.microsecondsPerQuarter,
        'setTempo.microsecondsPerQuarter',
        0,
        0xffffff,
      );

      return encodeMetaEvent(0x51, [
        microsecondsPerQuarter >> 16,
        (microsecondsPerQuarter >> 8) & 0xff,
        microsecondsPerQuarter & 0xff,
      ]);
    }

    if (isMidiSmpteOffsetEvent(event)) {
      const frameRate = event.smpteOffset?.frameRate;
      const frameRateBits = FRAME_RATE_BITS.get(frameRate);

      if (frameRateBits === undefined) {
        invalidValue('smpteOffset.frameRate', frameRate);
      }

      // The frame rate shares the hour's byte, in its top bits.
      return encodeMetaEvent(0x54, [
        frameRateBits |
          integer(event.smpteOffset.hour, 'smpteOffset.hour', 0, 0x1f),
        ...(['minutes', 'seconds', 'frame', 'subFrame'] as const).map((key) =>
          integer(event.smpteOffset[key], `smpteOffset.${key}`, 0, 0xff),
        ),
      ]);
    }

    if (isMidiSysexEvent(event)) {
      return encodeWithLength([0xf0], hexBytes(event.sysex, 'sysex'));
    }

    if (isMidiEscapeEvent(event)) {
      return encodeWithLength([0xf7], hexBytes(event.escape, 'escape'));
    }

    if (isMidiTimeSignatureEvent(event)) {
      // The file stores the denominator as its power of two.
      const denominator = event.timeSignature?.denominator;
      const exponent =
        typeof denominator === 'number' ? Math.log2(denominator) : Number.NaN;

      if (!Number.isInteger(exponent) || exponent < 0 || exponent > 0xff) {
        invalidValue('timeSignature.denominator', denominator);
      }

      return encodeMetaEvent(0x58, [
        integer(
          event.timeSignature.numerator,
          'timeSignature.numerator',
          0,
          0xff,
        ),
        exponent,
        integer(
          event.timeSignature.metronome,
          'timeSignature.metronome',
          0,
          0xff,
        ),
        integer(
          event.timeSignature.thirtyseconds,
          'timeSignature.thirtyseconds',
          0,
          0xff,
        ),
      ]);
    }

    if (isMidiUnknownMetaEvent(event)) {
      // A type with an event type of its own would read back as that event.
      const type = event.unknownMeta?.type;

      if (!UNKNOWN_META_TYPE_BYTES.includes(type)) {
        invalidValue('unknownMeta.type', type);
      }

      return encodeMetaEvent(
        Number.parseInt(type, 16),
        hexBytes(event.unknownMeta.data, 'unknownMeta.data'),
      );
    }

    if (isMidiUnknownTextEvent(event)) {
      if (!UNKNOWN_TEXT_META_TYPE_BYTES.includes(event.metaTypeByte)) {
        invalidValue('metaTypeByte', event.metaTypeByte);
      }

      return encodeMidiMetaEventWithText(
        event,
        Number.parseInt(event.metaTypeByte, 16),
        'text',
      );
    }

    if (isMidiTextEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x01, 'text');
    }

    if (isMidiTrackNameEvent(event)) {
      return encodeMidiMetaEventWithText(event, 0x03, 'trackName');
    }

    throw new Error('Unencodable event.');
  };
};

const FRAME_RATE_BITS = new Map<unknown, number>([
  [24, 0x00],
  [25, 0x20],
  [29, 0x40],
  [30, 0x60],
]);

const UNKNOWN_TEXT_META_TYPE_BYTES: ReadonlyArray<unknown> = [
  '0A',
  '0B',
  '0C',
  '0D',
  '0E',
  '0F',
];

// The metaTypeBytes that have an event type of its own.
const KNOWN_META_TYPE_BYTES = [
  0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d,
  0x0e, 0x0f, 0x20, 0x21, 0x2f, 0x51, 0x54, 0x58, 0x59, 0x7f,
];

const UNKNOWN_META_TYPE_BYTES: ReadonlyArray<unknown> = Array.from(
  { length: 0x100 },
  (_, type) => type,
)
  .filter((type) => !KNOWN_META_TYPE_BYTES.includes(type))
  .map((type) => type.toString(16).toUpperCase().padStart(2, '0'));
