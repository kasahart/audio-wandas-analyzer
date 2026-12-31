/**
 * The curve of a filter step (its gain in dB at the frequencies drawn), as the backend answers it from wandas' own
 * filter ('request-filter-response'). A handle dragged asks for a curve at every move: one ask is on its way at a time,
 * and the newest one goes next.
 */
import type { FilterCurveOf, FilterResponseRequest } from '../../../shared/utils/audioTarget';
import { pageRequestId } from '../../answers/requestIds';
import { answerKey, createAnswerStore, UNANSWERED_RETRY_MS, type AnswerKey } from './answerStore';

export interface FilterResponses {
    /** The gain (dB) at each frequency; undefined while it is not in (it is asked for), null where there is none. */
    readonly gains: (of: FilterCurveOf, frequencies: readonly number[]) => readonly number[] | null | undefined;
    /** Takes the host's answers to these asks; false for anything else. */
    handle(message: { type: string; requestId?: string }): boolean;
}

const PREFIX = 'filter-curve';

export function createFilterResponses(post: (message: FilterResponseRequest) => void, changed: () => void, now: () => number = () => Date.now()): FilterResponses {
    const curves = createAnswerStore<readonly number[]>({ capacity: 32, now });
    type Ask = { key: AnswerKey; of: FilterCurveOf; frequencies: readonly number[] };
    let flying: { requestId: string; key: AnswerKey; since: number } | null = null;
    let next: Ask | null = null;
    const send = (): void => {
        if (!next || (flying && now() - flying.since < UNANSWERED_RETRY_MS)) return;
        const { key, of, frequencies } = next;
        next = null;
        // (One never answered is let go, so that it can be asked for again.)
        if (flying) curves.forget(flying.key);
        if (!curves.ask(key)) return;
        flying = { requestId: pageRequestId(PREFIX), key, since: now() };
        post({ type: 'request-filter-response', requestId: flying.requestId, ...of, frequencies: [...frequencies] });
    };
    return {
        gains(of, frequencies) {
            const key = answerKey({ ask: ['filter-response', of, frequencies], version: { by: 'request' } });
            const state = curves.state(key);
            if (state === 'ready') return curves.value(key);
            if (state === 'failed') return null;
            next = state === 'pending' && flying?.key.id === key.id && now() - flying.since < UNANSWERED_RETRY_MS ? null : { key, of, frequencies };
            send();
            return undefined;
        },
        handle(message) {
            if (!message.requestId?.startsWith(`${PREFIX}-`)) return false;
            if (message.requestId !== flying?.requestId) return true;
            const { gainDb } = message as { gainDb?: readonly number[] };
            if (message.type === 'filter-response-result' && gainDb) curves.ready(flying.key, gainDb);
            else curves.fail(flying.key);
            flying = null;
            send();
            changed();
            return true;
        },
    };
}
