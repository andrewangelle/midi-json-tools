# @midi-json-tools/types

## 1.1.0

### Minor Changes

- 295a0ad: Support F7 (escape) events, such as split sysex packets. They read and write as `{ delta, escape: '<hex>' }`, with a new `MidiEscapeEvent` type and `isMidiEscapeEvent` guard.
- 295a0ad: Meta events of a type with no event type of its own (such as sequence number, FF 00) no longer throw. They read and write as `{ delta, unknownMeta: { type: '<hex>', data: '<hex>' } }`, with a new `MidiUnknownMetaEvent` type and `isMidiUnknownMetaEvent` guard.

## 1.0.0

### Major Changes

- 99ba2bb: First release

### Patch Changes

- 557db7d: Version bump only. Setting up the new packages with JSR publishing
- 741a004: Version bump only
- 0ebd957: Version bump only.
- c65e766: Version bump only to verify marking test-utils as private
- 21896ec: Version bump only. Testing automated publishing flow for JSR

## 1.0.0-next.5

### Patch Changes

- ccef756: Version bump only

## 1.0.0-next.4

### Patch Changes

- e184bd6: Version bump only.

## 1.0.0-next.3

### Patch Changes

- 1ad1150: Version bump only. Testing automated publishing flow for JSR

## 1.0.0-next.2

### Patch Changes

- 0ddcf43: Version bump only. Setting up the new packages with JSR publishing

## 1.0.0-next.1

### Patch Changes

- 7799a33: Version bump only to verify marking test-utils as private

## 1.0.0-next.0

### Major Changes

- 61ca4e1: First release
