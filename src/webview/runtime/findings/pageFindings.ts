import type { UiStrings } from '../../../shared/i18n/strings';
import { isRecipeDocument, type RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { EntryRegion } from '../../../shared/analysis/entryScan';
import { channelOfRecipe, withChannel } from '../../../shared/recipe/channelSelection';
import { openedRecipe } from '../../../shared/recipe/recipeOpen';
import type { ComparisonState } from '../../state/comparison';
import type { StepsState } from '../../state/steps';
import { isCondition } from '../../../shared/dataset/conditions';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import { eventTarget } from '../common/domAdapter';
import { slotFiles } from '../common/entrySlots';
import type { HostInboundMessage } from '../common/hostMessaging';
import type { FindingNoteMessage, FindingVerdictMessage } from '../../../shared/findings/findingsMessages';
import { createFindingsPanel, type FindingsPanel } from './findingsPanel';
import { onSameTerms } from './sameTerms';
import { activeSlotReferenced, recipeUpTo } from '../../../shared/recipe/recipeSteps';
import { reportRecipe } from '../../../shared/recipe/regionRecipe';
import { baseName } from '../../../shared/analysis/entryMetadata';

export interface PageFindingsDeps {
    document: Document;
    strings: UiStrings;
    messaging: { post(message: FindingVerdictMessage | FindingNoteMessage): void; onMessage(receive: (message: HostInboundMessage) => void): void };
    tracks: { ofFile(filePath: string): { runtime: { hidden: boolean }; result: { sourceContentId?: string | null; durationSeconds?: number } } | null | undefined; offsets(): ReadonlyMap<string, number> };
    comparison: Pick<ComparisonState, 'slots' | 'groupBase' | 'region'>;
    steps: Pick<StepsState<RecipeDocument>, 'current' | 'standard'>;
    saving: { save(file: { name: string; json: string }, done: string): void };
    /** A state of the page's own in its footer, read aloud too. */
    status(text: string, state: 'failed'): void;
    compareShown(): boolean;
    entryScreen(): { recordingAt(path: string): { filePath: string; seconds?: number } | null; compareOn(base: string, compared: string, operation: string, channel?: number | null): void; trackRole(filePath: string): { ch: number | null } | undefined; tracksChanged(): void; isOpen(): boolean; setMaximized(this: void, maximized: boolean): void };
    stageMode(): { openRecipe(recipe: RecipeDocument, said: string, region?: EntryRegion | null): void; open(stage?: string): void; playTarget(): string | null; bar: HTMLElement; root: HTMLElement } | null;
    /** Takes recordings off the tracks. */
    takeOff(filePaths: readonly string[]): void;
    redraw(): void;
    /** The page's settings that stay, of which one is the name last written under a finding. */
    settings: { author(): string | undefined; keep(patch: { findingAuthor: string }): void };
}

export interface PageFindings extends Pick<FindingsPanel, 'marked' | 'sync' | 'badges' | 'words' | 'about'> {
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
    /** Steps that go to the end of a recording whose length no one has said yet: they wait for it (its header, its analysis). */
    let waiting: { base: string; recording: string; take(this: void): void } | null = null;
    /** The steps and the range the finding shown brought, and its recordings, once they are on the comparison; null: it brought none, or none that could be used. */
    let own: { recipe: RecipeDocument; region: EntryRegion | null; files: readonly string[] } | null = null;
    const secondsOf = (filePath: string): number | undefined => deps.tracks.ofFile(filePath)?.result.durationSeconds ?? deps.entryScreen().recordingAt(filePath.replaceAll('\\', '/'))?.seconds;
    const compares = (base: string, recording: string): boolean => { const [now, other] = slotFiles(deps.comparison.slots()); return now === base && other === recording; };
    /** Puts the finding's steps on the comparison just opened, with the range they cut out as the app's one region (none: a region set is taken off); `its`: they are the finding's own, not the app's. */
    function takeSteps(base: string, recording: string, recipe: unknown, name: string, its: boolean): void {
        const read = openedRecipe(recipe);
        const start = 'reason' in read ? 0 : read.range?.start ?? 0, end = 'reason' in read || !read.range ? null : read.range.end ?? secondsOf(recording);
        if (end === undefined) { waiting = { base, recording, take: () => takeSteps(base, recording, recipe, name, its) }; return; }
        if ('reason' in read || (end !== null && !(end > start))) {
            // (Not on the steps of the finding before.)
            const standard = deps.steps.standard();
            if (standard && recipe !== standard) takeSteps(base, recording, standard, name, false);
            deps.status(`${name}: ${strings.findingSteps}`, 'failed');
            return;
        }
        const region = end === null ? null : { start, end }, now = deps.comparison.region();
        // (The steps and the region in use already: nothing changes, and nothing is there to undo.)
        if (JSON.stringify(read.recipe) !== JSON.stringify(deps.steps.current()) || now?.start !== region?.start || now?.end !== region?.end) deps.stageMode()?.openRecipe(read.recipe, name, region);
        // (But for the step on show, which may be another of them.)
        else if (deps.stageMode()?.bar.dataset.stage !== read.recipe.output) deps.stageMode()?.open(String(read.recipe.output));
        if (its) own = { recipe: read.recipe, region, files: [base, recording] };
    }
    function lengthSaid(): void {
        if (!waiting) return;
        // Another comparison was opened meanwhile: the steps were not for that one.
        const { base, recording, take } = waiting;
        if (!compares(base, recording)) waiting = null;
        else if (secondsOf(recording) !== undefined) { waiting = null; take(); }
    }
    const panel = createFindingsPanel({
        document, strings,
        post: message => deps.messaging.post(message),
        fileAt: path => deps.entryScreen().recordingAt(path)?.filePath ?? null,
        compared() {
            // (The recording compared now, whose Δ the figures say: another slot's may be tapped or held.)
            const slots = deps.comparison.slots(), [base, first] = slotFiles(slots), now = deps.stageMode()?.playTarget();
            // (None to play: not drawn yet, or a condition is compared, which is no one recording.)
            const recording = now ? fileOfKey(now) : slots.some(key => key && isCondition(key)) ? null : first;
            return deps.compareShown() && base && recording && !deps.comparison.groupBase() ? { base, recording } : null;
        },
        compare(base, recording, recipe, name) {
            const before = brought.filter(filePath => filePath !== base && filePath !== recording);
            brought = [...brought.filter(filePath => !before.includes(filePath)), ...[base, recording].filter(filePath => !brought.includes(filePath) && !onTracks(filePath))];
            deps.entryScreen().compareOn(base, recording, SPECTRUM, isRecipeDocument(recipe) ? channelOfRecipe(recipe) : null);
            if (before.length) deps.takeOff(before);
            waiting = own = null;
            // (A finding that names no steps: the app's own, on the whole recording, and never those the finding before it brought.)
            const steps = recipe ?? deps.steps.standard();
            if (steps) takeSteps(base, recording, steps, name, !!recipe);
        },
        onOwnSteps() {
            // (Read anew each time: the steps, the range and the step shown are the person's to change once it is open; what counts: sameTerms.ts.)
            const stage = deps.stageMode();
            return !!own && onSameTerms(own, {
                recipe: deps.steps.current(), region: deps.comparison.region(), stage: stage?.bar.dataset.stage, held: !!stage?.root.dataset.held,
                recordings: own.files.map(filePath => ({ offset: deps.tracks.offsets().get(filePath) ?? 0, channel: deps.entryScreen().trackRole(filePath)?.ch ?? null })),
            });
        },
        covered: () => deps.entryScreen().isOpen(),
        uncover: () => deps.entryScreen().setMaximized(false),
        contentOf: filePath => deps.tracks.ofFile(filePath)?.result.sourceContentId ?? undefined,
        markedChanged() { deps.entryScreen().tracksChanged(); deps.redraw(); },
        save: (name, json) => deps.saving.save({ name, json }, strings.findingsSaved),
        say: text => deps.status(text, 'failed'),
        nameOf: baseName,
        stepsNow({ base, recording }) {
            // (A Recipe says no time offset: with one the region would be another part of a recording.)
            const recipe = deps.steps.current(), channels = [base, recording].map(filePath => deps.entryScreen().trackRole(filePath)?.ch ?? null);
            if (!recipe || [base, recording].some(filePath => deps.tracks.offsets().get(filePath))) return null;
            // (Nor two channels: it is opened again with one, for both recordings.)
            if (base === recording || (channels[0] ?? 1) !== (channels[1] ?? 1)) return null;
            // (As far as the step on show, which is what is seen: a Recipe opened again shows its last one.)
            const shown = recipeUpTo(recipe, deps.stageMode()?.bar.dataset.stage), channel = channels[1] ?? channels[0], whole = reportRecipe(shown, deps.comparison.region());
            return channel ? withChannel(whole, channel, activeSlotReferenced(shown).length > 0) : whole;
        },
        author: { last: () => deps.settings.author() ?? '', keep: name => deps.settings.keep({ findingAuthor: name }) },
    });
    deps.messaging.onMessage(message => {
        panel.handle(message);
        // (Once the page has taken the message in.)
        if (waiting) queueMicrotask(lengthSaid);
    });
    const press = (event: Event): void => {
        const pressed = eventTarget(event)?.closest<HTMLElement>('[data-action]');
        if (pressed?.dataset.action) panel.act(pressed.dataset.action, pressed);
    };
    return {
        marked: panel.marked, sync: panel.sync, badges: panel.badges, words: panel.words, about: panel.about,
        mount() {
            const bar = document.getElementById('selection-toolbar');
            if (!bar) return;
            bar.append(panel.button);
            bar.after(panel.strip);
            panel.button.addEventListener('click', press);
            panel.strip.addEventListener('click', press);
            // (Its button stands in Compare's first line, which is made with the comparison.)
            document.addEventListener('click', event => { if (eventTarget(event)?.closest('[data-action="finding-write"]')) press(event); });
        },
        opened(rootPath) { brought = []; waiting = own = null; panel.forget(rootPath ?? ''); },
    };
}
