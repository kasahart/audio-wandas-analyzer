/**
 * Every function of the webview outside the Figure (src/webview/figure/, held by its own rules) that makes a drawing surface (a canvas
 * or an SVG made, written as markup, or a canvas's context taken), and whose it is: the charts of the table whose
 * canvases it makes (each painted by its chart's paintedBy), or why it is no chart. A function in a chart's
 * paintedBy needs no line here. The contract test finds every surface by type and markup, so a chart drawn its own
 * way is found.
 */
export const SURFACES: Readonly<Record<string, { charts: readonly string[] } | string>> = {
    'src/webview/runtime/common/exportDownloads.ts:canvasPart': 'a copy of a part of a canvas a Figure has already drawn (its pixels): the pictures the recordings carry while they go from one arrangement to another (arrangeTravel.ts; PLOT_LAYERS, canvas.arrange-travel). No data of its own, nothing is read from it',
    'src/webview/runtime/arrange/arrangeTravel.ts:start': 'the layer the recordings are drawn on while they go from one arrangement to another (PLOT_LAYERS, canvas.arrange-travel): copies of pictures already drawn with the recordings\' names and values as the table writes them, there for the length of the motion; no axis, no reading and no figure of its own',
    'src/webview/runtime/arrange/arrangeTravel.ts:give': 'a copy of a small picture a Figure has already drawn out of sight (aheadPictures.ts), for the recording to go from one arrangement to another with (PLOT_LAYERS, canvas.arrange-travel). No data of its own, nothing is read from it',
    'src/webview/runtime/arrange/arrangeTravel.ts:drawable': 'whether the page can draw on a canvas at all: nothing is drawn',
    'src/webview/runtime/arrange/arrangeSwitch.ts:arrangeSwitchHtml': 'the pictures beside the arrangements\' names on the switch at the top: no data drawn',
    'src/webview/runtime/common/canvasOverlays.ts:paintOverPlots': 'the cursor and loop lines on the layer laid over a Tracks row\'s Figure and over a spectrogram of 比較解析 (PLOT_LAYERS, .track-row-layer, .picture-frame-layer): no data of its own',
    'src/webview/runtime/compare/comparePanes.ts:legendHtml': 'a legend\'s line swatch beside a recording\'s name (its colour and whether it is the active one): no data drawn',
    'src/webview/runtime/compare/filterCurve.ts:attach': 'the layer the curve of a filter\'s settings is drawn on, over the comparison\'s spectra (PLOT_LAYERS, .filter-curve-layer): a setting being made, not a recording\'s data',
    'src/webview/runtime/common/canvasOverlays.ts:paintGainCurve': 'the same layer\'s context: the filter\'s curve, the backend\'s gains put at the plot\'s own places',
    'src/webview/runtime/compare/pairSpectrum.ts:<module>': 'the reference button\'s icon: no data drawn',
    'src/webview/runtime/compare/resultsPaneHtml.ts:resultsPaneHtml': { charts: ['time-ruler', 'pair-view'] },
    'src/webview/runtime/steps/stepChips.ts:<module>': 'the step chips\' icons (slider, open, invalid, bypass): no data drawn',
    'src/webview/runtime/entry/entryTableHtml.ts:distributionHtml': 'the line that leads from the chosen recording\'s place on the distribution to its card in the row under it: no data drawn',
    'src/webview/runtime/tracks/trackLaneHtml.ts:channelLaneHtml': 'the box a row\'s Figure is put in and the layer of cursor and loop lines over it (.track-row-layer): the picture is the Figure\'s, no data drawn here',
};
