import { escapeHtml, serializeForScript } from '../../shared/utils/webviewEscaping';
import { getStrings, pickLocale } from '../../shared/i18n/strings';
import type { ComparisonState } from '../runtime/common/types';
import { createNonce } from './nonce';
import { TRACK_NARROW, trackHeaderBeside } from '../runtime/arrange/arrangeGeometry';
import { arrangeStyles } from '../runtime/arrange/arrangeStyles';
import { TRAVEL_LAYER_CLASS } from '../runtime/arrange/arrangeSwitch';
import { baseStyles } from '../runtime/common/baseStyles';
import { bottomStyles } from '../runtime/common/bottomStyles';
import { controlStyles } from '../runtime/common/controlStyles';
import { emptyStyles } from '../runtime/common/emptyStyles';
import { helpStyles } from '../runtime/common/helpStyles';
import { selectionLayoutStyles } from '../runtime/common/selectionLayoutStyles';
import { toolbarStyles } from '../runtime/common/toolbarStyles';
import { compareStyles } from '../runtime/compare/compareStyles';
import { distributionStyles } from '../runtime/entry/distributionStyles';
import { LINE_GAP_PX, LINE_PX } from '../runtime/entry/entryConditions';
import { entryPicturesStyles } from '../runtime/entry/entryPicturesStyles';
import { entryScreenStyles } from '../runtime/entry/entryScreenStyles';
import { entryTableStyles } from '../runtime/entry/entryTableStyles';
import { stepBarStyles } from '../runtime/steps/stepBarStyles';
import { stepFormStyles } from '../runtime/steps/stepFormStyles';
import { tilesStyles } from '../runtime/tiles/tilesStyles';
import { cursorSpectrumStyles } from '../runtime/tracks/cursorSpectrumStyles';
import { trackStyles } from '../runtime/tracks/trackStyles';
import { trendStyles } from '../runtime/trend/trendStyles';

export interface ComparisonAssets {
    runtimeScriptUri: string;
    hostScriptUri?: string;
    cspSource: string;
    language: string;
    appVersion: string;
    /** The runtime publishes its rendered UI for the tests (the VS Code host in its test mode). */
    testHooks?: boolean;
    /**
     * Names this document in each snapshot it publishes (with testHooks). A panel's html can be replaced while the old
     * document's snapshots are still on their way; the host keeps only the snapshots of the document it rendered last.
     */
    testDocumentId?: string;
}

export function renderComparisonDocument(state: ComparisonState, assets: ComparisonAssets): string {
    const nonce = createNonce();
    const locale = pickLocale(assets.language);
    const strings = getStrings(assets.language);
    return `<!DOCTYPE html>
<html lang="${locale}">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}' ${assets.cspSource}; media-src ${assets.cspSource} blob:; worker-src 'self'; connect-src 'self';">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(strings.panelTitle)}</title>
    <style>${renderComparisonStyles()}</style>
</head>
<body>
    <div id="a11y-announce" role="status" aria-live="polite" aria-atomic="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0"></div>
    <div id="app"></div>
    <footer id="app-footer">
        <div id="hint-footer" aria-hidden="true"></div>
        <span id="task-status" aria-hidden="true" hidden></span>
        <span id="app-version" hidden>v${escapeHtml(assets.appVersion)}</span>
    </footer>
    <script nonce="${nonce}">
        const __AWA_NATIVE_ACQUIRE_VSCODE_API__ = window.acquireVsCodeApi;
        if (__AWA_NATIVE_ACQUIRE_VSCODE_API__) window.acquireVsCodeApi = function() {
            if (!window.__AWA_VSCODE_API__) {
                window.__AWA_VSCODE_API__ = __AWA_NATIVE_ACQUIRE_VSCODE_API__();
            }
            return window.__AWA_VSCODE_API__;
        };
        window.__APP_STATE__ = ${serializeForScript(state)};
        window.__APP_STRINGS__ = ${serializeForScript(strings)};
        window.__APP_LOCALE__ = ${serializeForScript(locale)};${assets.testHooks ? '\n        window.__AWA_TEST_HOOKS__ = true;' : ''}${assets.testHooks && assets.testDocumentId ? `\n        window.__AWA_TEST_DOCUMENT__ = ${serializeForScript(assets.testDocumentId)};` : ''}
    </script>
    ${assets.hostScriptUri ? `<script src="${assets.hostScriptUri}"></script>` : ''}
    <script src="${assets.runtimeScriptUri}"></script>
</body>
</html>`;
}

/**
 * The page's one style sheet. Each screen's rules are in its folder; of two rules as strong as one another the later
 * holds, so a part's place in this list matters.
 */
export function renderComparisonStyles(): string {
    return [
        baseStyles(),
        toolbarStyles({ height: LINE_PX, gap: LINE_GAP_PX }),
        entryScreenStyles(),
        trendStyles(),
        entryPicturesStyles(TRAVEL_LAYER_CLASS),
        tilesStyles(),
        distributionStyles(),
        entryTableStyles(),
        stepFormStyles(),
        helpStyles(),
        compareStyles(TRACK_NARROW.width),
        controlStyles(),
        stepBarStyles(),
        arrangeStyles(),
        bottomStyles(),
        trackStyles(TRACK_NARROW.width, trackHeaderBeside(Infinity)),
        cursorSpectrumStyles(),
        emptyStyles(TRACK_NARROW.width),
        selectionLayoutStyles(),
    ].join('');
}
