---
"@midi-json-tools/midi-to-json": patch
---

The error for an event with an unusable status byte now names the byte it found, for example `Cannot parse a midi event with a status byte of "F3"`.
