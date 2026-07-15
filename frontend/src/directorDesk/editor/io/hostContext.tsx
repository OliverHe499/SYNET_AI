import { createContext, useContext } from 'react';
import type { DirectorDeskCanvasCapture } from './hostBridge';

type DirectorDeskHostContextValue = {
  onCapturesSend?: (captures: DirectorDeskCanvasCapture[]) => void;
};

export const DirectorDeskHostContext = createContext<DirectorDeskHostContextValue>({});

export function useDirectorDeskHost() {
  return useContext(DirectorDeskHostContext);
}
