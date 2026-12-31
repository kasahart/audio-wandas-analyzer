/**
 * R13: every chart is drawn by the Figure (src/webview/figure/), which marks its canvas `data-figure`. Any other
 * canvas on screen fails every ui-smoke test (canvasAudit.ts), unless it is an axis the screen paints on a canvas of
 * its own (`data-plot-axis-canvas`) or one of these: layers of marks laid over a plot (a Tracks row's cursor and loop
 * lines, a spectrogram's in 比較解析), which are no plots of their own; and the layer the recordings are drawn on while they go from one arrangement to
 * another (runtime/arrange/arrangeTravel.ts): copies of pictures already drawn, there for the length of the motion, with no axis and no reading.
 */
export const PLOT_LAYERS: readonly string[] = ['.track-row-layer', '.picture-frame-layer', '.filter-curve-layer', 'canvas.arrange-travel'];
