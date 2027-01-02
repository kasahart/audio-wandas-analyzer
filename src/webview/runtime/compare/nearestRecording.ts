/**
 * Finds the recording nearest to a median that is the base, to be heard in its place (docs/display-rules.md R1): of the
 * recordings the median is taken from, the one whose averaged spectrum differs least from the median's. The spectra are
 * the backend's, of every sample of each whole recording ('compare-scan' of the app's own averaged spectrum, whatever
 * step is on show); which is nearest is the figure service's answer ('figure-nearest'). Nothing is computed of them here.
 */
import type { CompareScanMessage } from '../../../shared/analysis/entryScan';
import { isCondition } from '../../../shared/dataset/conditions';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import type { UiStrings } from '../../../shared/i18n/strings';
import type { FigureKey } from '../../../shared/protocol/generated/backendProtocolSchema';
import { withChannel } from '../../../shared/recipe/channelSelection';
import { RECIPE_PRESETS } from '../../../shared/recipe/recipePresets';
import { answersLetGo, figureKey } from '../../answers/figureKeys';
import type { FigureAnswers } from '../../answers/figureRequests';
import { answerKey, createAnswerStore } from '../common/answerStore';
import type { Nearest } from '../common/nearest';
import { LARGE_BASE, LARGE_BASE_S } from '../common/unaskedLimit';
import { createStageSource, type StageSpec } from './stageSource';

export interface NearestRecordingDeps {
    strings: Pick<UiStrings, 'nearestUnread' | 'nearestApart' | 'nearestFailed' | 'hintNearestReading' | 'nearestAsked'>;
    post(message: CompareScanMessage): void;
    figures: Pick<FigureAnswers, 'figure'>;
    /** What a file's spectrum depends on beyond the Recipe: its version and its calibration. */
    basis(filePath: string): string;
    /** The recordings the median is taken from, as lines, for this compared one (null: none is), and the channel each is read as. */
    members(compared: string | null, byGroup: boolean): readonly string[];
    /** Whether a median is the base now, for this compared one. */
    isBase(byGroup: boolean): boolean;
    channel(this: void, line: string, compared: string | null, byGroup: boolean): number | null;
    /** How much audio these lines are (s). */
    seconds(lines: readonly string[]): number;
    name(filePath: string): string;
    /** The recording is heard as any other outside the tracks' rows; `at`: on from that second of the shared time. */
    play(filePath: string, at: number | null): void;
    say(text: string): void;
    /** An answer came: what shows the name is drawn again. */
    changed(): void;
}

const preset = RECIPE_PRESETS.find(item => item.id === 'spectrum');
if (!preset) throw new Error('no averaged spectrum among the presets');
const SPECTRUM = preset.recipe;

/** The file nearest, or that the recordings are none of them on one scale with the compared one. */
type Found = { file: string } | { file: null };

/** Where the median that is the base is shown, with what is heard for it: the bar at the bottom, and Compare's legend. */
export type Place = 'bar' | 'compare';

export type NearestRecording = ReturnType<typeof createNearestRecording>;

