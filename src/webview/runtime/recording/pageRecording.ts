/**
 * Recording, one session for every host (recordingSession.ts: the bar and the rules of a take): the browser host
 * brings its microphone (browserCapture.ts); in VS Code the extension records through the Python backend
 * (panelCapture.ts), offered where the page lists a folder, and what a take came to is shown as a notification too,
 * since the VS Code panel has no status line of its own.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import type { RecordingRequestMessage, RecordingResultMessage } from '../../../shared/protocol/recordingMessages';
import type { WebviewHostApi } from '../common/types';
import { createPanelCapture } from './panelCapture';
import { createRecordingSession, type RecordingLiveView } from './recordingSession';

/** The browser host's own microphone, with where it says what a take came to and keeps its choices; the panel's is made to match. */
type HostRecording = NonNullable<WebviewHostApi['recording']>;

export interface PageRecordingDeps {
    window: Window;
    document: Document;
    strings: UiStrings;
    own: HostRecording | undefined;
    /** The extension records: how it is asked and answers, and where the page says something (undefined: it does not). */
    panel: { post(message: RecordingRequestMessage | { type: 'show-info'; message: string }): void; onResult(receive: (message: RecordingResultMessage) => void): void; announce(text: string): void } | undefined;
    /** The take's newest seconds drawn under the bar, as a Tracks row is. */
    liveView(host: HTMLElement): RecordingLiveView;
}

export interface PageRecording {
    /** A take starts, or why it cannot now is said. */
    start(): void;
}

function panelHost(deps: PageRecordingDeps, panel: NonNullable<PageRecordingDeps['panel']>): HostRecording {
    const announce = (text: string): void => { panel.announce(text); panel.post({ type: 'show-info', message: text }); };
    const port = createPanelCapture({ window: deps.window, strings: deps.strings, post: message => panel.post(message), announce });
    panel.onResult(message => port.receive(message));
    const kept = new Map<string, unknown>();
    return { port, announce, readSaved: key => kept.get(key), save: (key, value) => { kept.set(key, value); } };
}

/** Undefined where nothing records. */
export function createPageRecording(deps: PageRecordingDeps): PageRecording | undefined {
    const host = deps.own ?? (deps.panel ? panelHost(deps, deps.panel) : undefined);
    if (!host) return undefined;
    const { window, document, strings } = deps;
    const session = createRecordingSession({
        window, document, strings, port: host.port, announce: text => host.announce(text),
        readSaved: key => host.readSaved(key), save: (key, value) => host.save(key, value),
        liveView: box => deps.liveView(box),
    });
    return {
        start() {
            // (Said by the host, the browser footer's visible status, not the page's screen-reader-only region.)
            const busy = host.busy?.();
            if (busy) host.announce(busy); else session.start();
        },
    };
}
