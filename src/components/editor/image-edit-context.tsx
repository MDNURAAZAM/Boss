"use client";

import { createContext, useContext } from "react";
import type { UploadedImage } from "@/lib/upload-client";

/** Lets image node views (rendered inside the editor) upload crops for the current topic. */
export type ImageEditContextValue = {
  topicId: string;
  onImageCreated: (img: UploadedImage) => void;
};

export const ImageEditContext = createContext<ImageEditContextValue | null>(null);
export const useImageEdit = () => useContext(ImageEditContext);
