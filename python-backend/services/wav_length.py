"""How long a WAV's header says the recording is, for telling a file that ends early (issue #1240): a copy that stopped
halfway, or a recorder that lost power. The reader answers what is there and says nothing of the rest.

``src/shared/analysis/audioHeader.ts`` reads the same for the entry table, from the same bytes.
"""

from __future__ import annotations

import struct

#: How many bytes are looked at: the header chunks before the samples (as AUDIO_HEAD_BYTES of audioHeader.ts).
WAV_HEAD_BYTES = 64 * 1024

#: A data chunk of this size or more was not told its length: a program that writes to a pipe puts 0x7FFFFFFF (rounded
#: down to whole frames) or 0xFFFFFFFF there.
UNTOLD_SIZE = 0x7FFFF000


def declared_seconds(head: bytes) -> float | None:
    """The length the header says, in seconds; None where these are no WAV's first bytes or the header does not say."""
    if head[:4] not in (b"RIFF", b"RF64") or head[8:12] != b"WAVE":
        return None
    at, byte_rate, long_size = 12, 0, None
    while at + 8 <= len(head):
        name, size = head[at : at + 4], struct.unpack_from("<I", head, at + 4)[0]
        if name == b"ds64" and at + 24 <= len(head):
            long_size = struct.unpack_from("<Q", head, at + 16)[0]
        if name == b"fmt " and at + 20 <= len(head):
            byte_rate = struct.unpack_from("<I", head, at + 16)[0]
        if name == b"data":
            if size == 0xFFFFFFFF and long_size is not None:
                size = long_size
            elif size >= UNTOLD_SIZE and head[:4] == b"RIFF":
                return None
            return size / byte_rate if byte_rate else None
        at += 8 + size + size % 2
    return None
