/**
 * Why a place is listed, in one of two kinds:
 * - notAnswer: it holds no answer (a request on its way, a drawing, a listener, a constant, the user's choice);
 * - inLayer: it is the layer's own implementation or goes through the store (its key and states are the store's).
 * There is no third kind: a place that keeps answers with key rules of its own is moved onto the store, never listed.
 */
export type ListedKind = 'not-answer' | 'in-layer';
export interface Listed { readonly kind: ListedKind; readonly why: string }
const notAnswer = (why: string): Listed => ({ kind: 'not-answer', why });
const inLayer = (why: string): Listed => ({ kind: 'in-layer', why });

/** How many answer sources may keep timers of their own (SCHEDULING_OWNERS): it only goes down. */
export const SCHEDULING_OWNERS_CEILING = 2;

/**
 * The collections outside answerStore.ts that outlive a call and hold no answer (answerStoreBoundary.test.ts), each
 * with what it holds instead. The list only shrinks: a cache of answers is never added here, it is moved onto the store.
 */
export const NOT_ANSWERS: Record<string, Listed> = {
    // ── Requests on their way (routing: which callback or screen an answer goes to, never the answer) ──
    'src/webview/runtime/common/hostRequests.ts#known': inLayer('requests on their way by id (which slot an answer is for)'),
    'src/webview/runtime/common/hostRequests.ts#current': inLayer('each slot\'s current request id'),
    'src/webview/runtime/compare/nearestRecording.ts#asked': notAnswer('the large base groups the user asked to have read for the recording nearest to their median'),
    'src/webview/runtime/compare/nearestRecording.ts#again': inLayer('the keys (the store\'s) of the answers asked once more after the backend had let go what they are of'),
    'src/webview/runtime/compare/nearestRecording.ts#files': notAnswer('which file each key of one request is of, until its answer comes'),
    'src/webview/runtime/compare/nearestRecording.ts#keys': notAnswer('the keys one request declares, until its answer comes'),
    'src/webview/runtime/compare/stageSource.ts#needed': inLayer('the keys of the specs read since the comparison last started to draw: whose answers the store never lets go'),
    'src/webview/runtime/compare/stageSource.ts#refused': inLayer('the keys (the store\'s) of the answers last refused for the memory: asked again after the store\'s pause, but not waited for, and whether the picture on show reads each'),
    'src/webview/runtime/findings/findingsPanel.ts#given': notAnswer('verdicts on their way to the host by request id: what the person pressed, shown until the file\'s answer comes'),
    'src/webview/runtime/findings/findingsPanel.ts#sent': notAnswer('request ids of findings written, changed or taken away, until the host answers each: which answers are the page\'s own'),
    'src/webview/runtime/common/regionPeak.ts#waiting': notAnswer('region peaks on their way by request id: the callback each answer goes to (the answers are kept in the store beside it)'),
    'src/webview/runtime/tracks/pageKeys.ts#held': notAnswer('the disposers of the key contexts, for the page\'s end'),
    'src/webview/runtime/tracks/spectrumRequestScheduler.ts#desired': notAnswer('the latest cursor-spectrum request wanted per track, not yet sent'),
    'src/webview/runtime/entry/entryRedraw.ts#pending': notAnswer('redraws asked for this frame'),
    'src/webview/runtime/entry/entryRedraw.ts#afterwards': notAnswer('callbacks to run after this frame\'s redraws'),
    'src/webview/runtime/web/staticHost.ts#pendingTreePaths': notAnswer('folder paths whose listing is being read'),
    'src/webview/runtime/web/staticHost.ts#wanted': notAnswer('the files the page asked for as tracks, until its turn comes'),
    'src/webview/runtime/entry/entryHeaders.ts#asked': notAnswer('the version of each file whose header is being read, which its answer is kept under'),

    // ── Listeners ──
    'src/webview/runtime/common/layoutSettings.ts#listeners': notAnswer('layout change listeners'),
    'src/webview/runtime/playback/playbackController.ts#listeners': notAnswer('playback change listeners'),
    'src/webview/runtime/playback/playbackController.ts#clips': notAnswer('the band clip each audio element plays instead of its recording (an address to play and where it is in the file), and the recording\'s own address to put back'),
    'src/webview/runtime/playback/bandAudio.ts#kept': notAnswer('the last sound made through the band for each recording, to play: an address (blob: in the browser version, the host\'s file in VS Code) and where it is in the file, no value shown; dropped when the band changes'),
    'src/webview/runtime/playback/bandAudio.ts#ofHost': notAnswer('the clips that are files of the host, by address: the request to name when the page is done with one'),
    'src/webview/runtime/common/hostMessaging.ts#saving': notAnswer('exported files on their way to disk by request id: the promise each answer settles'),
    'src/webview/runtime/playback/bandAudio.ts#waiting': notAnswer('band clips on their way by request id: the promise each answer settles'),
    'src/webview/runtime/common/runtimeEvents.ts#listeners': notAnswer('runtime event listeners'),
    'src/webview/runtime/web/staticHost.ts#inboundListeners': notAnswer('host message listeners'),
    'src/webview/runtime/web/staticHost.ts#waiting': notAnswer('the Worker tasks waiting their turn (loads, scans, figure requests), not their answers'),
    'src/webview/panels/ComparisonPanel.ts#testMessageDisposables': notAnswer('test bridge listeners per panel, to dispose'),

    // ── What is on screen: canvases, drawings, marks, zoom and gestures ──
    'src/webview/runtime/entry/entryRuntime.ts#written': notAnswer('the text last written into each element, to skip unchanged writes'),
    'src/webview/runtime/common/bottomControls.ts#written': notAnswer('the region and band last written into the fields under Details, to set them unrounded'),
    'src/webview/runtime/common/layoutSettings.ts#canvasSizes': notAnswer('each canvas\'s last size'),
    'src/webview/runtime/arrange/arrangeTravel.ts#kept': notAnswer('copies of the pictures drawn on the page, one per recording, moved between the arrangements\' places: a drawing, no value read from it; let go when the pictures are no longer the recordings\' (another folder, version, calibration or theme)'),
    'src/webview/runtime/arrange/arrangeTravel.ts#geometry': notAnswer('where each arrangement\'s rows, tiles and lanes stand on the page during a move'),
    'src/webview/runtime/arrange/arrangeTravel.ts#stops': notAnswer('each recording\'s place in each arrangement during a move'),
    'src/webview/runtime/arrange/arrangeTravel.ts#texts': notAnswer('names cut to the width they are drawn in (at most 2000)'),
    'src/webview/runtime/arrange/arrangeTravel.ts#rows': notAnswer('the recordings as the arrangements place them during a move, with the second sheet of a track in the docked list'),
    'src/webview/runtime/arrange/arrangeGeometry.ts#docks': notAnswer('where the list docked beside the tracks stood when it was last on the page, at each of its widths'),
    'src/webview/runtime/compare/filterCurve.ts#handles': notAnswer('the handles on the page, one per cutoff of the filter whose settings are open'),
    'src/webview/runtime/compare/filterCurve.ts#at': notAnswer('how high each handle stands on the curve on screen: the drawing kept until the next curve is in'),
    'src/webview/runtime/steps/stepBar.ts#typed': notAnswer('what is typed in the open form, put back into the form drawn anew'),
    'src/webview/runtime/compare/aheadPictures.ts#UNANSWERED': notAnswer('the types of message that no answer names'),
    'src/webview/runtime/compare/aheadPictures.ts#STREAMED': notAnswer('the types of answer that come in parts'),
    'src/webview/runtime/compare/aheadPictures.ts#others': notAnswer('the requests of the rest of the page on their way by id, with when each was posted: the page is at rest while there is none'),
    'src/webview/runtime/compare/aheadPictures.ts#own': notAnswer('its own request on its way by id (the answer is the tile panel\'s, kept in the store)'),
    'src/webview/runtime/compare/aheadPictures.ts#without': notAnswer('the rows not to ask a picture for again, until what the pictures are made from changes'),
    'src/webview/runtime/arrange/arrangeGeometry.ts#bars': notAnswer('the height of each arrangement\'s row of conditions as last seen'),
    'src/webview/runtime/arrange/arrangeGeometry.ts#dots': notAnswer('an empty list: where dots stand is not known before the distribution is drawn'),
    'src/webview/runtime/arrange/arrangeGeometry.ts#kept': notAnswer('where each arrangement\'s parts stood when it was last on the page, with the window\'s size then'),
    'src/webview/shell/keyRouter.ts#contexts': notAnswer('keyboard contexts in focus order'),
    'src/webview/shell/levelColours.ts#listeners': notAnswer('the Figures to paint again when the theme switches the level palette'),

    // ── Audio ──
    'src/webview/runtime/playback/audioFade.ts#routes': notAnswer('audio nodes per media element'),
    'src/webview/runtime/playback/audioFade.ts#ramps': notAnswer('gain ramps per audio parameter'),
    'src/webview/runtime/playback/audioFade.ts#pendingPauses': notAnswer('pauses waiting for a fade to end'),

    // ── The user's choices and the files open ──
    'src/webview/runtime/entry/rowNotes.ts#excluded': notAnswer('rows the user took off'),
    'src/webview/runtime/compare/keptComparisons.ts#wanted': notAnswer('the time offsets of the comparison gone back to, by file, until its recordings are tracks again'),
    'src/webview/runtime/compare/comparedSets.ts#byLine': notAnswer('the recordings of each condition compared, by its line, made for one paint'),
    'src/webview/runtime/compare/comparedSets.ts#unread': notAnswer('the conditions\' recordings whose file could not be read, made for one paint'),
    'src/webview/runtime/entry/entryLines.ts#open': notAnswer('which conditions of the table are opened to their recordings'),
    'src/webview/runtime/entry/entryLines.ts#seen': notAnswer('which conditions the table has listed before: one new to it is opened'),
    'src/webview/runtime/entry/entryLines.ts#kept': notAnswer('a condition as a line of the table, by its key, made again when the rows or the filters are'),
    'src/webview/runtime/entry/entrySets.ts#sets': notAnswer('the sets of recordings the user made: a name and the keys of its rows'),
    'src/webview/runtime/entry/entryBasePicker.ts#ticked': notAnswer('the recordings ticked for the base, by their files'),
    'src/webview/runtime/entry/entryLines.ts#of': notAnswer('the recordings of each condition of the pool as it is, made again when that is another'),
    'src/webview/runtime/entry/entryRuntime.ts#excluded': notAnswer('no row: the list of the rows taken off leaves none of them out'),
    'src/webview/runtime/entry/rowNotes.ts#memo': notAnswer('the user\'s memo per row'),
    'src/webview/runtime/entry/entryRuntime.ts#byKey': notAnswer('the table\'s rows by key, made again when the rows are'),
    'src/webview/runtime/entry/entryRuntime.ts#filtered': notAnswer('rows the filter keeps, made again on each filter change'),
    'src/webview/runtime/common/selectionSync.ts#hostSelection': notAnswer('the files the host has selected'),
    'src/webview/runtime/common/selectionSync.ts#awaiting': notAnswer('the files of the last request to analyse that the host has not answered for yet (paths only; the answers are the tracks)'),
    'src/webview/runtime/steps/stepHistory.ts#past': notAnswer('the step bar\'s undo history'),
    'src/webview/runtime/steps/stepHistory.ts#future': notAnswer('the step bar\'s redo history (kept back for an edit taken back, retract)'),
    'src/webview/runtime/tracks/trackStore.ts#records': inLayer('the tracks open: each track\'s analysis and cursor spectra are in its answer slots'),
    'src/webview/runtime/tracks/trackStore.ts#locallyRemovedIds': notAnswer('tracks the user removed, until the host confirms'),
    'src/webview/runtime/tracks/trackStore.ts#returning': notAnswer('the files each track that comes back stands behind'),
    'src/webview/runtime/tracks/trackStore.ts#protocolOrder': notAnswer('the tracks\' order on the protocol'),
    'src/webview/runtime/tracks/trackStore.ts#displayOrder': notAnswer('the tracks\' order on screen'),
    'src/webview/runtime/compare/trackStageMode.ts#eventsOut': notAnswer('what the events left out of the comparison on show are kept by (eventsKey), made anew by each paint for the report'),
    'src/webview/runtime/compare/trackStageMode.ts#IMAGE_FRAMES': notAnswer('a constant: the Frame kinds drawn as images'),
    'src/webview/runtime/compare/trackStageMode.ts#FIGURE_FRAMES': notAnswer('a constant: the Frame kinds whose lines the Figure overlays'),
    'src/webview/runtime/compare/trackStageModel.ts#baseAllowed': notAnswer('a constant: the steps a base group may compare'),
    'src/webview/runtime/web/staticHost.ts#folder': notAnswer('the files of the folder opened in the browser'),
    'src/webview/runtime/web/staticHost.ts#tileUrls': notAnswer('the object URLs tiles play listed files from (addresses of the files, not answers)'),
    'src/webview/runtime/web/keptFindings.ts#files': notAnswer('the findings files of the folders opened in the browser, by folder'),
    'src/webview/runtime/web/staticSummary.ts#keys': notAnswer('what each listed file\'s summary rows are named by (its content), so that it is looked at once'),
    'src/webview/runtime/web/staticSummary.ts#known': notAnswer('the browser version\'s summary table (VS Code: a SQLite file of the backend\'s): the rows as IndexedDB has them, by the recording\'s content and the summary\'s version; the trend made of them is asked each time'),
    'src/webview/runtime/web/staticSummary.ts#failures': notAnswer('why a recording has no summary rows, by its content, until the page\'s next visit (the summary table\'s failed rows)'),
    'src/webview/runtime/web/staticSources.ts#byMessage': notAnswer('load failures grouped by message, for one notice'),
    'src/webview/runtime/web/staticSources.ts#left': notAnswer('the files of one batch that are no tracks, for one notice'),
    'src/webview/runtime/common/sampleNote.ts#observed': notAnswer('the lines under the top row whose height is watched'),
    'src/webview/runtime/web/staticDownloads.ts#entries': notAnswer('files of one download being written'),
    'src/webview/runtime/web/staticWavFile.ts#entries': notAnswer('where the WAVs written to one ZIP lie in it, for the list at its end'),
    'src/webview/runtime/web/staticWavFile.ts#open': notAnswer('the names of the exports Python still has parts of'),
    'src/webview/runtime/web/staticWavFile.ts#first': notAnswer('the first part of a region being exported, until it is written to the file'),
    'src/webview/runtime/recording/panelCapture.ts#waiting': notAnswer('the recording steps sent to the extension and waiting for their reply'),
    'src/webview/runtime/trend/trendPanel.ts#waiting': notAnswer('the summary steps sent to the extension and waiting for their reply'),
    'src/webview/runtime/trend/trendPanel.ts#rows': notAnswer('the rows of the lists shown, each with the recording it names in the trend last read (made again with every list)'),
    'src/webview/runtime/tiles/tilePanel.ts#waiting': notAnswer('tile pictures on their way by request id: the store key each answer is kept under, and its recording'),
    'src/webview/runtime/tiles/tilePanel.ts#refused': notAnswer('the keys of pictures refused for good over a memory budget (asked again when the tracks change), not answers'),
    'src/webview/runtime/tiles/tilePanel.ts#sources': notAnswer('the address each recording is played from, as the host said it with a picture (no computed value; the same for every version of the recording)'),
    'src/webview/runtime/tiles/tilePanel.ts#soundLengths': notAnswer('how long each sound lasts, as the page\'s own <audio> read it from its address (forgotten with the addresses), no host answer'),
    'src/webview/runtime/tiles/tilePanel.ts#listening': notAnswer('addresses asked for to play a tile, by request id: the tile'),
    'src/webview/runtime/tiles/tilePanel.ts#colourTyped': notAnswer('a colour range the person typed for the tiles of one level, by level: numbers as typed, no host answer'),
    'src/webview/runtime/tiles/tilePanel.ts#largeParts': notAnswer('the larger view\'s two parts (the picked tile, the base): each one\'s element and Figure (a drawing of a kept picture), dropped when the view closes'),
    'src/webview/runtime/tiles/tilePanel.ts#shown': notAnswer('the tiles on screen: each one\'s element and Figure (a drawing, taken off when it scrolls away)'),
    'src/webview/runtime/tiles/tilePanel.ts#thumbsLost': notAnswer('the keys of the table rows\' pictures the figure service let go once (asked again once), not answers'),
    'src/webview/runtime/entry/entryRuntime.ts#thumbHosts': notAnswer('the elements the table\'s rows in view have for their small pictures, by row: elements, no answer'),
    'src/webview/runtime/common/sampleTour.ts#heard': notAnswer('which of the two recordings compared were heard since they are compared: paths alone'),
    'src/webview/runtime/common/sampleTour.ts#heardBand': notAnswer('the same, heard through a band'),
    'src/webview/runtime/common/sharedScale.ts#known': notAnswer('which recordings the folder\'s pictures take their one colour range from: the names (keys) of their extents, no value; let go with the pictures the tile panel keeps'),
    'src/webview/runtime/entry/distributionRow.ts#cards': notAnswer('the cards on screen of the row under the distribution, by recording: elements, no answer (its picture is the tile panel\'s)'),
    'src/webview/runtime/common/rowThumbs.ts#shown': notAnswer('the table\'s rows in view: each one\'s element and Figure (a drawing of a picture the tile panel keeps, taken off when the row leaves the view)'),
    'src/webview/runtime/common/rowThumbs.ts#wanted': notAnswer('the rows in view a picture was asked for at the table\'s last rest: rows, no answer'),
    'src/webview/runtime/common/nameTail.ts#begun': notAnswer('how many characters the listed names with the same tail begin with alike: names, no answer; made anew with the list'),
    'src/webview/runtime/common/bottomControls.ts#drawnWith': notAnswer('per name element of the bar, the markup it was drawn with: names, no answer; it goes with the element'),
    'src/webview/runtime/common/nameParts.ts#names': notAnswer('the names shown together (the tracks, the roles), which each is told apart from: names, no answer; made anew when they change'),
    'src/webview/runtime/tracks/trackRowsBox.ts#builtOf': notAnswer('which analysis of its track each row was built of: a count, for which plots stay when the rows are made again'),
    'src/webview/runtime/tracks/trackRowsBox.ts#nameDrawnFor': notAnswer('per header name element, the name and the names it was drawn against: a key, not an answer; it goes with the element'),
    'src/webview/runtime/recording/pageRecording.ts#kept': notAnswer('the recording input chosen last in this panel, for the next take'),
    'src/extension/panelController.ts#recordings': notAnswer('each panel\'s recording host, so a take still open is dropped when its panel closes'),
    'src/webview/runtime/tiles/tileMaking.ts#waiting': notAnswer('the steps of making the rest of the tiles sent to the extension and waiting for their reply'),
    'src/extension/panelController.ts#tiles': notAnswer('each panel\'s tile host, which remembers the id of the making of the rest that panel started'),
    'src/extension/panelController.ts#sounds': notAnswer('each panel\'s sound files, removed when its page or the panel goes'),
    'src/extension/soundFiles.ts#files': notAnswer('the paths of the sounds made for one panel to play, by the request they answered: removed when the page is done with them'),
    'src/extension/panelController.ts#summaries': notAnswer('each panel\'s summary host, which remembers the id of the update that panel started'),
    'src/webview/runtime/web/browserCapture.ts#chunks': notAnswer('the microphone samples of the take being recorded, before they become its WAV file'),
    'src/webview/panels/ComparisonPanel.ts#testSnapshotsByActionId': notAnswer('test bridge snapshots by action id'),
    'src/webview/panels/ComparisonPanel.ts#resultsByPanel': inLayer('host side: per panel, the store its analyses are in (LATEST_ANSWERS)'),

    // ── Host side and shared (src/extension, src/shared) ──
    'src/extension/analysisOrchestrator.ts#results': notAnswer('one analysis batch\'s results, returned at its end (the batch is the call)'),
    'src/extension/backendIpc.ts#lines': notAnswer('the lines of one reply being read off the pipe'),
    'src/extension/calibrationPanelRuntime.ts#tracked': notAnswer('the panels whose calibration events are already listened to'),
    'src/shared/calibration/calibrationStore.ts#analysisRevisions': notAnswer('each file\'s calibration revision counter: the version part of the track cache\'s key, not an answer'),
    'src/shared/calibration/calibrationStore.ts#listeners': notAnswer('calibration change listeners'),
    'src/shared/calibration/calibrationStore.ts#readContent': notAnswer('per file, the content id its last analysis or scan read (a fact of the file on disk, for the folder table\'s calibrated mark), not an answer'),
    'src/shared/calibration/calibrationStore.ts#appliedListeners': notAnswer('listeners told when a file\'s calibrated mark changes'),
    'src/extension/exportFlows.ts#errors': notAnswer('one export\'s errors, shown at its end'),
    'src/extension/folderStore.ts#cache': notAnswer('the folder\'s saved settings (workspace storage), the user\'s choices'),
    'src/extension/folderStore.ts#writing': notAnswer('writes of the saved settings on their way, one per folder'),
    'src/shared/analysis/listedRecordings.ts#csvs': notAnswer('whether each CSV of the folder is a recording, by its first rows (a fact of the file on disk); forgotten when an update is planned or started'),
    'src/extension/panelController.ts#sessions': notAnswer('the panels open and their sessions'),
    'src/extension/panelController.ts#pendingSampleOpenings': notAnswer('per session, a sample set\'s opening not yet posted because the panel\'s page has not said it is ready (#1015); posted once, then dropped'),
    'src/extension/panelController.ts#openings': notAnswer('per session, how its page was opened, to open it again once Python has its packages; replaced by the next opening, dropped with the session'),
    'src/extension/panelController.ts#calibrationRefreshQueues': notAnswer('per session, the calibration refresh on its way and the next one'),
    'src/extension/panelController.ts#watchers': notAnswer('per session, the folder watchers that say a file changed on disk'),
    'src/extension/panelSession.ts#activeResultPaths': notAnswer('the files whose results are on screen, in order'),
    'src/extension/panelSession.ts#readUnder': notAnswer('per shown file, its version on disk taken before the analysis shown read it (analysedUnder), so the folder watcher tells only a write the panel has not read'),
    'src/extension/pythonBackendServer.ts#abandoned': notAnswer('requests given up on whose reply may still come (dropped, not reported)'),
    'src/extension/pythonBackendServer.ts#armOnStart': notAnswer('timeouts to arm once Python starts a request'),
    'src/extension/pythonBackendServer.ts#abandonedFiles': notAnswer('the files of the requests given up on that Python works on still, named when the system kills it'),
    'src/extension/pythonBackendServer.ts#requestFiles': notAnswer('the file of each pending request, named when the system kills Python'),
    'src/extension/pythonEnvironment.ts#found': notAnswer('Python interpreters found by one search'),
    'src/extension/pythonEnvironment.ts#seen': notAnswer('interpreter paths already looked at by one search'),
    'src/extension/targetDiscovery.ts#waiting': notAnswer('folders waiting to be read by one discovery'),
    'src/extension/targetDiscovery.ts#reads': notAnswer('one discovery\'s folder listings on their way'),
    'src/extension/targetDiscovery.ts#unreadable': notAnswer('the subfolders one discovery could not read, by name'),
    'src/shared/analysis/analysisClient.ts#listeners': notAnswer('backend progress listeners'),
    'src/shared/analysis/analysisSession.ts#records': notAnswer('the recordings the browser version has open: each one\'s file, name and address (its analysis is in staticHost\'s analyses)'),
    'src/shared/dataset/asdData.ts#audioIndexes': notAnswer('a dataset\'s audio file index, keyed by the dataset object itself'),
    'src/shared/dataset/csvDiagnostics.ts#positions': notAnswer('row positions of one CSV check'),
    'src/shared/dataset/datasetTable.ts#nameOrder': notAnswer('names\' natural sort order (text only, no answer)'),
    'src/shared/protocol/schemaValidation.ts#REQUEST_ENVELOPE_KEYS': notAnswer('a constant: the request envelope\'s keys'),
    'src/shared/protocol/schemaValidation.ts#RESPONSE_ENVELOPE_KEYS': notAnswer('a constant: the response envelope\'s keys'),
    'src/shared/recipe/recipeOpen.ts#SIDE_STEPS': notAnswer('a constant: steps opened beside the chain'),
    'src/shared/recipe/recipeOpen.ts#PAIR_PICKS': notAnswer('a constant: the pair picks of a step'),
    'src/shared/recipe/recipeSteps.ts#CROSS_CHANNEL': notAnswer('a constant: cross-channel steps'),
    'src/shared/recipe/recipeSteps.ts#NEEDS_TWO_CHANNELS': notAnswer('a constant: steps that need two channels'),
    'src/shared/recipe/recipeSteps.ts#PAIRED_ON_ADD': notAnswer('a constant: steps paired when added'),
    'src/shared/recipe/recipeSteps.ts#SLOT_REFERABLE': notAnswer('a constant: steps a slot may refer to'),
    'src/shared/recipe/recipeSteps.ts#FILTERS_BEFORE_REGION': notAnswer('a constant: the filters put before the region\'s cut'),
    'src/shared/recipe/recipeSteps.ts#ONE_CHANNEL': notAnswer('a constant: one-channel steps'),
    'src/shared/recipe/recipeSteps.ts#PAIRWISE_FRAMES': notAnswer('a constant: pairwise Frame kinds'),
    'src/shared/recipe/recipeSteps.ts#MENU_HIDDEN': notAnswer('a constant: steps not offered in the menu'),
    'src/shared/session/comparisonSessionController.ts#compareScans': notAnswer('compare scans on their way by request id: which panel each answer goes to'),
    'src/shared/session/comparisonSessionController.ts#lazyInFlight': notAnswer('lazy requests on their way by id: which panel each answer goes to'),
    'src/shared/utils/audioTarget.ts#SUPPORTED_AUDIO_FILE_EXTENSIONS': notAnswer('a constant: audio extensions read'),
    'src/shared/utils/audioTarget.ts#PLAYABLE_AUDIO_FILE_EXTENSIONS': notAnswer('a constant: audio extensions played'),
    'src/shared/utils/directorySelection.ts#paths': notAnswer('one call\'s selected paths, in order'),
    'src/shared/utils/directorySelection.ts#members': notAnswer('one call\'s selected paths, for lookup'),
    'src/shared/utils/exportArtifact.ts#usedNames': notAnswer('names already used by one export'),
};

