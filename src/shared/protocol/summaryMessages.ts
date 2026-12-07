/**
 * The summary table of a folder's recordings (python-backend/services/summary_index.py), between the webview's
 * trend view and the extension (summaryHost.ts). The webview names no place on the disk: the extension knows the
 * folder the panel lists, where its table is kept and each recording's calibration. The one thing the webview may
 * name is which of the listed recordings a trend is of (`only`: the folder table's filters); a path the panel does
 * not list is ignored. One request names a step; the reply carries what the backend returned for it.
 */
import type { SummaryPlanResult, SummaryStatusResult, SummaryTrendResult } from './generated/backendProtocolSchema';

export type SummaryOp = 'plan' | 'start' | 'status' | 'stop' | 'trend';

export interface SummaryRequestMessage {
    type: 'summary';
    requestId: string;
    op: SummaryOp;
    /** `trend` only: the listed recordings to draw (paths as the panel lists them); absent, every listed one. */
    only?: string[];
}

/** What each step returns (the reply's `value`). */
export interface SummaryValues {
    /** How many recordings an update would read, and about how long one takes: shown before it starts. */
    plan: SummaryPlanResult;
    start: SummaryStatusResult;
    /** The update running (or the last one); no `build` when none was started in this panel. */
    status: { build?: SummaryStatusResult };
    stop: { build?: SummaryStatusResult };
    /** The table as lines over the recordings' times, kept for the figure service by key. */
    trend: SummaryTrendResult;
}

/** A step's reply: its value, or why it failed, worded for the person. */
export type SummaryResultMessage =
    | { type: 'summary-result'; requestId: string; value: SummaryValues[SummaryOp] }
    | { type: 'summary-result'; requestId: string; error: string };

const OPS: readonly SummaryOp[] = ['plan', 'start', 'status', 'stop', 'trend'];

export function isSummaryRequestMessage(value: unknown): value is SummaryRequestMessage {
    if (!value || typeof value !== 'object') return false;
    const message = value as Record<string, unknown>;
    const only = message['only'];
    return message['type'] === 'summary' && typeof message['requestId'] === 'string' && OPS.includes(message['op'] as SummaryOp)
        && (only === undefined || (message['op'] === 'trend' && Array.isArray(only) && only.every(item => typeof item === 'string')));
}
