/**
 * How the step bar's ＋ menu lists wandas' operations: by what they do (filters, preparation, change over
 * time, frequency, the rest, then what only renames or picks), each with a name and a one-line hint in the UI's language.
 */
import { operationName } from './recipeCatalog';

export type OperationGroup = 'filter' | 'prepare' | 'time' | 'frequency' | 'other' | 'arrange';

export const OPERATION_GROUPS: readonly OperationGroup[] = ['filter', 'prepare', 'time', 'frequency', 'other', 'arrange'];

const GROUP_OF: Readonly<Record<string, OperationGroup>> = {
    highpass_filter: 'filter', lowpass_filter: 'filter', bandpass_filter: 'filter', bandstop_filter: 'filter', a_weighting: 'filter', hpss_harmonic: 'filter', hpss_percussive: 'filter',
    normalize: 'prepare', remove_dc: 'prepare', trim: 'prepare', time_slice: 'prepare', fix_length: 'prepare', fade: 'prepare', resampling: 'prepare',
    with_calibration: 'prepare', channel_difference: 'prepare', abs: 'prepare', power: 'prepare', sum: 'prepare', mean: 'prepare', integrate: 'prepare', envelope: 'prepare',
    trigger: 'time', segment: 'time', average: 'time', cross_correlation: 'time', rms_trend: 'time', sound_level: 'time', loudness_zwtv: 'time', roughness_dw: 'time', roughness_dw_spec: 'time', sharpness_din: 'time',
    fft: 'frequency', welch: 'frequency', noct_spectrum: 'frequency', stft: 'frequency', cepstrum: 'frequency', coherence: 'frequency', csd: 'frequency',
    transfer_function: 'frequency', ifft: 'frequency', noct_synthesis: 'frequency', lifter: 'frequency', to_spectral_envelope: 'frequency',
    absolute: 'frequency', get_frame_at: 'frequency', at_time: 'frequency', to_channel_frame: 'frequency',
    // (These change no sound and measure none.)
    get_channel: 'arrange', remove_channel: 'arrange', rename_channels: 'arrange', select_pair: 'arrange', index: 'arrange', astype: 'arrange', with_source_time_offset: 'arrange',
    drop: 'arrange', select: 'arrange',
};

export function operationGroup(id: string): OperationGroup {
    if (id.startsWith('wandas.operator.')) return 'other';
    return GROUP_OF[operationName(id)] ?? 'other';
}

