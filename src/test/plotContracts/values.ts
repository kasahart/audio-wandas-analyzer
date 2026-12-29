/**
 * What the contract test scans the code for: the functions that write a number (VALUE_HELPERS and the number
 * primitives).
 */

/**
 * The functions that only turn a number into text, or compute a range, an order or a statistic for the functions that
 * show it (`src/…ts:function`): their callers are what the table registers. A call of one of these (or of a number
 * primitive: toFixed, toPrecision, toExponential, toLocaleString) is a value-producing path.
 */
export const VALUE_HELPERS: readonly string[] = [
    ...['withMinus', 'frequencyText', 'secondsText', 'amountText', 'tableValueText', 'quefrencyText', 'lagText', 'offsetText', 'levelText', 'signedNumberText', 'signedText', 'significant', 'stepText', 'spacingDecimals', 'fieldDecimals', 'exactFieldText'].map(name => `src/shared/utils/numberText.ts:${name}`),
    ...['formatMeasurementNumber', 'formatMeasuredLevel', 'formatClockTime', 'formatReportDuration', 'uiNumber'].map(name => `src/shared/utils/format.ts:${name}`),
    ...['niceStep', 'niceTicks', 'niceRange', 'niceRangeOnStep', 'heatmapDbRange', 'widened', 'roundOff'].map(name => `src/shared/utils/ticks.ts:${name}`),
    'src/shared/utils/csv.ts:csvNumber',
    'src/webview/runtime/entry/entryTableHtml.ts:formatValue',
    'src/webview/runtime/compare/comparePanes.ts:level',
    'src/webview/figure/axisNames.ts:exponentText',
    'src/webview/runtime/common/figureModel.ts:laneAmplitudeRange',
    'src/webview/runtime/common/figureModel.ts:ceilTo',
    // The specified range's ends (R9; figureModel.ts names them).
    ...['fieldWindow', 'atDecimals'].map(name => `src/webview/figure/fieldWindow.ts:${name}`),
    // Tick placement and text (figure/ticks.ts).
    ...['valueTickTexts', 'valueAxisTicks', 'colourBarTicks', 'alongAxisTicks', 'tickTexts', 'alongTickValues', 'dateAxisTicks', 'dateText', 'dateTickName'].map(name => `src/webview/figure/ticks.ts:${name}`),
    // The value axis's name and a tick's text (figure/).
    'src/webview/figure/axisNames.ts:valueAxisName', 'src/webview/figure/axisNames.ts:lineAxisNames', 'src/webview/figure/axisNames.ts:colourAxisName', 'src/webview/figure/ticks.ts:at',
];

