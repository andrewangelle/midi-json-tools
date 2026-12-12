---
"@midi-json-tools/midi-to-json": patch
---

Files with chunks of unknown type (such as XF karaoke chunks) or a header longer than 6 bytes are no longer rejected. Unknown chunks are skipped and the header's length is honored, as the Standard MIDI File spec requires.
