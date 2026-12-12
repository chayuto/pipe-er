# ADR 0005: Procedural Web Audio instead of audio files

**Status:** accepted

**Context.** The game needs a stamp, a lever, a chute, a pager and alarms, with no asset pipeline and no backend.

**Decision.** Every cue is synthesized with the Web Audio API through one master chain (voice → mute gain → compressor).
The context is created lazily on the first user gesture and resumed whenever the browser suspends it. Mute ramps over 15 ms
and is stored in `localStorage` (inside try/catch).

**Consequences.** 0 KB of audio assets. Behaviour must be checked per browser (autoplay policy, Safari/Chrome "interrupted"
state), which is why audio is in the QA matrix. Alarm cadences follow the IEC 60601-1-8 pulse structure for familiarity.
