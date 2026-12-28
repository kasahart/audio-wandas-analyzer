import { runAnalysisBatch } from '../analysis/analysisCoordinator';
import type { ExportWavLoopResult } from '../protocol/backendProtocol';
import type { ExportReportOptionsMessage, ExportWavLoopMessage } from './audioTarget';

export type ReportFormat = 'markdown' | 'notebook';

/** Where a region lies in its recording (s). */
type Stretch = Pick<ExportWavLoopResult, 'startSeconds' | 'durationSeconds'>;

/** The longest file name Linux and macOS take, in bytes of UTF-8 (Windows: 255 characters, which is never fewer). */
const MAX_NAME_BYTES = 255;

/** `stem` + `ending`, the stem cut at a whole character where the two together are longer than a file name may be. */
function fittedName(stem: string, ending: string): string {
    const bytes = (text: string): number => new TextEncoder().encode(text).length;
    let room = MAX_NAME_BYTES - bytes(ending), kept = '';
    for (const character of stem) {
        room -= bytes(character);
        if (room < 0) break;
        kept += character;
    }
    return kept + ending;
}

/**
 * The file a region is written to: the recording's name and the region's times, and a number where that name is taken
 * already: by another file of this export (`used`; names differing only in case are one file on Windows and macOS) or,
 * where the host can tell, by one in the folder (`exists`). A long recording's name is cut to leave room for them.
 */
export async function wavLoopName(fileName: string, { startSeconds, durationSeconds }: Stretch, used: Set<string>, exists?: (name: string) => Promise<boolean>): Promise<string> {
    const leaf = (fileName.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f]/g, '_');
    const stem = leaf.replace(/\.[^.]+$/, '') || 'audio';
    const region = `_loop_${startSeconds.toFixed(3)}-${(startSeconds + durationSeconds).toFixed(3)}s`;
    let name = fittedName(stem, `${region}.wav`);
    for (let suffix = 2; used.has(name.toLowerCase()) || await exists?.(name); suffix++) name = fittedName(stem, `${region}_${suffix}.wav`);
    used.add(name.toLowerCase());
    return name;
}

export function reportArtifact(message: ExportReportOptionsMessage, format: ReportFormat): { name: string; content: string; type: string } {
    const stem = (message.defaultName.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f]/g, '_') || 'analysis';
    return format === 'markdown'
        ? { name: stem + '.md', content: message.markdownContent, type: 'text/markdown;charset=utf-8' }
        : { name: stem + '.ipynb', content: message.notebookContent, type: 'application/x-ipynb+json' };
}

export function wavExportCommands(message: ExportWavLoopMessage, filePaths = message.filePaths) {
    return filePaths.map(filePath => {
        const region = message.fileRegions?.find(region => region.filePath === filePath) ?? message;
        return { cmd: 'export-wav-loop' as const, filePath, startNorm: region.startNorm, endNorm: region.endNorm };
    });
}

export interface WavExportSource { filePath: string; fileName: string }
export interface WavExportSink {
    isCurrent: () => boolean;
    isSelected?(source: WavExportSource): boolean;
    prepare?(commands: ReturnType<typeof wavExportCommands>): Promise<void>;
    exportWavLoop(filePath: string, startNorm: number, endNorm: number): Promise<ExportWavLoopResult>;
    /** Whether the place written to holds a file of this name already; left out where nothing can be overwritten (a download). */
    exists?(name: string): Promise<boolean>;
    write(source: WavExportSource, name: string, result: ExportWavLoopResult): Promise<void>;
    failed?(source: WavExportSource, error: unknown): boolean;
}

export async function exportWavRegions(message: ExportWavLoopMessage, sources: WavExportSource[], sink: WavExportSink): Promise<void> {
    const commands = wavExportCommands(message, sources.map(source => source.filePath));
    await sink.prepare?.(commands);
    const usedNames = new Set<string>();
    const failed = sink.failed?.bind(sink);
    const planned = sources.map((source, index) => ({ source, command: commands[index] }));
    await runAnalysisBatch(planned, {
        isCurrent: sink.isCurrent,
        isSelected: item => !sink.isSelected || sink.isSelected(item.source),
        analyze: item => sink.exportWavLoop(item.command.filePath, item.command.startNorm, item.command.endNorm),
        commit: async (item, result) => { await sink.write(item.source, await wavLoopName(item.source.fileName, result, usedNames, sink.exists?.bind(sink)), result); },
        failed: failed ? (item, error) => failed(item.source, error) : undefined,
    });
}