export function createNearestRecording(deps: NearestRecordingDeps) {
    const { strings } = deps;
    // (Nothing is said of one recording's answer: what is shown changes once all are in.)
    let taking = false;
    const source = createStageSource('nearest', message => deps.post(message), () => { if (!taking) deps.changed(); }, filePath => deps.basis(filePath));
    const figure = deps.figures.figure();
    const answers = createAnswerStore<Found>({ capacity: 24, retried: () => deps.changed() });
    /** The groups of more recordings than are read unasked that the user asked for. */
    const asked = new Set<string>();
    /** The answers asked once more, after the backend had let go what they are made of: a second time they stay failed. */
    const again = new Set<string>();

    /** What each place shows for the median that is the base, while it shows one. */
    const standing: Record<Place, { file: string; byGroup: boolean; group: string; compared: string | null } | null> = { bar: null, compare: null };

    const specOf = (channel: number | null): StageSpec => ({ key: `nearest|${channel ?? '*'}`, message: { stage: String(SPECTRUM.output), recipe: channel === null ? SPECTRUM : withChannel(SPECTRUM, channel) } });
    const groupId = (members: readonly string[]): string => JSON.stringify(members);

    /** The nearest to the median of `members`, compared with `compared`. */
    function find(compared: string | null, members: readonly string[], byGroup: boolean): Nearest {
        const against = compared !== null && !isCondition(compared) ? compared : null;
        // (A median's recordings are all read as one channel: asked for once, as each asking goes through the whole table.)
        const ofBase = members.find(line => line !== against), shared = compared === null || ofBase === undefined ? null : deps.channel(ofBase, compared, byGroup);
        const own = against === null ? null : deps.channel(against, compared, byGroup);
        const channelOf = (line: string): number | null => (line === against ? own : shared);
        const files = new Map<string, string>(), keys: FigureKey[] = [];
        const base = new Set<string>();
        source.drawing();
        let waiting = false;
        const byChannel = new Map<number | null, string[]>();
        // (The compared one's spectrum says which recordings the median is of: those on its axis and its reference.)
        for (const line of [...members, ...(against === null ? [] : [against])]) {
            const channel = channelOf(line), paths = byChannel.get(channel);
            if (paths) paths.push(fileOfKey(line)); else byChannel.set(channel, [fileOfKey(line)]);
        }
        for (const [channel, paths] of byChannel) {
            const spec = specOf(channel), lacking = paths.some(path => ['missing', 'pending'].includes(source.answer(spec, path).state));
            // (One asking at a time: the next channel's is asked for once this one's are in.)
            if (lacking) { waiting = true; source.ensure(spec, paths); break; }
        }
        if (waiting) return { state: 'reading' };
        const keyOf = (line: string): string => {
            const file = fileOfKey(line), spec = specOf(channelOf(line)), found = source.answer(spec, file), data = found.state === 'ready' ? found.value.data : undefined;
            const key = data ?? `${spec.key}|${file}`;
            if (!files.has(key)) { files.set(key, file); keys.push(figureKey(key, data === undefined ? 'failed' : 'ready', data ?? '')); }
            return key;
        };
        for (const line of members) base.add(keyOf(line));
        if (!keys.some(entry => entry.state === 'usable')) return { state: 'none', why: strings.nearestUnread };
        const lines = [...(against === null ? [] : [{ id: 'compared', of: { key: keyOf(against) }, role: 'compare1' }]), { id: 'median', of: { median: [...base] }, role: 'base' }];
        const key = answerKey({ ask: ['nearest', lines, keys.map(entry => [entry.key, entry.state])], version: { by: 'request' } });
        if (answers.ask(key)) {
            figure.nearest({ spec: { lanes: [{ id: 'spectrum', kind: 'lines', lines }], keys } }, reply => {
                const gone = reply ? answersLetGo(reply.members.shown.excluded, keys) : [];
                if (!reply) answers.fail(key);
                else if (gone.length && !again.has(key.id)) { again.add(key.id); source.forgetData(gone); answers.forget(key); }
                else answers.ready(key, { file: reply.nearest ? files.get(reply.nearest.key) ?? null : null });
                deps.changed();
            }, () => answers.forget(key));
        }
        const found = answers.value(key);
        if (found) return found.file === null ? { state: 'none', why: strings.nearestApart } : { state: 'ready', file: found.file, name: deps.name(found.file) };
        return answers.state(key) === 'failed' ? { state: 'none', why: strings.nearestFailed } : { state: 'reading' };
    }

    function look(compared: string | null, byGroup = false, allowed = false): Nearest {
        const members = deps.members(compared, byGroup);
        if (!members.length) return { state: 'none', why: strings.nearestUnread };
        if (allowed) asked.add(groupId(members));
        else if (!asked.has(groupId(members)) && (members.length > LARGE_BASE || deps.seconds(members) > LARGE_BASE_S)) return { state: 'held', count: members.length };
        return find(compared, members, byGroup);
    }
    /** What is heard for the median `place` shows as the base, of this compared line (null: nothing is compared). `allowed`: its recordings are read already, or were asked for. */
    function now(place: Place, compared: string | null, byGroup = false, allowed = false): Nearest {
        const near = look(compared, byGroup, allowed);
        standing[place] = near.state === 'ready' ? { file: near.file, byGroup, compared, group: groupId(deps.members(compared, byGroup)) } : null;
        return near;
    }
    return {
        now,
        /** `place` shows no median that is the base (any more). */
        none(place: Place): undefined { standing[place] = null; },
        /** Whether this recording is the one heard for a median that is the base now: what a place showed last is not, once the base is another (the place may be drawn later, or not be on show). */
        stands: (filePath: string): boolean => Object.values(standing).some(of => of?.file === filePath && deps.isBase(of.byGroup) && groupId(deps.members(of.compared, of.byGroup)) === of.group),
        /** ▶ of the median pressed: the nearest plays (or stops, where it is the one that sounds). What is the base and what is compared stay. */
        press(this: void, place: Place, compared: string | null, byGroup = false, allowed = false, at: number | null = null): void {
            const near = now(place, compared, byGroup, allowed);
            if (near.state === 'ready') deps.play(near.file, at);
            else if (near.state === 'none') deps.say(near.why);
            else if (near.state === 'reading') deps.say(strings.hintNearestReading);
            else { asked.add(groupId(deps.members(compared, byGroup))); deps.say(strings.nearestAsked.replace('{n}', String(near.count))); deps.changed(); }
        },
        handle(message: { type: string }): boolean {
            taking = message.type === 'compare-scan-result';
            try { return source.handle(message); } finally { taking = false; }
        },
    };
}
