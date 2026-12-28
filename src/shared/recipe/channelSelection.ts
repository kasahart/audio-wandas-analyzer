/**
 * One channel of a recording, as wandas says it: a `get_channel` step at the head of the chain. A slot that
 * holds a channel row (file#ch2) is compared as that channel: its pictures are scanned with this Recipe, the
 * Recipe exported with the report has the step, and its numbers are that channel's of the per-channel results.
 */
import type { RecipeDocument } from './recipeSelection';
import { NEEDS_TWO_CHANNELS, PAIRED_ON_ADD, recipeNodes, TIME_SLICE } from './recipeSteps';

export const GET_CHANNEL = 'wandas.frame.get_channel';
export const CHANNEL_NODE = 'node-channel';
const CONCAT = 'wandas.channel.concat_frame';

interface Node { id: string; operation: string; version?: number; inputs: string[]; params?: unknown }

/**
 * The Recipe with `get_channel(ch − 1)` on its frame input; `ch` counts from 1. Another selection there is replaced.
 * `paired`: its cross-channel steps compare the recording with another (the base slot's), so one channel goes on.
 */
export function withChannel(recipe: RecipeDocument, ch: number, paired = false): RecipeDocument {
    const copy = JSON.parse(JSON.stringify(recipe)) as RecipeDocument & { inputs: Array<{ id: string; kind?: string }>; nodes: Node[]; output: string };
    // A chain that compares two channels of the recording names its own (select_pair), or subtracts one from the
    // others (channel_difference): one channel alone has no pair, and its difference is all zeros.
    if (!paired && copy.nodes.some(node => NEEDS_TWO_CHANNELS.has(node.operation))) return recipe;
    const input = copy.inputs.find(item => item.kind === 'frame')?.id ?? copy.inputs[0]?.id;
    if (!input) return recipe;
    copy.nodes = copy.nodes.filter(node => node.id !== CHANNEL_NODE);
    copy.nodes.forEach(node => { node.inputs = node.inputs.map(item => (item === CHANNEL_NODE ? input : item)); });
    copy.nodes.forEach(node => { node.inputs = node.inputs.map(item => (item === input ? CHANNEL_NODE : item)); });
    copy.nodes.unshift({ id: CHANNEL_NODE, operation: GET_CHANNEL, version: 1, inputs: [input], params: { $type: 'map', entries: [['channel_idx', ch - 1]] } });
    if (copy.output === input) copy.output = CHANNEL_NODE;
    return copy;
}

/** The channel a Recipe selects at its head (from 1), or null. */
export function channelOfRecipe(recipe: RecipeDocument): number | null {
    const node = recipeNodes(recipe).find(item => item.id === CHANNEL_NODE && item.operation === GET_CHANNEL);
    const entries = (node?.params as { entries?: Array<[string, unknown]> } | undefined)?.entries ?? [];
    const index = entries.find(([key]) => key === 'channel_idx')?.[1];
    return typeof index === 'number' ? index + 1 : null;
}

export const BASE_INPUT = 'input-base';

interface Doc { inputs: Array<{ id: string; name?: string; kind?: string }>; nodes: Node[]; output: string }

/**
 * The Recipe with its cross-channel step `stepId` measured against a second recording, as wandas runs it: a
 * `base` input goes through the same steps up to it, one channel of each is taken, `concat_frame` makes the
 * pair (the base first), and `select_pair(1, 0)` keeps the recording over the base (not after a CSD, whose
 * auto-spectra the cross-spectral steps after it need). As the scans do (scan_service.py's `reference`), so the
 * report's Recipe replays its pictures. `base.channel` (from 1) is the base slot's row: the channel the base side
 * selects where the Recipe selects one (withChannel's); none, the base recording's first. `base.endS`: where the
 * base's own time slice ends at the latest (its length less the end guard), as the scan slices it.
 */
