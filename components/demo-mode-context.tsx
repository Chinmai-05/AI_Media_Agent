"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";

interface DemoModeContextShape {
  isDemoMode: boolean;
  isLoading: boolean;
  toggleDemoMode: () => void;
  switchToLive: () => Promise<void>;
  switchToDemo: () => Promise<void>;
}

export const DemoModeContext = createContext<DemoModeContextShape | null>(null);

export function DemoModeProvider({ children }: { children: React.ReactNode }) {
  const [isDemoMode, setIsDemoMode] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const fetchMode = async () => {
      try {
        const res = await fetch("/api/mode");
        if (res.ok) {
          const data = await res.json();
          setIsDemoMode(data.demoMode);
        }
      } catch {
        // keep default
      } finally {
        setIsLoading(false);
      }
    };
    fetchMode();
  }, []);

  const switchToLive = useCallback(async () => {
    try {
      const res = await fetch("/api/mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoMode: false }),
      });
      if (res.ok) {
        const data = await res.json();
        setIsDemoMode(data.demoMode);
      }
    } catch {
      // silently handle
    }
  }, []);

  const switchToDemo = useCallback(async () => {
    try {
      const res = await fetch("/api/mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoMode: true }),
      });
      if (res.ok) {
        const data = await res.json();
        setIsDemoMode(data.demoMode);
      }
    } catch {
      // silently handle
    }
  }, []);

  const toggleDemoMode = useCallback(() => {
    if (isDemoMode) {
      switchToLive();
    } else {
      switchToDemo();
    }
  }, [isDemoMode, switchToLive, switchToDemo]);

  return (
    <DemoModeContext.Provider value={{ isDemoMode, isLoading, toggleDemoMode, switchToLive, switchToDemo }}>
      {children}
    </DemoModeContext.Provider>
  );
}

export function useDemoMode(): DemoModeContextShape {
  const ctx = useContext(DemoModeContext);
  if (!ctx) {
    throw new Error("useDemoMode must be used within a DemoModeProvider");
  }
  return ctx;
}
