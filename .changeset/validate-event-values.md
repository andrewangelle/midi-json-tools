---
"@midi-json-tools/encode-midi-event": minor
"@midi-json-tools/json-to-midi": minor
---

Values that a MIDI file cannot hold (a note number above 127, a channel above 15, a fraction, a missing field, and so on) now throw instead of being written as corrupt bytes. Errors name the event's position, the field, and the value, for example `Cannot encode the event at index 3 of the track at index 2. Invalid value 200 for "noteOn.noteNumber".`, and an entry that is not an event says `Unencodable event.` Any input that is not a MIDI file object now throws `The given JSON object seems to be invalid.`
