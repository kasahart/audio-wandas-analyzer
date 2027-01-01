/**
 * The comparison written as a report folder: what it is of (the recordings, their bases, the region, the chain, the
 * memos) is taken at the click, the figure's files as their exports come. The folder itself is compareReport.ts's.
 */
import { isCondition } from '../../../shared/dataset/conditions';
import { eventsKey, excludedList } from '../../../shared/recipe/eventExclusion';
import { openedRecipe } from '../../../shared/recipe/recipeOpen';
import { activeSlotReferenced, endsInEvents, recipeNodes, recipeSteps } from '../../../shared/recipe/recipeSteps';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { ComparisonState } from '../../state/comparison';
import type { ReportRows } from '../common/reportRow';
import type { StepBarStrings } from '../steps/stepBarModel';
import { stepChipLabel } from '../steps/stepLabels';
import { authorWords, type ComparedFinding } from '../../../shared/findings/findingWords';
import { slotFiles } from '../common/entrySlots';
import { baseName } from '../../../shared/analysis/entryMetadata';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import { dayText, type ReportNote } from './reportPage';
import { reportFiles, reportFolderName, reportRecipes, type ReportFile, type ReportInput, type ReportStrings } from './compareReport';
import type { TrackStageDeps } from './trackStageMode';

export interface ComparisonReportDeps {
    strings: ReportStrings & { reportSaved: string; stepsSaved: string; stepsSavedWithout: string; stepsSavedOneWay: string; stepsSavedEvents: string } & StepBarStrings & Parameters<typeof authorWords>[0] & Pick<UiStrings, 'findingAccept' | 'findingReject' | 'findingUnsure' | 'findingChanged' | 'reportPageVerdict'>;
    /** The findings about recordings against a base (runtime/findings). */
    findings(base: string, recordings: readonly string[]): ComparedFinding[];
    comparison: Pick<ComparisonState, 'slots'>;
    /** What the files call a chain: the recipe button's name of it, as a file can have it. */
    recipeName(recipe: RecipeDocument | null): string;
    /** The table's words of the recordings, and its Recipe. */
    entry: ReportRows & {
        /** A condition's recordings, by their rows' keys. */
        members(condition: string): ReadonlyArray<{ key: string }>;
        compareData(): { recipe?: RecipeDocument | null };
        selection(): ReportInput['selection'];
    };
    /** The Recipe the comparison runs. */
    runRecipe(): RecipeDocument | undefined;
    offsets(slots: readonly (string | null)[], groupBase: boolean): Array<{ path: string; seconds: number }>;
    /** Writes a folder, or one file. `done` is said once saved, its {name} the name. */
    /** `report`: the whole comparison, not its steps alone. */
    save(folder: string, files: ReportFile[], done: string, report: boolean): void;
    saveFile(name: string, json: string, done: string): void;
    /** Says that there is nothing to save. */
    nothing(): void;
}

