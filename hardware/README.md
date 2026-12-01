# Hardware

This is where a starter keeps what a person prints and solders. The names below are the ones to use, so that the same thing is in the same place in every starter.

| What | Where | Formats |
|---|---|---|
| Case and button models | `hardware/case/` | STEP for editing, and STL or 3MF for printing |
| Wiring | `hardware/wiring.md` | a table of pins, and a picture |
| Parts list | `hardware/parts.md` | the part, how many, and where it was bought |

What goes in this folder is under the CERN Open Hardware Licence, version 2, weakly reciprocal (`LICENSES/CERN-OHL-W-2.0.txt`). Anyone may build the design and sell what they build. A changed design that is passed on is shared under the same licence.

None of those files is here yet. A printed case and a button board exist for this console and have not been brought into this repository. Until they are:

- the pins for both boards are in `firmware/main/pins.h`;
- `firmware/README.md` has the wiring tables and the measurements.
