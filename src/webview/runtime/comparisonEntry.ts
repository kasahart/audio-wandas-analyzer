import { readComparisonBootstrap } from './web/browserAdapter';
import { startComparisonRuntime } from './comparisonRuntime';

startComparisonRuntime(readComparisonBootstrap(window));
