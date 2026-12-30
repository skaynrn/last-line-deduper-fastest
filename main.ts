// Last-Line Deduper: keep the last copy of every distinct line, in the
// order of those last occurrences, byte-exactly.
//
// The input buffer is walked backwards line by line. The first time a
// line is met from the end is its last occurrence, so it is kept; any
// later meeting (earlier in the file) is a duplicate and is dropped.
// Kept lines are moved together in place at the end of the buffer, so
// the answer is one subarray of the input and needs no second buffer:
// the kept bytes never overwrite a line that has not been read yet,
// because together they are no longer than the suffix already read.
//
// A custom open-addressing table holds the kept lines. It starts small
// enough to stay cache-friendly and doubles whenever it fills past
// 70%, so a file of almost all distinct lines still fits. Each line
// is hashed while the backward walk passes over its bytes, an
// avalanche mix spreads short lines over the table, and a hash match
// is always confirmed by comparing every byte, so lines crafted to
// collide under a usual 32-bit hash cannot change the answer.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

let name = "";
for (const entry of readdirSync(inDir)) {
  if (entry.endsWith(".in")) {
    name = entry;
    break;
  }
}
const outPath = outDir + "/" + name.slice(0, -3) + ".out";
let buf = readFileSync(inDir + "/" + name);
const n = buf.length;

if (n === 0 || buf.indexOf(10) === n - 1) {
  // Empty, or a single line: the input is its own answer.
  writeFileSync(outPath, buf);
} else {
  if (buf[n - 1] !== 10) {
    // The brief promises a final LF; add one if it is missing so the
    // in-place compaction below always has room for it.
    const grown = Buffer.allocUnsafe(n + 1);
    buf.copy(grown);
    grown[n] = 10;
    buf = grown;
  }
  const size = buf.length;

  let cap = 1024;
  while (cap < size / 16 && cap < 262144) cap <<= 1;
  let mask = cap - 1;
  let limit = (cap * 7) / 10;
  let starts = new Int32Array(cap).fill(-1);
  let lens = new Int32Array(cap);
  let hashes = new Int32Array(cap);
  let count = 0;

  let write = size;
  let pos = size - 1; // index of the LF ending the current line
  while (pos >= 0) {
    // Walk to the LF before this line, hashing its bytes on the way.
    let h = 0;
    let i = pos - 1;
    while (i >= 0 && buf[i] !== 10) {
      h = (Math.imul(h, 31) + buf[i]) | 0;
      i--;
    }
    const start = i + 1;
    const len = pos - start;
    h ^= Math.imul(len + 1, 0x9e3779b1);
    // Avalanche mix: without it the hash of a short line is a small
    // number and every short line probes the same first slots.
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h ^= h >>> 13;

    let idx = h & mask;
    let duplicate = false;
    let slotStart = starts[idx];
    while (slotStart !== -1) {
      if (hashes[idx] === h && lens[idx] === len) {
        let j = 0;
        while (j < len && buf[start + j] === buf[slotStart + j]) j++;
        if (j === len) {
          duplicate = true;
          break;
        }
      }
      idx = (idx + 1) & mask;
      slotStart = starts[idx];
    }

    if (!duplicate) {
      write -= len + 1;
      if (len < 64) {
        // A hand loop beats a native copy call for short lines; it
        // runs backwards because the destination is at or after the
        // source, so no source byte is overwritten before it is read.
        for (let j = len; j >= 0; j--) buf[write + j] = buf[start + j];
      } else {
        buf.copyWithin(write, start, pos + 1);
      }
      starts[idx] = write;
      lens[idx] = len;
      hashes[idx] = h;
      count++;
      if (count > limit) {
        const oldStarts = starts;
        const oldLens = lens;
        const oldHashes = hashes;
        cap <<= 1;
        mask = cap - 1;
        limit = (cap * 7) / 10;
        starts = new Int32Array(cap).fill(-1);
        lens = new Int32Array(cap);
        hashes = new Int32Array(cap);
        for (let k = 0; k < oldStarts.length; k++) {
          if (oldStarts[k] === -1) continue;
          let t = oldHashes[k] & mask;
          while (starts[t] !== -1) t = (t + 1) & mask;
          starts[t] = oldStarts[k];
          lens[t] = oldLens[k];
          hashes[t] = oldHashes[k];
        }
      }
    }
    pos = i;
  }

  writeFileSync(outPath, buf.subarray(write));
}
