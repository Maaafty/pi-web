"use client";

import { useState, useCallback, useRef } from "react";

export function hasFilePayload(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes("Files")
    || dataTransfer.files.length > 0
    || Array.from(dataTransfer.items).some((item) => item.kind === "file");
}

export function hasImagePayload(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.items).some((item) => item.type.startsWith("image/"))
    || Array.from(dataTransfer.files).some((file) => file.type.startsWith("image/"));
}

export function useDragDrop(onDrop: (files: File[]) => void) {
  const [isDragOver, setIsDragOver] = useState(false);
  const counterRef = useRef(0);

  const handleDragEnter = useCallback((event: React.DragEvent) => {
    if (!hasFilePayload(event.dataTransfer)) return;
    // Cancel every file drag so dropping an unsupported file can never navigate
    // the browser away. The visual drop target remains image-only.
    event.preventDefault();
    if (!hasImagePayload(event.dataTransfer)) return;
    counterRef.current += 1;
    setIsDragOver(true);
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent) => {
    if (!hasFilePayload(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = hasImagePayload(event.dataTransfer) ? "copy" : "none";
  }, []);

  const handleDragLeave = useCallback(() => {
    if (counterRef.current === 0) return;
    counterRef.current -= 1;
    if (counterRef.current === 0) setIsDragOver(false);
  }, []);

  const handleDrop = useCallback((event: React.DragEvent) => {
    if (!hasFilePayload(event.dataTransfer)) return;
    event.preventDefault();
    counterRef.current = 0;
    setIsDragOver(false);
    onDrop(Array.from(event.dataTransfer.files));
  }, [onDrop]);

  return { isDragOver, handleDragEnter, handleDragOver, handleDragLeave, handleDrop };
}
