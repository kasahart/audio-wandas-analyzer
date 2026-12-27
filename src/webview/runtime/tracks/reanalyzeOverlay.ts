import { escapeHtml } from '../../../shared/utils/webviewEscaping';

export interface ReanalyzeOverlayOptions {
    defaultMessage: string;
    onShow(message: string): void;
}

export interface ReanalyzeOverlay {
    setBusy(busy: boolean, message?: string): void;
    isBusy(): boolean;
}

export function reanalyzeOverlayHtml(defaultMessage: string): string {
    return '<div id="reanalyze-overlay" style="display:none;flex:none;align-items:center;gap:8px;padding:0 10px;color:var(--text);white-space:nowrap">'
        + '<span class="spinner reanalyze-spinner" style="width:12px;height:12px;border:2px solid var(--muted);border-top-color:var(--accent);border-radius:50%"></span>'
        + '<span id="reanalyze-overlay-msg">' + escapeHtml(defaultMessage) + '</span>'
        + '</div>'
        // Asked for less motion, the spinner fades in and out in place instead of turning.
        + '<style>@keyframes spin { to { transform: rotate(360deg); } } @keyframes reanalyze-pulse { 50% { opacity: 0.35; } }'
        + ' .reanalyze-spinner { animation: spin 0.8s linear infinite; }'
        + ' @media (prefers-reduced-motion: reduce) { .reanalyze-spinner { animation: reanalyze-pulse 1.6s ease-in-out infinite; } }</style>';
}

/** What is computed again, said in the footer while it goes on. */
export function installReanalyzeOverlay(document: Document, options: ReanalyzeOverlayOptions): ReanalyzeOverlay {
    // In the footer's row: over the page it covered the controls at the top (docs/design-spec.md, D01).
    (document.getElementById('app-footer') ?? document.body).insertAdjacentHTML('afterbegin', reanalyzeOverlayHtml(options.defaultMessage));
    const overlay = document.getElementById('reanalyze-overlay');
    const messageEl = document.getElementById('reanalyze-overlay-msg');
    return {
        setBusy(busy, message) {
            if (!overlay || !messageEl) {
                return;
            }
            if (busy) {
                const text = message || options.defaultMessage;
                messageEl.textContent = text;
                overlay.style.display = 'flex';
                options.onShow(text);
            }
            else {
                overlay.style.display = 'none';
            }
        },
        isBusy: () => !!overlay && overlay.style.display !== 'none',
    };
}
