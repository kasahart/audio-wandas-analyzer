/** The questions and notices calibrating needs, as each host shows them (VS Code's boxes, the page's own). */
export interface CalibrationDialogs {
    /** Runs `work` under a cancellable progress notification; `step` advances it by one recording of `total`. */
    progress<T>(title: string, total: number, work: (step: () => void, cancelled: () => boolean) => Promise<T>): Promise<T | undefined>;
    pick<T>(items: ReadonlyArray<{ icon?: string; label: string; description?: string; detail?: string; value: T }>, placeHolder: string): Promise<T | undefined>;
    input(options: { title: string; prompt: string; value: string; validate: (value: string) => string | undefined }): Promise<string | undefined>;
    /** A modal question with one action: true when it was pressed. */
    confirm(message: string, detail: string, action: string): Promise<boolean>;
    /** Says `message`; with `action`, resolves true when that button was pressed. */
    info(message: string, action?: string): Promise<boolean>;
}
