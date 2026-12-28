"""Persistent newline-delimited JSON backend for WaveGaze Audio Analyzer.

The backend never leaves its request or reply pipe as a standard handle of the process. Requests come through a
private fd and fd 0 (with the Win32 standard input handle) is the null device: on Windows a thread loading a DLL
queries the standard input and would wait for the main thread's pending read on the pipe, that is for the host's next
request (``_request_stream``). Replies leave through a private fd too, and fd 1 (with the Win32 standard output handle
and ``sys.stdout``) writes where stderr does: whatever else writes to the standard output, a library's ``print``, C
code or a child process, lands in the log and never inside the JSON-lines protocol (``_reply_stream``).

stderr stays the pipe the host reads: it is the log, which the host reads continuously, so no thread waits on it for
more than a moment, and a stray line there cannot corrupt a reply. The hang above needed a read that waits for the
host; nothing here does.
"""

from __future__ import annotations

import importlib
import json
import os
import sys
import threading
import time
import traceback
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import TYPE_CHECKING, TextIO

from services.backend_errors import InputError, error_payload
from services.perf import perf_log
from transport.command_dispatch import Command, dispatch, validate_request
from transport.protocol_schema import DEFINITIONS, first_violation

if TYPE_CHECKING:
    from services.analysis_service import AnalysisService

_PROCESS_STARTED = time.perf_counter()
_REPLIES_LOCK = threading.Lock()
_HEARTBEAT_INTERVAL: float = 5.0
#: Where replies and notifications go: the private reply stream once ``main`` has one, else ``sys.stdout`` (a test
#: that runs ``main`` in its own process and captures the standard output).
_replies: TextIO | None = None


def _emit(message: dict[str, object], *, ensure_ascii: bool = False) -> None:
    line = json.dumps(message, ensure_ascii=ensure_ascii, allow_nan=False)
    with _REPLIES_LOCK:
        out = _replies or sys.stdout
        out.write(line + "\n")
        out.flush()


def _load_default_service() -> AnalysisService:
    started = time.perf_counter()
    analysis_engine = importlib.import_module("services.analysis_engine")
    perf_log("startup_import_analysis_engine", started)

    started = time.perf_counter()
    analysis_service = importlib.import_module("services.analysis_service")
    perf_log("startup_import_analysis_service", started)

    started = time.perf_counter()
    service = analysis_service.AnalysisService(analysis_engine.AnalysisEngine())
    perf_log("startup_create_service", started)
    return service


def _heartbeat_loop() -> None:
    while True:
        time.sleep(_HEARTBEAT_INTERVAL)
        _emit({"type": "heartbeat", "ts": time.time()})


def _start_heartbeat() -> None:
    # The backend's threads are named "awa-...": the tests let none outlive its test (conftest.py).
    threading.Thread(target=_heartbeat_loop, name="awa-heartbeat", daemon=True).start()


def _worker_count() -> int:
    configured = os.environ.get("AWA_BACKEND_WORKERS", "")
    if configured.isdigit() and int(configured) > 0:
        return int(configured)
    # One core is left for the extension host and the webview.
    return max(1, min(4, (os.cpu_count() or 2) - 1))


class _Job:
    __slots__ = ("barrier", "cancelled", "interactive", "lanes", "request_id", "run", "started")

    def __init__(
        self,
        request_id: str,
        lanes: frozenset[str],
        run: Callable[[_Job], None],
        barrier: bool,
        interactive: bool,
    ) -> None:
        self.request_id = request_id
        self.lanes = lanes
        self.run = run
        self.barrier = barrier
        self.interactive = interactive
        self.started = False
        self.cancelled = False


