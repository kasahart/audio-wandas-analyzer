/**
 * What the table lists and compares when something else than the table's own controls says it: a sample set just opened
 * (common/sampleOpening.ts), a finding gone to (findings/pageFindings.ts). The parts are the controls' own.
 */
import { conditionKey } from '../../../shared/dataset/conditions';
import type { GroupId, LineKey } from '../../../shared/dataset/datasetTable';
import type { slotsOfFolder } from '../common/entrySlots';
import { emptySlots, type ComparisonState, type Slots } from '../../state/comparison';

export interface EntryOpenedDeps {
    comparison: Pick<ComparisonState, 'setGroupBase' | 'setBaseGroup' | 'slots' | 'setSlots'>;
    slotsFrom: ReturnType<typeof slotsOfFolder>;
    saveSlots(this: void, slots: Slots): void;
    /** The table's choices as a folder opens on them, grouped by `group`: by hand, so that its groups are listed closed. */
    listAnew(this: void, group?: GroupId): void;
    setSlots(this: void, slots: Slots, follow?: boolean): void;
    rowKey(this: void, filePath: string, channel?: number | null): LineKey | null;
    /** The comparison on the chain's first step of `operation`. */
    openOn(this: void, operation: string): void;
}

export interface EntryOpened {
    /** A sample set listed as `folder` just opened: slots of the recordings beside it do not come back, now or with the stored session. */
    slotsOnlyIn(folder: string): void;
    /** Lists every recording by name, with `basePath` as the base and nothing compared. */
    openPictures(basePath: string): void;
    /** Puts `basePath` in slot 0 and `comparedPath` in slot 1, the others emptied, and opens the comparison on the chain's first
     * step of `operation` (none: on the step it opens on by itself). `channel` (from 1): of a recording with several, that one. */
    compareOn(basePath: string, comparedPath: string, operation: string, channel?: number | null): void;
    /** Lists the groups the beginnings of the names make, with the group `base` as the base and the groups `compared` compared, and opens the comparison as compareOn does. */
    compareGroups(base: string, compared: readonly string[], operation: string): void;
}

export function createEntryOpened({ comparison, slotsFrom, saveSlots, listAnew, setSlots, rowKey, openOn }: EntryOpenedDeps): EntryOpened {
    return {
        slotsOnlyIn(folder) {
            slotsFrom.folder = folder;
            const back = slotsFrom.back(comparison.slots());
            comparison.setSlots(back);
            saveSlots(back);
        },
        openPictures(basePath) { listAnew(); setSlots([rowKey(basePath), null, null, null]); },
        compareOn(basePath, comparedPath, operation, channel) {
            setSlots([rowKey(basePath, channel), rowKey(comparedPath, channel), null, null], false);
            openOn(operation);
        },
        compareGroups(base, compared, operation) {
            listAnew('prefix');
            comparison.setGroupBase(false);
            comparison.setBaseGroup(base);
            setSlots(emptySlots().map((none, slot) => (slot && slot <= compared.length ? conditionKey('prefix', compared[slot - 1]) : none)), false);
            openOn(operation);
        },
    };
}
