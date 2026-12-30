import type { UiStrings } from '../../../shared/i18n/strings';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { EntryRegion } from '../../../shared/analysis/entryScan';
import { openedRecipe } from '../../../shared/recipe/recipeOpen';
import type { ComparisonState } from '../../state/comparison';
import type { StepsState } from '../../state/steps';
import { eventTarget } from '../common/domAdapter';
import { slotFiles } from '../common/entrySlots';
import type { HostInboundMessage } from '../common/hostMessaging';
import type { FindingVerdictMessage } from '../../../shared/findings/findingsMessages';
import { createFindingsPanel, type FindingsPanel } from './findingsPanel';

export interface PageFindingsDeps {
    document: Document;
    strings: UiStrings;
    messaging: { post(message: FindingVerdictMessage): void; onMessage(receive: (message: HostInboundMessage) => void): void };
    tracks: { ofFile(filePath: string): { runtime: { hidden: boolean }; result: { sourceContentId?: string | null; durationSeconds?: number } } | null | undefined };
    comparison: Pick<ComparisonState, 'slots' | 'groupBase' | 'region'>;
    steps: Pick<StepsState<RecipeDocument>, 'current'>;
    saving: { save(file: { name: string; json: string }, done: string): void };
    /** A state of the page's own in its footer, read aloud too. */
    status(text: string, state: 'failed'): void;
    compareShown(): boolean;
    entryScreen(): { fileNamed(name: string): string | null; compareOn(base: string, compared: string, operation: string): void; tracksChanged(): void; isOpen(): boolean };
    stageMode(): { openRecipe(recipe: RecipeDocument, said: string, region?: EntryRegion | null): void } | null;
    /** Takes recordings off the tracks. */
    takeOff(filePaths: readonly string[]): void;
    redraw(): void;
}

export interface PageFindings extends Pick<FindingsPanel, 'marked' | 'sync' | 'badges'> {
    /** Puts the button in the top row and the strip under it. */
    mount(): void;
    /** A folder is opened, or the list is cleared. */
    opened(rootPath: string | undefined): void;
}

/** The step a finding's comparison opens on: what it names is a level at a frequency. */
const SPECTRUM = 'welch';

/** The findings' panel on the comparison page (#1412): what it reads of the page, and what it has the page do. */
export function createPageFindings(deps: PageFindingsDeps): PageFindings {
    const { document, strings } = deps;
    /** The recordings on the tracks for the finding shown alone: the next one's comparison is not drawn over them. */
    let brought: string[] = [];
    const onTracks = (filePath: string): boolean => { const track = deps.tracks.ofFile(filePath); return !!track && !track.runtime.hidden; };
    const panel = createFindingsPanel({
        document, strings,
        post: message => deps.messaging.post(message),
        fileNamed: name => deps.entryScreen().fileNamed(name),
        compared() {
            const [base, recording] = slotFiles(deps.comparison.slots());
            return deps.compareShown() && base && recording && !deps.comparison.groupBase() ? { base, recording } : null;
        },
        compare(base, recording, recipe, name) {
            const before = brought.filter(filePath => filePath !== base && filePath !== recording);
            brought = [...brought.filter(filePath => !before.includes(filePath)), ...[base, recording].filter(filePath => !brought.includes(filePath) && !onTracks(filePath))];
            deps.entryScreen().compareOn(base, recording, SPECTRUM);
            if (before.length) deps.takeOff(before);
            if (!recipe) return;
            const read = openedRecipe(recipe);
            // The range the steps cut out is the app's one region; steps of the whole recording take a region set off.
            const region = 'reason' in read || !read.range ? null : { start: read.range.start ?? 0, end: read.range.end ?? deps.tracks.ofFile(recording)?.result.durationSeconds ?? NaN };
            if ('reason' in read || (region && !(region.end > region.start))) { deps.status(`${name}: ${strings.findingSteps}`, 'failed'); return; }
            const now = deps.comparison.region();
            // (The steps and the region in use already: nothing changes, and nothing is there to undo.)
            if (JSON.stringify(read.recipe) !== JSON.stringify(deps.steps.current()) || now?.start !== region?.start || now?.end !== region?.end) deps.stageMode()?.openRecipe(read.recipe, name, region);
        },
        covered: () => deps.entryScreen().isOpen(),
        contentOf: filePath => deps.tracks.ofFile(filePath)?.result.sourceContentId ?? undefined,
        markedChanged() { deps.entryScreen().tracksChanged(); deps.redraw(); },
        save: (name, json) => deps.saving.save({ name, json }, strings.findingsSaved),
        say: text => deps.status(text, 'failed'),
    });
    deps.messaging.onMessage(message => { panel.handle(message); });
    const press = (event: Event): void => {
        const pressed = eventTarget(event)?.closest<HTMLElement>('[data-action]');
        if (pressed?.dataset.action) panel.act(pressed.dataset.action, pressed);
    };
    return {
        marked: panel.marked, sync: panel.sync, badges: panel.badges,
        mount() {
            const bar = document.getElementById('selection-toolbar');
            if (!bar) return;
            bar.append(panel.button);
            bar.after(panel.strip);
            panel.button.addEventListener('click', press);
            panel.strip.addEventListener('click', press);
        },
        opened(rootPath) { brought = []; panel.forget(rootPath ?? ''); },
    };
}
