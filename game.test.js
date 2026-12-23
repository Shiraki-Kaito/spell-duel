import { currentChant, chants } from "./public/chants.js";
import { advanceCpu, levels } from "./cpu.js";
import test from "node:test";
import assert from "node:assert/strict";
import { lobby, act, advance, magic, rules } from "./public/game.js";
import { createServer } from "./server.js";
function start(mode) {
  const g = lobby(mode);
  for (const i of [0,1]) act(g,i,{kind:"ready"},0,true);
  return g;
}
function cast(g,i,id,now) {
  if (g.mode === "duel") act(g,i,{kind:"select",id},now,true);
  for (const options of chants[id][g.players[i].hand[id]].parts) {
    for (const key of options.at(-1)) act(g,i,{kind:"key",key},now,true);
  }
}
test("防壁・貫通・回復と撃破",() => {
  const g = start("duel"), t = g.start;
  cast(g,0,3,t); cast(g,1,4,t);
  assert.equal(g.players[0].hp,4);
  cast(g,1,2,t);
  assert.equal(g.players[0].hp,4);
  cast(g,0,5,t);
  assert.equal(g.players[0].hp,5);
  cast(g,1,2,t); cast(g,1,1,t);
  assert.equal(g.phase,"finished"); assert.equal(g.winner,1);
});
test("開始前の入力・誤入力・詠唱破棄・時間切れ",() => {
  const g = start("duel");
  cast(g,0,0,g.start-1);
  assert.equal(g.players[1].hp,5);
  act(g,0,{kind:"select",id:0},g.start,true);
  act(g,0,{kind:"key",key:"x"},g.start,true);
  assert.equal(g.players[0].prefix,"");
  act(g,0,{kind:"key",key:"h"},g.start,true);
  act(g,0,{kind:"select",id:null},g.start,true);
  assert.equal(g.players[0].prefix,"");
  advance(g,g.until); assert.equal(g.winner,null);
});
test("レースの先着・後着・未完了・3本先取・再戦",() => {
  const g = start("race");
  for (let n = 0; n < rules.wins; n++) {
    const t = g.start + 100;
    cast(g,1,g.prompt,t);
    if (n === 0) cast(g,0,g.prompt,t+10);
    advance(g,g.until);
    assert.equal(g.players[0].time,n === 0 ? 110 : null);
    assert.equal(g.players[1].points,n+1);
    advance(g,g.next);
  }
  assert.equal(g.phase,"finished"); assert.equal(g.winner,1);
  act(g,0,{kind:"reset"},99999,true);
  assert.equal(g.phase,"lobby"); assert.equal(g.players[1].points,0);
});
test("HTTPで入室・満室・両モードの対戦と再戦",async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:"+server.address().port;
  async function post(path,token="",data={}) {
    return fetch(base+path,{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify(data)});
  }
  for (const path of ["/","/app.js","/style.css","/game.js"]) assert.equal((await fetch(base+path)).status,200);
  const host = await (await post("/rooms")).json(), path = "/rooms/"+host.id;
  const guest = await (await post(path+"/join")).json();
  assert.equal((await post(path+"/join")).status,409);
  assert.equal((await post(path+"/state")).status,403);
  async function command(p,kind,data,phase,round) {
    return (await post(path+"/action",p.token,{kind,...data,phase,round})).json();
  }
  for (const mode of ["duel","race"]) {
    await command(host,"mode",{mode},"lobby",0);
    await command(host,"ready",{},"lobby",0);
    let state = await command(guest,"ready",{},"lobby",0);
    assert.equal(state.game.phase,"countdown");
    while (state.game.phase !== "finished") {
      const g = state.game;
      if (g.phase === "countdown" || g.phase === "roundResult") {
        await new Promise(resolve => setTimeout(resolve,Math.max(1,(g.phase === "countdown" ? g.start : g.next)-Date.now()+5)));
      } else {
        const spell = mode === "duel" ? 2 : g.prompt;
        for (const p of mode === "duel" ? [host] : [host,guest]) {
          if (mode === "duel") state = await command(p,"select",{id:spell},"playing",g.round);
          for (const key of currentChant(state.game.players[p === host ? 0 : 1]).parts.map(x => x[0]).join("")) await command(p,"key",{key},"playing",g.round);
        }
      }
      state = await (await post(path+"/state",host.token)).json();
    }
    assert.equal(state.game.winner,0);
    state = await command(host,"reset",{},"finished",state.game.round);
    assert.equal(state.game.phase,"lobby");
  }
});
test("CPUは各難易度で両モードを自力で完走する",() => {
  const finishTimes = [];
  for (const level of Object.keys(levels)) {
    for (const mode of ["race","duel"]) {
      const game = start(mode), room = {game,level};
      for (let now = 0; now < 120000 && game.phase !== "finished"; now += 100) advanceCpu(room,now);
      assert.equal(game.winner,1);
      if (mode === "race") assert.equal(game.players[1].points,3);
    }
    const game = start("race"), room = {game,level};
    game.players[1].hand[game.prompt] = 0;
    game.prompt = game.players[1].spell = 0;
    game.players[1].hand[0] = 0;
    for (let now = 0; game.players[1].time === null && now < 20000; now += 50) advanceCpu(room,now);
    finishTimes.push(game.players[1].time);
  }
  assert.ok(finishTimes[0] > finishTimes[1] && finishTimes[1] > finishTimes[2]);
});
test("詠唱候補は48種。詠唱破棄で引き直せず、発動後は別のお題になる",() => {
  assert.equal(new Set(chants.flat().map(c => c.kana)).size,48);
  const g = start("duel"), original = g.players[0].hand[2];
  act(g,0,{kind:"select",id:2},g.start,true);
  act(g,0,{kind:"select",id:null},g.start,true);
  assert.equal(g.players[0].hand[2],original);
  cast(g,0,2,g.start);
  assert.notEqual(g.players[0].hand[2],original);
  const race = start("race");
  assert.deepEqual(currentChant(race.players[0]),currentChant(race.players[1]));
});
test("CPU席の予約・解除と難易度の検証",async t => {
  const server = createServer();
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:"+server.address().port+"/rooms";
  const host = await (await fetch(base,{method:"POST"})).json();
  const post = (action,body) => fetch(base+"/"+host.id+"/"+action,{method:"POST",headers:{Authorization:"Bearer "+host.token},body:JSON.stringify(body)});
  const opponent = level => post("action",{kind:"opponent",level,round:0,phase:"lobby"});
  assert.equal((await opponent("invalid")).status,400);
  assert.equal((await (await opponent("normal")).json()).level,"normal");
  assert.equal((await post("join",{})).status,409);
  await opponent(null);
  assert.equal((await post("join",{})).status,200);
});