const HINTS: Readonly<Record<'en' | 'ja', Readonly<Record<string, string>>>> = {
    en: {
        highpass_filter: 'remove what is below a frequency', lowpass_filter: 'remove what is above a frequency', bandpass_filter: 'keep one band', bandstop_filter: 'remove one band',
        a_weighting: 'weight by the ear\'s sensitivity', hpss_harmonic: 'keep the tonal part', hpss_percussive: 'keep the impulsive part',
        normalize: 'scale the peak to 1', remove_dc: 'subtract the mean', trim: 'keep a time range', time_slice: 'keep a time range',
        fix_length: 'pad or cut to a length', fade: 'smooth both ends', resampling: 'change the sampling rate', get_channel: 'keep one channel',
        remove_channel: 'drop a channel', rename_channels: 'rename the channels', with_calibration: 'set the calibration', with_source_time_offset: 'shift the time origin',
        channel_difference: 'subtract one channel from the others', abs: 'absolute value', power: 'raise to a power', sum: 'sum the channels', mean: 'average the channels',
        astype: 'change the number type', index: 'select by index', select_pair: 'keep one channel pair',
        trigger: 'cut out each event where a channel crosses a level', average: 'mean of the events',
        envelope: 'how the size of the vibration rises and falls', integrate: 'acceleration to velocity, velocity to displacement', segment: 'a part of one length at each time given',
        cross_correlation: 'how alike two channels are at each time shift', at_time: 'the spectrum at a time in seconds', drop: 'leave some events out', select: 'keep some events only',
        add: 'add a number', subtract: 'subtract a number', multiply: 'multiply by a number', divide: 'divide by a number',
        reverse_add: 'a number plus the values', reverse_subtract: 'a number minus the values', reverse_multiply: 'a number times the values', reverse_divide: 'a number divided by the values',
        reverse_power: 'a number raised to the values', ufunc: 'a function of NumPy on every value',
        rms_trend: 'the RMS of each short stretch', sound_level: 'Fast or Slow, weighted Z, A or C; a level with dB on', loudness_zwtv: 'loudness over time (Zwicker)', roughness_dw: 'roughness over time',
        roughness_dw_spec: 'roughness per critical band', sharpness_din: 'sharpness over time (DIN)',
        fft: 'spectrum of the whole signal', welch: 'averaged spectrum', noct_spectrum: '1/1 or 1/3 octave bands', stft: 'spectrum over time',
        cepstrum: 'real cepstrum', coherence: 'coherence between channels', csd: 'cross-spectral density', transfer_function: 'transfer function between channels',
        ifft: 'back to a time signal', noct_synthesis: 'octave bands from a spectrum', lifter: 'keep low or high quefrencies',
        to_spectral_envelope: 'smooth spectral envelope', absolute: 'magnitude', get_frame_at: 'the spectrum at one time', to_channel_frame: 'back to a time signal (inverse STFT)',
    },
    ja: {
        highpass_filter: '低い音を消す', lowpass_filter: '高い音を消す', bandpass_filter: '帯域だけ残す', bandstop_filter: '帯域だけ消す', a_weighting: '耳の感度で重み付け',
        hpss_harmonic: '音の調波成分だけ残す', hpss_percussive: '打撃的な成分だけ残す',
        normalize: '最大値を 1 に', remove_dc: '平均値を引く', trim: '時間範囲を残す', time_slice: '時間範囲を残す', fix_length: '長さをそろえる',
        fade: '両端をなめらかに', resampling: 'サンプリング周波数を変える', get_channel: '1 チャンネルだけ残す', remove_channel: 'チャンネルを外す',
        rename_channels: 'チャンネル名を変える', with_calibration: '校正値を設定', with_source_time_offset: '時刻の起点をずらす',
        channel_difference: 'チャンネルどうしの差', abs: '絶対値', power: 'べき乗', sum: 'チャンネルの和', mean: 'チャンネルの平均', astype: '数値の型を変える',
        index: '番号で選ぶ', select_pair: 'チャンネルの組を 1 つ残す',
        trigger: 'レベルを超えたところをイベントごとに切り出す', average: 'イベントの平均',
        envelope: '振れの大きさの移り変わり', integrate: '加速度を速度に、速度を変位に', segment: '指定した時刻ごとに、同じ長さを切り出す', cross_correlation: '2 チャンネルの、時間のずれごとの似かた',
        at_time: '秒で指定した時刻のスペクトル', drop: '一部のイベントを除く', select: '一部のイベントだけ残す',
        add: '数を足す', subtract: '数を引く', multiply: '数を掛ける', divide: '数で割る', reverse_add: '数に値を足す', reverse_subtract: '数から値を引く',
        reverse_multiply: '数に値を掛ける', reverse_divide: '数を値で割る', reverse_power: '数を値でべき乗する', ufunc: 'NumPy の関数を全部の値に使う',
        rms_trend: '短い区間ごとの実効値', sound_level: 'Fast か Slow、重み Z・A・C。dB をオンにするとレベル', loudness_zwtv: 'ラウドネスの時間変化（Zwicker）', roughness_dw: 'ラフネスの時間変化',
        roughness_dw_spec: '臨界帯域ごとのラフネス', sharpness_din: 'シャープネスの時間変化（DIN）',
        fft: '全体の周波数成分', welch: '区間平均したスペクトル', noct_spectrum: '1/1・1/3 オクターブ帯域', stft: '成分の時間変化', cepstrum: '実ケプストラム',
        coherence: 'チャンネル間のコヒーレンス', csd: 'クロススペクトル', transfer_function: 'チャンネル間の伝達関数', ifft: '時間信号に戻す',
        noct_synthesis: 'スペクトルからオクターブ帯域', lifter: '低い／高いケフレンシーを残す', to_spectral_envelope: 'スペクトル包絡',
        absolute: '振幅', get_frame_at: 'ある時刻のスペクトル', to_channel_frame: '時間信号に戻す（逆 STFT）',
    },
};

/** One line on what the operation does; empty for one without a hint. */
export function operationHint(id: string, locale: string): string {
    return HINTS[locale === 'ja' ? 'ja' : 'en'][operationName(id)] ?? '';
}

/**
 * What the operation is called on screen, for those the strings have no short name for (stepLabels.ts stepShortName): wandas' own
 * name stands small beside it, for recipes and code. A test goes through every operation of the catalog (stepMenu.test.ts).
 */
