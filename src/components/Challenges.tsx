import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, MessageCircleQuestion, Send, Swords, Undo2 } from "lucide-react";
import type { Challenge } from "../types/protocol";

function stamp(ms: number) {
  return new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function ChallengeCard({
  item,
  mine,
  online,
  onAskAgent,
  onAnswer,
  onResolve,
}: {
  item: Challenge;
  mine: boolean;
  online: boolean;
  onAskAgent: (item: Challenge) => void;
  onAnswer: (id: string, answer: string) => void;
  onResolve: (id: string, resolved: boolean) => void;
}) {
  const [answer, setAnswer] = useState(item.answer ?? "");
  useEffect(() => {
    setAnswer(item.answer ?? "");
  }, [item.answer]);
  const dirty = answer.trim() !== (item.answer ?? "").trim();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!online || item.resolved || !dirty || !answer.trim()) return;
    onAnswer(item.id, answer.trim());
  }

  return (
    <article className={"challenge" + (item.resolved ? " resolved" : "")}>
      <header>
        <span className="challenge-avatar" aria-hidden="true">
          {item.author.slice(0, 1).toUpperCase()}
        </span>
        <div>
          <strong>{item.author}</strong>
          <small>
            {stamp(item.createdAt)} · {item.resolved ? "resolved" : mine ? "your challenge" : "open challenge"}
          </small>
        </div>
        {item.resolved && (
          <span className="challenge-state">
            <CheckCircle2 /> Resolved
          </span>
        )}
      </header>
      <p className="challenge-text">{item.text}</p>
      <form className="challenge-answer" onSubmit={submit}>
        <input
          aria-label={`Answer to ${item.author}`}
          maxLength={4000}
          disabled={!online || item.resolved}
          placeholder={
            item.resolved
              ? "Resolved"
              : item.answer
                ? "Edit the answer…"
                : "Write the answer for the room…"
          }
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
        />
        <button
          type="submit"
          className="primary"
          title="Send answer"
          aria-label="Send answer"
          disabled={!online || item.resolved || !dirty || !answer.trim()}
        >
          <Send />
        </button>
      </form>
      <footer>
        {!mine && !item.resolved && (
          <button
            type="button"
            className="ask-agent"
            disabled={!online}
            title="Send this challenge to your AI agent. It answers in Agent Chat and can change the code."
            onClick={() => onAskAgent(item)}
          >
            <Swords />
            Ask my agent
          </button>
        )}
        <button
          type="button"
          className="plain resolve"
          disabled={!online}
          onClick={() => onResolve(item.id, !item.resolved)}
        >
          {item.resolved ? (
            <>
              <Undo2 /> Reopen
            </>
          ) : (
            <>
              <CheckCircle2 /> Resolve
            </>
          )}
        </button>
      </footer>
    </article>
  );
}

/**
 * Challenges: the teammate view of "why would I use this instead of X?".
 * Anyone can post a challenge, answer one, or send a teammate's challenge to
 * their own AI agent with one click.
 */
export default function Challenges({
  challenges,
  name,
  online,
  onAdd,
  onAnswer,
  onResolve,
  onAskAgent,
}: {
  challenges: Challenge[];
  name: string;
  online: boolean;
  onAdd: (text: string) => boolean;
  onAnswer: (id: string, answer: string) => void;
  onResolve: (id: string, resolved: boolean) => void;
  onAskAgent: (item: Challenge) => void;
}) {
  const [text, setText] = useState("");
  const sorted = [...challenges].sort(
    (a, b) => Number(!!a.resolved) - Number(!!b.resolved) || b.createdAt - a.createdAt,
  );
  const open = challenges.filter((c) => !c.resolved).length;

  function post(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    if (onAdd(value)) setText("");
  }

  return (
    <section className="stage challenges">
      <div className="bar room-bar">
        <Swords />
        <span>Challenges</span>
        <small className="room-sub">
          Ask hard questions. Your teammate can send yours straight to their AI agent.
        </small>
        {open > 0 && <span className="challenge-count">{open} open</span>}
      </div>
      <form className="challenge-new" onSubmit={post}>
        <MessageCircleQuestion />
        <input
          aria-label="New challenge"
          maxLength={2000}
          disabled={!online}
          placeholder="Challenge an idea or the code — e.g. why would I use this instead of Slack?"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          className="primary"
          title="Post challenge"
          disabled={!online || !text.trim()}
        >
          <Send />
          Post
        </button>
      </form>
      <div className="challenge-feed">
        {sorted.length === 0 ? (
          <div className="feed-empty">
            <p>
              {online
                ? "No challenges yet. Post what you are skeptical about. Your teammate can send it to their AI agent with one click."
                : "Waiting for the relay…"}
            </p>
          </div>
        ) : (
          sorted.map((item) => (
            <ChallengeCard
              key={item.id}
              item={item}
              mine={item.author === name}
              online={online}
              onAskAgent={onAskAgent}
              onAnswer={onAnswer}
              onResolve={onResolve}
            />
          ))
        )}
      </div>
    </section>
  );
}
