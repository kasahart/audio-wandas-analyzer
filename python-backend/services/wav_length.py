"""How long a WAV's header says the recording is, for telling a file that ends early (issue #1240): a copy that stopped
halfway, or a recorder that lost power. The reader answers what is there and says nothing of the rest.

``src/shared/analysis/audioHeader.ts`` reads the same for the entry table, from the same bytes.
"""

from __future__ import annotations

import struct

#: How many bytes are looked at: the header chunks before the samples (as AUDIO_HEAD_BYTES of audioHeader.ts).
WAV_HEAD_BYTES = 64 * 1024

#: What a program that writes to a pipe puts for a length it does not know (sox: the first), rounded down to whole
#: frames. The sizes around them are real ones: 2 GiB is 3 hours at 48 kHz in stereo.
UNTOLD_SIZES = (0x7FFFF000, 0x7FFFFFFF, 0xFFFFFFFF)


def declared_seconds(head: bytes, file_size: int) -> float | None:
    """The length the header of a WAV of ``file_size`` bytes says, in seconds, where the file ends before it.

    None where every byte the header tells of is there, where the header does not say, or where these are no WAV's first
    bytes. Bytes are compared, not lengths: a compressed WAV's byte rate is rounded (a whole IMA ADPCM file of 10.037 s
    comes to 10.038 s)."""
    if head[:4] not in (b"RIFF", b"RF64") or head[8:12] != b"WAVE":
        return None
    at, byte_rate, frame, long_size = 12, 0, 1, None
    while at + 8 <= len(head):
        name, size = head[at : at + 4], struct.unpack_from("<I", head, at + 4)[0]
        if name == b"ds64" and at + 24 <= len(head):
            long_size = struct.unpack_from("<Q", head, at + 16)[0]
        if name == b"fmt " and at + 22 <= len(head):
            byte_rate, frame = struct.unpack_from("<IH", head, at + 16)
        if name == b"data":
            if size == 0xFFFFFFFF and long_size is not None:
                size = long_size
            elif any(size in (most, most - most % max(1, frame)) for most in UNTOLD_SIZES):
                return None
            return size / byte_rate if byte_rate and size > file_size - at - 8 else None
        at += 8 + size + size % 2
    return None
