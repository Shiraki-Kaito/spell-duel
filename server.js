import { advanceCpu, levels } from "./cpu.js";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { lobby, act, advance } from "./public/game.js";

const presenceMs = 20000, idleRoomMs = 600000, maxBody = 4096;
const assets = { "/": ["index.html","text/html"], "/style.css": ["style.css","text/css"],
  "/chants.js": ["chants.js","text/javascript"], "/app.js": ["app.js","text/javascript"], "/game.js": ["game.js","text/javascript"] };
const fail = (status, message) => Object.assign(new Error(message), { status });
function member() { return { token: randomUUID(), seen: Date.now() }; }
async function readAction(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > maxBody) throw fail(413,"入力が長すぎます");
  }
  try {
    const data = JSON.parse(body || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
    return data;
  } catch { throw fail(400,"入力形式が不正です"); }
}
export function createServer() {
  const rooms = new Map();
  function expire(room, now) {
    if (!room.members.some(m => m && now - m.seen > presenceMs)) return;
    room.members = room.members.filter(m => m && now - m.seen <= presenceMs);
    room.level = null; room.nextKey = null;
    room.game = lobby(room.game.mode);
    room.game.message = "相手が退出しました。新しい相手を招待できます。";
  }
  const timer = setInterval(() => {
    for (const [id,r] of rooms) {
      expire(r, Date.now());
      if (!r.members.length && Date.now()-r.active > idleRoomMs) rooms.delete(id);
    }
  }, presenceMs).unref();
  const server = http.createServer(async (req,res) => {
    const json = (status,data) => {
      res.writeHead(status, {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});
      res.end(JSON.stringify(data));
    };
    try {
      const path = new URL(req.url,"http://localhost").pathname;
      if (req.method === "GET" && Object.hasOwn(assets,path)) {
        const [file,type] = assets[path];
        const data = await readFile(new URL("./public/"+file,import.meta.url));
        res.writeHead(200,{"Content-Type":type+"; charset=utf-8"}); res.end(data); return;
      }
      if (req.method !== "POST") throw fail(404,"見つかりません");
      const a = await readAction(req), now = Date.now();
      if (path === "/rooms") {
        const id = randomUUID(), m = member();
        rooms.set(id,{ members:[m], game:lobby(), active:now });
        return json(201,{ id, token:m.token });
      }
      const [,base,id,action] = path.split("/");
      const room = base === "rooms" && rooms.get(id);
      if (!room) throw fail(404,"部屋が見つかりません");
      expire(room, now);
      if (action === "join") {
        if (room.level || room.members.length >= 2) throw fail(409,"この部屋は満室です");
        const m = member(); room.members.push(m); room.active = now;
        return json(200,{id, token:m.token});
      }
      const i = room.members.findIndex(m => "Bearer "+m.token === req.headers.authorization);
      if (i < 0) throw fail(403,"接続が終了しました。部屋に入り直してください");
      room.members[i].seen = room.active = now;
      if (room.level) advanceCpu(room,now);
      else advance(room.game,now);
      if (action === "action") {
        if (a.round === room.game.round && a.phase === room.game.phase) {
          if (a.kind === "opponent" && i === 0 && room.members.length === 1 && room.game.phase === "lobby") {
            if (a.level !== null && !Object.hasOwn(levels,a.level)) throw fail(400,"難易度が不正です");
            room.level = a.level;
            room.nextKey = null;
          } else {
            if (room.level && a.kind === "ready") room.game.players[1].ready = true;
            act(room.game,i,a,now,!!room.level || room.members.length === 2);
          }
        }
      } else if (action !== "state") throw fail(404,"見つかりません");
      json(200,{game:room.game, self:i, level:room.level || null, count:room.members.length, now});
    } catch (e) {
      if (!e.status) console.error(e);
      json(e.status || 500,e.status ? e.message : "サーバーエラー");
    }
  });
  server.on("close",() => clearInterval(timer));
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port,() => console.log("詠唱決闘 http://localhost:"+port));
}
