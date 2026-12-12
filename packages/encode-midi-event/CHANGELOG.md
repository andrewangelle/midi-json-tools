# @midi-json-tools/encode-midi-event

## 3.1.0

### Minor Changes

- 295a0ad: Support F7 (escape) events, such as split sysex packets. They read and write as `{ delta, escape: '<hex>' }`, with a new `MidiEscapeEvent` type and `isMidiEscapeEvent` guard.
- 295a0ad: Meta events of a type with no event type of its own (such as sequence number, FF 00) no longer throw. They read and write as `{ delta, unknownMeta: { type: '<hex>', data: '<hex>' } }`, with a new `MidiUnknownMetaEvent` type and `isMidiUnknownMetaEvent` guard.
- 295a0ad: Values that a MIDI file cannot hold (a note number above 127, a channel above 15, a fraction, a missing field, and so on) now throw instead of being written as corrupt bytes. Errors name the event's position, the field, and the value, for example `Cannot encode the event at index 3 of the track at index 2. Invalid value 200 for "noteOn.noteNumber".`, and an entry that is not an event says `Unencodable event.` Any input that is not a MIDI file object now throws `The given JSON object seems to be invalid.`

### Patch Changes

- Updated dependencies [295a0ad]
- Updated dependencies [295a0ad]
  - @midi-json-tools/types@1.1.0

## 3.0.0

### Major Changes

- 99ba2bb: Package renamed from @midi-json-tools/json-midi-message-encoder to @midi-json-tools/encode-midi-event. Fixing incorrect status bytes for channel and key pressure events.

### Patch Changes

- 557db7d: Version bump only. Setting up the new packages with JSR publishing
- 741a004: Version bump only
- 0ebd957: Version bump only.
- c65e766: Version bump only to verify marking test-utils as private
- 21896ec: Version bump only. Testing automated publishing flow for JSR
- Updated dependencies [557db7d]
- Updated dependencies [741a004]
- Updated dependencies [99ba2bb]
- Updated dependencies [0ebd957]
- Updated dependencies [c65e766]
- Updated dependencies [21896ec]
  - @midi-json-tools/types@1.0.0

## 3.0.0-next.5

### Patch Changes

- ccef756: Version bump only
- Updated dependencies [ccef756]
  - @midi-json-tools/types@1.0.0-next.5

## 3.0.0-next.4

### Patch Changes

- e184bd6: Version bump only.
- Updated dependencies [e184bd6]
  - @midi-json-tools/types@1.0.0-next.4

## 3.0.0-next.3

### Patch Changes

- 1ad1150: Version bump only. Testing automated publishing flow for JSR
- Updated dependencies [1ad1150]
  - @midi-json-tools/types@1.0.0-next.3

## 3.0.0-next.2

### Patch Changes

- 0ddcf43: Version bump only. Setting up the new packages with JSR publishing
- Updated dependencies [0ddcf43]
  - @midi-json-tools/types@1.0.0-next.2

## 3.0.0-next.1

### Patch Changes

- 7799a33: Version bump only to verify marking test-utils as private
- Updated dependencies [7799a33]
  - @midi-json-tools/types@1.0.0-next.1

## 3.0.0-next.0

### Major Changes

- 61ca4e1: Package renamed from @midi-json-tools/json-midi-message-encoder to @midi-json-tools/encode-midi-event

### Patch Changes

- Updated dependencies [61ca4e1]
  - @midi-json-tools/types@1.0.0-next.0

## 2.0.1

### Patch Changes

- 51f3b46: Remove changesets fromd dependency to devDependencies

## 2.0.0

### Major Changes

- cce6b34: BREAKING: Migrate to ESM only. Remove support for cjs builds

## 1.2.0

### Minor Changes

- 90dc322: Updating vite, vitest, typescript packages to latest. Migrating package manager to pnpm

## 1.1.1

### Patch Changes

- 882c78a: Adding third party license info

## 1.1.0

### Minor Changes

- 544f7cf: Add MIT license. Export type guards from message encoder

## 1.0.9

### Patch Changes

- 804fe76: Add symbols to exports

## 1.0.8

### Patch Changes

- 1d63a0c: Add symbol definitions for jsr score

## 1.0.7

### Patch Changes

- eaaba5d: Testing JSR publish

## 1.0.6

### Patch Changes

- 61730ff: Testing JSR Publish

## 1.0.5

### Patch Changes

- 6c354bb: Adding jsr config, Adding symbol information to utils

## 1.0.4

### Patch Changes

- 53ce1f4: Testing automation

## 1.0.3

### Patch Changes

- f128621: Testing automated publishing

## 1.0.2

### Patch Changes

- f027126: Testing Automated publish

## 1.0.1

### Patch Changes

- Testing publish

## 1.0.0

### Major Changes

- First release

## 0.2.0

### Minor Changes

- Trying again

## 0.1.1

### Patch Changes

- Second attempt

## 0.1.0

### Minor Changes

- Initial publish
