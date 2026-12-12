---
"@midi-json-tools/types": minor
"@midi-json-tools/encode-midi-event": minor
"@midi-json-tools/json-to-midi": minor
"@midi-json-tools/midi-to-json": minor
---

Meta events of a type with no event type of its own (such as sequence number, FF 00) no longer throw. They read and write as `{ delta, unknownMeta: { type: '<hex>', data: '<hex>' } }`, with a new `MidiUnknownMetaEvent` type and `isMidiUnknownMetaEvent` guard.
