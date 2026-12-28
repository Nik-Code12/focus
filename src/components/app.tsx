import { useEffect, useState } from "react";
import { actions } from "@/lib/actions";
import type { Settings } from "@/lib/model";
import { AskProvider } from "./ask";
import { EveningView } from "./evening";
import { FocusProvider, useFocus, type View } from "./focus-state";
import { useLight } from "./light";
import { PlanView } from "./planner";
import { PointsView } from "./points";
import { SettingsSheet } from "./settings";
import { SetupView } from "./setup";
import { StarsView } from "./stars";
import { TodayView } from "./today";

const TABS: [View, string][] = [
  ["today", "Today"],
  ["stars", "Stars"],
  ["points", "Points"],
  ["evening", "Evening"],
];
const LIGHTS: [Settings["light"], string][] = [
  ["auto", "Follows the clock"],
  ["morning", "Morning"],
  ["evening", "Evening"],
  ["night", "Night"],
];
const TOAST_MS = 7000;

function Header() {
  const { data, view, setView, apply, eveningDue, eveningDone } = useFocus();
  const [settings, setSettings] = useState(false);
  const shown = view === "plan" ? "today" : view;
  return (
    <header>
      <div className="logo">
        <i />
        Focus
      </div>
      <nav aria-label="Pages">
        {TABS.map(([name, label]) => (
          <button
            key={name}
            aria-current={shown === name ? "page" : undefined}
            onClick={() => setView(name)}
          >
            {label}
            {name === "evening" && eveningDue && !eveningDone && <i className="due" />}
          </button>
        ))}
      </nav>
      <div className="lights" role="group" aria-label="Light and settings">
        {LIGHTS.map(([light, label]) => (
          <button
            key={light}
            className={`sw-${light}`}
            aria-pressed={data.settings.light === light}
            aria-label={label}
            title={label}
            onClick={() => apply((d) => actions.setSettings(d, { light }))}
          >
            <span>{label}</span>
            <i />
          </button>
        ))}
        <button aria-label="Settings" title="Settings" onClick={() => setSettings(true)}>
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
            <path
              d="M3 6h7M15 6h2M3 14h2M10 14h7"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <circle cx="12.5" cy="6" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="7.5" cy="14" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
      </div>
      {settings && <SettingsSheet onClose={() => setSettings(false)} />}
    </header>
  );
}

function ToastLine() {
  const { toast, setToast } = useFocus();
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast, setToast]);
  return (
    <div id="say" className={toast ? "on" : ""} role="status">
      {toast && <span>{toast.message}</span>}
      {toast?.undo && <button onClick={toast.undo}>Undo</button>}
    </div>
  );
}

function Shell() {
  const { loaded, view, problem, retry, toggle, toast } = useFocus();
  useLight();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement;
      if (document.querySelector("dialog[open]") || at.closest?.("input,textarea,select")) return;
      if (e.code === "Space" && !e.repeat && view === "today" && !at.closest?.("button")) {
        e.preventDefault();
        toggle();
      }
      if (e.key === "z" && (e.ctrlKey || e.metaKey) && toast?.undo) {
        e.preventDefault();
        toast.undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, toggle, toast]);
  if (!loaded) return <div className="app" aria-busy="true" />;
  return (
    <div className="app">
      <Header />
      {problem && (
        <p className="problem" role="alert">
          {problem} Your changes are kept in this window.
          <button className="link" onClick={retry}>
            Try again
          </button>
        </p>
      )}
      {view === "today" && <TodayView />}
      {view === "stars" && <StarsView />}
      {view === "points" && <PointsView />}
      {view === "evening" && <EveningView />}
      {view === "plan" && <PlanView />}
      {view === "setup" && <SetupView />}
      <ToastLine />
    </div>
  );
}

export function FocusApp() {
  return (
    <AskProvider>
      <FocusProvider>
        <Shell />
      </FocusProvider>
    </AskProvider>
  );
}