/** Host answers written into an object's field outside the store, each with why it is not an answer kept there. */
export const NOT_ANSWER_WRITES: Record<string, Listed> = {
    'src/webview/panels/ComparisonPanel.ts#ComparisonPanel.testSnapshot': notAnswer('the test bridge\'s last snapshot, read by the tests only'),
    'src/webview/panels/ComparisonPanel.ts#panel.webview.options': notAnswer('the webview\'s resource roots: the folders of the files analysed, so their audio can be played (no answer kept)'),
    'src/webview/runtime/trend/trendPanel.ts#let pace': notAnswer('when and how far the summary\'s update was seen last, for the time left'),
    'src/webview/runtime/trend/trendPanel.ts#let kept': notAnswer('whether the last reading found a summary, for the words while the next one is under way'),
    'src/webview/runtime/web/staticSummary.ts#let build': notAnswer('how far the summary\'s update is, and the Worker that reads its recordings'),
    'src/webview/runtime/web/staticCalibration.ts#let ofThePage': notAnswer('the calibrations the user entered, while the browser\'s storage takes none (settings, not an answer)'),
    'src/webview/runtime/tiles/tileMaking.ts#let todo': notAnswer('how many tiles the last count left to make: whether Make the rest is offered, set again by each count (a count of tiles, no answer of a file)'),
    'src/webview/runtime/tracks/spectrogramSettingsPopover.ts#let reported': notAnswer('the display range last told to the host, so the same one is not told twice (settings, not an answer)'),
    'src/webview/runtime/tracks/spectrogramSettingsStore.ts#this.current.display': notAnswer('the spectrogram\'s display range as the user set it (settings)'),
    'src/webview/runtime/web/staticHost.ts#appState.spectrogramSettings': notAnswer('the browser host\'s spectrogram settings (settings, not an answer)'),
    'src/webview/runtime/compare/trackStageMode.ts#track.input': notAnswer('a track of this paint (deps.tracks() makes them on each call), named by its step\'s fresh scan'),
    'src/webview/panels/ComparisonPanel.ts#ComparisonPanel.resultsByPanel.set': inLayer('host side: the panel is given its store of analyses (LATEST_ANSWERS)'),
    'src/webview/runtime/web/staticHost.ts#regions.add': notAnswer('regions of a download in progress'),
    'src/extension/analysisOrchestrator.ts#results.push': notAnswer('one batch\'s results, returned at its end'),
    'src/shared/calibration/calibrationStore.ts#next[key]': notAnswer('the calibration profiles being written (the user\'s settings, not an answer)'),
    'src/shared/calibration/calibrationStore.ts#latest.channels[channelIndex]': notAnswer('a channel\'s calibration as the user set it (settings)'),
    'src/shared/calibration/calibrationStore.ts#this.readContent.set': notAnswer('the content id a calibration write confirmed (a fact of the file on disk, for the folder table\'s calibrated mark), not an answer'),
};

