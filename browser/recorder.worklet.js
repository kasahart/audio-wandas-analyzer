// The Web version's microphone capture (src/webview/runtime/web/browserCapture.ts): copies each input block, at most
// `processorOptions.maxChannels` channels (the browser version's file limit), and sends them to the page in
// batches. It runs on the audio thread, so a busy page never loses samples: the batches wait in the port until the
// page reads them.
const BATCH_FRAMES = 4096;

class RecorderProcessor extends AudioWorkletProcessor {
    constructor(options) {
        super();
        this.maxChannels = options?.processorOptions?.maxChannels ?? 2;
        this.parts = [];
        this.frames = 0;
        this.stopped = false;
        this.port.onmessage = event => {
            if (event.data !== 'stop') return;
            this.flush();
            this.stopped = true;
            this.port.postMessage({ done: true });
        };
    }

    flush() {
        if (!this.frames) return;
        const channels = this.parts[0].length;
        const out = Array.from({ length: channels }, () => new Float32Array(this.frames));
        let at = 0;
        for (const part of this.parts) {
            for (let c = 0; c < channels; c++) out[c].set(part[c] ?? part[0], at);
            at += part[0].length;
        }
        this.parts = [];
        this.frames = 0;
        this.port.postMessage({ channels: out }, out.map(channel => channel.buffer));
    }

    process(inputs) {
        if (this.stopped) return false;
        const input = inputs[0];
        // No input yet (the device is still opening): nothing to keep, and the clock does not run.
        if (input && input.length) {
            this.parts.push(input.slice(0, this.maxChannels).map(channel => channel.slice()));
            this.frames += input[0].length;
            if (this.frames >= BATCH_FRAMES) this.flush();
        }
        return true;
    }
}

registerProcessor('awa-recorder', RecorderProcessor);
