# Sending a change

Changes are welcome: to the console, the compiler, the emulator, the documents and the starter standard.

A game of your own does not come here. It stays in your fork, and that is how it is meant to work: fork this repository, add your game, and it is yours (`README.md`, Licence).

## Before you send one

- `npm test` exits 0. It is the one command that proves the repository.
- No long dashes in any text file: the lint fails on them.
- Say what made the change. Hocus Pocket is built with AI models and is proud of it. Keep the co-author line your tool adds to the commit, and add a model that wrote a good part of the change to `CREDITS.md`.
- A change to the console's contract (`docs/CONSOLE-SPEC.md`) or to the starter standard (`docs/STANDARD.md`) reaches every game already made. Open an issue first.

## The licence of what you send

What you send comes in under the licence it goes out under (`README.md`, Licence): Apache-2.0 for code, CC BY 4.0 for documents, MIT-0 for the sample games and for the code samples inside documents, and CERN-OHL-W v2 for hardware files. The project asks for no other agreement, and for no right to change the licence of your work later.

## Sign your commits off

Each commit carries a line that says you have the right to send it:

```
Signed-off-by: Your Name <you@example.com>
```

`git commit -s` adds it. With that line you certify the Developer Certificate of Origin, version 1.1, which is printed below as its authors publish it. The certificate's text is theirs and is copied unchanged: this repository's licences do not cover it.

If a model wrote the change, the sign-off is still yours. You are the one who says that it may be sent.

```
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Foundation and its contributors.

Everyone is permitted to copy and distribute verbatim copies of this
license document, but changing it is not allowed.


Developer's Certificate of Origin 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```