export function withBaseInput(recipe: RecipeDocument, stepId: string, base: { channel?: number | null; endS?: number } = {}): RecipeDocument {
    const baseChannel = base.channel;
    const copy = JSON.parse(JSON.stringify(recipe)) as RecipeDocument & Doc;
    const step = copy.nodes.find(node => node.id === stepId);
    const input = copy.inputs.find(item => item.kind === 'frame')?.id ?? copy.inputs[0]?.id;
    if (!step || !input || copy.inputs.some(item => item.id === BASE_INPUT)) return recipe;
    // The steps before it, from the input: run again on the base.
    const before: Node[] = [];
    for (let id = step.inputs[0]; id !== input;) {
        const node = copy.nodes.find(item => item.id === id);
        if (!node) return recipe;
        before.unshift(node);
        id = node.inputs[0];
    }
    // The compared row's channel selection is the base row's on the base side.
    const own = before.find(node => node.id === CHANNEL_NODE);
    // A compared recording without a channel selection (one channel) still takes the base row's channel of the base.
    const ownPick = !own && baseChannel ? `${CHANNEL_NODE}-base` : null;
    const renamed = (id: string): string => (id === input ? ownPick ?? BASE_INPUT : id === CHANNEL_NODE && own && !baseChannel ? renamed(own.inputs[0]) : `${id}-base`);
    const cloned = before.filter(node => node !== own || baseChannel).map(node => ({ ...JSON.parse(JSON.stringify(node)) as Node, id: renamed(node.id), inputs: node.inputs.map(renamed) }));
    const picked = cloned.find(node => node.id === `${CHANNEL_NODE}-base`);
    if (picked && baseChannel) picked.params = { $type: 'map', entries: [['channel_idx', baseChannel - 1]] };
    const baseEnd = base.endS;
    if (baseEnd !== undefined) for (const node of cloned.filter(item => item.operation === TIME_SLICE)) {
        const entries = (node.params as { entries?: Array<[string, unknown]> } | undefined)?.entries ?? [];
        const end = entries.find(([name]) => name === 'end')?.[1];
        const shortened = Math.min(typeof end === 'number' ? end : Infinity, baseEnd);
        // wandas reads a map's keys in sorted order only.
        const sorted: Array<[string, unknown]> = [...entries.filter(([name]) => name !== 'end'), ['end', Math.round(shortened * 1e6) / 1e6]];
        node.params = { $type: 'map', entries: sorted.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) };
    }
    const pick = (id: string, from: string): Node => ({ id, operation: GET_CHANNEL, version: 1, inputs: [from], params: { $type: 'map', entries: [['channel_idx', 0]] } });
    const added: Node[] = [
        ...(ownPick && baseChannel ? [{ id: ownPick, operation: GET_CHANNEL, version: 1, inputs: [BASE_INPUT], params: { $type: 'map', entries: [['channel_idx', baseChannel - 1]] } } as Node] : []),
        ...cloned,
        pick(`${stepId}-base-channel`, renamed(step.inputs[0])),
        pick(`${stepId}-channel`, step.inputs[0]),
        { id: `${stepId}-concat`, operation: CONCAT, version: 1, inputs: [`${stepId}-base-channel`, `${stepId}-channel`],
            params: { $type: 'map', entries: [['align', 'truncate'], ['label_prefix', 'compare'], ['suffix_on_dup', '_compare']] } },
    ];
    const pair: Node | null = PAIRED_ON_ADD.has(step.operation) ? { id: `${stepId}-pair`, operation: 'wandas.frame.select_pair', version: 1, inputs: [stepId], params: { $type: 'map', entries: [['input', 0], ['output', 1]] } } : null;
    if (pair) copy.nodes.forEach(node => { node.inputs = node.inputs.map(item => (item === stepId ? pair.id : item)); });
    step.inputs = [`${stepId}-concat`, ...step.inputs.slice(1)];
    const at = copy.nodes.indexOf(step);
    copy.nodes.splice(at, 1, ...added, step, ...(pair ? [pair] : []));
    if (pair && copy.output === stepId) copy.output = pair.id;
    copy.inputs.push({ id: BASE_INPUT, name: 'base', kind: 'frame' });
    return copy;
}

/**
 * The chain that withBaseInput wrote `recipe` from, and its step on the base slot; undefined for any other Recipe.
 * One chain runs on every recording, so a file whose two sides take different channels is none either: the channels
 * were the slots' rows, which a Recipe opened again does not bring back. A side with no channel step takes the first.
 */
export function withoutBaseInput(recipe: RecipeDocument): { recipe: RecipeDocument; stepId: string } | undefined {
    const file = recipe as RecipeDocument & Doc;
    const concat = file.nodes.find(node => node.operation === CONCAT);
    const step = concat && file.nodes.find(node => node.inputs[0] === concat.id);
    const pick = concat && file.nodes.find(node => node.id === concat.inputs[1]);
    if (!step || !pick || !file.inputs.some(item => item.id === BASE_INPUT)) return undefined;
    const pair = file.nodes.find(node => node.id === `${step.id}-pair`)?.id;
    const own = (id: string): string => (id === pair ? step.id : id === concat.id ? pick.inputs[0] : id);
    // Not in the chain: the base's side, from its pick back to its input, and the nodes that make the pair.
    const dropped = new Set([concat.id, pick.id, ...(pair ? [pair] : [])]);
    for (let at: string | undefined = concat.inputs[0]; at && !dropped.has(at);) {
        dropped.add(at);
        at = file.nodes.find(node => node.id === at)?.inputs[0];
    }
    const chain = {
        ...file, inputs: file.inputs.filter(item => item.id !== BASE_INPUT), output: own(file.output),
        nodes: file.nodes.filter(node => !dropped.has(node.id)).map(node => ({ ...node, inputs: node.inputs.map(own) })),
    } as RecipeDocument & Doc;
    // It is that chain when writing it again gives the same file.
    const channel = channelOfRecipe(chain) ?? 1;
    const same = (base: number | null): boolean => graph(withBaseInput(chain, step.id, { channel: base })) === graph(file);
    return same(channel) || (channel === 1 && same(null)) ? { recipe: chain, stepId: step.id } : undefined;
}

/** A Recipe's nodes and output, to compare: their order in the file says nothing. */
function graph(recipe: RecipeDocument): string {
    const { nodes, output } = recipe as RecipeDocument & Doc;
    return JSON.stringify([output, nodes.map(node => JSON.stringify([node.id, node.operation, node.version, node.inputs, node.params])).sort()]);
}