const NAMES: Readonly<Record<'en' | 'ja', Readonly<Record<string, string>>>> = {
    en: {
        normalize: 'Scale to peak', remove_dc: 'Remove DC offset', envelope: 'Envelope', integrate: 'Integrate', trim: 'Keep a time range',
        time_slice: 'Cut a time range', fix_length: 'Set the length', fade: 'Fade in and out', resampling: 'Change the sampling rate',
        with_calibration: 'Set the calibration', channel_difference: 'Difference from a channel', abs: 'Absolute value', power: 'Raise to a power',
        sum: 'Sum of the channels', mean: 'Mean of the channels', hpss_harmonic: 'Keep the tonal part', hpss_percussive: 'Keep the impulsive part',
        rms_trend: 'RMS over time', sound_level: 'Time-weighted RMS or level', segment: 'Cut at given times', average: 'Mean of the events',
        cross_correlation: 'Cross-correlation', fft: 'Spectrum (FFT)', noct_spectrum: 'Octave bands', stft: 'Spectrogram (STFT)', cepstrum: 'Cepstrum',
        coherence: 'Coherence', csd: 'Cross spectrum', transfer_function: 'Transfer function', ifft: 'Spectrum back to sound',
        noct_synthesis: 'Octave bands of a spectrum', lifter: 'Lifter (pick quefrencies)', to_spectral_envelope: 'Spectral envelope', absolute: 'Magnitude',
        get_frame_at: 'Spectrum at one frame', at_time: 'Spectrum at one time', to_channel_frame: 'Spectrogram back to sound', get_channel: 'Keep one channel',
        remove_channel: 'Drop a channel', rename_channels: 'Rename the channels', select_pair: 'Keep one channel pair', index: 'Pick by number',
        astype: 'Change the number type', with_source_time_offset: 'Shift the time origin', drop: 'Leave out events', select: 'Keep chosen events',
        ufunc: 'NumPy function', add: 'Add', subtract: 'Subtract', multiply: 'Multiply', divide: 'Divide', reverse_add: 'Add to a number',
        reverse_subtract: 'Subtract from a number', reverse_multiply: 'Multiply a number', reverse_divide: 'Divide a number by it',
        reverse_power: 'Raise a number to it',
    },
    ja: {
        normalize: '最大値をそろえる', remove_dc: '直流分を引く', envelope: '包絡線', integrate: '積分', trim: '時間範囲を残す', time_slice: '時間範囲を切り出す', fix_length: '長さをそろえる',
        fade: 'フェード', resampling: 'サンプリング周波数を変える', with_calibration: '校正値を設定', channel_difference: 'チャンネルの差', abs: '絶対値', power: 'べき乗', sum: 'チャンネルの和',
        mean: 'チャンネルの平均', hpss_harmonic: '調波成分', hpss_percussive: '打撃成分', rms_trend: '実効値の時間変化（RMS）', sound_level: '時間重み付きの実効値・レベル', segment: '指定時刻で切り出す',
        average: 'イベントの平均', cross_correlation: '相互相関', fft: 'スペクトル（FFT）', noct_spectrum: 'オクターブバンド', stft: 'スペクトログラム（STFT）', cepstrum: 'ケプストラム',
        coherence: 'コヒーレンス', csd: 'クロススペクトル', transfer_function: '伝達関数', ifft: 'スペクトルを音に戻す', noct_synthesis: 'スペクトルをオクターブバンドに', lifter: 'リフター',
        to_spectral_envelope: 'スペクトル包絡', absolute: '振幅', get_frame_at: '1 時点のスペクトル', at_time: '指定時刻のスペクトル', to_channel_frame: 'スペクトログラムを音に戻す',
        get_channel: '1 チャンネルを残す', remove_channel: 'チャンネルを外す', rename_channels: 'チャンネル名を変える', select_pair: 'チャンネルの組を残す', index: '番号で選ぶ', astype: '数値の型を変える',
        with_source_time_offset: '時刻の起点をずらす', drop: 'イベントを除く', select: 'イベントを選ぶ', ufunc: 'NumPy の関数', add: '足す', subtract: '引く', multiply: '掛ける', divide: '割る',
        reverse_add: '数に足す', reverse_subtract: '数から引く', reverse_multiply: '数に掛ける', reverse_divide: '数を割る', reverse_power: '数をべき乗する',
    },
};

/** The operation's name in the UI's language, by its wandas name; undefined where it has none here. */
export function operationTitle(name: string, locale: string): string | undefined {
    return NAMES[locale === 'ja' ? 'ja' : 'en'][name];
}
