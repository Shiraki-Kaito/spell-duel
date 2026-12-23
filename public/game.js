// 各節の区切りで表記ゆれを解決し、正しく入力した接頭辞を保持する。
const spells = [
  ["火花", "ひばな", "hi ba na", "結界 −1"],
  ["雷槍", "いかずちのやり", "i ka zu chi/ti no ya ri", "結界 −2"],
  ["流星", "ほしのあめよそそげ", "ho shi/si no a me yo so so ge", "結界 −3"],
  ["防壁", "たてよ", "ta te yo", "一撃を防ぐ · 3秒"],
  ["貫通矢", "つらぬくや", "tsu/tu ra nu ku ya", "防壁を貫通 −1"],
  ["再生", "いのちのはなよさけ", "i no chi/ti no ha na yo sa ke", "結界 ＋2"],
];
export const magic = spells.map(([name, kana, pattern, effect]) => ({
  name, kana, effect, parts: pattern.split(" ").map(part => part.split("/")),
}));
export const rules = { hp: 5, duelMs: 60000, countdownMs: 3000, shieldMs: 3000,
  graceMs: 3000, resultsMs: 3500, raceMs: 30000, wins: 3 };
const caster = () => ({ spell: null, part: 0, prefix: "" });
export const player = () => ({ ready: false, hp: rules.hp, points: 0, shield: 0, time: null, ...caster() });
export const lobby = (mode = "duel") => ({ mode, phase: "lobby", players: [player(), player()], round: 0, message: "", winner: null });

function countdown(g, now) {
  g.phase = "countdown";
  g.start = now + rules.countdownMs;
  g.until = g.start + (g.mode === "duel" ? rules.duelMs : rules.raceMs);
  g.round++;
  g.prompt = (g.round + 2) % magic.length;
  for (const p of g.players) Object.assign(p, caster(), { time: null, spell: g.mode === "race" ? g.prompt : null });
}
function finish(g, field) {
  g.phase = "finished";
  const [a,b] = g.players.map(p => p[field]);
  g.winner = a === b ? null : Number(b > a);
}
export function advance(g, now) {
  if (g.phase === "countdown" && now >= g.start) g.phase = "playing";
  if (g.phase === "playing" && now >= g.until) {
    if (g.mode === "duel") finish(g, "hp");
    else {
      g.phase = "roundResult";
      g.next = now + rules.resultsMs;
    }
  }
  if (g.phase === "roundResult" && now >= g.next) {
    if (g.players.some(p => p.points >= rules.wins)) finish(g, "points");
    else countdown(g, now);
  }
}
function resolveSpell(g, i, now) {
  const p = g.players[i], other = g.players[1-i];
  if (g.mode === "race") {
    p.time = now - g.start;
    if (other.time === null) {
      p.points++;
      g.until = Math.min(g.until, now + rules.graceMs);
    } else g.until = now;
    return;
  }
  const id = p.spell;
  g.message = (i+1) + "P が「" + magic[id].name + "」を発動";
  if (id === 3) p.shield = now + rules.shieldMs;
  else if (id === 5) p.hp = Math.min(rules.hp, p.hp + 2);
  else if (id !== 4 && other.shield > now) {
    other.shield = 0;
    g.message += " → 防壁で無効";
  } else other.hp = Math.max(0, other.hp - [1,2,3,0,1][id]);
  Object.assign(p, caster());
  if (!other.hp) finish(g, "hp");
}
export function act(g, i, a, now, full) {
  advance(g, now);
  const p = g.players[i];
  if (a.kind === "reset" && g.phase === "finished") Object.assign(g, lobby(g.mode));
  if (g.phase === "lobby") {
    if (a.kind === "mode" && i === 0 && ["duel","race"].includes(a.mode)) Object.assign(g, lobby(a.mode));
    if (a.kind === "ready" && full) {
      p.ready = true;
      if (g.players.every(x => x.ready)) countdown(g, now);
    }
    return;
  }
  if (g.phase !== "playing" || p.time !== null) return;
  if (g.mode === "duel" && a.kind === "select" && (a.id === null || (Number.isInteger(a.id) && magic[a.id]))) {
    Object.assign(p, caster(), { spell: a.id });
    return;
  }
  if (a.kind !== "key" || p.spell === null || typeof a.key !== "string" || !/^[a-z]$/.test(a.key)) return;
  const parts = magic[p.spell].parts, options = parts[p.part];
  const input = p.prefix + a.key;
  if (!options.some(s => s.startsWith(input))) return;
  p.prefix = input;
  if (options.includes(input)) {
    p.prefix = "";
    p.part++;
    if (p.part === parts.length) resolveSpell(g, i, now);
  }
  advance(g, now);
}
