// utopia-game.js: include this in a game (docs/guide/games.md). It gives the page `window.utopia`, the only way out of Utopia's sealed frame.
// Saves, scores and rooms are this game's own; every call returns a promise and rejects with a plain message. Outside Utopia the calls reject with "Not running in Utopia".
(() => {
  const pending = new Map();
  let n = 0;
  const heard = {};
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (e.source === window.parent && m && m.utopia === 1 && m.live) return void [...(heard[m.live.e] || [])].forEach((fn) => fn(m.live)); // live play: an event from the shell
    if (e.source !== window.parent || !m || m.utopia !== 1 || !pending.has(m.id)) return;
    const [ok, no] = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) no(new Error(m.error));
    else ok(m.value);
  });
  const call = (op, args) => new Promise((ok, no) => {
    if (window.parent === window) return no(new Error("Not running in Utopia"));
    const id = ++n;
    pending.set(id, [ok, no]);
    window.parent.postMessage({ utopia: 1, id, op, ...args }, "*");
  });
  const room = {
    create: () => call("room.create"), // resolves to an invite to send to friends
    join: (invite) => call("join", { kind: "room", invite }),
    get: () => call("room.get"), // { state, people, host, waiting } or null when not in a room
    set: (state) => call("room.set", { state }), // replaces the shared state (an object, 64 KB at most)
    leave: () => call("room.leave"),
    subscribe(fn, ms = 1500) { // calls fn(room) when the room's state or people change; returns a function that stops it
      let last = "", stopped = false;
      const tick = async () => {
        if (stopped) return;
        try { const r = await room.get(), s = JSON.stringify(r); if (s !== last) { last = s; fn(r); } } catch { /* try again next time */ }
        if (!stopped) setTimeout(tick, ms);
      };
      void tick();
      return () => { stopped = true; };
    },
  };
  // Play together live (docs/guide/web-games.md): phones or other screens as controllers, over WebRTC, through the shell. The game still has no network.
  const live = {
    host: (o = {}) => call("live.host", o), // { layout?, max? } -> { code, link }: the QR and the code show above the game, and the person lets each player in
    join: (code) => call("live.join", { code }), // be a player in another game's room (a code or a link)
    input: (input) => call("live.input", { input }), // as a player: { k: "btn", id: "a", d: 1 } (the kinds are in docs/contracts/game.live.md)
    layout: (layout, to) => call("live.layout", { layout, to }), // what controllers show: { title, dpad, buttons, tap, pick, tilt, motion, hr }, for one player or everyone
    send: (data, to) => call("live.send", { data, to }), // private JSON (8 KB at most) to one player or everyone
    players: () => call("live.players"), // [{ id, name, seat }]
    close: () => call("live.close"),
    on(type, fn) { // 'join' | 'leave' | 'input' as the host; 'open' | 'layout' | 'tell' | 'players' | 'end' as a player. Returns a function that stops it
      (heard[type] ||= new Set()).add(fn);
      return () => heard[type].delete(fn);
    },
  };
  window.utopia = {
    live,
    save: (data) => call("save", { data }), // one slot, 1 MB of JSON
    load: () => call("load"), // the slot, or null
    score: (value) => call("score", { value }), // higher is better
    scores: () => call("scores"), // top 20 among the people you share this game's scores with: [{ name, value, at, me }]
    link: () => call("link"), // an invite to share this game's scores with a friend
    join: (invite) => call("join", { kind: "scores", invite }),
    room,
  };
})();
