// Fastest Phone Normalizer.
//
// Strategy: work on raw bytes end to end. The input file is read once into
// a Buffer; each line is located with Buffer.indexOf (native memchr), its
// digits are gathered into a tiny reused scratch buffer, and the answer is
// copied straight into a preallocated output Buffer. No line is ever turned
// into a string and no regular expression runs, so the per-line cost is a
// single scan of its bytes plus a couple of table lookups.
//
// Calling codes: the 46 rows of the spec table are expanded at startup into
// LOOKUP, indexed by the first three digits of the number. No calling code
// is a prefix of another, so each three-digit prefix belongs to at most one
// row. A packed row holds, in one integer:
//   bits 0-1   length of the calling code (1, 2 or 3)
//   bit  2     the country has trunk prefix 0
//   bits 3+    bit (3+L) set when a national number of L digits is allowed
//   bit  17    Italy (39), whose national number may begin with 0
//   bit  18    North American plan (1), whose number must begin 2-9
// The flag bits sit above bit 16 because the length check shifts the packed
// row by up to 13+3 for an over-long national part.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

// [calling code, has trunk 0, ...allowed national-number lengths]
const COUNTRIES = [
  [1, 0, 10], [20, 1, 8, 9, 10], [27, 1, 9], [30, 0, 10], [31, 1, 9],
  [32, 1, 8, 9], [33, 1, 9], [34, 0, 9], [39, 0, 6, 7, 8, 9, 10, 11],
  [40, 1, 9], [41, 1, 9], [44, 1, 9, 10], [45, 0, 8], [46, 1, 7, 8, 9],
  [47, 0, 8], [48, 0, 9], [49, 1, 6, 7, 8, 9, 10, 11], [51, 1, 8, 9],
  [52, 0, 10], [55, 1, 10, 11], [56, 0, 9], [60, 1, 8, 9, 10], [61, 1, 9],
  [64, 1, 8, 9, 10], [65, 0, 8], [66, 1, 8, 9], [81, 1, 9, 10],
  [82, 1, 8, 9, 10], [84, 1, 9, 10], [86, 1, 10, 11], [90, 1, 10],
  [91, 1, 10], [92, 1, 9, 10], [94, 1, 9], [212, 1, 9], [234, 1, 8, 10],
  [254, 1, 9], [351, 0, 9], [353, 1, 7, 8, 9], [380, 1, 9], [420, 0, 9],
  [852, 0, 8], [886, 1, 8, 9], [966, 1, 9], [971, 1, 8, 9], [972, 1, 8, 9],
];
const LOOKUP = new Int32Array(1000);
for (const row of COUNTRIES) {
  const code = row[0];
  let lengths = 0;
  for (let k = 2; k < row.length; k++) lengths |= 1 << row[k];
  const codeLen = code < 10 ? 1 : code < 100 ? 2 : 3;
  const flags = code === 39 ? 1 << 17 : code === 1 ? 1 << 18 : 0;
  const packed = codeLen | (row[1] << 2) | (lengths << 3) | flags;
  const base = codeLen === 1 ? code * 100 : codeLen === 2 ? code * 10 : code;
  const span = codeLen === 1 ? 100 : codeLen === 2 ? 10 : 1;
  LOOKUP.fill(packed, base, base + span);
}

// What a non-digit byte means: 1 formatting noise, 2 the plus sign,
// 3 start of an extension tail (a letter or #), 0 anything else (INVALID).
const KIND = new Uint8Array(256);
for (const ch of " \t-./()") KIND[ch.charCodeAt(0)] = 1;
KIND[43] = 2; // '+'
KIND[35] = 3; // '#'
for (let c = 65; c <= 90; c++) KIND[c] = KIND[c + 32] = 3; // A-Z, a-z

// Is data[i..end) a well-formed extension tail? A marker (x, ext, ext.,
// extension or #, letters in any case), blanks, 1-6 digits, blanks, then the
// end of the line. The caller guarantees data[i] is a letter or '#', and
// `byte | 32` folds A-Z onto a-z without letting any other ASCII byte alias
// a lowercase letter, so marker letters compare case-insensitively.
function tailOk(data, i, end) {
  const first = data[i] | 32;
  if (first === 35 || first === 120) {
    i++; // '#' or 'x'
  } else if (first === 101) {
    // 'e': only "ext", "ext." and "extension" may follow
    if (i + 2 >= end || (data[i + 1] | 32) !== 120 || (data[i + 2] | 32) !== 116) {
      return false;
    }
    i += 3;
    if (i < end && data[i] === 46) {
      i++; // the dot of "ext."
    } else if (i < end && (data[i] | 32) === 101) {
      // "extension": the remaining letters must spell "nsion"
      if (
        i + 5 >= end ||
        (data[i + 1] | 32) !== 110 || // n
        (data[i + 2] | 32) !== 115 || // s
        (data[i + 3] | 32) !== 105 || // i
        (data[i + 4] | 32) !== 111 || // o
        (data[i + 5] | 32) !== 110 // n
      ) {
        return false;
      }
      i += 6;
    }
  } else {
    return false;
  }
  while (i < end && (data[i] === 32 || data[i] === 9)) i++;
  let extDigits = 0;
  while (i < end && data[i] >= 48 && data[i] <= 57) {
    i++;
    extDigits++;
  }
  while (i < end && (data[i] === 32 || data[i] === 9)) i++;
  return i === end && extDigits >= 1 && extDigits <= 6;
}

