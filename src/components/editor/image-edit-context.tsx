"use client";

import { createContext, useContext } from "react";

/** Lets image node views (rendered inside the editor) upload crops for the current topic. */
export type ImageEditContextValue = {
  topicId: string;
  /** Permanently deletes the image (after confirming) and removes it from the note. */
  onDelete: (src: string) => void;
};

export const ImageEditContext = createContext<ImageEditContextValue | null>(null);
export const useImageEdit = () => useContext(ImageEditContext);
