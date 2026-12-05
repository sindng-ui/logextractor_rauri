export type {
    PointAnalysisResult,
    SequenceItem,
    AliasEvent,
    SplitAnalysisResult,
    AggregateMetrics,
    PointMetrics,
} from './splitAnalysis/types';
export { getFormattedSig, extractSingleMetadata, isSignificant } from './splitAnalysis/metadataUtils';
export {
    extractAliasFromLine,
    matchAliasEvents,
    computeAliasIntervals,
    computeGlobalAliasRanges,
} from './splitAnalysis/aliasUtils';
export { alignSequences } from './splitAnalysis/sequenceAligner';