export function createComparisonReport(deps: ComparisonReportDeps): Pick<TrackStageDeps, 'report' | 'saveRecipe'> {
    const { strings } = deps;
    type Asked = Parameters<NonNullable<TrackStageDeps['saveRecipe']>>;
    const taken = (region: Asked[0], shown: Asked[1], runs?: Asked[2]): Omit<ReportInput, 'figure' | 'result' | 'manifest'> => {
        const data = deps.entry.compareData();
        // What the comparison is of (its recordings, bases, region, chain, memos), taken now, at the click: every
        // row read here, none when the figure's exports come (the slots or the chain may be others by then).
        // The slots as their rows (#1027): two channels of one file are two compared rows, as they are two lines.
        const slots = [...deps.comparison.slots()];
        // (Words of the table, a few: the recording's name, memo, channel and base.)
        const conditions = new Map(slots.flatMap(key => (key && isCondition(key) ? [[key, { name: deps.entry.reportRow(key).label, members: deps.entry.members(key).map(member => member.key) }] as const] : [])));
        const rows = slots.flatMap(key => (!key ? [] : isCondition(key) ? conditions.get(key)?.members ?? [] : [key])).map(path => ({ path, row: deps.entry.reportRow(path, shown.groupBase, shown.compared) }));
        return {
            slots, conditions, region, recipe: runs ?? deps.runRecipe() ?? data.recipe ?? null, recipeName: deps.recipeName(data.recipe ?? null), now: new Date(),
            columns: [...deps.entry.conditionColumns()], row: (path: string) => rows.find(item => item.path === path)?.row ?? deps.entry.reportRow(path, shown.groupBase, shown.compared), selection: deps.entry.selection(),
            slotReference: activeSlotReferenced(data.recipe), stage: shown.stage, excluded: excludedList(data.recipe).filter(item => shown.eventsOut.has(eventsKey(item.trigger, item.path, item.channel, item.part))),
            offsets: deps.offsets(slots, shown.groupBase),
        };
    };
    /** The findings of the comparison, in words: whose each is, the day it was written, and of a program's what a person said of it. */
    function notes(groupBase: boolean): ReportNote[] {
        const [base, ...others] = slotFiles(deps.comparison.slots()), compared = others.flatMap(filePath => filePath ?? []);
        if (!base || groupBase) return [];
        const verdicts = { accepted: strings.findingAccept, rejected: strings.findingReject, unsure: strings.findingUnsure };
        return deps.findings(base, compared).map(finding => ({
            text: finding.text,
            by: [
                ...(compared.length > 1 ? [baseName(finding.recording)] : []), authorWords(strings, finding.author), finding.writtenAt ? dayText(new Date(finding.writtenAt)) : '',
                finding.verdict ? fillTemplate(strings.reportPageVerdict, { verdict: verdicts[finding.verdict] }) : '', finding.reason, finding.changed ? strings.findingChanged : '',
            ].filter(Boolean),
        }));
    }
    return {
        report(region, shown) {
            const words = { ...taken(region, shown), notes: notes(shown.groupBase), manifest: { lines: shown.lines, appVersion: document.getElementById('app-version')?.textContent?.replace(/^v/u, '') || null, nameOf: (filePath: string) => deps.entry.nameBelow(filePath) } };
            // The figure on show as the figure service wrote it. No number is made here.
            return figure => {
                const { folder, files } = reportFiles({ ...words, result: shown.result, figure }, strings);
                deps.save(folder, files, strings.reportSaved + '{name}', true);
            };
        },
        saveRecipe(region, shown, runs) {
            const words = taken(region, shown, runs);
            // wandas has no step that is off, so the file is without them (and without those that cannot run): it says which.
            const written = new Set(words.recipe ? recipeNodes(words.recipe).map(node => node.id) : []), bar = deps.entry.compareData().recipe;
            const without = bar ? recipeSteps(bar).filter(step => !written.has(step.id)).map(step => stepChipLabel(step, strings)) : [];
            const files = reportRecipes(words), said = without.length ? strings.stepsSavedWithout.replace('{steps}', () => without.join(', ')) : strings.stepsSaved;
            // (The base and a compared recording on different channels: one chain of the bar cannot say that.)
            const oneWay = files.map(file => openedRecipe(JSON.parse(file.text))).some(again => 'reason' in again && again.reason === 'pair');
            const but = words.recipe && endsInEvents(words.recipe) ? strings.stepsSavedEvents : oneWay ? strings.stepsSavedOneWay : '{said}';
            const done = but.replace('{said}', () => said);
            // One is a file, several (slots of different channels, a region from before 0 s) a folder of them.
            if (files.length === 1) deps.saveFile(files[0].name, files[0].text, done);
            else if (files.length) deps.save(reportFolderName(words.recipeName, words.now), files, done, false);
            else deps.nothing();
        },
    };
}
