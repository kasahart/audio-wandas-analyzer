/**
 * The recording a ▶ that names none plays (the bar's Play, and Space): the one heard last, or chosen since, in every
 * arrangement alike (docs/display-rules/R01.md). A stop changes nothing of it: Play then goes on with the same one.
 */
export interface AtHand {
    /** A recording was chosen: a row, a tile or a track pressed, the other one compared. */
    chose(this: void, filePath: string): void;
    /** It; null: none was heard or chosen yet, or it was a track that has been taken off. */
    file(this: void): string | null;
}

export function createAtHand(deps: {
    /** The recording that sounds, or whose sound is being made. */
    sounding(): string | null;
    isTrack(filePath: string): boolean;
    /** It can be heard here: a track on show, or a recording of the list. */
    playable(filePath: string): boolean;
}): AtHand {
    let hand: { file: string; track: boolean } | null = null, heard: string | null = null;
    return {
        chose(filePath) {
            // (What began to sound before the choice was heard before it.)
            heard = deps.sounding();
            // (A track as it is chosen: the press that takes it off chooses it first.)
            hand = { file: filePath, track: deps.isTrack(filePath) };
        },
        file() {
            const now = deps.sounding();
            if (now !== heard) {
                heard = now;
                if (now !== null) hand = { file: now, track: false };
            }
            if (!hand) return null;
            const track = deps.isTrack(hand.file);
            if (hand.track && !track) hand = null;
            else hand.track = track;
            return hand && deps.playable(hand.file) ? hand.file : null;
        },
    };
}
