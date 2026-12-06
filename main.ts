// "The World in One Day" - Monday 7 December 2026 front page.
// Entry program for the make.fun competition
// u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202.
//
// The finished front page ships in this repository as entry.png. This
// program checks that file against the competition gate and then copies
// its bytes unchanged to the output directory, so both grading runs
// write byte-identical files.
//
// Checks, in order:
//   1. the file is at most the 1 MiB cap in the rules;
//   2. it starts with the eight-byte PNG signature;
//   3. its IHDR chunk describes a 1024 by 1024 image;
//   4. every chunk carries a correct CRC-32;
//   5. the chunk chain ends with IEND and nothing follows it.
//
// Only the Node 22 standard library is used. No network access, and no
// file other than entry.png is read. Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const IMAGE = "entry.png";
const WANT_WIDTH = 1024;
const WANT_HEIGHT = 1024;
const MAX_BYTES = 1024 * 1024;

// A PNG is an 8-byte signature, then chunks of
// [length:4][type:4][data:length][crc:4]. The CRC covers type + data.
const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const CHUNK_FIXED = 12; // length + type + crc fields; data excluded
const IHDR_DATA = 13;

function fail(why: string): never {
  throw new Error(`entry.png failed validation: ${why}`);
}

function crcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const TABLE = crcTable();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readImage(): Buffer {
  const file = path.join(HERE, IMAGE);
  const bytes = fs.readFileSync(file);
  if (bytes.length > MAX_BYTES) {
    fail(`is ${bytes.length} bytes, over the ${MAX_BYTES} byte cap`);
  }
  if (bytes.length < PNG_SIGNATURE.length + CHUNK_FIXED + IHDR_DATA) {
    fail("is too short to hold a PNG header");
  }
  if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    fail("does not start with the PNG signature");
  }
  return bytes;
}

function readDimensions(bytes: Buffer): void {
  const length = bytes.readUInt32BE(PNG_SIGNATURE.length);
  const type = bytes.toString(
    "latin1",
    PNG_SIGNATURE.length + 4,
    PNG_SIGNATURE.length + 8,
  );
  if (type !== "IHDR" || length !== IHDR_DATA) {
    fail("first chunk is not a 13-byte IHDR");
  }
  const fields = PNG_SIGNATURE.length + 8;
  const width = bytes.readUInt32BE(fields);
  const height = bytes.readUInt32BE(fields + 4);
  if (width !== WANT_WIDTH || height !== WANT_HEIGHT) {
    fail(`must be ${WANT_WIDTH}x${WANT_HEIGHT}, got ${width}x${height}`);
  }
}

function walkChunks(bytes: Buffer): void {
  let offset = PNG_SIGNATURE.length;
  let sawIend = false;
  while (offset + CHUNK_FIXED <= bytes.length) {
    const dataLength = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    const end = offset + CHUNK_FIXED + dataLength;
    if (end > bytes.length) {
      fail(`chunk ${type} runs past the end of the file`);
    }
    const stored = bytes.readUInt32BE(offset + 8 + dataLength);
    const actual = crc32(bytes.subarray(offset + 4, offset + 8 + dataLength));
    if (stored !== actual) {
      fail(`chunk ${type} has a bad CRC`);
    }
    offset = end;
    if (type === "IEND") {
      sawIend = true;
      break;
    }
  }
  if (!sawIend) {
    fail("no IEND chunk found");
  }
  if (offset !== bytes.length) {
    fail("trailing bytes after the IEND chunk");
  }
}

function outputDir(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  if (fromEnv) return fromEnv;
  if (fs.existsSync("/output")) return "/output";
  return path.join(process.cwd(), "out");
}

function main(): void {
  const bytes = readImage();
  readDimensions(bytes);
  walkChunks(bytes);
  const dir = outputDir();
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, "entry.png");
  fs.writeFileSync(target, bytes);
  console.log(`wrote ${target} (${bytes.length} bytes, 1024x1024 PNG)`);
}

main();
