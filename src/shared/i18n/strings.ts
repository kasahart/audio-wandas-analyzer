/**
 * UI 文字列の英日辞書と locale 選択ロジック。
 *
 * 設計:
 * - VS Code 拡張側 (extension/index.ts, ComparisonPanel.ts) も Webview JS 側も
 *   同じ辞書を共有する。Webview には ComparisonPanel.renderHtml() が生成する
 *   inline `<script>` で `__APP_STRINGS__` (および locale 値の `__APP_LOCALE__`)
 *   としてグローバル注入される。renderScript IIFE 冒頭で `STR` に alias される。
 * - locale は VS Code の `vscode.env.language` (e.g. 'ja', 'en-US') から決定。
 *   'ja' で始まる場合のみ日本語、それ以外は英語。
 * - キーは英語半角の短いスラッグ。階層なし (フラット) で 1 ファイルに集約。
 */

export type SupportedLocale = 'en' | 'ja';

export interface UiStrings {
    browserEmptyPrompt: string;
    /** The empty view's button: opens the host's file picker. */
    emptyAdd: string;
    browserAbout: string;
    browserAboutPrivacy: string;
    browserAboutFileLimits: string;
    browserAboutSessionLimits: string;
    browserAboutRecipes: string;
    browserAboutUnsupported: string;
    /** The link to the page of the software published with the browser version. */
    browserAboutLicenses: string;
    /** The Web version's recording from a microphone (recordingSession.ts, browserCapture.ts). */
    btnRecord: string;
    /** The browser version's hint (the take is downloaded). */
    hintRecord: string;
    /** VS Code's hint (the take is saved into the folder, #886). */
    hintRecordSaved: string;
    recordingStarting: string;
    recordingAdding: string;
    recordingLive: string;
    recordingInput: string;
    recordingRaw: string;
    recordingProcessed: string;
    recordingLevel: string;
    recordingStop: string;
    recordingCancel: string;
    recordingAdded: string;
    /** VS Code: the take was saved into the opened folder ({path}) and added. */
    recordingSaved: string;
    recordingLimitReachedFile: string;
    recordingNeedsSounddevice: string;
    recordingNeedsPortAudio: string;
    recordingInstall: string;
    recordingNotSaved: string;
    recordingSaveLabel: string;
    recordingElsewhere: string;
    recordingGaps: string;
    recordingStoppedHidden: string;
    recordingStoppedReplaced: string;
    recordingInterrupted: string;
    recordingLeft: string;
    recordingCut: string;
    recordingNoRoom: string;
    recordingNotWritten: string;
    recordingDropAsk: string;
    recordingDropSave: string;
    recordingDrop: string;
    recordingLimitReached: string;
    recordingCancelled: string;
    recordingDenied: string;
    recordingNoDevice: string;
    recordingRemoteNoDevice: string;
    recordingRemoteInput: string;
    recordingInsecure: string;
    recordingFailed: string;
    recordingEmpty: string;
    recordingRateTooHigh: string;
    /** The strip under the recording bar (#874): the take's newest seconds as a waveform and a spectrogram. */
    recordingLiveShow: string;
    recordingLiveHide: string;
    /** The strip's canvas (accessible name) and its line, per channel. */
    recordingLiveLabel: string;
    recordingLiveName: string;
    browserAboutRecording: string;
    browserPreparing: string;
    /** A link asked for a sample set (`?sample=…`) that no set is named. */
    browserSampleNotFound: string;
    browserInputTooLarge: string;
    browserCsvTooLarge: string;
    browserAggregateLimit: string;
    browserReady: string;
    browserWorkerFailed: string;
    browserRemoveFailed: string;
    browserFolderReadFailed: string;
    browserFileFailed: string;
    /** Files asked for that are no tracks: how many were added, which were not, and why. */
    leftOutSome: string;
    leftOutNone: string;
    browserPythonStarting: string;
    browserPythonReady: string;
    browserPythonFailed: string;
    browserPythonStopped: string;
    browserCleared: string;
    browserRemoved: string;
    browserExported: string;
    /** While a region is written to the file picked. */
    browserExportWriting: string;
    browserExportTooLarge: string;
    /** Said where the export is offered, in a browser that cannot write to a file the user picks. */
    browserExportLimit: string;
    /** Where the browser could write to a file, but this page may not ask for one. */
    browserExportDownload: string;
    browserFolderOpened: string;
    browserDropNoWav: string;
    browserUnavailable: string;
    /** A calibration is applied but could not be stored in the browser. */
    browserCalibrationNotKept: string;
    calibrationNotApplied: string;
    dialogOk: string;
    dialogDismiss: string;

    panelTitle: string;
    emptyAllExcluded: string;
    emptyNoTracks: string;
    emptyConditions: string;
    /** The empty view's heading over the sample sets. */
    samplesChoose: string;
    /** The mark on the set to start with. */
    sampleStartHere: string;
    /** Each sample set: who it is for, what it is, what it holds and shows (samples/sampleSet.ts SAMPLE_SETS). */
    sampleStartTag: string; sampleStartTitle: string; sampleStartText: string;
    sampleInspectTag: string; sampleInspectTitle: string; sampleInspectText: string;
    sampleDesignsTag: string; sampleDesignsTitle: string; sampleDesignsText: string;
    sampleRunUpTag: string; sampleRunUpTitle: string; sampleRunUpText: string;
    sampleShakerTag: string; sampleShakerTitle: string; sampleShakerText: string;
    sampleMonitorTag: string; sampleMonitorTitle: string; sampleMonitorText: string;
    /**
     * What a sample set the user just opened shows, in one line above the tracks (samples/sampleSet.ts opening): what to
     * look at and which control set it. The maintenance set (nothing set as it opens) gives the order of what to try.
     */
    sampleStartLook: string; sampleInspectLook: string; sampleDesignsLook: string; sampleRunUpLook: string; sampleShakerLook: string; sampleMonitorLook: string;
    /** The way through a set that opens on its pictures (runtime/common/sampleTour.ts): the step and its name, what to do next, the word on the control to press, and the button to the finished comparison. */
    sampleTourStep: string; sampleTourFind: string; sampleTourListen: string; sampleTourCompare: string; sampleTourBand: string; sampleTourExport: string;
    sampleTourPick: string; sampleTourPlain: string; sampleTourHear: string; sampleTourHearBase: string; sampleTourHearRow: string; sampleTourHearBaseRow: string; sampleTourOverlay: string; sampleTourNumber: string; sampleTourHearBand: string; sampleTourHearOther: string; sampleTourSave: string; sampleTourEnd: string;
    /** After the others were found, the one whose added sound is low: with the frequency axis linear, then log. */
    sampleTourLow: string; /** (That button in the row's “…”.) */ sampleTourLowMenu: string; sampleTourLowFind: string;
    sampleTourNext: string; sampleTourAnswer: string;
    /** The one-line note's label, and its ✕ (it goes until another sample set or folder, or a reload). */
    sampleNoteLabel: string; sampleNoteClose: string;
    /** The folder's findings (#1412): runtime/findings. */
    hintFindingWrite: string; hintFindingWriteNot: string; findingWrite: string; findingWords: string; findingAuthor: string; findingSave: string; findingCancel: string; findingEdit: string; findingRemove: string; findingRemoveSurely: string; findingNoteNotKept: string;
    /** Who wrote a finding ({name}); `findingNoName`: in its place, where none was given. */
    findingByPerson: string; findingByProgram: string; findingBy: string; findingNoName: string;
    /** Where a finding written here is kept: the folder's file ({file}), the browser, or the page alone. */
    findingWhereFile: string; findingWhereBrowser: string; findingWherePage: string; findingWhereNoSteps: string;
    /** On the first page of an export. */
    reportPageNoFindings: string; reportPageVerdict: string;
    findings: string; hintFindings: string; findingCount: string; findingName: string; findingPrevious: string; findingNext: string; findingList: string; findingOpen: string; findingVerdict: string; findingAccept: string; findingReject: string; findingUnsure: string; findingRejected: string; findingReason: string; findingReasonSave: string; findingValue: string; findingHere: string; findingSame: string; findingOther: string; findingNoValue: string; findingWaiting: string; findingChanged: string; findingNoFile: string; findingSteps: string; findingNotKept: string; findingGone: string; findingsSave: string; hintFindingsSave: string; findingsSaved: string; findingsNotJson: string; findingsNotFormat: string; findingsNotFinding: string;
    /** The folder the samples are listed under. */
    sampleFolderName: string;
    selectionEmptyHint: string;
    btnOpenFile: string;
    btnOpenAnotherFolder: string;
    btnOpenFolder: string;
    selectionNoSupported: string;
    spectrumSectionTitle: string;
    btnStage: string;
    stageLayoutSide: string;
    /** The parts of it, and of the steps' button (stageSteps), that a phone's width shows. */
    stageLayoutSideShort: string;
    stageStepsShort: string;
    stageViewMenu: string;
    /** A role chip's hint, its menu's "none", and the comparison's headline while nothing is compared. */
    roleChipHint: string;
    roleChipOther: string;
    roleNone: string;
    /** The comparison legend's chip of a recording without a role: it offers to choose one. */
    roleChoose: string;
    stageChooseRoles: string;
    /** The same with the base alone on show: the legend has no other recording to give a role to. */
    stageChooseInList: string;
    btnAnalysisSettings: string;
    btnSpectrogramSettingsTitle: string;
    btnSpectrumSettingsTitle: string;
    toolbarZoomLabel: string;
    btnZoomReset: string;
    toolbarExportLabel: string;
    heightSpectrumLabel: string;
    btnOpenRecipe: string;
    recipeOpened: string;
    recipeOpenedRegion: string;
    recipeOpenNotRecipe: string;
    recipeOpenRegions: string;
    recipeOpenInputs: string;
    recipeOpenNotChain: string;
    recipeOpenPair: string;
    btnSaveRecipe: string;
    /** The steps of Compare alone, from its recipe menu; btnSaveRecipe is the Tracks panel's analysis. */
    btnSaveSteps: string;
    cursorDisplayHint: string;
    toolbarCursorLabel: string;
    trackPlayTitle: string;
    trackStopTitle: string;
    trackOffsetResetHint: string;
    offsetEditPlaceholder: string;
    offsetEditAriaLabel: string;
    analysisFailed: string;
    cursorHelpKeys: string;
    spectrumNoData: string;
    spectrumLoading: string;
    spectrumAnalysisWindow: string;
    spectrumAnalysisWindowPerTrack: string;
    spectrogramLoading: string;
    spectrogramFailed: string;
    /** Summaries of the backend error kinds; the backend's own text follows as the detail. */
    errorAnalysisSettings: string;
    errorUnreadableFile: string;
    errorOutOfMemory: string;
    errorBackendKilled: string;
    errorBackendKilledOn: string;
    errorInvalidInput: string;
    errorAnalysisFailed: string;
    /** The browser version: a package a file is read with is downloaded with the first such file, and did not come. */
    errorNotDownloaded: string;
    csvRecordingEncoding: string;
    csvRecordingColumns: string;
    csvRecordingTimeText: string;
    csvRecordingTimeOrder: string;
    csvRecordingTimeUneven: string;
    csvRecordingTimeUnit: string;
    csvRecordingTimeNotSeconds: string;
    csvRecordingDecimalComma: string;
    csvRecordingTextCell: string;
    csvRecordingEmptyCells: string;
    csvRecordingTooShort: string;
    settingsApplyHint: string;
    reanalyzingStft: string;
    /** A lane whose file changed on disk after it was analysed: nothing more is asked of it until it is analysed again. */
    sourceChangedLane: string;
    /** A row's lane whose samples or levels found no room, in memory or on disk, beside the other rows': it draws nothing and says so. */
    rowTooLarge: string;
    /** A row's spectrogram lane of a recording shorter than the STFT's window (the FFT size was set for longer ones). */
    rowTooShort: string;
    /** A row's spectrogram lane whose STFT, with the settings given in ⚙, does not fit in the memory: what to choose. */
    rowNoMemory: string;
    rowNoMemoryOverlap: string;
    /** A row's picture the figure service could not draw, in the rows' shared readout. */
    rowDrawFailed: string;
    reanalyzeChanged: string;
    reanalyzeChangedHint: string;
    reanalyzingChanged: string;
    reanalyzingDefault: string;
    reanalyzingFiles: string;
    configurePython: string;
    helpClose: string;
    helpRowSpace: string;
    helpRowArrow: string;
    helpRowWheel: string;
    helpRowCtrlWheel: string;
    helpRowDrag: string;
    helpRowShiftDrag: string;
    helpRowDoubleClickEdge: string;
    /** The words among the help's keys, one a line: as shortcuts.ts writes them, tab, as shown. The longer first. */
    helpKeyWords: string;
    helpRowQuestion: string;
    helpRowPlotStep: string;
    helpRowPlotZoom: string;
    helpRowArrange: string;
    arrangeLabel: string;
    arrangeFind: string;
    arrangeExamine: string;
    arrangeFollow: string;
    arrangeDistribution: string;
    hintArrangeDistribution: string;
    arrangeTracks: string;
    arrangeCompare: string;
    hintArrangeTrend: string;
    hintArrangeTable: string;
    hintArrangeTiles: string;
    hintArrangeTracks: string;
    hintArrangeCompare: string;
    arrangeNeedsFolder: string;
    arrangeNothingToCompare: string;
    helpRowEsc: string;
    entryColFile: string;
    entryColCondition: string;
    entryColLeq: string;
    entryOpen: string;
    entryBaseGroup: string;
    entryBase: string;
    trackNoAudio: string;
    entrySourceGone: string;
    /** A browser's read of a file that was written, moved or taken away after it was opened. */
    browserFileChanged: string;
    entryFolderLevel: string;
    comparePlay: string;
    stepNeedBelow: string;
    stepNeedPow2: string;
    compareReport: string;
    compareReportHint: string;
    stageExportPng: string;
    entryBaseMedian: string;
    /** A group's median while some of its recordings are still computed: none is drawn until all are (members.py). */
    entryBaseMedianWaiting: string;
    entryBaseMean: string;
    entryBaseMeanWaiting: string;
    entryBaseCount: string;
    stageBaseAggregate: string;
    stageBaseAggregateBand: string;
    stageBaseAggregateInterval: string;
    stageBandOf: string;
    /** The table under a comparison of conditions, of bands: its button, its caption, what its marks say and a cell's words. */
    stageTable: string;
    stageTableHint: string;
    stageTableHead: string;
    stageTableMark: string;
    stageTableCell: string;
    stageTableCellInterval: string;
    stageBandRange: string;
    stageBandInterval: string;
    hintStageBandRange: string;
    hintStageBandInterval: string;
    stageSpread: string;
    stageSpreadLines: string;
    stageSpreadBand: string;
    stageSpreadBoth: string;
    hintStageSpreadLines: string;
    hintStageSpreadBand: string;
    hintStageSpreadBoth: string;
    stageSpreadTooMany: string;
    stageBaseEach: string;
    stageBaseList: string;
    reportCsv: string;
    reportRegionStart: string;
    reportRegionEnd: string;
    reportOffset: string;
    reportDefinitions: string;
    reportFigure: string;
    reportGroupFiles: string;
    reportSaved: string;
    reportPage: string;
    reportPageNoResult: string;
    reportPageRecordings: string;
    reportPageOf: string;
    reportPageSteps: string;
    reportPageCalibration: string;
    reportPageCalibrated: string;
    reportPageEnds: string;
    reportPageExcluded: string;
    reportPageFiles: string;
    reportPageRecipe: string;
    reportPageRecipeRun: string;
    reportPageRecipeApp: string;
    reportPageRecipeLacks: string;
    reportPageFigure: string;
    reportPageTable: string;
    reportPageCsv: string;
    reportPageDefinitions: string;
    reportPageManifest: string;
    reportPageRecompute: string;
    reportPageRecomputeHow: string;
    reportPageRecomputeFolder: string;
    reportPageProgram: string;
    reportPageCsvReader: string;
    reportPageMade: string;
    stepRegion: string;
    stepAll: string;
    stepMetrics: string;
    stepAverage: string;
    stepSettings: string;
    stepApply: string;
    stepRecipeWarning: string;
    compareNotEntry: string;
    stepPresetButton: string;
    stepPresetEdited: string;
    stepPresetCustom: string;
    stepPresetMenu: string;
    stepPresetApplied: string;
    presetSpectrumName: string;
    presetSpectrumGraph: string;
    presetOctaveName: string;
    presetOctaveGraph: string;
    presetSpectrogramName: string;
    presetSpectrogramGraph: string;
    presetLevelName: string;
    presetLevelGraph: string;
    presetLoudnessName: string;
    presetLoudnessGraph: string;
    presetRoughnessName: string;
    presetRoughnessGraph: string;
    stepHoldHint: string;
    stepHintNoHold: string;
    stepAdd: string;
    stepMenuTitle: string;
    stepMenuFilter: string;
    stepOffFrame: string;
    stepOffMetric: string;
    stepOffRequired: string;
    stepOffRefuses: string;
    stepOffUnavailable: string;
    stepDefaultsOnly: string;
    stepNoSettings: string;
    /** A number field wandas picks itself when left empty (None). */
    stepAuto: string;
    /** The choice of None (no weighting, no detrend). */
    stepNone: string;
    /** The folded fields of a long form: {n} of them, {names}. */
    stepMore: string;
    /** wandas' parameter names in plain words, one a line: name, tab, words. The form shows both. */
    stepParamNames: string;
    stepInputFiles: string;
    stepInput: string;
    /**
     * The UI's language, as these strings are in it: what the step hints are picked by and every number in a sentence is
     * formatted by (`uiNumber` in src/shared/utils/format.ts), never the machine's or the browser's locale.
     */
    uiLocale: SupportedLocale;
    stepGroupFilter: string;
    stepGroupPrepare: string;
    stepGroupTime: string;
    stepGroupFrequency: string;
    stepGroupOther: string;
    stepGroupArrange: string;
    stepDragHint: string;
    stepMoved: string;
    stepRemoveChip: string;
    stepHighpass: string;
    stepLowpass: string;
    stepBandpass: string;
    stepBandstop: string;
    stepAverageFft: string;
    stepNeedChannels: string;
    stepNeedChannelsRemove: string;
    stepNarrowedChannels: string;
    stepOffChannels: string;
    stepOffRate: string;
    stepNeedRate: string;
    stepReference: string;
    stepReferenceChannel: string;
    stepReferenceSlot: string;
    stepReferenceSet: string;
    stagePairBase: string;
    stageVsBase: string;
    entryBatchNoBase: string;
    entryBatchEvents: string;
    stageNeedBaseFile: string;
    stepPairSelf: string;
    stepNeedChannel: string;
    stepPair: string;
    stepPairOutput: string;
    stepPairInput: string;
    stepTrigger: string;
    stepLoudness: string;
    stepRoughness: string;
    stepRoughnessBands: string;
    stepSharpness: string;
    stepAWeighting: string;
    stepTriggerChannel: string;
    stepRemove: string;
    stepNeedFrame: string;
    stepNeedSound: string;
    stepFailedOn: string;
    stepAfterBroken: string;
    stepOctaveBroken: string;
    entryChainBroken: string;
    stepTapHint: string;
    stepAdded: string;
    /** A trigger added while the tracks' peak is not read yet, or its read failed: it starts at its own initial level. */
    stepPeakUnread: string;
    /** A trigger added when its peak is not read because more recordings than the limit would have to be read. */
    stepPeakTooMany: string;
    stepRemoved: string;
    dsValue: string;
    dsGroup: string;
    dsGroupNone: string;
    dsGroupPrefix: string;
    dsRows: string;
    /** The conditions listed (Group by), and how many recordings one is of. */
    dsConditions: string;
    conditionCount: string;
    condsLabel: string;
    condSort: string;
    condTileSize: string;
    condCount: string;
    condCountOf: string;
    condFilters: string;
    condDistribution: string;
    hintCondDistribution: string;
    condPictures: string;
    hintCondPictures: string;
    hintCondPicturesNoRoom: string;
    hintCondPicturesDist: string;
    hintCondPicturesRow: string;
    thumbHead: string;
    hintThumbHead: string;
    entryMore: string;
    hintEntryMore: string;
    entryMoreData: string;
    dsPickCsv: string;
    dsCsvSource: string;
    hintPickCsv: string;
    dsCsvError: string;
    dsCsvRead: string;
    dsUnmatched: string;
    hintUnmatched: string;
    dsNotListed: string;
    hintNotListed: string;
    dsUnreadable: string;
    hintUnreadable: string;
    dsExcluded: string;
    /** Over the table's foot just after a row was taken out, beside its undo. */
    dsExcludedNow: string;
    dsUndoExclude: string;
    /** A column's name in the table's head. */
    hintSortHead: string;
    hintExcluded: string;
    dsReasonMissing: string;
    dsReasonAmbiguous: string;
    dsListSeparator: string;
    dsMoreCandidates: string;
    /** Why a CSV of values could not be read (csvDiagnostics.ts CsvFault). */
    csvFaultNotCsv: string;
    csvFaultTooLarge: string;
    csvFaultNotUtf8: string;
    csvFaultEmpty: string;
    csvFaultTooManyColumns: string;
    csvFaultUnnamedColumn: string;
    csvFaultRepeatedColumn: string;
    csvFaultAfterQuote: string;
    csvFaultQuoteInside: string;
    csvFaultOpenQuote: string;
    csvFaultNoRows: string;
    csvFaultNoNumbers: string;
    csvColumnsMismatch: string;
    csvColumnsHintExtra: string;
    csvColumnsHintMissing: string;
    csvDelimiterComma: string;
    csvDelimiterTab: string;
    dsReasonRepeated: string;
    dsReasonNoRow: string;
    dsReasonUnreadable: string;
    /** Why a recording could not be read, where the host's text is one the app knows (fileFaults.ts). */
    faultHeader: string;
    faultEmpty: string;
    faultGone: string;
    faultPermission: string;
    faultChanged: string;
    dsReasonTable: string;
    dsReasonTableDetail: string;
    dsCsvRow: string;
    dsReason: string;
    dsComputing: string;
    /** On a plot whose picture is waited for: how many of the recordings ({n}) are still analysed ({left}); all in, being drawn; over the picture of the conditions before ({doing}). */
    figureAnalysing: string;
    figureDrawing: string;
    figureBefore: string;
    dsRowSlot: string;
    dsSlotCompare: string;
    /** The slot menu of a row of a file of several channels: its ch1 to the base, its ch2 to Compare 1 (#1027). */
    dsSlotPair: string;
    dsRowMemo: string;
    dsRowExclude: string;
    dsRowExcludeShort: string;
    dsRowExcludeMenu: string;
    dsRowRestore: string;
    dsMemoPlaceholder: string;
    dsMemoClose: string;
    dsSortAsc: string;
    dsSortDesc: string;
    dsFilterClear: string;
    dsFilterSearch: string;
    dsFilterAll: string;
    dsFilterAllFound: string;
    dsFilterBlank: string;
    dsFilterRangeSeparator: string;
    dsFilterMoreValues: string;
    dsFilterMore: string;
    dsFilterNone: string;
    dsFilterRange: string;
    dsFilterLow: string;
    dsFilterHigh: string;
    dsFilterAdd: string;
    dsConditionMark: string;
    roleCells: string;
    roleCellGive: string;
    roleCellHas: string;
    roleCellBase: string;
    roleCellOther: string;
    roleCellOtherName: string;
    entryAdded: string;
    entryThere: string;
    entryLooked: string;
    /** The recording shown for a look beside the tracks: its word, its button, and how many are tracks beside it. */
    trackPassing: string;
    trackPassingHint: string;
    trackKeep: string;
    trackKeepHint: string;
    trackKept: string;
    tracksAndPassing: string;
    trackAndPassing: string;
    passingAlone: string;
    roleGiven: string;
    roleTaken: string;
    roleStays: string;
    entryChosenOnly: string;
    looseTake: string;
    looseTakeHint: string;
    looseTaken: string;
    /** On the line that names what was not added: {n} tracks without a number go, {names} come. */
    looseMakeRoom: string;
    looseMakeRoomHint: string;
    editTracks: string;
    dsTrackMark: string;
    dsTracksOnly: string;
    hintTracksOnly: string;
    dsTracksAll: string;
    dsConditionsAll: string;
    dsConditionsNone: string;
    dsTracksNone: string;
    dsTracksRest: string;
    dsTracksConfirm: string;
    dsTracksConfirmGo: string;
    dsFilterColumn: string;
    dsFilterPickOne: string;
    dsFilterApplied: string;
    dsFilterSet: string;
    dsFilterSetNone: string;
    hintFilterSet: string;
    dsSetMade: string;
    dsSetDissolve: string;
    hintSetDissolve: string;
    dsSetDissolved: string;
    dsFilterRemoved: string;
    dsFilterHead: string;
    dsFilterOn: string;
    dsChipRemove: string;
    dsBaseReset: string;
    dsBaseGone: string;
    dsBaseBack: string;
    dsCh: string;
    dsCancel: string;
    dsProbing: string;
    dsUnitRecording: string;
    dsDistCountAxis: string;
    dsDistCsvAxis: string;
    dsDistDrag: string;
    /** The distribution alone: each recording is a picture at its value. */
    dsDistPictures: string;
    /** The distribution alone: too many recordings in view for pictures ({n}). */
    /** Over the dots of a distribution of few recordings: what a dot is and does. */
    dsDistDots: string;
    /** No pictures at their values: too many in view, or too close together; {as}: what is drawn in their place. */
    dsDistMany: string;
    dsDistClose: string;
    dsDistAsDots: string;
    dsDistAsCounts: string;
    /** What a press on the distribution does over the row of recordings. */
    dsDistLeaf: string;
    dsDistOutside: string;
    dsDistUnfilter: string;
    hintDistUnfilter: string;
    /** The row of recordings under the distribution (distributionRow.ts). */
    leafLabel: string;
    hintLeaf: string;
    leafBack: string;
    leafOn: string;
    leafPlace: string;
    leafSame: string;
    leafJoin: string;
    dsDistNoteJoin: string;
    dsDistEmpty: string;
    /** The conditions leave no recording of the folder, and the button that takes them all off. */
    dsNoneLeft: string;
    dsFiltersClear: string;
    hintFiltersClear: string;
    dsDistGroups: string;
    dsDistAll: string;
    /** The value select with no CSV column of numbers; the distribution's place with no CSV, or none of its columns of numbers. */
    dsValueNone: string;
    dsDistNoCsv: string;
    dsDistNoNumber: string;
    /** The entry table's columns of a file's own information (its header's, and whether it is calibrated). */
    entryColDuration: string;
    entryColRate: string;
    entryColRateTitle: string;
    entryColCalibration: string;
    /** The table's CSV: the columns after the picked CSV's own. */
    entryCsvSlot: string;
    entryCsvMemo: string;
    entryCsvExcluded: string;
    entryCsvFindings: string;
    entryCalibrated: string;
    entryUncalibrated: string;
    dsBaseNarrowed: string;
    dsBaseFewer: string;
    dsBaseOtherUnits: string;
    /** A group base's heading: how many of the group are not in its median because they are compared themselves (slots 1–3). */
    dsBaseCompared: string;
    dsBaseFailed: string;
    /** A recording whose step's values are over what is kept (the answers' budget): left out, with why. */
    dsBaseTooLarge: string;
    /** The comparison's headline when a recording on the Figure is too large to draw. */
    stageFigureTooLarge: string;
    /** After the name of a recording drawn on no line because it is in another unit or reference. */
    stageLeftOtherReference: string;
    /** After the name of a recording drawn on no line because it could not be computed (a region past its end). */
    stageLeftFailed: string;
    stageLeftFailedWhy: string;
    /** The comparison panel when no recording could be computed for the step (each failed for good). */
    stageNothingComputed: string;
    stageNothingComputedWhy: string;
    stageRegionEnd: string;
    stageTooShort: string;
    stageRegionOutside: string;
    /** The steps of a long recording need more memory than is free: told before they are computed. */
    stageNoMemory: string;
    stageNoOverlap: string;
    /** Why no recording has a value of a sharpness: each ends before {s} s. */
    stageUnsettled: string;
    /** Written on the shaded start of a sharpness. */
    stageSettling: string;
    hintStageOffset: string;
    stageOffsetCount: string;
    stageOrder: string;
    /** The comparison and the tracks while the files chosen are still being read as tracks ({done} of {n} in). */
    tracksReading: string;
    dsBaseMissing: string;
    dsBasePending: string;
    /** A base group's recordings left out because their value is of an earlier chain or calibration. */
    dsBaseStale: string;
    dsBaseOtherBins: string;
    dsBaseOtherChannels: string;
    dsBaseEmpty: string;
    /** A base's recordings not counted while the compared recording has no answer of its own to say their reference. */
    dsBaseNoIdentity: string;
    reportMemo: string;
    /** The report's column of the value the table shows (`{value}`: its name, no reference: each cell names its row's own). */
    reportShownValue: string;
    reportCondition: string;
    reportBaseDefinition: string;
    dsExportNotes: string;
    dsExportTable: string;
    toolbarMore: string;
    /** The same menu where the row at the top, with its Export menu, is not there (recordings opened directly). */
    toolbarMoreExports: string;
    dsBatch: string;
    stageBaseScan: string;
    stageConditionsScan: string;
    stageBaseNoLine: string;
    stepRegionImported: string;
    hintBatch: string;
    dsBatchFiltered: string;
    dsBatchAll: string;
    dsBatchNote: string;
    dsBatchGo: string;
    dsBatchSaved: string;
    hintExportNotes: string;
    dsDistPicked: string;
    dsBaseAuto: string;
    /** Asked while conditions are listed and no base was chosen. */
    dsBaseAsk: string;
    dsBaseGroupMedian: string;
    dsBaseRecordings: string;
    dsBaseMore: string;
    dsBasePickOption: string;
    dsBasePick: string;
    dsBasePickGo: string;
    dsBaseSetRow: string;
    hintBasePick: string;
    dsBaseSet: string;
    dsBaseSetAuto: string;
    stepUndo: string;
    stepRedo: string;
    stepUndone: string;
    /** An undo or a redo (`said`) of a change made outside the step bar, by its name. */
    stepTravelled: string;
    editCompared: string;
    editBase: string;
    editBand: string;
    editOffset: string;
    editLeftOut: string;
    editRegion: string;
    stepRedone: string;
    stepBypass: string;
    stepBypassStart: string;
    stepBypassEnd: string;
    stepEarlier: string;
    stepEarlierHint: string;
    stepFilterSpectrum: string;
    stepFilterSpectrumHint: string;
    /** A cutoff's handle on the filter's curve; {step} the filter, {cutoff} which of its cutoffs. */
    filterHandle: string;
    hintFilterHandle: string;
    stepLater: string;
    stepLaterHint: string;
    stepInsertAfter: string;
    stepList: string;
    stepListHint: string;
    stepPresetBrief: string;
    stepBypassOff: string;
    stepBypassed: string;
    stepUnbypassed: string;
    stepBypassing: string;
    stepMenuEarlier: string;
    stepGoesBefore: string;
    stepMenuOff: string;
    stepRegionStart: string;
    stepRegionEnd: string;
    stepRegionPurpose: string;
    stepRegionAdded: string;
    stepRegionCleared: string;
    stepRegionClear: string;
    stepRegionOrder: string;
    stepRegionThere: string;
    stepCannotShow: string;
    stepCannotShowFix: string;
    stepInputHint: string;
    entryScanCancel: string;
    entryMinutes: string;
    entrySeconds: string;
    stepNotDrawable: string;
    stepOpenCompare: string;
    axisGain: string;
    /** A transfer function's level where its two channels' units differ: `{unit}` is dB re their ratio. */
    axisTransferLevel: string;
    axisCoherence: string;
    axisLoudness: string;
    /** A time signal's value axis after rms_trend, sound_level or power (StageView.measure). */
    axisRms: string;
    axisRmsTimeWeighted: string;
    axisPower: string;
    /** A measure raised to a power other than 1 (StageView.measureExponent): `{quantity}` raised to `{p}` ("Amplitude^3"). */
    axisRaised: string;
    /** A time signal whose quantity is not known (StageView.measure "unknown"): written only with an unknown unit (R4). */
    axisQuantityUnknown: string;
    /** Appended to a linear axis's name while the files are uncalibrated, as axisLevelUncal says it. */
    axisUncalibrated: string;
    axisSharpness: string;
    axisRoughness: string;
    axisSpecificRoughness: string;
    axisLevelOf: string;
    axisBand: string;
    axisBark: string;
    axisQuefrency: string;
    axisCepstrum: string;
    axisLag: string;
    axisDate: string;
    axisCorrelation: string;
    /** The unit an axis gives when its source does not say (a CSV column, a value with no unit): "Value [unit unknown]". */
    axisUnitUnknown: string;
    stageNoDelta: string;
    /** A plot's readout where the pointer is over a gap of the line and no point with a value is within reach (R7): answered, no value; a blank readout is a read still on its way. */
    plotNoValue: string;
    /** After a line's value in a readout: its recordings' lowest and highest there; a difference of means' 95 % interval. */
    plotSpread: string;
    plotMeanInterval: string;
    plotMeanIntervalLow: string;
    plotMeanIntervalHigh: string;
    plotInterval: string;
    plotSpreadLow: string;
    plotSpreadHigh: string;
    plotIntervalLow: string;
    plotIntervalHigh: string;
    /** After a value read on the spectrogram of a long recording: it is the largest of a stretch ({span}) of it. */
    plotLargestIn: string;
    stageTooLarge: string;
    /** A figure that did not fit beside the others being computed, asked twice. */
    stageBusy: string;
    /** The spectrum overlay's PNG or CSV (the new path): the answers changed since the picture, nothing written, drawn again. */
    stageExportChanged: string;
    /** No picture of the overlay to write yet. */
    stageExportNone: string;
    stageCombineFailed: string;
    stageNoDeltaRate: string;
    stageNoDeltaUnit: string;
    stageEventCounts: string;
    stageNoEvents: string;
    stageEventOut: string;
    stageEventIn: string;
    stageEventClickOut: string;
    stageEventClickIn: string;
    stageEventsBack: string;
    stageThreshold: string;
    stageEventPlay: string;
    stageEventOutButton: string;
    stageEventInButton: string;
    stageEventsUsed: string;
    stageEventsNoAnswer: string;
    /** The reading of the point where the Δ is largest, once asked for: {at}, the base's value, the compared one's ({n}: its slot) and the Δ; "Only": where one of the two has no value there. */
    stageMaxDelta: string;
    stageMaxDeltaOnly: string;
    /** What a press on ▶ of the compared recording does, beside that reading. */
    hintStageDeltaListen: string;
    /** The comparison's first line: what is compared ({compared} and {base}: the recordings' names), of what ({step}: the step shown; {region}: empty, or " · Region a–b"), and its buttons. */
    ariaStageConclusion: string;
    stageSteps: string;
    stageStepsOpened: string;
    hintStageSteps: string;
    stageConclusionCompared: string;
    stageConclusionGroup: string;
    stageConclusionGroupMean: string;
    stageConclusionOf: string;
    stageConclusionUncalibrated: string;
    /** Reads the point where the two differ most, over every frequency or in the range zoomed to, only when pressed. */
    stageConclusionRead: string;
    hintStageConclusionRead: string;
    /** After that point's words, where the axis drawn does not reach it; and the button that shows it. */
    stageDeltaOutside: string;
    stageDeltaShow: string;
    hintStageDeltaShow: string;
    /** Once it is read: the band it stands in ({band}), before the ▶ that play the recordings through it. */
    stageConclusionListen: string;
    stageConclusionHandOver: string;
    hintStageBaseListen: string;
    stageStackShow: string;
    hintStageStack: string;
    stageStackRule: string;
    /** The same in a narrow window's one line; the two levels are then said under stageStackHow. */
    /** (The caution first: long names are cut at the line's end, the caution never, R6.) */
    stageStackRuleShort: string;
    stageStackHow: string;
    /** The name over the spectrograms laid over one another. */
    stageStackTitle: string;
    stageStackLevels: string;
    /** Above the picture: the recordings with a line that are not in it ({names}: two at most, then how many more). */
    stageStackMissing: string;
    stageStackMore: string;
    stageStackAnd: string;
    stageStackWith: string;
    stageStackChoose: string;
    stageStackWaiting: string;
    /** The small window with the spectrogram of the recording whose line is touched: its name for assistive technology, and its words. */
    stageFocusLabel: string;
    stageFocusPin: string;
    stageFocusClose: string;
    stageFocusSide: string;
    stageFocusWaiting: string;
    hintStageFocus: string;
    stageStackApart: string;
    stageStackNone: string;
    stageStackWhyLength: string;
    stageStackWhyNoOverlap: string;
    stageStackWhyRate: string;
    stageStackWhyReference: string;
    stageStackWhyDelta: string;
    stageStackWhyGroup: string;
    stageStackWhyRoles: string;
    ariaStageStackCanvas: string;
    stageStackPngTitle: string;
    stageStackPngRule: string;
    compareHintPlot: string;
    compareHintAxis: string;
    compareDiffShow: string;
    outside192: string;
    outsideMedian: string;
    outsideDelta: string;
    outsideOutliers: string;
    stepOutsideHeading: string;
    stepOctave: string;
    stepFrameHint: string;
    axisFrequency: string;
    /** After a frequency axis's name when its figure has a scale of its own (figure.ts FigureWords, #1049). */
    axisOwnScaleLog: string;
    axisOwnScaleLinear: string;
    /** The level axis while uncalibrated; `{label}` is wandas' level reference ("dBFS", "dB re 1 input unit"). */
    axisLevelUncal: string;
    /** The level axis once calibrated; `{label}` is wandas' level reference ("dB SPL re 20 µPa"). */
    axisLevelCal: string;
    axisDelta: string;
    /** What the Δ lane is the difference of: the compared slot ({n}, as the legend names it) minus the base; `{pair}` in axisDelta (#848). */
    deltaPair: string;
    axisTime: string;
    axisTriggerTime: string;
    stepNeedAbove: string;
    stepNeedInteger: string;
    stepNeedValue: string;
    hintSpectrogram: string;
    compareRefuseSlot: string;
    hintSpectrogramGroup: string;
    screenHelpTitle: string;
    /** The footer button that opens the help. */
    helpOpen: string;
    hintHelpOpen: string;
    /** The way to write to those who make this, and what it sends. */
    helpFeedback: string; hintHelpFeedback: string;
    /** The help's first lines: the app's flow in three steps, one per line. */
    helpFlow: string;
    /** The heading over helpSpectrogram. */
    helpSpectrogramTitle: string;
    /** What a spectrogram shows, for who sees one for the first time: at most four lines, one per line. */
    helpSpectrogram: string;
    screenHelpSymbols: string;
    hintRegionMark: string;
    hintStepChip: string;
    hintEntryMaximize: string;
    hintRowPlay: string;
    hintConditionOpen: string;
    hintConditionClose: string;
    hintRowStop: string;
    helpRowStepKeys: string;
    helpRowStepBypass: string;
    helpRowStepUndo: string;
    helpCompareEventKey: string;
    helpCompareEvent: string;
    helpSectionGeneral: string;
    helpSectionLanes: string;
    helpSectionEntry: string;
    helpSectionCompare: string;
    helpSectionSteps: string;
    helpSectionSymbols: string;
    helpRowResizeKeys: string;
    helpRowHarmonicsKey: string;
    helpRowHarmonics: string;
    helpRowStepMenuEnter: string;
    helpEntryRows: string;
    helpEntryTiles: string;
    helpEntryExclude: string;
    helpEntrySlot: string;
    helpEntryBase: string;
    helpEntryOpen: string;
    helpEntryPlay: string;
    helpEntryTrack: string;
    helpEntryMemo: string;
    helpEntryEsc: string;
    helpCompareSlot: string;
    helpCompareBase: string;
    helpCompareZoom: string;
    helpComparePlay: string;
    helpCompareEsc: string;
    helpCompareLayoutKey: string;
    helpCompareLayout: string;
    helpCompareDiff: string;
    /** A Tracks row's one canvas on the Figure path: its waveform over its spectrogram. */
    ariaRowCanvas: string;
    ariaStageOverlayCanvas: string;
    ariaResizeTrackHeight: string;
    ariaResizeSpectrumHeight: string;
    ariaResizeSidebar: string;
    helpRowStepDrag: string;
    helpRowZoomKeys: string;
    playbackTimePrefix: string;
    playbackDisplayTitle: string;
    /** The clipping badge's word when it is not "CLIP", and each badge's hint: what it means and how many samples say so. */
    clipBadgePossible: string;
    clipBadgeOver: string;
    clipBadgeTitle: string;
    clipBadgePossibleTitle: string;
    clipBadgeOverTitle: string;
    /** The mark of a file that ends before the length its header says, on its row and its track. */
    cutBadge: string;
    cutBadgeTitle: string;
    peakLabel: string;
    calibrationBadgeUncalibratedHint: string;
    calibrationBadgeRawHint: string;
    calibrationBadgePartial: string;
    calibrationBadgePartialHint: string;
    calibrationBadgeSourceChangedHint: string;
    calibrationFactorLabel: string;
    calibrationButtonLabel: string;
    calibrationButtonTitle: string;
    calibrationButtonAria: string;
    btnFollowCursorTitle: string;
    btnLinkScales: string;
    /** Arms the next plain drag on a track to zoom into its box (a plain drag there places what is listened to). */
    btnZoomDrag: string;
    hintZoomDrag: string;
    /** Under the toolbar while it is armed. */
    zoomDragTip: string;
    /** The footer over a row while it is armed. */
    hintZoomDragRows: string;
    /** The controls beside the frame on a track's row (the loop and the band listened to): frameControls.ts. */
    frameControlsLabel: string;
    frameHandle: string;
    hintFrameHandle: string;
    btnFrameZoom: string;
    hintFrameZoom: string;
    btnFrameWholeSound: string;
    hintFrameWholeSound: string;
    btnFrameWholeTime: string;
    hintFrameWholeTime: string;
    helpRowFrameKeys: string;
    /** The switch of "a press on a recording's picture plays it from there" (a track's row, a tile). */
    btnTouchPlays: string;
    hintTouchPlays: string;
    touchPlaysOn: string;
    touchPlaysOff: string;
    /** The bar of controls at hand, over the footer (bottomControls.ts): play and stop, how it plays, the roles 0–3. */
    bottomControlsLabel: string;
    playBarPlay: string;
    playBarStop: string;
    hintPlayBar: string;
    playBarNothing: string;
    playModesLabel: string;
    playModeRepeat: string;
    playModeThrough: string;
    playModeFollow: string;
    hintPlayModeRepeat: string;
    hintPlayModeThrough: string;
    playModeNoLoop: string;
    playModeTiles: string;
    playModeCompare: string;
    roleBarLabel: string;
    roleBarCompare: string;
    hintRoleBarFilled: string;
    hintRoleBarEmpty: string;
    roleBarNoChosen: string;
    /** Role 0 in the bar while the base is a median the user chose: its hint, and what a press says; and its hint while none was chosen. */
    roleBarMedian: string; roleBarMedianShort: string; hintRoleBarMedianTaken: string;
    /** The recording heard for a median: {name} is its name, {n} how many recordings it is looked for among. */
    nearestName: string; nearestReading: string; nearestHeld: string; nearestNone: string;
    hintNearest: string; hintNearestReading: string; hintNearestHeld: string; nearestAsked: string;
    nearestUnread: string; nearestApart: string; nearestFailed: string;
    playBarDetails: string;
    hintPlayBarDetails: string;
    playBarDetailsLimits: string;
    playBarStopBack: string;
    /** Under Details: the region and the band heard as typed numbers, and that no level is changed. */
    typedRegion: string;
    typedBand: string;
    typedFrom: string;
    typedTo: string;
    typedLow: string;
    typedHigh: string;
    typedSet: string;
    /** The bar's chips of the region and the band: their names, what stands where none is set, and what a press does. */
    chipRegion: string;
    /** The region's chip while a trigger's event sounds over its own stretch. */
    chipEvent: string;
    chipBand: string;
    chipRegionWhole: string;
    chipBandWhole: string;
    chipBandMaking: string;
    hintChipRegion: string;
    hintChipBand: string;
    hintPlayBarAt: string;
    regionThrough: string;
    bandThrough: string;
    hintRegionThrough: string;
    hintBandThrough: string;
    bandHeardLabel: string;
    bandHeardOnly: string;
    bandHeardWithout: string;
    hintBandHeardOnly: string;
    hintBandHeardWithout: string;
    /** All but a band, as a name of what is heard ({band}: its two ends). */
    bandWithout: string;
    /** A frequency pressed ({hz}) that the sound through the band ({band}, heardBandText) lacks; the button that switches the band off. */
    bandMissed: string;
    bandMissedOff: string;
    hintBandMissedOff: string;
    listenSwitchNothing: string;
    helpRowListenSwitch: string;
    typedRegionClear: string;
    typedBandClear: string;
    typedInvalid: string;
    hintTypedRegion: string;
    hintTypedBand: string;
    hintTypedRegionClear: string;
    hintTypedBandClear: string;
    /** The start typed is past what the recordings have ({end}: their last second, or their highest frequency). */
    typedOutside: string;
    soundAsRecorded: string;
    hintPlayBarStopBack: string;
    helpRowTouch: string;
    helpEntryTouch: string;
    /** The footer over a track's row: what a click does, with "touch plays" on and off. */
    hintRowClickPlays: string;
    hintRowClickPlaces: string;
    hintLinkScales: string;
    btnFrequencyLog: string;
    btnFrequencyLinear: string;
    hintFrequencyScale: string;
    btnPeakMarks: string;
    hintPeakMarks: string;
    /** What the cursor spectrum's harmonic lines are, while they are drawn: multiples of where the user clicked ({frequency}: the peak beside the click, or the bin read). */
    harmonicsShown: string;
    /** The same while the spectrum on show is of another time than the one they were taken from ({time}). */
    harmonicsShownFrom: string;
    hintHarmonicsFrom: string;
    btnHarmonicsClear: string;
    hintHarmonicsClear: string;
    /** The button that holds the chosen recording's ({name}) spectrum line at the time shown, and once a line is held. */
    btnHold: string;
    btnHoldAgain: string;
    hintHold: string;
    /** Why it cannot be pressed: the line held is of this time already, or the recording has no spectrum here. */
    hintHoldSame: string;
    hintHoldNone: string;
    hintHoldClear: string;
    /** The held line in the spectrum's header, in a readout or a CSV beside the cursor's lines, and its tag on the row. */
    heldLine: string;
    heldLineName: string;
    /** What a readout adds of the other of the two lines at the same frequency: the held one's level, or the cursor's. */
    heldBeside: string;
    cursorBeside: string;
    heldTag: string;
    heldSaid: string;
    heldOff: string;
    listenBandFailed: string;
    /** A frequency axis's range popover: its scale, the shared setting or one of this figure's own (#882). */
    rangeScaleTitle: string;
    rangeScaleShared: string;
    rangeScaleLog: string;
    rangeScaleLinear: string;
    specSettingsAuto: string;
    specSettingsStftLegend: string;
    specSettingsNFft: string;
    specSettingsOverlap: string;
    specSettingsWindow: string;
    specSettingsDisplayLegend: string;
    specSettingsDbMin: string;
    specSettingsDbMax: string;
    specSettingsMaxFreqHz: string;
    specSettingsPlaceholderAuto: string;
    specSettingsPlaceholderNyquist: string;
    specSettingsColorRange: string;
    /** The settings' button that restores the defaults (not the zoom's "All"). */
    specSettingsReset: string;
    /** Which figures the display fields change: the level range is both the spectrograms' colours and the cursor spectrum's dB axis. */
    specSettingsDisplayNote: string;
    specSettingsWindowBoxcar: string;
    btnExportPng: string;
    btnExportPngTitle: string;
    btnExportCsv: string;
    btnExportCsvTitle: string;
    btnZoomToSelection: string;
    btnZoomToSelectionTitle: string;
    helpRowFollowCursor: string;
    helpRowZoomToSelection: string;
    btnExportWav: string;
    btnExportWavTitle: string;
    exportWavNoLoop: string;
    exportWavNoOverlap: string;
    // Accessibility: toolbar aria-labels
    ariaToolbar: string;
    ariaZoomOut: string;
    ariaZoomIn: string;
    ariaZoomReset: string;
    ariaRemoveTrack: string;
    ariaTrackPlay: string;
    ariaTrackStop: string;
    ariaOffsetUp: string;
    ariaOffsetDown: string;
    ariaOffsetValue: string;
    btnExportReport: string;
    btnExportReportTitle: string;
    exportReportNoData: string;
    recipeSaveNoData: string;
    reportFormatMarkdown: string;
    reportFormatNotebook: string;
    reportFormatPlaceholder: string;
    reportSaveLabel: string;
    reportExportedPrefix: string;
    recipeSaveLabel: string;
    recipeSavedPrefix: string;
    fileCountOne: string;
    fileCountMany: string;
    exportSelectOutputFolder: string;
    exportWavComplete: string;
    exportWavPartial: string;
    noSupportedAudioFiles: string;
    fileNotInSession: string;
    /** The summary table (the trend view) is of a folder's recordings, kept in the workspace's storage. */
    summaryNoFolder: string;
    summaryNoStorage: string;
    directoryListingProgress: string;
    directoryListingTruncated: string;
    /** `names`: the first of them, and how many more (leftOutText). */
    directoryListingLeftOut: string;
    openTargetFailed: string;
    progressSyncCalibration: string;
    progressRecomputeSpectrogram: string;
    progressApplyCalibration: string;
    dialogSelectAudioDirectory: string;
    dialogSelectAudioFile: string;
    dialogAnalyzeAudioTarget: string;
    dialogAudioFilesFilter: string;
    /** What an uncalibrated value is relative to, chosen by wandas' source unit: "FS" … */
    calScaleFullScale: string;
    /** … or anything else (a CSV's raw values, unit ""). */
    calScaleRawUnits: string;
    /** {scale}: calScaleFullScale / calScaleRawUnits; {units}: wandas' source unit and level label ("FS / dBFS"). */
    calUncalibratedSummary: string;
    calSummary: string;
    /** {summary} is calSummary of the stored values, which are not applied to the file as it is now. */
    calSourceChanged: string;
    /** A channel with nothing entered whose file (.wdf) holds a calibration. {summary}: calSummary of it; {reference}: wandas' level label. */
    calEmbeddedSummary: string;
    calNoChannels: string;
    calResetAllLabel: string;
    calResetAllDescription: string;
    calChannelLabel: string;
    // Calibrate all (the folder table, #900).
    entryCalibrateAll: string;
    hintCalibrateAll: string;
    /** The trend view: the levels of a folder's recordings over the time each was made, from its summary table. */
    /** The folder table's tile view: the same rows as small spectrograms. */
    tilesViewTable: string;
    tilesViewTiles: string;
    tilesLabel: string;
    tilesEmpty: string;
    /** The name of the tiles' colour key (the row above the tiles): what the colours mean, for all tiles. */
    tilesColourKey: string;
    tilesSizes: string;
    tilesSizeSmall: string;
    tilesSizeMedium: string;
    tilesSizeLarge: string;
    tilesSizeSmallName: string;
    tilesSizeMediumName: string;
    tilesSizeLargeName: string;
    tilesByGroup: string;
    tilesGroupHead: string;
    /** The tiles' checkbox: when a tile's sound ends, the next tile is picked and played. */
    tilesChain: string;
    /** On the tile whose sound plays. */
    tilesPlaying: string;
    /** Said when a tile's recording cannot be played in the page (`{name}`: the recording). */
    tilesCannotPlay: string;
    tilesNothingShown: string;
    nothingInFrame: string;
    /** The recording ({name}) to go on with has no sound where the other one was: it is played from the start. */
    nothingAtThisTime: string;
    /** The same where less than a second of it is left from there. */
    littleAtThisTime: string;
    tileLengthUnknown: string;
    /** The frame ▶ plays of every tile ({frame}: its stretch and band), on the button that takes it away. */
    /** What the mouse does on a tile, beside hintPictureDrag. */
    hintTileClick: string;
    hintTileClickPlays: string;
    hintTileDoubleClick: string;
    tilesLarge: string;
    tilesLargeClose: string;
    tilesLargeBase: string;
    tilesLargeNoBase: string;
    tilesLargeIsBase: string;
    tilesNoStore: string;
    tilesMakeCurrent: string;
    tilesMakeToMake: string;
    tilesMake: string;
    hintTilesMake: string;
    tilesMakeStop: string;
    tilesMaking: string;
    tilesMakeStopped: string;
    tilesMakeFailed: string;
    tilesMakeAbsent: string;
    /** The tiles' time range, a button above them (`{low}`, `{high}`: seconds). */
    tilesRangeTime: string;
    tilesRangeTimeOwn: string;
    /** The tiles' frequency range, a button above them (`{low}`, `{high}`: Hz). */
    tilesRangeFrequency: string;
    /** The colour key above the tiles, as a button: it opens the colours' range. */
    tilesRangeColour: string;
    /** The time range field's fit of recordings of other lengths: its caption, its two buttons and what each draws. */
    tilesFit: string;
    tilesFitTogether: string;
    tilesFitOwn: string;
    /** `{s}`: the longest recording's length in seconds. */
    tilesFitTogetherNote: string;
    tilesFitOwnNote: string;
    tilesFitTypedNote: string;
    /** The fit pressed again: `{note}` is what is drawn. */
    tilesFitAlready: string;
    tileWaiting: string;
    tileTooShort: string;
    tileNoPicture: string;
    trendOpen: string;
    trendLabel: string;
    trendBandsName: string;
    trendUpdate: string;
    hintTrendUpdate: string;
    trendStop: string;
    trendReading: string;
    trendNoSummary: string;
    trendNoLine: string;
    /** Fewer than two names hold a time, said before anything is read; and that the summary can be made all the same. */
    trendFewTimed: string; trendFewStill: string;
    trendCurrent: string;
    trendToRead: string;
    trendEstimate: string;
    trendProgress: string;
    trendProgressLeft: string;
    trendStopped: string;
    trendLost: string;
    trendNoteNarrowed: string;
    trendNoteUntimed: string;
    trendNoteSilent: string;
    trendNoteFailed: string;
    trendFailures: string;
    trendFailuresMore: string;
    trendNoteSourceChanged: string;
    trendNoteInvalid: string;
    trendNoteBandsDiffer: string;
    trendNoteSingle: string;
    trendNoteAbsent: string;
    /** The trend's band pictures as levels or as each recording's difference from the usual, and what usual and far are (#954). */
    trendBandsSwitch: string;
    trendBandsLevel: string;
    trendBandsSpread: string;
    hintTrendBandsSpread: string;
    trendSpreadName: string;
    trendSpreadPair: string;
    trendUsual: string;
    trendFarTitle: string;
    trendFarHow: string;
    trendFarRecording: string;
    trendFarTime: string;
    trendFarDistance: string;
    trendFarBand: string;
    trendFarPick: string;
    trendDiffTitle: string;
    trendDiffLabel: string;
    trendExample: string;
    trendExamples: string;
    trendSeconds: string;
    trendMinutes: string;
    trendHours: string;
    bulkCalNoFiles: string;
    bulkCalReading: string;
    bulkCalNoneReadable: string;
    bulkCalPickChannel: string;
    bulkCalChannelFiles: string;
    bulkCalScopePlaceholder: string;
    bulkCalScopeUncalibrated: string;
    bulkCalScopeUncalibratedDetail: string;
    bulkCalScopeOverwrite: string;
    bulkCalTitle: string;
    bulkCalFactorPrompt: string;
    bulkCalPrefillFrom: string;
    bulkCalPrefillNone: string;
    bulkCalPrefillNoneEmbedded: string;
    bulkCalConfirm: string;
    bulkCalConfirmValues: string;
    bulkCalConfirmSpan: string;
    bulkCalConfirmOverwrite: string;
    bulkCalKept: string;
    bulkCalWithoutChannel: string;
    bulkCalOutOfRange: string;
    bulkCalUnreadable: string;
    bulkCalApply: string;
    bulkCalNothing: string;
    bulkCalDone: string;
    bulkCalChangedMeanwhile: string;
    bulkCalUndo: string;
    bulkCalUndone: string;
    bulkCalUndoKept: string;
    bulkCalUndoGone: string;
    bulkCalChangedWhileRead: string;
    calConfigurePlaceholder: string;
    calResetDone: string;
    calModeCalibratedLabel: string;
    calModeCalibratedDescription: string;
    calModeUncalibratedLabel: string;
    calModeUncalibratedDescription: string;
    calFactorTitle: string;
    calFactorPrompt: string;
    calUnitTitle: string;
    calUnitPrompt: string;
    calUnitRequired: string;
    /** A factor or a reference typed that is not a number above 0 (`1e-150` … `1e150`). */
    calNumberInvalid: string;
    /** A factor that would make the file's loudest sample too large; `{maximum}`. */
    calFactorTooLarge: string;
    calReferenceTitle: string;
    calReferencePromptPa: string;
    calReferencePrompt: string;
    ariaDragHandle: string;
    announceAnalyzing: string;
    announceAnalysisDone: string;
    announceTrackRemoved: string;
    announceExportPngStarted: string;
    announceExportPngFailed: string;
    announceExportCsvStarted: string;
    announceExportCsvFailed: string;
    /** VS Code: the title of the dialog that asks where an exported image or table goes. */
    saveFileTitle: string;
    exportPngBusy: string;
    exportPngDone: string;
    exportPngPartial: string;
    exportCsvBusy: string;
    exportCsvDone: string;
    ariaSpecZoomIn: string;
    ariaSpecZoomOut: string;
    ariaSpecZoomReset: string;
    btnSpecZoomReset: string;
    specRangeTitle: string;
    waveRangeAxisAmplitude: string;
    specRangeMin: string;
    specRangeMax: string;
    specRangeAuto: string;
    specRangeErrorMinMax: string;
    specRangeErrorOutside: string;
    specRangeClose: string;
    rangeAxisX: string;
    rangeAxisY: string;
    rangeAxisColor: string;
    helpRowWaveRectZoom: string;
    hintTrackSplit: string;
    trackSplitLabel: string;
    hintZoomOut: string;
    hintZoomIn: string;
    hintZoomReset: string;
    hintOpenRecipe: string;
    hintSaveRecipe: string;
    /** {ends}: the seconds at each end of a recording Compare leaves out (R1). */
    hintSaveSteps: string;
    /** {name}: the file, or the folder of several. */
    stepsSaved: string;
    /** The same when steps on the bar are not in the file ({steps}: their chips' names). */
    stepsSavedWithout: string;
    /** Added to stepsSaved or stepsSavedWithout ({said}) when the file cannot open in the step bar again. */
    stepsSavedOneWay: string;
    /** The same, when the chain ends with a trigger's events, which wandas does not give as a Recipe's result. */
    stepsSavedEvents: string;
    hintSpecZoomOut: string;
    hintSpecZoomIn: string;
    hintSpecZoomReset: string;
    hintSpectrumFft: string;
    hintSpectrumOctave1: string;
    hintSpectrumOctave3: string;
    hintRemoveTrack: string;
    hintOffsetUp: string;
    trackMore: string;
    trackMoreHint: string;
    /** The track menu's two for the row's place, and what a press at either end says. */
    trackUp: string;
    trackDown: string;
    trackFirst: string;
    trackLast: string;
    /** The side panel's width, in the table's "…" menu. */
    entryListWidth: string;
    entryListNarrow: string;
    entryListUsual: string;
    entryListWide: string;
    offsetStepUp: string;
    offsetStepDown: string;
    offsetEdit: string;
    offsetReset: string;
    hintOffsetDown: string;
    hintTrackHeightResizer: string;
    hintSpectrumHeightResizer: string;
    hintTreeResizer: string;
    /** The button that shows the folded list, with how many recordings it lists. */
    selectionListButton: string;
    hintCollapseSidebar: string;
    hintExpandSidebar: string;
    hintCollapseSpectrum: string;
    hintExpandSpectrum: string;
    hintMaximizeSpectrum: string;
    hintRestoreSpectrum: string;
    hintOpenFile: string;
    hintOpenFolder: string;
    hintWheelGestures: string;
    hintDoubleClickResetZoom: string;
    /** The footer over a track's row: what its drags do. */
    hintRowDrag: string;
    hintPictureDrag: string;
    hintSpectrumPlot: string;
    hintSpectrogramColorbar: string;
    hintSpecAuto: string;
    hintSpecNFft: string;
    hintSpecOverlap: string;
    hintSpecWindow: string;
    hintSpecDisplay: string;
    hintSpecReset: string;
    hintSpecApply: string;
    hintBrowserOpenFolder: string;
    hintBrowserAbout: string;
    pairReferenceHint: string;
    pairReferenceClearHint: string;
    pairReferenceBadge: string;
    pairReferenceSet: string;
    pairAverages: string;
    /** The step between two frequency points of the pair figure's lines. */
    pairStep: string;
    pairStepHint: string;
    btnExportPairPng: string;
    btnExportPairCsv: string;
    pairExportNone: string;
    pairExportFailed: string;
    pairFewAveragesHint: string;
    pairResampledHint: string;
    pairNoOverlapHint: string;
    pairTooShortHint: string;
    pairOtherUnitHint: string;
    pairPhaseLabel: string;
    pairSectionTitle: string;
    pairFigureName: string;
    pairWaiting: string;
    pairNoResponses: string;
    pairFailed: string;
    hintPairDivider: string;
    hintOctaveDisabledByPair: string;
    hintPairPlot: string;
    pyTooltipSelect: string;
    pyTooltipMissingDeps: string;
    pyTooltipMissingInterpreter: string;
    pyTooltipNoInterpreterRuns: string;
    pyTooltipTooOld: string;
    pyTooltipPipUnavailable: string;
    pyTooltipCheckFailed: string;
    pyTooltipImporting: string;
    pyTooltipBackendFailed: string;
    analysisPythonNotReady: string;
    pyTooltipBackendStopped: string;
    pyStatusImporting: string;
    pyPickPlaceholder: string;
    pyPickInstall: string;
    pyPickFromPythonExtension: string;
    pyPickFromVirtualEnv: string;
    pyPickWorkspaceVenv: string;
    pyPickCurrent: string;
    pyPickOther: string;
    pyPickCreateVenv: string;
    pyPickCreateVenvDetail: string;
    pyPickBrowse: string;
    pyPickBrowseOpenLabel: string;
    pyInterpreterNotFound: string;
    /** No candidate interpreter ran; {tried} lists each with why (pyCandidateNotFound, pyCandidateFailed). */
    pyNoInterpreterRuns: string;
    /** The system's own commands do not run either: Python has to be installed. {recommended} {tried} */
    pyNoPython: string;
    pyNoPythonInFolder: string;
    /** As pyNoInterpreterRuns, where at least one ran but is older than {minimum} (listed as "Python 3.9.18"). */
    pyTooOld: string;
    pyCandidateNotFound: string;
    pyCandidateFailed: string;
    pyPipUnavailable: string;
    pyCheckFailed: string;
    pyMissingPackages: string;
    /** As pyMissingPackages, where {installed} is newer than the app works with and an install would replace it. */
    pyReplacesPackages: string;
    pyExternallyManaged: string;
    pyBtnInstall: string;
    pyBtnCreateShared: string;
    pyBtnUseShared: string;
    /** The extension's own environment, used for every folder. */
    pySharedName: string;
    pyPickSharedDescription: string;
    pyPickCreateSharedDetail: string;
    pySharedBusy: string;
    pySharedInstalling: string;
    pyVenvMoved: string;
    pyBtnSelect: string;
    pyBtnShowLog: string;
    pyBtnOpenBrowser: string;
    pyBtnGetPython: string;
    pyBtnRetry: string;
    pyInstallProgress: string;
    pyCreateVenvProgress: string;
    pyInstallSucceeded: string;
    pyInstallFailed: string;
    pyNoNetwork: string;
    pyDiskFull: string;
    pyNotForThisPython: string;
    /** The environment {path} is complete, but VS Code did not write the setting that selects it. */
    pyNotStored: string;
    pyInstallTimedOut: string;
    pyInstallCancelled: string;
    pyVenvFailed: string;
    pyVenvNoEnsurepip: string;
    pySavedToUserSettings: string;
    pyUntrustedWorkspacePath: string;
    pyTooltipUntrustedWorkspacePath: string;
    welcomeDropLabel: string;
    welcomeDropDescription: string;
    welcomeDropCommand: string;
    welcomeSamplesLabel: string;
    welcomeSamplesDescription: string;
    /** The folder dialog's button: where the samples are written. */
    samplesPickFolder: string;
    samplesWriting: string;
    /** The question that picks the set to write. */
    samplesPickSet: string;
    /** The browser's menu that opens another sample set once something is listed. */
    samplesMenu: string;
    addMenu: string;
    hintAddMenu: string;
    hintExportMenu: string;
    /** The comparisons kept under a name (runtime/compare/keptComparisons.ts). */
    keptMenu: string;
    hintKeptMenu: string;
    keptNone: string;
    keptKeepNow: string;
    keptNothing: string;
    keptKeep: string;
    hintKeptKeep: string;
    keptNameFirst: string;
    keptKept: string;
    keptBack: string;
    keptRefused: string;
    keptGone: string;
    keptExcluded: string;
    keptFewer: string;
    keptMore: string;
    keptOf: string;
    keptProposed: string;
    keptAnd: string;
    keptOthers: string;
    keptBand: string;
    keptWithout: string;
    keptUndo: string;
    hintKeptUndo: string;
    keptRename: string;
    keptRenameField: string;
    keptRenameSave: string;
    keptRemove: string;
    keptRemoveOf: string;
    keptRemoved: string;
    keptPutBack: string;
    exportOfTracks: string;
    exportOfCompare: string;
    exportOfTable: string;
    /** Said once the samples are open: where they are ({path}) and what to try ({next}). */
    samplesWritten: string;
    /** The guide that says what to record so the samples' features work on one's own recordings, and its address. */
    ownDataGuide: string;
    ownDataGuideUrl: string;
    analysisProgressTitle: string;
    calibrationNoPanel: string;
    calibrationNoChannels: string;
    calibrationPickTrack: string;
    calibrationChannelFallback: string;
}

