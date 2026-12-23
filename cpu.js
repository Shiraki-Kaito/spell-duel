import { act, advance } from "./public/game.js";
import { currentChant } from "./public/chants.js";

// 試遊向けの暫定値。入力間隔と、唱え始めるまでの反応時間を分ける。
export const levels = {
  easy: { keyMs: 420, reactionMs: 1000 },
  normal: { keyMs: 230, reactionMs: 650 },
  hard: { keyMs: 120, reactionMs: 350 },
};
function choose(g, level, now) {
  const [human,cpu] = g.players;
  if (level !== "easy") {
    if (human.shield > now) return 4;
    if (human.hp === 1) return 0;
    if (human.spell === 2 && cpu.shield <= now && Math.random() < 0.6) return 3;
    if (cpu.hp <= 2 && Math.random() < 0.3) return 5;
  }
  return Math.floor(Math.random()*3);
}
export function advanceCpu(room, now) {
  const g = room.game, timing = levels[room.level];
  if (g.phase === "countdown") room.nextKey = g.start + timing.reactionMs;
  while (room.nextKey != null && room.nextKey <= now) {
    const at = room.nextKey;
    advance(g,at);
    const cpu = g.players[1];
    if (g.phase !== "playing" || cpu.time !== null) { room.nextKey = null; break; }
    if (cpu.spell === null) act(g,1,{kind:"select",id:choose(g,room.level,at)},at,true);
    else {
      const opts = currentChant(cpu).parts[cpu.part];
      act(g,1,{kind:"key",key:opts[0][cpu.prefix.length]},at,true);
    }
    room.nextKey = at + (cpu.spell === null ? timing.reactionMs : timing.keyMs);
  }
  advance(g,now);
}
