/* jsc: a JavaScript string as a C string literal, the one way jsc writes one.

   Printable ASCII stands as itself, except the quote, the backslash and the
   question mark. Those, and every other byte, become a three-digit octal escape.
   So no string can end its literal or a comment, start a trigraph (??/ is a
   backslash under -std=c99), or put a raw control byte or NUL into the source.
   An octal escape takes at most three digits, so a digit after one is never
   read as part of it.

   The bytes are the string's UTF-8. A lone surrogate, which has no UTF-8, is
   written as its three-byte form all the same (as WTF-8 does), so every
   JavaScript string has exactly one C form and none is changed on the way. */
"use strict";

function bytes(s) {
  const out = [];
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

function cstr(s) {
  let out = "\"";
  for (const b of bytes(s)) {
    if (b >= 0x20 && b <= 0x7e && b !== 0x22 && b !== 0x5c && b !== 0x3f) out += String.fromCharCode(b);
    else out += "\\" + b.toString(8).padStart(3, "0");
  }
  return out + "\"";
}

module.exports = { cstr, bytes };
