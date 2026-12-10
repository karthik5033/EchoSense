"use client";

// The bridge picked in "Your data" (lab step 00), shared with the 3D twin so both describe the same structure.
import { createContext, useContext, useState } from "react";

export interface SelectedBridge { id: string; span: number; built: number; dataset: string }

const Ctx = createContext<{ bridge: SelectedBridge | null; setBridge: (b: SelectedBridge | null) => void }>({ bridge: null, setBridge: () => {} });

export function SelectedBridgeProvider({ children }: { children: React.ReactNode }) {
  const [bridge, setBridge] = useState<SelectedBridge | null>(null);
  return <Ctx.Provider value={{ bridge, setBridge }}>{children}</Ctx.Provider>;
}

export const useSelectedBridge = () => useContext(Ctx);
