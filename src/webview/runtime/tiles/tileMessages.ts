import type { HostInboundMessage } from '../common/hostMessaging';
import type { TilePanel } from './tilePanel';

/** What the host says to the tiles: its answers, and what their pictures are made from changed. */
export function tileMessages(panel: Pick<TilePanel, 'receive' | 'receiveBuild' | 'refresh' | 'forget' | 'tracksChanged'>): (message: HostInboundMessage) => void {
    return message => {
        if (message.type === 'tile-result') panel.receive(message);
        else if (message.type === 'tile-build-result') panel.receiveBuild(message);
        // What a picture is made from changed: a calibration, a file written again, the STFT settings (⚙).
        else if (message.type === 'entry-calibration-changed' || message.type === 'reanalyze-start') panel.refresh();
        else if (message.type === 'entry-source-changed' && message.current !== true) panel.refresh();
        // Another folder, or the list cleared (the Web version then may list other recordings under the same paths).
        else if (message.type === 'directory-selection' && (message.entry === true || message.filePaths.length === 0)) panel.forget();
        // Other tracks hold other memory: a picture refused over a budget may fit now.
        else if (message.type === 'analysis-update') panel.tracksChanged();
    };
}
