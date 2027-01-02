/**
 * The Recipe files of the page: a .recipe.json opened into the comparison's step bar, and the bottom panel's analysis
 * written as one (the host writes it).
 */
import { openedRecipe } from '../../../shared/recipe/recipeOpen';
import { isRecipeDocument, type RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { UiStrings } from '../../../shared/i18n/strings';
import { secondsSpanText, secondsText } from '../../../shared/utils/numberText';
import type { Region } from '../../state/comparison';
import type { TaskStatusState } from '../common/hintFooter';
import type { HostMessenger } from '../common/hostMessaging';
import type { PairSpectrumPanel } from './pairSpectrumPanel';

export interface RecipeFilesDeps {
    document: Document;
    strings: UiStrings;
    messaging: Pick<HostMessenger, 'post'>;
    readonly taskStatus: (text: string, state: TaskStatusState) => void;
    /** The recordings shown as tracks that could be read (trackExports.ts tracksForRecipe). */
    shownRecordings(): ReadonlyArray<{ filePath: string; sampleRateHz: number }>;
    /** The tracks' shared time (s), and whether there is a track at all. */
    timeline(): { startSec: number; spanSec: number; empty: boolean };
    /** The bottom panel's reference and the channels measured against it. */
    pair(): ReturnType<PairSpectrumPanel['sources']>;
    /** The bottom panel's bands per octave (0: none). */
    bandsPerOctave(): 0 | 1 | 3;
    /** The comparison brought on screen. */
    showComparison(): void;
    /** The chain opened there as one edit ↶ takes back; `name`: the file's, without its ending. */
    use(recipe: RecipeDocument, said: string, region: Region | undefined, name: string): void;
}

export interface RecipeFiles {
    /** Asks for a file and opens it. */
    open(): void;
    /** A file's text read into the step bar (recipeOpen.ts says which Recipes can be one chain on each recording). */
    read(name: string, text: string): void;
    save(): void;
}

export function createRecipeFiles(deps: RecipeFilesDeps): RecipeFiles {
    const { document, strings, messaging, taskStatus } = deps;
    function read(name: string, text: string): void {
        let parsed: unknown;
        try { parsed = JSON.parse(text); } catch { parsed = undefined; }
        const opened = openedRecipe(parsed);
        if ('reason' in opened) {
            const count = isRecipeDocument(parsed) ? parsed.inputs.length : 0;
            const why = opened.reason === 'inputs' ? strings.recipeOpenInputs.replace('{count}', String(count))
                : opened.reason === 'pair' ? strings.recipeOpenPair
                : opened.reason === 'regions' ? strings.recipeOpenRegions
                : opened.reason === 'not-chain' ? strings.recipeOpenNotChain : strings.recipeOpenNotRecipe;
            taskStatus(why.replace('{name}', name), 'failed');
            return;
        }
        // A range where no recording has any sound is no region: the chain and the region stay as they are.
        const before = deps.timeline(), last = before.empty ? Infinity : before.startSec + before.spanSec;
        if (opened.range && ((opened.range.start ?? before.startSec) >= last || (opened.range.end ?? last) <= before.startSec) && last < Infinity) {
            taskStatus(strings.typedOutside.replace('{end}', () => secondsText(last)), 'failed');
            return;
        }
        deps.showComparison();
        // The file's range becomes the app's one region; a file with none leaves the region as it is.
        const span = deps.timeline(), start = opened.range?.start ?? span.startSec, end = opened.range?.end ?? span.startSec + span.spanSec;
        const region = opened.range && end > start ? { start, end } : undefined;
        const said = (region ? strings.recipeOpenedRegion.replace('{range}', secondsSpanText(start, end)) : strings.recipeOpened).replace('{name}', name);
        deps.use(opened.recipe, said, region, name.replace(/(\.recipe)?\.json$/iu, ''));
        taskStatus(said, 'done');
    }
    return {
        read,
        open() {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json,application/json';
            input.addEventListener('change', () => {
                const file = input.files?.[0];
                if (file) void file.text().then(text => read(file.name, text), () => read(file.name, ''));
            });
            input.click();
        },
        save() {
            // The bottom panel's analysis: the transfer functions while a reference is set, else the spectrum.
            const pair = deps.pair();
            if (pair && pair.responses.length > 0) {
                messaging.post({
                    type: 'save-recipe',
                    filePath: pair.reference.filePath,
                    referenceChannel: pair.reference.channelIndex,
                    responses: pair.responses.map(source => ({ filePath: source.filePath, channelIndex: source.channelIndex })),
                });
                return;
            }
            // The lowest sample rate shown bounds the octave bands, so the saved Recipe runs on every shown track.
            const lowest = [...deps.shownRecordings()].sort((a, b) => a.sampleRateHz - b.sampleRateHz)[0];
            if (!lowest) { messaging.post({ type: 'show-info', message: strings.recipeSaveNoData }); return; }
            const bandsPerOctave = deps.bandsPerOctave();
            messaging.post({ type: 'save-recipe', filePath: lowest.filePath, ...(bandsPerOctave ? { bandsPerOctave } : {}) });
        },
    };
}
