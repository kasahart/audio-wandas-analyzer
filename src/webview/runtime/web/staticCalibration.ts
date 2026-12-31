import type { CalibrationProfile } from '../../../shared/analysis/analysisTypes';
import { isCalibrationProfile } from '../../../shared/analysis/calibrationModel';
import type { CalibrationDialogs } from '../../../shared/calibration/calibrationDialogs';
import { CALIBRATION_PROFILES_KEY, CalibrationProfileStore } from '../../../shared/calibration/calibrationStore';
import type { UiStrings } from '../../../shared/i18n/strings';
import { isJsonObject } from '../../../shared/protocol/backendProtocol';
import { askText, choose, confirmAction, offer, showProgress } from './staticDialogs';

/** Calibrating's questions and notices as the page shows them; a notice without an action goes to the status line. */
export function pageCalibrationDialogs(document: Document, window: Window, strings: UiStrings, announce: (text: string) => void): CalibrationDialogs {
    return {
        async progress(title, total, work) {
            const shown = showProgress(document, title, total, strings.dsCancel);
            try {
                const result = await work(shown.step, shown.cancelled);
                return shown.cancelled() ? undefined : result;
            } finally { shown.close(); }
        },
        pick: (items, placeHolder) => choose(document, window, placeHolder, items.map(({ value, label, description, detail }) => (
            [value, label, [description, detail].filter(Boolean).join('\n')] as const))),
        input: question => askText(document, window, { ...question, ok: strings.dialogOk, cancel: strings.dsCancel }),
        confirm: (message, detail, action) => confirmAction(document, window, message, detail, action, strings.dsCancel),
        info: async (message, action) => {
            if (action) return offer(document, message, action, strings.dialogDismiss);
            announce(message);
            return false;
        },
    };
}

function parseProfiles(text: string | null): Record<string, CalibrationProfile> {
    try {
        const stored: unknown = JSON.parse(text ?? '{}');
        return isJsonObject(stored) ? Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, CalibrationProfile] => isCalibrationProfile(entry[1]))) : {};
    } catch { return {}; }
}

/**
 * The browser's calibrations: kept in its localStorage, which the page's other tabs read and write too, by the
 * recording's own identity (`fileKey`), so a recording keeps its calibration whichever folder it is opened from.
 * `notKept`: the storage took none (denied or full), so they last as long as the page.
 */
export function createPageCalibration({ window, strings, fileKey, dialogs, notKept }: {
    window: Window; strings: UiStrings; fileKey: (filePath: string) => string; dialogs: CalibrationDialogs; notKept: () => void;
}): CalibrationProfileStore {
    let held: { text: string | null; profiles: Record<string, CalibrationProfile> } = { text: null, profiles: {} };
    let ofThePage: Record<string, CalibrationProfile> | undefined;
    return new CalibrationProfileStore({
        profiles() {
            if (ofThePage) return ofThePage;
            let text: string | null = null;
            try { text = window.localStorage.getItem(CALIBRATION_PROFILES_KEY); } catch { /* Denied: none is stored. */ }
            if (text !== held.text) held = { text, profiles: parseProfiles(text) };
            return held.profiles;
        },
        async save(profiles) {
            try {
                window.localStorage.setItem(CALIBRATION_PROFILES_KEY, JSON.stringify(profiles));
                ofThePage = undefined;
            } catch {
                ofThePage = profiles;
                notKept();
            }
        },
        fileKey,
        strings: () => strings,
        dialogs,
    });
}
