import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { CalibrationProfile } from '../shared/analysis/analysisTypes';
import { CALIBRATION_PROFILES_KEY, CalibrationProfileStore } from '../shared/calibration/calibrationStore';
import { getStrings } from '../shared/i18n/strings';
import { vscodeCalibrationDialogs } from './calibrationDialogs';

/**
 * Canonical identity of an audio file for calibration state: absolute and symlink-free, so '/tmp/a.wav' and
 * '/private/tmp/a.wav' (macOS) or 'c:\\x.wav' and 'C:\\x.wav' (Windows) share one profile and revision.
 */
export function calibrationFileKey(filePath: string): string {
    const resolved = path.resolve(filePath);
    try {
        return fs.realpathSync.native(resolved);
    } catch {
        return resolved;
    }
}

/** The workspace's calibrations: kept in its state by file, entered in VS Code's own boxes. */
export class CalibrationStore extends CalibrationProfileStore {
    constructor({ workspaceState }: Pick<vscode.ExtensionContext, 'workspaceState'>) {
        super({
            profiles: () => workspaceState.get<Record<string, CalibrationProfile>>(CALIBRATION_PROFILES_KEY, {}),
            save: (profiles) => workspaceState.update(CALIBRATION_PROFILES_KEY, profiles),
            fileKey: calibrationFileKey,
            strings: () => getStrings(vscode.env.language),
            dialogs: vscodeCalibrationDialogs(),
        });
    }
}
