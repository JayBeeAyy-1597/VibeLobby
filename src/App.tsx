import { lazy, Suspense, useCallback, useState } from "react";
import LobbyScreen, {
  loadPreferences,
  savePreferences,
  savedSession,
  type Session,
} from "./components/LobbyScreen";

const Cockpit = lazy(() => import("./components/Cockpit"));

export default function App() {
  // Opening the app lands straight in the workspace when a project was saved.
  const [session, setSession] = useState<Session | null>(() => savedSession());
  const [room, setRoom] = useState("");

  const update = useCallback((patch: Partial<Session>) => {
    setSession((current) => {
      if (!current) return current;
      const next = { ...current, ...patch };
      const saved = loadPreferences();
      savePreferences({
        ...saved,
        name: next.name,
        agent: next.agent,
        preset: next.preset,
        profileId: next.profileId,
        custom: next.custom,
        root: next.root,
        endpoint: next.endpoint,
      });
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    setRoom("");
    setSession(null);
  }, []);

  if (!session)
    return (
      <LobbyScreen
        enter={(next) => {
          setRoom("");
          setSession(next);
        }}
      />
    );

  return (
    <Suspense fallback={<div className="p-5">Opening workspace…</div>}>
      <Cockpit
        session={session}
        room={room}
        setRoom={setRoom}
        update={update}
        reset={reset}
      />
    </Suspense>
  );
}