class _Lanes:
    """Runs requests at once, except that a state-changing request keeps its place among those for its files.

    A barrier waits for every earlier request on its files, and every later request on them waits for it.
    Interactive requests are started before the other ready ones, so a cursor never queues behind a long STFT.
    A request that reads several files holds the lane of each.
    """

    def __init__(self, workers: int) -> None:
        self._changed = threading.Condition(threading.Lock())
        self._jobs: list[_Job] = []
        self._closing = False
        for index in range(workers):
            threading.Thread(target=self._work, name=f"awa-request-{index}", daemon=True).start()

    def submit(
        self,
        request_id: str,
        lanes: frozenset[str],
        run: Callable[[_Job], None],
        *,
        barrier: bool = False,
        interactive: bool = False,
    ) -> None:
        with self._changed:
            self._jobs.append(_Job(request_id, lanes, run, barrier, interactive))
            self._changed.notify_all()

    def cancel(self, request_ids: Iterable[str]) -> list[str]:
        """Drops the queued requests among ``request_ids`` and returns them; a running one finishes without a reply."""
        wanted = set(request_ids)
        with self._changed:
            for job in self._jobs:
                job.cancelled = job.cancelled or job.request_id in wanted
            dropped = [job.request_id for job in self._jobs if job.cancelled and not job.started]
            self._jobs = [job for job in self._jobs if job.started or not job.cancelled]
            self._changed.notify_all()
        return dropped

    def _ready(self, index: int) -> bool:
        job = self._jobs[index]
        return not job.started and not any(
            (earlier.barrier or job.barrier) and not earlier.lanes.isdisjoint(job.lanes)
            for earlier in self._jobs[:index]
        )

    def _take(self) -> _Job | None:
        ready = [job for index, job in enumerate(self._jobs) if self._ready(index)]
        job = next((job for job in ready if job.interactive), ready[0] if ready else None)
        if job is not None:
            job.started = True
        return job

    def _work(self) -> None:
        while True:
            with self._changed:
                while (job := self._take()) is None:
                    if self._closing:
                        return
                    self._changed.wait()
            try:
                job.run(job)
            except Exception:  # noqa: BLE001 - one broken request must not take a worker with it.
                traceback.print_exc(file=sys.stderr)
            finally:
                with self._changed:
                    self._jobs.remove(job)
                    self._changed.notify_all()

    def close(self, *, drain: bool) -> None:
        """Stops the workers once idle; ``drain`` answers the queued requests first instead of dropping them."""
        with self._changed:
            self._closing = True
            if not drain:
                self._jobs = [job for job in self._jobs if job.started]
            self._changed.notify_all()
            while drain and self._jobs:
                self._changed.wait()


# These change what later requests for their files see: dropping a track's STFT, or a file a scan opened.
_BARRIER_COMMANDS = frozenset({"release-track-detail", "scan"})
# A figure's read is interactive too (docs/figure-design.md 第 6 節: 対話の優先, never a pre-emption), and so is its
# draw: a picture is what a scroll or a zoom waits for, and is made of answers already kept, so it never queues
# behind a recording's STFT (a zoomed row's window of levels takes several times as long).
_INTERACTIVE_COMMANDS = frozenset({"cursor-answers", "figure-read", "figure-draw"})


def _lane(path: str) -> str:
    # The engine caches by resolved path, so two spellings of one file must share a lane.
    return str(Path(path).expanduser().resolve())


# A recording's steps run one after another in the order sent (each a barrier on the recording's own lane), so a stop
# or a cancel never overtakes the start before it; they wait for no analysis, and no analysis waits for them.
_RECORDING_LANE = frozenset({"<recording>"})
# The strip's picture of a take (record-live) is an STFT, made with the analyses on a lane of its own, not a barrier;
# the recording's other steps run on a worker of their own (serve), so it never holds up the bar's status or a stop.
# The page asks for the next picture only once the last one is shown.
_LIVE_LANE = frozenset({"<recording-live>"})


# The summary table's steps (services/summary_builds.py) run in the order sent on a worker of their own (serve):
# counting stats many files and the update itself runs on its own thread, so its progress and its stop never wait for
# a track's analysis, however few workers the machine gives the analyses.
_SUMMARY_LANE = frozenset({"<summary>"})
# Making the rest of a folder's tile pictures (services/tile_builds.py) is such a step too: counting stats every tile's
# file, the making runs on its own thread, and its progress and Stop must not wait behind the tiles being drawn.
_TILE_BUILD_COMMANDS = frozenset({"tile-plan", "tile-start", "tile-status", "tile-stop"})


