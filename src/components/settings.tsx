import { useEffect, useState } from "react";
import { actions } from "@/lib/actions";
import { getFocusDesktop } from "@/lib/desktop-bridge";
import { Sheet } from "./ask";
import { useFocus } from "./focus-state";

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const { data, apply, setView } = useFocus();
  const { name, eveningTime, dayStartHour, sound } = data.settings;
  const desktop = getFocusDesktop();
  const [atLogin, setAtLogin] = useState<boolean | null>(null);
  useEffect(() => {
    void desktop?.getDesktopSettings?.().then((s) => setAtLogin(s.launchAtLogin));
  }, [desktop]);
  return (
    <Sheet label="Settings" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        <h2>Settings</h2>
        <label>
          What should Focus call you?
          <input
            maxLength={40}
            value={name}
            onChange={(e) => {
              const next = e.target.value;
              apply((d) => actions.setSettings(d, { name: next }));
            }}
          />
        </label>
        <div className="pair">
          <label>
            Evening session at
            <input
              type="time"
              value={eveningTime}
              onChange={(e) => {
                const next = e.target.value;
                if (next) apply((d) => actions.setSettings(d, { eveningTime: next }));
              }}
            />
          </label>
          <label>
            A new day starts at
            <select
              value={dayStartHour}
              onChange={(e) => {
                const next = Number(e.target.value);
                apply((d) => actions.setSettings(d, { dayStartHour: next }));
              }}
            >
              {[0, 1, 2, 3, 4, 5, 6].map((h) => (
                <option key={h} value={h}>{`0${h}:00`}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="picker">
          <button
            type="button"
            aria-pressed={sound}
            onClick={() => apply((d) => actions.setSettings(d, { sound: !sound }))}
          >
            <span>Sounds</span>
          </button>
          {atLogin !== null && (
            <button
              type="button"
              aria-pressed={atLogin}
              onClick={async () => {
                const next = await desktop?.setDesktopSettings?.({ launchAtLogin: !atLogin });
                if (next) setAtLogin(next.launchAtLogin);
              }}
            >
              <span>Start with Windows</span>
            </button>
          )}
        </div>
        <p className="lab">
          Space starts and pauses.
          {desktop && " Ctrl+Shift+Space notes an idea from anywhere, even when Focus is hidden."}
        </p>
        <div className="row">
          <button type="submit" className="main">
            Close
          </button>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              onClose();
              setView("setup");
            }}
          >
            Stars and routines
          </button>
          {desktop?.openDataFolder && (
            <button type="button" className="quiet" onClick={() => desktop.openDataFolder?.()}>
              Data and backups
            </button>
          )}
        </div>
      </form>
    </Sheet>
  );
}
