import type { UiStrings } from '../../../shared/i18n/strings';
import type {
    ComparisonBootstrap,
    ComparisonState,
    RuntimeWindow,
    WebviewHostApi,
} from '../common/types';

export interface ComparisonWindow extends RuntimeWindow {
    __APP_STATE__?: ComparisonState;
    __APP_STRINGS__?: UiStrings;
    __APP_LOCALE__?: string;
    __AWA_HOST__?: WebviewHostApi;
    /**
     * The optional Python packages the host's runtime cannot import, as its Worker reports them when it
     * boots (the Web version); unset where the analyzer installs them all (VS Code).
     */
    __AWA_RUNTIME_LACKS__?: readonly string[];
    acquireVsCodeApi?: () => WebviewHostApi;
}

export function readComparisonBootstrap(browserWindow: ComparisonWindow): ComparisonBootstrap {
    const state = browserWindow.__APP_STATE__;
    const strings = browserWindow.__APP_STRINGS__;
    const acquireHost = browserWindow.acquireVsCodeApi;
    if (!state || !strings || !acquireHost && !browserWindow.__AWA_HOST__) {
        throw new Error('Comparison Webview bootstrap data is unavailable');
    }
    const host = browserWindow.__AWA_HOST__ ?? (acquireHost && acquireHost());
    if (!host) {
        throw new Error('Comparison Webview bootstrap data is unavailable');
    }
    return {
        state,
        strings,
        host,
        window: browserWindow,
        document: browserWindow.document,
    };
}
