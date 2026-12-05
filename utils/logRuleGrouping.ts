import { LogRule } from '../types';

export interface GroupedRootItem {
    group: string[];
    active: boolean;
    originalIdx: number;
    id?: string;
    alias?: string;
}

export interface GroupedRoot {
    root: string;
    isRootEnabled: boolean;
    items: GroupedRootItem[];
}

/**
 * Groups Happy Combo branches by their root tag (tags[0]) while supporting legacy includeGroups/disabledGroups.
 */
export function getGroupedRoots(config: LogRule | undefined): GroupedRoot[] {
    if (!config) return [];
    const groups = new Map<string, GroupedRootItem[]>();

    if (config.happyGroups) {
        config.happyGroups.forEach((hGroup, idx) => {
            const root = (hGroup.tags[0] || '').trim();
            if (!root) return;
            if (!groups.has(root)) groups.set(root, []);
            groups.get(root)!.push({
                group: hGroup.tags,
                active: hGroup.enabled,
                originalIdx: idx,
                id: hGroup.id,
                alias: hGroup.alias
            });
        });
    } else {
        // Legacy Fallback
        config.includeGroups.forEach((group, idx) => {
            const root = (group[0] || '').trim();
            if (!root) return;
            if (!groups.has(root)) groups.set(root, []);
            groups.get(root)!.push({ group, active: true, originalIdx: idx });
        });
        if (config.disabledGroups) {
            config.disabledGroups.forEach((group, idx) => {
                const root = (group[0] || '').trim();
                if (!root) return;
                if (!groups.has(root)) groups.set(root, []);
                groups.get(root)!.push({ group, active: false, originalIdx: idx });
            });
        }
    }

    return Array.from(groups.entries()).map(([root, items]) => {
        const isRootEnabled = items.some(i => i.active);
        return { root, isRootEnabled, items };
    });
}
