import {
  clientMessage, emptyRoom, MAX_FRAME_BYTES, roomCode,
  type Challenge, type ClientMessage, type Player, type SharedState, type ServerMessage,
} from "../../src/types/protocol.ts";

export function route(url: string) {
  let path: string;
  try { path = new URL(url, "http://localhost").pathname; }
  catch { return undefined; }
  const match = /^\/ws\/([^/]+)$/.exec(path);
  return roomCode.safeParse(match?.[1]).data;
}

type Peer = {
  send(text: string): void;
  close(code: number, reason: string): void;
  serializeAttachment?(player: Player | null): void;
};

export class Room {
  private players = new Map<Peer, Player>();
  private state: SharedState;
  private save: (state: SharedState) => void;

  constructor(saved?: SharedState, save: (state: SharedState) => void = () => {}) {
    const base = emptyRoom();
    const { bus, timer, chaos, challenges } = base;
    // Older persisted rooms have no challenges list yet.
    this.state = saved
      ? { ...base, ...saved, challenges: Array.isArray(saved.challenges) ? saved.challenges : [] }
      : { bus, timer, chaos, challenges };
    this.save = save;
  }

  restore(peer: Peer, player: Player | null) {
    if (player) this.players.set(peer, player);
  }

  private send(peer: Peer, data: string) {
    try { peer.send(data); }
    catch { peer.close(1011, "Send failed"); }
  }

  private broadcast(message: ServerMessage, except?: Peer) {
    const data = JSON.stringify(message);
    for (const peer of this.players.keys()) {
      if (peer !== except) this.send(peer, data);
    }
  }

  disconnect(peer: Peer) {
    const player = this.players.get(peer);
    if (!player) return;
    this.players.delete(peer);
    this.broadcast({ type: "leave", playerId: player.id, timestamp: Date.now() });
  }

  receive(peer: Peer, raw: string | ArrayBuffer) {
    if (typeof raw !== "string") return peer.close(1003, "Expected JSON text");
    if (new TextEncoder().encode(raw).length > MAX_FRAME_BYTES) return peer.close(1009, "Frame too large");
    let value: unknown;
    try { value = JSON.parse(raw); }
    catch { return peer.close(1007, "Invalid JSON"); }
    const msg = clientMessage.safeParse(value).data;
    if (!msg) return peer.close(1008, "Invalid room message");
    const player = this.players.get(peer);
    const timestamp = Date.now();
    if (msg.type === "join") {
      if (player || [...this.players.values()].some(p => p.id === msg.player.id)) {
        return peer.close(1008, "Player already joined");
      }
      peer.serializeAttachment?.(msg.player);
      this.players.set(peer, msg.player);
      const state = { ...this.state, players: [...this.players.values()] };
      this.send(peer, JSON.stringify({ type: "snapshot", state, timestamp } satisfies ServerMessage));
      this.broadcast({ ...msg, playerId: msg.player.id, timestamp }, peer);
      return;
    }
    if (!player) return peer.close(1008, "Join first");
    let event: ClientMessage = msg;
    switch (msg.type) {
      case "leave":
        peer.serializeAttachment?.(null);
        this.disconnect(peer);
        return peer.close(1000, "Left room");
      case "presence":
        player.status = msg.status;
        peer.serializeAttachment?.(player);
        break;
      case "bus_update": this.persist({ bus: msg.content }); break;
      case "timer": this.persist({ timer: msg.timer }); break;
      case "chaos": this.persist({ chaos: msg.modifier }); break;
      case "challenge_add": {
        // The relay is the source of truth for author and time.
        const challenge: Challenge = {
          id: msg.challenge.id,
          author: player.name.slice(0, 64),
          text: msg.challenge.text,
          createdAt: timestamp,
          resolved: false,
        };
        event = { type: "challenge_add", challenge };
        this.persist({
          challenges: [...this.state.challenges.filter(c => c.id !== challenge.id), challenge].slice(-200),
        });
        break;
      }
      case "challenge_answer": {
        const answer = msg.answer.trim();
        event = { type: "challenge_answer", id: msg.id, answer };
        this.persist({ challenges: this.change(msg.id, { answer }) });
        break;
      }
      case "challenge_resolve":
        this.persist({ challenges: this.change(msg.id, { resolved: msg.resolved }) });
        break;
    }
    this.broadcast({ ...event, playerId: player.id, timestamp });
  }

  private change(id: string, patch: Partial<Challenge>): Challenge[] {
    return this.state.challenges.map(c => c.id === id ? { ...c, ...patch } : c);
  }

  private persist(change: Partial<SharedState>) {
    const next = { ...this.state, ...change };
    this.save(next);
    this.state = next;
  }
}
