/**
 * Phone as the bin camera, PC for everything else. The phone sends its camera straight to the PC
 * over WebRTC (the browser's video-call link); /api/camera/<code> only carries the few setup
 * messages. The phone makes the offer, the PC answers. A data channel back to the phone tells
 * whoever is throwing what got logged.
 */

export type LinkState = "waiting" | "connecting" | "live" | "lost";
/** What the PC tells the phone after a throw is logged. */
export type LoggedNote = { type: "logged"; items: { label: string; kg: number; spoiled?: boolean }[] };

type Signal = { type: "offer" | "answer"; session: string; sdp: string };

// Finds each device's address on the network; no video passes through it.
const ICE: RTCConfiguration = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
const PHONE_KEY = "zwk-phone-code";

export function newCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The PC keeps one code, so a phone left on the bin reconnects by itself after the PC reloads. */
export function pcCode(): string {
  let c = localStorage.getItem(PHONE_KEY);
  if (!c || !/^[A-Za-z0-9_-]{20,64}$/.test(c)) {
    c = newCode();
    localStorage.setItem(PHONE_KEY, c);
  }
  return c;
}

export const phoneUrl = (code: string) => `${location.origin}/bin/phone?c=${encodeURIComponent(code)}`;

async function post(code: string, from: "phone" | "pc", s: Signal) {
  await fetch(`/api/camera/${code}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from, body: JSON.stringify(s) }) });
}

async function read(code: string, me: "phone" | "pc", after: number): Promise<{ id: number; s: Signal | null }[]> {
  const r = await fetch(`/api/camera/${code}?me=${me}&after=${after}`, { cache: "no-store" });
  if (!r.ok) return [];
  const { messages } = (await r.json()) as { messages: { id: number; body: string }[] };
  return messages.map((m) => {
    try {
      return { id: m.id, s: JSON.parse(m.body) as Signal };
    } catch {
      return { id: m.id, s: null };
    }
  });
}

/** Waits until the browser has gathered its network addresses, so one message carries them all. */
function gathered(pc: RTCPeerConnection, ms = 2500): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((done) => {
    const t = setTimeout(done, ms);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        done();
      }
    });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** PC side: answers the phone's offers and hands over its video. */
export function receivePhone(code: string, on: { stream(s: MediaStream): void; state(s: LinkState): void }) {
  let stopped = false;
  let peer: RTCPeerConnection | null = null;
  let channel: RTCDataChannel | null = null;
  let after = 0;
  let session = "";
  on.state("waiting");

  async function answer(offer: Signal) {
    peer?.close();
    session = offer.session;
    const pc = new RTCPeerConnection(ICE);
    peer = pc;
    on.state("connecting");
    pc.ontrack = (e) => on.stream(e.streams[0] ?? new MediaStream([e.track]));
    pc.ondatachannel = (e) => (channel = e.channel);
    pc.onconnectionstatechange = () => {
      if (peer !== pc) return;
      if (pc.connectionState === "connected") on.state("live");
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected" || pc.connectionState === "closed") on.state("lost");
    };
    await pc.setRemoteDescription({ type: "offer", sdp: offer.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    if (peer === pc && !stopped) await post(code, "pc", { type: "answer", session, sdp: pc.localDescription!.sdp });
  }

  void (async () => {
    while (!stopped) {
      try {
        const msgs = await read(code, "pc", after);
        if (msgs.length) after = msgs[msgs.length - 1].id;
        // only the newest offer matters: older ones are from a phone that has since retried
        const offer = msgs.map((m) => m.s).filter((s): s is Signal => s?.type === "offer").pop();
        if (offer && offer.session !== session && !stopped) await answer(offer);
      } catch {
        // offline for a moment: try again on the next round
      }
      await sleep((peer as RTCPeerConnection | null)?.connectionState === "connected" ? 3000 : 1000);
    }
  })();

  return {
    send(note: LoggedNote) {
      if (channel?.readyState === "open") channel.send(JSON.stringify(note));
    },
    close() {
      stopped = true;
      peer?.close();
    },
  };
}

/** Phone side: offers its camera to the PC, and offers again whenever the link drops. */
export function sendCamera(code: string, stream: MediaStream, on: { state(s: LinkState): void; note(n: LoggedNote): void }) {
  let stopped = false;
  let peer: RTCPeerConnection | null = null;
  let after = 0;
  on.state("waiting");

  async function attempt(): Promise<boolean> {
    peer?.close();
    const session = Math.random().toString(36).slice(2);
    const pc = new RTCPeerConnection(ICE);
    peer = pc;
    for (const t of stream.getTracks()) pc.addTrack(t, stream);
    const dc = pc.createDataChannel("log");
    dc.onmessage = (e) => {
      try {
        const n = JSON.parse(String(e.data)) as LoggedNote;
        if (n?.type === "logged") on.note(n);
      } catch {
        // not ours
      }
    };
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (stopped) return false;
    await post(code, "phone", { type: "offer", session, sdp: pc.localDescription!.sdp });
    // wait for the PC's answer to this offer
    for (let i = 0; i < 12 && !stopped; i++) {
      const msgs = await read(code, "phone", after);
      if (msgs.length) after = msgs[msgs.length - 1].id;
      const ans = msgs.map((m) => m.s).find((s) => s?.type === "answer" && s.session === session);
      if (ans) {
        on.state("connecting");
        await pc.setRemoteDescription({ type: "answer", sdp: ans.sdp });
        for (let j = 0; j < 20 && !stopped && pc.connectionState !== "connected"; j++) await sleep(500);
        return pc.connectionState === "connected";
      }
      await sleep(1000);
    }
    return false;
  }

  void (async () => {
    let wait = 3000;
    while (!stopped) {
      let ok = false;
      try {
        ok = await attempt();
      } catch {
        ok = false;
      }
      if (stopped) break;
      if (ok) {
        on.state("live");
        wait = 3000;
        // stay until the link drops, then offer again
        while (!stopped && ["connected", "connecting"].includes((peer as RTCPeerConnection | null)?.connectionState ?? "")) await sleep(1000);
        if (!stopped) on.state("lost");
      } else {
        on.state("waiting");
        await sleep(wait);
        wait = Math.min(20_000, wait * 1.5);
      }
    }
  })();

  return {
    close() {
      stopped = true;
      peer?.close();
    },
  };
}
