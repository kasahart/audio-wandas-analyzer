import * as path from 'path';
import * as vscode from 'vscode';
import { fillTemplate, getStrings, type UiStrings } from '../shared/i18n/strings';
import { sampleSet, SAMPLE_SETS, START_SET, type SampleSet, type SampleSetId } from '../shared/samples/sampleSet';
import { sampleOpeningMessage, type SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';
import { sampleSetText } from '../shared/samples/sampleSetText';
import { writeSampleFolder } from './sampleFolder';
import { defaultTargetOpenHost, reportOpenFailure } from './targetOpenHost';
import { pickItem, showInformation, withProgress } from './notify';

async function pickSampleSet(strings: UiStrings): Promise<SampleSet | undefined> {
    const choice = await pickItem(SAMPLE_SETS.map(set => {
        const words = sampleSetText(set.id, strings);
        // Named by the tag the README and the guide use; typing the title or a word of the text finds it too.
        return { label: words.tag, description: words.title + (set.id === START_SET ? ` · ${strings.sampleStartHere}` : ''), detail: words.text, set };
    }), { placeHolder: strings.samplesPickSet, matchOnDescription: true, matchOnDetail: true });
    return choice?.set;
}

/**
 * Asks which sample set to try (not when the comparison page's menu has named it), writes it into
 * `audio-analyzer-samples/<set>` in a folder the user picks, and hands that to `open` to be opened like any folder. The
 * notice says where it is and what to try, and offers the guide to one's own recordings.
 */
export async function openSamples(
    open: (folder: vscode.Uri, options: { folderCsv?: { name: string; text: string }; sampleOpening: SampleOpeningMessage }) => Promise<void>,
    named?: SampleSetId,
): Promise<void> {
    const strings = getStrings(vscode.env.language);
    const set = named ? sampleSet(named) : await pickSampleSet(strings);
    if (!set) return;
    const picked = await vscode.window.showOpenDialog({
        canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
        openLabel: strings.samplesPickFolder, defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
    });
    if (!picked?.[0]) return;
    const files = set.files();
    let folder: string;
    try {
        ({ folder } = await withProgress(
            { location: vscode.ProgressLocation.Notification, title: strings.samplesWriting },
            () => writeSampleFolder(picked[0].fsPath, files.map(file => ({ ...file, path: `${set.id}/${file.path}` }))),
        ));
    } catch (error) {
        reportOpenFailure(defaultTargetOpenHost, picked[0].fsPath, error);
        return;
    }
    const opened = path.join(folder, set.id);
    // A set's CSV (the inspection scores) comes attached, as in the browser: the folder's own, not the user's kept CSV.
    const csv = files.find(file => file.path.endsWith('.csv'));
    // Its first recordings become tracks and it shows what it was made to show, this once (sampleOpening.ts).
    const sampleOpening = sampleOpeningMessage(set, file => path.join(opened, file));
    await open(vscode.Uri.file(opened), {
        ...(csv ? { folderCsv: { name: path.basename(csv.path), text: new TextDecoder().decode(csv.bytes) } } : {}),
        sampleOpening,
    });
    const next = sampleSetText(set.id, strings).text;
    // The notice also offers the guide to what to record, so the samples' features can be tried on one's own data.
    void showInformation(fillTemplate(strings.samplesWritten, { path: opened, next }), strings.ownDataGuide).then(answer => {
        if (answer === strings.ownDataGuide) void vscode.env.openExternal(vscode.Uri.parse(strings.ownDataGuideUrl));
    });
}