const fileName = readdirSync("/input")[0];
const data = readFileSync("/input/" + fileName);
const total = data.length;

// Answers are at most 16 bytes ("+" + 14 digits + LF); the input is mostly
// longer than its answers, but a file of empty lines would outgrow this, so
// the loop doubles the buffer whenever the next answer might not fit.
let cap = total + (total >> 2) + 64;
let out = Buffer.allocUnsafe(cap);
let o = 0;

// Scratch for one line's digits. A line holds at most 64 characters, so 64
// bytes always fit its digits; a longer run would write past the end, which
// typed arrays silently ignore, while the count `n` still fails the length
// checks below.
const digits = new Uint8Array(64);

let pos = 0;
while (pos < total) {
  let nl = data.indexOf(10, pos);
  if (nl < 0) nl = total;
  let end = nl;
  if (end > pos && data[end - 1] === 13) end--; // CR of a CR LF ending

  let n = 0; // digits in the number part
  let plus = 0;
  let bad = 0;
  for (let k = pos; k < end; k++) {
    const c = data[k];
    if (c >= 48 && c <= 57) {
      digits[n++] = c;
    } else if (c === 32) {
      continue; // the commonest noise byte, kept off the table lookup
    } else {
      const kind = KIND[c];
      if (kind === 1) continue; // noise
      if (kind === 2) {
        if (plus || n > 0) {
          bad = 1; // second '+', or '+' after a digit
          break;
        }
        plus = 1;
        continue;
      }
      if (kind === 3) {
        if (!tailOk(data, k, end)) bad = 1;
      } else {
        bad = 1;
      }
      break; // a tail (good or bad) or a bad byte ends the number part
    }
  }
  pos = nl + 1;

  if (o + 16 > cap) {
    cap *= 2;
    const bigger = Buffer.allocUnsafe(cap);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }

  // International prefix, first matching case wins (spec step 3). `start`
  // is where the calling code begins inside `digits`.
  let start = 0;
  let northAmerican = 0;
  if (!bad && n > 0 && !plus) {
    if (digits[0] === 48) {
      if (n > 1 && digits[1] === 48) start = 2; // 00
      else if (n > 2 && digits[1] === 49 && digits[2] === 49) start = 3; // 011
      else bad = 1; // trunk 0 with no country named
    } else if (n === 10 && digits[0] >= 50) {
      northAmerican = 1; // ten bare digits, first 2-9
    }
  }

  if (northAmerican) {
    out[o++] = 43; // '+'
    out[o++] = 49; // '1'
    for (let k = 0; k < 10; k++) out[o++] = digits[k];
    out[o++] = 10;
  } else if (!bad && n > 0) {
    // Calling code + national part (trunk 0 included) is 8 to 14 digits
    // for every row of the table; outside that no lookup is needed.
    const m = n - start;
    const packed =
      m >= 8 && m <= 14
        ? LOOKUP[(digits[start] - 48) * 100 + (digits[start + 1] - 48) * 10 + digits[start + 2] - 48]
        : 0;
    if (packed === 0) {
      bad = 1; // calling code not in the table
    } else {
      const codeLen = packed & 3;
      let nat = start + codeLen; // start of the national part
      if ((packed & 4) !== 0 && digits[nat] === 48) nat++; // drop trunk 0
      const natLen = n - nat;
      if (((packed >> (natLen + 3)) & 1) === 0) bad = 1; // length not allowed
      else if (digits[nat] === 48 && (packed & 131072) === 0) bad = 1; // leading 0 (Italy excepted)
      else if ((packed & 262144) !== 0 && digits[nat] < 50) bad = 1; // NANP starts 2-9
      else {
        out[o++] = 43; // '+'
        for (let k = start; k < start + codeLen; k++) out[o++] = digits[k];
        for (let k = nat; k < n; k++) out[o++] = digits[k];
        out[o++] = 10;
      }
    }
  } else {
    bad = 1; // no digits at all, or already bad
  }

  if (bad) {
    out[o++] = 73; // I
    out[o++] = 78; // N
    out[o++] = 86; // V
    out[o++] = 65; // A
    out[o++] = 76; // L
    out[o++] = 73; // I
    out[o++] = 68; // D
    out[o++] = 10;
  }
}

writeFileSync("/output/" + fileName.slice(0, -3) + ".out", out.subarray(0, o));
