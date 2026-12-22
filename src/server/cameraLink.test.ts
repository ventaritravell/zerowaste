import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "../db/client";
import { getSignalsHandler, postSignalHandler } from "./cameraLink";

const CODE = "abcdefghijklmnopqrstuvwx";
const T0 = new Date("2026-12-22T10:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const post = (db: Db, from: string, body: string, now = T0, code = CODE) =>
  postSignalHandler(new Request("http://x/api/camera/" + code, { method: "POST", body: JSON.stringify({ from, body }) }), code, { db, now });
const read = async (db: Db, me: string, after = 0, now = T0, code = CODE) =>
  (await (await getSignalsHandler(new Request(`http://x/api/camera/${code}?me=${me}&after=${after}`), code, { db, now })).json()) as {
    messages: { id: number; body: string }[];
  };

describe("camera link messages", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createMemoryDb();
  });

  it("passes each side the other side's messages, in order, after the last one read", async () => {
    await post(db, "phone", "offer");
    await post(db, "pc", "answer");
    await post(db, "phone", "hello");
    const pc = await read(db, "pc");
    expect(pc.messages.map((m) => m.body)).toEqual(["offer", "hello"]);
    expect((await read(db, "pc", pc.messages[0].id)).messages.map((m) => m.body)).toEqual(["hello"]);
    expect((await read(db, "phone")).messages.map((m) => m.body)).toEqual(["answer"]);
  });

  it("keeps pairs apart by their code", async () => {
    await post(db, "phone", "mine");
    await post(db, "phone", "theirs", T0, "zyxwvutsrqponmlkjihgfedc");
    expect((await read(db, "pc")).messages.map((m) => m.body)).toEqual(["mine"]);
  });

  it("forgets messages after 10 minutes", async () => {
    await post(db, "phone", "old");
    expect((await read(db, "pc", 0, at(11 * 60_000))).messages).toEqual([]);
    await post(db, "phone", "new", at(11 * 60_000));
    expect((await read(db, "pc", 0, at(11 * 60_000))).messages.map((m) => m.body)).toEqual(["new"]);
  });

  it("refuses short codes, unknown senders and oversized messages", async () => {
    expect((await post(db, "phone", "x", T0, "short")).status).toBe(400);
    expect((await post(db, "tv", "x")).status).toBe(400);
    expect((await post(db, "phone", "x".repeat(40_000))).status).toBe(400);
    expect((await post(db, "phone", "")).status).toBe(400);
  });

  it("caps how many messages one code can hold", async () => {
    for (let i = 0; i < 100; i++) expect((await post(db, "phone", `m${i}`)).status).toBe(200);
    expect((await post(db, "phone", "one more")).status).toBe(429);
  });
});
