---
"@midi-json-tools/midi-to-json": patch
---

Text containing a replacement character (U+FFFD) is no longer garbled. The Latin-1 fallback for older files now applies only when a text event's bytes are not valid UTF-8.
