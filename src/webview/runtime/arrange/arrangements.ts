/**
 * The stops of the switch at the top are states the screens already have: the folder table maximized (the trend view, the
 * distribution alone, the table or its tiles in it), and the track view with its tracks or its comparison. This reads
 * which one is on screen, says why one cannot be gone to, and goes to it; it keeps none itself.
 */
import type { ComparisonState } from '../../state/comparison';
import type { UiStrings } from '../../../shared/i18n/strings';
import { slotFiles } from '../common/entrySlots';
import type { TrackId } from '../common/types';
import { timeInName, type SheetRow } from './arrangeLayout';
import type { ArrangeStop } from './arrangeSwitch';

/** A row of the folder table, one for each recording it lists (or a channel of it). */
type ListedRow = Pick<SheetRow, 'key' | 'channel' | 'name' | 'value' | 'group' | 'line' | 'slot'> & { filePath: string };
/** One of the folder table's other views, shown in its place. */
interface TableView {
    isOpen(): boolean;
    setOpen(open: boolean): void;
}

export interface ArrangementsDeps {
    strings: UiStrings;
    comparison: Pick<ComparisonState, 'slots'>;
    tracks: {
        readonly displayOrder: readonly TrackId[];
        isPassing(id: TrackId): boolean;
        require(id: TrackId): { readonly result: { filePath: string; error?: string }; readonly runtime: { hidden: boolean } };
    };
    isTrack(filePath: string): boolean;
    entry: {
        isOpen(): boolean;
        isListed(): boolean;
        distributionOnly(): boolean;
        distributionRefusal(): string | null;
        setDistributionOnly(on: boolean): void;
        setMaximized(on: boolean): void;
        /** Opens the comparison on the slots; false: they hold nothing to compare. */
        openCompare(): boolean;
        tileRows(): { tiles: readonly ListedRow[] };
    };
    /** Undefined where the page has none (the Web version keeps no summary table). */
    trend: TableView | undefined;
    /** `covered`: another arrangement is drawn over the tiles, which stay as they are. */
    tiles: (TableView & { covered(): void }) | undefined;
    /** The track view shows the comparison. */
    comparing(): boolean;
    /** To the comparison as the toolbar's button goes, and back to the tracks. */
    openComparison(): void;
    showTracks(): void;
    /** Where Esc goes back to from the comparison. */
    openedFrom(from: 'tracks' | 'table'): void;
    /** One of the folder's arrangements was gone to: the tiles left before do not come back by themselves. */
    forgetTilesLeft(): void;
}

export interface Arrangements {
    /** The arrangement on screen. */
    now(this: void): ArrangeStop;
    /** Why a stop cannot be gone to; null: it can. */
    refused(this: void, stop: ArrangeStop): string | null;
    goTo(this: void, stop: ArrangeStop): void;
    /** The recordings as the arrangements place them: the table's, in its order, then the tracks it does not list. */
    rows(this: void): SheetRow[];
}

const baseName = (filePath: string): string => filePath.replace(/^.*[\\/]/u, '');
/** A value cell as a number (written with a true minus sign); null: it is none. */
function numberOf(value: string): number | null {
    const read = value === '' ? NaN : Number(value.replace('\u2212', '-'));
    return Number.isFinite(read) ? read : null;
}

export function createArrangements(deps: ArrangementsDeps): Arrangements {
    const { strings, comparison, tracks, entry, trend, tiles } = deps;
    const shownFiles = (): string[] => [...new Set(tracks.displayOrder.map(id => tracks.require(id)).filter(record => !record.runtime.hidden && !record.result.error).map(record => record.result.filePath))];
    return {
        now() {
            if (!entry.isOpen()) return deps.comparing() ? 'compare' : 'tracks';
            if (trend?.isOpen()) return 'trend';
            if (entry.distributionOnly()) return 'distribution';
            return tiles?.isOpen() ? 'tiles' : 'table';
        },
        refused(stop) {
            if (stop === 'tracks') return null;
            if (stop === 'compare') return tracks.displayOrder.some(id => !tracks.isPassing(id) && !tracks.require(id).runtime.hidden && !tracks.require(id).result.error) || comparison.slots().slice(1).some(Boolean) ? null : strings.arrangeNothingToCompare;
            if (!entry.isListed()) return strings.arrangeNeedsFolder;
            if (stop === 'distribution') return entry.distributionRefusal();
            return null;
        },
        goTo(stop) {
            if (trend && trend.isOpen() !== (stop === 'trend')) {
                if (stop === 'trend') tiles?.covered();
                trend.setOpen(stop === 'trend');
            }
            const inFolder = stop !== 'tracks' && stop !== 'compare';
            if (inFolder) deps.forgetTilesLeft();
            if (stop === 'table' || stop === 'tiles') tiles?.setOpen(stop === 'tiles');
            if (stop === 'distribution') tiles?.covered();
            entry.setDistributionOnly(stop === 'distribution');
            if (inFolder) { entry.setMaximized(true); return; }
            // From the maximized table the comparison opens on the slots, as its own Enter does; otherwise as the toolbar does.
            // (From the tracks too where a role's recording is no track yet, as after a folder's roles came back: it becomes one.)
            const overTable = entry.isOpen();
            if (stop === 'compare' && (overTable || slotFiles(comparison.slots()).some(path => path && !deps.isTrack(path))) && entry.openCompare()) {
                if (!overTable) { entry.setMaximized(false); deps.openedFrom('tracks'); }
                return;
            }
            entry.setMaximized(false);
            if (stop === 'compare') {
                if (!deps.comparing()) deps.openComparison();
                // Gone to from the folder's arrangements with no role chosen yet: Esc goes back there all the same.
                if (overTable) deps.openedFrom('table');
            }
            else if (deps.comparing()) deps.showTracks();
        },
        rows() {
            const files = shownFiles(), trackAt = new Map(files.map((filePath, index) => [filePath, index] as const));
            const rows: SheetRow[] = (entry.isListed() ? entry.tileRows().tiles : []).map((row, tile) => ({
                file: row.filePath, key: row.key, channel: row.channel, name: row.name, value: row.value, number: numberOf(row.value), group: row.group, line: row.line, tile,
                at: timeInName(baseName(row.filePath)), slot: row.slot, track: trackAt.get(row.filePath) ?? null,
            }));
            const has = new Set(rows.map(row => row.file)), slots = slotFiles(comparison.slots());
            files.forEach((file, track) => {
                if (!has.has(file)) rows.push({ file, key: file, channel: 0, name: baseName(file), value: '', number: null, group: '', line: null, tile: null, at: timeInName(baseName(file)), slot: slots.indexOf(file), track });
            });
            return rows;
        },
    };
}
