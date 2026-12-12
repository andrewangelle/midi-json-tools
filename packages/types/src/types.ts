import type { TextEncoder } from 'node:util';

/**
 * A type of midi value found in an event object
 */
export interface MidiChannelPrefixEvent extends MidiMetaEvent {
  channelPrefix: number;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiUnknownTextEvent extends MidiMetaEvent {
  metaTypeByte: '0A' | '0B' | '0C' | '0D' | '0E' | '0F';
  text: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiTrackNameEvent extends MidiMetaEvent {
  trackName: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiTimeSignatureEvent extends MidiMetaEvent {
  timeSignature: {
    denominator: number;
    metronome: number;
    numerator: number;
    thirtyseconds: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiSysexEvent extends MidiStatusEvent {
  sysex: string;
}

/**
 * A type of midi value found in an event object: an F7 event, whose bytes are
 * sent as they are (a sysex continuation packet, or an escaped message)
 */
export interface MidiEscapeEvent extends MidiMetaEvent {
  escape: string;
}

/**
 * A type of midi value found in an event object: a meta event of a type that
 * has no event type of its own, with its metaTypeByte and its data in hex
 */
export interface MidiUnknownMetaEvent extends MidiMetaEvent {
  unknownMeta: {
    type: string;
    data: string;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiStatusEvent extends ValueMap {
  channel: number;

  delta: number;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiSmpteOffsetEvent extends MidiMetaEvent {
  smpteOffset: {
    frame: number;
    frameRate: number;
    hour: number;
    minutes: number;
    seconds: number;
    subFrame: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiSetTempoEvent extends MidiMetaEvent {
  setTempo: {
    microsecondsPerQuarter: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiSequencerSpecificEvent extends MidiMetaEvent {
  sequencerSpecificData: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiProgramNameEvent extends MidiMetaEvent {
  programName: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiTextEvent extends MidiMetaEvent {
  text: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiProgramChangeEvent extends MidiStatusEvent {
  programChange: {
    programNumber: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiPitchBendEvent extends MidiStatusEvent {
  pitchBend: number;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiNoteOnEvent extends MidiStatusEvent {
  noteOn: {
    noteNumber: number;
    velocity: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiMetaEvent extends ValueMap {
  delta: number;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiMarkerEvent extends MidiMetaEvent {
  marker: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiLyricEvent extends MidiMetaEvent {
  lyric: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiNoteOffEvent extends MidiStatusEvent {
  noteOff: {
    noteNumber: number;
    velocity: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiKeySignatureEvent extends MidiMetaEvent {
  keySignature: {
    key: number;
    scale: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiKeyPressureEvent extends MidiStatusEvent {
  keyPressure: {
    noteNumber: number;
    pressure: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiInstrumentNameEvent extends MidiMetaEvent {
  instrumentName: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiFile extends ValueMap {
  division: number;
  format: number;
  tracks: MidiEvent[][];
}

/**
 * A type of midi value found in an event object
 */
export interface MidiEndOfTrackEvent extends MidiMetaEvent {
  endOfTrack: boolean;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiDeviceNameEvent extends MidiMetaEvent {
  deviceName: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiCuePointEvent extends MidiMetaEvent {
  cuePoint: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiCopyrightNoticeEvent extends MidiMetaEvent {
  copyrightNotice: string;
}

/**
 * A type of midi value found in an event object
 */
export interface MidiChannelPressureEvent extends MidiStatusEvent {
  channelPressure: {
    pressure: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiControlChangeEvent extends MidiStatusEvent {
  controlChange: {
    type: number;
    value: number;
  };
}

/**
 * A type of midi value found in an event object
 */
export interface MidiMidiPortEvent extends MidiMetaEvent {
  midiPort: number;
}

/**
 * A union of all MidiMetaEvent and MidiStatus Event
 */
export type MidiEvent = MidiMetaEvent | MidiStatusEvent;

/**
 * A union of all midi meta event types
 */
export type MidiMetaEventType =
  | MidiChannelPrefixEvent
  | MidiCopyrightNoticeEvent
  | MidiCuePointEvent
  | MidiDeviceNameEvent
  | MidiEndOfTrackEvent
  | MidiInstrumentNameEvent
  | MidiKeySignatureEvent
  | MidiLyricEvent
  | MidiMarkerEvent
  | MidiMidiPortEvent
  | MidiProgramNameEvent
  | MidiSequencerSpecificEvent
  | MidiSetTempoEvent
  | MidiSmpteOffsetEvent
  | MidiTextEvent
  | MidiTimeSignatureEvent
  | MidiTrackNameEvent
  | MidiUnknownTextEvent
  | MidiUnknownMetaEvent;

/**
 * A union of all midi status event types
 */
export type MidiStatusEventType =
  | MidiChannelPressureEvent
  | MidiControlChangeEvent
  | MidiKeyPressureEvent
  | MidiNoteOffEvent
  | MidiNoteOnEvent
  | MidiPitchBendEvent
  | MidiProgramChangeEvent
  | MidiSysexEvent
  | MidiEscapeEvent;

/**
 * A union of possible types of ArrayBuffers
 */
export type TypedArray =
  | Float32Array
  | Float64Array
  | Int8Array
  | Int16Array
  | Int32Array
  | Uint8Array
  | Uint8ClampedArray
  | Uint16Array
  | Uint32Array;

/**
 * ValueMapBase
 */
export interface ValueMapBase {
  [key: string]: Value;
}

/**
 * ValueMap that takes in a generic
 */
export type ValueMap<ValueMap extends ValueMapBase = ValueMapBase> = {
  [P in keyof ValueMap]: ValueMap[P];
};

/**
 * A union of possible types of values that may be used
 */
export type Value =
  | boolean
  | null
  | number
  | string
  | Array<Value>
  | RegExp
  | TypedArray
  | ValueMap;

/**
 * Type def for CreateArrayBufferWithDataViewFunction
 */
export type CreateArrayBufferWithDataViewFunction = (length: number) => {
  arrayBuffer: ArrayBuffer;
  dataView: DataView;
};

/**
 * Type def for EncodeMidiEventFactory
 */
export type EncodeMidiEventFactory = (
  createArrayBufferWithDataView: CreateArrayBufferWithDataViewFunction,
  encodeMidiMetaEventWithText: EncodeMidiMetaEventWithTextFunction,
  joinArrayBuffers: JoinArrayBuffersFunction,
  writeVariableLengthQuantity: WriteVariableLengthQuantityFunction,
) => EncodeMidiEventFunction;

/**
 * Type def for EncodeMidiEventFunction
 */
export type EncodeMidiEventFunction = (
  event: Partial<MidiEvent>,
) => ArrayBuffer;

/**
 * Type def for EncodeMidiMetaEventWithTextFactory
 */
export type EncodeMidiMetaEventWithTextFactory = (
  createArrayBufferWithDataView: CreateArrayBufferWithDataViewFunction,
  joinArrayBuffers: JoinArrayBuffersFunction,
  textEncoder: TextEncoder,
  writeVariableLengthQuantity: WriteVariableLengthQuantityFunction,
) => EncodeMidiMetaEventWithTextFunction;

/**
 * Type def for EncodeMidiMetaEventWithTextFunction
 */
export type EncodeMidiMetaEventWithTextFunction = <
  MidiMetaEventExtended extends MidiMetaEvent & {
    [Key in MidiMetaEventExtendedKey]: string;
  },
  MidiMetaEventExtendedKey extends keyof MidiMetaEventExtended,
>(
  event: MidiMetaEventExtended,
  metaTypeByte: number,
  key: MidiMetaEventExtendedKey,
) => ArrayBuffer;

/**
 * Type def for JoinArrayBuffersFunction
 */
export type JoinArrayBuffersFunction = (
  arrayBuffers: ArrayBuffer[],
) => ArrayBuffer;

/**
 * Type def for WriteVariableLengthQuantityFactory
 */
export type WriteVariableLengthQuantityFactory = (
  createArrayBufferWithDataView: CreateArrayBufferWithDataViewFunction,
) => WriteVariableLengthQuantityFunction;

/**
 * Type def for WriteVariableLengthQuantityFunction
 */
export type WriteVariableLengthQuantityFunction = (
  value: number,
) => ArrayBuffer;