def _lanes_of(command: Command) -> frozenset[str]:
    """The files a request reads; one shared lane for a request without any."""
    if command.get("cmd") == "record-live":
        return _LIVE_LANE
    if str(command.get("cmd", "")).startswith("record-"):
        return _RECORDING_LANE
    if str(command.get("cmd", "")).startswith("summary-") or command.get("cmd") in _TILE_BUILD_COMMANDS:
        return _SUMMARY_LANE
    paths: list[str] = []
    sources = [command, command.get("reference"), *(command.get("responses") or [])]
    for source in sources:
        if isinstance(source, dict) and isinstance(source.get("filePath"), str):
            paths.append(source["filePath"])
    inputs = command.get("inputs")
    if isinstance(inputs, dict):
        paths.extend(path for path in inputs.values() if isinstance(path, str))
    return frozenset(_lane(path) for path in paths) or frozenset({""})


def _run(command: Command, job: _Job, service: AnalysisService) -> None:
    # The host times a request from here, so time spent queued behind a barrier is not held against it. Said for a
    # cancelled one too: it runs on, and the host names what was worked on when the process is ended for its memory.
    _emit({"type": "started", "requestId": job.request_id})
    try:
        started = time.perf_counter()
        result = dispatch(command, service)
        name = command.get("cmd")
        perf_log(f"cmd_{name}", started, file=Path(str(command.get("filePath", ""))).name)
        # The host has given up on a cancelled request; its reply would only be an orphan there.
        if not job.cancelled:
            _emit({**result, "requestId": job.request_id})
    except Exception as error:
        if not job.cancelled:
            _emit({"requestId": job.request_id, "error": error_payload(error)}, ensure_ascii=True)
    if job.cancelled:
        # No reply: the host is told that the work it gave up on takes memory no more.
        _emit({"type": "dropped", "requestId": job.request_id})


def _cancelled_ids(parsed: dict[str, object]) -> list[str]:
    violation = first_violation(DEFINITIONS["BackendCancelControl"], parsed)
    if violation is not None:
        raise InputError(f"invalid cancel control field {violation!r}")
    return [str(request_id) for request_id in parsed["requestIds"]]  # type: ignore[union-attr]


def _request_stream() -> TextIO:
    """Takes the host's request pipe off the process's standard input and returns it, read as UTF-8 lines.

    Called once at start, before any thread. The pipe is read through a private fd (``os.dup``); fd 0, and on Windows
    the Win32 standard input handle, become the null device. Why: Windows serialises the calls on a synchronous file
    object. While the main thread waits in its read on the pipe, another thread's call on the same file object (a
    C or Fortran runtime's start-up asks the standard input's file type, a DLL initialiser that sets up stdio) waits
    until the read returns, that is until the host's next line. A request thread loads such DLLs on the first use of
    a scipy module wandas imports lazily, and the host waits for that request's reply: the backend hung. The private
    fd is a duplicate of the same file object, so the read itself still blocks it; what removes the hang is that
    nothing else looks there any more, as nothing reaches the pipe through the standard input. The same on every OS.
    """
    requests = os.fdopen(os.dup(0), "r", encoding="utf-8")
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    os.close(null)
    if sys.platform == "win32":
        # The C runtime's dup2 updates the standard handle of a console program (python.exe is one); said outright, as
        # the hang above depends on it.
        import ctypes
        import msvcrt

        std_input_handle = -10  # STD_INPUT_HANDLE
        ctypes.windll.kernel32.SetStdHandle(std_input_handle, msvcrt.get_osfhandle(0))
    sys.stdin = open(0, encoding="utf-8", closefd=False)  # noqa: SIM115 - the process's stdin for its whole life
    return requests


