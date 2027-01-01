const POLYNOMIAL = 0xedb88320;
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? POLYNOMIAL ^ (value >>> 1) : value >>> 1;
    return value >>> 0;
});

/** The CRC-32 of `bytes`, or with `before` (the CRC-32 of what comes before them) of the two together. */
export function crc32(bytes: Uint8Array, before = 0): number {
    let crc = ~before;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    return ~crc >>> 0;
}
/** a · b modulo the CRC-32 polynomial, the highest bit standing for x⁰. */
function product(a: number, b: number): number {
    let sum = 0;
    for (let bit = 0x80000000; bit; bit >>>= 1) {
        if (a & bit) sum ^= b;
        b = b & 1 ? (b >>> 1) ^ POLYNOMIAL : b >>> 1;
    }
    return sum >>> 0;
}
/** The CRC-32 of a first part and a second one of `length` bytes, from the CRC-32 of each (as zlib's crc32_combine). */
export function joinedCrc32(first: number, second: number, length: number): number {
    // `first` · x^(8 · length): the first part moved past the second one's bytes.
    let moved = first;
    for (let left = length, power = 0x00800000; left > 0; left = Math.floor(left / 2), power = product(power, power)) {
        if (left % 2) moved = product(moved, power);
    }
    return (moved ^ second) >>> 0;
}

/** A file of a ZIP, stored as it is: its name, and its size and place in the ZIP. */
export interface StoredEntry { name: Uint8Array; crc: number; size: number; offset: number }

/** What stands before an entry's bytes. */
export function entryHead({ name, crc, size }: Omit<StoredEntry, 'offset'>): Uint8Array<ArrayBuffer> {
    const head = new Uint8Array(30 + name.length), view = new DataView(head.buffer);
    view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true);
    view.setUint16(6, 0x800, true); view.setUint16(12, 0x21, true);
    view.setUint32(14, crc, true); view.setUint32(18, size, true); view.setUint32(22, size, true);
    view.setUint16(26, name.length, true);
    head.set(name, 30);
    return head;
}
/** What ends a ZIP whose entries take its first `start` bytes: the list of them. */
export function zipEnd(entries: readonly StoredEntry[], start: number): Uint8Array<ArrayBuffer> {
    const size = entries.reduce((sum, entry) => sum + 46 + entry.name.length, 0);
    const end = new Uint8Array(size + 22), view = new DataView(end.buffer);
    let cursor = 0;
    for (const entry of entries) {
        view.setUint32(cursor, 0x02014b50, true); view.setUint16(cursor + 4, 20, true); view.setUint16(cursor + 6, 20, true);
        view.setUint16(cursor + 8, 0x800, true); view.setUint16(cursor + 14, 0x21, true);
        view.setUint32(cursor + 16, entry.crc, true); view.setUint32(cursor + 20, entry.size, true); view.setUint32(cursor + 24, entry.size, true);
        view.setUint16(cursor + 28, entry.name.length, true); view.setUint32(cursor + 42, entry.offset, true);
        end.set(entry.name, cursor + 46); cursor += 46 + entry.name.length;
    }
    view.setUint32(cursor, 0x06054b50, true);
    view.setUint16(cursor + 8, entries.length, true); view.setUint16(cursor + 10, entries.length, true);
    view.setUint32(cursor + 12, size, true); view.setUint32(cursor + 16, start, true);
    return end;
}

// Stored ZIP keeps WAV output lossless and avoids multiple-download browser permissions.
export function zipStore(
    entries: Array<{ name: string; bytes: Uint8Array }>, limits: { maxEntries: number; maxBytes: number },
): Uint8Array<ArrayBuffer> {
    const names = entries.map(entry => new TextEncoder().encode(entry.name));
    if (!entries.length || entries.length > limits.maxEntries || entries.some((entry, i) => /[\\/\u0000]/.test(entry.name) || names[i].length > 65535)
        || entries.reduce((size, entry) => size + entry.bytes.length, 0) > limits.maxBytes) {
        throw new Error('ZIP exceeds browser export limits');
    }
    const parts: Uint8Array[] = [], stored: StoredEntry[] = [];
    let cursor = 0;
    entries.forEach(({ bytes }, i) => {
        const entry = { name: names[i], crc: crc32(bytes), size: bytes.length, offset: cursor };
        const head = entryHead(entry);
        stored.push(entry); parts.push(head, bytes);
        cursor += head.length + bytes.length;
    });
    parts.push(zipEnd(stored, cursor));
    const output = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    cursor = 0;
    for (const part of parts) { output.set(part, cursor); cursor += part.length; }
    return output;
}