const STRINGS: Record<SupportedLocale, UiStrings> = {
    en: {
        panelTitle: 'WaveGaze Audio Analyzer',
        emptyAllExcluded: 'All tracks are excluded',
        samplesChoose: 'Try with samples: pick an example',
        sampleStartHere: 'Start here',
        sampleStartTag: 'Getting started', sampleStartTitle: 'Listen and look', sampleStartText: 'Two fan sounds; a high tone is added to one. Play them and compare the waveforms and spectrograms.',
        sampleInspectTag: 'Inspection', sampleInspectTitle: 'Find the ones that differ', sampleInspectText: 'Twelve fan sounds; a sound was added to four of them. Find one, listen, compare and export the result. A CSV gives values for each (score, line, build date).',
        sampleDesignsTag: 'Design variants', sampleDesignsTitle: 'Compare A, B and C by their means', sampleDesignsText: 'Synthetic noise of three designs, three takes of each. Compare the mean of each design, with the 95 % interval of the difference.',
        sampleRunUpTag: 'Development', sampleRunUpTitle: 'Speed and resonance', sampleRunUpText: 'A gearbox speeding up from standstill. See sounds that follow the speed, and a resonance.',
        sampleShakerTag: 'Vibration test', sampleShakerTitle: 'Input and response', sampleShakerText: 'Noise into a structure and its response. See the transfer function and coherence.',
        sampleMonitorTag: 'Maintenance', sampleMonitorTitle: 'Change over months', sampleMonitorText: 'Four months of one fan and a calibrator, for Calibrate all and Trend (calibrator-1kHz-94dB.wav reads 94 dB with a factor of 10 Pa).',
        sampleStartLook: 'In the spectrum below, only fan-whine has a sharp peak at 2.8 kHz: the tone added to it. ▶ on a track plays it.',
        sampleInspectLook: 'Sorted by score, highest first: fan-09. Compare overlays it on fan-01. The peak near 3.5 kHz is the ticking added to fan-09 only.',
        sampleDesignsLook: 'Synthetic noise: B was made 6 dB lower than A around 500 Hz, C 6 dB higher around 2 kHz, and the rest the same. The takes of a design differ in overall level by up to 1.6 dB, and each is a noise of its own. “Show Δ” draws the difference of the means and its 95 % interval.',
        sampleRunUpLook: 'Slanted lines on the track rise with the speed. In the spectrum below (at 4.6 s), the lines marked 2×, 3×… are multiples of the 500 Hz peak (▼); click another ▼ to move them.',
        sampleShakerLook: 'input.wav is the reference (◎). Below, beside the spectrum, the transfer function and coherence show two resonances (strong peaks): 800 Hz and 2.6 kHz.',
        sampleMonitorLook: 'Run Calibrate all (in the table\'s … menu; calibrator-1kHz-94dB.wav is the 94 dB reference), then Trend: high-pitched noise rises from mid-September and drops back on 26 October (made to imitate a bearing that wears and is replaced).',
        sampleNoteLabel: 'In this sample', sampleNoteClose: 'Close',
        sampleTourStep: '{n} / 5 {name}', sampleTourFind: 'Find', sampleTourListen: 'Listen', sampleTourCompare: 'Compare', sampleTourBand: 'Listen to the band', sampleTourExport: 'Export',
        sampleTourPick: 'A sound was added to four of these twelve fan sounds. Press a picture that looks different from {base}.',
        sampleTourPlain: 'Nothing was added to {name}. Press a picture with a row of dots, a thin horizontal line or a haze.',
        sampleTourHear: 'Press {slot} {name} at the bottom to listen to it.',
        sampleTourHearBase: 'Now the base, to hear what differs: press 0 {base} at the bottom.',
        sampleTourHearRow: 'Press ▶ at {name} to listen to it.', sampleTourHearBaseRow: 'Now the base, to hear what differs: press ▶ at {base}.',
        sampleTourOverlay: 'Press “{button}” to overlay {name} on {base}.',
        sampleTourNumber: 'Press 1 at {name} to compare it with {base}.',
        sampleTourHearBand: '“{read}” shows where the two differ most. Press it, then listen to that band alone: ▶ {role}, then ▶ {base}.',
        sampleTourHearOther: 'Now the same band of the other one: ▶ {role}.',
        sampleTourSave: 'Press “{button}” to save the figures, the values and the settings together.',
        sampleTourEnd: 'That is the whole way. Your own recordings are compared in the same steps: open them from “{add}”.',
        sampleTourLow: 'Three found. The fourth differs in its low frequencies, which this axis keeps narrow: press “{button}” above the pictures to widen them.',
        sampleTourLowMenu: 'Three found. The fourth differs in its low frequencies, which this axis keeps narrow: open “…” above the pictures and press “{button}” to widen them.',
        sampleTourLowFind: 'This axis gives the low frequencies more room. Press the picture with an unbroken bright band along its bottom edge.',
        sampleTourNext: 'Next', sampleTourAnswer: 'Show the answer',
        hintFindingWrite: 'Write down what you noticed about these two recordings, with your name. It goes into the export',
        hintFindingWriteNot: 'A finding is of one recording against one base: pick one of each',
        findingWrite: 'Write a finding',
        findingWords: 'What differs, in your words',
        findingAuthor: 'Your name',
        findingSave: 'Save',
        findingCancel: 'Cancel',
        findingEdit: 'Change',
        findingRemove: 'Remove',
        findingRemoveSurely: 'Remove for good',
        findingNoteNotKept: 'The finding was not saved: {why}',
        findingByPerson: 'Written by {name}',
        findingByProgram: 'Written by {name} (a program)',
        findingBy: 'Written by {name}',
        findingNoName: 'no name given',
        findingWhereFile: 'Saved in the folder\'s {file}',
        findingWhereBrowser: 'Kept in this browser for this folder',
        findingWherePage: 'Kept until this page closes: export the result to keep it',
        findingWhereNoSteps: 'Without the steps: they cannot say two different channels or a time offset',
        reportPageNoFindings: 'None was written.',
        reportPageVerdict: 'Verdict: {verdict}',
        findings: 'Findings',
        hintFindings: 'The findings in this folder\'s wavegaze-findings.json: show or hide them',
        findingCount: 'Finding {n} / {all}',
        findingName: 'Finding {n}',
        findingPrevious: 'Previous finding',
        findingNext: 'Next finding',
        findingList: 'List',
        findingOpen: 'Show this comparison',
        findingVerdict: 'Verdict',
        findingAccept: 'Accept',
        findingReject: 'Reject',
        findingUnsure: 'Cannot tell',
        findingRejected: 'Rejected {n}',
        findingReason: 'Reason',
        findingReasonSave: 'Save',
        findingValue: 'Finding says {value}',
        findingHere: 'This screen {value}',
        findingSame: 'Same',
        findingOther: 'Differs by {value}',
        findingNoValue: 'No value on this screen',
        findingWaiting: '…',
        findingChanged: 'The recording is not the one the finding was written on',
        findingNoFile: 'Not in this folder: {files}',
        findingSteps: 'Its steps could not be opened: the comparison shows the steps in use',
        findingNotKept: 'The verdict was not saved: {why}',
        findingGone: '{file} no longer has this finding',
        findingsSave: 'Export findings',
        hintFindingsSave: 'Saves wavegaze-findings.json with the verdicts and the findings written here in it (a browser cannot write into the folder)',
        findingsSaved: 'Findings exported: {name}',
        findingsNotJson: '{file} could not be read: it is not JSON',
        findingsNotFormat: '{file} could not be read: it is not a list of findings (format "wavegaze.findings", version 1)',
        findingsNotFinding: '{file} could not be read: finding {n}',
        sampleFolderName: 'samples',
        emptyConditions: 'Conditions are compared in Compare. Open one with ▸ and press a recording to see it here',
        emptyNoTracks: 'Press a recording in the list to see it here. ＋ keeps it as a track; 0 and 1 compare two',
        selectionEmptyHint: 'Open a folder to list every file here',
        btnOpenFile: 'Add files',
        browserEmptyPrompt: 'Add recordings. Audio and CSV files can also be dropped here',
        emptyAdd: 'Choose recordings',
        browserAbout: 'ⓘ About the browser version',
        browserAboutPrivacy: 'Audio is processed in this browser and never uploaded.',
        browserAboutFileLimits: 'Each file: up to 2 GiB (CSV: 48 MiB).',
        browserAboutSessionLimits: 'Comparison: up to 8 tracks. A step over a whole recording, such as a filter: about 20 min of 48 kHz stereo; choose a region of a longer one.',
        browserAboutRecipes: 'Bundled recipes run on the loaded tracks.',
        browserAboutUnsupported: 'Not available here: vscode.dev.',
        browserAboutLicenses: 'Licenses of the software in the browser version',
        btnRecord: '● Record',
        hintRecord: 'Record from a microphone: when you stop, the recording joins the table\'s "Added files", is shown as a track and is downloaded as WAV',
        hintRecordSaved: 'Record from a microphone: when you stop, the recording is saved as WAV in the opened folder (or where you choose when none is open), joins the table\'s "Added files" and is shown as a track',
        recordingStarting: 'Opening the microphone…',
        recordingAdding: 'Adding the recording…',
        recordingLive: '● Recording {time} / up to {max}',
        recordingInput: 'Input',
        recordingRaw: '{rate} Hz · {channels} ch · not processed by the app',
        recordingProcessed: '{rate} Hz · {channels} ch · the browser is processing the sound (echo or noise removal, automatic gain)',
        recordingLevel: 'Peak',
        recordingStop: '■ Stop and add',
        recordingCancel: 'Cancel',
        recordingAdded: 'Recorded {name} ({time}) and downloaded it.',
        recordingSaved: 'Recorded {name} ({time}) and saved it as {path}.',
        recordingLimitReachedFile: 'The recording reached the largest WAV file (4 GiB) and stopped. ',
        recordingNeedsSounddevice: 'Recording needs the Python package sounddevice in {command}. Analysis does not need it.',
        recordingNeedsPortAudio: 'Recording needs the PortAudio library, which sounddevice uses. On Ubuntu: sudo apt install libportaudio2',
        recordingInstall: 'Install sounddevice',
        recordingNotSaved: 'The recording was dropped.',
        recordingSaveLabel: 'Save recording',
        recordingElsewhere: 'Another Audio Analyzer panel is recording. Stop or cancel that recording first.',
        recordingGaps: ' The input dropped {count} block(s) that were not taken in time, so the take has gaps there.',
        recordingStoppedHidden: 'The panel was hidden, so recording stopped. ',
        recordingStoppedReplaced: 'Something else was opened in the panel, so recording stopped. ',
        recordingInterrupted: 'Recording was cut off, because Python stopped. What had been recorded until then is kept. ',
        recordingLeft: 'An earlier recording had been cut off before it was saved. ',
        recordingCut: 'Recording was cut off, because its temporary file could not be written ({reason}). What had been recorded until then is kept. ',
        recordingNoRoom: 'Nothing was recorded, because the temporary file could not be written ({reason}).',
        recordingNotWritten: 'The recording could not be saved as {path}: {reason}. It is still kept: choose another place.',
        recordingDropAsk: 'The recording ({time}) is not saved yet. Drop it?',
        recordingDropSave: 'Choose where to save…',
        recordingDrop: 'Drop the recording',
        recordingLimitReached: 'The recording reached the browser version\'s size limit and stopped. ',
        recordingCancelled: 'Recording cancelled.',
        recordingDenied: 'The browser did not allow the microphone. Allow it from the icon at the left of the address bar, then press Record again.',
        recordingNoDevice: 'No microphone was found.',
        recordingRemoteNoDevice: 'This window is opened on {remote}, so recording uses that machine\'s microphone, and it has none. Record in a local window or in the browser version.',
        recordingRemoteInput: 'This window is opened on {remote}: the recording comes from that machine\'s microphone, not this computer\'s.',
        recordingInsecure: 'The microphone can be used only when this page is opened over https or from localhost.',
        recordingFailed: 'Recording failed: {error}',
        recordingEmpty: 'Nothing was recorded: the microphone sent no sound.',
        recordingRateTooHigh: 'This input runs at {rate} Hz; the browser version reads up to {max} Hz. Choose another input, or set the device to a lower sample rate in the system\'s sound settings.',
        recordingLiveShow: '▸ Show the last {seconds} s',
        recordingLiveHide: '▾ Hide the waveform',
        recordingLiveLabel: 'The recording\'s last seconds, channel {channel}',
        recordingLiveName: 'Recording ch {channel}',
        browserAboutRecording: 'Recording: from a microphone the browser allows, with echo removal, noise removal and automatic gain off, at the device\'s sample rate, as 32-bit float WAV.',
        browserInputTooLarge: 'Each file must be {mib} MiB or smaller.',
        browserCsvTooLarge: 'Each CSV file must be {mib} MiB or smaller.',
        browserAggregateLimit: 'Browser session limit: up to {count} files. Remove a track first.',
        browserPreparing: 'Preparing local Python Worker / adding files…',
        browserSampleNotFound: 'No sample is named “{name}”. Choose one of these samples.',
        browserReady: 'waveform ready. {count} tracks; add more files to compare. No automatic playback.',
        browserWorkerFailed: 'Audio Worker failed; select the files again.',
        browserRemoveFailed: 'Could not remove the track: {error}',
        browserFolderReadFailed: 'Could not read the folder: {error}',
        browserFileFailed: '{file} could not be opened: {error}',
        leftOutSome: '{added} added. Not added ({count}): {names}. {reasons}',
        leftOutNone: 'Not added ({count}): {names}. {reasons}',
        browserPythonStarting: 'Python: starting…',
        browserPythonReady: 'Python: ready',
        browserPythonFailed: 'Python: failed to start',
        browserPythonStopped: 'Python: stopped (restarts when needed)',
        browserCleared: 'Worker cleared; audio memory released. Add short files.',
        browserRemoved: 'All tracks removed; audio memory released. Add short files.',
        browserExported: 'Selected regions exported as WAV.',
        browserExportWriting: 'Writing {name}: {percent}%',
        browserExportTooLarge: 'The regions are larger together than a ZIP file can hold (4 GiB). Export fewer tracks at a time.',
        browserExportLimit: 'Up to {mib} MiB in this browser; Chrome and Edge on a computer write longer regions.',
        browserExportDownload: 'No file to write to can be picked here: downloading the regions instead, up to {mib} MiB in total.',
        browserFolderOpened: 'Opened a folder with {count} audio or CSV files. Press a recording in the list to compare it; ＋ adds one more.',
        browserDropNoWav: 'Drop audio, .wdf or CSV files to add them as tracks; use Open Folder for folders.',
        calibrationNotApplied: 'The calibration could not be applied to the track: {error}',
        browserCalibrationNotKept: 'The browser did not store the calibration: it lasts until this page is closed.',
        dialogOk: 'OK',
        dialogDismiss: 'Close',
        browserUnavailable: 'Only in the VS Code version: not available in the browser.',

        btnOpenAnotherFolder: 'Open another folder',
        btnOpenFolder: 'Open Folder',
        selectionNoSupported: 'No supported audio files found.',
        spectrumSectionTitle: 'Power spectrum at cursor (all tracks overlaid)',
        btnStage: 'Compare',
        stageLayoutSide: 'One lane per track',
        stageLayoutSideShort: 'per track',
        stageStepsShort: 'Steps',
        stageViewMenu: 'View',
        roleChipHint: 'Role: base 0 or compare 1–3 (0–3 while focused)',
        roleChipOther: 'Another recording or condition in this role',
        roleNone: 'None',
        roleChoose: 'Role',
        stageChooseRoles: 'Choose recordings to compare: Role in the legend',
        stageChooseInList: 'Nothing is compared yet. Press 1 at a recording in the list to compare it',
        btnAnalysisSettings: 'Analysis',
        btnSpectrogramSettingsTitle: 'Analysis settings: the frequency analysis of the spectrograms and the cursor spectrum',
        btnSpectrumSettingsTitle: 'Analysis settings: the frequency analysis of the spectrograms and the cursor spectrum',
        toolbarZoomLabel: 'Time',
        btnZoomReset: 'All',
        toolbarExportLabel: 'Export',
        heightSpectrumLabel: 'Spectrum',
        btnOpenRecipe: 'Open recipe…',
        recipeOpened: 'Opened {name} in the step bar',
        recipeOpenedRegion: 'Opened {name} in the step bar, its region {range} with it (↶ takes both back)',
        recipeOpenNotRecipe: '{name} is not a wandas recipe',
        recipeOpenRegions: '{name} cuts out a region in more than one step, and the app has one region, so it cannot open',
        recipeOpenInputs: '{name} has {count} inputs and cannot open in the step bar: it takes a recipe with one input, or two (a reference and a response)',
        recipeOpenNotChain: '{name} branches or leaves steps unused, and the step bar runs one line of steps, so it cannot open',
        recipeOpenPair: '{name} cannot open in the step bar: its two inputs must take the same single channel, through the same steps, into one cross-channel step (the response over the reference)',
        btnSaveRecipe: 'Save analysis settings as recipe',
        btnSaveSteps: 'Save this recipe…',
        toolbarCursorLabel: 'Cursor',
        cursorDisplayHint: 'Cursor time: click a track, then fine-tune with ← → (Shift: 100 ms)',
        trackPlayTitle: 'Play / pause (to hear only part of the sound: drag a box on the spectrogram)',
        trackStopTitle: 'Stop',
        trackOffsetResetHint: 'Click: type an offset in ms / Double-click: reset to 0',
        offsetEditPlaceholder: 'ms',
        offsetEditAriaLabel: 'Track offset in milliseconds',
        analysisFailed: 'Analysis failed: ',
        cursorHelpKeys: '← →: move cursor   Shift+←→: 100 ms step   Space: play/pause',
        spectrumNoData: 'No track has data at the cursor position',
        spectrumLoading: 'Loading the spectrum...',
        spectrumAnalysisWindow: 'window',
        spectrumAnalysisWindowPerTrack: 'window differs per track (see the bands)',
        spectrogramLoading: 'Loading spectrogram...',
        spectrogramFailed: 'Spectrogram failed: {reason}',
        errorAnalysisSettings: "These settings don't fit this file (e.g. its length or sample rate). Review the settings, Recipe or region.",
        errorUnreadableFile: 'This file could not be read. Check that it exists and is a supported, undamaged audio or CSV file.',
        errorOutOfMemory: 'Not enough memory for this analysis. Remove some tracks, choose a shorter region, or lower the overlap.',
        errorBackendKilled: 'The computer probably ran out of memory, so the system stopped Python. Open fewer long recordings at once, or cut the recording into shorter files.',
        errorBackendKilledOn: 'The computer probably ran out of memory while working on {files}, so the system stopped Python. Open fewer long recordings at once, or cut the recording into shorter files.',
        errorInvalidInput: 'This request could not be processed.',
        errorAnalysisFailed: 'The analysis failed unexpectedly. Try again; if it keeps failing, report the details.',
        errorNotDownloaded: 'What a .wdf file is read with could not be downloaded. Check the connection, and try again.',
        csvRecordingEncoding: "This CSV's characters could not be read. Save it again as CSV UTF-8.",
        csvRecordingColumns: "Line {line} of this CSV has {found} values, but the row of names has {expected}. Give every column a name, or remove the extra values.",
        csvRecordingTimeText: "The first column of this CSV must be the time, but line {line} has \"{value}\". Write seconds, a date with a four-digit year, or a clock time with seconds.",
        csvRecordingTimeOrder: "The time in this CSV does not go up in line {line} (\"{value}\"). Excel drops the seconds of a date when it saves a CSV: show them in the cell's format, then save again.",
        csvRecordingTimeUneven: "The times in this CSV are not evenly spaced. Look for missing rows, and write dates as year-month-day.",
        csvRecordingTimeUnit: "This CSV has the unit of its time in line {line}, with another row of text below it. Write the unit in the lower row, or remove that row.",
        csvRecordingTimeNotSeconds: "The time in this CSV is not in a unit that can be read (line {line}: \"{value}\"). Write it in seconds, milliseconds or microseconds.",
        csvRecordingDecimalComma: "Line {line} of this CSV has a comma within a number (\"{value}\"). Write decimals with a point, and no commas between thousands.",
        csvRecordingTextCell: "Column \"{column}\" of this CSV has text in line {line} (\"{value}\"). Leave only numbers in the columns after the time.",
        csvRecordingEmptyCells: "This CSV has cells without a number ({count}), the first in line {line}, column \"{column}\". Fill them in, or remove those rows at the start or the end.",
        csvRecordingTooShort: "This CSV has fewer than two rows of numbers, so there is no sample rate.",
        settingsApplyHint: 'These recompute when you press Apply; the display below changes as you type.',
        reanalyzingStft: 'Recomputing STFT…',
        sourceChangedLane: 'The file changed after it was analysed',
        rowTooLarge: 'Not enough memory and disk space to draw this',
        rowTooShort: 'Shorter than the FFT size: choose a smaller one (⚙)',
        rowNoMemory: 'Not enough memory for these settings: use the default analysis (⚙)',
        rowNoMemoryOverlap: 'Not enough memory for these settings: use an overlap of {overlap}% (⚙)',
        rowDrawFailed: '— (could not be drawn)',
        reanalyzeChanged: 'Analyse again',
        reanalyzeChangedHint: 'The file changed on disk after it was analysed: analyse the tracks again',
        reanalyzingChanged: 'Analysing again…',
        reanalyzingDefault: 'Recomputing…',
        reanalyzingFiles: 'Recomputing STFT… ({count} files)',
        configurePython: 'Configure Python environment',
        helpClose: 'Close (Esc / ?)',
        helpRowSpace: 'play / pause',
        helpRowArrow: 'move the focused lane\'s cursor, even with the pointer on it  (Shift: fast)',
        helpRowWheel: 'scroll tracks  (Shift, or a sideways swipe: scroll in time)',
        helpRowCtrlWheel: 'zoom in time',
        helpRowDrag: 'on a track or a spectrogram: box zoom (on a track, also one plain drag after a press on Box zoom); across the cursor spectrum: the only band ▶ plays',
        helpRowShiftDrag: 'adjust track offset',
        helpRowDoubleClickEdge: 'collapse the file list; collapse or expand the spectrum',
        helpKeyWords: 'frame handle\t✥ of the frame\nstep chip\tstep',
        helpRowQuestion: 'toggle this help',
        helpRowPlotStep: 'step the readout of the plot under the pointer one point at a time (on the focused lane they move its cursor)',
        helpRowPlotZoom: 'zoom the horizontal axis of the plot under the pointer about its middle / show all of it',
        helpRowArrange: 'go to the arrangement on the left / right in the row of buttons at the top (Table … Trend); the chosen one can be dragged sideways, the recordings go with it',
        arrangeLabel: 'Arrangement',
        arrangeFind: 'Find',
        arrangeExamine: 'Examine',
        arrangeFollow: 'Follow',
        arrangeDistribution: 'Distribution',
        hintArrangeDistribution: 'Distribution: how a CSV column\'s values spread over the recordings, by group, on its own; Alt+drag across it to narrow the recordings ( [ and ] go to the next arrangement)',
        arrangeTracks: 'Tracks',
        arrangeCompare: 'Compare',
        hintArrangeTrend: 'Trend: the levels of the folder\'s recordings over the time each was made ( [ and ] go to the next arrangement)',
        hintArrangeTable: 'Table: every recording of the folder as a row ( [ and ] go to the next arrangement)',
        hintArrangeTiles: 'Tiles: the same recordings as small spectrograms, in the table\'s order ( [ and ] go to the next arrangement)',
        hintArrangeTracks: 'Tracks: each recording shown as its waveform over its spectrogram, on one time axis ( [ and ] go to the next arrangement)',
        hintArrangeCompare: 'Compare: the recordings overlaid at any step of the analysis ( [ and ] go to the next arrangement)',
        arrangeNeedsFolder: 'Open a folder to arrange its recordings this way.',
        arrangeNothingToCompare: 'Nothing to compare yet: show a recording as a track, or give one the role Compare 1 on the table (1–3 on a row).',
        helpRowEsc: 'close popover / help, take back a play whose sound is still being made (…), restore a maximized spectrum',
        entryColFile: 'File',
        entryColCondition: 'Cond. {n}',
        entryColLeq: 'Leq A-weighted',
        entryOpen: 'Open Compare',
        entryBaseGroup: 'Base group',
        entryBase: 'Base',
        trackNoAudio: 'No playback: this track has no decoded audio.',
        entrySourceGone: 'The file is no longer listed',
        browserFileChanged: 'The file was changed, moved or deleted after it was opened: open it again.',
        entryFolderLevel: 'Folder {n}',
        comparePlay: 'Play',
        stepNeedBelow: 'Must be below {max}',
        stepNeedPow2: 'A power of two from 64 to {max}',
        compareReport: 'Export folder (figure, values, recipe)',
        compareReportHint: 'This comparison in one folder: hand all of it over, 0-result.html is the page to open first. The .recipe.json in it is the steps alone; run by itself it also uses the first and last {ends} s of each recording, which Compare does not, so its numbers can differ',
        stageExportPng: 'Figure as PNG',
        entryBaseMedian: 'median of {count}',
        entryBaseMedianWaiting: '{done} of {total} computed · the median once all are',
        entryBaseMean: 'mean of {count}',
        entryBaseMeanWaiting: '{done} of {total} computed · the mean once all are',
        entryBaseCount: '{count} files, each as is',
        stageBaseAggregate: 'The line of the group: the median at each point',
        stageBaseAggregateBand: 'The line of the group: the median at each point. Band: from the smallest to the largest at each point',
        stageBaseAggregateInterval: 'The line of the group: the mean at each point. Band: the 95 % interval of that mean, from the number of recordings and how far they differ (Student\'s t). Were the recordings made again and again in the same way, about 95 % of such intervals would hold the mean of endlessly many recordings. It is not how far single recordings lie apart',
        stageTable: 'Table of levels',
        stageTableHint: 'The mean level of the base and of each condition compared, in each band',
        stageTableHead: '{axis}, mean of the recordings.',
        stageTableMark: '▲ higher, ▼ lower: the 95 % interval of the difference from the base does not include 0.',
        stageTableCell: 'difference {delta}',
        stageTableCellInterval: 'difference {delta} (95 % interval {low} to {high})',
        stageBandOf: 'Band shows',
        stageBandRange: 'Min–max',
        stageBandInterval: '95 % interval of mean',
        hintStageBandRange: 'The band goes from the smallest to the largest recording of the base at each point. The thick line is the median',
        hintStageBandInterval: 'The band is the 95 % interval of the base\'s mean at each point. The thick line, and what the difference is taken from, is then the mean instead of the median',
        stageSpread: 'Spread',
        stageSpreadLines: 'Lines',
        stageSpreadBand: 'Band',
        stageSpreadBoth: 'Both',
        hintStageSpreadLines: 'Draws each recording of the base as a thin line. Point at a line for its name and value',
        hintStageSpreadBand: 'Draws the band from the smallest to the largest recording of the base at each point. Point near a recording\'s place for its line, name and value',
        hintStageSpreadBoth: 'Draws the band and a thin line for each recording of the base',
        stageSpreadTooMany: 'A line for each recording is drawn for up to {n} recordings',
        stageBaseEach: 'Not aggregated: each recording\'s waveform as is',
        stageBaseList: 'Show in the table',
        reportCsv: 'report',
        reportRegionStart: 'Start s',
        reportRegionEnd: 'End s',
        reportOffset: 'Time offset s',
        reportDefinitions: 'definitions',
        reportFigure: 'figure',
        reportGroupFiles: 'Base group files',
        reportSaved: 'Report saved: ',
        reportPage: '0-result',
        reportPageNoResult: 'Compared recordings',
        reportPageRecordings: 'Recordings compared',
        reportPageOf: 'What it is of',
        reportPageSteps: 'Steps',
        reportPageCalibration: 'Calibration',
        reportPageCalibrated: 'Every recording compared is calibrated.',
        reportPageEnds: 'The first and last {ends} s of each recording are not used.',
        reportPageExcluded: 'Events left out',
        reportPageFiles: 'The other files of this folder',
        reportPageRecipe: 'Repeats the calculation: the steps, for wandas or to open in the app again. Run by itself it also uses the ends of each recording.',
        reportPageRecipeRun: 'Repeats the calculation in wandas: the steps. Run by itself it also uses the ends of each recording.',
        reportPageRecipeApp: 'The steps to open in the app again, with the region as compared.',
        reportPageRecipeLacks: 'Time offsets and events left out are not in it: {file} has them.',
        reportPageFigure: 'The figure above.',
        reportPageTable: 'Every value of the figure’s lines.',
        reportPageCsv: 'The recordings and what each is compared with, as a table.',
        reportPageDefinitions: 'What the comparison is of, with notes for whoever repeats it.',
        reportPageManifest: 'The conditions for a program or an AI agent to read. Its name and keys are the same in every language.',
        reportPageRecompute: 'Compute the same values again',
        reportPageRecomputeHow: 'With the recordings and Python, without WaveGaze. Run these two lines in this folder: each line of the figure is computed again and compared.',
        reportPageRecomputeFolder: '"<folder of the recordings>"',
        reportPageProgram: 'Computes the values again from the recordings with wandas alone, and says whether they match.',
        reportPageCsvReader: 'What recompute.py reads a CSV recording with.',
        reportPageMade: 'Written {when} by WaveGaze.',
        stepRegion: 'Region',
        stepAll: 'all',
        stepMetrics: 'Metrics',
        stepAverage: 'Average spectrum',
        stepSettings: 'Settings',
        stepApply: 'Apply',
        stepRecipeWarning: 'The saved recipe could not be read; the standard one is used.',
        compareNotEntry: '≠ table',
        stepPresetButton: 'Recipe: {name}',
        stepPresetEdited: '{name} (edited)',
        stepPresetCustom: 'Custom',
        stepPresetMenu: 'Start the steps from a recipe',
        stepPresetApplied: 'Steps replaced with “{name}” · ↶ to undo',
        presetSpectrumName: 'Average spectrum',
        presetSpectrumGraph: 'Spectrum',
        presetOctaveName: 'Band levels (A-weighted, 25 Hz–6.3 kHz)',
        presetOctaveGraph: '1/3 octave',
        presetSpectrogramName: 'Time and frequency',
        presetSpectrogramGraph: 'Spectrogram',
        presetLevelName: 'Level over time',
        presetLevelGraph: 'A-weighted RMS level (dB re the channel\'s reference)',
        presetLoudnessName: 'Loudness',
        presetLoudnessGraph: 'Loudness [sone]',
        presetRoughnessName: 'Roughness',
        presetRoughnessGraph: 'Roughness [asper]',
        stepHoldHint: 'Hold to see what this step does',
        stepHintNoHold: 'Nothing to compare on this screen; … changes its settings',
        stepAdd: 'Add a step',
        stepMenuTitle: 'Add a step here',
        stepMenuFilter: 'Filter operations',
        stepOffFrame: 'Cannot take the result here',
        stepOffMetric: 'Measures a sound: the result here is a metric\'s values already',
        stepOffRequired: 'Needs {params}, which the app cannot set yet',
        stepOffRefuses: 'Does not run on a {frame} ({reason})',
        stepOffUnavailable: 'Not available in the Web version (no {packages})',
        stepDefaultsOnly: 'defaults',
        stepNoSettings: 'No settings',
        stepAuto: 'auto',
        stepNone: 'none',
        stepParamNames: 'n_fft\tFFT size [samples]\nhop_length\tHop [samples]\nwin_length\tWindow length [samples]\nframe_length\tWindow length [samples]\nwindow\tWindow\ncutoff\tCutoff\nlow_cutoff\tLower cutoff\nhigh_cutoff\tUpper cutoff\norder\tOrder\nthreshold\tThreshold\nduration\tDuration\nlength\tLength [samples]\npre\tBefore the trigger\nslope\tEdge\nholdoff\tWait before the next\ntarget_sr\tNew sample rate\nfade_ms\tFade length\nmax_lag\tLargest lag\nfmin\tLowest frequency\nfmax\tHighest frequency\nn\tBands per octave\nG\tOctave base\nfr\tReference frequency\naverage\tAveraging\ndetrend\tDetrend\nallow_sparse\tAllow gaps between windows\nscaling\tScaling\nestimator\tEstimator\ncenter\tPad the ends\npad_mode\tPadding\npower\tMask exponent\ndB\tIn dB\nAw\tA-weighting\nfreq_weighting\tFrequency weighting\ntime_weighting\tTime weighting\nweighting\tWeighting\nfield_type\tSound field\noverlap\tOverlap (0–1)\nfloor\tFloor\nmode\tKeep\nexponent\tExponent\nnorm\tNorm\naxis\tAxis\nfill\tQuiet channels\nunit\tUnit\nother\tNumber\nreverse\tReversed\ntime_idx\tFrame number\nchannel_idx\tChannel\nstart\tStart\nend\tEnd\nreference\tTime origin\nvalue\tValue\nmapping\tNew names\nkey\tNumber or name\ndtype\tNumber type\nufunc\tFunction\nvalues\tValues\ntimes\tTimes\ntime\tTime\nevent_ids\tEvent numbers',
        stepMore: '{n} more ({names})',
        stepInputFiles: 'Input · {n} files',
        stepInput: 'Input',
        uiLocale: 'en',
        stepGroupFilter: 'Filters',
        stepGroupPrepare: 'Preparation',
        stepGroupTime: 'Over time',
        stepGroupFrequency: 'Frequency',
        stepGroupOther: 'Other',
        stepGroupArrange: 'Choose and rename',
        stepDragHint: 'drag to move it',
        stepMoved: 'Moved {op}',
        stepRemoveChip: 'Delete this step (Del)',
        stepHighpass: 'HPF',
        stepLowpass: 'LPF',
        stepBandpass: 'BPF',
        stepBandstop: 'BSF',
        stepAverageFft: '{name} {n}',
        stepNeedChannels: 'Needs two channels, and a file here has only one. Set its reference to the base recording (…), or remove it.',
        stepNeedChannelsRemove: 'Needs two channels, and a file here has only one. Remove it.',
        stepNarrowedChannels: '{op} leaves one channel: this step needs two. Move it before {op}, or remove one of them.',
        stepOffChannels: 'Needs two channels: a file here has only one',
        stepOffRate: '{rate} recordings only (these are {here}). For octave bands use “Octave bands”',
        stepNeedRate: '{op} runs on {rate} recordings only, and these are {here}. Remove it; for octave bands use “Octave bands” on the time signal.',
        stepReference: 'Reference',
        stepReferenceChannel: 'Channel of this recording',
        stepReferenceSlot: 'Base recording',
        stepReferenceSet: '{op}: reference {reference}',
        stagePairBase: 'vs base',
        stageVsBase: 'Measured against the base: {file}',
        entryBatchEvents: 'A Recipe must end with a Frame, not with the trigger\'s events. Add their mean, transfer function or coherence (＋) to export it.',
        entryBatchNoBase: 'A step here compares each file with the base recording, so it cannot be exported for many files. Set its reference to a channel (…) first.',
        stageNeedBaseFile: 'This step compares each recording with the base recording: choose one recording as Base (a group cannot be Base)',
        stepPairSelf: 'Choose two different channels: a channel with itself always gives the same',
        stepNeedChannel: 'Channel 1 to {n}',
        stepPair: 'ch{output} / ch{input}',
        stepPairOutput: 'Channel',
        stepPairInput: 'Reference channel',
        stepTrigger: 'Trigger',
        stepLoudness: 'Loudness',
        stepRoughness: 'Roughness',
        stepRoughnessBands: 'Roughness by band',
        stepSharpness: 'Sharpness',
        stepAWeighting: 'A-weighting',
        stepTriggerChannel: 'Trigger channel',
        stepRemove: 'Delete this step',
        stepNeedFrame: '{op} cannot take the result before it. Move it or remove it.',
        stepNeedSound: '{op} measures a sound, and the result before it is a metric\'s values. Remove one of the two.',
        stepFailedOn: 'Failed on a file ({reason}). Change the step or remove it.',
        stepAfterBroken: 'The step before ({op}) cannot run, so this one cannot either.',
        stepOctaveBroken: "The steps cannot run, so the table's 1/3-octave values cannot be computed.",
        entryChainBroken: "The steps cannot run · the table keeps the previous chain's values",
        stepTapHint: "Press: see this step's result · hold: see it without this step while held · …: settings, skip, move, remove",
        stepAdded: 'Added {op}. The files on screen are measured again.',
        stepPeakUnread: 'Added {op}. The tracks\' peak is not read yet, so its level starts at the step\'s own default, not at half the peak: set the level yourself.',
        stepPeakTooMany: 'Added {op}. Its level starts at the step\'s own default: the peak was not read because more than {limit} recordings are compared. Choose the recordings to compare, or set the level yourself.',
        stepRemoved: 'Removed {op}. Every file is measured again.',
        dsValue: 'Value',
        dsGroup: 'Group',
        dsGroupNone: 'None',
        dsGroupPrefix: 'Name before "_"',
        dsRows: '{n} rows',
        dsConditions: '{n} groups',
        conditionCount: '{n} recordings',
        condsLabel: 'Conditions of this arrangement',
        condSort: 'Sort',
        condTileSize: 'Size',
        condCount: '{n} recordings',
        condCountOf: '{n} of {total} recordings',
        condFilters: 'Filters {n}',
        condDistribution: 'Distribution',
        hintCondDistribution: 'The distribution of the chosen values with the list: Alt+drag across it narrows the list to a range. Off, the list has all the room',
        condPictures: 'Pictures',
        hintCondPictures: 'A small spectrogram at the left of each row. Reads the recordings of the rows in view (30 at a time at most); off, the table reads none',
        hintCondPicturesNoRoom: 'The table is too narrow for the pictures beside the file names: widen the window, or show fewer columns',
        hintCondPicturesDist: 'Each recording as a small spectrogram: at its value where 60 or fewer are in view and fit, else in a row below (reads those shown). Off: dots and bars',
        hintCondPicturesRow: 'The recordings as spectrograms in a row below, in the order of the value (reads those shown). Off: dots and bars only',
        thumbHead: 'Spectrogram',
        hintThumbHead: 'Each recording\'s spectrogram, small, on the one colour range the tiles use. Tiles shows them larger, with what the colours mean',
        entryMore: 'More conditions and actions',
        hintEntryMore: 'The conditions that have no room in this row, calibration, and the list\'s width',
        entryMoreData: 'Recordings',
        dsPickCsv: 'A CSV of values',
        dsCsvSource: 'CSV of values: {name} ({matched} of {total} match)',
        hintPickCsv: 'Pick one attribute CSV/TSV for these recordings (UTF-8, up to 20 MB and 128 columns)',
        dsCsvError: 'Could not read the CSV: {reason}',
        dsCsvRead: 'Read {name}: {matched} of {total} recordings matched',
        dsUnmatched: 'Unmatched {n}',
        hintUnmatched: 'CSV rows and recordings that did not match, and files of the folder that are no row of the table',
        dsNotListed: 'Not listed {n}',
        hintNotListed: 'Files of the folder that are no row of the table, and why',
        dsUnreadable: 'Unreadable {n}',
        hintUnreadable: 'Recordings that could not be read',
        dsExcluded: 'Excluded {n}',
        dsExcludedNow: 'Took out {name}',
        dsUndoExclude: 'Undo',
        hintSortHead: 'Click: sort by this column (again: the other way round)',
        hintExcluded: 'Recordings taken out of the table; restore them here',
        dsReasonMissing: 'No recording',
        dsReasonAmbiguous: 'Ambiguous',
        dsListSeparator: ', ',
        dsMoreCandidates: '{n} more',
        csvFaultNotCsv: 'Pick a CSV or TSV file.',
        csvFaultTooLarge: 'A CSV can be at most 20 MB, with 128 columns.',
        csvFaultNotUtf8: 'Save it again as a UTF-8 CSV or TSV.',
        csvFaultEmpty: 'The CSV is empty. It needs a header and rows of data.',
        csvFaultTooManyColumns: 'A CSV can have at most 128 columns.',
        csvFaultUnnamedColumn: 'A column has no name. Give every column a name in the header.',
        csvFaultRepeatedColumn: 'Two columns have the same name. Give each its own.',
        csvFaultAfterQuote: 'There is text after a closing quote. A quoted cell ends at its closing quote.',
        csvFaultQuoteInside: 'There is a quote inside a cell that is not quoted. Put the whole cell in double quotes, and write each quote inside it as two.',
        csvFaultOpenQuote: 'A quote is never closed. Check the double quotes in the CSV.',
        csvFaultNoRows: 'There are no rows of data under the header.',
        csvFaultNoNumbers: 'No column can be read as numbers. Write decimals with "." and no thousands separators.',
        csvColumnsMismatch: 'Data row {row} (line {lines} of the file) has {actual} columns, but the header (line {header}) has {expected}.',
        csvColumnsHintExtra: 'Look for a delimiter at the end of the row, or a {delimiter} inside a cell that is not in double quotes.',
        csvColumnsHintMissing: 'Keep a delimiter for every empty value, so the row has as many columns as the header.',
        csvDelimiterComma: 'comma (,)',
        csvDelimiterTab: 'tab',
        dsReasonRepeated: 'Repeated, not used',
        dsReasonNoRow: 'No CSV row',
        dsReasonUnreadable: 'Unreadable',
        faultHeader: 'Its start is damaged, or it is not the format its extension says.',
        faultEmpty: 'The file is empty (0 bytes).',
        faultGone: 'The file is no longer there (moved or deleted).',
        faultPermission: 'There is no permission to read the file.',
        faultChanged: 'The file was changed while it was read.',
        dsReasonTable: 'A table of values',
        dsReasonTableDetail: 'A CSV recording has evenly spaced times in seconds in its first column and numbers in every other one. To use these values: Add, then "A CSV of values".',
        dsCsvRow: 'CSV row {n}',
        dsReason: 'Reason',
        dsComputing: 'Computing {done} / {n}',
        figureAnalysing: 'analysing {left} of {n} recordings',
        figureDrawing: 'drawing',
        figureBefore: 'Conditions before · {doing}',
        dsRowSlot: 'More: memo, exclude',
        dsSlotCompare: 'Compare {n}',
        dsSlotPair: 'ch1 as Base, ch2 as Compare 1',
        dsRowMemo: 'Memo (M)',
        dsRowExclude: 'Take out of the table (restore it from “Excluded”)',
        dsRowExcludeShort: 'Exclude',
        dsRowExcludeMenu: 'Exclude this recording',
        dsRowRestore: 'Restore',
        dsMemoPlaceholder: 'What you noticed',
        dsMemoClose: 'Save and close',
        dsSortAsc: 'Ascending',
        dsSortDesc: 'Descending',
        dsFilterClear: 'Clear the filter from “{col}”',
        dsFilterSearch: 'Search',
        dsFilterAll: '(Select all)',
        dsFilterAllFound: '(Select all found)',
        dsFilterBlank: '(Blank)',
        dsFilterRangeSeparator: '–',
        dsFilterMoreValues: '{first} +{count} more',
        dsFilterMore: '{n} more: narrow with the search',
        dsFilterNone: 'No matching values',
        dsFilterRange: 'Range',
        dsFilterLow: 'From',
        dsFilterHigh: 'To',
        dsFilterAdd: '＋ Filter',
        dsConditionMark: 'Compare this group too (＋ adds it, × takes it off)',
        roleCells: 'Number of {name}',
        roleCellGive: 'Make it {role}',
        roleCellHas: '{role} now. Press to take it off (it stays in Tracks)',
        roleCellBase: 'The base. Press 0 at another recording to change it',
        roleCellOther: 'Other',
        roleCellOtherName: 'Compared without a number',
        entryAdded: '{name} is in Tracks now',
        entryThere: '{name} is in Tracks already',
        entryLooked: '{name} is shown for now. ＋ keeps it',
        trackPassing: 'temporary',
        trackPassingHint: 'Shown for now: the next recording you press takes its place',
        trackKeep: '＋ Keep',
        trackKeepHint: 'Keeps it as a track. A number keeps it too',
        trackKept: 'Kept as a track',
        tracksAndPassing: '{n} tracks and 1 temporary',
        trackAndPassing: '1 track and 1 temporary',
        passingAlone: '1 temporary',
        roleGiven: '{name}: {role}',
        roleTaken: '{name} has no number now',
        roleStays: '{name} stays the base. Press 0 at another recording to change it',
        entryChosenOnly: '{name} is chosen. Press its 1 to compare it',
        looseTake: 'Take off the {n} without a number',
        looseTaken: '{n} recordings are off the tracks (↶ brings them back)',
        looseTakeHint: 'Takes the recordings compared in no place off the tracks (↶ brings them back)',
        looseMakeRoom: 'Take off the {n} without a number and add {names}',
        looseMakeRoomHint: 'The recording asked for becomes a track and gets the number you gave it',
        editTracks: 'tracks',
        dsTrackMark: 'Show in Tracks (＋ adds it, × takes it off)',
        dsTracksOnly: 'Compared only {n}',
        hintTracksOnly: 'Show only the recordings compared and their base',
        dsTracksAll: 'Show all {n} listed files in Tracks',
        dsConditionsAll: 'Compare all {n} listed groups',
        dsConditionsNone: 'Stop comparing the {n} listed groups',
        dsTracksNone: 'Take the {n} listed files off the tracks',
        dsTracksRest: 'Show the other {n} listed files in Tracks too',
        dsTracksConfirm: '{n} files will be compared and analyzed.',
        dsTracksConfirmGo: 'Compare',
        dsFilterColumn: 'Column',
        dsFilterPickOne: 'Pick at least one value',
        dsFilterApplied: 'Narrowed to {n} rows',
        dsFilterSet: 'Make these {n} one group',
        dsFilterSetNone: 'Make these one group',
        hintFilterSet: 'Compares the recordings this filter leaves as one; the list stays filtered as it was',
        dsSetMade: 'Group of {n} recordings, compared: {name}',
        dsSetDissolve: 'Ungroup',
        hintSetDissolve: 'The group goes; its recordings stay in the list',
        dsSetDissolved: 'Ungrouped: {name}',
        dsFilterRemoved: 'Cleared the filter on {col}',
        dsFilterHead: 'Sort or filter by this column',
        dsFilterOn: 'Filtered: press to change',
        dsChipRemove: 'Remove this filter',
        dsBaseReset: 'The base is now the median of Compare 1\'s group in the new grouping',
        dsBaseGone: 'The base “{name}” was taken off: the new grouping has no such group.',
        dsBaseBack: 'Put it back',
        dsCh: 'ch',
        dsCancel: 'Cancel',
        dsProbing: 'Reading channels {done} / {n}',
        dsUnitRecording: 'recordings',
        dsDistCountAxis: 'Count per group [{unit}]',
        dsDistCsvAxis: '{col} (CSV column) [{unit}]',
        dsDistDrag: 'Alt+drag on the distribution to pick a range',
        dsDistPictures: 'One picture is one recording, at its value',
        dsDistDots: 'A dot is a recording: press to choose',
        dsDistMany: '{n} recordings in view are too many for pictures at their values: shown as {as}',
        dsDistClose: 'The values are too close together for pictures: shown as {as}',
        dsDistAsDots: 'dots',
        dsDistAsCounts: 'counts',
        dsDistLeaf: 'Press or drag across to choose a recording',
        dsDistOutside: 'The filter leaves no recording there: nothing else is chosen or played',
        dsDistUnfilter: 'Clear the filter',
        hintDistUnfilter: 'Clears the range of this value the list is narrowed to, so that every recording drawn can be chosen',
        leafLabel: 'Recordings in the order of the value',
        hintLeaf: 'Flick, turn the wheel or press ← / → to go along; press the middle picture to play from there',
        leafBack: 'Recordings of lower values',
        leafOn: 'Recordings of higher values',
        leafPlace: '{group}: {at} / {n}',
        leafSame: '{at} of {n} with this value',
        leafJoin: ' · ',
        dsDistNoteJoin: '. ',
        dsDistEmpty: 'No recording has this value under the filters.',
        dsNoneLeft: 'No recording matches',
        dsFiltersClear: 'Clear the filters',
        hintFiltersClear: 'Takes every filter off: all the recordings are listed again',
        dsDistGroups: '{n} groups',
        dsDistAll: 'All',
        dsValueNone: 'No number column',
        dsDistNoCsv: 'Pick a CSV to draw the distribution of its number columns.',
        dsDistNoNumber: 'This CSV has no column of numbers.',
        entryColDuration: 'Length [s]',
        entryColRate: 'fs [Hz]',
        entryColRateTitle: 'Sample rate',
        entryColCalibration: 'Calibration',
        entryCsvSlot: 'Slot',
        entryCsvMemo: 'Memo',
        entryCsvExcluded: 'Excluded',
        entryCsvFindings: 'Findings',
        entryCalibrated: 'Calibrated',
        entryUncalibrated: 'Uncalibrated',
        dsBaseNarrowed: ' (within {filters})',
        dsBaseFewer: ' · {n} without ch {ch} left out',
        dsBaseOtherUnits: ' · {n} of another level reference left out',
        dsBaseCompared: ' · {n} compared left out',
        dsBaseFailed: ' · {n} failed left out',
        dsBaseTooLarge: ' · {n} too large left out',
        stageFigureTooLarge: '— too large to draw: {n}',
        stageLeftOtherReference: ' (not drawn: another unit or reference)',
        stageLeftFailed: ' (not drawn: could not be computed)',
        stageLeftFailedWhy: ' (not drawn: {why})',
        stageNothingComputed: 'No recording could be computed here',
        stageNothingComputedWhy: 'No recording could be computed here: {why}',
        stageRegionEnd: 'the region is past the end of the recording',
        stageTooShort: 'too short for this step (the first and last 0.15 s of a recording are not used)',
        stageRegionOutside: 'at its time offset the recording has no part of the region',
        stageNoMemory: 'there is not enough free memory for a recording this long',
        stageNoOverlap: 'at their time offsets the recording and the base have no time in common',
        stageUnsettled: 'the first {s} s is left out because the calculation is still settling, and the part compared is no longer than that',
        stageSettling: 'First {s} s left out: the calculation is settling',
        hintStageOffset: 'Time offset set in Tracks. The recording is drawn, compared and played at that place on the tracks\' time axis; what has no time axis (the average spectrum of a whole recording) does not change',
        stageOffsetCount: '{n} with a time offset',
        stageOrder: 'the average spectrum has to come after the steps that work on the sound (such as a filter). Drag it after them, or press ↶',
        tracksReading: 'Reading the recordings {done} / {n}',
        dsBaseMissing: ' · {n} not computed yet',
        dsBasePending: ' · {n} still computing',
        dsBaseStale: ' · {n} of an earlier chain left out',
        dsBaseOtherBins: ' · {n} on another frequency axis left out',
        dsBaseOtherChannels: ' · {n} of another channel count left out',
        dsBaseEmpty: ' · {n} with nothing to show left out',
        dsBaseNoIdentity: ' · {n} waiting for the compared recording',
        reportMemo: 'Memo',
        reportShownValue: 'Shown: {value}',
        reportCondition: 'Group compared',
        reportBaseDefinition: 'Base definition',
        dsExportNotes: 'Memos and exclusions as CSV',
        dsExportTable: 'The table as CSV',
        toolbarMore: 'More: Zoom to frame, and the conditions this row has no room for',
        toolbarMoreExports: 'More: Zoom to frame, every export, and the conditions this row has no room for',
        dsBatch: 'The Recipe for many files…',
        stageConditionsScan: 'Analyse the {n} recordings of the groups with the same steps · about {time}',
        stageBaseScan: "Analyse the base group's {n} recordings with the same steps · about {time}",
        stageBaseNoLine: ' (not analysed: no line yet)',
        stepRegionImported: 'The region as the frame has it (its …, Clear the region: the whole file again; ↶: the region before)',
        hintBatch: 'The Recipe, the list of recordings and a script that runs it with wandas, as one folder: nothing runs in the app',
        dsBatchFiltered: 'Filtered: {n} recordings ({m} ch)',
        dsBatchAll: 'All: {n} recordings ({m} ch)',
        dsBatchNote: 'Nothing runs here: run run_recipe.py from the folder on your machine. It uses each recording whole; the plots leave out the first and last {ends} s, so the numbers can differ.',
        dsBatchGo: 'Export',
        dsBatchSaved: 'Exported the Recipe for {n} recordings: {folder}',
        hintExportNotes: 'The picked CSV as it was, with a memo and an excluded column added, to give back to whoever made it',
        dsDistPicked: 'Narrowed to {n} rows: × on the chip takes it off',
        dsBaseAuto: "Median of Compare 1's group",
        dsBaseAsk: 'Compare with what?',
        dsBaseGroupMedian: 'Median of {group}',
        dsBaseRecordings: 'A recording',
        dsBaseMore: '{n} more: narrow the list with a filter',
        dsBasePickOption: 'Tick recordings…',
        dsBasePick: 'Recordings to be the base',
        dsBasePickGo: 'Compare with these {n}',
        dsBaseSetRow: 'The base is now {name}',
        hintBasePick: 'What the others are compared with; press a recording in the list to compare it',
        dsBaseSet: 'The base is now the median of {group}',
        dsBaseSetAuto: "The base is now the median of Compare 1's group",
        stepUndo: 'Undo (Ctrl+Z)',
        stepRedo: 'Redo (Ctrl+Shift+Z)',
        stepUndone: 'Undone',
        stepTravelled: '{said}: {what}',
        editCompared: 'recordings compared',
        editBase: 'base',
        editBand: 'frequency band',
        editOffset: 'time offset',
        editLeftOut: 'recordings excluded',
        editRegion: 'region',
        stepRedone: 'Redone',
        stepBypass: 'Bypass: compute without this step (M)',
        stepBypassStart: 'Skip',
        stepBypassEnd: 'Stop skipping',
        stepEarlier: 'Earlier',
        stepEarlierHint: 'Move this step one place earlier',
        stepFilterSpectrum: 'Set on the spectrum',
        stepFilterSpectrumHint: 'Shows the spectrum with this filter\'s curve over it. Drag the handle on the curve to move the cutoff.',
        filterHandle: '{step}: {cutoff}',
        hintFilterHandle: 'Drag, or ← →: moves the cutoff. PageUp / PageDown: 1/3 octave. The result is computed once, when you let go. Esc: puts it back.',
        stepLater: 'Later',
        stepLaterHint: 'Move this step one place later',
        stepInsertAfter: 'Add a step after this',
        stepList: 'Steps: {n}',
        stepListHint: 'Every step, in the order they run',
        stepPresetBrief: 'Recipe',
        stepBypassOff: 'Turn the bypass off (M)',
        stepBypassed: 'Computing without {op}. Stop skipping it in its … to bring it back.',
        stepUnbypassed: '{op} is back in the chain',
        stepBypassing: ' ({ops} bypassed)',
        stepMenuEarlier: 'Goes in earlier',
        stepGoesBefore: 'Goes in before {step}',
        stepMenuOff: 'Not usable here',
        stepRegionStart: 'Start s',
        stepRegionEnd: 'End s',
        stepRegionPurpose: 'Cut a time range',
        stepRegionAdded: 'Added a region. … changes its range.',
        stepRegionCleared: 'Back to the whole file',
        stepRegionClear: 'Remove the region: the whole file again',
        stepRegionOrder: 'Enter the region as start < end, within the file',
        stepRegionThere: 'There is a region already (change it with its …)',
        stepCannotShow: 'This step cannot be shown: {why}',
        stepCannotShowFix: 'Drag the ⚠ step to a place it fits, or remove it from its …',
        stepInputHint: "Press: the files' waveforms as they come in",
        entryScanCancel: 'Cancel',
        entryMinutes: '{n} min',
        entrySeconds: '{n} s',
        stepNotDrawable: 'This step cannot be shown ({frame})',
        stepOpenCompare: 'Give files the role Compare 1–3 (1–3 on a row) to compare them at this step.',
        axisGain: 'Gain [dB]',
        axisTransferLevel: 'Transfer level [{unit}]',
        axisCoherence: 'Coherence γ² [–]',
        axisLoudness: 'Loudness',
        axisRms: 'RMS',
        axisRmsTimeWeighted: 'Time-weighted RMS',
        axisPower: 'Power',
        axisRaised: '{quantity}^{p}',
        axisQuantityUnknown: 'Value',
        axisUncalibrated: ', uncalibrated',
        axisSharpness: 'Sharpness',
        axisRoughness: 'Roughness',
        axisSpecificRoughness: 'Specific roughness',
        axisLevelOf: 'Level',
        axisBand: 'Band centre [Hz]',
        axisBark: 'Critical band [Bark]',
        axisQuefrency: 'Quefrency [s]',
        axisCepstrum: 'Real cepstrum [–]',
        axisLag: 'Lag [s]',
        axisDate: 'Recording time [date]',
        axisCorrelation: 'Correlation coefficient [–]',
        axisUnitUnknown: 'unit unknown',
        stageNoDelta: '— (Δ only between pictures of one kind on the same axes)',
        plotNoValue: '— (no value here)',
        plotSpread: ' (min–max {low} to {high})',
        plotMeanInterval: ' (95 % interval of the mean {low} to {high})',
        plotMeanIntervalLow: ' (95 % interval of the mean, lower end)',
        plotMeanIntervalHigh: ' (95 % interval of the mean, upper end)',
        plotInterval: ' (95 % interval of the difference {low} to {high})',
        plotSpreadLow: ' (min)',
        plotSpreadHigh: ' (max)',
        plotIntervalLow: ' (95 % interval of the difference, lower end)',
        plotIntervalHigh: ' (95 % interval of the difference, upper end)',
        plotLargestIn: ' (highest in {span})',
        stageTooLarge: '— (too much data to take the median and Δ at full resolution)',
        stageBusy: '— (busy with other figures: change the view to try again)',
        stageExportChanged: 'Not written: the data changed since the picture. It is drawn again; export again.',
        stageExportNone: 'Nothing to write yet: the spectrum overlay is not drawn.',
        stageCombineFailed: '— (the median and Δ could not be computed: the backend failed)',
        stageNoDeltaRate: '— (no sample-by-sample Δ between recordings at different sample rates)',
        stageNoDeltaUnit: '— (no Δ between recordings in different units or calibrations)',
        stageEventCounts: '{base} events in the base, {compare} in the compared',
        stageNoEvents: 'No event crossed the trigger level · lower it in …',
        stageEventOut: '{name} #{n} left out',
        stageEventIn: '{name} #{n} put back',
        stageEventClickOut: 'click to leave out',
        stageEventClickIn: 'left out · click to put back',
        stageEventsBack: 'The conditions changed, so the events left out are back',
        stageThreshold: 'Trigger level {value} {unit}',
        stageEventPlay: 'Play event #{n}',
        stageEventOutButton: 'Leave out event #{n}',
        stageEventInButton: 'Put back event #{n}',
        stageEventsUsed: 'Used {used}/{total}',
        stageEventsNoAnswer: 'No events answer',
        stageMaxDelta: 'Largest Δ: {at} · Base {base} · Compare {n} {compared} · Δ {delta}',
        stageMaxDeltaOnly: 'Largest Δ: {at} · Δ {delta}',
        hintStageDeltaListen: 'Click, or Enter: play the compared recording from its start through this band only (where the Δ stays at least half its largest, and 3 dB) / again: stop. The sound is the recording\'s own, every channel of it, without the steps. Every ▶ then plays this band; the × of Band in the bar at the bottom plays the whole sound again',
        ariaStageConclusion: 'What is compared',
        stageSteps: 'Steps: {steps}',
        stageStepsOpened: 'Fold the steps',
        hintStageSteps: 'The steps the figures are made with. Press to open them, to change them or to show another; press again to fold them.',
        stageConclusionCompared: '{compared} compared with {base}',
        stageConclusionGroup: 'the median of the base group',
        stageConclusionGroupMean: 'the mean of the base group',
        stageConclusionOf: '{step}{region}',
        stageConclusionUncalibrated: 'Not calibrated: a different recording gain shows as a difference too.',
        stageConclusionRead: 'Read the largest Δ',
        hintStageConclusionRead: 'Click, or Enter: reads the point where the two differ most, of every frequency (or of the range you zoomed to), on either scale of the axis: both values and the difference, with the band to listen through. The largest is not always what matters: see the levels too',
        stageDeltaOutside: ' · off this axis',
        stageDeltaShow: 'Show it',
        hintStageDeltaShow: 'Click, or Enter: the frequency axis goes linear, which begins at 0 Hz, and the point is marked on it. A log axis begins at 20 Hz',
        stageConclusionListen: 'Listen to {band}',
        stageConclusionHandOver: 'Export this result',
        hintStageBaseListen: 'Click, or Enter: play the base recording from its start through the same band / again: stop',
        stageStackShow: 'Overlay spectrograms',
        hintStageStack: 'Puts the compared recording\'s spectrogram over the base\'s and draws faint the heights where the Δ of their spectra (the Δ below) is small, so the heights that differ stand out. Drawing only: no value changes',
        stageStackRule: '{base} under, {compare} over · |Δ| ≤ {gone} dB: faint grey · ≥ {full} dB: full strength, in the colour of the higher one · Faint is not silent: a brief difference can hide there',
        stageStackRuleShort: 'Faint is not silent | Over {compare} · under {base}',
        stageStackHow: 'How to read',
        stageStackTitle: 'Spectrograms',
        stageStackLevels: '|Δ| ≤ {gone} dB: faint grey · ≥ {full} dB: full strength, in the colour of the higher one · A brief difference can hide where it is faint',
        stageStackMissing: 'Not in the spectrogram: {names}',
        stageStackMore: '{names} and {n} more',
        stageStackAnd: ', ',
        stageStackWith: 'Overlay this recording',
        stageStackChoose: 'Choose one to overlay',
        stageStackWaiting: 'Computing the two spectrograms…',
        stageFocusLabel: 'Spectrogram of the recording touched',
        stageFocusPin: 'Click the line to keep this open',
        stageFocusClose: 'Close this spectrogram (Esc)',
        stageFocusSide: 'Move this spectrogram to the other side',
        stageFocusWaiting: 'Computing the spectrogram…',
        hintStageFocus: 'Click: keep this recording\'s spectrogram open, and hear it with Touch plays on / Drag: zoom into the box / Double-click: reset zoom',
        stageStackApart: 'Not laid over one another: {why}. Shown one above the other, as they are.',
        stageStackNone: 'Nothing to lay over one another: {why}.',
        stageStackWhyLength: 'the two recordings are of different lengths (a region compares the same stretch of both)',
        stageStackWhyNoOverlap: 'at their time offsets the two recordings have no time in common',
        stageStackWhyRate: 'their sampling rates (their frequency points) differ',
        stageStackWhyReference: 'their unit, reference or channel count differs',
        stageStackWhyDelta: 'there is no Δ of the two to fade them by',
        stageStackWhyGroup: 'one of the two is a group of recordings, which has no one spectrogram',
        stageStackWhyRoles: 'choose a base and a recording to compare',
        ariaStageStackCanvas: 'Compare: the base\'s and the compared recording\'s spectrograms, one over the other',
        stageStackPngTitle: 'Save this picture as a PNG',
        stageStackPngRule: '|Δ| ≤ {gone} dB: faint grey / ≥ {full} dB: full strength, in the colour of the higher one (faint is not silent)',
        compareHintPlot: 'Drag: zoom into the box / Ctrl+Wheel: zoom / Shift+Wheel, swipe sideways: scroll / + −: zoom / Double-click: reset zoom',
        compareHintAxis: 'Double-click: set the range of this axis',
        compareDiffShow: 'Show Δ',
        outside192: '192 points',
        outsideMedian: 'group median',
        outsideDelta: 'Δ',
        outsideOutliers: 'outliers',
        stepOutsideHeading: 'Outside the Recipe (computed by the app)',
        stepOctave: '1/3 oct',
        stepFrameHint: 'wandas {op}',
        axisFrequency: 'Frequency [Hz]',
        axisOwnScaleLog: ' (log, this plot)',
        axisOwnScaleLinear: ' (linear, this plot)',
        axisLevelUncal: 'Level, uncalibrated [{label}]',
        axisLevelCal: 'Level [{label}]',
        axisDelta: 'Δ = {pair} [dB]',
        deltaPair: 'Compare {n} − Base',
        axisTime: 'Time [s]',
        axisTriggerTime: 'Time from trigger [s]',
        stepNeedAbove: 'Must be above {min}',
        stepNeedInteger: 'Must be a whole number',
        stepNeedValue: 'Enter a value (the field is empty)',
        hintSpectrogram: 'Average spectrum (n_fft, window): the curves of the comparison; hold to show the spectrograms instead',
        compareRefuseSlot: 'Nothing is compared yet: press 1 at a recording.',
        hintSpectrogramGroup: 'Hold to show spectrograms; with a group as the base there is no single file to show, so give a file the role Base (0)',
        screenHelpTitle: 'Help',
        helpOpen: '? Help',
        hintHelpOpen: 'How to use, keys and symbols (? / F1)',
        helpFeedback: 'Send a comment or a problem', hintHelpFeedback: 'Opens a short form on GitHub, which is public. Only the version of this application is filled in: no file name, sound or result is sent',
        helpFlow: 'Open files or a folder; the row of buttons at the top arranges the recordings (Table, Tiles, Tracks…); listen and look\nCompare: pick the base and the recordings to compare (the role buttons in the legend, keys 0–3); “Read the largest Δ” reads the point where they differ most in the range shown, and ▶ beside it then plays the band there\n“Steps: …” opens the step bar: click a step to see its result, ＋ adds a wandas step; then “Export this result”',
        helpSpectrogramTitle: 'How to read a spectrogram',
        helpSpectrogram: 'Time runs across. Frequency goes up: low sounds at the bottom, high ones at the top\nThe colour is the level: the higher, the darker in a light theme and the brighter in a dark one\nA horizontal line is a steady tone; a vertical stripe is a short sound over many frequencies, such as a knock or a click\nA slanted line is a tone whose frequency changes, as when a motor speeds up or a bird calls',
        screenHelpSymbols: '＋ / × (first column)\tcompare the row\'s recording too / no longer (T, or Enter / Space on it); on the head: all those listed\n● ■ ◆ (on a step)\ta step\'s output: a time signal / an image / a spectrum\ndistribution\tthe chosen value per group: bars, a dot per recording when a group has few, a tick per recording below them\nAlt+drag on it\ta range of the value: a chip that narrows the table (× or Esc takes it off)\n┃ (coloured)\ta row with a role, in the role\'s colour\n0–3\tthe roles: 0 the base, 1–3 the recordings to compare (keys 0–3 on a row, or the role buttons in the legend of Compare); from the fourth on a recording has a colour and no number\nblue\tbase\nyellow / purple / magenta\tcompare 1 / 2 / 3 (badge and line)\ngreen\tΔ (compare − base), not good or bad\norange\ta step that cannot run, or a recording that could not be read',
        hintRegionMark: 'The comparison uses another region than the table; click to go back to it',
        hintStepChip: 'A step of the scan Recipe; … changes its settings',
        hintEntryMaximize: 'Double-click an empty part of this row to widen the table over the whole window, or to put it back beside the tracks (Esc puts it back too; dragging the panel\'s edge past 60 % of the window widens it). The row of buttons at the top goes between the arrangements',
        hintRowPlay: 'Play this recording',
        hintConditionOpen: 'List its recordings',
        hintConditionClose: 'Close its recordings',
        hintRowStop: 'Stop',
        helpRowStepKeys: 'step bar: press a step to see its Frame in the comparison, hold it to see what it does, ＋ adds a wandas operation, Delete on a step removes it',
        helpRowStepBypass: 'step bar: M on a step bypasses it (kept in place, skipped), M again brings it back',
        helpRowStepUndo: 'undo and redo what was changed in the comparison: steps, region, recordings, base, band, time offset, exclusions (↶ ↷ in the step bar)',
        helpCompareEventKey: 'Click an event line',
        helpCompareEvent: 'leave that event of the recording out of the steps after the trigger, or put it back',
        helpSectionGeneral: 'Everywhere',
        helpSectionLanes: 'Tracks',
        helpSectionEntry: 'Table and Tiles',
        helpSectionCompare: 'Compare',
        helpSectionSteps: 'Step bar',
        helpSectionSymbols: 'Symbols and colours',
        helpRowResizeKeys: 'on a focused resize edge: move it (Shift: faster; Home / End: smallest / largest)',
        helpRowHarmonicsKey: 'Click a line of the cursor spectrum',
        helpRowHarmonics: 'draw harmonic lines (1× to 10×) from the peak beside the click, or from the click where there is none; click their first line to remove them (while ▼ Peaks is on)',
        helpRowStepMenuEnter: 'in ＋\'s filter: add the first operation listed',
        helpEntryRows: 'move between rows (in Tiles: a row of tiles up or down)',
        helpEntryTiles: 'in Tiles, and in Distribution with the recordings in a row: the one before or after',
        helpEntryExclude: 'exclude the row and go to the next',
        helpEntrySlot: 'give the row this number; again takes it off',
        helpEntryBase: 'make the row the base',
        helpEntryOpen: 'show the row\'s recording in Tracks (beside the tracks); elsewhere, open Compare',
        helpEntryPlay: 'play or stop, as Play in the bar at the bottom (the recording heard last, or chosen since)',
        helpEntryTrack: 'show the row\'s recording in Tracks, or no longer (as its ＋ / ×)',
        helpEntryMemo: 'write a memo on the row',
        helpEntryEsc: 'close a setting, a filter, then the focused row; maximized, the table shrinks',
        helpCompareSlot: 'tap: compare that role; hold: compare it until released',
        helpCompareBase: 'switch the base between the base file (0) and the group median',
        helpCompareZoom: 'zoom the horizontal axis in / out / back to all of it',
        helpComparePlay: 'play or stop, as Play in the bar at the bottom (▶ in the legend: any of them)',
        helpCompareEsc: 'close a setting, then go back to where Compare was opened from (Table, Tiles or Tracks)',
        helpCompareLayoutKey: 'One lane per track',
        helpCompareLayout: 'the tracks as a step of the Recipe, drawn over one another or each in its lane',
        helpCompareDiff: 'show the difference (compare − base) under the overlay',
        ariaRowCanvas: '{file} · {channel} · waveform and spectrogram',
        ariaStageOverlayCanvas: 'Compare: the tracks at the step shown',
        ariaResizeTrackHeight: 'Track height',
        ariaResizeSpectrumHeight: 'Spectrum panel height',
        ariaResizeSidebar: 'Width of the file list',
        helpRowStepDrag: 'step bar: drag a step to move it (the region stays where it is)',
        helpRowZoomKeys: 'zoom in / out / all',
        playbackTimePrefix: '▶',
        playbackDisplayTitle: 'Playback position',
        clipBadgePossible: 'CLIP?',
        clipBadgeOver: 'Over 1',
        clipBadgeTitle: 'At full scale: {n} samples of a channel (3 or more). Likely clipped',
        clipBadgePossibleTitle: 'At full scale: {n} of a channel\'s samples (3 or more is CLIP). Possibly clipped',
        clipBadgeOverTitle: 'Goes over 1 (full scale): {n} samples of a channel. A float file can hold them; playback or a 16-bit file cuts them',
        cutBadge: 'Cut off',
        cutBadgeTitle: 'The file ends early: {seconds} s of the {declared} s its header says. The copy or the recording may have stopped halfway',
        peakLabel: 'Max',
        calibrationBadgeUncalibratedHint: 'Uncalibrated full scale (dBFS)',
        calibrationBadgeRawHint: 'Uncalibrated raw input units (dB re 1 input unit)',
        calibrationBadgePartial: 'Partly calibrated',
        calibrationBadgePartialHint: 'Some channels use physical calibration',
        calibrationBadgeSourceChangedHint: 'Calibration of {n} channel(s) not applied: the file\'s content changed since it was calibrated. Calibrate the track again, or use Calibrate all',
        calibrationFactorLabel: 'factor',
        calibrationButtonLabel: 'Cal',
        calibrationButtonTitle: 'Configure per-channel calibration',
        calibrationButtonAria: 'Configure calibration',
        btnFollowCursorTitle: 'Auto-scroll to keep cursor centered during playback (key: F)',
        btnZoomDrag: 'Box zoom',
        hintZoomDrag: 'Then drag a box on a track: the view zooms into it, once. Alt+drag does the same at any time. Esc or this button again: cancel. (A plain drag on a track places the frame that is listened to.)',
        zoomDragTip: 'Drag a box on a track: the view zooms into it. Esc cancels.',
        hintZoomDragRows: 'Drag a box: zoom into it / Esc: cancel',
        frameControlsLabel: 'Frame',
        frameHandle: 'Frame: move it by a drag or the arrow keys',
        hintFrameHandle: 'Drag: move the frame / With the focus here: ← → ↑ ↓ move the frame / Shift+arrows: its right end, its top / Ctrl+arrows (or Alt): its left end, its foot / Delete: take the frame away',
        btnFrameZoom: '⇔ Zoom to frame',
        hintFrameZoom: 'Zoom to the frame: its time, and on the spectrograms its band (L)',
        btnFrameWholeSound: 'Band ×',
        hintFrameWholeSound: 'Take the band away: ▶ plays every frequency again (the loop stays)',
        btnFrameWholeTime: 'Region ×',
        hintFrameWholeTime: 'Take the loop away: ▶ plays on from the cursor (the band stays)',
        helpRowFrameKeys: 'move the frame; Shift: its right end / top; Ctrl or Alt: its left end / foot; Delete: take it away (Tab reaches the handle ✥ beside the frame, and its Zoom to frame, Band ×, Region ×)',
        btnTouchPlays: 'Touch plays',
        hintTouchPlays: 'On: a click on a track (its waveform or spectrogram) puts the cursor there and plays from there; inside the frame it plays the frame from there; a click on a tile picks it and plays it from there. Press to turn it off: a click then only puts the cursor (▶ and Space play). It stays as you leave it.',
        touchPlaysOn: 'Touch plays: on. A click on a track or a tile plays it from there.',
        touchPlaysOff: 'Touch plays: off. A click only puts the cursor; ▶ and Space play.',
        bottomControlsLabel: 'Playback and roles',
        playBarPlay: 'Play',
        playBarStop: 'Stop',
        hintPlayBar: 'Play or stop (Space). Plays the recording heard last, or the one chosen since: its name is beside the button. In Tracks and Compare from the cursor, or the frame where one is placed; elsewhere from its start (where it was paused, on from there)',
        playBarNothing: 'Pick a recording first: none is chosen to play.',
        playModesLabel: 'How it plays',
        playModeRepeat: 'Repeat',
        playModeThrough: 'Play through',
        playModeFollow: 'Follow',
        hintPlayModeRepeat: 'Repeat: playback goes round the frame\'s width (the loop). A drag on a track places the frame; pressed here, a loop switched off is on again, and one taken away comes back',
        hintPlayModeThrough: 'Play through: from the cursor to the end, with no loop. Pressed while a loop is set, the loop is switched off and stays placed (Repeat switches it on again; the band stays as it is)',
        playModeNoLoop: 'No loop to repeat yet: drag on a track to place the frame (its width is the loop).',
        playModeTiles: 'A tile plays once, over the time shown: Repeat and Play through are for the tracks. "Play the next one after" is under Details.',
        playModeCompare: 'In Compare playback keeps to the region (its chip in the step bar, the frame in Tracks); without one it plays the whole recording.',
        roleBarLabel: 'Roles',
        roleBarCompare: '＋ Compare',
        hintRoleBarFilled: 'Role {slot} ({role}): {name}. Press to go to it. With Touch plays on, Tracks and Compare also play it, and Tiles play it where you are (again stops). While another recording plays, it goes on from the same time',
        hintRoleBarEmpty: 'Role {slot} ({role}) is empty. Press to give it to the chosen recording',
        roleBarNoChosen: 'Pick a recording first (a row, a tile or a track): the role goes to it.',
        hintRoleBarMedianTaken: 'No base was chosen: it is {name}. Press to make the chosen recording the base',
        roleBarMedian: 'Base: {name}, a calculated line. {near}. Another base is chosen in Base, over the list',
        roleBarMedianShort: 'Median',
        nearestName: 'nearest: {name}', nearestReading: 'nearest: reading…', nearestHeld: 'find the nearest of {n}', nearestNone: 'nothing to hear',
        hintNearest: 'Press to hear {name}, the recording whose averaged spectrum is nearest to the median. The base stays the median',
        hintNearestReading: 'The recordings are being read to find the one nearest to the median',
        hintNearestHeld: 'Press to read the {n} recordings of the median and find the one nearest to it',
        nearestAsked: 'Reading {n} recordings to find the one nearest to the median. Press again to hear it',
        nearestUnread: 'None of the median\'s recordings could be read, so there is nothing to hear for it',
        nearestApart: 'The median has no recording on the scale of the one compared, so there is nothing to hear for it',
        nearestFailed: 'The recording nearest to the median could not be found: its calculation failed',
        playBarDetails: 'Details',
        hintPlayBarDetails: 'Playback controls used less often, and those this bar has no room for',
        playBarDetailsLimits: 'Details: a region or a band is set (its times and frequencies are here)',
        playBarStopBack: 'Stop and go back to where it started',
        typedRegion: 'Region',
        typedBand: 'Band heard',
        typedFrom: 'start',
        typedTo: 'end',
        typedLow: 'low',
        typedHigh: 'high',
        typedSet: 'Set',
        chipRegion: 'Region',
        chipEvent: 'Event',
        chipBand: 'Band',
        chipRegionWhole: 'whole',
        chipBandWhole: 'all',
        chipBandMaking: '{band}…',
        hintChipRegion: 'The time every ▶ plays, and what is computed over it. Press to type its start and end',
        hintChipBand: 'The band of frequencies every ▶ plays, or leaves out. Press to type the low and the high end',
        hintPlayBarAt: 'The recording ▶ plays',
        regionThrough: 'Listen through the region',
        bandThrough: 'Listen through the band',
        hintRegionThrough: 'On: every ▶ plays this time alone. Off: the whole recording is heard, and the region stays placed (what is computed over it stays too). What plays goes on from where it is. A switches the region and the band together',
        hintBandThrough: 'On: every ▶ plays the band alone, or all but it, as chosen beside. Off: the whole sound is heard, and the band stays placed. What plays goes on from where it is. A switches the region and the band together',
        bandHeardLabel: 'What is heard of the band',
        bandHeardOnly: 'Only',
        bandHeardWithout: 'Without',
        hintBandHeardOnly: 'Every ▶ plays these frequencies alone. What plays goes on from where it is; figures and comparison stay as they are',
        hintBandHeardWithout: 'Every ▶ plays the sound without these frequencies. What plays goes on from where it is; figures and comparison stay as they are',
        bandWithout: 'all but {band}',
        bandMissed: '{hz} is not heard: playing {band}',
        bandMissedOff: 'Band off',
        hintBandMissedOff: 'Play every frequency; the band stays where it is, to be switched on again',
        listenSwitchNothing: 'No region and no band to switch: drag on a spectrogram to place the frame.',
        helpRowListenSwitch: 'hear it with and without the frame: the region and the band off, and on again as they were. What plays goes on from where it is',
        typedRegionClear: 'Clear the region',
        typedBandClear: 'Clear the band',
        typedInvalid: 'Type two numbers of {least} or more, the second larger',
        hintTypedRegion: 'Plays, compares and exports only this part of the recordings',
        hintTypedBand: 'Sets the band ▶ plays, alone or left out as chosen in the bar; its level is not raised',
        hintTypedRegionClear: 'Takes the region off: the whole recordings again',
        hintTypedBandClear: 'Takes the band off: the whole sound again',
        typedOutside: 'The recordings end at {end}',
        soundAsRecorded: 'Sounds play with their level unchanged',
        hintPlayBarStopBack: 'Stops the track and puts the cursor back where playback started (as a track\'s ■)',
        helpRowTouch: 'put the cursor there and play from there; inside the frame: the frame stays and is played from there (Touch plays, in the bar at the bottom, turns the sound off: the click then only puts the cursor). Double-click: undo the zoom, and take that click back',
        helpEntryTouch: 'pick the tile and play it; again stops it; inside the frame it plays from the place clicked (off with Touch plays in the bar at the bottom). Double-click: the larger view',
        hintRowClickPlays: 'Click: play from there (inside the frame: play the frame from there)',
        hintRowClickPlaces: 'Click: put the cursor there',
        btnLinkScales: 'Link axes',
        hintLinkScales: 'Same amplitude, colour (dB) and frequency scale on every track, per unit (not the cursor spectrum below)',
        btnFrequencyLog: 'Hz log',
        btnFrequencyLinear: 'Hz linear',
        hintFrequencyScale: 'Frequency axis log or linear (every figure)',
        btnPeakMarks: '▼ Peaks',
        hintPeakMarks: 'Show or hide the cursor spectrum\'s peak marks: the few highest of those well above their surroundings, not every component (off: a click draws no harmonic lines)',
        harmonicsShown: 'Harmonic lines: multiples of {frequency}',
        harmonicsShownFrom: 'Harmonic lines: multiples of {frequency} (from the spectrum at {time})',
        hintHarmonicsFrom: 'These lines were taken from {frequency} on the spectrum at {time} and stay there as the cursor moves. Click a ▼ to take them from a peak of the spectrum shown now',
        btnHarmonicsClear: '✕ Remove',
        hintHarmonicsClear: 'Remove the harmonic lines (or click their first line)',
        btnHold: 'Hold {name} at this time',
        btnHoldAgain: 'Hold {name} at this time instead',
        hintHold: 'Keep this recording\'s spectrum line as it is at the time shown, and compare it with other times as the cursor moves',
        hintHoldSame: 'The line held is of this time. Move the cursor to hold another',
        hintHoldNone: 'This recording has no spectrum at the time shown',
        hintHoldClear: 'Take the held line off',
        heldLine: 'Held: {name} {time}',
        heldLineName: '{name} (held {time})',
        heldBeside: ' (held {time}: {value})',
        cursorBeside: ' ({time}: {value})',
        heldTag: 'Held {time}',
        heldSaid: 'Held the line of {name} at {time}. Move the cursor, and the lines of the two times are drawn over each other',
        heldOff: 'The held line is off',
        listenBandFailed: 'Could not make the sound of {band}: {why}',
        rangeScaleTitle: 'Scale',
        rangeScaleShared: 'Shared',
        rangeScaleLog: 'Log',
        rangeScaleLinear: 'Linear',
        specSettingsAuto: 'Use the default analysis',
        specSettingsStftLegend: 'Analysis',
        specSettingsNFft: 'FFT size',
        specSettingsOverlap: 'Overlap',
        specSettingsWindow: 'Window',
        specSettingsDisplayLegend: 'Display',
        specSettingsDbMin: 'Level range low (dB)',
        specSettingsDbMax: 'Level range high (dB)',
        specSettingsMaxFreqHz: 'Max frequency (Hz)',
        specSettingsPlaceholderAuto: 'auto',
        specSettingsPlaceholderNyquist: 'Nyquist',
        specSettingsColorRange: 'Level range (dB)',
        specSettingsReset: 'Defaults',
        specSettingsDisplayNote: 'The level range is the spectrograms\' colours and the cursor spectrum\'s dB axis; the max frequency is both figures\'.',
        specSettingsWindowBoxcar: 'Rectangular',
        btnExportPng: 'Figures as PNG',
        btnExportPngTitle: 'Export visible tracks as PNG',
        btnExportCsv: 'Spectra as CSV',
        btnExportCsvTitle: 'Export spectrum data as CSV',
        btnZoomToSelection: '⇔ Zoom to frame',
        btnZoomToSelectionTitle: 'Zoom to the frame: its loop, and on the spectrograms its band (L)',
        helpRowFollowCursor: 'toggle follow-cursor (auto-scroll during playback)',
        helpRowZoomToSelection: 'zoom to the frame (its loop, and on the spectrograms its band)',
        btnExportWav: 'The region as WAV',
        btnExportWavTitle: 'Export loop region as WAV (requires loop selection)',
        exportWavNoOverlap: 'Selected time range does not overlap a visible track.',
        exportWavNoLoop: 'No loop region selected. Drag on the waveform to create a loop first.',
        ariaToolbar: 'Main toolbar',
        ariaZoomOut: 'Zoom out',
        ariaZoomIn: 'Zoom in',
        ariaZoomReset: 'All (show the whole time range)',
        ariaRemoveTrack: 'Remove track',
        ariaTrackPlay: 'Play / pause track',
        ariaTrackStop: 'Stop track',
        ariaOffsetUp: 'Increase offset',
        ariaOffsetDown: 'Decrease offset',
        ariaOffsetValue: 'Track offset',
        btnExportReport: 'Report (Markdown or Notebook)',
        btnExportReportTitle: 'Export analysis report as Markdown or Jupyter Notebook',
        exportReportNoData: 'No analysis data to export.',
        recipeSaveNoData: 'No analysis to save as a recipe.',
        reportFormatMarkdown: 'Markdown (.md)',
        reportFormatNotebook: 'Jupyter Notebook (.ipynb)',
        reportFormatPlaceholder: 'Select report format',
        reportSaveLabel: 'Export Report',
        reportExportedPrefix: 'Report exported → ',
        recipeSaveLabel: 'Save Recipe',
        recipeSavedPrefix: 'Recipe saved → ',
        fileCountOne: '1 file',
        fileCountMany: '{count} files',
        exportSelectOutputFolder: 'Select output folder',
        exportWavComplete: 'WAV export complete ({files}) → {folder}',
        exportWavPartial: 'WAV export: {succeeded} succeeded, {failed} failed — {errors}',
        noSupportedAudioFiles: 'No supported audio files were found in {path}',
        fileNotInSession: 'Not a file this panel lists: {path}',
        summaryNoFolder: 'Open a folder first: the summary is of a folder\'s recordings.',
        summaryNoStorage: 'There is nowhere to keep the summary: VS Code gave this window no storage.',
        directoryListingProgress: 'Listing audio files in {path}',
        directoryListingTruncated: 'Listed the first {count} entries of {path} only. Open a subfolder to see the rest.',
        directoryListingLeftOut: 'Not listed from {path}, because reading failed: {names}',
        openTargetFailed: 'Could not open {path}: {reason}',
        progressSyncCalibration: 'Synchronizing calibration ({files})',
        progressRecomputeSpectrogram: 'Recomputing spectrogram ({files})',
        progressApplyCalibration: 'Applying calibration ({files})',
        dialogSelectAudioDirectory: 'Select audio directory',
        dialogSelectAudioFile: 'Select audio file',
        dialogAnalyzeAudioTarget: 'Analyze audio file or folder',
        dialogAudioFilesFilter: 'Audio Files',
        calScaleFullScale: 'full scale',
        calScaleRawUnits: 'raw input units',
        calUncalibratedSummary: 'Uncalibrated {scale} ({units})',
        calSummary: 'factor {factor}; {unit}',
        calSourceChanged: 'Not applied: the file\'s content changed since it was calibrated. Confirm again ({summary})',
        calEmbeddedSummary: 'Saved in the file ({summary}; {reference})',
        calNoChannels: 'No audio channels are available for calibration.',
        calResetAllLabel: 'Reset all channels to {scale}',
        calResetAllDescription: 'Remove the saved calibration profile for this file',
        calChannelLabel: 'Channel {n}: {label}',
        entryCalibrateAll: 'Calibrate all',
        hintCalibrateAll: 'Give the recordings listed one calibration of one channel',
        tilesViewTable: 'Table',
        tilesViewTiles: 'Tiles',
        tilesLabel: 'Recordings as spectrograms',
        tilesEmpty: 'No recording to show',
        tilesColourKey: 'Colour of the tiles',
        tilesSizes: 'Size of the tiles',
        tilesSizeSmall: 'S',
        tilesSizeMedium: 'M',
        tilesSizeLarge: 'L',
        tilesSizeSmallName: 'Small tiles',
        tilesSizeMediumName: 'Medium tiles',
        tilesSizeLargeName: 'Large tiles',
        tilesByGroup: 'Rows per {group}',
        tilesGroupHead: '{group} ({n})',
        tilesChain: 'Play the next one after',
        tilesPlaying: 'Playing',
        tilesCannotPlay: '{name} cannot be played here',
        tilesNothingShown: '{name} has no sound in the time shown',
        tileLengthUnknown: '{name}: its length could not be read, so the frame\'s time could not be cut from it',
        nothingInFrame: '{name} has no sound in the frame\'s time',
        nothingAtThisTime: '{name} has no sound at this time: played from the start',
        littleAtThisTime: 'Less than 1 s of {name} is left from this time: played from the start',
        hintTileClick: 'Click: pick the recording',
        hintTileClickPlays: 'Click: pick the recording and play from there (inside the frame: play the frame from there)',
        hintTileDoubleClick: 'Double-click: larger view',
        tilesLarge: 'Larger view (double-click a tile; ← → pick another)',
        tilesLargeClose: 'Close the larger view (Esc)',
        tilesLargeBase: 'Base: {name}',
        tilesLargeNoBase: 'No recording has the role Base: give one 0 to see it beside.',
        tilesLargeIsBase: 'This recording is the base.',
        tilesNoStore: 'Tile pictures cannot be kept here: no folder is open, or the workspace has nowhere to keep them.',
        tilesMakeCurrent: 'Every tile\'s picture is made ({n})',
        tilesMakeToMake: 'Pictures made: {kept} of {total} · {todo} to make',
        tilesMake: 'Make the rest',
        hintTilesMake: 'Makes the pictures of the tiles not made yet and keeps them, so scrolling to them shows them at once',
        tilesMakeStop: 'Stop',
        tilesMaking: 'Making pictures {done} / {total}',
        tilesMakeStopped: 'Stopped at {done} / {total}. The pictures made are kept.',
        tilesMakeFailed: '{n} could not be made',
        tilesMakeAbsent: '{n} files not found',
        tilesRangeTime: 'Time {low}–{high} s',
        tilesRangeTimeOwn: 'Time: each its own',
        tilesRangeFrequency: 'Frequency {low}–{high} Hz',
        tilesRangeColour: 'Colour range of all tiles',
        tilesFit: 'Recordings of other lengths',
        tilesFitTogether: 'Same for all',
        tilesFitOwn: 'Each its own',
        tilesFitTogetherNote: 'Every tile from 0 to the longest recording ({s} s); a shorter one ends where it ends.',
        tilesFitOwnNote: 'Each tile over its own whole length (each its own time scale).',
        tilesFitTypedNote: 'Every tile over the range typed, and ▶ plays only that time. Same for all takes it off (from 0 to the longest recording).',
        tilesFitAlready: 'Already so: {note}',
        tileWaiting: '…',
        tileTooShort: 'Too short for a spectrogram',
        tileNoPicture: 'No picture could be kept',
        trendOpen: 'Trend',
        trendLabel: 'Levels over recording time',
        trendBandsName: '1/{n} oct ch{channel}',
        trendUpdate: 'Update summary',
        hintTrendUpdate: 'Reads the recordings not summarized yet and keeps each one\'s levels',
        trendStop: 'Stop',
        trendReading: 'Reading the summary…',
        trendNoSummary: 'No summary yet. "Update summary" reads the recordings and keeps each one\'s levels.',
        trendNoLine: 'No line to draw: a line needs two recordings with a time in their names.',
        trendFewTimed: 'No line to draw: it needs two recordings with a date (and time) in their names, such as mic1_20260305_143000.wav (5 March 2026, 14:30:00). Here {named} of {all} names have one.',
        trendFewStill: '"Update summary" can still keep the levels of each recording for later.',
        trendCurrent: 'Summary is up to date ({n} recordings)',
        trendToRead: '{n} recordings to read ({new} new, {changed} changed)',
        trendEstimate: 'about {time}',
        trendProgress: 'Reading {done} / {total}',
        trendProgressLeft: 'Reading {done} / {total} · about {time} left',
        trendStopped: 'Stopped at {done} / {total}. What was read is kept.',
        trendLost: 'Python ended during the update. What was read is kept: "Update summary" goes on from there.',
        trendNoteNarrowed: 'Narrowed as the table is: {n} files',
        trendNoteUntimed: '{n} with no time in the name',
        trendNoteSilent: '{n} with a silent channel',
        trendNoteFailed: '{n} failed',
        trendFailures: 'What failed, and why',
        trendFailuresMore: '{n} more',
        trendNoteSourceChanged: '{n} with a calibration of other content',
        trendNoteInvalid: '{n} with a calibration that cannot be applied',
        trendNoteBandsDiffer: '{n} whose 1/3-octave bands differ: band picture not drawn',
        trendNoteSingle: '{n} lines of one recording not drawn',
        trendNoteAbsent: '{n} files not found',
        trendBandsSwitch: 'Band picture',
        trendBandsLevel: 'Level',
        trendBandsSpread: 'Difference from median',
        hintTrendBandsSpread: 'Colour each recording\'s bands by how far they are from the median of the recordings shown, and list the recordings farthest from it',
        trendSpreadName: '{name} − median',
        trendSpreadPair: 'Recording − median',
        trendUsual: 'Median: for each band, over the {n} recordings shown (of those that have the band). Red: above the median; blue: below; grey: no recording, or no level in that band.',
        trendFarTitle: 'Farthest from the median',
        trendFarHow: 'distance = root mean square over the bands of the difference from the median · top {shown} of {n}',
        trendFarRecording: 'Recording',
        trendFarTime: 'Time',
        trendFarDistance: 'Distance',
        trendFarBand: 'Farthest band',
        trendFarPick: 'Press a row: its column is marked with a line and its difference from the median is drawn band by band.',
        trendDiffTitle: '{name}: difference from the median, band by band · 0 = the median of each band',
        trendDiffLabel: 'Difference from the median, band by band',
        trendExample: '{name} → {time}',
        trendExamples: 'Time read from the name: {list}',
        trendSeconds: '{n} s',
        trendMinutes: '{n} min',
        trendHours: '{n} h',
        bulkCalNoFiles: 'No recordings are listed.',
        bulkCalReading: 'Reading {n} recordings for calibration',
        bulkCalNoneReadable: 'None of the listed recordings could be read.',
        bulkCalPickChannel: 'Which channel to calibrate',
        bulkCalChannelFiles: '{n} recordings',
        bulkCalScopePlaceholder: '{n} recordings already have a calibration on this channel',
        bulkCalScopeUncalibrated: 'Only recordings not calibrated ({n})',
        bulkCalScopeUncalibratedDetail: 'The calibrated ones stay as they are',
        bulkCalScopeOverwrite: 'Also overwrite the calibrated ones ({n})',
        bulkCalTitle: 'Calibrate all — {channel}',
        bulkCalFactorPrompt: 'Physical value of 1 in the file\'s units; checked against each recording\'s peak.',
        bulkCalPrefillFrom: 'Starting values from {file} ({date}).',
        bulkCalPrefillNone: 'No recording of the list is calibrated on this channel.',
        bulkCalPrefillNoneEmbedded: 'Only .wdf files of the list carry a calibration of this channel, in the file; they are left as they are.',
        bulkCalConfirm: 'Calibrate {n} recordings?',
        bulkCalConfirmValues: '{channel}: factor {factor}, unit {unit}, reference {reference}',
        bulkCalConfirmSpan: 'Recordings from {from} to {to}.',
        bulkCalConfirmOverwrite: '{n} of them are overwritten.',
        bulkCalKept: '{n} already calibrated, left as they are.',
        bulkCalWithoutChannel: '{n} without this channel, left out.',
        bulkCalOutOfRange: '{n} where the factor is outside the range the peak allows, left out.',
        bulkCalUnreadable: '{n} could not be read, left out.',
        bulkCalApply: 'Calibrate',
        bulkCalNothing: 'No recording gets this calibration.',
        bulkCalDone: 'Calibrated {n} recordings ({channel}).',
        bulkCalChangedMeanwhile: '{n} changed meanwhile and were left out.',
        bulkCalUndo: 'Undo',
        bulkCalUndone: 'Put back the calibration of {n} recordings.',
        bulkCalUndoKept: '{n} changed since and stay as they are.',
        bulkCalUndoGone: 'A later Calibrate all replaced it: nothing was put back.',
        bulkCalChangedWhileRead: 'The file was written to while it was read.',
        calConfigurePlaceholder: 'Configure calibration for {file}',
        calResetDone: 'Calibration reset to {scale}: {file}',
        calModeCalibratedLabel: 'Calibrated physical quantity',
        calModeCalibratedDescription: 'Convert values in {scale} to a physical quantity before analysis',
        calModeUncalibratedLabel: 'Uncalibrated {scale}',
        calModeUncalibratedDescription: 'Use {scale} ({units}) for this channel',
        calFactorTitle: 'Calibration factor — {channel}',
        calFactorPrompt: 'Physical value = value in {scale} × factor',
        calUnitTitle: 'Physical unit — {channel}',
        calUnitPrompt: 'Examples: Pa, m/s^2, V. Use \'1\' for a dimensionless physical quantity.',
        calUnitRequired: 'Enter a unit, or \'1\' for dimensionless data.',
        calNumberInvalid: 'Enter a number above 0 without its unit, such as 0.00002 or 2e-5 (from 1e-150 to 1e150).',
        calFactorTooLarge: 'Too large for this channel\'s largest sample: enter {maximum} or less.',
        calReferenceTitle: 'Level reference — {channel}',
        calReferencePromptPa: '20 µPa is 0.00002 Pa and produces dB SPL.',
        calReferencePrompt: 'Reference value in {unit}.',
        ariaDragHandle: 'Drag to reorder track',
        announceAnalyzing: 'Analyzing: {msg}',
        announceAnalysisDone: 'Analysis complete: {count} tracks',
        announceTrackRemoved: 'Track {n} removed',
        announceExportPngStarted: 'PNG export started',
        announceExportPngFailed: 'PNG export failed: no visible canvases',
        announceExportCsvStarted: 'CSV export started',
        announceExportCsvFailed: 'CSV export failed: no spectrum data at cursor',
        saveFileTitle: 'Save {name}',
        exportPngBusy: 'Exporting PNG…',
        exportPngDone: 'PNG exported: {name}',
        exportPngPartial: 'PNG exported with rows that are not drawn (each says why in the image): {name}',
        exportCsvBusy: 'Exporting CSV…',
        exportCsvDone: 'CSV exported: {name}',
        ariaSpecZoomIn: 'Spectrum zoom in',
        ariaSpecZoomOut: 'Spectrum zoom out',
        ariaSpecZoomReset: 'All (show the whole spectrum)',
        btnSpecZoomReset: 'All',
        specRangeTitle: 'Range',
        waveRangeAxisAmplitude: 'Amplitude',
        specRangeMin: 'Min',
        specRangeMax: 'Max',
        specRangeAuto: 'Auto',
        specRangeErrorMinMax: 'Min must be smaller than Max',
        specRangeErrorOutside: 'This range is outside the axis',
        specRangeClose: 'Close',
        rangeAxisX: 'X axis',
        rangeAxisY: 'Y axis',
        rangeAxisColor: 'Color',
        helpRowWaveRectZoom: 'on a track or a spectrogram: place the frame (its width is the loop; on a spectrogram its height is the band ▶ plays); drag inside the frame to move it (Shift pressed after the drag has begun keeps it to one direction; pressed before, it shifts the track in time), an edge to change the loop (left, right) or the band (top, foot); on every other plot: box zoom',
        hintTrackSplit: 'Drag to share the track between waveform and spectrogram (all tracks)',
        trackSplitLabel: 'Waveform / spectrogram split',
        hintZoomOut: 'Zoom out in time (key: −)',
        hintZoomIn: 'Zoom in in time (key: +)',
        hintZoomReset: 'Show the whole time range of the tracks (key: R, or double-click a lane)',
        hintOpenRecipe: 'Put a wandas .recipe.json in the step bar and run it on the compared recordings',
        hintSaveRecipe: 'Save the bottom panel analysis over whole files, with its current settings, as a recipe. The steps made in Compare are not in it: save those from the recipe menu there',
        hintSaveSteps: 'Save the steps on the bar, with the region, as a wandas .recipe.json. Steps that are off or cannot run, and events left out, are not in it. Run by itself it also uses the first and last {ends} s of each recording, which Compare does not, so its numbers can differ',
        stepsSaved: 'Recipe saved: {name}',
        stepsSavedWithout: 'Recipe saved: {name}. Not in it, as they are off or cannot run: {steps}',
        stepsSavedEvents: '{said}. It opens in the step bar again, but does not run in wandas: it ends with a trigger\'s events. A step after them, such as their average, makes it run',
        stepsSavedOneWay: '{said}. It runs in wandas, but cannot open in the step bar again: the base and the compared recording take different channels',
        hintSpecZoomOut: 'Zoom the spectrum out',
        hintSpecZoomIn: 'Zoom the spectrum in (or drag a box on the spectrum)',
        hintSpecZoomReset: 'Show the whole spectrum (or double-click the plot)',
        hintSpectrumFft: 'FFT spectrum at the cursor',
        hintSpectrumOctave1: '1/1 octave band levels at the cursor (wandas noct_spectrum)',
        hintSpectrumOctave3: '1/3 octave band levels at the cursor (wandas noct_spectrum)',
        hintRemoveTrack: 'Remove this track from the comparison',
        hintOffsetUp: 'Offset +10 ms',
        trackMore: 'Time',
        trackMoreHint: 'Time offset',
        trackUp: 'One row up',
        trackDown: 'One row down',
        trackFirst: 'This is the first row',
        trackLast: 'This is the last row',
        entryListWidth: 'List width',
        entryListNarrow: 'Narrow',
        entryListUsual: 'Usual',
        entryListWide: 'Wide',
        offsetStepUp: '+10 ms',
        offsetStepDown: '−10 ms',
        offsetEdit: 'Type an offset…',
        offsetReset: 'Reset the offset to 0',
        hintOffsetDown: 'Offset −10 ms',
        hintTrackHeightResizer: 'Drag to change the track height',
        hintSpectrumHeightResizer: 'Drag to change the spectrum height; double-click to collapse or expand it',
        hintTreeResizer: 'Drag to change the sidebar width; double-click to collapse it',
        selectionListButton: 'Recordings: {n}',
        hintCollapseSidebar: 'Collapse the file list',
        hintExpandSidebar: 'Show the file list',
        hintCollapseSpectrum: 'Collapse the power spectrum',
        hintExpandSpectrum: 'Show the power spectrum',
        hintMaximizeSpectrum: 'Maximize the power spectrum (Esc restores)',
        hintRestoreSpectrum: 'Restore the layout (Esc)',
        hintOpenFile: 'Add audio files from anywhere: they join the table\'s "Added files" and are shown as tracks at once',
        hintOpenFolder: 'Open another folder of audio files',
        hintWheelGestures: 'Wheel: scroll tracks / Ctrl+Wheel: zoom / Shift+Wheel, swipe sideways: scroll in time',
        hintDoubleClickResetZoom: 'Double-click: reset zoom',
        hintPictureDrag: 'Drag: place the frame (width = region, height = the band ▶ plays) / Alt+Drag: zoom into the box / Ctrl+Wheel: zoom',
        hintRowDrag: 'Drag: place the frame (width = loop; on the spectrogram, height = the band ▶ plays) / Alt+Drag: zoom into the box / Shift+Drag: shift track in time',
        hintSpectrumPlot: 'Alt+drag: place the band ▶ plays / Drag: zoom into the box / Click: harmonic lines from the peak beside the click, or from the click where there is none (again: remove; with ▼ Peaks on) / Double-click: reset zoom / ← →: step through frequency bins',
        hintSpectrogramColorbar: 'Double-click: set the colour scale (dB)',
        hintSpecAuto: 'Use the default STFT settings',
        hintSpecNFft: 'FFT length in samples: larger gives finer frequency resolution',
        hintSpecOverlap: 'Frame overlap: larger gives finer time steps',
        hintSpecWindow: 'Window function applied to each frame',
        hintSpecDisplay: 'Display range, applied immediately (empty = auto)',
        hintSpecReset: 'Restore the default settings',
        hintSpecApply: 'Recompute the spectrograms and the cursor spectrum with these STFT settings',
        hintBrowserOpenFolder: 'Open a folder in the table',
        hintBrowserAbout: 'Show limits, unavailable features and how audio is handled',
        pairReferenceHint: 'Set reference of the transfer function',
        pairReferenceClearHint: 'Clear the reference',
        pairReferenceBadge: 'Reference',
        pairReferenceSet: 'Set reference',
        pairAverages: '{n} avg',
        pairStep: 'Δf {step}',
        pairStepHint: 'Δf is the step between two frequency points. γ² reads low at a resonance sharper than it: a larger FFT size (…) makes it finer',
        btnExportPairPng: 'Transfer function and coherence as PNG',
        btnExportPairCsv: 'Transfer function and coherence as CSV',
        pairExportNone: 'Nothing to write yet: the transfer function is not drawn.',
        pairExportFailed: 'The transfer function could not be written. Export it again.',
        pairFewAveragesHint: 'Few averages: γ² reads high. Widen the range or raise the overlap',
        pairResampledHint: 'Resampled to the reference rate',
        pairNoOverlapHint: 'No overlap with the reference in the range',
        pairTooShortHint: 'Overlap shorter than one FFT frame',
        pairOtherUnitHint: 'Calibrated to a different unit, so not drawn on this gain axis',
        pairPhaseLabel: 'Phase [°]',
        pairSectionTitle: 'Transfer function and coherence against the reference',
        pairFigureName: 'Transfer function and coherence',
        pairWaiting: 'Computing…',
        pairNoResponses: 'Show another channel to compare with the reference',
        pairFailed: 'Pair spectrum failed: {error}',
        hintPairDivider: 'Drag to change the split',
        hintOctaveDisabledByPair: 'Octave bands are off while a reference is set',
        hintPairPlot: 'Averaged over the loop region, or the whole overlap without one',
        pyTooltipSelect: 'Click to select the Python environment',
        pyTooltipMissingDeps: 'Python packages are missing or incompatible. Click to select an environment or install them.',
        pyTooltipMissingInterpreter: 'The Python interpreter was not found. Click to select another environment.',
        pyTooltipNoInterpreterRuns: 'No Python interpreter could be run. Click to select an environment.',
        pyTooltipTooOld: 'Python {minimum} or later is needed. Click to select an environment.',
        pyTooltipPipUnavailable: 'pip is not available in this environment. Click to select another environment.',
        pyTooltipCheckFailed: 'The Python environment check failed. Click to select another environment.',
        pyTooltipImporting: 'Importing the Python analysis modules in the background.',
        pyTooltipBackendFailed: 'The Python backend failed to start: {message}',
        analysisPythonNotReady: 'The Python environment is not ready for analysis. Install the packages or select another environment from the Python item in the status bar.',
        pyTooltipBackendStopped: 'The Python backend stopped: {message}. It restarts on the next request.',
        pyStatusImporting: 'Python: importing modules',
        pyPickInstall: 'Install the packages...',
        pyPickPlaceholder: 'Select the Python environment for WaveGaze Audio Analyzer',
        pyPickFromPythonExtension: 'Selected in the Python extension',
        pyPickFromVirtualEnv: 'Active virtual environment (VIRTUAL_ENV)',
        pyPickWorkspaceVenv: 'Virtual environment in this workspace',
        pyPickCurrent: 'Current',
        pyPickOther: 'Other',
        pyPickCreateVenv: 'Create .venv and install packages',
        pyPickCreateVenvDetail: 'Runs python -m venv .venv in the workspace and installs the required packages',
        pyPickBrowse: 'Browse...',
        pyPickBrowseOpenLabel: 'Select Python environment',
        pyInterpreterNotFound: 'Python interpreter not found: {command}. Select an environment, or try the browser version, which needs no Python.',
        pyNoInterpreterRuns: 'No Python interpreter could be run. Tried: {tried}. Set audioWandasAnalyzer.pythonCommand to a Python environment folder or interpreter (Select Environment does it), or try the browser version, which needs no Python.',
        pyNoPython: 'Python was not found. Install Python {recommended} or later (64-bit) from python.org, restart VS Code, and open the recording again. The browser version needs no Python. Tried: {tried}.',
        pyNoPythonInFolder: 'No Python in this folder: {path}. Choose the folder of a virtual environment (such as .venv) or the folder Python is installed in. The environment used until now stays selected.',
        pyTooOld: 'WaveGaze Audio Analyzer needs Python {minimum} or later. Tried: {tried}. Set audioWandasAnalyzer.pythonCommand to a Python environment folder or interpreter (Select Environment does it), or try the browser version, which needs no Python.',
        pyCandidateNotFound: 'not found',
        pyCandidateFailed: 'did not run: {detail}',
        pyPipUnavailable: 'pip is not available in {command}. Select another environment or create one.',
        pyCheckFailed: 'Could not check the Python packages in {command}. See the log for details.',
        pyMissingPackages: 'WaveGaze Audio Analyzer needs compatible Python packages in {command}: {packages}',
        pyReplacesPackages: '{command} has {installed}, which is newer than WaveGaze Audio Analyzer works with: it needs {packages}. Installing here would replace yours with an older version. A separate environment leaves it as it is.',
        pyExternallyManaged: '{command} is managed by the operating system (PEP 668), so packages cannot be installed into it. Create an environment or select another one.',
        pyBtnInstall: 'Install',
        pyBtnCreateShared: 'Create Environment (about 570 MB)',
        pyBtnUseShared: 'Use the WaveGaze Environment',
        pySharedName: 'WaveGaze environment',
        pyPickSharedDescription: 'Used for every folder',
        pyPickCreateSharedDetail: 'Made once in the extension\'s own storage and used for every folder',
        pySharedBusy: 'The Python environment is being created already, perhaps in another window. It is used here too when it is ready.',
        pySharedInstalling: 'Packages are being installed into the WaveGaze environment already, perhaps from another window. Try again when that is done.',
        pyVenvMoved: 'This Python wrote the environment to another place than {path} (Python from the Microsoft Store does). Install Python from python.org, or create a .venv in the folder you have open (Select Environment).',
        pyBtnSelect: 'Select Environment',
        pyBtnShowLog: 'Show Log',
        pyBtnOpenBrowser: 'Try Browser Version',
        pyBtnGetPython: 'Get Python',
        pyBtnRetry: 'Try Again',
        pyInstallProgress: 'Installing Python packages into {command}',
        pyCreateVenvProgress: 'Creating {path}',
        pyInstallSucceeded: 'Python packages installed.',
        pyInstallFailed: 'Installing the Python packages failed. See the log for details.',
        pyNoNetwork: 'The Python packages could not be downloaded: the package server (pypi.org) was not reached. Check the network connection, and a proxy where there is one, then try again.',
        pyDiskFull: 'The Python packages could not be installed: the disk is full. About 1 GB of free space is needed while installing.',
        pyNotForThisPython: 'Some of the packages are not available for this Python: it may be newer than they support, or a 32-bit one. Install another Python (64-bit, such as the version before), and select it. See the log for details.',
        pyNotStored: 'The environment is ready ({path}), but it is not selected, because VS Code could not save the setting: {error}',
        pyInstallTimedOut: 'Installing the Python packages took longer than {minutes} minutes and was stopped.',
        pyInstallCancelled: 'Installing the Python packages was cancelled.',
        pyVenvFailed: 'Creating {path} failed. See the log for details.',
        pyVenvNoEnsurepip: 'Creating {path} failed because the venv module is unavailable (on Debian or Ubuntu, install python3-venv).',
        pySavedToUserSettings: 'This workspace is in Restricted Mode, so {command} was saved to your user settings.',
        pyUntrustedWorkspacePath: '{command} is a path inside this workspace, and Restricted Mode does not start programs from an untrusted workspace. Trust the workspace or select an interpreter by its full path.',
        pyTooltipUntrustedWorkspacePath: 'Restricted Mode: the interpreter path points into this workspace. Click to select another environment.',
        welcomeDropLabel: 'Drop audio files or folders here',
        welcomeDropDescription: 'Click to choose a file or folder',
        welcomeDropCommand: 'Analyze File or Folder',
        welcomeSamplesLabel: 'Open the samples',
        welcomeSamplesDescription: 'Synthetic recordings to try every view',
        samplesPickFolder: 'Write the samples here',
        samplesWriting: 'Writing the samples…',
        samplesPickSet: 'Which samples? Pick an example',
        samplesMenu: 'Samples',
        addMenu: '＋ Add',
        hintAddMenu: 'Recordings, another folder, a CSV of values for the recordings, or a sample set',
        hintExportMenu: 'What is written out: this arrangement\'s figures and sound, and the table',
        keptMenu: 'Saved',
        hintKeptMenu: 'Save what is compared under a name, with its region, band and steps, and go back to it with one press',
        keptNone: 'No comparison saved yet',
        keptKeepNow: 'Save what is compared now as',
        keptNothing: 'Compare a recording to save it here',
        keptKeep: 'Save',
        hintKeptKeep: 'Saves the recordings, the base, the region, the band and the steps under this name, for this folder',
        keptNameFirst: 'Type a name first',
        keptKept: 'Saved as “{name}”',
        keptBack: 'Back to “{name}” (Ctrl+Z undoes it)',
        keptRefused: 'Cannot go back to “{name}”, nothing was changed. {why}',
        keptGone: 'Not listed now: {names}.',
        keptExcluded: 'Excluded now: {names}.',
        keptFewer: 'No longer in it: {names}.',
        keptMore: 'New in it: {n}.',
        keptOf: '{compared} against {base}',
        keptProposed: '{compared} vs {base}',
        keptAnd: ', ',
        keptOthers: ' and {n} more',
        keptBand: 'Band {band}',
        keptWithout: 'without {band}',
        keptUndo: 'Back to before “{name}”',
        hintKeptUndo: 'Puts back what was compared before, with its region, band and steps',
        keptRename: 'Rename',
        keptRenameField: 'Name of “{name}”',
        keptRenameSave: 'Save',
        keptRemove: 'Remove it from this list; the recordings stay',
        keptRemoveOf: 'Remove “{name}”',
        keptRemoved: 'Removed “{name}”',
        keptPutBack: 'Put “{name}” back',
        exportOfTracks: 'The tracks shown',
        exportOfCompare: 'This comparison',
        exportOfTable: 'The table of recordings',
        samplesWritten: 'Samples in {path}. {next}',
        ownDataGuide: 'What to record to do the same with your own data',
        ownDataGuideUrl: 'https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.md',
        analysisProgressTitle: 'Analyzing {files} with wandas',
        calibrationNoPanel: 'Open an audio analysis panel before configuring calibration.',
        calibrationNoChannels: 'The active analysis panel has no calibratable audio channels.',
        calibrationPickTrack: 'Select a track to calibrate',
        calibrationChannelFallback: 'Channel {n}',
    },
    ja: {
        panelTitle: 'WaveGaze Audio Analyzer',
        emptyAllExcluded: 'すべてのトラックが除外されています',
        samplesChoose: 'サンプルで試す：見たい例を選んでください',
        sampleStartHere: '最初はここから',
        sampleStartTag: 'はじめて', sampleStartTitle: 'まず聴いて見る', sampleStartText: 'ファンの音 2 本。片方にだけ高い音を足してあります。再生して、波形とスペクトログラムで見比べます。',
        sampleInspectTag: '検査', sampleInspectTitle: '音を足した 4 台を見つける', sampleInspectText: 'ファン 12 台の音を絵で見比べ、聴いて、重ねて、書き出すまでを試します。1 台ごとの値（score、ライン、製造日）の CSV 付き。',
        sampleDesignsTag: '設計案', sampleDesignsTitle: 'A・B・C、3 本ずつの平均を比べる', sampleDesignsText: '3 つの設計案の合成ノイズ、3 本ずつ。案ごとの平均と、差の 95 % 区間を見ます。',
        sampleRunUpTag: '開発', sampleRunUpTitle: '回転と共振', sampleRunUpText: '止まった状態から加速する歯車箱。回転に比例する音と共振を見ます。',
        sampleShakerTag: '振動試験', sampleShakerTitle: '入力と応答', sampleShakerText: '構造物に入れたノイズと、その応答。伝達関数とコヒーレンスを見ます。',
        sampleMonitorTag: '保全', sampleMonitorTitle: '何か月もの変化', sampleMonitorText: '1 台のファンの 4 か月分の録音と校正器。まとめて校正と推移で使います（calibrator-1kHz-94dB.wav が係数 10 Pa で 94 dB）。',
        sampleStartLook: '下のスペクトルで、2.8 kHz に鋭い山があるのは fan-whine だけです (合成で足した音)。トラックの ▶ で聴き比べられます。',
        sampleInspectLook: 'score の高い順に並べました (先頭は fan-09)。「重ねる」で fan-01 と比べています。3.5 kHz 付近の山は、fan-09 にだけ合成で足したカチカチ音です。',
        sampleDesignsLook: '合成したノイズです。A と比べて、B は 500 Hz 付近を 6 dB 低く、C は 2 kHz 付近を 6 dB 高く作り、ほかは同じです。同じ案の 3 本も、全体のレベルを最大 1.6 dB 変え、ノイズもそれぞれ別にしてあります。「差を表示」で、平均の差と 95 % 区間が出ます。',
        sampleRunUpLook: 'トラックの斜めの線は回転とともに上がる音です。下のスペクトル (4.6 秒) の 2×, 3×… の線は 500 Hz の山 (▼) の倍数です。別の ▼ をクリックすると、線がそちらに移ります。',
        sampleShakerLook: 'input.wav を参照 (◎) にしました。下のスペクトルの横、伝達関数とコヒーレンスに、強く響く 2 つの山 (800 Hz・2.6 kHz) が出ます。',
        sampleMonitorLook: 'まず表の「…」の「まとめて校正」(calibrator-1kHz-94dB.wav が 94 dB の基準) を実行し、次に「推移」を開きます。高い音が 9 月中旬から増え、10 月 26 日に元に戻ります (軸受の摩耗と交換をまねて合成)。',
        sampleNoteLabel: 'ポイント', sampleNoteClose: '閉じる',
        sampleTourStep: '{n} / 5 {name}', sampleTourFind: '見つける', sampleTourListen: '聴く', sampleTourCompare: '比べる', sampleTourBand: '帯を聴く', sampleTourExport: '書き出す',
        sampleTourPick: 'ファンの音 12 本のうち 4 本に、合成で音を足してあります。{base} と違って見える絵を 1 つ押してください。',
        sampleTourPlain: '{name} には何も足していません。点の列、細い横線、もやのどれかが見える絵を押してください。',
        sampleTourHear: '下の「{slot} {name}」を押して、聴いてください。',
        sampleTourHearBase: '次は基準の音です。下の「0 {base}」を押して、違いを聴いてください。',
        sampleTourHearRow: '{name} の ▶ を押して、聴いてください。', sampleTourHearBaseRow: '次は基準の音です。{base} の ▶ を押して、違いを聴いてください。',
        sampleTourOverlay: '「{button}」を押して、{name} を {base} に重ねてください。',
        sampleTourNumber: '{name} の 1 を押して、{base} と比べる録音にしてください。',
        sampleTourHearBand: '「{read}」を押すと、差が最大の点を読みます。続けて、その帯だけを「▶ {role}」と「▶ {base}」で聴き比べてください。',
        sampleTourHearOther: '同じ帯を、もう片方の「▶ {role}」でも聴いてください。',
        sampleTourSave: '「{button}」を押すと、図、数値、設定をまとめて保存できます。',
        sampleTourEnd: 'これで一周です。自分の録音も「{add}」から開けば、同じ順で比べられます。',
        sampleTourLow: '3 本見つかりました。残りの 1 本は、低い周波数が違います。いまの軸では狭くて見えにくいので、絵の上の「{button}」を押して広げてください。',
        sampleTourLowMenu: '3 本見つかりました。残りの 1 本は、低い周波数が違います。いまの軸では狭くて見えにくいので、絵の上の「…」を開き、「{button}」を押して広げてください。',
        sampleTourLowFind: 'この軸では、低い周波数が広く見えます。いちばん下の端に、途切れない明るい帯がある絵を押してください。',
        sampleTourNext: '次', sampleTourAnswer: '答えを見る',
        hintFindingWrite: 'この 2 つの録音について気づいたことを、名前を添えて書く。書き出しにも入る',
        hintFindingWriteNot: '気づきは、基準 1 本と比べる録音 1 本について書きます。1 本ずつ選んでください',
        findingWrite: '気づきを書く',
        findingWords: 'どこが違うかを、自分の言葉で',
        findingAuthor: '名前',
        findingSave: '保存',
        findingCancel: 'やめる',
        findingEdit: '直す',
        findingRemove: '消す',
        findingRemoveSurely: '本当に消す',
        findingNoteNotKept: '気づきを保存できませんでした: {why}',
        findingByPerson: '書いた人：{name}',
        findingByProgram: '書いたプログラム：{name}',
        findingBy: '書き手：{name}',
        findingNoName: '名前なし',
        findingWhereFile: 'フォルダの {file} に保存します',
        findingWhereBrowser: 'このブラウザーに、フォルダごとに残ります',
        findingWherePage: 'この画面を閉じるまで残ります。残すには結果を書き出してください',
        findingWhereNoSteps: '手順は一緒に残りません（チャンネルが違うか、時刻をずらしているため）',
        reportPageNoFindings: '書かれていません。',
        reportPageVerdict: '人の判断：{verdict}',
        findings: '気づき',
        hintFindings: 'このフォルダの wavegaze-findings.json にある気づきを出す・しまう',
        findingCount: '気づき {n} / {all}',
        findingName: '気づき {n}',
        findingPrevious: '前の気づき',
        findingNext: '次の気づき',
        findingList: '一覧',
        findingOpen: 'この比較を出す',
        findingVerdict: '判断',
        findingAccept: '採用',
        findingReject: '棄却',
        findingUnsure: '判断できない',
        findingRejected: '棄却 {n} 件',
        findingReason: '理由',
        findingReasonSave: '保存',
        findingValue: '気づきの値 {value}',
        findingHere: 'この画面 {value}',
        findingSame: '一致',
        findingOther: '差 {value}',
        findingNoValue: 'この画面に値なし',
        findingWaiting: '…',
        findingChanged: '気づきのときと録音の中身が違います',
        findingNoFile: 'このフォルダにありません: {files}',
        findingSteps: '気づきの手順を開けないため、今の手順で比べています',
        findingNotKept: '判断を保存できませんでした: {why}',
        findingGone: '{file} にこの気づきがもうありません',
        findingsSave: '気づきを書き出す',
        hintFindingsSave: '判断と、ここで書いた気づきを入れた wavegaze-findings.json を保存する（ブラウザーからはフォルダに書き込めないため）',
        findingsSaved: '気づきを書き出しました: {name}',
        findingsNotJson: '{file} を読めません: JSON ではありません',
        findingsNotFormat: '{file} を読めません: 気づきの一覧 (format "wavegaze.findings"、version 1) ではありません',
        findingsNotFinding: '{file} を読めません: {n} 件目の気づき',
        sampleFolderName: 'サンプル',
        emptyConditions: '条件は「重ねる」で比べます。▸ で開いて録音を押すと、ここに並びます',
        emptyNoTracks: '一覧の録音を押すと、ここに出ます。＋ でトラックに残し、0 と 1 で 2 本を比べます',
        selectionEmptyHint: 'フォルダを開くと、全ファイルの表がここに出ます',
        btnOpenFile: 'ファイルを追加',
        browserEmptyPrompt: '録音を追加してください。音声ファイルや CSV をここにドロップしても追加できます',
        emptyAdd: '録音を選ぶ',
        browserAbout: 'ⓘ ブラウザー版について',
        browserAboutPrivacy: '音声はこのブラウザー内で処理され、外部には送信されません。',
        browserAboutFileLimits: '1ファイル: 2 GiBまで（CSVは48 MiBまで）',
        browserAboutSessionLimits: '比較: 最大8トラック。フィルタなど録音全体にかける手順は、48 kHzステレオで約20分まで（より長い録音は区間を選ぶ）',
        browserAboutRecipes: '同梱レシピは読み込んだトラックに対して実行できます。',
        browserAboutUnsupported: '未対応: vscode.dev',
        browserAboutLicenses: '同梱ソフトのライセンス',
        btnRecord: '● 録音',
        hintRecord: 'マイクから録音。止めると表の「追加したファイル」に入り、すぐトラックとして表示され、WAV としてダウンロードもされる',
        hintRecordSaved: 'マイクから録音。止めると WAV として開いているフォルダ（開いていなければ選んだ場所）に保存され、表の「追加したファイル」に入り、すぐトラックとして表示される',
        recordingStarting: 'マイクを開いています…',
        recordingAdding: '録音を表に入れています…',
        recordingLive: '● 録音中 {time} / 最長 {max}',
        recordingInput: '入力',
        recordingRaw: '{rate} Hz · {channels} ch · アプリでの加工なし',
        recordingProcessed: '{rate} Hz · {channels} ch · ブラウザーが音を加工しています (エコー・雑音の除去、音量の自動調整)',
        recordingLevel: 'ピーク',
        recordingStop: '■ 止めて表に入れる',
        recordingCancel: '取り消し',
        recordingAdded: '{name} ({time}) を録音し、ダウンロードに保存しました。',
        recordingSaved: '{name} ({time}) を録音し、{path} に保存しました。',
        recordingLimitReachedFile: 'WAV ファイルの大きさの上限 (4 GiB) に達したので録音を止めました。',
        recordingNeedsSounddevice: '録音には {command} に Python パッケージ sounddevice が要ります。解析には要りません。',
        recordingNeedsPortAudio: '録音には sounddevice が使う PortAudio ライブラリが要ります。Ubuntu では sudo apt install libportaudio2 で入ります。',
        recordingInstall: 'sounddevice を入れる',
        recordingNotSaved: '録音を捨てました。',
        recordingSaveLabel: '録音を保存',
        recordingElsewhere: '別の Audio Analyzer のパネルで録音中です。先にそちらを止めるか取り消してください。',
        recordingGaps: '取り込みが間に合わず入力が {count} 回落ちたので、録音にはその分の抜けがあります。',
        recordingStoppedHidden: 'パネルが隠れたので録音を止めました。',
        recordingStoppedReplaced: 'パネルで別のものを開いたので録音を止めました。',
        recordingInterrupted: 'Python が止まったため、録音が途中で終わりました。そこまでの音は残っています。',
        recordingLeft: '前の録音が、保存される前に途中で終わっていました。',
        recordingCut: '一時ファイルに書けなくなったため ({reason})、録音が途中で終わりました。そこまでの音は残っています。',
        recordingNoRoom: '一時ファイルに書けなかったため ({reason})、何も録音できませんでした。',
        recordingNotWritten: '録音を {path} に保存できませんでした: {reason}。録音はまだ残っています。別の保存先を選んでください。',
        recordingDropAsk: '録音 ({time}) はまだ保存していません。捨てますか？',
        recordingDropSave: '保存先を選ぶ…',
        recordingDrop: '録音を捨てる',
        recordingLimitReached: 'ブラウザー版で読める大きさの上限に達したので録音を止めました。',
        recordingCancelled: '録音を取り消しました。',
        recordingDenied: 'ブラウザーがマイクの使用を許可していません。アドレスバー左のアイコンから許可して、もう一度「録音」を押してください。',
        recordingNoDevice: 'マイクが見つかりません。',
        recordingRemoteNoDevice: 'このウィンドウは {remote} 上で開いているため、録音はその接続先のマイクを使いますが、接続先にマイクがありません。手元のウィンドウかブラウザー版で録音してください。',
        recordingRemoteInput: 'このウィンドウは {remote} 上で開いています。録音は手元ではなく、その接続先のマイクから取ります。',
        recordingInsecure: 'マイクは、このページを https か localhost で開いたときだけ使えます。',
        recordingFailed: '録音できませんでした: {error}',
        recordingEmpty: 'マイクから音が届かなかったので、何も録音していません。',
        recordingRateTooHigh: 'この入力は {rate} Hz で動いています。ブラウザー版で読めるのは {max} Hz までです。別の入力を選ぶか、OS の音の設定で装置のサンプリング周波数を下げてください。',
        recordingLiveShow: '▸ 直近 {seconds} 秒を表示',
        recordingLiveHide: '▾ 波形を隠す',
        recordingLiveLabel: '録音中の直近の音、チャンネル {channel}',
        recordingLiveName: '録音 ch {channel}',
        browserAboutRecording: '録音: ブラウザーが許可したマイクから、エコー除去・雑音除去・自動音量を切り、装置のサンプリング周波数のまま、32 ビット浮動小数の WAV で録ります。',
        browserInputTooLarge: '1ファイル{mib} MiB以下を選択してください。',
        browserCsvTooLarge: 'CSVは1ファイル{mib} MiB以下を選択してください。',
        browserAggregateLimit: 'ブラウザーで比べられるのは{count}件までです。先にトラックを外してください。',
        browserPreparing: 'ローカルPython Workerを準備・ファイルを追加しています…',
        browserSampleNotFound: '「{name}」というサンプルはありません。次のサンプルから選んでください。',
        browserReady: '波形の準備完了。{count}トラック。ファイルを追加して比較できます。自動再生は行いません。',
        browserWorkerFailed: '音声Workerで障害が発生しました。ファイルを選択し直してください。',
        browserRemoveFailed: 'トラックを外せませんでした: {error}',
        browserFolderReadFailed: 'フォルダを読めませんでした: {error}',
        browserFileFailed: '{file} を開けませんでした: {error}',
        leftOutSome: '{added}件を加えました。加えられなかった録音（{count}件）: {names}。{reasons}',
        leftOutNone: '加えられなかった録音（{count}件）: {names}。{reasons}',
        browserPythonStarting: 'Python: 起動中…',
        browserPythonReady: 'Python: 準備完了',
        browserPythonFailed: 'Python: 起動に失敗',
        browserPythonStopped: 'Python: 停止中（必要になると再起動）',
        browserCleared: 'Workerを終了し、音声メモリを解放しました。短いファイルを追加できます。',
        browserRemoved: '全トラックを外し、音声メモリを解放しました。',
        browserExported: '選択区間を WAV で書き出しました。',
        browserExportWriting: '{name} に書き出し中: {percent}%',
        browserExportTooLarge: '区間の合計が ZIP ファイルの上限（4 GiB）を超えます。トラックを減らして書き出してください。',
        browserExportLimit: 'このブラウザーでは合計 {mib} MiB まで。パソコンの Chrome・Edge なら、より長い区間も書き出せます。',
        browserExportDownload: 'ここでは書き込み先のファイルを選べないため、ダウンロードします（合計 {mib} MiB まで）。',
        browserFolderOpened: '音声か CSV のファイルを{count}件含むフォルダを開きました。一覧の録音を押すと比較相手になり、＋ で足せます。',
        browserDropNoWav: 'ドロップできるのは音声、.wdf、CSVのファイルです。フォルダは「フォルダを開く」から開いてください。',
        calibrationNotApplied: '校正をトラックに適用できませんでした：{error}',
        browserCalibrationNotKept: 'ブラウザーに校正を保存できませんでした。このページを閉じるまで有効です。',
        dialogOk: 'OK',
        dialogDismiss: '閉じる',
        browserUnavailable: 'VS Code 版だけの機能です（ブラウザー版では使えません）。',

        btnOpenAnotherFolder: '別のフォルダを開く',
        btnOpenFolder: 'フォルダを開く',
        selectionNoSupported: '対応する音声ファイルは見つかりませんでした。',
        spectrumSectionTitle: 'カーソル時刻のパワースペクトル（全トラック重ね合わせ）',
        btnStage: '重ねる',
        stageLayoutSide: '線を録音ごとに分ける',
        stageLayoutSideShort: '録音ごと',
        stageStepsShort: '手順',
        stageViewMenu: '表示',
        roleChipHint: '役割：基準 0・比較 1〜3（フォーカス中は 0〜3 キー）',
        roleChipOther: 'この役割を、ほかの録音や条件に替えます',
        roleNone: 'なし',
        roleChoose: '役割',
        stageChooseRoles: '比べる録音を選ぶ：凡例の「役割」で',
        stageChooseInList: '比べる録音がまだありません。一覧で録音の 1 を押すと比べます',
        btnAnalysisSettings: '解析の設定',
        btnSpectrogramSettingsTitle: '周波数解析の設定（スペクトログラムと下のスペクトルで共通）',
        btnSpectrumSettingsTitle: '周波数解析の設定（スペクトログラムと下のスペクトルで共通）',
        toolbarZoomLabel: '時間',
        btnZoomReset: '全域',
        toolbarExportLabel: '書き出し',
        heightSpectrumLabel: 'スペクトル',
        btnOpenRecipe: 'レシピを開く…',
        recipeOpened: '{name} を手順バーに読み込みました',
        recipeOpenedRegion: '{name} を手順バーに読み込み、区間も {range} に変えました（↶ で両方戻る）',
        recipeOpenNotRecipe: '{name} は wandas のレシピではありません',
        recipeOpenRegions: '{name} は区間の手順が 2 つ以上あります。アプリの区間は 1 つだけなので開けません',
        recipeOpenInputs: '{name} は入力が {count} つあるため、手順バーでは開けません（開けるのは入力が 1 つか、基準と応答の 2 つのレシピです）',
        recipeOpenNotChain: '{name} は途中で分かれているか使われない手順があり、手順バーは一列の手順だけを扱うため開けません',
        recipeOpenPair: '{name} は手順バーで開けません（2 つの入力が同じ 1 チャンネルを同じ手順で取り、1 つの 2 チャンネル解析で応答／基準を求める形である必要があります）',
        btnSaveRecipe: '解析の設定をレシピとして保存',
        btnSaveSteps: 'このレシピを保存…',
        toolbarCursorLabel: 'カーソル',
        cursorDisplayHint: 'カーソル時刻: トラックをクリックし、← → で微調整（Shift: 100 ms）',
        trackPlayTitle: '再生 / 一時停止（一部の音だけを聞く: スペクトログラムをドラッグで囲む）',
        trackStopTitle: '停止',
        trackOffsetResetHint: 'クリック: オフセットを ms で入力 / ダブルクリック: 0 に戻す',
        offsetEditPlaceholder: 'ms',
        offsetEditAriaLabel: 'トラックオフセット（ミリ秒）',
        analysisFailed: '解析失敗: ',
        cursorHelpKeys: '← →: カーソル移動　Shift+←→: 100ms移動　Space: 再生/停止',
        spectrumNoData: 'カーソル位置にデータがあるトラックがありません',
        spectrumLoading: 'スペクトルを読み込み中...',
        spectrumAnalysisWindow: '解析窓',
        spectrumAnalysisWindowPerTrack: '解析窓はトラックごとに異なります（帯を参照）',
        spectrogramLoading: 'スペクトログラムを読み込み中...',
        spectrogramFailed: 'スペクトログラムを計算できませんでした: {reason}',
        errorAnalysisSettings: 'この解析設定はこのファイルに合いません（長さやサンプリング周波数など）。設定・Recipe・区間を見直してください。',
        errorUnreadableFile: 'ファイルを読み込めませんでした。ファイルが存在し、対応形式の壊れていない音声または CSV であることを確認してください。',
        errorOutOfMemory: 'この解析にはメモリが足りません。トラックを減らすか、短い区間を選ぶか、オーバーラップを下げてください。',
        errorBackendKilled: 'パソコンのメモリが足りなくなったようで、OS が Python を止めました。一度に開く長い録音を減らすか、録音を短く切ったファイルにしてください。',
        errorBackendKilledOn: '{files} の処理中にパソコンのメモリが足りなくなったようで、OS が Python を止めました。一度に開く長い録音を減らすか、録音を短く切ったファイルにしてください。',
        errorInvalidInput: 'この要求を処理できませんでした。',
        errorAnalysisFailed: '解析が予期せず失敗しました。もう一度試し、繰り返す場合は詳細を添えて報告してください。',
        errorNotDownloaded: '.wdf を読むための部品をダウンロードできませんでした。通信を確かめて、もう一度試してください。',
        csvRecordingEncoding: 'この CSV の文字を読めません。「CSV UTF-8」で保存し直してください。',
        csvRecordingColumns: 'この CSV の {line} 行目は値が {found} 個ですが、名前の行は {expected} 個です。どの列にも名前を付けるか、余分な値を消してください。',
        csvRecordingTimeText: 'この CSV の 1 列目は時刻にしてください。{line} 行目が「{value}」です。秒数、年が 4 桁の日付、秒まである時刻のどれかで書きます。',
        csvRecordingTimeOrder: 'この CSV は {line} 行目で時刻が進んでいません（{value}）。Excel で CSV に保存すると日時の秒が消えます。セルの表示形式で秒まで出してから、保存し直してください。',
        csvRecordingTimeUneven: 'この CSV は時刻の間隔がそろっていません。抜けた行がないか確かめ、日付は年-月-日の順で書いてください。',
        csvRecordingTimeUnit: 'この CSV は時刻の単位が {line} 行目にあり、その下にも文字の行があります。単位を下の行に書くか、下の行を消してください。',
        csvRecordingTimeNotSeconds: 'この CSV の時刻は、読めない単位で書かれています（{line} 行目の「{value}」）。秒、ミリ秒、マイクロ秒のどれかに直してください。',
        csvRecordingDecimalComma: 'この CSV の {line} 行目に、コンマの入った数値があります（{value}）。小数点はピリオドにし、3 桁ごとのコンマは消してください。',
        csvRecordingTextCell: 'この CSV の「{column}」列は、{line} 行目が文字です（{value}）。時刻より右の列は数値だけにしてください。',
        csvRecordingEmptyCells: 'この CSV に数値のないセルが {count} 個あります。最初は {line} 行目の「{column}」列です。値を入れるか、先頭や末尾ならその行を消してください。',
        csvRecordingTooShort: 'この CSV は数値の行が 2 行より少ないため、サンプリング周波数が分かりません。',
        settingsApplyHint: 'ここは「適用」で再計算します。下の表示は入力するとすぐ変わります',
        reanalyzingStft: 'STFT を再計算中…',
        sourceChangedLane: 'ファイルが解析の後に変わりました',
        rowTooLarge: 'メモリとディスクの空きが足りず、描けません',
        rowTooShort: 'FFT サイズより短い録音です。小さいサイズを選んでください（⚙）',
        rowNoMemory: 'この設定ではメモリが足りません。既定の解析設定を使ってください（⚙）',
        rowNoMemoryOverlap: 'この設定ではメモリが足りません。重なり率 {overlap}% を使ってください（⚙）',
        rowDrawFailed: '—（描けませんでした）',
        reanalyzeChanged: '解析し直す',
        reanalyzeChangedHint: 'ファイルが解析の後に書き換えられました。トラックを解析し直します',
        reanalyzingChanged: '解析し直しています…',
        reanalyzingDefault: '再計算中…',
        reanalyzingFiles: 'STFT を再計算中… ({count} ファイル)',
        configurePython: 'Python 環境を設定する',
        helpClose: '閉じる (Esc / ?)',
        helpRowSpace: '再生 / 停止',
        helpRowArrow: 'フォーカスしたレーンのカーソル移動。マウスが乗っていても同じ (Shift: 高速)',
        helpRowWheel: 'トラックをスクロール (Shift か横スワイプ: 時間方向にスクロール)',
        helpRowCtrlWheel: '時間方向にズーム',
        helpRowDrag: 'トラックとスペクトログラムでは「囲んで拡大」（トラックはそのボタンを押したあとの 1 回のドラッグでも）。カーソルのスペクトルでは ▶ で聞く帯を選ぶ',
        helpRowShiftDrag: 'トラックのオフセット調整',
        helpRowDoubleClickEdge: 'ファイル一覧を畳む、スペクトルを畳む/戻す',
        helpKeyWords: 'over a plot\tグラフの上\nresize edge\t境界\nframe handle\t枠の ✥\nstep chip\t手順\nstep bar\t手順バー\noperation filter\t＋ の絞り込み\ntile\tタイル\nDouble-click\tダブルクリック\nClick\tクリック\nDrag\tドラッグ\nWheel\tホイール\nArrows\t矢印',
        helpRowQuestion: 'このヘルプを開閉',
        helpRowPlotStep: 'マウスの下のグラフの読み値を 1 点ずつ動かす（フォーカスしたレーンではカーソルを動かす）',
        helpRowPlotZoom: 'マウスの下のグラフの横軸を真ん中を中心にズームする / 全体に戻す',
        helpRowArrange: '上のボタンの列で左 / 右の並べ方へ移る（表 … 推移）。選ばれているボタンを横に引くと、録音が指について並び直る',
        arrangeLabel: '並べ方',
        arrangeFind: '探す',
        arrangeExamine: '調べる',
        arrangeFollow: '追う',
        arrangeDistribution: '分布',
        hintArrangeDistribution: '分布：CSV の列の値が録音にどう散らばるかを、群ごとに大きく見ます。Alt+ドラッグで囲むと録音を絞り込めます（[ と ] で隣の並べ方へ）',
        arrangeTracks: '並べる',
        arrangeCompare: '重ねる',
        hintArrangeTrend: '推移：フォルダの録音のレベルを、録音した時刻の順に並べます（[ と ] で隣の並べ方へ）',
        hintArrangeTable: '表：フォルダの録音を 1 行ずつ並べます（[ と ] で隣の並べ方へ）',
        hintArrangeTiles: '図一覧：同じ録音を、表の並びのまま小さいスペクトログラムで並べます（[ と ] で隣の並べ方へ）',
        hintArrangeTracks: '並べる：録音ごとに波形とその下のスペクトログラムを、同じ時間軸で並べます（[ と ] で隣の並べ方へ）',
        hintArrangeCompare: '重ねる：どの手順の結果でも、録音どうしを重ねて比べます（[ と ] で隣の並べ方へ）',
        arrangeNeedsFolder: 'フォルダを開くと、その録音をこの並べ方で見られます。',
        arrangeNothingToCompare: 'まだ比べるものがありません。録音をトラックに出すか、表の行で 1–3 を押して比較 1 の役割を付けてください。',
        helpRowEsc: 'ポップオーバー / ヘルプを閉じる、作っている途中の音（…）をやめる、最大化を戻す',
        entryColFile: 'ファイル',
        entryColCondition: '条件 {n}',
        entryColLeq: 'Leq A特性',
        entryOpen: '重ねて比べる',
        entryBaseGroup: '基準群',
        entryBase: '基準',
        trackNoAudio: '再生できません: このトラックには復号済みの音声がありません',
        entrySourceGone: 'ファイルが一覧から外れました',
        browserFileChanged: '開いたあとで、ファイルが書き換えられたか、移動・削除されました。もう一度開いてください。',
        entryFolderLevel: 'フォルダ階層{n}',
        comparePlay: '再生',
        stepNeedBelow: '{max} 未満にしてください',
        stepNeedPow2: '64〜{max} の 2 の冪にしてください',
        compareReport: 'フォルダに書き出し（図・数値・レシピ）',
        compareReportHint: 'この比較を 1 つのフォルダにまとめる。渡すときはフォルダごと。最初に開くのは 0-結果.html。中の .recipe.json は手順だけで、単独で実行すると、比較では使わない録音の始めと終わりの {ends} 秒も計算に入り、値が変わることがあります',
        stageExportPng: '図を PNG で',
        entryBaseMedian: '{count} 件の中央値',
        entryBaseMedianWaiting: '計算済み {done}/{total} 本 · 中央値はそろってから',
        entryBaseMean: '{count} 件の平均',
        entryBaseMeanWaiting: '計算済み {done}/{total} 本 · 平均はそろってから',
        entryBaseCount: '{count} 件そのまま',
        stageBaseAggregate: '群の線：点ごとの中央値',
        stageBaseAggregateBand: '群の線：点ごとの中央値。帯：点ごとの最小〜最大',
        stageBaseAggregateInterval: '群の線：点ごとの平均。帯：平均の 95 % 区間。録音の本数とばらつきから、t 分布で求めます。同じ録り方をくり返して、そのたびに区間を求めると、約 95 % の区間が、録音を限りなく増やしたときの平均を含みます。録音 1 本 1 本の散らばりではありません',
        stageTable: 'レベルの表',
        stageTableHint: '基準と、比べている条件それぞれの、帯ごとの平均のレベル',
        stageTableHead: '{axis}、録音の平均。',
        stageTableMark: '▲ 高い、▼ 低い: 基準との差の 95 % 区間に 0 が入らない帯です。',
        stageTableCell: '差 {delta}',
        stageTableCellInterval: '差 {delta}（95 % 区間 {low}〜{high}）',
        stageBandOf: '帯の中身',
        stageBandRange: '最小〜最大',
        stageBandInterval: '平均の 95 % 区間',
        hintStageBandRange: '帯は、基準の録音の、点ごとの最小から最大までです。太い線は中央値です',
        hintStageBandInterval: '帯は、基準の録音の平均の、点ごとの 95 % 区間です。太い線と、差を取る相手は、中央値でなく平均になります',
        stageSpread: 'ばらつき',
        stageSpreadLines: '線',
        stageSpreadBand: '帯',
        stageSpreadBoth: '両方',
        hintStageSpreadLines: '基準の録音を 1 本ずつ細い線で描きます。線を指すと、名前と値が出ます',
        hintStageSpreadBand: '基準の録音の、点ごとの最小から最大までを帯で描きます。帯の中を指すと、近い録音の線と名前と値が出ます',
        hintStageSpreadBoth: '帯と、基準の録音の細い線を重ねて描きます',
        stageSpreadTooMany: '録音ごとの線を描くのは {n} 本までです',
        stageBaseEach: '集約なし：各ファイルの波形をそのまま描画',
        stageBaseList: '表で見る',
        reportCsv: '報告',
        reportRegionStart: '開始 s',
        reportRegionEnd: '終了 s',
        reportOffset: '時間オフセット s',
        reportDefinitions: '定義',
        reportFigure: '図',
        reportGroupFiles: '基準群ファイル',
        reportSaved: '報告を保存しました: ',
        reportPage: '0-結果',
        reportPageNoResult: '録音の比較',
        reportPageRecordings: '比べた録音',
        reportPageOf: '何を比べたか',
        reportPageSteps: '手順',
        reportPageCalibration: '校正',
        reportPageCalibrated: '比べた録音はすべて校正済みです。',
        reportPageEnds: '各録音の始めと終わりの {ends} 秒は使っていません。',
        reportPageExcluded: '除いたイベントの数',
        reportPageFiles: 'このフォルダのほかのファイル',
        reportPageRecipe: '計算を再現するファイル。手順が入っていて、wandas で実行でき、アプリでも開けます。単独で実行すると録音の始めと終わりも計算に入ります。',
        reportPageRecipeRun: 'wandas で計算を再現するファイル。手順が入っています。単独で実行すると録音の始めと終わりも計算に入ります。',
        reportPageRecipeApp: 'アプリでもう一度開くための手順。区間は比べたときのままです。',
        reportPageRecipeLacks: '時間のずらしと除いたイベントは入っていません。{file} にあります。',
        reportPageFigure: '上の図。',
        reportPageTable: '図の線のすべての値。',
        reportPageCsv: '録音と、それぞれの比べる相手の表。',
        reportPageDefinitions: '何を比べたかと、計算し直すときの注意。',
        reportPageManifest: 'プログラムや AI が読むための条件。名前と項目名は、どの言語でも同じです。',
        reportPageRecompute: '同じ値を計算し直す',
        reportPageRecomputeHow: '録音と Python があれば、WaveGaze なしでできます。このフォルダで次の 2 行を実行すると、図の線を計算し直し、値が合うかを表示します。',
        reportPageRecomputeFolder: '"<録音のフォルダ>"',
        reportPageProgram: '録音から wandas だけで値を計算し直し、合うかを表示するプログラム。',
        reportPageCsvReader: 'recompute.py が CSV の録音を読むための部品。',
        reportPageMade: 'WaveGaze が {when} に作成。',
        stepRegion: '区間',
        stepAll: '全体',
        stepMetrics: '指標',
        stepAverage: '平均スペクトル',
        stepSettings: '設定',
        stepApply: '適用',
        stepRecipeWarning: '保存していたレシピを読めないため、標準のレシピを使います。',
        compareNotEntry: '≠ 表',
        stepPresetButton: 'レシピ: {name}',
        stepPresetEdited: '{name}（変更あり）',
        stepPresetCustom: 'カスタム',
        stepPresetMenu: 'レシピから手順を始める',
        stepPresetApplied: '手順を「{name}」に置き換えました · ↶ で戻す',
        presetSpectrumName: '平均スペクトル',
        presetSpectrumGraph: 'スペクトル',
        presetOctaveName: '帯域別レベル（A特性、25 Hz–6.3 kHz）',
        presetOctaveGraph: '1/3 オクターブ',
        presetSpectrogramName: '時間と周波数',
        presetSpectrogramGraph: 'スペクトログラム',
        presetLevelName: 'レベルの時間変化',
        presetLevelGraph: 'A特性 RMS レベル（チャンネルの基準の dB）',
        presetLoudnessName: '聞こえの大きさ',
        presetLoudnessGraph: 'ラウドネス [sone]',
        presetRoughnessName: '音の粗さ',
        presetRoughnessGraph: 'ラフネス [asper]',
        stepHoldHint: '長押しの間、この手順あり／なしを比べる',
        stepHintNoHold: 'この画面では比べるものが無い。… で設定',
        stepAdd: '手順を足す',
        stepMenuTitle: 'ここに手順を足す',
        stepMenuFilter: '操作を絞り込む',
        stepOffFrame: 'この位置の結果には使えません',
        stepOffMetric: '音から計算する手順です。ここの結果は、もう音ではなく測った値です',
        stepOffRequired: '必須の設定 {params} を、アプリはまだ設定できません',
        stepOffRefuses: '{frame} では動きません（{reason}）',
        stepOffUnavailable: 'Web 版では使えません（{packages} が無い）',
        stepDefaultsOnly: '既定値',
        stepNoSettings: '設定項目はありません',
        stepAuto: '自動',
        stepNone: 'なし',
        stepParamNames: 'n_fft\tFFT 点数 [サンプル]\nhop_length\t窓の移動量 [サンプル]\nwin_length\t窓の長さ [サンプル]\nframe_length\t窓の長さ [サンプル]\nwindow\t窓関数\ncutoff\tカットオフ\nlow_cutoff\t下側のカットオフ\nhigh_cutoff\t上側のカットオフ\norder\t次数\nthreshold\tしきい値\nduration\t長さ\nlength\t長さ [サンプル]\npre\tトリガーの前\nslope\t向き\nholdoff\t次までの待ち\ntarget_sr\t新しいサンプリング周波数\nfade_ms\tフェードの長さ\nmax_lag\t最大の遅れ\nfmin\t下限の周波数\nfmax\t上限の周波数\nn\tオクターブの分割数\nG\tオクターブの基数\nfr\t基準の周波数\naverage\t平均のしかた\ndetrend\t傾きの除去\nallow_sparse\t窓のすき間を許す\nscaling\tスケール\nestimator\t推定のしかた\ncenter\t端を補う\npad_mode\t端の補い方\npower\tマスクの指数\ndB\tdB で出す\nAw\tA特性\nfreq_weighting\t周波数の重み付け\ntime_weighting\t時間の重み付け\nweighting\t重み付け\nfield_type\t音場\noverlap\t重なり (0–1)\nfloor\t下限\nmode\t残す側\nexponent\t指数\nnorm\tノルム\naxis\t軸\nfill\t静かなチャンネル\nunit\t単位\nother\t数\nreverse\t逆順\ntime_idx\tフレーム番号\nchannel_idx\tチャンネル\nstart\t開始\nend\t終了\nreference\t時刻の起点\nvalue\t値\nmapping\t新しい名前\nkey\t番号または名前\ndtype\t数値の型\nufunc\t関数\nvalues\t値\ntimes\t時刻\ntime\t時刻\nevent_ids\tイベントの番号',
        stepMore: 'その他 {n} 件（{names}）',
        stepInputFiles: '入力 {n} 本',
        stepInput: '入力',
        uiLocale: 'ja',
        stepGroupFilter: 'フィルタ',
        stepGroupPrepare: '前処理',
        stepGroupTime: '時間変化',
        stepGroupFrequency: '周波数',
        stepGroupOther: 'その他',
        stepGroupArrange: '選ぶ・名前を変える',
        stepDragHint: 'ドラッグで並べ替え',
        stepMoved: '{op} を移しました',
        stepRemoveChip: 'この手順を削除（Del）',
        stepHighpass: 'ハイパス',
        stepLowpass: 'ローパス',
        stepBandpass: 'バンドパス',
        stepBandstop: 'バンドストップ',
        stepAverageFft: '{name}（FFT {n} 点）',
        stepNeedChannels: '2 チャンネルが必要ですが、1 チャンネルのファイルがあります。… で参照を「基準の録音」にするか、この手順を削除してください',
        stepNeedChannelsRemove: '2 チャンネルが必要ですが、1 チャンネルのファイルがあります。この手順を削除してください',
        stepNarrowedChannels: '{op} で 1 チャンネルになっています。この手順には 2 チャンネルが必要です。{op} より前に動かすか、どちらかを削除してください',
        stepOffChannels: '2 チャンネルが必要です（1 チャンネルのファイルあり）',
        stepOffRate: '{rate} の録音だけ（ここは {here}）。オクターブ帯域は「オクターブバンド」で',
        stepNeedRate: '{op} は {rate} の録音だけで動きます（ここは {here}）。削除して、オクターブ帯域は時間信号に「オクターブバンド」を使ってください',
        stepReference: '参照',
        stepReferenceChannel: 'この録音のチャンネル',
        stepReferenceSlot: '基準の録音',
        stepReferenceSet: '{op}：参照 = {reference}',
        stagePairBase: '対 基準',
        stageVsBase: '基準 {file} と比べた値',
        entryBatchEvents: 'Recipe はトリガーのイベントのままでは終われません。書き出すには ＋ でイベントの平均・伝達関数・コヒーレンスを足してください',
        entryBatchNoBase: '各ファイルを基準の録音と比べる手順があるため、多数のファイル向けには書き出せません。先に … で参照を「この録音のチャンネル」にしてください',
        stageNeedBaseFile: 'この手順は各録音を基準の録音と比べます。基準に録音を 1 本選んでください（群は基準にできません）',
        stepPairSelf: '別々のチャンネルを選んでください（同じチャンネル同士は常に同じ値）',
        stepNeedChannel: 'チャンネルは 1〜{n}',
        stepPair: 'ch{output} / ch{input}',
        stepPairOutput: 'チャンネル',
        stepPairInput: '参照チャンネル',
        stepTrigger: 'トリガー',
        stepLoudness: 'ラウドネス',
        stepRoughness: 'ラフネス',
        stepRoughnessBands: 'ラフネス（帯域ごと）',
        stepSharpness: 'シャープネス',
        stepAWeighting: 'A特性',
        stepTriggerChannel: 'トリガーのチャンネル',
        stepRemove: 'この手順を削除',
        stepNeedFrame: '{op} は前の手順の結果に使えません。動かすか、削除してください',
        stepNeedSound: '{op} は音から計算する手順です。前の結果は音ではなく測った値なので、どちらかを削除してください',
        stepFailedOn: 'ファイルで失敗（{reason}）。設定を変えるか、この手順を削除してください',
        stepAfterBroken: '前の手順（{op}）が成立しないので表示できません',
        stepOctaveBroken: '手順が成立しないので、表の 1/3 oct の値を計算できません',
        entryChainBroken: '手順が成立しません · 表は前の手順の値です',
        stepTapHint: 'クリック: この手順の結果 · 長押し: 押している間だけ飛ばして見る · …: 設定、飛ばす、移す、削除',
        stepAdded: '{op} を足しました。表示中のファイルを計算し直します。',
        stepPeakUnread: '{op} を足しました。トラックのピークをまだ読めていないため、レベルはピークの半分ではなく、この処理の既定値で始めています。レベルを自分で設定してください。',
        stepPeakTooMany: '{op} を足しました。レベルはこの処理の既定値で始めています。比較する録音が {limit} 本を超えるため、ピークを読んでいません。比較する録音を選ぶか、レベルを自分で設定してください。',
        stepRemoved: '{op} を削除しました。全ファイルを計算し直します。',
        dsValue: '見る値',
        dsGroup: '群分け',
        dsGroupNone: 'なし',
        dsGroupPrefix: '名前の「_」より前',
        dsRows: '{n} 行',
        dsConditions: '{n} 条件',
        conditionCount: '{n} 本',
        condsLabel: 'この並べ方の条件',
        condSort: '並び',
        condTileSize: '大きさ',
        condCount: '{n} 本',
        condCountOf: '{total} 本中 {n} 本',
        condFilters: '絞り込み {n}',
        condDistribution: '分布も表示',
        hintCondDistribution: '選んだ値の分布を一覧と一緒に出します。分布の上を Alt+ドラッグすると、その範囲の録音に絞れます。オフにすると、一覧が場所を全部使います',
        condPictures: '絵',
        hintCondPictures: '各行の左に小さなスペクトログラムを出します。見えている行の録音だけを読みます（一度に 30 本まで）。外すと表は録音を読みません',
        hintCondPicturesNoRoom: '表が狭く、ファイル名の横に絵を出す幅がありません。ウィンドウを広げるか、列を減らしてください',
        hintCondPicturesDist: '録音を小さなスペクトログラムで見せます。見えている録音が 60 本までで入りきるときは値の所に立て、それ以外は下に並べます（読むのは見せている録音だけ）。外すと点と棒だけになります',
        hintCondPicturesRow: '録音のスペクトログラムを、値の順に下に並べます（読むのは見せている録音だけ）。外すと点と棒だけになります',
        thumbHead: 'スペクトログラム',
        hintThumbHead: '録音ごとの小さなスペクトログラム。色の範囲はタイルと同じ 1 つです。タイルでは大きく、色の意味と一緒に見られます',
        entryMore: 'ほかの条件と操作',
        hintEntryMore: 'この行に入りきらない条件と、校正・一覧の幅',
        entryMoreData: '録音',
        dsPickCsv: '録音の数値の CSV',
        dsCsvSource: '数値の CSV：{name}（{total} 本中 {matched} 本）',
        hintPickCsv: '録音の属性の CSV/TSV を 1 つ選ぶ（UTF-8、20 MB・128 列まで）',
        dsCsvError: 'CSV を読めませんでした：{reason}',
        dsCsvRead: '{name} を読みました：{total} 本中 {matched} 本が対応',
        dsUnmatched: '対応なし {n}',
        hintUnmatched: 'CSV と対応しなかった行と録音、フォルダにあって一覧に出していないファイル',
        dsNotListed: '一覧にない {n}',
        hintNotListed: 'フォルダにあって一覧に出していないファイルと、その理由',
        dsUnreadable: '読めない {n}',
        hintUnreadable: '読めなかった録音',
        dsExcluded: '除外 {n}',
        dsExcludedNow: '{name} を除外しました',
        dsUndoExclude: '元に戻す',
        hintSortHead: 'クリック: この列で並べ替え（もう一度で逆順）',
        hintExcluded: '集計から除いた録音。ここから戻せます',
        dsReasonMissing: '未対応',
        dsReasonAmbiguous: '曖昧',
        dsListSeparator: '、',
        dsMoreCandidates: 'ほか{n}件',
        csvFaultNotCsv: 'CSVまたはTSV形式のファイルを選んでください。',
        csvFaultTooLarge: 'CSVは20MB・128列までです。',
        csvFaultNotUtf8: 'UTF-8のCSVまたはTSVとして保存し直してください。',
        csvFaultEmpty: 'CSVが空です。ヘッダーとデータ行を用意してください。',
        csvFaultTooManyColumns: 'CSVは128列までです。',
        csvFaultUnnamedColumn: '空の列名があります。各列に名前を付けてください。',
        csvFaultRepeatedColumn: '同じ列名が複数あります。列名を一意にしてください。',
        csvFaultAfterQuote: '引用符の後に不正な文字があります。CSVの書式を確認してください。',
        csvFaultQuoteInside: '引用符（"）を含むセルは、セル全体を "…" で囲み、中の引用符を "" と書いてください。',
        csvFaultOpenQuote: '閉じられていない引用符があります。CSVの書式を確認してください。',
        csvFaultNoRows: 'データ行がありません。',
        csvFaultNoNumbers: '数値として読める列がありません。小数点は「.」で、桁区切りなしで入力してください。',
        csvColumnsMismatch: 'データ行 {row}（ファイル{lines}行目）の列数がヘッダーと一致しません。ヘッダー（{header}行目）は{expected}列、実際は{actual}列です。',
        csvColumnsHintExtra: '行末の余分な区切りや、引用符で囲まれていないセル内の{delimiter}がないか確認してください。',
        csvColumnsHintMissing: '値が空でも区切りを省略せず、ヘッダーと同じ列位置を保っているか確認してください。',
        csvDelimiterComma: 'カンマ（,）',
        csvDelimiterTab: 'タブ',
        dsReasonRepeated: '重複で不採用',
        dsReasonNoRow: '属性なし',
        dsReasonUnreadable: '読めない',
        faultHeader: '先頭が壊れているか、拡張子と違う形式です。',
        faultEmpty: '空のファイルです（0 バイト）。',
        faultGone: 'ファイルが見つかりません（移動か削除されています）。',
        faultPermission: 'ファイルを読む権限がありません。',
        faultChanged: '読んでいる間にファイルが書き換えられました。',
        dsReasonTable: '数値の表',
        dsReasonTableDetail: 'CSV の録音は、1 列目が等間隔の時刻（秒）、残りの列がすべて数です。この表の値を使うには「追加」の「録音の数値の CSV」で読み込みます。',
        dsCsvRow: 'CSV {n} 行目',
        dsReason: '理由',
        dsComputing: '計算中 {done} / {n}',
        figureAnalysing: '{n} 本中 {left} 本を解析中',
        figureDrawing: '図を描いています',
        figureBefore: '前の条件の図・{doing}',
        dsRowSlot: 'ほかの操作：メモ、除外',
        dsSlotCompare: '比較 {n}',
        dsSlotPair: 'ch1 を基準、ch2 を比較1 に',
        dsRowMemo: 'メモ（M）',
        dsRowExclude: 'この録音を一覧と集計から除きます（「除外」から戻せます）',
        dsRowExcludeShort: '除外',
        dsRowExcludeMenu: 'この録音を除外',
        dsRowRestore: '戻す',
        dsMemoPlaceholder: '気付いたこと',
        dsMemoClose: '保存して閉じる',
        dsSortAsc: '昇順',
        dsSortDesc: '降順',
        dsFilterClear: '「{col}」から絞り込みを解除',
        dsFilterSearch: '検索',
        dsFilterAll: '（すべて選択）',
        dsFilterAllFound: '（検索結果をすべて選択）',
        dsFilterBlank: '（空欄）',
        dsFilterRangeSeparator: '〜',
        dsFilterMoreValues: '{first} ほか {count}',
        dsFilterMore: 'ほか {n} 件。検索で絞ってください',
        dsFilterNone: '当たる値がありません',
        dsFilterRange: '範囲',
        dsFilterLow: '下限',
        dsFilterHigh: '上限',
        dsFilterAdd: '＋ 絞り込み',
        dsConditionMark: 'この条件を比較に足す・比較から外す',
        roleCells: '{name} の番号',
        roleCellGive: '{role} にする',
        roleCellHas: 'いまは{role}です。押すと外します（トラックには残ります）',
        roleCellBase: '基準です。ほかの録音の 0 を押すと替わります',
        roleCellOther: '他',
        roleCellOtherName: '番号なしの比較',
        entryAdded: '{name} をトラックに出しました',
        entryThere: '{name} はもうトラックにあります',
        entryLooked: '{name} を仮に見せています。＋ で残せます',
        trackPassing: '仮',
        trackPassingHint: '仮に見せています。次の録音を押すと入れ替わります',
        trackKeep: '＋ 残す',
        trackKeepHint: 'トラックに残します。番号を付けても残ります',
        trackKept: 'トラックに残しました',
        tracksAndPassing: 'トラック {n} 本と、仮の 1 本',
        trackAndPassing: 'トラック 1 本と、仮の 1 本',
        passingAlone: '仮の 1 本',
        roleGiven: '{name} の番号：{role}',
        roleTaken: '{name} の番号を外しました',
        roleStays: '{name} は基準のままです。替えるには、ほかの録音の 0 を押してください',
        entryChosenOnly: '{name} を選びました。比べるには 1 を押してください',
        looseTake: '番号のない {n} 本を外す',
        looseTaken: '{n} 本をトラックから外しました（↶ で戻せます）',
        looseTakeHint: '比べていない録音をトラックから外します（↶ で戻せます）',
        looseMakeRoom: '番号のない {n} 本を外して {names} を加える',
        looseMakeRoomHint: '加えられなかった録音をトラックにして、押した番号も付けます',
        editTracks: 'トラック',
        dsTrackMark: 'トラックに出す・トラックから外す',
        dsTracksOnly: '比較中のみ {n}',
        hintTracksOnly: '比較中の録音と基準の行だけを表示',
        dsTracksAll: '一覧の {n} ファイルをすべてトラックに出す',
        dsConditionsAll: '一覧の {n} 条件をすべて比較に足す',
        dsConditionsNone: '一覧の {n} 条件をすべて比較から外す',
        dsTracksNone: '一覧の {n} ファイルをすべてトラックから外す',
        dsTracksRest: '一覧の残り {n} ファイルもトラックに出す',
        dsTracksConfirm: '{n} 本を比較に足して解析します。',
        dsTracksConfirmGo: '足す',
        dsFilterColumn: '列',
        dsFilterPickOne: '値を 1 つ以上選んでください',
        dsFilterApplied: '{n} 行に絞りました',
        dsFilterSet: 'この {n} 本を 1 つの組にする',
        dsFilterSetNone: '1 つの組にする',
        hintFilterSet: 'この絞り込みに合う録音を 1 つの組として比べます。一覧の絞り込みは元のままです',
        dsSetMade: '{n} 本の組「{name}」を作り、比較に足しました',
        dsSetDissolve: '組を解く',
        hintSetDissolve: '組をなくします。録音は一覧に残ります',
        dsSetDissolved: '組「{name}」を解きました',
        dsFilterRemoved: '{col} の絞り込みを解除しました',
        dsFilterHead: 'この列で並べ替え・絞り込み',
        dsFilterOn: '絞り込み中。押すと直せます',
        dsChipRemove: 'この絞り込みを解除',
        dsBaseReset: '基準は、新しいまとめ方で比較 1 と同じ群の中央値になりました',
        dsBaseGone: '基準「{name}」を外しました。新しいまとめ方には、その群がないためです。',
        dsBaseBack: '元に戻す',
        dsCh: 'ch',
        dsCancel: 'キャンセル',
        dsProbing: 'チャンネル数を読み込み中 {done} / {n}',
        dsUnitRecording: '録音',
        dsDistCountAxis: '群ごとの数 [{unit}]',
        dsDistCsvAxis: '{col}（CSV の列） [{unit}]',
        dsDistDrag: '分布の上の Alt+ドラッグで範囲を囲む',
        dsDistPictures: '絵 1 枚が録音 1 本で、値の所に立っています',
        dsDistDots: '点 = 録音 1 本。押すと選びます',
        dsDistMany: '見えている {n} 録音は値の所に絵を立てるには多いため、{as}で示しています',
        dsDistClose: '値が近すぎて絵を立てられないため、{as}で示しています',
        dsDistAsDots: '点',
        dsDistAsCounts: '数',
        dsDistLeaf: '押すか、なぞると、録音を選べます',
        dsDistOutside: '絞り込みで残った録音は、そこにはありません（選択も音も変えていません）',
        dsDistUnfilter: '絞り込みを解除',
        hintDistUnfilter: '一覧を絞り込んでいるこの値の範囲を解除し、描いてある録音をどれでも選べるようにします',
        leafLabel: '値の順に並べた録音',
        hintLeaf: '払うか、ホイールを回すか、← → で送ります。真ん中の絵を押すと、押した所から鳴ります',
        leafBack: '値の低い側の録音',
        leafOn: '値の高い側の録音',
        leafPlace: '{group}：{at} / {n} 本',
        leafSame: '同じ値 {n} 本の {at} 本目',
        leafJoin: '　',
        dsDistNoteJoin: '。',
        dsDistEmpty: '絞り込みに当たる録音がありません。',
        dsNoneLeft: '該当する録音はありません',
        dsFiltersClear: '絞り込みを解除',
        hintFiltersClear: '絞り込みを全部解除し、すべての録音を出します',
        dsDistGroups: '{n} 群',
        dsDistAll: '全体',
        dsValueNone: '数値の列なし',
        dsDistNoCsv: 'CSV を選ぶと、数値の列の分布を描きます。',
        dsDistNoNumber: 'この CSV には数値の列がありません。',
        entryColDuration: '長さ [s]',
        entryColRate: 'fs [Hz]',
        entryColRateTitle: 'サンプリング周波数',
        entryColCalibration: '校正',
        entryCsvSlot: 'スロット',
        entryCsvMemo: 'メモ',
        entryCsvExcluded: '除外',
        entryCsvFindings: '気づき',
        entryCalibrated: '校正済み',
        entryUncalibrated: '未校正',
        dsBaseNarrowed: '（{filters} に絞った中で）',
        dsBaseFewer: ' · ch {ch} のない {n} 本は除外',
        dsBaseOtherUnits: ' · 基準の違う {n} 本は除外',
        dsBaseCompared: ' · 比較中の {n} 本は除外',
        dsBaseFailed: ' · 失敗した {n} 本は除外',
        dsBaseTooLarge: ' · 大きすぎる {n} 本は除外',
        stageFigureTooLarge: '— 大きすぎて描けない録音：{n} 本',
        stageLeftOtherReference: '（単位か基準が違うので描いていません）',
        stageLeftFailed: '（計算できなかったので描いていません）',
        stageLeftFailedWhy: '（描いていません: {why}）',
        stageNothingComputed: 'ここで計算できた録音がありません',
        stageNothingComputedWhy: 'ここで計算できた録音がありません：{why}',
        stageRegionEnd: '区間が録音の終わりより後ろです',
        stageTooShort: 'この手順には短すぎます（録音の始めと終わりの 0.15 秒は使いません）',
        stageRegionOutside: '時間オフセットを入れると、この録音は区間に入りません',
        stageNoMemory: 'この長さの録音を計算するには、メモリの空きが足りません',
        stageNoOverlap: '時間オフセットを入れると、録音と基準に同じ時刻の部分がありません',
        stageUnsettled: '始めの {s} 秒は計算の立ち上がりなので除きます。比べる部分がそれより長くありません',
        stageSettling: '始めの {s} 秒は計算の立ち上がりなので除く',
        hintStageOffset: '並べるで入れた時間オフセットです。並べると同じ時間の位置で、描き、比べ、鳴らします。時間の軸がないもの（録音全体の平均スペクトルなど）は変わりません',
        stageOffsetCount: '時間オフセット {n} 本',
        stageOrder: '平均スペクトルは、音を処理する手順（フィルターなど）の後ろに置く必要があります。ドラッグで後ろへ動かすか、↶ で戻してください',
        tracksReading: '録音を読み込み中 {done} / {n}',
        dsBaseMissing: ' · 未計算 {n} 本',
        dsBasePending: ' · 計算中 {n} 本',
        dsBaseStale: ' · 前の手順の {n} 本は除外',
        dsBaseOtherBins: ' · 周波数軸の違う {n} 本は除外',
        dsBaseOtherChannels: ' · チャンネル数の違う {n} 本は除外',
        dsBaseEmpty: ' · 値のない {n} 本は除外',
        dsBaseNoIdentity: ' · 比較録音を待つ {n} 本',
        reportMemo: 'メモ',
        reportShownValue: '表示中の値: {value}',
        reportCondition: '比べた条件',
        reportBaseDefinition: '基準の定義',
        dsExportNotes: 'メモと除外を CSV で',
        dsExportTable: '表を CSV で',
        toolbarMore: 'その他: 枠へ寄る、この行に入りきらない条件',
        toolbarMoreExports: 'その他: 枠へ寄る、書き出し、この行に入りきらない条件',
        dsBatch: 'たくさんの録音で実行するレシピ…',
        stageConditionsScan: '各条件の録音 計 {n} 本も同じ手順で解析・約 {time}',
        stageBaseScan: '基準群 {n} 本も同じ手順で解析・約 {time}',
        stageBaseNoLine: '（未解析・線なし）',
        stepRegionImported: '枠で変えた区間です（「…」の「区間を解除」で全体に戻す、↶ で前の区間に戻す）',
        hintBatch: 'Recipe と録音の一覧、それを wandas で実行するスクリプトを 1 つのフォルダに書き出します。アプリの中では実行しません',
        dsBatchFiltered: '絞り込んだ {n} 本 ({m} ch)',
        dsBatchAll: 'すべて {n} 本 ({m} ch)',
        dsBatchNote: 'アプリの中では実行しません。書き出したフォルダの run_recipe.py を手元で実行します。録音の始めから終わりまでを計算します。画面の図は始めと終わりの {ends} 秒を使わないので、値が変わることがあります。',
        dsBatchGo: '書き出す',
        dsBatchSaved: '{n} 本分のレシピを書き出しました：{folder}',
        hintExportNotes: '選んだ CSV をそのまま、メモと除外の列を足して書き出します。CSV を作った人に返せます',
        dsDistPicked: '{n} 行に絞りました。チップの × で解除できます',
        dsBaseAuto: '比較 1 と同じ群の中央値',
        dsBaseAsk: 'どれと比べますか？',
        dsBaseGroupMedian: '{group} の中央値',
        dsBaseRecordings: '録音を 1 本',
        dsBaseMore: 'ほか {n} 本。絞り込むと出ます',
        dsBasePickOption: '録音を何本か選ぶ…',
        dsBasePick: '基準にする録音',
        dsBasePickGo: 'この {n} 本を基準にする',
        dsBaseSetRow: '基準を {name} にしました',
        hintBasePick: '比べる元。一覧の録音を押すと、その録音が比較相手になる',
        dsBaseSet: '基準を {group} の中央値にしました',
        dsBaseSetAuto: '基準を比較 1 と同じ群の中央値にしました',
        stepUndo: '元に戻す（Ctrl+Z）',
        stepRedo: 'やり直す（Ctrl+Shift+Z）',
        stepUndone: '元に戻しました',
        stepTravelled: '{said}: {what}',
        editCompared: '比べる録音',
        editBase: '基準',
        editBand: '周波数の帯',
        editOffset: '時間のずれ',
        editLeftOut: '録音の除外',
        editRegion: '区間',
        stepRedone: 'やり直しました',
        stepBypass: 'この手順を残したまま、飛ばして計算する（M）',
        stepBypassStart: '飛ばす',
        stepBypassEnd: '飛ばすのをやめる',
        stepEarlier: '前へ',
        stepEarlierHint: 'この手順を 1 つ前へ移す',
        stepFilterSpectrum: 'スペクトルの上で決める',
        stepFilterSpectrumHint: 'スペクトルを出し、このフィルタの曲線を重ねます。曲線の上のつまみをドラッグすると、カットオフが動きます',
        filterHandle: '{step}：{cutoff}',
        hintFilterHandle: 'ドラッグか ← →：カットオフを動かす。PageUp / PageDown：1/3 オクターブ。計算は離したときに 1 回。Esc：元に戻す',
        stepLater: '後へ',
        stepLaterHint: 'この手順を 1 つ後へ移す',
        stepInsertAfter: 'この後に手順を足す',
        stepList: '手順 {n}',
        stepListHint: 'すべての手順を、計算する順に並べます',
        stepPresetBrief: 'レシピ',
        stepBypassOff: 'この手順をまた計算に入れる（M）',
        stepBypassed: '{op} を飛ばして計算しています。その手順の「…」の「飛ばすのをやめる」で戻ります',
        stepUnbypassed: '{op} を戻しました',
        stepBypassing: '（{ops} を飛ばしています）',
        stepMenuEarlier: '前の段に入る手順',
        stepGoesBefore: '{step} の前に入ります',
        stepMenuOff: 'ここでは使えない手順',
        stepRegionStart: '始め s',
        stepRegionEnd: '終わり s',
        stepRegionPurpose: '時間の範囲を切り出す',
        stepRegionAdded: '区間を足しました。… で範囲を変えられます',
        stepRegionCleared: 'ファイル全体に戻しました',
        stepRegionClear: '区間を解除してファイル全体に戻す',
        stepRegionOrder: '区間は {from} ≤ 始め < 終わり で入れてください',
        stepRegionThere: 'もう区間があります（区間のチップの … で変更）',
        stepCannotShow: 'この手順は表示できません：{why}',
        stepCannotShowFix: '⚠ の手順をドラッグで正しい位置へ動かすか、「…」の「この手順を削除」で削除してください',
        stepInputHint: 'クリック: 入力のファイルの波形',
        entryScanCancel: '中止',
        entryMinutes: '{n} 分',
        entrySeconds: '{n} 秒',
        stepNotDrawable: 'この手順の結果は表示できません（{frame}）',
        stepOpenCompare: '行の 1–3 を押すと、この手順の結果を比べられます',
        axisGain: '利得 [dB]',
        axisTransferLevel: '伝達レベル [{unit}]',
        axisCoherence: 'コヒーレンス γ² [–]',
        axisLoudness: 'ラウドネス',
        axisRms: '実効値',
        axisRmsTimeWeighted: '時間重み付き実効値',
        axisPower: 'パワー',
        axisRaised: '{quantity}の {p} 乗',
        axisQuantityUnknown: '値',
        axisUncalibrated: ' 未校正',
        axisSharpness: 'シャープネス',
        axisRoughness: 'ラフネス',
        axisSpecificRoughness: '比ラフネス',
        axisLevelOf: 'レベル',
        axisBand: '帯域中心 [Hz]',
        axisBark: '臨界帯域 [Bark]',
        axisQuefrency: 'ケフレンシー [s]',
        axisCepstrum: '実ケプストラム [–]',
        axisLag: 'ラグ [s]',
        axisDate: '録音時刻 [日時]',
        axisCorrelation: '相関係数 [–]',
        axisUnitUnknown: '単位不明',
        stageNoDelta: '— 差は同じ種類・同じ軸の結果どうしでだけ出せます',
        plotNoValue: '— ここに値はありません',
        plotSpread: '（最小〜最大 {low}〜{high}）',
        plotMeanInterval: '（平均の 95 % 区間 {low}〜{high}）',
        plotMeanIntervalLow: '（平均の 95 % 区間の下端）',
        plotMeanIntervalHigh: '（平均の 95 % 区間の上端）',
        plotInterval: '（差の 95 % 区間 {low}〜{high}）',
        plotSpreadLow: '（最小）',
        plotSpreadHigh: '（最大）',
        plotIntervalLow: '（差の 95 % 区間の下端）',
        plotIntervalHigh: '（差の 95 % 区間の上端）',
        plotLargestIn: '（{span} の間の最大）',
        stageTooLarge: '— データが多すぎて、元の分解能で中央値と差を出せません',
        stageBusy: '— ほかの図の計算で混んでいます。表示を変えるとやり直します',
        stageExportChanged: '書き出していません。図を描いた後でデータが変わりました。描き直したので、もう一度書き出してください。',
        stageExportNone: 'まだ書き出せません。スペクトルの重ね図が描かれていません。',
        stageCombineFailed: '— 中央値と差を計算できませんでした（バックエンドのエラー）',
        stageNoDeltaRate: '— サンプリング周波数が違う録音どうしは、サンプルごとの差を出せません',
        stageNoDeltaUnit: '— 単位や校正が違う録音どうしは、差を出せません',
        stageEventCounts: 'イベント 基準 {base} 個・比較 {compare} 個',
        stageNoEvents: 'トリガーのレベルを超えたところがありません · … で下げてください',
        stageEventOut: '{name} #{n} を外しました',
        stageEventIn: '{name} #{n} を戻しました',
        stageEventClickOut: 'クリックで外す',
        stageEventClickIn: '外しています · クリックで戻す',
        stageEventsBack: '条件を変えたので、外したイベントを戻しました',
        stageThreshold: '閾値 {value} {unit}',
        stageEventPlay: 'イベント #{n} を再生',
        stageEventOutButton: 'イベント #{n} を外す',
        stageEventInButton: 'イベント #{n} を戻す',
        stageEventsUsed: '使用 {used}/{total}',
        stageEventsNoAnswer: 'イベントの答えなし',
        stageMaxDelta: '差が最大の点：{at} · 基準 {base} · 比較 {n} {compared} · 差 {delta}',
        stageMaxDeltaOnly: '差が最大の点：{at} · 差 {delta}',
        hintStageDeltaListen: 'クリックか Enter: 比較の録音を始めから、この帯だけで再生（Δ が最大の半分以上、かつ 3 dB 以上の範囲）/ もう一度: 停止。音は元の録音の全チャンネルで、手順の処理は入りません。以後どの ▶ もこの帯で再生します。下のバーの「帯」の × で元の音に戻ります',
        ariaStageConclusion: '比べているもの',
        stageSteps: '手順：{steps}',
        stageStepsOpened: '手順をたたむ',
        hintStageSteps: '図を作っている手順です。押すと開き、変えたり、別の手順の結果を出したりできます。もう一度押すとたたみます。',
        stageConclusionCompared: '{base} と {compared} の比較',
        stageConclusionGroup: '基準グループの中央値',
        stageConclusionGroupMean: '基準グループの平均',
        stageConclusionOf: '「{step}」{region}',
        stageConclusionUncalibrated: '未校正：録音の感度の違いも、差に入ります。',
        stageConclusionRead: '差が最大の点を読む',
        hintStageConclusionRead: 'クリックか Enter: 全部の周波数（拡大中はその範囲）で差が最大の点を読みます。軸がリニアでも対数でも同じ点です。両方の値と差が出て、その帯を聴けます。最大の差が大事な差とは限らないので、レベルも見てください',
        stageDeltaOutside: '（軸の外）',
        stageDeltaShow: 'リニアで見る',
        hintStageDeltaShow: 'クリックか Enter: 周波数の軸を 0 Hz から始まるリニアにして、その点に印を付けます。対数の軸は 20 Hz から始まります',
        stageConclusionListen: '{band} を聴く',
        stageConclusionHandOver: 'この結果を書き出す',
        hintStageBaseListen: 'クリックか Enter: 基準の録音を始めから、同じ帯だけで再生 / もう一度: 停止',
        stageStackShow: 'スペクトログラムを重ねる',
        hintStageStack: '比較の録音のスペクトログラムを基準の上に重ね、スペクトルの Δ（下の Δ）が小さい周波数を薄く描いて、違う周波数を残します。描き方だけで、値は何も変わりません',
        stageStackRule: '下：{base}、上：{compare} · |Δ| ≤ {gone} dB：薄い灰色 · ≥ {full} dB：元の濃さ、大きいほうの色 · 薄い所も無音ではありません。一瞬だけの違いは隠れることがあります',
        stageStackRuleShort: '薄くても無音ではない｜上 {compare}・下 {base}',
        stageStackHow: '見方',
        stageStackTitle: 'スペクトログラム',
        stageStackLevels: '|Δ| ≤ {gone} dB：薄い灰色 · ≥ {full} dB：元の濃さ、大きいほうの色 · 薄い所には、一瞬だけの違いが隠れることがあります',
        stageStackMissing: 'スペクトログラムにない録音: {names}',
        stageStackMore: '{names} ほか {n} 本',
        stageStackAnd: '、',
        stageStackWith: 'この録音と重ねる',
        stageStackChoose: '重ねる録音を選ぶ',
        stageStackWaiting: '2 つのスペクトログラムを計算中…',
        stageFocusLabel: '触れた録音のスペクトログラム',
        stageFocusPin: '線をクリックすると開いたまま',
        stageFocusClose: 'このスペクトログラムを閉じる（Esc）',
        stageFocusSide: 'このスペクトログラムを反対側へ移す',
        stageFocusWaiting: 'スペクトログラムを計算中…',
        hintStageFocus: 'クリック: この録音のスペクトログラムを開いたままにする（「触れると鳴る」がオンなら鳴らす） / ドラッグ: 囲んだ範囲にズーム / ダブルクリック: ズームをリセット',
        stageStackApart: '重ねていません：{why}。そのまま上下に並べています。',
        stageStackNone: '重ねるものがありません：{why}。',
        stageStackWhyLength: '2 つの録音の長さが違います（区間を決めると、同じ範囲どうしを比べられます）',
        stageStackWhyNoOverlap: '時間オフセットを入れると、2 つの録音に同じ時刻の部分がありません',
        stageStackWhyRate: 'サンプリング周波数（周波数の点）が違います',
        stageStackWhyReference: '単位、基準、またはチャンネル数が違います',
        stageStackWhyDelta: '薄さを決める Δ がありません',
        stageStackWhyGroup: '片方が録音の群で、1 枚のスペクトログラムがありません',
        stageStackWhyRoles: '基準と比較の録音を選んでください',
        ariaStageStackCanvas: '重ねる: 基準と比較の録音のスペクトログラムを重ねた図',
        stageStackPngTitle: 'このスペクトログラムを PNG で保存',
        stageStackPngRule: '|Δ| ≤ {gone} dB：薄い灰色 / ≥ {full} dB：元の濃さ、大きいほうの色（薄い所も無音ではない）',
        compareHintPlot: 'ドラッグ: 囲んだ範囲にズーム / Ctrl+ホイール: ズーム / Shift+ホイール・横スワイプ: 横にスクロール / + −: ズーム / ダブルクリック: ズームをリセット',
        compareHintAxis: 'ダブルクリック: この軸の範囲を設定',
        compareDiffShow: '差を表示',
        outside192: '192 点',
        outsideMedian: '群の中央値',
        outsideDelta: 'Δ',
        outsideOutliers: '外れ値',
        stepOutsideHeading: 'Recipe の外（アプリで計算）',
        stepOctave: '1/3 oct',
        stepFrameHint: 'wandas {op}',
        axisFrequency: '周波数 [Hz]',
        axisOwnScaleLog: '（対数・この図）',
        axisOwnScaleLinear: '（リニア・この図）',
        axisLevelUncal: 'レベル 未校正 [{label}]',
        axisLevelCal: 'レベル [{label}]',
        axisDelta: 'Δ = {pair} [dB]',
        deltaPair: '比較 {n} − 基準',
        axisTime: '時間 [s]',
        axisTriggerTime: 'トリガーからの時間 [s]',
        stepNeedAbove: '{min} より大きくしてください',
        stepNeedInteger: '整数にしてください',
        stepNeedValue: '値を入れてください（欄が空）',
        hintSpectrogram: '平均スペクトルの設定（FFT 長・窓）。長押しでスペクトログラム',
        compareRefuseSlot: '比較相手がまだありません。録音の 1 を押してください',
        hintSpectrogramGroup: '長押しでスペクトログラム。基準が群のときは 1 本のファイルが無いので、ファイルに基準の役割（0）を付ける',
        screenHelpTitle: 'ヘルプ',
        helpOpen: '? ヘルプ',
        hintHelpOpen: '使い方・キー・記号（? / F1）',
        helpFeedback: '感想・困りごとを送る', hintHelpFeedback: 'GitHub の短い記入欄を開きます（公開されます）。入るのはこのアプリの版だけで、ファイル名も音も結果も送りません',
        helpFlow: 'ファイルかフォルダを開く。上のボタンの列で録音の並べ方（表、図一覧、並べる…）を変え、聴いて見る\n重ねる：基準と比べる録音を選ぶ（凡例の役割のボタン、キー 0–3）。「差が最大の点を読む」で、表示中の範囲で差が最大の点を読み、横の ▶ でその帯を聴ける\n「手順：…」で手順バーを開く。手順を押すとその結果、＋ で wandas の処理を足す。最後に「この結果を書き出す」',
        helpSpectrogramTitle: 'スペクトログラムの見方',
        helpSpectrogram: '横は時間、縦は周波数。下が低い音、上が高い音\n色はレベル。高いほど、明るいテーマでは濃く、暗いテーマでは明るい\n横に続く線は高さの変わらない音、縦の筋は多くの周波数にわたる短い音（打音など）\n斜めの線は高さが変わっていく音（モーターの加速、鳥の声など）',
        screenHelpSymbols: '＋ / ×（先頭の列）\t行の録音を比較に足す / 比較をやめる（T、またはそこで Enter / Space）。見出しは一覧の全部\n● ■ ◆（手順の上）\t手順の出力の種類：時間波形 / 画像 / スペクトル\n分布\t選んだ値の群ごとの分布。棒、録音が少ない群は 1 本ずつの点、下に 1 本ずつの目盛\n分布の Alt+ドラッグ\t値の範囲。表を絞るチップになる（× か Esc で解除）\n┃（色付き）\t役割のある行。役割の色\n0–3\t役割。0 が基準、1–3 が比べる録音（行でキー 0–3、または「重ねる」の凡例の役割のボタン）。4 本目からは色だけで番号なし\n青\t基準\n黄 / 紫 / 赤紫\t比較 1 / 2 / 3（番号・線）\n緑\tΔ（比較 − 基準）。良し悪しではない\n橙\t実行できない手順、読めなかった録音',
        hintRegionMark: '比較の区間が表と違う。押すと表の区間に戻す',
        hintStepChip: '一覧の計算に使う手順。… で設定',
        hintEntryMaximize: 'この行の空いた所をダブルクリックすると、表をウィンドウ全体に広げます。もう一度でトラックの横に戻します（Esc でも戻ります。パネルの端をウィンドウの 6 割より先までドラッグしても広がります）。並べ方は上のボタンの列で行き来します',
        hintRowPlay: 'この録音を鳴らす',
        hintConditionOpen: 'この条件の録音を並べる',
        hintConditionClose: 'この条件の録音をたたむ',
        hintRowStop: '止める',
        helpRowStepKeys: '手順バー: 手順を押すとその結果、長押しでその手順あり／なし、＋ で wandas の操作を足す、手順で Delete で削除',
        helpRowStepBypass: '手順バー: 手順で M を押すと残したまま飛ばす、もう一度で戻す',
        helpRowStepUndo: '比較で変えたもの（手順、区間、比べる録音、基準、帯、時間のずれ、除外）を元に戻す／やり直す（手順バーの ↶ ↷）',
        helpCompareEventKey: 'イベントの線をクリック',
        helpCompareEvent: 'その録音のそのイベントを、トリガーより後の手順から外す／戻す',
        helpSectionGeneral: 'どこでも',
        helpSectionLanes: '並べる',
        helpSectionEntry: '表と図一覧',
        helpSectionCompare: '重ねる',
        helpSectionSteps: '手順バー',
        helpSectionSymbols: '記号と色',
        helpRowResizeKeys: 'フォーカスした境界で: 動かす（Shift: 大きく、Home / End: 最小 / 最大）',
        helpRowHarmonicsKey: 'カーソル位置スペクトルの線をクリック',
        helpRowHarmonics: 'そばのピーク（なければクリックした所）から高調波の線（1×〜10×）を引く。1 本目の線をクリックすると消える（▼ ピークがオンのとき）',
        helpRowStepMenuEnter: '＋ の絞り込みで: 先頭の操作を足す',
        helpEntryRows: '行を移動する（図一覧では上下の段へ）',
        helpEntryTiles: 'タイルと、分布の下に並ぶ録音で、前後の録音へ',
        helpEntryExclude: '行を除外して次へ進む',
        helpEntrySlot: '行にこの番号を付ける。もう一度で外す',
        helpEntryBase: '行を基準にする',
        helpEntryOpen: '行の録音をトラックに出す（トラックの横の一覧）。ほかでは「重ねる」を開く',
        helpEntryPlay: '鳴らす・止める。下のバーの「鳴らす」と同じ（最後に聴いた録音か、そのあとに選んだ録音）',
        helpEntryTrack: '行の録音をトラックに出す・外す（行の ＋ / × と同じ）',
        helpEntryMemo: '行にメモを書く',
        helpEntryEsc: '設定 → 絞り込み → 行の選択の順に閉じる。最大化中は表を戻す',
        helpCompareSlot: '押して比較を切り替え、長押しの間だけ入れ替え',
        helpCompareBase: '基準を役割 0 のファイル ⇄ 群の中央値で切り替え',
        helpCompareZoom: '横軸をズームイン / アウト / 全体に戻す',
        helpComparePlay: '鳴らす・止める。下のバーの「鳴らす」と同じ（凡例の ▶ でどれでも）',
        helpCompareEsc: '設定を閉じる → 「重ねる」に来る前の「表」「図一覧」「並べる」へ',
        helpCompareLayoutKey: '線を録音ごとに分ける',
        helpCompareLayout: 'トラックを手順の結果で描く。1 枚に重ねるか、トラックごとに並べる',
        helpCompareDiff: '重ね描きの下に差（比較 − 基準）を出す',
        ariaRowCanvas: '{file} · {channel} · 波形とスペクトログラム',
        ariaStageOverlayCanvas: '重ねる: 表示中の手順でのトラック',
        ariaResizeTrackHeight: 'トラックの高さ',
        ariaResizeSpectrumHeight: 'スペクトル欄の高さ',
        ariaResizeSidebar: 'ファイル一覧の幅',
        helpRowStepDrag: '手順バー: 手順をドラッグして並べ替え（区間は動かせない）',
        helpRowZoomKeys: 'ズームイン / アウト / 全域',
        playbackTimePrefix: '▶',
        playbackDisplayTitle: '再生位置',
        clipBadgePossible: 'CLIP?',
        clipBadgeOver: '1 超え',
        clipBadgeTitle: '上限に達した点が 1 チャンネルに {n} 個 (3 個以上)。音割れの可能性が高い',
        clipBadgePossibleTitle: '上限に達した点が 1 チャンネルに {n} 個 (3 個以上で CLIP)。音割れの可能性',
        clipBadgeOverTitle: '1 (上限) を超えた点が 1 チャンネルに {n} 個。float のファイルは 1 を超える値も持てますが、再生や 16 bit での保存では切れます',
        cutBadge: '途中まで',
        cutBadgeTitle: 'ファイルが途中で終わっています。ヘッダーの長さ {declared} 秒のうち、{seconds} 秒しかありません。コピーか録音が途中で止まった可能性があります',
        peakLabel: '最大値',
        calibrationBadgeUncalibratedHint: '未校正のフルスケール (dBFS)',
        calibrationBadgeRawHint: '未校正の生の入力単位 (dB re 1 input unit)',
        calibrationBadgePartial: '一部だけ校正済み',
        calibrationBadgePartialHint: '一部のチャンネルのみ物理量に校正済み',
        calibrationBadgeSourceChangedHint: '{n} チャンネルの校正を当てていません: 校正のあとでファイルの中身が変わりました。トラックで校正し直すか、まとめて校正で入れ直してください',
        calibrationFactorLabel: '係数',
        calibrationButtonLabel: '校正',
        calibrationButtonTitle: 'チャンネルごとの校正を設定',
        calibrationButtonAria: '校正を設定',
        btnFollowCursorTitle: '再生中にカーソルを中央に保つ（キー: F）',
        btnZoomDrag: '囲んで拡大',
        hintZoomDrag: '押してから、トラックを四角く囲むと、その範囲に拡大します（1 回）。Alt+ドラッグならいつでも同じです。Esc かもう一度押すとやめます。（押していないときのドラッグは、聞く範囲の枠を置きます。）',
        zoomDragTip: 'トラックを四角く囲むと、その範囲に拡大します。Esc でやめます。',
        hintZoomDragRows: '四角く囲む: その範囲に拡大 / Esc: やめる',
        frameControlsLabel: '枠',
        frameHandle: '枠: ドラッグか矢印キーで動かす',
        hintFrameHandle: 'ドラッグ: 枠を動かす / ここにフォーカスを置いて: ← → ↑ ↓ で枠を動かす / Shift+矢印: 右端・上端 / Ctrl+矢印（または Alt）: 左端・下端 / Delete: 枠を解除',
        btnFrameZoom: '⇔ 枠へ寄る',
        hintFrameZoom: '枠へ寄る: 枠の時間と、スペクトログラムでは枠の帯まで拡大 (L)',
        btnFrameWholeSound: '帯 ×',
        hintFrameWholeSound: '帯を解除: ▶ はすべての周波数を鳴らす（ループは残る）',
        btnFrameWholeTime: '区間 ×',
        hintFrameWholeTime: '区間を解除: ▶ はカーソルから先を鳴らす（帯は残る）',
        helpRowFrameKeys: '枠を動かす。Shift: 右端 / 上端、Ctrl か Alt: 左端 / 下端、Delete: 枠を解除（枠のそばの ✥ へは Tab で。隣に「枠へ寄る」「帯 ×」「区間 ×」）',
        btnTouchPlays: '触れると鳴る',
        hintTouchPlays: 'オン: トラック（波形・スペクトログラム）をクリックすると、そこへカーソルを置いて、そこから鳴らします。枠の中をクリックすると、枠は残り、枠のそこから鳴らします。タイルも、クリックすると選んで、そこから鳴らします。押すとオフ: クリックはカーソルを置くだけ（鳴らすのは ▶ と Space）。次に開いたときも同じ設定です。',
        touchPlaysOn: '触れると鳴る: オン。トラックやタイルをクリックすると、そこから鳴ります。',
        touchPlaysOff: '触れると鳴る: オフ。クリックはカーソルを置くだけです。鳴らすのは ▶ と Space です。',
        bottomControlsLabel: '再生と役割',
        playBarPlay: '鳴らす',
        playBarStop: '止める',
        hintPlayBar: '鳴らす・止める（Space）。最後に聴いた録音か、そのあとに選んだ録音を鳴らします。名前はボタンの隣に出ます。並べると重ねるではカーソルから（枠があれば枠）、ほかでは始めから（一時停止した録音は続きから）',
        playBarNothing: '先に録音を選んでください（鳴らす録音が選ばれていません）。',
        playModesLabel: '鳴らし方',
        playModeRepeat: 'くり返す',
        playModeThrough: '通して聴く',
        playModeFollow: '追いかける',
        hintPlayModeRepeat: 'くり返す: 枠の横幅（ループ）をくり返し鳴らします。枠はトラックをドラッグして置きます。ここを押すと、切ったループが入り、解除したループなら戻ります',
        hintPlayModeThrough: '通して聴く: カーソルから終わりまで、ループなしで鳴らします。ループがあるときに押すと、ループを切ります。枠は残り、「くり返す」で戻ります（帯はそのまま）',
        playModeNoLoop: 'くり返すループがまだありません。トラックをドラッグして枠を置いてください（横幅がループになります）。',
        playModeTiles: 'タイルは表示中の時間を 1 回鳴らします。「くり返す」「通して聴く」はトラックの鳴らし方です。「続けて再生する」は「詳しく」にあります。',
        playModeCompare: '重ねるでは、区間（手順バーのチップ、並べるの枠）を鳴らします。区間がなければ録音全体です。',
        roleBarLabel: '役割',
        roleBarCompare: '＋ 比較',
        hintRoleBarFilled: '役割 {slot}（{role}）: {name}。押すとこの録音へ移ります。「触れると鳴る」がオンなら、並べる・重ねるでは移って鳴らし、タイルでは今の場所のまま鳴らします（もう一度で止める）。ほかの録音が鳴っている間に押すと、同じ時刻から続けます',
        hintRoleBarEmpty: '役割 {slot}（{role}）は空です。押すと、選んでいる録音に付けます',
        roleBarNoChosen: '先に録音を選んでください（行・タイル・トラック）。役割はその録音に付きます。',
        hintRoleBarMedianTaken: '基準はまだ選んでいないので、{name} です。押すと、選んでいる録音を基準にします',
        roleBarMedian: '基準は {name} で、計算した線です。{near}。基準を替えるときは、一覧の上の「基準」で選びます',
        roleBarMedianShort: '中央値',
        nearestName: '近い 1 本: {name}', nearestReading: '近い 1 本: 読み込み中', nearestHeld: '{n} 本から近い 1 本を探す', nearestNone: '聞ける録音なし',
        hintNearest: '押すと、平均スペクトルが中央値に最も近い録音 {name} を再生します。基準は中央値のままです',
        hintNearestReading: '中央値に最も近い録音を探すため、録音を読んでいます',
        hintNearestHeld: '押すと、中央値のもとの録音 {n} 本を読み、最も近い 1 本を探します',
        nearestAsked: '{n} 本の録音を読み、中央値に最も近い 1 本を探しています。もう一度押すと聞けます',
        nearestUnread: '中央値のもとの録音をどれも読めなかったので、代わりに聞ける録音がありません',
        nearestApart: '比べている録音と同じ尺度の録音が中央値にないので、代わりに聞ける録音がありません',
        nearestFailed: '中央値に最も近い録音を探す計算に失敗しました',
        playBarDetails: '詳しく',
        hintPlayBarDetails: 'あまり使わない再生の操作と、この行に入りきらないもの',
        playBarDetailsLimits: '詳しく：区間か帯が決まっています（時間と周波数はこの中）',
        playBarStopBack: '止めて、鳴らし始めに戻る',
        typedRegion: '区間を指定',
        typedBand: '帯を指定',
        typedFrom: '始まり',
        typedTo: '終わり',
        typedLow: '下',
        typedHigh: '上',
        typedSet: '決める',
        chipRegion: '区間',
        chipEvent: 'イベント',
        chipBand: '帯',
        chipRegionWhole: '全体',
        chipBandWhole: '全域',
        chipBandMaking: '{band}…',
        hintChipRegion: 'どの ▶ もこの時間だけを鳴らし、計算もこの時間でします。押すと、始まりと終わりを数で入れられます',
        hintChipBand: 'どの ▶ も、この周波数だけか、この周波数以外を鳴らします。押すと、下と上の周波数を数で入れられます',
        hintPlayBarAt: '▶ で鳴る録音',
        regionThrough: '区間を通して聴く',
        bandThrough: '帯を通して聴く',
        hintRegionThrough: '入: どの ▶ もこの時間だけを鳴らします。切: 録音全体を鳴らします。区間は残り、計算に使う区間も変わりません。鳴っている音は同じ位置から続きます。A キーで区間と帯をまとめて入／切',
        hintBandThrough: '入: どの ▶ も、右で選んだとおり、この帯だけか、この帯以外を鳴らします。切: すべての周波数を鳴らします。帯は残ります。鳴っている音は同じ位置から続きます。A キーで区間と帯をまとめて入／切',
        bandHeardLabel: '帯のどちらを聴くか',
        bandHeardOnly: 'だけ',
        bandHeardWithout: '以外',
        hintBandHeardOnly: 'どの ▶ もこの周波数だけを鳴らします。鳴っている音は同じ位置から続きます。図と比較は変わりません',
        hintBandHeardWithout: 'どの ▶ もこの周波数を消した音を鳴らします。鳴っている音は同じ位置から続きます。図と比較は変わりません',
        bandWithout: '{band} 以外',
        bandMissed: '{hz} は鳴っていません（再生は {band}）',
        bandMissedOff: '帯を切る',
        hintBandMissedOff: 'すべての周波数を鳴らす。帯は置いたままで、あとで入れ直せる',
        listenSwitchNothing: '入／切する区間も帯もありません。スペクトログラムをドラッグして枠を置いてください。',
        helpRowListenSwitch: '枠あり・なしを聞き比べる。区間と帯を切り、もう一度押すと同じ区間と帯に戻る。鳴っている音は同じ位置から続く',
        typedRegionClear: '区間を解除',
        typedBandClear: '帯を解除',
        typedInvalid: '{least} 以上の数を、小さい順に 2 つ入れてください',
        hintTypedRegion: '録音のこの部分だけを鳴らし、比べ、書き出します',
        hintTypedBand: '▶ で聴く帯を決めます（だけ／以外は下のバーで選びます）。音量は上げません',
        hintTypedRegionClear: '区間を解除し、録音全体に戻します',
        hintTypedBandClear: '帯を解除し、すべての周波数に戻します',
        typedOutside: '録音は {end} までです',
        soundAsRecorded: '音量を変えずに鳴らします',
        hintPlayBarStopBack: 'トラックを止めて、カーソルを鳴らし始めの位置に戻します（トラックの ■ と同じ）',
        helpRowTouch: 'そこへカーソルを置いて、そこから鳴らす。枠の中なら、枠は残り、枠のそこから鳴らす（下のバーの「触れると鳴る」をオフにすると、カーソルを置くだけ）。ダブルクリック: 拡大を戻し、そのクリックは無かったことにする',
        helpEntryTouch: 'タイルを選んで鳴らす。もう一度で止める。枠の中は押した所から鳴らす（下のバーの「触れると鳴る」をオフにすると選ぶだけ）。ダブルクリック: 大きく見る',
        hintRowClickPlays: 'クリック: そこから鳴らす（枠の中: 枠のそこから鳴らす）',
        hintRowClickPlaces: 'クリック: そこへカーソルを置く',
        btnLinkScales: '軸をそろえる',
        hintLinkScales: '全トラックで振幅・カラー (dB)・周波数のスケールを揃える（単位ごと。下のカーソルスペクトルは別）',
        btnFrequencyLog: 'Hz 対数',
        btnFrequencyLinear: 'Hz リニア',
        hintFrequencyScale: '周波数軸を対数とリニアで切り替える（すべての図）',
        btnPeakMarks: '▼ ピーク',
        hintPeakMarks: 'カーソルスペクトルのピークの印を表示・非表示。印は、まわりより十分に高い山のうち高いほうから数本で、すべての成分ではありません（非表示ではクリックしても高調波の線を出さない）',
        harmonicsShown: '高調波の線：{frequency} の整数倍',
        harmonicsShownFrom: '高調波の線：{frequency} の整数倍（{time} のスペクトルから）',
        hintHarmonicsFrom: '{time} のスペクトルの {frequency} から引いた線です。カーソルを動かしても、線は動きません。▼ をクリックすると、いまのスペクトルのピークから引き直します',
        btnHarmonicsClear: '✕ 消す',
        hintHarmonicsClear: '高調波の線を消す（1 本目の線をクリックしても消える）',
        btnHold: '{name} のこの時刻を留める',
        btnHoldAgain: '{name} のこの時刻を留め直す',
        hintHold: 'この録音の、いまの時刻のスペクトルの線を残し、カーソルを動かした先の時刻の線と比べる',
        hintHoldSame: '留めた線は、この時刻のものです。別の時刻を留めるには、カーソルを動かしてください',
        hintHoldNone: 'この録音には、いまの時刻のスペクトルがありません',
        hintHoldClear: '留めた線を外す',
        heldLine: '留めた線：{name} {time}',
        heldLineName: '{name}（留めた {time}）',
        heldBeside: '（留めた {time} は {value}）',
        cursorBeside: '（{time} は {value}）',
        heldTag: '留 {time}',
        heldSaid: '{name} の {time} の線を留めました。カーソルを動かすと、2 つの時刻の線が重なります',
        heldOff: '留めた線を外しました',
        listenBandFailed: '{band} の音を作れません: {why}',
        rangeScaleTitle: '目盛り',
        rangeScaleShared: '共通',
        rangeScaleLog: '対数',
        rangeScaleLinear: 'リニア',
        specSettingsAuto: '既定の解析設定を使う',
        specSettingsStftLegend: '解析',
        specSettingsNFft: 'FFT サイズ',
        specSettingsOverlap: '重なり率',
        specSettingsWindow: '窓関数',
        specSettingsDisplayLegend: '表示',
        specSettingsDbMin: 'レベル範囲の下限 (dB)',
        specSettingsDbMax: 'レベル範囲の上限 (dB)',
        specSettingsMaxFreqHz: '最大周波数 (Hz)',
        specSettingsPlaceholderAuto: '自動',
        specSettingsPlaceholderNyquist: 'ナイキスト',
        specSettingsColorRange: 'レベル範囲 (dB)',
        specSettingsReset: '既定に戻す',
        specSettingsDisplayNote: 'レベル範囲はスペクトログラムの色と下のスペクトルの縦軸、最大周波数は両方の図に効きます',
        specSettingsWindowBoxcar: '矩形',
        btnExportPng: '図を PNG で',
        btnExportPngTitle: '表示中のトラックを PNG として書き出し',
        btnExportCsv: 'スペクトルを CSV で',
        btnExportCsvTitle: 'スペクトルデータを CSV として書き出し',
        btnZoomToSelection: '⇔ 枠へ寄る',
        btnZoomToSelectionTitle: '枠へ寄る: ループの時間と、スペクトログラムでは帯まで拡大 (L)',
        helpRowFollowCursor: '「追いかける」のオン/オフ（再生中、図がカーソルを追いかける）',
        helpRowZoomToSelection: '枠へ寄る（ループの時間と、スペクトログラムでは帯）',
        btnExportWav: '区間の音を WAV で',
        btnExportWavTitle: 'ループ区間を WAV として書き出す（ループ選択が必要）',
        exportWavNoOverlap: '選択した時間区間に重なる表示トラックがありません。',
        exportWavNoLoop: 'ループ区間が選択されていません。波形上をドラッグしてループ区間を作成してください。',
        ariaToolbar: 'メインツールバー',
        ariaZoomOut: 'ズームアウト',
        ariaZoomIn: 'ズームイン',
        ariaZoomReset: '全域（時間を全体に戻す）',
        ariaRemoveTrack: 'トラックを外す',
        ariaTrackPlay: 'トラックを再生／一時停止',
        ariaTrackStop: 'トラックを停止',
        ariaOffsetUp: 'オフセットを増やす',
        ariaOffsetDown: 'オフセットを減らす',
        ariaOffsetValue: 'トラックオフセット',
        btnExportReport: 'レポート（Markdown か Notebook）',
        btnExportReportTitle: '解析結果を Markdown または Jupyter Notebook として書き出す',
        exportReportNoData: '書き出す解析データがありません。',
        recipeSaveNoData: 'レシピにする解析がありません。',
        reportFormatMarkdown: 'Markdown (.md)',
        reportFormatNotebook: 'Jupyter Notebook (.ipynb)',
        reportFormatPlaceholder: 'レポート形式を選択',
        reportSaveLabel: 'レポートを書き出す',
        reportExportedPrefix: 'レポートを書き出しました → ',
        recipeSaveLabel: 'レシピを保存',
        recipeSavedPrefix: 'レシピを保存しました → ',
        fileCountOne: '1 ファイル',
        fileCountMany: '{count} ファイル',
        exportSelectOutputFolder: '書き出し先のフォルダを選択',
        exportWavComplete: 'WAV を書き出しました ({files}) → {folder}',
        exportWavPartial: 'WAV 書き出し: 成功 {succeeded} 件、失敗 {failed} 件 — {errors}',
        noSupportedAudioFiles: '{path} に対応する音声ファイルが見つかりませんでした',
        fileNotInSession: 'このパネルの一覧にないファイルです: {path}',
        summaryNoFolder: '先にフォルダを開いてください。要約はフォルダの録音から作ります。',
        summaryNoStorage: '要約を保存する場所がありません。VS Code がこのウィンドウに保存先を渡していません。',
        directoryListingProgress: '{path} の音声ファイルを一覧にしています',
        directoryListingTruncated: '{path} は最初の {count} 項目だけを一覧にしました。残りはサブフォルダを開いてください。',
        directoryListingLeftOut: '{path} のうち、読み取れなかったため一覧にないもの: {names}',
        openTargetFailed: '{path} を開けませんでした: {reason}',
        progressSyncCalibration: '校正を同期中 ({files})',
        progressRecomputeSpectrogram: 'スペクトログラムを再計算中 ({files})',
        progressApplyCalibration: '校正を適用中 ({files})',
        dialogSelectAudioDirectory: '音声フォルダを選択',
        dialogSelectAudioFile: '音声ファイルを選択',
        dialogAnalyzeAudioTarget: '解析する音声ファイルまたはフォルダを選択',
        dialogAudioFilesFilter: '音声ファイル',
        calScaleFullScale: 'フルスケール',
        calScaleRawUnits: '生の入力単位',
        calUncalibratedSummary: '未校正の{scale} ({units})',
        calSummary: '係数 {factor}; {unit}',
        calSourceChanged: '未適用: 校正のあとでファイルの中身が変わりました。確かめ直してください ({summary})',
        calEmbeddedSummary: 'ファイルに保存されている校正 ({summary}; {reference})',
        calNoChannels: '校正できる音声チャンネルがありません。',
        calResetAllLabel: 'すべてのチャンネルを{scale}に戻す',
        calResetAllDescription: 'このファイルの保存済み校正プロファイルを削除します',
        calChannelLabel: 'チャンネル {n}: {label}',
        entryCalibrateAll: 'まとめて校正',
        hintCalibrateAll: '一覧の録音に、1 つのチャンネルの校正をまとめて入れます',
        tilesViewTable: '表',
        tilesViewTiles: '図一覧',
        tilesLabel: '録音のスペクトログラム',
        tilesEmpty: '表示する録音がありません',
        tilesColourKey: 'タイルの色',
        tilesSizes: 'タイルの大きさ',
        tilesSizeSmall: '小',
        tilesSizeMedium: '中',
        tilesSizeLarge: '大',
        tilesSizeSmallName: '小さいタイル',
        tilesSizeMediumName: '中くらいのタイル',
        tilesSizeLargeName: '大きいタイル',
        tilesByGroup: '{group} ごとに段を分ける',
        tilesGroupHead: '{group}（{n} 件）',
        tilesChain: '続けて再生する',
        tilesPlaying: '再生中',
        tilesCannotPlay: '{name} はここでは再生できません',
        tilesNothingShown: '{name} は表示中の時間に録音がありません',
        tileLengthUnknown: '{name}: 録音の長さを読めないため、枠の時間を切り出せません',
        nothingInFrame: '{name} は枠の時間に録音がありません',
        nothingAtThisTime: '{name} にはこの時刻の音がないので、始めから鳴らします',
        littleAtThisTime: '{name} はこの時刻から残りが 1 秒もないので、始めから鳴らします',
        hintTileClick: 'クリック: 録音を選ぶ',
        hintTileClickPlays: 'クリック: 録音を選んで、そこから鳴らす（枠の中: 枠のそこから鳴らす）',
        hintTileDoubleClick: 'ダブルクリック: 大きく見る',
        tilesLarge: '大きく見る（タイルをダブルクリック、← → でほかのタイル）',
        tilesLargeClose: '大きく見るを閉じる（Esc）',
        tilesLargeBase: '基準: {name}',
        tilesLargeNoBase: '基準の役割の録音がありません。録音に 0 を付けると横に並びます。',
        tilesLargeIsBase: 'この録音が基準です。',
        tilesNoStore: 'ここではタイルの絵を保存できません。フォルダが開かれていないか、ワークスペースに保存先がありません。',
        tilesMakeCurrent: 'すべてのタイルの絵があります（{n} 件）',
        tilesMakeToMake: '絵があるタイル {total} 件中 {kept} 件 · 残り {todo} 件',
        tilesMake: '残りを作る',
        hintTilesMake: 'まだ絵のないタイルの絵を作って保存します。スクロールしたときにすぐ表示されます',
        tilesMakeStop: '止める',
        tilesMaking: '絵を作っています {done} / {total}',
        tilesMakeStopped: '{done} / {total} で止めました。作った絵は保存されています。',
        tilesMakeFailed: '{n} 件は作れませんでした',
        tilesMakeAbsent: '{n} 件のファイルが見つかりません',
        tilesRangeTime: '時間 {low}–{high} s',
        tilesRangeTimeOwn: '時間 タイルごと',
        tilesRangeFrequency: '周波数 {low}–{high} Hz',
        tilesRangeColour: '全タイルの色の範囲',
        tilesFit: '長さの違う録音',
        tilesFitTogether: 'そろえる',
        tilesFitOwn: 'タイルごと',
        tilesFitTogetherNote: 'すべてのタイルを 0 から最も長い録音（{s} 秒）まで表示します。短い録音は途中で終わります。',
        tilesFitOwnNote: 'タイルごとに全長を表示します（時間の縮尺はタイルごと）。',
        tilesFitTypedNote: 'すべてのタイルを入力した範囲で表示し、▶ もその時間だけ再生します。「そろえる」で入力を解除します（0 からいちばん長い録音まで）。',
        tilesFitAlready: 'すでにこの表示です: {note}',
        tileWaiting: '…',
        tileTooShort: '短すぎてスペクトログラムを作れません',
        tileNoPicture: '絵を保存できませんでした',
        trendOpen: '推移',
        trendLabel: '録音時刻ごとのレベル',
        trendBandsName: '1/{n} オクターブ ch{channel}',
        trendUpdate: '要約を更新',
        hintTrendUpdate: 'まだ要約していない録音を読み、録音ごとのレベルを保存します',
        trendStop: '止める',
        trendReading: '要約を読んでいます…',
        trendNoSummary: 'まだ要約がありません。「要約を更新」で録音を読み、録音ごとのレベルを保存します。',
        trendNoLine: '描ける線がありません。線には、名前に時刻のある録音が 2 件要ります。',
        trendFewTimed: '描ける線がありません。線には、mic1_20260305_143000.wav（2026 年 3 月 5 日 14:30:00）のように、名前に日付（と時刻）のある録音が 2 件要ります。ここでは {all} 件のうち {named} 件です。',
        trendFewStill: '「要約を更新」で録音ごとのレベルを先に保存しておくことはできます。',
        trendCurrent: '要約は最新です（{n} 本）',
        trendToRead: '未要約 {n} 本（新規 {new}、変更 {changed}）',
        trendEstimate: '約 {time}',
        trendProgress: '読み込み中 {done} / {total}',
        trendProgressLeft: '読み込み中 {done} / {total}・残り約 {time}',
        trendStopped: '{done} / {total} で止めました。読んだ分は保存されています。',
        trendLost: '更新の途中で Python が終了しました。読んだ分は保存されています。「要約を更新」で続きから読みます。',
        trendNoteNarrowed: '表の絞り込みどおり {n} 本',
        trendNoteUntimed: '名前に時刻がない {n} 本',
        trendNoteSilent: '無音のチャンネルあり {n} 本',
        trendNoteFailed: '失敗 {n} 本',
        trendFailures: '失敗した録音と理由',
        trendFailuresMore: 'ほか {n} 本',
        trendNoteSourceChanged: '校正が別の音のもの {n} 本',
        trendNoteInvalid: '校正を使えない {n} 本',
        trendNoteBandsDiffer: '1/3 オクターブの帯がそろわない {n} 本 (帯の図は描いていません)',
        trendNoteSingle: '録音 1 件だけの線 {n} 本は描いていません',
        trendNoteAbsent: '見つからないファイル {n} 本',
        trendBandsSwitch: '帯の図',
        trendBandsLevel: 'レベル',
        trendBandsSpread: '中央値との差',
        hintTrendBandsSpread: '録音の帯ごとに、表示中の録音の中央値からどれだけ離れているかを色で示し、中央値から遠い録音を並べます',
        trendSpreadName: '{name} 中央値との差',
        trendSpreadPair: '録音 − 中央値',
        trendUsual: '中央値は、表示中の録音 {n} 本から帯ごとに取る（その帯の値がある録音だけ）。赤 = 中央値より高い、青 = 低い、灰色 = 録音か、その帯の値がない。',
        trendFarTitle: '中央値から遠い順',
        trendFarHow: '遠さ = 帯ごとの中央値との差の二乗平均平方根 (RMS) · {n} 本の上位 {shown}',
        trendFarRecording: '録音',
        trendFarTime: '時刻',
        trendFarDistance: '遠さ',
        trendFarBand: 'いちばん離れた帯',
        trendFarPick: '行を押すと、その録音の列に縦線を引き、帯ごとの差を図に出します。',
        trendDiffTitle: '{name} の帯ごとの差 · 0 = 帯ごとの中央値',
        trendDiffLabel: '帯ごとの中央値との差',
        trendExample: '{name} → {time}',
        trendExamples: '名前から読んだ時刻: {list}',
        trendSeconds: '{n} 秒',
        trendMinutes: '{n} 分',
        trendHours: '{n} 時間',
        bulkCalNoFiles: '一覧に録音がありません。',
        bulkCalReading: '校正のために {n} 本の録音を読んでいます',
        bulkCalNoneReadable: '一覧の録音を 1 本も読めませんでした。',
        bulkCalPickChannel: 'どのチャンネルを校正しますか',
        bulkCalChannelFiles: '{n} 本',
        bulkCalScopePlaceholder: 'このチャンネルが校正済みの録音が {n} 本あります',
        bulkCalScopeUncalibrated: '未校正の録音だけ ({n} 本)',
        bulkCalScopeUncalibratedDetail: '校正済みの録音はそのまま',
        bulkCalScopeOverwrite: '校正済みの {n} 本も上書きする',
        bulkCalTitle: 'まとめて校正 — {channel}',
        bulkCalFactorPrompt: 'ファイルの値 1 が表す物理量の値。録音ごとにピークで確かめます。',
        bulkCalPrefillFrom: '初めの値は {file} ({date}) の校正です。',
        bulkCalPrefillNone: '一覧に、このチャンネルが校正済みの録音はありません。',
        bulkCalPrefillNoneEmbedded: 'このチャンネルの校正を持つのは、ファイルの中に校正がある .wdf だけです。それらはそのままです。',
        bulkCalConfirm: '{n} 本の録音を校正しますか？',
        bulkCalConfirmValues: '{channel}: 係数 {factor}、単位 {unit}、基準値 {reference}',
        bulkCalConfirmSpan: '対象の録音: {from} 〜 {to}',
        bulkCalConfirmOverwrite: 'うち {n} 本は上書きします。',
        bulkCalKept: '{n} 本は校正済みなのでそのままです。',
        bulkCalWithoutChannel: '{n} 本はこのチャンネルが無いので外します。',
        bulkCalOutOfRange: '{n} 本はピークに対して係数が範囲外なので外します。',
        bulkCalUnreadable: '{n} 本は読めなかったので外します。',
        bulkCalApply: '校正する',
        bulkCalNothing: 'この校正を入れる録音がありません。',
        bulkCalDone: '{n} 本の録音を校正しました ({channel})。',
        bulkCalChangedMeanwhile: '{n} 本は途中で変わったので外しました。',
        bulkCalUndo: '元に戻す',
        bulkCalUndone: '{n} 本の校正を元に戻しました。',
        bulkCalUndoKept: '{n} 本はその後変わったのでそのままです。',
        bulkCalUndoGone: 'そのあとのまとめて校正で置き換わったので、元に戻していません。',
        bulkCalChangedWhileRead: '読んでいる間にファイルが書き換わりました。',
        calConfigurePlaceholder: '{file} の校正を設定',
        calResetDone: '校正を{scale}に戻しました: {file}',
        calModeCalibratedLabel: '校正済みの物理量',
        calModeCalibratedDescription: '解析の前に{scale}の値を物理量に換算します',
        calModeUncalibratedLabel: '未校正の{scale}',
        calModeUncalibratedDescription: 'このチャンネルは{scale} ({units}) で扱います',
        calFactorTitle: '校正係数 — {channel}',
        calFactorPrompt: '物理量 = {scale}の値 × 係数',
        calUnitTitle: '物理単位 — {channel}',
        calUnitPrompt: '例: Pa、m/s^2、V。無次元の物理量には \'1\' を入力します。',
        calUnitRequired: '単位を入力してください。無次元のデータには \'1\' を入力します。',
        calNumberInvalid: '0 より大きい数を、半角で、単位を付けずに入力してください（例：0.00002、2e-5。1e-150 から 1e150 まで）。',
        calFactorTooLarge: 'このチャンネルの最大の値に対して大きすぎます。{maximum} 以下を入力してください。',
        calReferenceTitle: 'レベル基準値 — {channel}',
        calReferencePromptPa: '20 µPa は 0.00002 Pa で、dB SPL になります。',
        calReferencePrompt: '{unit} での基準値。',
        ariaDragHandle: 'ドラッグしてトラックを並び替え',
        announceAnalyzing: '解析中: {msg}',
        announceAnalysisDone: '解析完了: {count}件',
        announceTrackRemoved: 'トラック{n}を外しました',
        announceExportPngStarted: 'PNG の書き出しを開始しました',
        announceExportPngFailed: 'PNG を書き出せません：表示中のキャンバスがありません',
        announceExportCsvStarted: 'CSV の書き出しを開始しました',
        announceExportCsvFailed: 'CSV を書き出せません：カーソル位置にスペクトルデータがありません',
        saveFileTitle: '{name} を保存',
        exportPngBusy: 'PNG を書き出し中…',
        exportPngDone: 'PNG を書き出しました: {name}',
        exportPngPartial: '描けていない行を含む PNG を書き出しました（理由は画像の中に書いてあります）: {name}',
        exportCsvBusy: 'CSV を書き出し中…',
        exportCsvDone: 'CSV を書き出しました: {name}',
        ariaSpecZoomIn: 'スペクトル拡大',
        ariaSpecZoomOut: 'スペクトル縮小',
        ariaSpecZoomReset: '全域（スペクトル全体を表示）',
        btnSpecZoomReset: '全域',
        specRangeTitle: 'レンジ',
        waveRangeAxisAmplitude: '振幅',
        specRangeMin: 'Min',
        specRangeMax: 'Max',
        specRangeAuto: '自動',
        specRangeErrorMinMax: 'Min は Max より小さい値を入力してください',
        specRangeErrorOutside: 'この範囲は軸の外です',
        specRangeClose: '閉じる',
        rangeAxisX: 'X 軸',
        rangeAxisY: 'Y 軸',
        rangeAxisColor: 'カラー',
        helpRowWaveRectZoom: 'トラックとスペクトログラムでは枠を置く（横の幅がループ、スペクトログラムでは縦の幅が ▶ で聞く帯）。枠の中をつかむと動かし（ドラッグを始めてから Shift を押すと縦か横だけ。先に Shift を押すとトラックの時間ずらし）、左右の辺でループ、上下の辺で帯を変える。ほかのグラフでは囲んで拡大',
        hintTrackSplit: 'ドラッグで波形とスペクトログラムの高さの配分を変更（全トラック共通）',
        trackSplitLabel: '波形とスペクトログラムの境目',
        hintZoomOut: '時間方向にズームアウト（キー: −）',
        hintZoomIn: '時間方向にズームイン（キー: +）',
        hintZoomReset: 'トラックの時間を全体に戻す（キー: R、またはレーンをダブルクリック）',
        hintOpenRecipe: '手元の wandas .recipe.json を手順バーに読み込み、比較中の録音に適用する',
        hintSaveRecipe: '下のパネルの解析を、今の設定でファイル全体を計算するレシピとして保存。「重ねる」で作った手順は入らないので、そちらのレシピのメニューから保存する',
        hintSaveSteps: 'バーの手順を、区間も含めて wandas の .recipe.json に保存する。切ってある手順、実行できない手順、除いたイベントの指定は入らない。単独で実行すると、比較では使わない録音の始めと終わりの {ends} 秒も計算に入り、値が変わることがあります',
        stepsSaved: 'レシピを保存しました: {name}',
        stepsSavedWithout: 'レシピを保存しました: {name}。切ってあるか実行できないため、入っていない手順: {steps}',
        stepsSavedEvents: '{said}。手順バーでは開き直せるが、トリガーのイベントで終わるため wandas では実行できない。平均など、イベントを受け取る手順を後ろに足すと実行できる',
        stepsSavedOneWay: '{said}。wandas では実行できるが、基準と比較の録音で使うチャンネルが違うため、手順バーでは開き直せない',
        hintSpecZoomOut: 'スペクトルをズームアウト',
        hintSpecZoomIn: 'スペクトルをズームイン（スペクトル上のドラッグでも可）',
        hintSpecZoomReset: 'スペクトル全体を表示（グラフのダブルクリックでも可）',
        hintSpectrumFft: 'カーソル位置の FFT スペクトル',
        hintSpectrumOctave1: 'カーソル位置の 1/1 オクターブバンドレベル（wandas noct_spectrum）',
        hintSpectrumOctave3: 'カーソル位置の 1/3 オクターブバンドレベル（wandas noct_spectrum）',
        hintRemoveTrack: 'このトラックを比較から外す',
        hintOffsetUp: 'オフセット +10 ms',
        trackMore: '時間',
        trackMoreHint: '時間オフセット',
        trackUp: '1 つ上の行へ',
        trackDown: '1 つ下の行へ',
        trackFirst: 'いちばん上の行です',
        trackLast: 'いちばん下の行です',
        entryListWidth: '一覧の幅',
        entryListNarrow: '狭い',
        entryListUsual: '普通',
        entryListWide: '広い',
        offsetStepUp: '+10 ms',
        offsetStepDown: '−10 ms',
        offsetEdit: '値を入力…',
        offsetReset: 'オフセットを 0 に戻す',
        hintOffsetDown: 'オフセット −10 ms',
        hintTrackHeightResizer: 'ドラッグでトラックの高さを変更',
        hintSpectrumHeightResizer: 'ドラッグでスペクトルの高さを変更、ダブルクリックで畳む/戻す',
        hintTreeResizer: 'ドラッグでサイドバーの幅を変更、ダブルクリックで畳む',
        selectionListButton: '録音 {n} 本',
        hintCollapseSidebar: 'ファイル一覧を畳む',
        hintExpandSidebar: 'ファイル一覧を表示',
        hintCollapseSpectrum: 'パワースペクトルを畳む',
        hintExpandSpectrum: 'パワースペクトルを表示',
        hintMaximizeSpectrum: 'パワースペクトルを最大化（Esc で戻す）',
        hintRestoreSpectrum: '元の配置に戻す（Esc）',
        hintOpenFile: 'どこからでも音声ファイルを追加。表の「追加したファイル」に入り、すぐトラックとして表示される',
        hintOpenFolder: '別の音声フォルダを開く',
        hintWheelGestures: 'ホイール: トラックをスクロール / Ctrl+ホイール: ズーム / Shift+ホイール・横スワイプ: 時間方向にスクロール',
        hintDoubleClickResetZoom: 'ダブルクリック: ズームをリセット',
        hintPictureDrag: 'ドラッグ: 枠を置く（横の幅＝区間、縦の幅＝▶ で聞く帯） / Alt+ドラッグ: 囲んだ範囲にズーム / Ctrl+ホイール: ズーム',
        hintRowDrag: 'ドラッグ: 枠を置く（横の幅＝ループ、スペクトログラムでは縦の幅＝▶ で聞く帯） / Alt+ドラッグ: 囲んだ範囲にズーム / Shift+ドラッグ: トラックの時間をずらす',
        hintSpectrumPlot: 'Alt+ドラッグ: ▶ で聞く帯を置く / ドラッグ: 囲んだ範囲にズーム / クリック: そばのピーク（なければクリックした所）から高調波の線 (もう一度で消す、▼ ピークがオンのとき) / ダブルクリック: ズームをリセット / ← →: 周波数ビンを移動',
        hintSpectrogramColorbar: 'ダブルクリック: カラースケール (dB) を設定',
        hintSpecAuto: 'STFT 設定を既定値にする',
        hintSpecNFft: 'FFT 長（サンプル）: 大きいほど周波数分解能が細かくなります',
        hintSpecOverlap: 'フレームの重なり: 大きいほど時間の刻みが細かくなります',
        hintSpecWindow: '各フレームにかける窓関数',
        hintSpecDisplay: '表示範囲。すぐに反映されます（空欄は自動）',
        hintSpecReset: '既定の設定に戻す',
        hintSpecApply: 'この STFT 設定でスペクトログラムと下のスペクトルを再計算',
        hintBrowserOpenFolder: 'フォルダを開き、表で選ぶ',
        hintBrowserAbout: '制限・未対応機能・音声の扱いを表示',
        pairReferenceHint: '伝達関数の参照にする',
        pairReferenceClearHint: '伝達関数の参照中（押すと解除）',
        pairReferenceBadge: '参照中',
        pairReferenceSet: '参照にする',
        pairAverages: '{n}平均',
        pairStep: 'Δf {step}',
        pairStepHint: 'Δf は周波数の刻み幅です。これより鋭い共振では γ² が低めに出ます。… で FFT サイズを上げると細かくなります',
        btnExportPairPng: '伝達関数・コヒーレンスを PNG で',
        btnExportPairCsv: '伝達関数・コヒーレンスを CSV で',
        pairExportNone: 'まだ書き出せません。伝達関数の図が描かれていません。',
        pairExportFailed: '伝達関数の図を書き出せませんでした。もう一度書き出してください。',
        pairFewAveragesHint: '平均回数が少なく γ² が高めに出ます。範囲を広げるかオーバーラップを上げてください',
        pairResampledHint: '参照のサンプリング周波数にリサンプル済み',
        pairNoOverlapHint: '範囲内に参照との重なりがありません',
        pairTooShortHint: '重なりが FFT 1 フレームより短い',
        pairOtherUnitHint: '校正の単位が異なるため、このゲイン軸には描画しません',
        pairPhaseLabel: '位相 [°]',
        pairSectionTitle: '参照に対する伝達関数とコヒーレンス',
        pairFigureName: '伝達関数とコヒーレンス',
        pairWaiting: '計算中…',
        pairNoResponses: '参照と比べる別のチャンネルを表示してください',
        pairFailed: 'ペアスペクトルの計算に失敗しました: {error}',
        hintPairDivider: 'ドラッグで分割位置を変更',
        hintOctaveDisabledByPair: '参照の設定中はオクターブバンドを使えません',
        hintPairPlot: 'ループ範囲で平均。ループがなければ重なり全体で平均',
        pyTooltipSelect: 'クリックして Python 環境を選択',
        pyTooltipMissingDeps: 'Python パッケージが不足しているか互換性がありません。クリックして環境を選択するかインストールします。',
        pyTooltipMissingInterpreter: 'Python インタープリターが見つかりません。クリックして別の環境を選択します。',
        pyTooltipNoInterpreterRuns: 'Python インタープリターを起動できませんでした。クリックして環境を選択します。',
        pyTooltipTooOld: 'Python {minimum} 以降が必要です。クリックして環境を選択します。',
        pyTooltipPipUnavailable: 'この環境では pip を使えません。クリックして別の環境を選択します。',
        pyTooltipCheckFailed: 'Python 環境の確認に失敗しました。クリックして別の環境を選択します。',
        pyTooltipImporting: 'Python の解析モジュールをバックグラウンドで読み込んでいます。',
        pyTooltipBackendFailed: 'Python バックエンドを起動できませんでした: {message}',
        analysisPythonNotReady: 'Python 環境の準備ができていないため解析できません。ステータスバーの Python からパッケージをインストールするか、別の環境を選択してください。',
        pyTooltipBackendStopped: 'Python バックエンドが停止しました: {message}。次の要求で再起動します。',
        pyStatusImporting: 'Python: モジュール読み込み中',
        pyPickInstall: 'パッケージをインストール...',
        pyPickPlaceholder: 'WaveGaze Audio Analyzer で使う Python 環境を選択',
        pyPickFromPythonExtension: 'Python 拡張機能で選択中',
        pyPickFromVirtualEnv: '有効な仮想環境 (VIRTUAL_ENV)',
        pyPickWorkspaceVenv: 'このワークスペースの仮想環境',
        pyPickCurrent: '現在の設定',
        pyPickOther: 'その他',
        pyPickCreateVenv: '.venv を作成してパッケージをインストール',
        pyPickCreateVenvDetail: 'ワークスペースで python -m venv .venv を実行し、必要なパッケージをインストールします',
        pyPickBrowse: '参照...',
        pyPickBrowseOpenLabel: 'Python 環境を選択',
        pyInterpreterNotFound: 'Python インタープリターが見つかりません: {command}。環境を選択するか、Python 不要のブラウザー版で試せます。',
        pyNoInterpreterRuns: 'Python インタープリターを起動できませんでした。試したもの: {tried}。audioWandasAnalyzer.pythonCommand に Python 環境フォルダかインタープリターを設定するか（「環境を選択」で設定できます）、Python 不要のブラウザー版で試せます。',
        pyNoPython: 'Python が見つかりません。python.org から Python {recommended} 以降（64 ビット版）を入れ、VS Code を起動し直してから、録音をもう一度開いてください。ブラウザー版なら Python は要りません。試したもの: {tried}。',
        pyNoPythonInFolder: 'このフォルダに Python はありません: {path}。仮想環境のフォルダ（.venv など）か、Python を入れたフォルダを選んでください。いままでの環境は、選ばれたままです。',
        pyTooOld: 'WaveGaze Audio Analyzer には Python {minimum} 以降が必要です。試したもの: {tried}。audioWandasAnalyzer.pythonCommand に Python 環境フォルダかインタープリターを設定するか（「環境を選択」で設定できます）、Python 不要のブラウザー版で試せます。',
        pyCandidateNotFound: '見つかりません',
        pyCandidateFailed: '起動できません: {detail}',
        pyPipUnavailable: '{command} では pip を使えません。別の環境を選択するか、環境を作ってください。',
        pyCheckFailed: '{command} の Python パッケージを確認できませんでした。詳細はログを参照してください。',
        pyMissingPackages: 'WaveGaze Audio Analyzer には {command} に互換性のある Python パッケージが必要です: {packages}',
        pyReplacesPackages: '{command} には {installed} が入っていて、WaveGaze Audio Analyzer が使える版より新しいものです。必要なのは {packages} です。ここにインストールすると古い版に置き換わります。別の環境を使えば、今の版はそのまま残ります。',
        pyExternallyManaged: '{command} は OS が管理している環境 (PEP 668) のため、パッケージをインストールできません。環境を作るか、別の環境を選択してください。',
        pyBtnInstall: 'インストール',
        pyBtnCreateShared: '環境を作る（約 570 MB）',
        pyBtnUseShared: 'WaveGaze の環境を使う',
        pySharedName: 'WaveGaze の環境',
        pyPickSharedDescription: 'どのフォルダでも使います',
        pyPickCreateSharedDetail: '拡張機能の保存場所に 1 回だけ作り、どのフォルダでも使います',
        pySharedBusy: 'Python の環境は、いま作成中です（別のウィンドウのこともあります）。できあがると、ここでも使います。',
        pySharedInstalling: 'WaveGaze の環境に、いまパッケージをインストール中です（別のウィンドウのこともあります）。終わってから、もう一度試してください。',
        pyVenvMoved: 'この Python は {path} とは別の場所に環境を作りました（Microsoft Store の Python で起こります）。python.org の Python を入れるか、「環境を選択」で、開いているフォルダに .venv を作ってください。',
        pyBtnSelect: '環境を選択',
        pyBtnShowLog: 'ログを表示',
        pyBtnOpenBrowser: 'ブラウザー版で試す',
        pyBtnGetPython: 'Python を入手',
        pyBtnRetry: 'もう一度',
        pyInstallProgress: '{command} に Python パッケージをインストールしています',
        pyCreateVenvProgress: '{path} を作成しています',
        pyInstallSucceeded: 'Python パッケージをインストールしました。',
        pyInstallFailed: 'Python パッケージのインストールに失敗しました。詳細はログを参照してください。',
        pyNoNetwork: 'Python パッケージをダウンロードできませんでした。配布元 (pypi.org) につながりません。ネットワークの接続と、プロキシがあればその設定を確かめて、もう一度試してください。',
        pyDiskFull: 'ディスクの空きが足りず、Python パッケージをインストールできませんでした。インストールの間は、約 1 GB の空きが要ります。',
        pyNotForThisPython: 'この Python 用に配られていないパッケージがあります。Python が新しすぎるか、32 ビット版の可能性があります。別の Python（64 ビット版で、1 つ前の版など）を入れて選んでください。詳細はログを参照してください。',
        pyNotStored: '環境はできましたが（{path}）、VS Code が設定を保存できず、選択されていません: {error}',
        pyInstallTimedOut: 'Python パッケージのインストールが {minutes} 分を超えたため中止しました。',
        pyInstallCancelled: 'Python パッケージのインストールを取り消しました。',
        pyVenvFailed: '{path} を作成できませんでした。詳細はログを参照してください。',
        pyVenvNoEnsurepip: 'venv モジュールを使えないため {path} を作成できませんでした (Debian や Ubuntu では python3-venv をインストールしてください)。',
        pySavedToUserSettings: 'このワークスペースは制限モードのため、{command} をユーザー設定に保存しました。',
        pyUntrustedWorkspacePath: '{command} はこのワークスペース内のパスです。制限モードでは信頼されていないワークスペースのプログラムを起動しません。ワークスペースを信頼するか、インタープリターをフルパスで選択してください。',
        pyTooltipUntrustedWorkspacePath: '制限モード: インタープリターのパスがこのワークスペース内を指しています。クリックして別の環境を選択します。',
        welcomeDropLabel: 'ここに音声ファイルやフォルダをドロップ',
        welcomeDropDescription: 'クリックしてファイルまたはフォルダを選択',
        welcomeDropCommand: 'ファイルまたはフォルダを解析',
        welcomeSamplesLabel: 'サンプルを開く',
        welcomeSamplesDescription: 'すべての画面を試せる合成音',
        samplesPickFolder: 'ここにサンプルを書く',
        samplesWriting: 'サンプルを書いています…',
        samplesPickSet: 'どのサンプルにしますか。見たい例を選んでください',
        samplesMenu: 'サンプル',
        addMenu: '＋ 追加',
        hintAddMenu: '録音、別のフォルダ、録音の数値の CSV、サンプルを読み込む',
        hintExportMenu: 'この並べ方の図と音、録音の表をファイルに書き出す',
        keptMenu: '比べ方',
        hintKeptMenu: '比べる録音、区間、帯、手順を名前で残し、ひと押しで戻す',
        keptNone: '残した比べ方はまだありません',
        keptKeepNow: '今の比べ方を残す名前',
        keptNothing: '録音を比べると、ここに残せます',
        keptKeep: '残す',
        hintKeptKeep: '比べる録音、基準、区間、帯、手順を、この名前でこのフォルダに残す',
        keptNameFirst: '先に名前を入れてください',
        keptKept: '「{name}」として残しました',
        keptBack: '「{name}」に戻しました（Ctrl+Z で取り消し）',
        keptRefused: '「{name}」には戻せません。何も変えていません。{why}',
        keptGone: '今の一覧にありません: {names}。',
        keptExcluded: '今は除外しています: {names}。',
        keptFewer: '今は入っていない録音: {names}。',
        keptMore: '増えた録音: {n} 本。',
        keptOf: '{compared} と基準 {base}',
        keptProposed: '{compared} と {base}',
        keptAnd: '、',
        keptOthers: ' ほか {n}',
        keptBand: '帯 {band}',
        keptWithout: '{band} を除く',
        keptUndo: '「{name}」に戻す前へ',
        hintKeptUndo: '前に比べていた録音、区間、帯、手順に戻す',
        keptRename: '名前を変える',
        keptRenameField: '「{name}」の名前を変える',
        keptRenameSave: '保存',
        keptRemove: 'この一覧から削除する。録音は消えない',
        keptRemoveOf: '「{name}」を削除',
        keptRemoved: '「{name}」を削除しました',
        keptPutBack: '削除した「{name}」を戻す',
        exportOfTracks: '並べている録音',
        exportOfCompare: 'この比較',
        exportOfTable: '録音の表',
        samplesWritten: 'サンプルを {path} に書きました。{next}',
        ownDataGuide: '自分のデータで同じことをするための揃え方',
        ownDataGuideUrl: 'https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.ja.md',
        analysisProgressTitle: 'wandas で {files} を解析しています',
        calibrationNoPanel: '校正を設定する前に音声解析パネルを開いてください。',
        calibrationNoChannels: 'アクティブな解析パネルに校正できる音声チャンネルがありません。',
        calibrationPickTrack: '校正するトラックを選択',
        calibrationChannelFallback: 'チャンネル {n}',
    },
};

