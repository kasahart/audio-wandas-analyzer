/** Why a recording could not be read, in the app's words where the host's text is one it knows. */
import type { UiStrings } from '../../../shared/i18n/strings';

export type FaultStrings = Pick<UiStrings, 'faultHeader' | 'faultEmpty' | 'faultGone' | 'faultPermission' | 'faultChanged'>;

/** Texts of audioHeader.ts, of the file system (Node's and Python's) and of summary_index.py. */
const KNOWN: ReadonlyArray<[RegExp, keyof FaultStrings]> = [
    [/^an empty file$/u, 'faultEmpty'],
    [/^(?:a cut fmt chunk|no fmt chunk|no STREAMINFO block|not a [A-Z]+ header|\d+ channels in the header)$/u, 'faultHeader'],
    [/\bENOENT\b|No such file or directory/u, 'faultGone'],
    [/\b(?:EACCES|EPERM)\b|Permission denied/u, 'faultPermission'],
    [/^the file changed while it was read$/u, 'faultChanged'],
];

/** `reason` as the host said it where it is no text the app knows. */
export function faultText(reason: string, strings: FaultStrings): string {
    const known = KNOWN.find(([said]) => said.test(reason));
    return known ? strings[known[1]] : reason;
}
