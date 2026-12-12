---
"@midi-json-tools/types": minor
"@midi-json-tools/encode-midi-event": minor
"@midi-json-tools/json-to-midi": minor
"@midi-json-tools/midi-to-json": minor
---

Support F7 (escape) events, such as split sysex packets. They read and write as `{ delta, escape: '<hex>' }`, with a new `MidiEscapeEvent` type and `isMidiEscapeEvent` guard.