/**
 * VS Code の言語 (例: 'ja', 'en-US') から SupportedLocale を選ぶ。
 * 'ja' で始まる場合のみ日本語、それ以外は英語フォールバック。
 */
export function pickLocale(language: string | undefined): SupportedLocale {
    if (typeof language !== 'string') { return 'en'; }
    return language.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

/** Labels for the shared axis range popover (comparison spectrum and recipe charts). */
export function rangePopoverStrings(strings: UiStrings) {
    return {
        title: strings.specRangeTitle,
        min: strings.specRangeMin,
        max: strings.specRangeMax,
        apply: strings.stepApply,
        auto: strings.specRangeAuto,
        close: strings.specRangeClose,
        invalid: strings.specRangeErrorMinMax,
        scaleTitle: strings.rangeScaleTitle,
        scaleShared: strings.rangeScaleShared,
        scaleLog: strings.rangeScaleLog,
        scaleLinear: strings.rangeScaleLinear,
        outside: strings.specRangeErrorOutside,
        axisX: strings.rangeAxisX,
        axisY: strings.rangeAxisY,
        axisColor: strings.rangeAxisColor,
    };
}

/** Replaces each `{name}` placeholder in `template` with `values[name]`; unknown placeholders stay as is. */
export function fillTemplate(template: string, values: Record<string, string | number>): string {
    return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}

export function fileCountLabel(strings: UiStrings, count: number): string {
    return fillTemplate(count === 1 ? strings.fileCountOne : strings.fileCountMany, { count });
}

/** What of an opened folder could not be read and so is not listed: the first three by name, and how many more. */
export function leftOutText(strings: UiStrings, folder: string, unreadable: readonly string[]): string {
    const more = unreadable.length > 3 ? ` (+${unreadable.length - 3})` : '';
    return fillTemplate(strings.directoryListingLeftOut, { path: folder, names: unreadable.slice(0, 3).join(', ') + more });
}

export function getStrings(language: string | undefined): UiStrings {
    return STRINGS[pickLocale(language)];
}

/** テストや拡張ホスト側で必要なときのために辞書全体を露出する。 */
export function getAllStrings(): Record<SupportedLocale, UiStrings> {
    return STRINGS;
}
