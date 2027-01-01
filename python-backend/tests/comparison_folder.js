// A comparison's folder by the webview's own modules (dist/), for test_recompute.py: the Recipe each recording is
// analysed with, the figure's lines, and then the folder's files from the backend's answers.
const at = name => require(process.argv[2] + '/' + name);
const { withChannel } = at('shared/recipe/channelSelection.js');
const { withDroppedEvents } = at('shared/recipe/eventExclusion.js');
const { withSettledStart } = at('shared/recipe/settledStart.js');
const overlay = at('webview/charts/compareOverlay.js');
const { tableOf } = at('webview/figure/exportTable.js');
const { reportFiles, reportFigure } = at('webview/runtime/compare/compareReport.js');
const { linesRead } = at('webview/runtime/compare/compareManifest.js');
const { getStrings } = at('shared/i18n/strings.js');
const input = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const made = {
    recipes: () => input.lines.map(line => withDroppedEvents(withSettledStart(line.channel ? withChannel(input.recipe, line.channel, input.paired) : input.recipe), line.drops)),
    spec: () => overlay.compareOverlay(input.overlay),
    folder: () => {
        const { recipe, lines, spec, reply, peak, region, offsets, root, calibrations, slotReference } = input;
        const line = new Map(spec.lanes.flatMap(lane => lane.lines.map(item => [item.id, item])));
        const rowOf = key => lines.find(item => item.key === key)?.row;
        const names = { lines: new Map(reply.columns.map(item => [item.line, { name: item.line, key: item.key }])), axes: new Map(), across: new Map() };
        const table = tableOf(reply, reply.dataId, names, getStrings('en'));
        if (table.status !== 'rows') throw new Error(table.status);
        const used = id => table.used.get(id) ?? [];
        const withLines = { ...table, lines: table.columns.map(column => overlay.lineOf(line.get(column.line), used(column.line), rowOf)) };
        const difference = peak && { ...overlay.lineOf(line.get(peak.line), used(peak.line), rowOf), at: peak.x, value: peak.value, within: peak.within, others: peak.others ? { named: peak.others.named.map(({ x, value }) => ({ at: x, value })), more: peak.others.more } : null };
        const base = lines.filter(item => item.base), compared = lines.filter(item => !item.base);
        const conditions = new Map(input.conditions), slots = [base.length === 1 ? base[0].row : null, ...(conditions.size ? conditions.keys() : compared.map(item => item.row))];
        const group = { kind: base.length === 1 ? 'file' : 'group', group: null, channel: base[0]?.channel ?? null, filters: [], files: base.map(item => item.row) };
        const answers = role => row => lines.find(item => item.base === role && item.row === row)?.answer;
        const read = [...linesRead(base.map(item => item.row), [], answers(true)), ...linesRead([], [null, ...compared.map(item => item.row)], answers(false))];
        return reportFiles({
            slots, conditions, region, recipe, recipeName: 'steps', now: new Date(2026, 0, 2), columns: [], stage: recipe.output, offsets, slotReference,
            row: row => ({ label: row, value: '', memo: '', channel: lines.find(item => !item.base && item.row === row)?.channel ?? lines.find(item => item.row === row)?.channel ?? null, calibrations, cells: [], base: group }),
            excluded: lines.filter(item => item.drops.length).map(item => ({ trigger: item.drops[0].trigger, path: item.row.split('#')[0], channel: item.channel, ids: item.drops[0].ids })),
            figure: reportFigure({ dataId: reply.dataId, dataUrl: 'data:image/png;base64,iVBORw0=' }, { ...withLines, difference }),
            result: { said: [{ text: 'x' }], of: '', steps: '', calibrated: null },
            manifest: { appVersion: null, lines: read, nameOf: file => file.slice(root.length + 1).replace(/\\/g, '/') },
        }, getStrings(input.language ?? 'en')).files;
    },
};
process.stdout.write(JSON.stringify(made[input.make]()));
