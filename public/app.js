import { currentChant } from "./chants.js";
import { magic } from "./game.js";
const $ = id => document.getElementById(id);
let id = new URL(location.href).searchParams.get("room");
let token, state, pending = Promise.resolve(), polling, lastReceipt;
const url = () => new URL("?room="+id,location.origin).href;
async function api(path, body = {}) {
  const res = await fetch(path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+(token || "")},body:JSON.stringify(body)});
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data),{status:res.status});
  return data;
}
function report(e) {
  $("error").textContent = e.message;
  if (e.status === 403 || e.status === 404) {
    clearInterval(polling);
    token = null;
    $("entry").hidden = false; $("room").hidden = true;
  }
}
function update(data) {
  state = data; lastReceipt = performance.now(); $("error").textContent = ""; render();
}
function enqueue(job) { pending = pending.then(job).catch(report); return pending; }
function action(data) {
  if (!state || !token) return;
  const body = {...data,round:state.game.round,phase:state.game.phase};
  enqueue(async () => update(await api("/rooms/"+id+"/action",body)));
}
$("enter").textContent = id ? "招待された部屋に入る" : "部屋を作る";
$("enter").onclick = async () => {
  $("enter").disabled = true;
  try {
    const result = await api(id ? "/rooms/"+id+"/join" : "/rooms");
    id = result.id; token = result.token;
    history.replaceState(null,"",url());
    $("entry").hidden = true; $("room").hidden = false;
    const refresh = async () => update(await api("/rooms/"+id+"/state"));
    await refresh();
    let queued = false;
    polling = setInterval(() => {
      if (!queued) { queued = true; enqueue(refresh).finally(() => { queued = false; }); }
    },150);
  } catch(e) { report(e); } finally { $("enter").disabled = false; }
};
$("invite").onclick = async () => {
  try { await navigator.clipboard.writeText(url()); $("invite").textContent = "コピーしました"; }
  catch { window.prompt("このURLを友だちに共有してください",url()); }
};
document.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => action({kind:"mode", mode:b.dataset.mode}));
$("opponent").onchange = e => action({kind:"opponent",level:e.target.value || null});
$("ready").onclick = () => action({kind:"ready"});
$("again").onclick = () => action({kind:"reset"});
magic.forEach((s,i) => {
  const b = document.createElement("button");
  b.innerHTML = "<b>"+(i+1)+"　"+s.name+"</b><small>"+s.effect+"</small>";
  b.onclick = () => action({kind:"select",id:i});
  $("deck").append(b);
});
document.addEventListener("keydown",e => {
  if (!state || !token || state.game.phase !== "playing" || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  const key = e.key.toLowerCase();
  if (/^[a-z]$/.test(key)) action({kind:"key",key});
  else if (state.game.mode === "duel" && /^[1-6]$/.test(key)) action({kind:"select",id:Number(key)-1});
  else if (state.game.mode === "duel" && key === "escape") action({kind:"select",id:null});
  else return;
  e.preventDefault();
});
function render() {
  const {game:g,self,count} = state, me = g.players[self], duel = g.mode === "duel";
  const now = state.now + performance.now()-lastReceipt;
  $("title").textContent = duel ? "魔法決闘" : "詠唱レース";
  const lobby = g.phase === "lobby", ended = g.phase === "finished";
  $("lobby").hidden = !lobby; $("arena").hidden = lobby; $("again").hidden = !ended;
  $("guide").textContent = duel ? "6種類の魔法を使い分け、相手の結界を削り切ろう。" : "同じ的に同じ呪文を唱え、先着を競おう。3本先取で勝利。";
  for (const b of document.querySelectorAll("[data-mode]")) {
    b.disabled = self !== 0; b.classList.toggle("selected",b.dataset.mode === g.mode);
  }
  const cpu = state.level !== null;
  $("opponents").hidden = count !== 1 || self !== 0;
  $("opponent").value = state.level || "";
  $("invite").hidden = cpu;
  $("ready").disabled = (!cpu && count !== 2) || me.ready;
  $("ready").textContent = me.ready ? "相手の準備を待っています" : "準備完了";
  if (lobby && cpu) $("status").textContent = $("opponent").selectedOptions[0].textContent+" と対戦";
  else if (lobby) $("status").textContent = [g.message,count+" / 2 人",count < 2 ? "招待リンクを共有してください" : g.players[1-self].ready ? "相手は準備完了" : "対戦相手が入室しました"].filter(Boolean).join("　");
  else if (ended) $("status").textContent = g.winner === null ? "引き分け" : g.winner === self ? "あなたの勝ち！" : "相手の勝ち";
  else if (g.phase === "countdown") $("status").textContent = "開始まで "+Math.max(0,Math.ceil((g.start-now)/1000))+" 秒";
  else if (g.phase === "roundResult") $("status").textContent = "第"+g.round+"戦　結果";
  else $("status").textContent = (duel ? "" : "第"+g.round+"戦　")+"残り "+Math.max(0,Math.ceil((g.until-now)/1000))+" 秒";
  if (lobby) return;
  for (const [box,i] of [["mine",self],["rival",1-self]]) {
    const p = g.players[i], s = currentChant(p);
    const progress = s ? s.name+"　"+p.part+"/"+s.parts.length : "魔法を選択中";
    $(box).textContent = (i === self ? "あなた" : cpu ? "CPU" : "対戦相手")+" · "+(i+1)+"P\n"+(duel ? "結界 "+"◆".repeat(p.hp)+"◇".repeat(rules.hp-p.hp)+(p.shield > now ? "　防壁あり" : "") : p.points+" 本")+
      "\n"+(!duel && p.time !== null ? (p.time/1000).toFixed(3)+" 秒" : !duel && (ended || g.phase === "roundResult") ? "未完了" : progress);
  }
  const s = currentChant(me);
  $("target").textContent = duel ? "詠唱" : me.time === null ? "◎　練習の的" : "✧　命中";
  $("word").textContent = s?.name || "魔法を選択";
  $("reading").textContent = s?.kana || "";
  $("roman").textContent = s ? s.parts.slice(me.part).map((opts,i) => i ? opts[0] : (opts.find(x => x.startsWith(me.prefix)) || opts[0]).slice(me.prefix.length)).join("") : "";
  $("deck").hidden = !duel;
  [...$("deck").children].forEach((b,i) => { b.disabled = g.phase !== "playing"; b.classList.toggle("selected",i === me.spell); });
  $("hint").textContent = duel ? "1〜6 またはクリックで選択 ／ 半角英字で詠唱 ／ Esc で破棄" : "合図のあと、表示された呪文を半角英字で入力";
  $("event").textContent = duel ? g.message : g.players.every(p => p.time !== null) ? "タイム差　"+(Math.abs(g.players[0].time-g.players[1].time)/1000).toFixed(3)+" 秒" : "";
}