def _reply_stream() -> TextIO:
    """Takes the host's reply pipe off the process's standard output and returns it, written as UTF-8 lines.

    Called once at start, before any thread, like ``_request_stream``. Replies are written through a private fd
    (``os.dup``); fd 1, and on Windows the Win32 standard output handle, then point where stderr does, and
    ``sys.stdout`` writes there too. Why: the protocol is one JSON object per line, and anything else on the pipe (a
    library's ``print``, a C extension's ``printf``, a child process that inherits the standard output) would break
    the line it lands in, or be taken for a reply. Now it lands in the log. The same on every OS.
    """
    sys.stdout.flush()
    replies = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)
    if sys.platform == "win32":
        # As for the standard input: what a child process, or a DLL's C runtime, takes for the standard output.
        import ctypes
        import msvcrt

        std_output_handle = -11  # STD_OUTPUT_HANDLE
        ctypes.windll.kernel32.SetStdHandle(std_output_handle, msvcrt.get_osfhandle(1))
    sys.stdout = sys.stderr
    return replies


def main(
    service: AnalysisService | None = None,
    workers: int | None = None,
    *,
    drain: bool = False,
    requests: TextIO | None = None,
    replies: TextIO | None = None,
) -> None:
    """Serves ``requests`` (stdin) until EOF, answering on ``replies`` (stdout); the host is gone at EOF, so queued
    requests are dropped unless ``drain``."""
    global _replies
    _replies = replies
    perf_log("startup_begin", _PROCESS_STARTED, pid=os.getpid(), python=sys.executable)
    active_service = service or _load_default_service()
    _start_heartbeat()
    lanes = _Lanes(workers or _worker_count())
    # A recording's steps have a worker of their own: the bar's clock, meter and Stop never wait for an analysis or
    # for the strip's STFT (record-live), however few workers the machine gives the analyses (one on two cores).
    recording = _Lanes(1)
    # So do the summary table's: an update computes on its own thread, and its progress and Stop must not wait either.
    summary = _Lanes(1)
    own_workers = {_RECORDING_LANE: recording, _SUMMARY_LANE: summary}
    perf_log("startup_ready", _PROCESS_STARTED)
    _emit({"type": "ready"})
    try:
        for raw_line in requests if requests is not None else sys.stdin:
            line = raw_line.strip()
            if not line:
                continue
            request_id = ""
            try:
                try:
                    parsed: object = json.loads(line)
                except json.JSONDecodeError as error:
                    raise InputError(f"request is not valid JSON: {error}") from error
                if isinstance(parsed, dict) and parsed.get("cmd") == "cancel":
                    # One still queued ends here; one running says so itself at its end (_run).
                    for kind in (lanes, recording, summary):
                        for dropped in kind.cancel(_cancelled_ids(parsed)):
                            _emit({"type": "dropped", "requestId": dropped})
                    continue
                if isinstance(parsed, dict) and isinstance(parsed.get("requestId"), str):
                    request_id = parsed["requestId"]
                command = validate_request(parsed)
                request_lanes = _lanes_of(command)
            except Exception as error:
                _emit({"requestId": request_id, "error": error_payload(error)}, ensure_ascii=True)
                continue
            own_workers.get(request_lanes, lanes).submit(
                request_id,
                request_lanes,
                lambda job, command=command: _run(command, job, active_service),
                barrier=command["cmd"] in _BARRIER_COMMANDS or request_lanes == _RECORDING_LANE,
                interactive=command["cmd"] in _INTERACTIVE_COMMANDS,
            )
    finally:
        summary.close(drain=drain)
        recording.close(drain=drain)
        lanes.close(drain=drain)


if __name__ == "__main__":
    # The extension speaks UTF-8; the locale encoding (cp932 on Japanese Windows) would garble non-ASCII paths.
    # stderr is the log, and sys.stdout writes there too (_reply_stream): what cannot be encoded (a lone surrogate in a
    # stray print) is written as an escape there, never raised in the request that printed it. reconfigure() with an
    # encoding resets the error policy, so it is given again.
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")  # type: ignore[attr-defined]
    main(requests=_request_stream(), replies=_reply_stream())