/** answerKey calls that name no file, each with where its versions are instead (answerStoreBoundary.test.ts). */
export const FILELESS_KEYS: Record<string, Listed> = {
    'src/webview/runtime/common/regionPeak.ts#key': inLayer('the request as sent: each track\'s file, its sourceVersion and its calibration signature (a region\'s peak over several recordings)'),
    'src/webview/runtime/common/filterResponses.ts#key': inLayer('the request as sent: the filter\'s settings, the sampling rate and the frequencies (a filter\'s curve is of no file)'),
    'src/webview/runtime/compare/nearestRecording.ts#key': inLayer('the request as sent: the data keys of the recordings\' spectra, each made anew for another version or calibration of its file'),
    'src/webview/runtime/compare/pairSpectrumPanel.ts#pairKey': inLayer('the request as sent: each file\'s sourceVersion, plus each channel\'s calibration signature'),
};

/** createLatestAnswers outside the store, each with what keys its subjects and what makes a value no longer current. */
export const LATEST_ANSWERS: Record<string, Listed> = {
    'src/webview/runtime/tracks/cursorAnswers.ts#shownBands': notAnswer('per track, the band last drawn while one action\'s spectra arrive; made again on each commit'),
    'src/webview/runtime/entry/entryRuntime.ts#calibrations': notAnswer('per file, how many calibration changes the host told of: the epoch in every scan\'s key (fileEpoch)'),
    'src/webview/runtime/entry/entryRuntime.ts#sources': notAnswer('per file, how many changes on disk the watcher told of: the epoch in every scan\'s key (fileEpoch)'),
    'src/webview/runtime/entry/entryHeaders.ts#channelAnswers': inLayer('per file, its header\'s channels, kept under the file version asked (how many writes the watcher told of): one of another version, or a failure past its pause, is wanted again (LatestAnswers.wanted), and the earlier one shows until the new is in'),
    'src/webview/runtime/entry/entryHeaders.ts#infoAnswers': inLayer('per file, its header\'s length and sample rate, kept under the same version as its channels; which channels are calibrated is set again when the host says the calibration changed'),
    'src/webview/runtime/entry/entryHeaders.ts#csvAnswers': inLayer('per CSV, whether its first rows are a recording\'s or a table\'s, kept under the same version as its channels'),
    'src/extension/panelSession.ts#cached': inLayer('per file of the folder, its analysis, kept under what it was made under (the STFT asked and the file\'s size, ns mtime, ns ctime and inode) and its calibration revision; one of another is analysed again (hasCachedResult), and a watcher\'s change forgets it (forgetCached)'),
    'src/webview/panels/ComparisonPanel.ts#kept': inLayer('per place among a panel\'s tracks, the analysis it was last sent, under its file version and calibration revision; all are set anew by each update, to send again on reload'),
    'src/webview/runtime/web/staticHost.ts#analyses': inLayer('per file open in the browser version, its analysis, under its file version and calibration revision; one made again takes its place, and a source closed lets its analysis go'),
    'src/webview/runtime/compare/stageSource.ts#known': inLayer('per file, the basis string last computed (scan condition, calibration, sourceVersion, fileEpoch): the version of the pictures\' keys'),
};

/**
 * Answer sources (a file that calls a maker of answerStore.ts or fetchedSource / fullSource('fetched')) that also
 * schedule with the platform's timers, each with what the timers are for. None of them is a failure's pause or wake:
 * when a failed answer is asked again is the store's (whenFailureEnds, `retried`). The list only shrinks; a new answer
 * source with a timer is not added here, it moves its timing onto the store.
 */
export const SCHEDULING_OWNERS: Record<string, Listed> = {
    'src/webview/runtime/comparisonRuntime.ts': notAnswer('the comparison screen: frames for painting and focus, a range request gathered while scrolling, an export waiting on its pictures'),
    'src/webview/runtime/compare/pairSpectrumPanel.ts': notAnswer('the pair panel: a request gathered while the pointer moves (PAIR_REQUEST_DELAY_MS); its retry is the store\'s `retried`'),
};
