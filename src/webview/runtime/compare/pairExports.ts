import { csvFile } from '../../../shared/utils/csv';
import type { UiStrings } from '../../../shared/i18n/strings';
import { FigureExportDropped } from '../../figure/index';
import type { FileSaving } from '../common/fileSaving';
import type { TaskStatusState } from '../common/hintFooter';
import type { PairSpectrumPanel } from './pairSpectrumPanel';

/** The pair figure's PNG: its three lanes at the size the comparison's figure is written at, higher for the third. */
const PAIR_PNG_SIZE = { width: 1200, height: 900 };

/** The pair figure's PNG or CSV (gain, phase, coherence), of the picture on screen, its data id in the file's name. */
export function createPairExports(deps: {
    strings: UiStrings;
    panel: Pick<PairSpectrumPanel, 'exportPng' | 'exportCsv'>;
    saving: FileSaving;
    readonly taskStatus: (text: string, state: TaskStatusState) => void;
    /** Draws the page again: the answers changed since the picture. */
    redraw(): void;
}): (kind: 'png' | 'csv') => void {
    const { strings, panel, saving, taskStatus } = deps;
    const refused = (status: string): void => {
        taskStatus(status === 'changed' ? strings.stageExportChanged : status === 'none' ? strings.pairExportNone : strings.pairExportFailed, 'failed');
        if (status === 'changed') deps.redraw();
    };
    // (An export a newer one took the place of says nothing: the newer one's word follows.)
    const dropped = (error: unknown): void => { if (!(error instanceof FigureExportDropped)) refused('failed'); else if (error.reason === 'disposed') refused('none'); };
    return kind => {
        taskStatus(kind === 'png' ? strings.exportPngBusy : strings.exportCsvBusy, 'busy');
        if (kind === 'png') {
            void panel.exportPng(PAIR_PNG_SIZE).then(result => {
                if (result.status !== 'png') { refused(result.status); return; }
                saving.save({ name: `transfer-function_${result.dataId}.png`, dataUrl: result.dataUrl }, strings.exportPngDone);
            }, dropped);
            return;
        }
        void panel.exportCsv().then(result => {
            if (result.status !== 'rows') { refused(result.status); return; }
            saving.save({ name: `transfer-function_${result.dataId}.csv`, csv: csvFile(result.header, result.rows) }, strings.exportCsvDone);
        }, dropped);
    };
}
