import React, { useCallback } from 'react';
import { setStoredValue } from '../utils/db';

interface UseLogPanelResizeParams {
    rawContextHeight: number;
    setRawContextHeight: (height: number) => void;
    configPanelWidth: number;
    setConfigPanelWidth: (width: number) => void;
}

/**
 * Provides mouse drag resize handlers for the Raw Context drawer and Configuration panel.
 */
export function useLogPanelResize({
    rawContextHeight,
    setRawContextHeight,
    configPanelWidth,
    setConfigPanelWidth,
}: UseLogPanelResizeParams) {
    const handleRawContextResizeStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        const startY = e.clientY;
        const startHeight = rawContextHeight;
        const windowHeight = window.innerHeight - 64;
        const handleMouseMove = (moveEvent: MouseEvent) => {
            const deltaY = moveEvent.clientY - startY;
            const deltaPercent = (deltaY / windowHeight) * 100;
            const newHeight = Math.min(Math.max(startHeight + deltaPercent, 20), 80);
            setRawContextHeight(newHeight);
        };
        const handleMouseUp = () => {
            setStoredValue('rawContextHeight', rawContextHeight.toString());
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    }, [rawContextHeight, setRawContextHeight]);

    const handleConfigResizeStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        const startX = e.clientX;
        const startWidth = configPanelWidth;
        const handleMouseMove = (moveEvent: MouseEvent) => {
            const deltaX = moveEvent.clientX - startX;
            const maxAllowedWidth = Math.min(window.innerWidth - 100, 1200);
            const newWidth = Math.max(312, Math.min(maxAllowedWidth, startWidth + deltaX));
            setConfigPanelWidth(newWidth);
        };
        const handleMouseUp = () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    }, [configPanelWidth, setConfigPanelWidth]);

    return {
        handleRawContextResizeStart,
        handleConfigResizeStart,
    };
}
