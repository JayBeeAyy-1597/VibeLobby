import { useEffect, useRef, useState } from "react";
import { Brain, Lightbulb, Plus } from "lucide-react";
import { readBus, writeBus } from "../lib/tauriApi";
import { appendIdea, ideaCounts } from "../lib/brain";

// Serialize disk writes even across a fast leave and rejoin.
let pending = Promise.resolve();

/** Write the brain through the same queue the panel uses (e.g. a saved challenge). */
export function writeBrainQueue(root: string, text: string) {
  const run = pending.then(() => writeBus(root, text));
  pending = run.catch(() => {});
  return run;
}

/**
 * Co-op Brain: shared ideas, notes and handoffs in `.agent-bus.md` inside the
 * repo. Works alone (saved locally, kept in git) and syncs live in a room.
 */
export default function AgentBusPanel({
  root,
  online,
  bus,
  update,
  acknowledged,
  revision,
  name,
}: {
  acknowledged: number;
  revision: number;
  root: string;
  online: boolean;
  bus: string;
  update: (text: string) => boolean;
  name: string;
}) {
  const [local, setLocal] = useState<string>();
  const [error, fail] = useState("");
  const [retry, reload] = useState(0);
  const [accepted, accept] = useState(false);
  const [draft, edit] = useState<string>();
  const [idea, writeIdea] = useState("");
  const sent = useRef(acknowledged);
  const queued = useRef<string>();
  const localTimer = useRef<ReturnType<typeof setTimeout>>();
  // Ignore disk echoes right after a local keystroke so typing never reverts.
  const editingUntil = useRef(0);

  useEffect(() => {
    let active = true;
    pending
      .then(() => readBus(root))
      .then((value) => {
        if (active) setLocal(value);
      })
      .catch((e) => active && fail(String(e)));
    return () => {
      active = false;
    };
  }, [root, retry, revision]);

  useEffect(() => {
    if (!online) sent.current = acknowledged;
    if (acknowledged >= sent.current) edit(undefined);
  }, [online, acknowledged]);

  const conflict = online && !accepted && !!local && local !== bus;
  const latest = useRef({ online, bus, local, draft, conflict });
  latest.current = { online, bus, local, draft, conflict };

  // Room updates from disk (an agent or editor wrote .agent-bus.md) share the
  // room when online, and refresh local edits made behind our back.
  useEffect(() => {
    if (!revision) return;
    let active = true;
    pending
      .then(() => readBus(root))
      .then((value) => {
        if (!active) return;
        const s = latest.current;
        if (!s.online) {
          if (Date.now() >= editingUntil.current && value !== s.local) setLocal(value);
          return;
        }
        if (s.local === undefined || s.draft !== undefined) return;
        if (s.conflict || value === s.local || value === s.bus || value === queued.current) return;
        if (update(value)) {
          sent.current++;
          edit(value);
          accept(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [revision, root, update, online]);

  // Roomy brain -> disk.
  useEffect(() => {
    if (!online || local === undefined || conflict) return;
    if (!accepted) accept(true);
    if (draft !== undefined || error || (queued.current ?? local) === bus) return;
    queued.current = bus;
    pending = pending
      .then(() => writeBus(root, bus))
      .then(() => setLocal(bus))
      .catch((e) => {
        queued.current = undefined;
        fail(String(e));
      });
  }, [online, local, conflict, accepted, bus, draft, error, root]);

  // First invite into a fresh room: carry your solo brain into the room.
  useEffect(() => {
    if (!online || !accepted || conflict || draft !== undefined) return;
    if (!bus.trim() && local?.trim()) send(local);
  }, [online, accepted, conflict, bus, local, draft]);

  useEffect(
    () => () => {
      if (localTimer.current) clearTimeout(localTimer.current);
    },
    [],
  );

  function send(text: string) {
    if (!update(text)) {
      fail("Could not send to the room. Check the relay connection.");
      return;
    }
    sent.current++;
    edit(text);
    accept(true);
  }

  function saveLocal(text: string) {
    editingUntil.current = Date.now() + 800;
    setLocal(text);
    fail("");
    if (localTimer.current) clearTimeout(localTimer.current);
    localTimer.current = setTimeout(() => {
      queued.current = text;
      pending = pending
        .then(() => writeBus(root, text))
        .catch((e) => {
          queued.current = undefined;
          fail(String(e));
        });
    }, 350);
  }

  function current() {
    return online ? (draft ?? bus) : (local ?? "");
  }

  function addIdea() {
    const next = appendIdea(current(), idea, name);
    if (next === current()) return;
    if (online) send(next);
    else saveLocal(next);
    writeIdea("");
  }

  const counts = ideaCounts(current());
  const status = error
    ? "Unsaved"
    : online
      ? conflict
        ? "Review"
        : local === bus && draft === undefined
          ? "Synced with room"
          : "Sharing…"
      : "Private · saved in repo";

  return (
    <section className="bus flex flex-col min-h-0">
      <div className="bar">
        <Brain />
        <span>Co-op Brain</span>
        <small className={"brain-state" + (online ? " on" : "")}>
          {online && <i className="dot" />}
          {status}
        </small>
      </div>
      <p
        className="bus-help"
        title="Ideas, decisions and handoffs live in .agent-bus.md inside your repo. Every agent is told to read it. Push to GitHub or keep the repo in a Google Drive folder to share the brain."
      >
        Ideas &amp; notes in <code>.agent-bus.md</code> · your agent reads it
        {counts.open + counts.done > 0 &&
          ` · ${counts.open} idea${counts.open === 1 ? "" : "s"}`}
      </p>
      {error && (
        <div className="p-2 overflow-auto">
          <p role="alert">{error}</p>
          <button
            type="button"
            onClick={() => {
              fail("");
              reload(retry + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}
      {conflict && (
        <div className="p-2 overflow-auto brain-conflict">
          <p>Your local brain differs. Choose which copy to share with the room.</p>
          <details>
            <summary>Local notes</summary>
            <pre className="whitespace-pre-wrap">{local}</pre>
          </details>
          <div className="row mt-2">
            <button type="button" onClick={() => send(local!)}>
              Share local
            </button>
            <button type="button" onClick={() => accept(true)}>
              Use room
            </button>
          </div>
        </div>
      )}
      <form
        className="brain-add"
        onSubmit={(e) => {
          e.preventDefault();
          addIdea();
        }}
      >
        <Lightbulb />
        <input
          aria-label="Add an idea to the Co-op Brain"
          maxLength={2000}
          placeholder="Drop an idea, press Enter…"
          value={idea}
          onChange={(e) => writeIdea(e.target.value)}
        />
        <button
          type="submit"
          className="plain"
          title="Add idea"
          aria-label="Add idea"
          disabled={!idea.trim()}
        >
          <Plus />
        </button>
      </form>
      <textarea
        className="mono flex-1"
        aria-label="Co-op Brain notes"
        maxLength={65536}
        disabled={online && (conflict || local === undefined)}
        placeholder={
          "Ideas, decisions, file ownership…\n\n- [ ] Try a local voice model\n- [ ] Ship the invite flow"
        }
        value={online ? (draft ?? bus) : (local ?? "")}
        onChange={(e) => (online ? send(e.target.value) : saveLocal(e.target.value))}
      />
    </section>
  );
}
