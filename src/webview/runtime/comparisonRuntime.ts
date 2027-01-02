import { createFileSaving } from './common/fileSaving';
import { createTrackExports, tracksForRecipe } from './tracks/trackExports';
import { createPairExports } from './compare/pairExports';
import { createRecipeFiles } from './compare/recipeFiles';
import { createComparisonState } from '../state/comparison';
import { createStepsState } from '../state/steps';
import { createRegionPeaks } from './common/regionPeak';
import { createFilterResponses } from './common/filterResponses';
import { followSystemTheme } from './common/systemTheme';
import { createBandAudio, soundsIn, wavUrl } from './playback/bandAudio';
import { createSourcesPanel } from './entry/sourcesPanel';
import { createConditionBar } from './common/conditionBar';
import { createSpectrogramControls } from './tracks/spectrogramControls';
import { createSpectrumBands } from './tracks/spectrumBands';
import { createTrackActions } from './tracks/trackActions';
import { createTrackLookup } from './tracks/trackLookup';
import { createLineHeard, createPressedPlay } from './tracks/pressedPlay';
import { createComparisonView } from './compare/comparisonView';
import { createHostResults } from './tracks/hostResults';
import { createTrackLooks } from './tracks/trackLooks';
import { createFrameQueue } from './common/frameQueue';
import { attachFrequencyScale, createZoomDrag, toggleFrequencyScale } from './common/pressedSettings';
import { createAnalysisIds } from './common/analysisIds';
import { createCursorPlace } from './tracks/cursorPlace';
import { pairChannels, pairRange } from './tracks/pairChannels';
import { rowHint, rowSays, showRowFigures } from './tracks/rowsOnPage';
import { createTrackSounds } from './tracks/trackSounds';
import { createBottomBar, type BottomBar } from './playback/bottomBar';
import { createNearestRecording } from './compare/nearestRecording';
import { createBandMissed } from './playback/bandMissed'; import { createListenBand } from './playback/listenBand';
import { createListenedFrame } from './tracks/listenedFrame';
import { watchTheme } from './common/themeWatch';
import { createPageLayout } from './common/pageLayout';
import { createSampleNote } from './common/sampleNote';
import { createLinkedScales } from './tracks/linkedScales';
import { createRowsWindow } from './tracks/rowsWindow';
import { createArrangements } from './arrange/arrangements';
import { namesWithTime } from './arrange/arrangeLayout';
import { createChosenRecording } from './tracks/chosenRecording';
import { createRowLayer } from './tracks/rowLayer';
import { createShownRows } from './tracks/shownRows';
import { createTrackRowsBox } from './tracks/trackRowsBox';
import { attachPanelEdges } from './common/panelEdges';
import { attachClosingKeys, attachTrackKeys } from './tracks/pageKeys';
import { attachTrackRowEvents } from './tracks/trackRowEvents';
import { createPictureTouch } from './tracks/pictureTouch';
import { createRegionInView } from './tracks/regionInView';
import { createTestActions } from './tracks/testActions';
import { createTestSnapshots } from './tracks/testSnapshots';
import { createFrameControlsBox } from './tracks/frameControlsBox';
import { stageBasis } from './compare/stageSource';
import { PLOT_READOUT_ID } from './common/plotHover';
import { fileOfKey } from '../../shared/dataset/datasetTable';
import { nextRequestId } from './common/hostRequests';
import { DEFAULT_PYTHON_ENVIRONMENT_STATE, pythonEnvironmentStateFromMessage } from './tracks/lazyResponses';
import { createTrackRowsScreen } from '../screens/trackRowsScreen';
import { TRACK_SPECTROGRAM_LANE } from '../charts/trackRow';
import { createTracksFigureScreen, type TracksFigureDeps, type TracksFigureScreen } from '../screens/tracksFigure';
import { eventTarget, requiredElementById } from './common/domAdapter';
import { HostMessenger } from './common/hostMessaging';
import { createCursorSpectra, trackToHold } from './tracks/cursorSpectra';
import { createCursorSpectrumPanel } from './tracks/cursorSpectrumPanel';
import { LaneViewState } from './tracks/laneViewState';
import { SelectionSync } from './common/selectionSync';
import { positionPopover } from './common/settingsPopover';
import { createHeightResize, type HeightKind } from './common/heightResize';
import { LayoutSettings } from './common/layoutSettings';
import { installRangePopover } from '../shell/rangePopover';
import { rangePopoverStrings } from '../../shared/i18n/strings';
import { installHelpOverlay } from './common/helpOverlay';
import { type GlobalShortcutAction } from './common/shortcuts';
import { trackRowFigureId } from './tracks/trackCanvasIds';
import { attachPlotInteraction, FULL_PLOT_WINDOW } from './common/plotInteraction';
import { attachHoverHints, createHintFooter, createTaskStatus, attachFocusHint } from './common/hintFooter';
import { keyRouterFor } from '../shell/keyRouter';
import { installLayoutResizeHandling } from './common/layoutResize';
import { WaveformView } from './tracks/waveformView';
import { referenceButtonHtml } from './compare/pairSpectrum';
import { PAIR_SPLIT_MAX, PAIR_SPLIT_MIN, PairSpectrumPanel } from './compare/pairSpectrumPanel';
import { toolbarHtml } from './common/toolbarHtml';
import { LINE_GAP_PX, LINE_PX } from './entry/entryConditions';
import { attachExclusiveMenus, attachHeightResizeListeners, attachToolbarActions } from './common/toolbarEvents';
import { resultsPaneHtml, trackAudioHtml } from './compare/resultsPaneHtml';
import { createFailureHold } from './common/answerStore';
import { calibrationRequest, ensureCalibrationStyles } from './tracks/calibrationDecorations';
import { levelKeyOf } from './common/figureModel';
import { normalizeRuntimeState, PersistedStateStore } from './common/stateStore';
import { changesViewSettings, savedViewSettings } from '../../shared/analysis/savedViewSettings';
import { ComparisonTestBridge } from './common/testBridge';
import { RuntimeEventFeed } from './common/runtimeEvents';
import { TrackStore } from './tracks/trackStore';
import { SpectrogramSettingsStore } from './tracks/spectrogramSettingsStore';
import { createArrangeSwitch, type ArrangeSwitch, type ArrangeStop } from './arrange/arrangeSwitch';
import { createBottomControls, type BottomControls } from './common/bottomControls';
import { createArrangeTravel, type ArrangeTravel } from './arrange/arrangeTravel';
import { DEFAULT_TILES, trackHeaderBeside } from './arrange/arrangeGeometry';
import { createEntryScreen } from './entry/entryRuntime';
import { trackLevelInput } from './compare/comparePanes';
import { createComparedTracks } from './compare/comparedTracks';
import { createComparisonReport } from './compare/comparisonReport';
import { recipeFileName, withoutRecipeEnding } from '../../shared/recipe/recipeFileName';
import { type RecipeDocument } from '../../shared/recipe/recipeSelection';
import { LIGHT_THEME_BODY_SELECTORS, ownColor, useLightRoleColors } from '../../shared/gui/roleColors';
import { useLightLevelColors } from '../shell/levelColours';
import { createTrackStageMode, type TrackStageMode } from './compare/trackStageMode';
import { LARGE_BASE, LARGE_BASE_S, withinUnasked } from './common/unaskedLimit';
import { slotOfLine } from './common/entrySlots';
import { attachRoleChips, roleChipHtml } from './entry/roleChip';
import { createTrackRoles } from './tracks/trackRoles';
import { createFigureAnswers } from '../answers/figureRequests';
import { watchLongComputations } from '../answers/longComputations';
import { createPageRecording } from './recording/pageRecording';
import { createAheadPictures, type AheadPictures } from './compare/aheadPictures';
import type { ThumbRow } from './common/rowThumbs';
import { tileMessages } from './tiles/tileMessages';
import { createTileFrame } from './tiles/tileHeard';
import { createTilePanel, type TilePanel } from './tiles/tilePanel';
import { createTrendPanel, type TrendPanel } from './trend/trendPanel';
import { createRecordingLiveFigure } from '../screens/recordingLiveFigure';
import type { ChannelSummary } from '../../shared/analysis/analysisTypes';
import { createPageSampleOpening, type PageSampleOpening } from './common/pageSampleOpening';
import { createComparedEdits } from './compare/comparedEdits';
import { createKeptComparisons } from './compare/keptComparisons';
import { createPageFindings } from './findings/pageFindings';
import type { ComparisonBootstrap, PersistedWebviewState, TrackId } from './common/types';
export function startComparisonRuntime(bootstrap: ComparisonBootstrap): void {
    const { host: vscode, state: injectedState, strings: STR, window, document } = bootstrap;
    const state = normalizeRuntimeState(injectedState);
    // The figure service's requests (answers/): the Figures on this page send them through the host. The browser build's
    // Worker cannot cancel a running request, and holds reads during a long computation (spec 4); VS Code does neither.
    const browserHost = !!(window as { __AWA_HOST__?: unknown }).__AWA_HOST__;
    // The frequency axis (log or linear) is one setting for every Figure, kept with the view state.
    const persistedStore = new PersistedStateStore(vscode, state.viewSettings);
    const savedScale = persistedStore.snapshot.frequencyScale ?? 'linear';
    const figures = createFigureAnswers({ post: message => messaging.post(message), cancels: !browserHost, holdsReadsWhileComputing: browserHost }, undefined, undefined, savedScale, persistedStore.snapshot.frequencyScaleOwn ?? {});
    // A place's own frequency scale, chosen in its axis's range popover (#882), is kept with the view state.
    figures.onOwnFrequencyScales(() => persistWebviewState({ frequencyScaleOwn: figures.ownFrequencyScales() }));
    /** The switch at the top, the way between the arrangements, and the pictures had ahead for it, made once the screens they move between are. */
    const arrange: { switcher?: ArrangeSwitch; travel?: ArrangeTravel; ahead?: AheadPictures } = {};
    const longComputations = watchLongComputations(figures.computations);
    const messaging = new HostMessenger(vscode, window, message => { longComputations.posted(message); arrange.ahead?.posted(message); });
    const testBridge = new ComparisonTestBridge(window, messaging);
    const runtimeEvents = new RuntimeEventFeed();
    testBridge.observe(runtimeEvents);
    testBridge.provide({ build: () => testSnapshots.build(), fallback: error => testSnapshots.fallback(error) });
    const requestAnimationFrame = window.requestAnimationFrame.bind(window);
    const cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
    const analysis = createAnalysisIds();
    const frames = createFrameQueue(requestAnimationFrame, { all: renderAll, cursor: renderCursorLayers }), scheduleRender = frames.all;
    const performance = window.performance;
    const ResizeObserver = window.ResizeObserver;
    const isSelectionMode = state.mode === 'directory-selection' || vscode.selectionPanel === true;
    // Only a host that opened the page with a directory offers a Python environment picker; the Web host lists its sources without one.
    const hasPythonEnvironmentPicker = state.mode === 'directory-selection';
    // The browser makes a sample set in the page; VS Code asks where to write it (the message `open-samples`), all of them.
    const samplesOffered = typeof vscode.openSamples === 'function' ? 'browser' as const : state.mode === 'directory-selection' ? 'all' as const : undefined;
    const selection = new SelectionSync({
        rootLabel: state.mode === 'directory-selection' ? state.rootPath : '',
        listedFilePaths: Array.isArray(state.allFilePaths) ? state.allFilePaths : [],
        selectedFilePaths: Array.isArray(state.selectedFilePaths) ? state.selectedFilePaths : [],
        listsFiles: isSelectionMode,
    });
    const allSelectableFilePaths = selection.listedFilePaths;
    let persistedWebviewState = persistedStore.snapshot;
    function persistWebviewState(patch: Partial<PersistedWebviewState>): void {
        persistedStore.update(patch);
        persistedWebviewState = persistedStore.snapshot;
        // VS Code drops a webview's own state with its panel: the settings said to stay are handed to the extension.
        if (!browserHost && changesViewSettings(patch)) messaging.post({ type: 'update-view-settings', settings: savedViewSettings(persistedWebviewState) });
    }
    /** The Python in use, as the page was opened with. */
    const shownPython = state.pythonEnvironmentState || DEFAULT_PYTHON_ENVIRONMENT_STATE;
    // A failed spectrogram (the whole file's, a zoom window's) is not asked again until the answer store's pause has
    // passed, so a lane that keeps failing does not loop and a passing failure does not stay.
    const AXIS_W = 64;
    function isLightTheme(): boolean {
        return document.body.matches(LIGHT_THEME_BODY_SELECTORS.join(', '));
    }
    if (browserHost) followSystemTheme(document.body, typeof window.matchMedia === 'function' ? query => window.matchMedia(query) : undefined);
    useLightRoleColors(isLightTheme());
    useLightLevelColors(isLightTheme());
    function announce(msg: string): void {
        const el = document.getElementById('a11y-announce');
        if (!el) {
            return;
        }
        el.textContent = '';
        requestAnimationFrame(function () { el.textContent = msg; });
    }
    const recording = createPageRecording({
        window, document, strings: STR, own: vscode.recording,
        panel: !browserHost && hasPythonEnvironmentPicker ? {
            announce, post: message => messaging.post(message),
            onResult: receive => messaging.onMessage(message => { if (message.type === 'recording-result') receive(message); }),
        } : undefined,
        liveView: host => createRecordingLiveFigure({
            document, window, host, answers: figures, axisWidth: AXIS_W,
            label: channel => STR.recordingLiveLabel.replace('{channel}', String(channel)),
            name: channel => STR.recordingLiveName.replace('{channel}', String(channel)),
            words: { ...STR, stageTooLarge: STR.rowTooLarge, stageCombineFailed: STR.rowDrawFailed, range: rangePopoverStrings(STR) },
            ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}),
        }),
    });
    // ── Runtime state ──
    const layout = new LayoutSettings(persistedWebviewState, persistWebviewState);
    const conditionBar = createConditionBar({
        document, linePx: LINE_PX, gapPx: LINE_GAP_PX,
        ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}),
        compared: () => (compareView.shown() ? stageMode?.root ?? null : null),
    });
    /** The bar of controls at the bottom, made once the screens it speaks for are. */
    const bottom: { controls?: BottomControls; bar?: BottomBar } = {};
    const spectrogramSettings = new SpectrogramSettingsStore(state.spectrogramSettings);
    /** What is compared, for every screen, playback and the report (state/comparison.ts). */
    const comparison = createComparisonState();
    /** The steps they are analysed by, the same for every one (state/steps.ts). */
    const steps = createStepsState<RecipeDocument>();
    const compareView = createComparisonView({
        document, comparison, layout, stage: () => stageMode, entry: () => entryScreen,
        chosen: () => chosenRecording.file(),
        shownFiles: () => [...new Set(trackStore.displayOrder.filter(id => !trackStore.isPassing(id)).map(id => trackStore.require(id)).filter(record => !record.runtime.hidden && !record.result.error).map(record => record.result.filePath))],
        addTracks: filePaths => trackActions.select(filePaths),
        revealRow(filePath) {
            const record = tracks.ofFile(filePath);
            if (record) requestAnimationFrame(() => document.querySelector(`.track-row[data-track-id="${record.id}"]`)?.scrollIntoView({ block: 'nearest' }));
        },
        endEvent() { if (regionInView.event()) regionInView.show(); },
        changed() { conditionBar.place(); arrange.travel?.noticed(); scheduleRender(); },
    });
    const sources = createSourcesPanel({
        window, document, strings: STR, layout, selection,
        python: hasPythonEnvironmentPicker ? shownPython : null,
        records: recording ? (vscode.recording ? 'downloads' : 'saves') : undefined,
        samples: samplesOffered,
        emptyMessage: vscode.emptyMessage, slots: comparison.slots,
        ready: filePath => tracks.isTrack(filePath),
        toolbarAction: action => handleToolbarAction(action),
        openSamples(set) { if (vscode.openSamples) vscode.openSamples(set); else messaging.post({ type: 'open-samples', set }); },
        pickCsv: () => entryScreen.pickCsv(),
        record: () => recording?.start(),
        maximize: () => entryScreen.setMaximized(true), asksBase: () => entryScreen.asksBase(),
    });
    // (The page as wide as it is now, before the list is offered by it.)
    layout.setPageWidth(window.innerWidth);
    sources.offer();
    const sampleNote = createSampleNote(document, STR.sampleNoteLabel);
    const pageLayout = createPageLayout({
        document, window, strings: STR, layout,
        redraw: scheduleRender,
        askAtCursor: when => cursorAnswers.schedule(when),
        spectrumZoomed: emitSpectrumZoom,
        redrawCursorLines: () => rowsScreen.marks(),
        syncPlayback: () => sounds.syncButtons(),
        touchPlaysChanged() { bottom.controls?.sync(); announce(layout.touchPlays ? STR.touchPlaysOn : STR.touchPlaysOff); },
        listFolded: () => sources.folded(),
    });
    layout.onChange(pageLayout.follow);
    const trackStore = new TrackStore(state.results, () => ({ offsetSeconds: 0, hidden: false }), filePath => selection.isPassing(filePath));
    const tracks = createTrackLookup(trackStore, () => { scheduleRender(); testBridge.publishAfterFrame(); });
    /** The folder's table says a file's name and role, once it is made (the first tracks are drawn before it, and named again after: rowsBox.syncNames). */
    let entryTitle: (path: string) => string = () => '', trackRole: (filePath: string) => { slot: number; ch: number | null } | undefined = () => undefined;
    const looks = createTrackLooks({ recordAt: tracks.recordAt, entryTitle: path => entryTitle(path), role: path => stageMode?.role(path) });
    const cursorPlace = createCursorPlace({
        document, store: trackStore, view: () => viewState,
        left: () => cursorAnswers.invalidate(true), moved: () => regionInView.cursorMoved(), askAtCursor: () => cursorAnswers.schedule('immediate'),
    });
    const bandAudio = createBandAudio(message => messaging.post(message), wavUrl, url => URL.revokeObjectURL(url), soundsIn(document));
    const sounds = createTrackSounds({
        document, strings: STR, trackStore, bandAudio,
        resultAt: tracks.resultAt,
        loopRegion: () => regionInView.heardLoop(),
        cursorNorm: () => viewState.cursor,
        loopPlace: () => pictureTouch.loopPlace(),
        moveCursor: cursorPlace.move,
        centerOn: norm => waveformView.centerOn(norm),
        // Playback's (a pause, a seek, the loop's wrap) move the cursor: a cursor action, whose answers are held together.
        invalidateSpectrumRequests: () => cursorAnswers.invalidate(true),
        scheduleRender,
        refreshSpectrum: mode => cursorAnswers.schedule(mode),
        requestAnimationFrame, cancelAnimationFrame,
        holdsLoop: () => listenedFrame.moving(),
        band: () => listenBand,
        region: () => regionInView.heard(),
        tile: () => tilePanel, offsetOf: filePath => tracks.offsetOf(filePath),
        say: text => sayHere(text),
        failed(text) { announce(text); messaging.post({ type: 'show-info', message: text }); },
        syncBar: () => bottom.controls?.sync(),
        fileChanged: () => { entryScreen.tracksChanged(); if (stageMode?.active()) scheduleRender(); },
    });
    const playback = sounds.player;
    /** Set once the tile view exists (below). */
    let tilePanel: TilePanel | undefined = undefined;
    let trendPanel: TrendPanel | undefined = undefined;
    function emitSpectrumZoom() {
        runtimeEvents.emit(() => ({
            type: 'spectrum-zoom',
            snapshot: {
                ...spectrumPanel.zoomParts(),
                trackHeight: layout.trackHeight,
                spectrumOverlayHeight: layout.spectrumOverlayHeight,
            },
        }));
    }
    function emitWaveformZoom() {
        runtimeEvents.emit(() => ({
            type: 'waveform-zoom',
            snapshot: {
                zoomStart: waveformView.start,
                zoomEnd: waveformView.end,
                amplitudeZoomMinNorm: waveformView.amplitudeMin,
                amplitudeZoomMaxNorm: waveformView.amplitudeMax,
            },
        }));
    }
    function spectrumNow() {
        return (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
            ? performance.now()
            : Date.now();
    }
    // 'stage': every lane draws one step of the scan Recipe (trackStageMode.ts); it is not kept across sessions.
    /** The steps mode (created once the entry table it reads its Recipe from exists). */
    let stageMode: TrackStageMode | null = null;
    const nameOfRecipe = (recipe: RecipeDocument | null): string => recipeFileName(stageMode?.recipeName(recipe, withoutRecipeEnding) ?? '');
    /** What a channel's levels are of (unit, reference, the reference's name): channels of another are on another scale (R4). */
    const levelOf = (ch: ChannelSummary | undefined): string => levelKeyOf(trackLevelInput([ch], undefined));
    const linkedScales = createLinkedScales({
        document, trackStore, on: persistedWebviewState.linkScales !== false,
        changed(on) { persistWebviewState({ linkScales: on }); scheduleRender(); cursorAnswers.schedule('immediate'); },
    });
    const spectrumBands = createSpectrumBands({
        document, strings: STR, initial: persistedWebviewState.spectrumBandsPerOctave, paired: () => !!pairPanel.reference,
        changed(next) {
            persistWebviewState({ spectrumBandsPerOctave: next });
            // A zoom on the linear FFT axis means a different range on the log band axis, so start from the whole range.
            spectrumPanel.screen()?.whole();
            cursorAnswers.invalidate();
            cursorAnswers.schedule('immediate');
        },
    });
    const waveformView = new WaveformView();
    const viewState = new LaneViewState({
        scheduleRender,
        scheduleCursorRender: frames.cursor,
        showTime: cursorPlace.show,
        loopChanged() {
            bottom.controls?.sync();
            rowsWindow.syncSelectionButton();
            // The frame's controls follow at the next painting of the rows.
            scheduleRender();
        },
    });
    /** The steps view's full data, which the peak of what it compares is read from (R7): never what is drawn. */
    const regionPeaks = createRegionPeaks(message => messaging.post(message));
    /** The curve of the filter whose settings are open in the comparison (wandas' own values). */
    const filterResponses = createFilterResponses(message => messaging.post(message), () => stageMode?.filterCurve());
    /** What every Figure of the bottom panel is made with: the page's answers and words. */
    const tracksFigure = (deps: Pick<TracksFigureDeps, 'host' | 'readout' | 'empty' | 'ranged' | 'read' | 'drawn' | 'letGo' | 'picked' | 'banded' | 'guideLabel'>, label: string, hints: { plot: string; axis: string }): TracksFigureScreen =>
        createTracksFigureScreen({
            // The cursor spectrum and the pair figure share their frequency axis (R8): one place, one scale (#882).
            ...deps, document, place: 'cursor-spectrum', answers: figures, words: { ...STR, range: rangePopoverStrings(STR) }, label,
            ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}),
            hint: where => { if (where) hintFooter.show(where === 'plot' ? hints.plot : hints.axis); else hintFooter.clear(); },
        });
    /** The room between a row's two lanes: the split's height (trackStyles.ts `.track-split`). */
    const ROW_SPLIT_PX = 5;
    const shownRows = createShownRows({
        document, strings: STR, trackStore, titleOf: looks.title, seriesName: looks.channel, colourOf: looks.colour, zoom: waveformView, layout,
        away: compareView.shown,
        autoStft: () => spectrogramSettings.settings.auto,
    });
    const rowsWindow = createRowsWindow({
        document, window, strings: STR, view: waveformView, trackStore, levelOf, axisWidth: AXIS_W,
        resultAt: tracks.resultAt,
        peakFor: linkedScales.peakFor,
        display: () => spectrogramSettings.display,
        setDisplay: display => spectrogram.setDisplay(display),
        loop: () => viewState.loop,
        band: () => listenBand.now(),
        topFrequency: tracks.topFrequency,
        headerWidth: () => trackHeaderBeside(window.innerWidth),
        plotWidth: () => rowsScreen.plotWidth(),
        timePopover: () => waveformRangePopover,
        away: compareView.shown,
        stopFollowing: disableFollowCursor,
        said: emitWaveformZoom,
        redraw: scheduleRender,
    });
    const zoomDrag = createZoomDrag(document, on => { if (on) hintFooter.show(STR.hintZoomDragRows); else hintFooter.clearIfShowing(STR.hintZoomDragRows); });
    /** A row's failed asking is asked again by the store's rule: the rows are shown again once its pause is over. */
    const rowFailures = createFailureHold(() => Date.now(), () => scheduleRender());
    const rowsScreen = createTrackRowsScreen({
        // A row's Figure says a failure in the rows' shared readout, in a row's words (the Figure's own are the comparison's).
        document, answers: figures, words: { ...STR, stageTooLarge: STR.rowTooLarge, stageCombineFailed: STR.rowDrawFailed, range: rangePopoverStrings(STR) },
        ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}),
        axisWidth: AXIS_W, laneGap: ROW_SPLIT_PX,
        // A box with no layout (its row hidden, the rows not on screen) holds no Figure: one drawn there would be drawn at no size.
        host: (trackIndex, channel) => { const box = document.getElementById(trackRowFigureId(trackIndex, channel)); return box && box.clientWidth > 0 && box.clientHeight > 0 ? box : null; },
        readout: () => document.getElementById(PLOT_READOUT_ID),
        rows: shownRows.rows,
        heights: shownRows.heights,
        analysisId: analysis.now,
        settingsSignature: currentSettingsSignature,
        requestId: row => nextRequestId('detail', row.index),
        post: request => messaging.post(request),
        ...shownRows.frames,
        ...rowsWindow.axes,
        linked: linkedScales.linked,
        seek: (norm, row, hz) => pictureTouch.touched(norm, row.id as TrackId, hz),
        loop: (start, end) => {
            const before = comparison.region();
            disableFollowCursor();
            regionInView.setLoop({ start, end });
            return () => comparison.setRegion(before);
        },
        band: hz => listenBand.pick(hz),
        listen: () => listenBand.now(),
        heard: () => listenBand.heard(),
        picksRange: () => !zoomDrag.on(),
        dragZoomed: zoomDrag.end,
        loopNow: () => viewState.loop,
        adjusting: (on, row) => listenedFrame.adjusting(on, row ? row.id as TrackId : null),
        offset: row => tracks.runtimeAt(row.index).offsetSeconds,
        setOffset: (row, seconds, done) => { disableFollowCursor(); trackActions.setOffset(row.index, seconds, done); },
        reads: norm => cursorPlace.show(norm ?? viewState.cursor),
        layer: (row, channel, lanes) => rowLayer(row, channel, lanes),
        says: (...given) => rowSays(STR, ...given),
        hint: where => { if (where) hintFooter.show(rowHint(STR, where, { zoomArmed: zoomDrag.on(), touchPlays: layout.touchPlays })); else hintFooter.clear(); },
        drawn: () => testBridge.publishAfterFrame(),
        widthChanged: () => { if (!compareView.shown()) rowsWindow.drawRuler(); },
        failures: rowFailures,
    });
    const showRows = (): void => showRowFigures({ document, window, shown: shownRows, rows: rowsScreen, controls: frameControls });
    messaging.onMessage(function (msg) {
        if (!msg || (msg.type !== 'track-answers-result' && msg.type !== 'track-detail-error')) return;
        // An answer of another version of the file is of nothing shown (and marks the track as changed on disk).
        if (!tracks.ofAnswer(msg.trackIndex, msg)) return;
        if (rowsScreen.handle(msg)) {
            // A row's whole-file extent the cursor spectrum's level axis is of arrived: the spectrum takes it (#1060).
            testBridge.publishAfterFrame();
        }
    });
    /** A sample set's opening on its way (made below, with the messages): the cursor spectrum's picture may be what it waits for. */
    let pendingSampleOpening: PageSampleOpening | null = null;
    const bandMissed = createBandMissed({ document, strings: STR, announce, heard: () => listenBand.heard(), readout: () => document.querySelector(({ compare: '.track-stage-controls [data-plot-readout]', tiles: '[data-tiles-readout]' } as Record<string, string>)[arrangements.now()] ?? '#plot-readout'), switchOff: () => bottomBar.act({ kind: 'through', of: 'band', on: false }) });
    const listenBand = createListenBand({
        audio: bandAudio, compared: comparison, standsFor: filePath => nearest.stands(filePath),
        changing(next) { comparison.changing(); listenedFrame.bandChanging(next); },
        changed(went) {
            playback[went ? 'heardChanged' : 'bandChanged']();
            tilePanel?.[went ? 'heardChanged' : 'frameChanged']();
            bottom.controls?.sync(); bandMissed.sync();
            rowsWindow.syncSelectionButton();
            spectrumPanel.draw();
            // Every row's spectrogram draws the band's edges across it.
            scheduleRender();
        },
    });
    const listenedFrame = createListenedFrame({
        window, band: listenBand, playback, trackStore: { get: id => trackStore.get(id), require: id => trackStore.require(id) },
        loop: () => viewState.loop,
        heardLoop: () => regionInView.heardLoop(),
        setLoop(loop) { if (loop) disableFollowCursor(); regionInView.setLoop(loop); },
        sounding: sounds.sounding,
        tileSounds: () => !!tilePanel?.playing(),
        viewSpan: () => waveformView.span(),
        shownLane() {
            const row = frameControls.row();
            return row === null ? undefined : rowsScreen.inspect(row, 0)?.lanes.find(item => item.id === TRACK_SPECTROGRAM_LANE);
        },
        topFrequency: tracks.topFrequency,
        movedOn: trackId => frameControls.movedOn(trackId),
        redraw: scheduleRender,
    });
    const frameControls = createFrameControlsBox({
        document, strings: STR, rows: rowsScreen, band: listenBand, loop: () => viewState.loop, dragged: () => listenedFrame.dragged(),
    });
    const rowLayer = createRowLayer({
        document, window, rows: rowsScreen, controls: frameControls,
        cursor: () => viewState.cursor,
        loop: () => viewState.loop,
        shown: () => waveformView.timeRange(),
        frameDragged: () => listenedFrame.dragged(),
        banded: () => !!listenBand.now(),
        regionOff: () => regionInView.off(),
        picture: { paintFrame: (...given) => pictureTouch.paintFrame(...given), frameWords: () => pictureTouch.frameWords() },
        windowBands: { windowBand: index => cursorAnswers.windowBand(index), forgetWindowBands: () => cursorAnswers.forgetWindowBands() },
        held: { span: trackId => heldSpectrum.span(trackId) },
        noSpectrum: () => layout.spectrumCollapsed || playback.isRunning(),
        light: isLightTheme,
    });
    const heightResize = createHeightResize({
        currentHeight: kind => kind === 'track' ? layout.trackHeight : layout.spectrumOverlayHeight,
        canBegin: kind => kind === 'track' || (!layout.spectrumCollapsed && !layout.spectrumMaximized),
        setHeight,
        onActiveChange: active => document.body.classList.toggle('is-height-resizing', active),
    });
    const regionInView = createRegionInView({
        view: viewState, comparison, tracks: trackStore, recordOf: tracks.ofFile, membersOf: condition => entryScreen.members(condition),
        shown() { tilePanel?.frameChanged(); bottom.controls?.sync(); },
    });
    const pictureTouch = createPictureTouch({
        window, strings: STR, layout, view: viewState, comparison, region: regionInView, band: listenBand, playback,
        sounding: sounds.sounding, recordOf: tracks.ofFile, moveCursor: cursorPlace.move, pressed: bandMissed.pressed,
        askAtCursor: () => cursorAnswers.schedule('immediate'),
        placeFrame: listenedFrame.placed,
        redraw: scheduleRender,
    });
    const pairPanel = new PairSpectrumPanel(document, {
        channels: () => pairChannels(trackStore, looks),
        range: () => pairRange(trackStore, viewState.loop),
        analysisId: analysis.now,
        settingsSignature: currentSettingsSignature,
        nextRequestId: () => nextRequestId('pair', 0),
        post: request => messaging.post(request),
        figure: deps => tracksFigure(deps, STR.pairSectionTitle, { plot: STR.hintPairPlot, axis: STR.compareHintAxis }),
        // The top frequency of the display settings is the power spectrum's too; a typed dB range is the power spectrum's own.
        settingsRange: () => { const { across } = spectrogramSettings.spectraRange(); return across ? { across } : {}; },
        // The pair figure shares the power spectrum's frequency axis (R8): a zoom on either moves both.
        onRanged(x) { spectrumPanel.screen()?.across(x); emitSpectrumZoom(); },
        // The pointer is on the pair figure: the power spectrum marks its frequency, with no point read of its own.
        onRead(frequencyHz) { spectrumPanel.screen()?.follow(frequencyHz); },
        onDrawn() { testBridge.publishAfterFrame(); },
        plotHeight: pageLayout.spectrumHeight,
        onReferenceChange(reference) {
            spectrumBands.pairShown(reference !== null);
            cursorAnswers.schedule('immediate');
        },
        onLayoutChange() { cursorAnswers.schedule('immediate'); },
    }, STR);
    const { cursorAnswers, heldSpectrum, askEverySpectrum, takeSpectrum } = createCursorSpectra({
        strings: STR, window, now: spectrumNow, messaging, events: runtimeEvents, trackStore,
        cursor: () => viewState.cursor,
        analysisId: analysis.now,
        settings: () => ({ signature: currentSettingsSignature(), bandsPerOctave: spectrumBands.now() }),
        playing: () => playback.isRunning(),
        hidden: compareView.shown,
        folded: () => layout.spectrumCollapsed,
        laneInView: shownRows.inView,
        trackOf: tracks.ofAnswer,
        zoomed: emitSpectrumZoom,
        refresh: refreshSpectrumViews,
        drawLanes: frames.ask,
        answered: () => testBridge.publishAfterFrame(),
    });
    const spectrumPanel = createCursorSpectrumPanel({
        document, strings: STR, trackStore, answers: cursorAnswers, held: heldSpectrum,
        chosen() { const file = chosenRecording.file(); return trackToHold(trackStore, file === null ? null : tracks.ofFile(file)); },
        titleOf: record => looks.title(record.result), say: text => sayHere(text), drawLanes: () => frames.ask('all'),
        figure: given => tracksFigure(given, STR.spectrumSectionTitle, { plot: STR.hintSpectrumPlot, axis: STR.compareHintAxis }),
        playing: () => playback.isRunning(),
        hidden: compareView.shown,
        listenBand: () => listenBand.heard(),
        banded: x => listenBand.pick(x),
        fitHeight: pageLayout.fitSpectrum,
        nameOf: (record, channel) => looks.channel(record.result, channel),
        colourOf: record => looks.colour(record.protocolIndex),
        settingsRange: () => spectrogramSettings.spectraRange(),
        ranged(x) { pairPanel.across(x); emitSpectrumZoom(); },
        read(hz) { pairPanel.follow(hz); },
        drawn() { emitSpectrumZoom(); testBridge.publishAfterFrame(); pendingSampleOpening?.progress(); },
        peakMarks: persistedStore.snapshot.peakMarks ?? true,
        keepPeakMarks: on => persistWebviewState({ peakMarks: on }),
    });
    function currentSettingsSignature() {
        return spectrogramSettings.dataSignature;
    }
    const trackRoles = createTrackRoles({ document, strings: STR, comparison, selection, role: filePath => trackRole(filePath), nameOf: filePath => entryTitle(filePath), loose: () => entryScreen.looseTracks(), waiting: () => entryScreen.waiting(), rowOf: filePath => document.querySelector(`.track-row[data-track-id="${tracks.ofFile(filePath)?.id}"]`) });
    const rowsBox = createTrackRowsBox({
        document, strings: STR, trackStore, titleOf: looks.title,
        roles: { html: (filePath, index) => trackRoles.html(filePath, index !== null ? looks.own(index) : ownColor(0)), stale: cells => trackRoles.stale(cells) },
        // The cursor spectra are drawn in each track's role colour: repaint them (without asking for slices) when a role changes.
        rolesChanged() { if (!compareView.spectraHeld()) cursorAnswers.repaint(); },
        pairReferenceButton: (trackId, channelIndex) => referenceButtonHtml(trackId, channelIndex, STR),
        audioHtml: trackAudioHtml,
        emptyText: () => (isSelectionMode ? sources.emptyText() : STR.emptyAllExcluded),
        choosePython: () => messaging.post({ type: 'select-python-environment' }),
    });
    const hintFooter = createHintFooter(document);
    const taskStatus = createTaskStatus(document, window, announce);
    const saving = createFileSaving(document, messaging, taskStatus);
    attachHoverHints(document, hintFooter);
    // The full data the steps view reads (R7): each read's answer, on its own requests.
    messaging.onMessage(function (msg) {
        // A read of a file changed since its track was analysed stops the track's lanes as any lane answer does.
        if (msg && 'trackIndex' in msg && 'staleSource' in msg && msg.staleSource) tracks.ofAnswer(msg.trackIndex, msg);
        if (msg && (regionPeaks.handle(msg) || filterResponses.handle(msg))) testBridge.publishAfterFrame();
        if (msg && bandAudio.handle(msg)) testBridge.publishAfterFrame();
    });
    messaging.onMessage(msg => { if (msg) takeSpectrum(msg); });
    // A track's file was written on disk (the host's watcher): its lanes are of the old version, so they stop and
    // offer to analyse again, as when a lazy answer comes back stale-source. A `current` notice came after the
    // analysis already read the new version: the tracks are of it and stay.
    messaging.onMessage(msg => { if (msg?.type === 'entry-source-changed' && msg.current !== true) tracks.fileWritten(msg.filePath); });
    messaging.onMessage(function (msg) {
        if (msg && pairPanel.handleMessage(msg)) testBridge.publishAfterFrame();
    });
    messaging.onMessage(function (msg) {
        if (!msg || msg.type !== 'python-environment-state') {
            return;
        }
        sources.showPython(pythonEnvironmentStateFromMessage(msg));
        if (stageMode?.active()) stageMode.paint();
    });
    testBridge.onActions(function (msg) {
        try {
            testActions.run(msg);
        }
        finally {
            testBridge.publishFor(msg.actionId);
            requestAnimationFrame(function () {
                testBridge.publishFor(msg.actionId);
            });
        }
    });
    const trackActions = createTrackActions({
        document, strings: STR, store: trackStore, tracks, selection, announce, say: sayHere,
        ask: none => { messaging.post({ type: 'analyze-selected-files', ...selection.nextRequest(analysis.session, none) }); sources.sayEmpty(); },
        count: () => sources.countListed(),
        leaving(record) {
            const { protocolIndex: trackIndex, result: { filePath } } = record;
            sounds.release(record.id, trackIndex);
            cursorAnswers.release(record);
            messaging.post({ type: 'release-track-detail', analysisId: analysis.now(), settingsSignature: currentSettingsSignature(), trackIndex, filePath });
            // A track taken off frees what the host holds for it, which may be why another row failed: those are asked again now.
            rowFailures.clear();
        },
        release: filePath => messaging.releaseSource(filePath),
        gone: filePath => entryScreen.trackRemoved(filePath),
        changed: () => entryScreen.tracksChanged(),
        changing: goingOn => comparison.changing(goingOn),
        offsetChanged() { regionInView.keepTimes(true); cursorAnswers.invalidate(); rowsBox.syncOffsets(); },
        syncShown: updateVisibility,
        redraw: scheduleRender,
        askAtCursor: () => cursorAnswers.schedule('immediate'),
    });
    // ── Build DOM ──
    const app = requiredElementById(document, 'app');
    app.innerHTML = buildLayout();
    sources.showPython(shownPython);
    attachEvents();
    // The help lists the keys of the view on show first: the entry table, the comparison (the track view's steps mode), or the lanes.
    installHelpOverlay(document, window, STR, () => {
        if (entryScreen.isOpen() || entryScreen.hasFocus()) return 'entry';
        return stageMode?.active() ? 'compare' : 'lanes';
    }, browserHost ? 'browser' : 'VS Code');
    const pressedPlay = createPressedPlay({
        sounds, tracks, region: regionInView, band: listenBand, redraw: scheduleRender,
        tableOpen: () => entryScreen.isOpen(),
        tiles() {
            const panel = tilePanel;
            return panel && {
                shown: arrangements.now() === 'tiles', playing: () => panel.playing(), play: filePath => panel.play(filePath), stopSound: () => panel.stopSound(),
                playPicture(filePath, at) { const row = entryScreen.recording(filePath); if (row) panel.playPicture(row, undefined, at, true); },
            };
        },
    });
    const chosenRecording = createChosenRecording({
        document, table: { pickedFile: () => entryScreen.pickedFile(), pickFile: (filePath, line) => entryScreen.pickFile(filePath, line) },
        showCompared: (filePath, line) => stageMode?.showCompared(filePath, line),
        pickedInTable: filePath => trendPanel?.pickedElsewhere(filePath),
        chose(filePath) { bottom.bar?.chose(filePath); bottom.controls?.sync(); }, marked: () => spectrumPanel.writeHeld(),
    });
    /** The arrangement on screen may be another one: the switch shows it, and the recordings travel to one a key or a button went to. */
    let arrangementLast: ArrangeStop | null = null;
    const arrangementSeen = (): void => {
        const now = arrangements.now(), other = now !== arrangementLast;
        arrangementLast = now;
        if (other) tilePanel?.pictureGone();
        if (now !== 'compare' && regionInView.event()) regionInView.show();
        arrange.travel?.noticed(); arrange.switcher?.sync(); arrange.ahead?.changed();
    };
    /** The folder was left over the window as the tiles. */
    let tilesLeft = false;
    /** The toolbar's button and the tiles' own. */
    const frequencyScalePressed = (): void => toggleFrequencyScale(document, STR, figures.frequencyScale(), next => {
        figures.setFrequencyScale(next);
        persistWebviewState({ frequencyScale: next });
        // A tile's picture is kept for one scale: the tiles ask for the other's.
        tilePanel?.refresh();
    });
    const findings = createPageFindings({ document, strings: STR, messaging, tracks, comparison, steps, saving, status: taskStatus, compareShown: () => compareView.shown(), entryScreen: () => entryScreen, stageMode: () => stageMode, takeOff: filePaths => trackActions.setShown(filePaths, false), redraw: scheduleRender, settings: { author: () => persistedWebviewState.findingAuthor, keep: persistWebviewState } });
    findings.mount();
    const keptComparisons = createKeptComparisons({
        document, strings: STR, comparison, steps, band: listenBand, selection, tracks, actions: trackActions,
        entry: () => entryScreen, stage: () => stageMode, status: taskStatus,
        arrangement: { now: () => arrangements.now(), goTo: stop => arrangements.goTo(stop as ArrangeStop) },
    });
    const removeKeptKeys = keptComparisons.attach();
    /** What is compared changed on any screen is an edit of the step bar's ↶ ↷ (#1487). */
    const comparedEdits = createComparedEdits({ window, strings: STR, comparison, changed: keptComparisons.beside.changed, stage: () => stageMode, moving: () => listenedFrame.moving() });
    const entryScreen = createEntryScreen({
        setListWidth: width => { const sidebar = document.getElementById('selection-sidebar'); if (sidebar) sidebar.style.width = `${width}px`; },
        narrowedChanged: () => trendPanel?.narrowedChanged(),
        painted: () => { keptComparisons.sync(); tilePanel?.rowsChanged(); chosenRecording.followTable(); arrangementSeen(); bottom.controls?.sync(); }, tileColumns: () => tilePanel?.columns() ?? null,
        // The table's small pictures: in the Web version too, whose Worker takes them behind all other work (staticHost.ts tileEntryFile), so that a comparison waits for one picture at most.
        thumbs: (...args: Parameters<TilePanel['thumbs']>) => tilePanel?.thumbs(...args),
        ...(browserHost ? { distributionDots: true } : { pictureTouched: (row: ThumbRow) => (layout.touchPlays ? tilePanel?.playPicture(row) : undefined) }), rowSound: { touchPlays: () => layout.touchPlays, play: (row, part) => { tilePanel?.playPicture(row, part); }, stop: () => tilePanel?.pictureGone(), playing: () => tilePanel?.playing() ?? null, part: () => tilePanel?.soundingPart() ?? null }, tileGrouped: () => tilePanel?.grouped() ?? false, tileBeside: (key: string, step: -1 | 1) => tilePanel?.beside(key, step) ?? null, closeTileLarge: () => tilePanel?.closeLarge() ?? false,
        document, figures, window, comparison,
        // (Not from the list beside the tracks, which is the table whatever arrangement was left.)
        showTable: () => { if (['trend', 'distribution', 'tiles'].includes(arrangements.now())) arrangements.goTo('table'); },
        steps,
        strings: STR,
        dock: document.getElementById('entry-dock'),
        foldList: folded => sources.fold(folded), inTracks: () => arrangements.now() === 'tracks', revealTrack: filePath => trackRoles.reveal(filePath),
        maximizedChanged(maximized) {
            // Beside the figures the folder is the list of names, whichever of its arrangements was left; back over the window it is that one again.
            if (maximized) { if (tilesLeft) tilePanel?.setOpen(true); tilesLeft = false; }
            else if (tilePanel?.isOpen()) { tilesLeft = true; tilePanel.left(); }
            // Under the maximized table the rest of the layout but the row at the top (its switch goes on to the others) takes neither Tab nor clicks.
            ['tree-resizer', 'selection-results-pane'].forEach(function (id) { document.getElementById(id)?.toggleAttribute('inert', maximized); });
            document.querySelector('#selection-sidebar > .panel-toggle')?.toggleAttribute('inert', maximized);
            // The list opened over the figures was for them: gone from them, it is folded again (with none shown it stays, sourcesPanel.ts offer).
            if (!maximized && !layout.listBeside && selection.paths.length) layout.setSidebarCollapsed(true);
            arrange.travel?.noticed();
            scheduleRender();
        },
        stepsChanged: () => scheduleRender(),
        shownTracks() {
            const shown = new Map<string, boolean>();
            selection.paths.forEach(function (filePath: string) {
                const record = tracks.ofFile(filePath);
                shown.set(filePath, !!record && record.runtime.hidden);
            });
            return shown;
        },
        setShown: (filePath, shown) => trackActions.setShown([filePath], shown), look: trackActions.look,
        setShownMany: (filePaths, shown) => trackActions.setShown(filePaths, shown),
        tracksStand: trackActions.stand, puttingBack: (stood, run) => keptComparisons.puttingBack(stood, run),
        play: pressedPlay.listed, playAtHand: () => bottom.bar?.playAtHand(), chose: filePath => bottom.bar?.chose(filePath),
        playing: sounds.soundingFile,
        findingsOf: filePath => findings.badges(filePath), findingWords: filePath => findings.words(filePath),
        recordingColor(filePath) {
            // As its track is drawn: its role's colour, else its own (undefined for a file not shown as a track).
            const trackId = trackStore.activeIds().find(id => trackStore.require(id).result.filePath === filePath);
            const index = trackId ? trackStore.protocolIndexForId(trackId) : null;
            return index !== null ? looks.colour(index) : undefined;
        },
        setHidden(filePath, hidden) {
            const record = tracks.ofFile(filePath);
            if (!record) return;
            record.runtime.hidden = hidden;
            if (hidden && (record.id === playback.trackId || record.id === playback.waitingTrackId)) playback.stop(record.id);
            updateVisibility();
            scheduleRender();
            cursorAnswers.schedule('immediate');
            entryScreen.tracksChanged();
        },
        post: message => messaging.post(message),
        loadSlots: () => persistedWebviewState.entrySlots,
        saveSlots: slots => persistWebviewState({ entrySlots: slots }),
        loadCsv: () => persistedWebviewState.entryCsv,
        saveCsv: csv => persistWebviewState({ entryCsv: csv }),
        loadRecipe: () => persistedWebviewState.entryRecipe,
        saveRecipe: recipe => persistWebviewState({ entryRecipe: recipe }),
        // New results or conditions: the compared tracks' pictures follow.
        compareChanged() { scheduleRender(); },
        openFiles: (filePaths, { stage }) => compareView.openFromTable(filePaths, stage),
        announce: sayHere,
        csvsRead: isRecording => { const before = selection.recount(isRecording); if (before !== null) sources.listed(before === 0); },
        recipeName: nameOfRecipe,
        saveFolder: (folder, files, said) => saving.sayOnceSaved(messaging.saveReportFolder(folder, files), said),
        download(csv, fileName) {
            saving.save({ name: fileName, csv }, STR.exportCsvDone);
        },
    });
    attachFrequencyScale(document, STR, figures.frequencyScale(), frequencyScalePressed);
    entryTitle = path => entryScreen.fileTitle(path);
    /**
     * The trend view of the folder table (trendPanel.ts): the host keeps the summary and answers `summary` (the VS Code
     * version: its extension, summaryHost.ts; the Web version: web/staticSummary.ts, #1475).
     */
    const trendScreen = document.querySelector<HTMLElement>('[data-entry-screen]');
    trendPanel = trendScreen
        ? createTrendPanel({ document, window, ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}), screen: trendScreen, strings: STR, figures, post: message => messaging.post(message), narrowed: () => entryScreen.narrowed(), timed: () => namesWithTime(entryScreen.trendFiles()), openChanged: () => arrangementSeen(), picked: (name, channel) => entryScreen.pickNamed(name, channel), fileOf: name => entryScreen.fileNamed(name) })
        : undefined;
    if (trendPanel) messaging.onMessage(trendPanel.follow);

    /**
     * The tile view of the folder table (tilePanel.ts): the host answers `tile` (the VS Code version: its extension,
     * pictures kept on disk; the Web version: staticHost.ts, pictures in the Worker's memory only, #993). Only the
     * VS Code version makes the rest of the pictures: the Web version is given no timers, so the tiles have no such line.
     */
    tilePanel = trendScreen
        ? createTilePanel({ document, ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}), screen: trendScreen, strings: STR, figures, post: message => messaging.post(message), rows: () => entryScreen.tileRows(), tools: key => entryScreen.tileTools(key), pick: key => entryScreen.pickRow(key), reveal: key => entryScreen.revealRow(key),
            say: text => { announce(text); messaging.post({ type: 'show-info', message: text }); },
            soundStarts: () => { const trackId = sounds.sounding(); if (trackId !== null) playback.stop(trackId, { keepCursor: true }); },
            touchPlays: () => layout.touchPlays,
            frame: createTileFrame({ offsetOf: filePath => tracks.offsetOf(filePath), comparison, band: listenBand, regionOff: () => regionInView.off(),
                clip: ask => bandAudio.clip(ask), paint: (...given) => pictureTouch.gestures.paint(...given), redraw: scheduleRender, pressed: bandMissed.pressed }),
            hint: on => { if (on) hintFooter.show(pictureTouch.tileHint()); else hintFooter.clearIfShowing(pictureTouch.tileHint()); },
            playingChanged: () => { sounds.syncFile(); entryScreen.under.soundMoved(); stageMode?.soundMoved(); }, soundMoved: () => { sounds.showTime(); entryScreen.under.soundMoved(); stageMode?.soundMoved(); }, besideEnded: key => entryScreen.under.soundEnded(key),
            openChanged: () => { arrangementSeen(); bottom.controls?.sync(); }, thumbsMost: LARGE_BASE, thumbsAudio: LARGE_BASE_S,
            after: (run, ms) => { const timer = window.setTimeout(run, ms); return () => window.clearTimeout(timer); },
            ...(browserHost ? {} : { timers: { setTimeout: (run: () => void, ms: number) => window.setTimeout(run, ms), clearTimeout: (id: number) => window.clearTimeout(id) } }) })
        : undefined;
    if (tilePanel) {
        messaging.onMessage(message => { if (message.type === 'entry-source-changed' && message.current !== true) bandAudio.drop(message.filePath); });
        messaging.onMessage(tileMessages(tilePanel));
    }

    const arrangements = createArrangements({
        strings: STR, comparison, tracks: trackStore, isTrack: filePath => tracks.isTrack(filePath), entry: entryScreen, trend: trendPanel, tiles: tilePanel,
        comparing: compareView.shown,
        openComparison: compareView.openFromTracks,
        showTracks: compareView.showTracks,
        openedFrom: compareView.openedFrom,
        forgetTilesLeft() { tilesLeft = false; },
    });
    /** Says a line where a press could not do what it names: to screen readers and in the hint footer. */
    function sayHere(text: string) { announce(text); hintFooter.show(text); }
    const pictureBasis = stageBasis(() => undefined, tracks.analysisOf, path => entryScreen.compareData().fileEpoch?.(path) ?? '');
    const nearest = createNearestRecording({ strings: STR, post: message => messaging.post(message), figures, basis: pictureBasis, members: (line, group) => entryScreen.basePaths(line ?? '', group), isBase: group => (group ? comparison.groupBase() : !comparison.slots()[0]), channel: entryScreen.stageChannel, seconds: lines => entryScreen.cost([...new Set(lines.map(fileOfKey))]).seconds,
        name: entryScreen.fileTitle, play: pressedPlay.near, say: sayHere, changed() { bottom.controls?.sync(); scheduleRender(); } });
    const bottomBar = bottom.bar = createBottomBar({
        document, strings: STR, say: sayHere, nearest, arrangement: arrangements.now, playback, band: listenBand, region: regionInView, comparison, layout, tracks: trackStore, recordOf: tracks.ofFile,
        entry: entryScreen, compare: () => stageMode, tiles: tilePanel, playingPath: sounds.playingFile, sounding: sounds.sounding, sharedTime: sounds.sharedTime, playInstead: sounds.playInstead, eventHeard: regionInView.event,
        chosen: chosenRecording.file, play: pressedPlay.listed, inList: filePath => !!entryScreen.recording(filePath),
        choose: (filePath, line) => chosenRecording.choose(filePath, 'bar', line),
        showTrack: filePath => trackActions.setShown([filePath], true),
        loop: () => regionInView.heardLoop(),
        heardChanged() {
            bottom.controls?.sync(); bandMissed.sync();
            spectrumPanel.draw();
            scheduleRender();
        },
        toggleFollow: toggleFollowCursor,
        topFrequency: tracks.topFrequency, redraw: scheduleRender,
    });
    bottom.controls = createBottomControls({
        document, strings: STR, ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}),
        keys: keyRouterFor(window), before: document.getElementById('app-footer'), state: bottomBar.state, act: bottomBar.act, synced: () => pendingSampleOpening?.sync(),
    });
    arrange.travel = createArrangeTravel({
        document, window, keys: keyRouterFor(window), rows: arrangements.rows, chosen: chosenRecording.file, compared: chosenRecording.file, tiles: () => (tilePanel ? { ...tilePanel.arranged(), beside: entryScreen.distributionWith('tiles') } : DEFAULT_TILES), tableBeside: () => entryScreen.distributionWith('table'), column: () => entryScreen.valueColumn(), overlaid: () => layout.stackSpectrograms, offset: file => tracks.offsets().get(file) ?? 0,
        nowhere: stop => (stop === 'trend' ? STR.trendNoLine : arrangements.refused(stop) ?? (stop === 'distribution' ? STR.dsDistEmpty : stop === 'compare' ? STR.arrangeNothingToCompare : stop === 'tracks' ? sources.emptyText() : '')),
        current: arrangements.now, moved: position => arrange.switcher?.place(position),
        nearing: stop => { if (entryScreen.isOpen()) entryScreen.previewConditions(stop === null || stop === 'tracks' || stop === 'compare' ? null : stop); },
        steers: event => !!(event.target instanceof Node && arrange.switcher?.element.contains(event.target)) || (event.type === 'keydown' && ['[', ']'].includes((event as KeyboardEvent).key)),
    });
    // The pictures it keeps are of the recordings as they were read: another folder, a calibration, other STFT settings or a file written again makes others.
    messaging.onMessage(message => { if (['directory-selection', 'entry-calibration-changed', 'reanalyze-start', 'entry-source-changed'].includes(message.type)) { arrange.travel?.forget(); arrange.ahead?.forget(); } });
    // The pictures of the first recordings in the table's order, had while the page rests: not in the Web version (its one
    // Worker would keep a comparison waiting behind them), and none where the pictures are turned off.
    if (tilePanel && !browserHost) {
        const panel = tilePanel, travel = arrange.travel;
        arrange.ahead = createAheadPictures({
            document, window, figures, words: { ...STR, range: rangePopoverStrings(STR) },
            rows: () => (entryScreen.isListed() && entryScreen.loaded() && entryScreen.picturesWanted() ? withinUnasked(entryScreen.tileRows().tiles) : []),
            has: key => travel.has(key), value: row => panel.pictureOf(row), ask: row => panel.askPicture(row), give: (key, canvas) => travel.give(key, canvas),
            busy: () => { const reading = selection.readProgress(tracks.isTrack); return !!reading && reading.read < reading.total; },
        });
    }
    arrange.switcher = createArrangeSwitch({
        document, window, strings: STR, keys: keyRouterFor(window), row: requiredElementById(document, 'selection-toolbar'), ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}),
        // The recordings travel from the arrangement on screen to the one gone to, through those between (arrangeTravel.ts).
        current: arrangements.now, goal: () => arrange.travel?.goal() ?? null, refused: arrangements.refused,
        // (Said once the arrangement has laid itself out and taken the keys, a frame or two on.)
        go: stop => arrange.travel?.go(stop, () => { arrangements.goTo(stop); window.requestAnimationFrame(() => window.requestAnimationFrame(() => arrange.switcher?.sync())); }), drag: position => arrange.travel?.drag(position),
        say(text, heard) { announce(text); hintFooter.show(heard ? '' : text); },
        // (The help, the analysis settings, an axis's range: `[` and `]` would leave it open over the next arrangement.)
        covered: pageLayout.covered,
    });

    if (state.entry && allSelectableFilePaths.length) {
        findings.opened(state.rootPath);
        entryScreen.open(allSelectableFilePaths, state.rootPath, false, state.folderCsv);
    }
    const compared = createComparedTracks({
        tracks: trackStore, comparison, entry: entryScreen, color: looks.colour, offsets: tracks.offsets, peakTrack: tracks.peakTrack,
        askPeak: (of, most) => regionPeaks.peak(of, most), epochOf: path => entryScreen.compareData().fileEpoch?.(path) ?? '',
    });
    // The steps the comparison runs are bounded by the tracks it compares, as its step bar is, not by every file of the table.
    const comparedRecipes = () => entryScreen.recipes({ channels: compared.channels(), sampleRate: compared.rate(), fastestRate: compared.fastest() });
    stageMode = createTrackStageMode({
        document, linearAxis: frequencyScalePressed,
        window,
        beside: { ...keptComparisons.beside, settle: comparedEdits.settle, missed: comparedEdits.missed, anywhere: () => !pageLayout.covered() },
        comparedChanged: line => chosenRecording.choose(fileOfKey(line), 'compare', line),
        lengthOf: filePath => { const own = tracks.ofFile(filePath)?.result; return own && !own.error ? { seconds: own.durationSeconds, rate: own.sampleRateHz } : undefined; },
        offsets: tracks.offsets,
        stackKept: { on: () => layout.stackSpectrograms, set: on => layout.setStackSpectrograms(on) }, stepsKept: { open: () => layout.stepsOpen, set: open => layout.setStepsOpen(open) },
        ...(typeof ResizeObserver === 'function' ? { ResizeObserver } : {}),
        strings: STR,
        post: message => messaging.post(message),
        figures,
        recipe: () => comparedRecipes(),
        // The comparison's lines are the slots' rows (#1027): two channels of one file in two slots are two lines.
        comparison,
        basePaths: (comparePath, group) => entryScreen.basePaths(comparePath, group),
        baseHeading: (comparePath, group, set, drawn) => entryScreen.baseHeading(comparePath, group, set, drawn),
        baseLeft: (comparePath, group) => entryScreen.baseLeft(comparePath, group),
        channelCount: path => entryScreen.channelCount(path),
        stageChannel: (path, comparePath, group) => entryScreen.stageChannel(path, comparePath, group),
        rowInfo: path => entryScreen.rowInfo(path),
        roleChip(line) {
            // The legend's label names the channel already: the chip says the role alone (a named chip has no colour of
            // its own). A line's role is its row's slot (#1027); a file's path, its file's.
            const slot = slotOfLine(comparison.slots(), line), role = slot !== undefined ? { slot } : trackRole(line);
            // The chip names the line (its row key), so its menu moves that row and not its file's first.
            return roleChipHtml(line, role, STR);
        },
        cost: lines => entryScreen.cost([...new Set(lines.map(fileOfKey))]),
        showCompared: () => entryScreen.showCompared(), listed: () => entryScreen.isListed(),
        setRole: (path, slot) => entryScreen.setTrackRole(path, slot),
        baseChoices: () => entryScreen.atFigure.baseChoices(),
        chooseBase: value => entryScreen.atFigure.chooseBase(value),
        openRecipe: () => recipeFiles.open(),
        batch: () => entryScreen.openBatch(),
        showLanes(visible) {
            const stacked = document.getElementById('stacked-wrap');
            if (stacked) stacked.style.display = visible ? '' : 'none';
        },
        recipeChanged: recipe => steps.edit(recipe),
        tracks: compared.lines,
        // A file chosen is read once its track is in (or failed): the host answers each analysis with it.
        tracksRead: () => ({ ...sources.progress(), text: sources.emptyText() }),
        sampleRate: compared.rate,
        fastestRate: compared.fastest,
        // A file's pictures are of its version and calibration (the track's analysis; the host's word of a change): a change asks them again.
        basis: pictureBasis, nearest,
        peak: compared.peak,
        filterGains: filterResponses.gains,
        stepFailed: (step, reason) => entryScreen.stepFailed(step, reason),
        channels: compared.channels,
        rerender: () => scheduleRender(),
        hint: text => hintFooter.show(text),
        notify: text => taskStatus(text, 'done'),
        busy: text => taskStatus(text, 'busy'),
        failed: text => taskStatus(text, 'failed'),
        saveFile: saving.save,
        inFront: () => !entryScreen.isOpen(),
        back: compareView.back,
        regionReached: regionInView.reached,
        play: pressedPlay.line, heard: createLineHeard({ isTrack: file => { const own = tracks.ofFile(file); return !!own && !own.runtime.hidden; }, touchPlays: () => layout.touchPlays, pressed: bandMissed.pressed, gestures: pictureTouch.gestures, rowOf: path => entryScreen.recording(fileOfKey(path)), panel: () => tilePanel }),
        playing: sounds.soundingFile,
        stopSound: bottomBar.stopWhatSounds, playAtHand: bottomBar.playAtHand,
        gestures: { ...pictureTouch.gestures, marked: findings.marked }, pictureHint: pictureTouch.pictureHint,
        listenThrough: pressedPlay.lineThrough,
        listenBand: () => listenBand.heard(),
        ...createComparisonReport({
            strings: STR, comparison, entry: entryScreen, offsets: compared.offsets, findings: findings.about,
            recipeName: nameOfRecipe,
            runRecipe: () => comparedRecipes()?.runRecipe,
            save: (folder, files, done, report) => { saving.sayOnceSaved(messaging.saveReportFolder(folder, files), saved => { if (report) pendingSampleOpening?.exported(); return done.replace('{name}', () => saved); }); },
            saveFile: (name, json, done) => { saving.save({ name, json }, done); },
            nothing: () => { taskStatus(STR.recipeSaveNoData, 'failed'); },
        }),
    });
    // The lanes' surface takes the shared plot gestures too; they act only in the steps mode.
    const stageSurface = document.getElementById('tracks-wrapper');
    if (stageSurface) stageMode.attach(stageSurface);
    trackRole = filePath => entryScreen.trackRole(filePath);
    // A role chip (a track's header, the comparison's legend) sets the entry table's slots; the track stays.
    attachRoleChips(document, {
        setRole(filePath, slot, from) { entryScreen.setTrackRole(filePath, slot, from); scheduleRender(); },
        others: slot => entryScreen.atFigure.othersFor(slot),
        choose(slot, value) { entryScreen.atFigure.chooseFor(slot, value); scheduleRender(); },
    }, STR);
    // Defer first render so the browser has time to calculate flex layout
    requestAnimationFrame(function () {
        renderAll();
        cursorAnswers.schedule('immediate');
        testBridge.publish();
        messaging.post({
            type: 'comparison-panel-ready',
            calibrationRevisions: trackStore.activeResults().map(function(result) {
                return {
                    filePath: result.filePath,
                    analysisRevision: result.analysisRevision || 0,
                };
            }),
        });
    });

    function buildLayout() {
        if (isSelectionMode) {
            return sources.layoutHtml(buildResultsPane(sources.emptyText()));
        }
        // (Files opened by themselves: no file buttons, and the row at the top is the switch's alone.)
        return '<div id="selection-toolbar"></div>' + buildResultsPane(STR.emptyAllExcluded);
    }
    function rebuildResultsPane() {
        const stacked = document.getElementById('stacked-wrap');
        if (stacked) {
            rowsBox.rebuild(stacked);
        }
        updateVisibility();
        rowsBox.syncOffsets();
        sounds.syncButtons();
        layout.invalidateCanvasSizes();
    }
    function buildResultsPane(emptyMessage: string) {
        return resultsPaneHtml({
            tracksHtml: rowsBox.html(),
            toolbarHtml: buildToolbar(),
            audioHtml: rowsBox.audioHtml(),
            emptyMessage,
            samples: samplesOffered,
            axisWidth: AXIS_W,
            spectrumBandsPerOctave: spectrumBands.now(),
            spectrumCollapsed: layout.spectrumCollapsed,
            peakMarks: spectrumPanel.peaksMarked(),
        }, STR);
    }
    function buildToolbar() {
        return toolbarHtml({
            exports: !isSelectionMode,
            linkScales: linkedScales.on(),
            frequencyScale: figures.frequencyScale(),
        }, STR);
    }
    // ── Rendering ──
    function renderAll() {
        pairPanel.sync();
        emitSpectrumZoom();
        rowsWindow.sizeRuler();
        // The comparison hides the ruler (and the spectra, below): what is not on screen is not drawn.
        if (!compareView.shown()) rowsWindow.drawRuler();
        renderStackedTracks();
        // Back from the comparison: the spectra are drawn from what is held, and the cursor's slices asked for if missing.
        if (compareView.takeSpectra()) { refreshSpectrumViews(); cursorAnswers.schedule('interactive'); }
        rowsBox.syncRoles(); trackRoles.drawn();
        rowsBox.syncSourceChanged();
        updateVisibility();
        rowsBox.syncOffsets();
        emitWaveformZoom();
        chosenRecording.mark();
        arrangementSeen();
        bottom.controls?.sync();
        findings.sync();
    }
    function renderStackedTracks() {
        linkedScales.forgetPeaks();
        const tracksWrapperEl = document.getElementById('tracks-wrapper');
        if (tracksWrapperEl && stageMode && !tracksWrapperEl.contains(stageMode.root)) tracksWrapperEl.prepend(stageMode.root);
        const ruler = document.getElementById('ruler-row');
        if (ruler) ruler.style.display = compareView.shown() ? 'none' : '';
        if (compareView.shown()) {
            // The lanes draw the chosen step's Frames; their spectrograms are hidden (CSS).
            stageMode?.paint();
            showRows();
            return;
        }
        rowsBox.syncErrors();
        showRows();
    }
    /** scheduleCursorRender's pass: the lanes renderStackedTracks would draw, with only their cursor-following layers. */
    function renderCursorLayers() {
        // The steps view draws its own plots; a pass that also has to show the spectra again is a full one.
        if (compareView.shown() || compareView.spectraHeld()) {
            renderAll();
            return;
        }
        rowsScreen.marks();
    }
    function updateVisibility() {
        regionInView.keepTimes(false);
        rowsBox.syncNames();
        rowsBox.syncShown();
    }
    // ── Events ──
    function attachEvents() {
        // The comparison's lanes, spectrum and keys live as long as the page, which is never torn down while it is
        // shown: their disposers (the clean-up promise of attachPlotInteraction and keyRouter) are held here.
        let releasePage = (): void => undefined;
        const holdForPage = (dispose: () => void): void => { const before = releasePage; releasePage = () => { before(); dispose(); }; };
        holdForPage(() => { arrange.ahead?.dispose(); arrange.travel?.dispose(); arrange.switcher?.dispose(); removeKeptKeys(); comparedEdits.dispose(); });
        holdForPage(() => bottom.controls?.dispose());
        if (isSelectionMode) {
            sources.attach();
        }
        const tracksWrapper = requiredElementById(document, 'tracks-wrapper');
        // Lanes scrolled into view are drawn then.
        tracksWrapper.addEventListener('scroll', function () { scheduleRender(); cursorAnswers.schedule('scroll'); }, { passive: true });
        const toolbarHandlers = { onAction: handleToolbarAction };
        attachToolbarActions(document.getElementById('toolbar'), toolbarHandlers);
        conditionBar.attach();
        holdForPage(() => conditionBar.dispose());
        for (const id of ['ruler-spacer', 'spectrum-zoom-toolbar', 'spectrum-section-header', 'spectrum-overlay-header', 'sample-note', 'left-out-note']) attachToolbarActions(document.getElementById(id), toolbarHandlers);
        document.getElementById('spectrum-section-header')?.addEventListener('click', function (e) {
            const target = eventTarget(e);
            if (layout.spectrumCollapsed && !(target && typeof target.closest === 'function' && target.closest('[data-action]'))) {
                layout.setSpectrumCollapsed(false);
            }
        });
        pageLayout.syncSpectrumHeader();
        holdForPage(attachClosingKeys(keyRouterFor(window), {
            document, layout, frame: listenedFrame, playback, covered: pageLayout.covered,
            foldList: () => sources.act('toggle-selection-sidebar'),
            endZoomDrag: zoomDrag.end,
            restoreSpectrum: () => layout.setSpectrumMaximized(false),
        }));
        attachExclusiveMenus(document.getElementById('toolbar'));
        attachHeightResizeListeners(
            heightResize,
            [tracksWrapper, document.getElementById('spectrum-section')],
            document,
            window,
        );
        holdForPage(attachTrackRowEvents({
            document, strings: STR, rows: tracksWrapper, tracks: trackStore, playback, trackOf: tracks.fromElement, indexOf: tracks.indexFromElement,
            offsetSeconds: index => tracks.runtimeAt(index).offsetSeconds,
            setOffset: trackActions.setOffset, moveTrack: trackActions.moveBy, stepTrack: trackActions.step, reorder: trackActions.reorder, removeTrack: trackActions.remove, keepTrack: trackActions.keep,
            choose: filePath => chosenRecording.choose(filePath, 'tracks'),
            clearBand: () => listenBand.set(null),
            clearLoop: () => { regionInView.setLoop(null); scheduleRender(); },
            zoomToLoop: rowsWindow.toSelection,
            // Every track is analysed again (unchanged ones keep their version).
            readChanged: () => spectrogram.reanalyze(STR.reanalyzingChanged),
            calibrate: (trackId, index) => { vscode.postMessage(calibrationRequest(index, trackStore.require(trackId).result)); },
            togglePairReference(trackId, channel) {
                pairPanel.toggleReference(trackId, channel);
                // Its result (transfer function, phase, γ²) is drawn in the dock: a folded dock opens.
                if (layout.spectrumCollapsed) layout.setSpectrumCollapsed(false);
            },
            hint: text => hintFooter.show(text),
        }));
        // The rows are Figures and answer their own gestures (screens/trackRows.ts). What is left to the shared plot
        // gestures here is the rows' one time axis: the ruler's range (a double-click on it; where it has none, the zoom
        // is reset) and the wheel on the ruler and beside the rows (their headers). In the steps mode the time axis is
        // out of sight and answers nothing.
        holdForPage(attachPlotInteraction(tracksWrapper, document, '#ruler-canvas', {
            locate: () => null,
            pointOn: () => ({ fx: 0.5, fy: 0.5 }),
            window: () => ({ x: waveformView.timeRange(), y: FULL_PLOT_WINDOW.y }),
            setWindow: (_plot, next) => rowsWindow.setTime(next),
            wheelAt: rowsWindow.wheelAt,
            hover: () => undefined,
            clearHover: () => undefined,
            stepFrom: () => null,
            showBox: () => undefined,
            hideBox: () => undefined,
            openAxisRange: (_hit, clientX, clientY) => rowsWindow.openTimeRange(clientX, clientY),
            axes: {
                selector: '#ruler-canvas',
                locate: axis => (compareView.shown() ? null : { plot: axis, point: { fx: 0.5, fy: 0.5 }, axis: 'x' }),
            },
        }));
        attachPanelEdges({
            document, rows: tracksWrapper, layout, foldSpectrum: next => layout.setSpectrumCollapsed(next), setSpectrumHeight: pageLayout.setSpectrumHeight, spectrumHeightMost: pageLayout.spectrumHeightMost,
            pair: { get split() { return pairPanel.split; }, setSplit: share => pairPanel.setSplit(share), min: PAIR_SPLIT_MIN, max: PAIR_SPLIT_MAX },
            list: sources,
        });
        const layoutElementIds = ['tracks-wrapper', 'ruler-row', 'spectrum-overlay-wrap', 'pair-spectrum-plot'];
        installLayoutResizeHandling(window, document, layoutElementIds, function () {
            if (layout.setPageWidth(window.innerWidth)) sources.offer();
            // A shrinking window takes its height from the tracks first, so give them back their strip.
            if (!layout.spectrumCollapsed && !layout.spectrumMaximized && layout.spectrumOverlayHeight > pageLayout.spectrumHeightMost()) {
                pageLayout.setSpectrumHeight(layout.spectrumOverlayHeight);
            }
            scheduleRender();
            cursorAnswers.schedule('interactive');
        }, typeof ResizeObserver === 'function' ? ResizeObserver : undefined);
        watchTheme(document, isLightTheme, light => {
            useLightRoleColors(light);
            useLightLevelColors(light);
            document.querySelectorAll('.track-header .track-roles').forEach(function (cells) { cells.removeAttribute('data-role'); });
            rowsBox.syncRoles();
            trendPanel?.themeChanged();
            arrange.travel?.forget();
            arrange.ahead?.forget();
            scheduleRender();
            cursorAnswers.schedule('interactive');
        });
        sounds.attach();
        sounds.syncButtons();
        // A focused row's canvas says the keys that move its time cursor.
        attachFocusHint(tracksWrapper, '.track-row-figure canvas', hintFooter, STR.cursorHelpKeys);
        const firstLine = { 'stage-delta-read': STR.hintStageConclusionRead, 'stage-delta-show': STR.hintStageDeltaShow, 'stage-delta-listen': STR.hintStageDeltaListen, 'stage-delta-listen-base': STR.hintStageBaseListen };
        for (const [action, hint] of Object.entries(firstLine)) attachFocusHint(tracksWrapper, `[data-action="${action}"]`, hintFooter, hint);
        holdForPage(attachTrackKeys(keyRouterFor(window), {
            document, act: handleToolbarAction, playAtHand: () => bottom.bar?.playAtHand(),
            spanSeconds: () => trackStore.globalSpan().spanSec, zoom: waveformView,
            moveCursorBy: norm => cursorPlace.move(viewState.cursor + norm),
            askAtCursor: () => cursorAnswers.schedule('immediate'),
        }));
        // カーソル時刻のパワースペクトルのホバーとキーボード
        (function attachSpectrumCursorEvents() {
            // The cursor spectrum's gestures, marks and readout are its Figure's (screens/tracksFigure.ts).
            pairPanel.attach();
        })();
    }
    function toggleFollowCursor() {
        playback.setFollow(!playback.follow);
        scheduleRender();
    }
    function handleToolbarAction(action: string) {
        const toolbarActions: Record<string, () => void> = {
            'open-file': () => messaging.post({ type: 'select-target', targetKind: 'file' }),
            'open-folder': () => messaging.post({ type: 'select-target', targetKind: 'directory' }),
            'select-python-environment': () => messaging.post({ type: 'select-python-environment' }),
            'content-waveform': compareView.showTracks, 'tracks-drop-loose': () => entryScreen.dropLoose(),
            'content-stage': compareView.openFromTracks,
            'zoom-in': rowsWindow.zoomIn,
            'zoom-out': rowsWindow.zoomOut,
            'zoom-reset': rowsWindow.reset,
            'spec-zoom-in': () => spectrumPanel.screen()?.zoomKey('in'),
            'spec-zoom-out': () => spectrumPanel.screen()?.zoomKey('out'),
            'spec-zoom-reset': () => spectrumPanel.screen()?.zoomKey('reset'),
            'spectrum-fft': () => spectrumBands.set(0),
            'spectrum-octave-1': () => spectrumBands.set(1),
            'spectrum-octave-3': () => spectrumBands.set(3),
            'toggle-spectrum-panel': () => layout.setSpectrumCollapsed(!layout.spectrumCollapsed),
            'toggle-spectrum-maximize': () => layout.setSpectrumMaximized(!layout.spectrumMaximized),
            'toggle-follow-cursor': toggleFollowCursor,
            'link-scales': linkedScales.toggle,
            'frequency-scale': frequencyScalePressed,
            'peak-marks': () => spectrumPanel.togglePeakMarks(),
            'spectrum-hold': () => spectrumPanel.holdLine(),
            'spectrum-hold-clear': () => spectrumPanel.releaseLine(),
            'harmonics-clear': () => spectrumPanel.clearHarmonics(),
            'listen-band-clear': () => listenBand.set(null),
            'zoom-drag': zoomDrag.toggle,
            'touch-plays': () => layout.setTouchPlays(!layout.touchPlays),
            'sample-note-close': () => pendingSampleOpening?.close(),
            'left-out-close': () => { sampleNote.leftOut(null); entryScreen.notAdded([]); }, 'left-out-room': () => { sampleNote.leftOut(null); entryScreen.makeRoom(); },
            'sample-answer': () => pendingSampleOpening?.answer(),
            'zoom-to-selection': rowsWindow.toSelection,
            'save-recipe': () => recipeFiles.save(),
            'export-png': () => exports.png(),
            'export-csv': () => exports.csv(),
            'export-wav': () => exports.wavLoop(),
            'export-report': () => exports.report(),
            'export-pair-png': () => exportPair('png'),
            'export-pair-csv': () => exportPair('csv'),
            'stage-png': () => stageMode?.exportFigure('png'),
            'stage-report': () => stageMode?.report(),
            'entry-batch': () => entryScreen.openBatch(),
            'entry-export-csv': () => entryScreen.exportTable(),
            'entry-export-notes': () => entryScreen.exportNotes(),
        } satisfies Record<GlobalShortcutAction, () => void> & Record<string, () => void>;
        if (Object.prototype.hasOwnProperty.call(toolbarActions, action)) {
            toolbarActions[action]();
        }
    }
    function setHeight(kind: HeightKind, value: number): void {
        if (kind === 'track') layout.setTrackHeight(value); else pageLayout.setSpectrumHeight(value);
    }
    function disableFollowCursor() {
        playback.setFollow(false);
    }
    function renderEveryLane() {
        shownRows.every(renderStackedTracks);
        // The analysis window band drawn on each lane comes from its cursor spectrum: lanes out of view ask for theirs too.
        if (!compareView.shown()) cursorAnswers.askEvery();
    }
    const exports = createTrackExports({
        document, window, strings: STR, messaging, saving, announce, taskStatus, trackStore, titleOf: looks.title,
        cursor: () => viewState.cursor,
        loop: () => viewState.loop,
        drawEveryRow: renderEveryLane,
        rowsBusy: () => rowsScreen.busy(),
        openRequestIds: () => cursorAnswers.openRequestIds(),
        cursorFigure: () => spectrumPanel.screen(),
        askCursorSpectra: () => askEverySpectrum(viewState.cursor),
        drawCursorSpectrum: () => spectrumPanel.draw(),
    });
    const exportPair = createPairExports({ strings: STR, panel: pairPanel, saving, taskStatus, redraw: scheduleRender });
    const recipeFiles = createRecipeFiles({
        document, strings: STR, messaging, taskStatus,
        shownRecordings: () => tracksForRecipe(trackStore),
        timeline: () => ({ ...trackStore.globalSpan(), empty: !trackStore.activeIds().length }),
        pair: () => pairPanel.sources(),
        bandsPerOctave: spectrumBands.now,
        showComparison() { if (!compareView.shown()) compareView.openFromTracks(); },
        use(recipe, said, region, name) {
            if (stageMode) stageMode.openRecipe(recipe, said, region, name);
            else { steps.edit(recipe); if (region) comparison.setRegion(region); }
        },
    });
    const waveformRangePopover = installRangePopover(document, {
        rootId: 'waveform-range-popover',
        badgeId: 'wave-range-axis-badge',
        idPrefix: 'wave-range',
        strings: rangePopoverStrings(STR),
        position: positionPopover,
    });
    function refreshSpectrumViews() {
        // The comparison hides the spectrum panel; it is drawn again on leaving it.
        if (!compareView.shown()) {
            spectrumPanel.draw();
        }
        pairPanel.render();
        emitSpectrumZoom();
        spectrumPanel.writeCursorTime();
    }
    const spectrogram = createSpectrogramControls({
        document, strings: STR, store: spectrogramSettings, announce,
        post: message => messaging.post(message),
        forgetBand: () => rowsWindow.forgetBand(),
        retryRows: () => rowFailures.clear(),
        forgetAnswers() { cursorAnswers.invalidate(); regionPeaks.clear(); },
        redraw() { scheduleRender(); cursorAnswers.schedule('immediate'); },
        published: () => testBridge.publishAfterFrame(),
    });
    const testActions = createTestActions({
        document,
        press(action) { if (!sources.act(action)) handleToolbarAction(action); },
        known: id => trackStore.protocolIndexForId(id) !== null,
        trackAt: tracks.idAt,
        indexOf: tracks.indexOf,
        moveTrack: trackActions.moveBy,
        setTrackOffset: trackActions.setOffset, removeTrack: trackActions.remove,
        setCursor: cursorPlace.settle,
        setLoop: regionInView.setLoop,
        setFilesShown: trackActions.setShown,
        showAllFiles: () => trackActions.select(allSelectableFilePaths, true),
        hideAllFiles: trackActions.hideAll,
        setHeight, heightResize,
        settings: spectrogram.popover,
        setSpectrogramDisplay: spectrogram.setDisplay,
        exportFigure: kind => stageMode?.exportFigure(kind),
    });
    const testSnapshots = createTestSnapshots({
        document, trackStore, firstTrack: () => tracks.idAt(0), waveformView, spectrumPanel, rowsScreen, spectrogramSettings, layout,
        cursor: () => viewState.cursor,
        contentType: () => compareView.shown() ? 'stage' : 'waveform',
        audioContext: sounds.contextState,
        screens: () => ({
            spectrumBandsPerOctave: spectrumBands.now(),
            spectrogramFrequencyView: rowsWindow.band(),
            entry: entryScreen.snapshot(),
            comparison: stageMode?.snapshot() ?? null,
            lastPlayRejection: playback.lastPlayRejection,
        }),
    });
    /** A sample set just opened shows what it was made to show (sampleOpening.ts), with the controls' own setters. */
    const sampleOpening = createPageSampleOpening({ document, strings: STR, compareView, trackActions, entryScreen, selection, store: trackStore, tracks, layout, pair: pairPanel, moveCursor: cursorPlace.settleAt, spectrum: spectrumPanel, view: viewState, note: sampleNote, comparison, arrangements, sounds, band: listenBand });
    pendingSampleOpening = sampleOpening;
    const hostResults = createHostResults({
        strings: STR, store: trackStore, selection, sources, announce, redraw: scheduleRender, busy: spectrogram.setBusy,
        forgetChoices() { chosenRecording.forget(); comparison.forgetRegion(); comparison.quietly(() => listenBand.set(null)); },
        // A host drops a request whose source was cleared, so waiting for its answer would block every later cursor spectrum.
        forgetAnswers() { cursorAnswers.invalidate(); cursorAnswers.abandon(); heldSpectrum.abandon(); },
        renewed() { analysis.next(); regionPeaks.clear(); },
        rebuild(reordered) {
            sounds.letGoneStop();
            rebuildResultsPane();
            if (reordered) sounds.replaceAll(() => rowsBox.audioHtml());
            regionInView.keepTimes(false);
            cursorPlace.showNow();
        },
        leftOut(filePaths, text, full) { if (selection.passing !== null && filePaths.includes(selection.passing)) { sayHere(STR.entryChosenOnly.replace('{name}', entryTitle(selection.passing))); selection.lookAt(null); } entryScreen.notAdded(filePaths, full); sampleNote.leftOut(text); trackRoles.drawn(); },
        updated() { keptComparisons.settle(); entryScreen.tracksChanged(); scheduleRender(); cursorAnswers.schedule('immediate'); testBridge.publishAfterFrame(); },
    });
    messaging.onMessage(function (msg) {
        if (!msg) return;
        if (msg.type === 'sample-opening') {
            sampleOpening.begin(msg);
            return;
        }
        // Whatever else came (an analysis, a picture's answers) may be what an opening waits for.
        queueMicrotask(() => sampleOpening.progress());
        if (msg.type === 'directory-selection') {
            // Another folder (or the list cleared): an opening still on its way, and its note, were for the one before.
            sampleOpening.close();
            if (msg.entry || !msg.filePaths.length) { findings.opened(msg.rootPath); keptComparisons.opened(); comparedEdits.forget(); }
            hostResults.listed(msg.filePaths, msg.rootLabel ?? msg.rootPath, !!msg.entry);
            // A folder opens on the entry table; files listed beside it (added, dropped) join its "added files" group.
            if (msg.entry && msg.filePaths.length) entryScreen.open(msg.filePaths, msg.rootPath, false, msg.csv);
            else entryScreen.addFiles(msg.filePaths);
            return;
        }
        longComputations.received(msg);
        arrange.ahead?.received(msg);
        if (figures.handle(msg) || nearest.handle(msg)) return;
        // A comparison scan the entry table asked for (re-measuring a fixed Δ) goes to the entry table.
        if (stageMode?.handle(msg) || entryScreen.handle(msg)) {
            return;
        }
        hostResults.received(msg, isSelectionMode);
    });
    ensureCalibrationStyles(document);
}

