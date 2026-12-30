import { lineKey, type LineKey } from '../../shared/dataset/datasetTable';

/** Lines of the table written out as text, as what a slot or a choice takes. */
export const lineKeys = (...keys: ReadonlyArray<string | null>): (LineKey | null)[] => keys.map(key => (key === null ? null : lineKey(key)));
