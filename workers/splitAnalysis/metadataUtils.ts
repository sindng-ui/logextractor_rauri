import { LogMetadata, LogRule } from '../../types';
import { extractTimestamp } from '../../utils/logTime';
import { extractSourceMetadata } from '../../utils/perfAnalysis';

// 🐧⚡ Constant declarations for regex reuse
const RE_TID_1 = /\(P\s*\d+,\s*T\s*(\d+)\)/;
const RE_TID_2 = /\[\s*(\d+):/;
const RE_DIGITS = /\d+/g;
const RE_HEX = /0x[0-9a-fA-F]+/g;
const RE_ERROR_LVL = /error|fail|critical/i;
const RE_WARN_LVL = /warn|warning/i;

/**
 * 🐧⚡ Returns a unified signature format by combining filename, function name, and line number.
 */
export const getFormattedSig = (fileName?: string, functionName?: string, codeLineNum?: string | null, preview?: string): string => {
    const fn = (fileName || '').split(/[\\/]/).pop() || '';
    const func = functionName || '';

    // 🐧⚡ Message pattern extraction: Create static patterns by replacing variable parts (numbers, hex, etc.) with #
    let pattern = '';
    if (preview) {
        // 🐧⚡ If '>' exists, only the real body content after it is used for pattern extraction (excluding timestamps, etc.)
        const markerIdx = preview.indexOf('>');
        const realBody = markerIdx !== -1 ? preview.substring(markerIdx + 1) : preview;

        pattern = realBody
            .replace(RE_HEX, '0x#')
            .replace(RE_DIGITS, '#')
            .replace(/\s+/g, ' ') // 🐧⚡ Merge consecutive spaces into one (Whitespace Normalization)
            .substring(0, 40)
            .trim();
    }

    const patternStr = pattern ? `::[${pattern}]` : '';
    const emptyFallback = (fileName || functionName || pattern) ? '' : '(?)';

    return `${fn}::${func}${patternStr}${emptyFallback}`;
};

/**
 * 🐧⚡ Extracts metadata from a single log line. (Optimized version)
 */
export const extractSingleMetadata = (
    text: string,
    originalIdx: number,
    visualIdx: number,
    currentRule: LogRule | null
): LogMetadata => {
    const timestamp = extractTimestamp(text);

    // TID extraction (Maintained for display decoration)
    const tidMatch = text.match(RE_TID_1) || text.match(RE_TID_2);
    const tid = tidMatch ? tidMatch[1] : null;

    // Extraction of file/function/line names
    const { fileName, functionName, codeLineNum } = extractSourceMetadata(text);

    const isError = RE_ERROR_LVL.test(text);
    const isWarn = RE_WARN_LVL.test(text);

    // Happy Combo Alias matching
    let matchedAlias: string | null = null;
    if (currentRule?.happyGroups) {
        const caseSensitive = currentRule.happyCombosCaseSensitive ?? false;
        const lowerText = caseSensitive ? text : text.toLowerCase();

        for (const group of currentRule.happyGroups) {
            if (!group.enabled || !group.alias || !group.tags.length) continue;

            // Check if all tags are included (AND condition)
            const allMatched = group.tags.every((tag, idx) => {
                // 🐧⚡ Use pre-lowercased tags if available, otherwise convert on the fly (maintain compatibility)
                const searchTag = (group as any)._lowercasedTags?.[idx] || (caseSensitive ? tag : tag.toLowerCase());
                return lowerText.includes(searchTag);
            });

            if (allMatched) {
                matchedAlias = group.alias;
                break;
            }
        }
    }

    return {
        fileName: fileName || '',
        functionName: functionName || '',
        codeLineNum,
        timestamp,
        tid,
        lineNum: originalIdx + 1,
        visualIndex: visualIdx,
        isError,
        isWarn,
        preview: text.length > 150 ? text.substring(0, 150) : text,
        alias: matchedAlias
    };
};

/**
 * 🐧⚡ Checks if it is a 'Significant' log (including filename/function name).
 */
export const isSignificant = (item: { fileName?: string, functionName?: string, alias?: string | null }): boolean => {
    return !!(item.fileName || item.functionName || item.alias);
};
