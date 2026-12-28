/**
 * The comparison written as a report folder: what it is of (the recordings, their bases, the region, the chain, the
 * memos) is taken at the click, the figure's files as their exports come. The folder itself is compareReport.ts's.
 */
import { eventsKey, excludedList } from '../../../shared/recipe/eventExclusion';
import { activeSlotReferenced } from '../../../shared/recipe/recipeSteps';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { ComparisonState } from '../../state/comparison';
import type { ReportRow } from '../common/reportRow';
import { reportFiles, type ReportFile, type ReportInput, type ReportStrings } from './compareReport';
import type { TrackStageDeps } from './trackStageMode';

export interface ComparisonReportDeps {
    strings: ReportStrings & { stepRecipeName: string };
    comparison: Pick<ComparisonState, 'slots'>;
    /** The table's words of the recordings, and its Recipe. */
    entry: {
        compareData(): { recipe?: RecipeDocument | null };
        conditionColumns(): readonly string[];
        selection(): ReportInput['selection'];
        reportRow(path: string, byGroup?: boolean, against?: string | null): ReportRow;
    };
    /** The Recipe the comparison runs. */
    runRecipe(): RecipeDocument | undefined;
    offsets(slots: readonly (string | null)[], groupBase: boolean): Array<{ path: string; seconds: number }>;
    save(folder: string, files: ReportFile[]): void;
}

export function createComparisonReport(deps: ComparisonReportDeps): TrackStageDeps['report'] {
    const { strings } = deps;
    return (region, shown) => {
        const data = deps.entry.compareData();
        // What the comparison is of (its recordings, bases, region, chain, memos), taken now, at the click: every
        // row read here, none when the figure's exports come (the slots or the chain may be others by then).
        // The slots as their rows (#1027): two channels of one file are two compared rows, as they are two lines.
        const slots = [...deps.comparison.slots()];
        // (Words of the table, a few: the recording's name, memo, channel and base.)
        const rows = slots.filter((path): path is string => !!path).map(path => ({ path, row: deps.entry.reportRow(path, shown.groupBase, shown.compared) }));
        const words = {
            slots, region, recipe: deps.runRecipe() ?? data.recipe ?? null, recipeName: strings.stepRecipeName, now: new Date(),
            columns: [...deps.entry.conditionColumns()], row: (path: string) => rows.find(item => item.path === path)?.row ?? deps.entry.reportRow(path, shown.groupBase, shown.compared), selection: deps.entry.selection(),
            slotReference: activeSlotReferenced(data.recipe), stage: shown.stage, excluded: excludedList(data.recipe).filter(item => shown.eventsOut.has(eventsKey(item.trigger, item.path, item.channel, item.part))),
            offsets: deps.offsets(slots, shown.groupBase), result: shown.result,
        };
        // The figure on show as the figure service wrote it. No number is made here.
        return figure => {
            const { folder, files } = reportFiles({ ...words, figure }, strings);
            deps.save(folder, files);
        };
    };
}
