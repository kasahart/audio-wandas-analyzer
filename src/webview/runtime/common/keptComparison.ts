/** A comparison kept under a name (#1479), as the folder's session holds it, and what the folder's table does with one. */
import type { DatasetFilter, GroupId, LineKey, ValueId } from '../../../shared/dataset/datasetTable';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { Region } from '../../state/comparison';
import type { HeardBand } from '../playback/bandAudio';

/** What a change of the whole comparison holds beside its steps and region (compare/keptComparisons.ts), and how it is put back. */
export interface BesideSteps {
    now(): unknown;
    /** What it answers is said with the undo. */
    put(target: unknown, here: unknown): string | void;
    /** The changes made outside the step bar (compare/comparedEdits.ts): one on its way is an edit now; whether the region was set before there were steps to keep it with (told once). */
    settle?(): void;
    missed?(): boolean;
    /** Whether the undo keys are the comparison's on the screen in front. */
    anywhere?(): boolean;
}

/** What the folder's table hands who goes back to a kept comparison. */
export interface KeptOfFolder {
    readonly kept: KeptComparisonList;
    /** Several changes drawn once. */
    batch<T>(fn: () => T): T;
    /** Which opening of a folder this is. */
    opened(): number;
    /** The rows left out of the list, and those left out in their place. */
    readonly leftOut: { now(): string[]; put(keys: readonly string[]): void };
}

/** What the table's groups are made by. */
export interface KeptTable { value: ValueId; group: GroupId; groupPicked: boolean; filters: DatasetFilter[] }

export interface ComparedPlace {
    slots: (LineKey | null)[];
    compared: number;
    /** The group that is the base; null: a recording is, and the group chosen beside it is not this comparison's. */
    base: { group: string | null; own: boolean } | null;
    groupBase: boolean;
    /** The sets the user made among them. */
    sets: Array<{ name: string; rows: string[] }>;
    /** Null: nothing compared depends on how the table is grouped and filtered. */
    table: KeptTable | null;
    /** The recordings each condition compared was of, by its key, and those of the base's group (''). */
    members: Array<[string, string[]]>;
}

/** `read`: set on a difference read between the recordings compared, it goes once others are (playback/listenBand.ts). */
export interface KeptBand extends HeardBand { readonly off?: boolean; readonly read?: boolean }

/** How the comparison is looked at: the page's part. */
export interface KeptView {
    region: Region | null;
    band: KeptBand | null;
    /** Where its recordings begin on the shared time (s), by file, those of 0 left out: the region is of that time. */
    offsets: Array<[string, number]>;
    recipe: RecipeDocument;
    stage: string | null;
}

export interface KeptComparison { name: string; place: ComparedPlace; view: KeptView }

/** Why a comparison cannot be gone back to: what of it is not here, by its name. */
export interface NotHere { name: string; why: 'gone' | 'excluded' }

export interface KeptComparisonList {
    list(): readonly KeptComparison[];
    /** Keeps what is compared now under that name, or that name with a number, which is returned. */
    add(name: string, view: KeptView): string;
    rename(item: KeptComparison, name: string): string;
    /** Removes it; what is returned puts it back in its place. */
    remove(item: KeptComparison): () => void;
    /** What is compared now; `whole`: with the table and the group chosen whether or not it depends on them, for going back over a change. */
    now(whole?: boolean): ComparedPlace;
    /** What of it is not here now, so that it cannot be gone back to as it was; a condition with some of its recordings left is here. */
    notHere(place: ComparedPlace): NotHere[];
    /**
     * What is compared is that again; the sets made anew for it are returned. A recording not listed any more leaves its
     * place empty: who goes back to a kept comparison asks notHere first.
     */
    put(place: ComparedPlace): string[];
    /** Sets made by `put` go again. */
    dissolve(keys: readonly string[]): void;
    /** How the recordings of its conditions and its base's group differ from when it was kept (`before`), now that it was put back (`place`). */
    changes(before: ComparedPlace, place: ComparedPlace): { gone: string[]; more: number };
    /** Whether two are of the same recordings against the same base; which of them is shown now is not asked. */
    same(one: ComparedPlace, other: ComparedPlace): boolean;
}
