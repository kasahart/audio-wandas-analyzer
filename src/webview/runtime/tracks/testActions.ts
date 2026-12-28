/**
 * What a test page asks the page to do (common/testBridge.ts): a button pressed by its action's name, a track moved,
 * the cursor or the region set, a form filled in and its button pressed. Each goes the way the user's own act goes.
 */
import type { SpectrogramDisplaySettings } from '../../../shared/analysis/analysisTypes';
import { buttonMatching, requiredElementById } from '../common/domAdapter';
import type { HeightKind, HeightResize } from '../common/heightResize';
import { dispatchTestMouseEvent, fillSpectrogramDisplayForm, fillSpectrogramSettingsForm, heightDragFromPayload, loopRegionFromPayload, setTestInputValue, testActionTrackId } from '../common/testActionForms';
import type { TestActionMessage } from '../common/testBridge';
import type { LoopRegion, TestAction, TrackId } from '../common/types';
import type { SpectrogramSettingsPopover } from './spectrogramSettingsPopover';

export interface TestActionsDeps {
    document: Document;
    /** A button by its action's name, over the list of recordings or in the toolbar. */
    press(action: string): void;
    known(trackId: TrackId): boolean;
    trackAt(index: number): TrackId | null;
    indexOf(trackId: TrackId): number;
    moveTrack(index: number, bySeconds: number): void;
    setTrackOffset(index: number, seconds: number): void;
    removeTrack(trackId: TrackId): void;
    setCursor(norm: number): void;
    setLoop(region: LoopRegion): void;
    setFilesShown(filePaths: readonly string[], shown: boolean): void;
    showAllFiles(): void;
    hideAllFiles(): void;
    setHeight(kind: HeightKind, height: number): void;
    heightResize: Pick<HeightResize, 'begin' | 'update' | 'end'>;
    settings: Pick<SpectrogramSettingsPopover, 'isOpen' | 'open' | 'applyAutoState'>;
    setSpectrogramDisplay(display: SpectrogramDisplaySettings): void;
    exportFigure(kind: 'csv' | 'png'): void;
}

export function createTestActions(deps: TestActionsDeps) {
    const { document } = deps;
    function act(entry: string | TestAction): void {
        if (typeof entry === 'string') {
            deps.press(entry);
            return;
        }
        if (!entry || typeof entry !== 'object' || typeof entry.action !== 'string') {
            return;
        }
        const actionTrackId = testActionTrackId(entry, id => deps.known(id), index => deps.trackAt(index));
        const idx = actionTrackId ? deps.indexOf(actionTrackId) : -1;
        const payload = entry.payload;
        const trackActions: Record<string, (trackId: TrackId, trackIndex: number) => void> = {
            'offset-up': (_, trackIndex) => deps.moveTrack(trackIndex, 0.01),
            'offset-down': (_, trackIndex) => deps.moveTrack(trackIndex, -0.01),
            'remove-track': trackId => deps.removeTrack(trackId),
            'set-track-offset': (_, trackIndex) => {
                const offsetSeconds = Number(payload?.offsetSeconds ?? 0);
                if (!payload || !Number.isFinite(offsetSeconds)) {
                    return;
                }
                deps.setTrackOffset(trackIndex, offsetSeconds);
            },
        };
        const payloadActions: Record<string, (p: Record<string, unknown>) => void> = {
            'resize-height-drag': p => {
                const drag = heightDragFromPayload(p);
                deps.heightResize.begin(drag.kind, drag.startY);
                deps.heightResize.update(drag.endY);
                deps.heightResize.end();
            },
            'apply-spectrogram-settings': p => {
                if (!deps.settings.isOpen()) {
                    deps.settings.open();
                }
                fillSpectrogramSettingsForm(document, p);
                deps.settings.applyAutoState();
                requiredElementById(document, 'spec-apply').click();
            },
            'set-cursor': p => {
                deps.setCursor(Number(p.cursorNorm));
            },
            // A listed file shown as a track or taken off, as the entry table's slots and ＋ do.
            'set-file-selected': p => deps.setFilesShown([String(p.filePath)], !!p.selected),
            // Every listed file at once, shown or taken off (the e2e's folder-wide steps).
            'set-all-files-selected': p => {
                if (p.selected) deps.showAllFiles(); else deps.hideAllFiles();
            },
            // A key pressed and released where the focus is, as the browser gives it (its target is never the window).
            'press-key': p => {
                for (const type of ['keydown', 'keyup']) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key: String(p.key), bubbles: true, cancelable: true }));
            },
            'mouse-event': p => dispatchTestMouseEvent(document, p),
            'set-input-value': p => setTestInputValue(document, p),
            // The spectrum overlay's PNG (the menu's too) or CSV (no menu offers it) from the figure service.
            'export-figure': p => deps.exportFigure(p.kind === 'csv' ? 'csv' : 'png'),
            'set-loop-region': p => {
                const region = loopRegionFromPayload(p);
                if (region) {
                    deps.setLoop(region);
                }
            },
            'set-spectrogram-display': p => {
                if (!deps.settings.isOpen()) {
                    deps.settings.open();
                }
                deps.setSpectrogramDisplay(fillSpectrogramDisplayForm(document, p));
            },
        };
        const trackAction = Object.hasOwn(trackActions, entry.action) ? trackActions[entry.action] : undefined;
        if (trackAction) {
            if (actionTrackId && idx >= 0) {
                trackAction(actionTrackId, idx);
            }
            return;
        }
        const payloadAction = Object.hasOwn(payloadActions, entry.action) ? payloadActions[entry.action] : undefined;
        if (payloadAction) {
            if (payload) {
                payloadAction(payload);
            }
            return;
        }
        if (entry.action === 'open-spectrogram-settings') {
            const gear = buttonMatching(document, '[data-action="spectrogram-settings"]');
            if (gear) {
                gear.click();
            }
        }
    }

    return {
        /** The heights a message sets, then its actions one after another. */
        run(msg: TestActionMessage): void {
            if (msg.inputValues && typeof msg.inputValues === 'object') {
                const inputValues = msg.inputValues;
                // Tests set the heights the drag handles would: track-height-input / spectrum-height-input.
                Object.keys(inputValues).forEach(function (action: string) {
                    const height = Number(inputValues[action]);
                    const kind = action === 'track-height-input' ? 'track' : action === 'spectrum-height-input' ? 'spectrum' : null;
                    if (kind && Number.isInteger(height)) deps.setHeight(kind, height);
                });
            }
            if (Array.isArray(msg.actions)) {
                msg.actions.forEach(function (entry) {
                    act(entry);
                });
            }
        },
    };
}
