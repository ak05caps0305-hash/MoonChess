/*
 * MoonChess board annotations
 * Right mouse drag: draw/remove an arrow. Right click a square: mark/unmark it.
 * Left click or play a move: clear annotations. Esc: clear annotations.
 * Supports the main board, Puzzle Rush, Play vs Bot and the daily preview.
 * This is a visual layer only: no changes to engine, puzzle logic or Firebase.
 */
(() => {
  "use strict";
  if (window.__moonchessBoardArrowsLoaded) return;
  window.__moonchessBoardArrowsLoaded = true;

  const BOARD_SELECTOR = "#board, .board, #daily-board, .mini-board, [data-chess-board]";
  const OVERLAY_CLASS = "mc-arrow-overlay";
  const states = new Map();
  let gesture = null;

  // All currently supported boards have 64 direct square children.
  // The daily preview uses spans instead of buttons.
  function squares(board) {
    const children = Array.from(board.children).filter(el => !el.classList.contains(OVERLAY_CLASS));
    const indexed = children.filter(el =>
      el.matches(".sq, [data-square], [data-index], .chess-square")
    );
    if (indexed.length === 64) return indexed;
    if (board.matches("#daily-board, .mini-board") &&
        children.length === 64 && children.every(el => el.tagName === "SPAN")) return children;
    return [];
  }

  function signature(cells) {
    return cells.map((cell, index) => {
      const piece = cell.querySelector(".piece");
      const img = cell.querySelector("img");
      return [
        cell.dataset.index ?? cell.dataset.square ?? index,
        img?.getAttribute("src") || piece?.textContent || "",
        cell.getAttribute("aria-label") || ""
      ].join(":");
    }).join("|");
  }

  function initialize(board) {
    if (states.has(board)) return states.get(board);
    if (squares(board).length !== 64) return null;
    const canvas = document.createElement("canvas");
    canvas.className = OVERLAY_CLASS;
    canvas.setAttribute("aria-hidden", "true");
    canvas.setAttribute("role", "presentation");
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:6;display:block;border:0;padding:0;margin:0;";
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // Don't change an existing non-static positioning mode.
    if (getComputedStyle(board).position === "static") board.style.position = "relative";
    board.style.isolation = "isolate";
    const state = {board, canvas, ctx, arrows:new Map(), marks:new Set(), cells:[], signature:null, observer:null, resize:null, frame:0};
    states.set(board, state);

    state.observer = new MutationObserver(() => reconcile(state));
    state.observer.observe(board, {
      childList:true, subtree:true, attributes:true,
      attributeFilter:["src","data-index","data-square","aria-label"]
    });
    if (typeof ResizeObserver !== "undefined") {
      state.resize = new ResizeObserver(() => schedule(state));
      state.resize.observe(board);
    }
    reconcile(state);
    return state;
  }

  function clear(state) {
    state.arrows.clear();
    state.marks.clear();
    if (gesture?.state === state) cancelGesture();
    schedule(state);
  }

  function reconcile(state) {
    const cells = squares(state.board);
    // replaceChildren() is called by the site's board renderer on every move
    // and selection. Observe after that synchronous render, reattach our canvas,
    // and clear only when the position/orientation actually changes.
    const nextSignature = signature(cells);
    if (state.signature !== null && state.signature !== nextSignature) {
      state.arrows.clear();
      state.marks.clear();
      if (gesture?.state === state) cancelGesture();
    }
    state.signature = nextSignature;
    state.cells = cells;
    if (cells.length !== 64) {
      state.canvas.remove();
      return;
    }
    if (state.canvas.parentElement !== state.board) state.board.appendChild(state.canvas);
    schedule(state);
  }

  function schedule(state) {
    if (!state.frame) state.frame = requestAnimationFrame(() => {
      state.frame = 0;
      draw(state);
    });
  }

  function center(state, index, canvasRect) {
    const rect = state.cells[index]?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return {
      x: rect.left - canvasRect.left + rect.width/2,
      y: rect.top - canvasRect.top + rect.height/2,
      size: Math.min(rect.width,rect.height)
    };
  }

  function drawArrow(ctx, from, to, preview) {
    const dx = to.x-from.x, dy = to.y-from.y, length = Math.hypot(dx,dy);
    if (length < 1) return;
    const ux = dx/length, uy = dy/length, px = -uy, py = ux;
    const sq = Math.min(from.size,to.size);
    const start = {x:from.x+ux*sq*.13, y:from.y+uy*sq*.13};
    const tip = {x:to.x, y:to.y};
    const headLength = Math.min(sq*.32, length*.55);
    const neck = {x:tip.x-ux*headLength, y:tip.y-uy*headLength};
    const half = sq*.075, head = sq*.20;
    ctx.save();
    ctx.globalAlpha = preview ? .65 : .87;
    ctx.lineJoin = "round";
    ctx.fillStyle = "#FFD84D";
    ctx.strokeStyle = "#523412";
    ctx.lineWidth = Math.max(1, sq*.022);
    ctx.beginPath();
    ctx.moveTo(start.x+px*half, start.y+py*half);
    ctx.lineTo(neck.x+px*half, neck.y+py*half);
    ctx.lineTo(neck.x+px*head, neck.y+py*head);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(neck.x-px*head, neck.y-py*head);
    ctx.lineTo(neck.x-px*half, neck.y-py*half);
    ctx.lineTo(start.x-px*half, start.y-py*half);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  function drawMark(ctx, c) {
    ctx.save();
    ctx.globalAlpha=.85;
    ctx.strokeStyle="#FFD84D";
    ctx.lineWidth=Math.max(2,c.size*.07);
    ctx.beginPath();
    ctx.arc(c.x,c.y,c.size*.40,0,Math.PI*2);
    ctx.stroke();
    ctx.restore();
  }

  function draw(state) {
    if (state.cells.length !== 64 || state.canvas.parentElement !== state.board) return;
    const rect = state.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // Scale to physical pixels so the arrow stays sharp on high-DPI displays.
    const scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const w = Math.round(rect.width*scale), h = Math.round(rect.height*scale);
    if (state.canvas.width !== w) state.canvas.width = w;
    if (state.canvas.height !== h) state.canvas.height = h;
    const ctx = state.ctx;
    ctx.setTransform(w/rect.width,0,0,h/rect.height,0,0);
    ctx.clearRect(0,0,rect.width,rect.height);
    for (const index of state.marks) {
      const c = center(state,index,rect);
      if (c) drawMark(ctx,c);
    }
    for (const {from,to} of state.arrows.values()) {
      const a = center(state,from,rect), b = center(state,to,rect);
      if (a && b) drawArrow(ctx,a,b,false);
    }
    if (gesture?.state === state && gesture.to !== null && gesture.from !== gesture.to) {
      const a = center(state,gesture.from,rect), b = center(state,gesture.to,rect);
      if (a && b) drawArrow(ctx,a,b,true);
    }
  }

  function cellAt(state,x,y) {
    // Actual cell rectangles rather than assuming a fixed board width, so
    // resizing, flipped boards and differently sized mini boards remain correct.
    for (let i=0;i<state.cells.length;i++) {
      const r = state.cells[i].getBoundingClientRect();
      if (x>=r.left && x<r.right && y>=r.top && y<r.bottom) return i;
    }
    return null;
  }

  function boardAtTarget(target) {
    if (!(target instanceof Element)) return null;
    const board = target.closest(BOARD_SELECTOR);
    if (!board || board.closest("[inert]")) return null;
    return initialize(board);
  }

  function cancelGesture() {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    try {
      if (g.state.board.hasPointerCapture?.(g.pointerId)) g.state.board.releasePointerCapture(g.pointerId);
    } catch {}
    schedule(g.state);
  }

  function commitGesture(event) {
    if (!gesture || gesture.pointerId !== event.pointerId || event.button !== 2) return;
    const g = gesture, state = g.state;
    const to = cellAt(state,event.clientX,event.clientY);
    cancelGesture();
    if (to === null) return; // release outside the board cancels
    if (g.from === to) {
      if (state.marks.has(to)) state.marks.delete(to);
      else state.marks.add(to);
    } else {
      const key = g.from + ":" + to;
      if (state.arrows.has(key)) state.arrows.delete(key);
      else state.arrows.set(key,{from:g.from,to});
    }
    schedule(state);
  }

  document.addEventListener("pointerdown", event => {
    const state = boardAtTarget(event.target);
    if (event.button === 0) {
      if (state) clear(state);
      else if (event.target instanceof Element && event.target.closest("#restart-btn,#next-btn,#result-next,#result-replay,#start-btn,#undo-btn,#flip-btn,#resign-btn,#retry-btn")) {
        states.forEach(clear);
      }
      return; // never block the normal move or drag handlers
    }
    if (event.button !== 2 || !state || event.pointerType === "touch") return;
    const from = cellAt(state,event.clientX,event.clientY);
    if (from === null) return;
    event.preventDefault();
    event.stopPropagation();
    cancelGesture();
    gesture={state,from,to:from,pointerId:event.pointerId};
    try { state.board.setPointerCapture?.(event.pointerId); } catch {}
    schedule(state);
  }, true);

  document.addEventListener("pointermove", event => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    if (!(event.buttons & 2)) { cancelGesture(); return; }
    event.preventDefault();
    event.stopPropagation();
    const to=cellAt(gesture.state,event.clientX,event.clientY);
    if (gesture.to!==to) { gesture.to=to; schedule(gesture.state); }
  }, {capture:true,passive:false});

  document.addEventListener("pointerup", event => {
    if (!gesture || event.pointerId !== gesture.pointerId || event.button !== 2) return;
    event.preventDefault();
    event.stopPropagation();
    commitGesture(event);
  },true);

  document.addEventListener("pointercancel",event=>{
    if (gesture?.pointerId===event.pointerId) cancelGesture();
  },true);
  document.addEventListener("lostpointercapture",event=>{
    if (gesture?.pointerId===event.pointerId) cancelGesture();
  },true);
  window.addEventListener("blur",cancelGesture);
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden) cancelGesture();
  });

  // Right click is reserved for annotations on boards. The existing Escape
  // shortcut and cancel-premove button still work; menus outside boards do too.
  document.addEventListener("contextmenu",event=>{
    if (boardAtTarget(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  },true);
  document.addEventListener("auxclick",event=>{
    if (event.button===2 && boardAtTarget(event.target)) {
      event.preventDefault();
      event.stopPropagation();
    }
  },true);
  document.addEventListener("keydown",event=>{
    if (event.key==="Escape") states.forEach(clear);
    // Don't intercept Esc: existing premove cancellation also receives it.
  },true);

  // Find boards already present, or created/populated by an async page script.
  // Observe only child additions/removals, and batch global discovery by frame.
  let discoveryFrame=0;
  function discover() {
    for (const [board,state] of states) {
      if (!board.isConnected) {
        if (gesture?.state===state) cancelGesture();
        state.observer.disconnect();
        state.resize?.disconnect();
        if (state.frame) cancelAnimationFrame(state.frame);
        states.delete(board);
      }
    }
    document.querySelectorAll(BOARD_SELECTOR).forEach(initialize);
  }
  function boot() {
    discover();
    const observer = new MutationObserver(records => {
      // Known boards already reconcile themselves. Ignore the canvas reattach
      // and avoid rescanning the document on ordinary board/piece rerenders.
      const needsDiscovery = records.some(r=>{
        if ([...states.keys()].some(board=>board===r.target || board.contains(r.target))) return false;
        return [...r.addedNodes,...r.removedNodes].some(node=>
          node instanceof Element &&
          (node.matches(BOARD_SELECTOR) || node.querySelector(BOARD_SELECTOR) ||
           node.matches(".sq,[data-square],[data-index],span") && node.closest(BOARD_SELECTOR))
        );
      });
      if (needsDiscovery && !discoveryFrame) discoveryFrame=requestAnimationFrame(()=>{
        discoveryFrame=0;
        discover();
      });
    });
    observer.observe(document.body,{childList:true,subtree:true});
    window.addEventListener("resize",()=>states.forEach(schedule),{passive:true});
  }
  if (document.readyState==="loading") document.addEventListener("DOMContentLoaded",boot,{once:true});
  else boot();
})();