/** Functions that write a number nobody reads as a value of a chart, each with why. */
export const NOT_CHART_VALUES: Readonly<Record<string, string>> = {
    'src/shared/analysis/audioHeader.ts:wavLength': 'the reason a file whose header was never finished cannot be used, with about how long it is: words, no chart\'s value',
    'src/webview/runtime/common/cutBadge.ts:text': 'the two lengths in the hint of the mark of a file that ends early: said beside the table\'s own length, no chart\'s value',
    'src/webview/runtime/entry/entryRuntime.ts:writeDistNote': 'how many recordings the distribution has in view, when too many to show as pictures: a count, no measured value',
    'src/webview/runtime/compare/stageStack.ts:writeMissing': 'the recordings not in the picture laid over one another: their names, and the number of the role one takes (R6)',
    'src/webview/runtime/arrange/arrangeTravel.ts:words': 'the number of a recording\'s role (0–3) on its sheet while it goes from one arrangement to another, beside its name and its value exactly as the table wrote them (EntryTile.value); it computes and formats no value',
    'src/webview/runtime/playback/bandAudio.ts:of': 'the band listened to through, as the person picked it (an Alt+drag on the cursor spectrum, edges kept to 10 Hz over 1 kHz; or the band of Compare\'s largest Δ, the figure service\'s): a setting said back in words, no value of a chart',
    'src/webview/runtime/playback/listenBand.ts:round': 'the edges of the band an Alt+drag on the cursor spectrum picks, kept to 10 Hz over 1 kHz and 1 Hz under: a setting the person picks (what wandas filters the played sound through), no value of a chart',
    'src/webview/runtime/playback/listenBand.ts:pick': 'an Alt+drag on the cursor spectrum picks the band every ▶ plays through: a setting, its edges rounded by round; no value of a chart',
    'src/webview/runtime/tiles/tilePanel.ts:fill': 'the tiles\' time and frequency range buttons: they write again the ends of the ranges the Figure confirmed for the drawn pictures (inspect().lanes[].range, whose contract is the Figure\'s); no value of their own',
    'src/webview/runtime/tiles/tilePanel.ts:fitNote': 'the time fit\'s note in the range field: the longest recording\'s length as the table\'s header probe read it, said in words; no chart value',
    'src/webview/runtime/tiles/tilePanel.ts:asShown': 'the tiles\' range field\'s Apply: whether an end is as the field showed it (the drawn end written exactly, exactFieldText, R9), to keep what it was; it writes nothing shown',
    'src/webview/runtime/tiles/tilePanel.ts:endsStep': 'the step the tiles\' range buttons and colour key write their ends at, finer for a narrow range (R7); a precision, no value',
    'src/webview/runtime/tiles/tilePanel.ts:fields': 'the time fit\'s choice writes again into the range field the ends the tiles are now drawn over, exactly (exactFieldText, R9); no value of its own',
    'src/webview/runtime/tiles/tilePanel.ts:openRange': 'the tiles\' range field: its numbers are the drawn ends written exactly (exactFieldText, R9), as every Figure\'s range field writes them',
    'src/shared/recipe/eventExclusion.ts:eventsPart': 'the part of a recording events were found in, as a key they are kept by; never shown',
    'src/webview/runtime/common/bottomControls.ts:writeStretch': 'the fields of the region and the band under Details: the setting a drag or a typed number made, said back to six figures and a thousandth; no value of a chart',
    'src/webview/runtime/common/bottomControls.ts:shownEnd': 'an end of the region or the band as its field under Details says it (writeStretch); no value of a chart',
    'src/webview/runtime/compare/recipeFiles.ts:read': 'the refusal of a Recipe whose range begins past the recordings\' end: it says where they end; no value of a chart',
    'src/webview/runtime/playback/bottomBar.ts:stretchTyped': 'the refusal of a typed region or band that begins past the recordings\' end: it says where they end; no value of a chart',
    'src/webview/runtime/common/bottomControls.ts:sync': 'the roles\' chips of the bar over the footer: the number written is the role\'s (0–3, the chip\'s own name); no chart value',
    'src/webview/runtime/tiles/tilePanel.ts:stretch': 'how far a tile\'s picture is stretched while its tile has another size than it was drawn at (a CSS scale): a layout number, no value',
    'src/webview/runtime/tiles/tilePanel.ts:writeColours': 'the tiles\' shared colour key: it writes again, once for all tiles, the two ends of the colour range the figure service confirmed for the drawn pictures (the Figure\'s inspect().lanes[].image.colour, whose contract is the Figure\'s); it computes no value of its own',
    'src/webview/runtime/trend/trendPanel.ts:showLegend': 'the number of a channel in the trend\'s legend ("ch2") and its data-channel attribute, a label, not a value',
    'src/webview/runtime/web/browserCapture.ts:open': 'the recording\'s silent gain (0) that keeps its AudioWorklet pulled, an audio graph setting, not shown',
    'src/webview/runtime/recording/recordingSession.ts:listInputs': 'the number of an input the browser gives no name ("Input 2"), a label, not a value',
    'src/webview/runtime/recording/recordingSession.ts:meterBars': 'the height in pixels of each channel\'s bar of the recording meter, a CSS size',
    'src/webview/runtime/recording/recordingSession.ts:width': 'the width of a recording meter bar (its channel\'s peak dBFS from −60 to 0), a guide to set the gain; analysis levels come from wandas',
    'src/webview/runtime/recording/recordingSession.ts:showLevel': 'the recording bar\'s input peak meter (dBFS of the samples arriving), a guide to set the gain while recording; analysis levels come from wandas',
    'src/webview/runtime/tracks/rowsWindow.ts:amplitude': 'the amplitude window a row\'s Figure is asked to show (the range typed, or the linked peak\'s): a view sent with the row\'s spec, which the Figure writes; not written here',
    'src/webview/runtime/tracks/cursorSpectrumPanel.ts:harmonicGuideLabel': 'the label of a harmonic guide line of the cursor spectrum: the place the user put the lines at (a peak mark\'s frequency or the bin clicked, as the figure service drew the line there) and each line\'s multiple, as an axis tick names its place; no value of a line',
    'src/webview/runtime/tracks/cursorSpectrumPanel.ts:writeHarmonicsHeader': 'the cursor spectrum header\'s note on its harmonic lines: the frequency the user put them at (the peak mark clicked or the bin read, the same place harmonicGuideLabel names on the first line), as a label names a place; no value of a line',
    'src/webview/runtime/tracks/cursorSpectrumPanel.ts:takenAt': 'whether two times are written alike (compared as text): it says which spectrum the harmonic lines are of, and the text is not shown from here',
    'src/webview/runtime/tracks/cursorPlace.ts:move': 'the lanes\' data-cursor-at attribute (where the time cursor is on the lanes\' axis, s) for the test that a lane\'s click moves it to the time read, not shown',
    'src/shared/utils/exportArtifact.ts:wavLoopName': 'the region\'s times in the name of the exported WAV, a file\'s name and not a chart\'s value',
    'src/webview/runtime/comparisonRuntime.ts:startComparisonRuntime': 'the page\'s layout markup (buildLayout): toolbar states and counts of the files listed, not a chart\'s value',
    'src/webview/runtime/entry/roleChip.ts:attachRoleChips': 'the role chip\'s menu of slots (compare 1–3), not a value',
    'src/webview/runtime/entry/entryRuntime.ts:syncColumns': 'the table\'s column count for the layout (data-cols), not shown',
    'src/webview/runtime/tracks/offsetInlineEditor.ts:openOffsetEditor': 'the offset field\'s starting text, the user\'s own setting in milliseconds',
    'src/webview/runtime/common/separatorKeys.ts:syncHandle': 'a splitter\'s aria-valuenow / min / max in pixels, for assistive technology: a layout position, not a value',
    'src/webview/runtime/tracks/spectrogramSettingsPopover.ts:syncFromSettings': 'the STFT and display settings fields\' text, the user\'s own settings',
    'src/shared/analysis/calibrationModel.ts:validateCalibrationFactorInput': 'the calibration form\'s own error message about the factor typed',
    'src/webview/runtime/common/plotInteraction.ts:notePlotWindow': 'a plot\'s data-plot-window attribute for the plot contract test, not shown',
    'src/webview/runtime/compare/trackStageMode.ts:paintNow': 'the comparison\'s words around its Figure (how many events each recording found, counts in data attributes for tests, a step\'s reason): the figure\'s own numbers are the figure service\'s and the Figure\'s (docs/figure-list.md)',
    'src/webview/runtime/compare/trackStageMode.ts:drawn': 'how many lanes under a trigger\'s events are drawn, in a data attribute for tests, not shown',
    'src/webview/runtime/compare/pairSpectrumPanel.ts:applySplit': 'the pair pane\'s CSS height, not a value',
    'src/webview/runtime/steps/stepBarModel.ts:startValues': 'a new step\'s starting parameter (the trigger level, two figures of the tracks\' peak), a setting the user edits',
    'src/webview/runtime/steps/stepForm.ts:field': 'a step parameter\'s field, the user\'s own setting',
    'src/webview/runtime/steps/stepLabels.ts:fieldNumber': 'a step chip\'s parameter, the user\'s own setting',
    'src/webview/runtime/steps/stepLabels.ts:stepLabel': 'a step chip\'s parameter, the user\'s own setting',
    'src/shared/recipe/channelSelection.ts:withBaseInput': 'a Recipe\'s region end, kept to the microsecond: a setting, not a value shown',
    'src/shared/recipe/channelSelection.ts:same': 'an opened Recipe file against the one withBaseInput writes: a comparison of settings, nothing shown',
    'src/webview/shell/rangePopover.ts:openAxisPart': 'the axis range field\'s starting text (the painted ends, exactly: exactFieldText, R9), which the user edits',
    'src/webview/runtime/compare/compareReport.ts:reportRecipes': 'the report\'s Recipe with its base input (withBaseInput): a setting',
    'src/webview/runtime/tracks/trackRowEvents.ts:currentOffsetMs': 'a track\'s time offset in whole milliseconds for the offset field the user edits',
    'src/webview/runtime/compare/compareBasics.ts:regionLabel': 'the comparison\'s region as its root\'s data-region attribute says it, for tests: a key, not shown',
    'src/webview/runtime/compare/trackStagePainter.ts:paintBaseGate': 'the time a base scan will take, in whole seconds or minutes on its button',
    'src/webview/runtime/steps/stepBar.ts:add': 'a new step\'s parameters, the user\'s own setting',
    'src/webview/runtime/steps/stepBar.ts:addRegion': 'a new region step\'s edges, the user\'s own setting',
    'src/webview/runtime/steps/stepBar.ts:regionDraft': 'a region step\'s edges as typed, the user\'s own setting',
    'src/webview/runtime/steps/stepChips.ts:stepChipHtml': 'a step chip\'s text about its parameters, the user\'s own setting',
    'src/webview/runtime/steps/stepForm.ts:checkStepForm': 'a step form\'s check of the parameters typed, the user\'s own setting',
    'src/webview/runtime/steps/stepForm.ts:regionFormDraft': 'a region step\'s edges as typed, the user\'s own setting',
    'src/webview/runtime/steps/stepForm.ts:stepFormHtml': 'a step form\'s fields, the user\'s own setting',
    'src/webview/runtime/steps/stepLabels.ts:formatNumber': 'a step chip\'s parameter, the user\'s own setting',
    'src/webview/runtime/steps/stepLabels.ts:hzLabel': 'the sample rate a step needs and the one it has, in why it cannot run',
    'src/webview/runtime/steps/stepLabels.ts:hzText': 'a step\'s frequency parameter, the user\'s own setting',
    'src/webview/runtime/steps/stepLabels.ts:invalidReason': 'why a step\'s parameter is refused, with the limit it is held to',
    'src/webview/runtime/steps/stepMenu.ts:item': 'a step menu item\'s parameter, the user\'s own setting',
};
