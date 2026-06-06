(() => {
    'use strict';

    // ===== CONSTANTS =====
    const BOARD = 540;
    const CELL = BOARD / 15;
    const CX = BOARD / 2, CY = BOARD / 2;

    const PLAYERS = [
        { name: 'Vineet', c: '#e74c3c', l: '#fadbd8', d: '#c0392b' },
        { name: 'Satendra', c: '#3498db', l: '#d6eaf8', d: '#2980b9' },
        { name: 'Reena', c: '#2ecc71', l: '#d5f5e3', d: '#27ae60' },
        { name: 'Shivani', c: '#f1c40f', l: '#fef9e7', d: '#d4a017' }
    ];
    const RED = 0, BLUE = 1, GREEN = 2, YELLOW = 3;

    // SAFE positions (4 start squares + 4 opposite each start)
    const SAFE = [0, 8, 13, 21, 26, 34, 39, 47];

    // Each player enters track at their start pos
    const START = [0, 13, 26, 39];

    // Player enters home stretch from this track position
    // Going clockwise: Red 0→51→home, Blue 13→12→home, etc.
    const H_ENT = [51, 12, 25, 38];

    // ===== BOARD PATH GENERATOR =====
    function genTrack() {
        const pts = [];
        const A = 108; // arm extent
        // 4 corners of the path ring (before bulging)
        // bottom-left, bottom-right, top-right, top-left
        const cors = [
            { x: 162, y: 378 }, // BL
            { x: 378, y: 378 }, // BR
            { x: 378, y: 162 }, // TR
            { x: 162, y: 162 }  // TL
        ];

        // Side 0: bottom, going RIGHT from cors[0] to cors[1], bulge DOWN
        // Side 1: right, going UP from cors[1] to cors[2], bulge RIGHT
        // Side 2: top, going LEFT from cors[2] to cors[3], bulge UP
        // Side 3: left, going DOWN from cors[3] to cors[0], bulge LEFT
        for (let s = 0; s < 4; s++) {
            const from = cors[s];
            const to = cors[(s + 1) % 4];

            for (let i = 0; i < 13; i++) {
                const t = i / 12;
                const x = from.x + (to.x - from.x) * t;
                const y = from.y + (to.y - from.y) * t;
                const b = Math.sin(Math.PI * t) * A;
                let px = x, py = y;
                if (s === 0) py += b;  // bulge DOWN
                if (s === 1) px += b;  // bulge RIGHT
                if (s === 2) py -= b;  // bulge UP
                if (s === 3) px -= b;  // bulge LEFT
                pts.push({ x: px, y: py });
            }
        }
        return pts;
    }

    const TRACK = genTrack();

    function genStretch(pidx) {
        const en = TRACK[H_ENT[pidx]];
        const pts = [];
        for (let i = 0; i < 6; i++) {
            const t = (i + 1) / 7;
            pts.push({
                x: en.x + (CX - en.x) * t,
                y: en.y + (CY - en.y) * t
            });
        }
        return pts;
    }

    const H_STRETCH = PLAYERS.map((_, i) => genStretch(i));

    function genHome(pidx) {
        // Each quadrant is 216x216, arm extends from center
        // Quadrants: Red=BL, Blue=BR, Green=TR, Yellow=TL
        const quads = [
            { cx: 108, cy: 432 }, // Red BL
            { cx: 432, cy: 432 }, // Blue BR
            { cx: 432, cy: 108 }, // Green TR
            { cx: 108, cy: 108 }  // Yellow TL
        ];
        const q = quads[pidx];
        const offs = [[-36,-36],[36,-36],[-36,36],[36,36]];
        return offs.map(([ox, oy]) => ({ x: q.cx + ox, y: q.cy + oy }));
    }

    const H_POS = PLAYERS.map((_, i) => genHome(i));

    // ===== GAME STATE =====
    let state = {
        currentPlayer: 0,
        dice: 0,
        phase: 'waiting',
        timer: 30,
        timerInt: null,
        log: [],
        over: false,
        winner: null,
        ranking: [],
        ai: [false, true, true, true],
        scores: [0, 0, 0, 0],
        tokens: [],
        captured: false
    };

    function initTokens() {
        state.tokens = [];
        for (let p = 0; p < 4; p++)
            for (let i = 0; i < 4; i++)
                state.tokens.push({ p, i, loc: 'home', pos: -1, hi: i, sp: -1, fin: false });
    }
    initTokens();

    let cv, ctx;
    let selTok = null;
    let avail = [];

    // ----- Helpers -----
    function myTokens(p) { return state.tokens.filter(t => t.p === p); }

    function tokPos(tok) {
        if (tok.fin) return H_POS[tok.p][0];
        if (tok.loc === 'home') return H_POS[tok.p][tok.hi];
        if (tok.loc === 'track') return TRACK[tok.pos];
        if (tok.loc === 'stretch') return H_STRETCH[tok.p][tok.sp];
        return { x: 0, y: 0 };
    }

    function tokPP(tok) {
        const base = tokPos(tok);
        const same = state.tokens.filter(t =>
            t.p === tok.p && t.i !== tok.i &&
            t.loc === tok.loc && t.pos === tok.pos && t.sp === tok.sp
        );
        const n = same.length;
        return {
            x: base.x + (n * 8 - 8),
            y: base.y - 8 + n * 4
        };
    }

    // ----- SOUND (Web Audio) -----
    let actx = null;
    function initA() { if (!actx) actx = new(window.AudioContext || window.webkitAudioContext)(); }
    function tone(f, d, t = 'sine') {
        try {
            initA();
            const o = actx.createOscillator();
            const g = actx.createGain();
            o.type = t;
            o.frequency.value = f;
            g.gain.setValueAtTime(0.08, actx.currentTime);
            g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + d);
            o.connect(g);
            g.connect(actx.destination);
            o.start();
            o.stop(actx.currentTime + d);
        } catch (e) {}
    }
    const sd = () => { tone(300, 0.1, 'triangle');
        setTimeout(() => tone(400, 0.1, 'triangle'), 50); };
    const sm = () => tone(500, 0.08);
    const sc = () => { tone(200, 0.15, 'sawtooth');
        setTimeout(() => tone(400, 0.15, 'sawtooth'), 100); };
    const sv = () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.2), i * 150));

    // ===== BOARD DRAWING =====
    function draw() {
        const W = cv.width,
            H = cv.height;
        ctx.clearRect(0, 0, W, H);
        const dark = !document.body.classList.contains('light');
        ctx.fillStyle = dark ? '#2c3e50' : '#f5f0e1';
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = '#8B4513';
        ctx.lineWidth = 3;
        ctx.strokeRect(2, 2, W - 4, H - 4);

        // Draw 4 arms
        const armW = CELL * 3,
            armL = 162;
        ctx.save();
        // top arm (Green)
        ctx.fillStyle = PLAYERS[GREEN].l;
        ctx.fillRect(CX - armW / 2, CY - armL - CELL, armW, armL + CELL);
        // bottom arm (Red)
        ctx.fillStyle = PLAYERS[RED].l;
        ctx.fillRect(CX - armW / 2, CY + CELL, armW, armL + CELL);
        // left arm (Yellow)
        ctx.fillStyle = PLAYERS[YELLOW].l;
        ctx.fillRect(CX - armL - CELL, CY - armW / 2, armL + CELL, armW);
        // right arm (Blue)
        ctx.fillStyle = PLAYERS[BLUE].l;
        ctx.fillRect(CX + CELL, CY - armW / 2, armL + CELL, armW);

        const hCorners = [
            { x: 2, y: 324 },   // Red BL
            { x: 324, y: 324 }, // Blue BR
            { x: 324, y: 2 },   // Green TR
            { x: 2, y: 2 }      // Yellow TL
        ];
        for (let i = 0; i < 4; i++) {
            const hc = hCorners[i];
            const sz = 216;
            ctx.fillStyle = PLAYERS[i].l;
            ctx.fillRect(hc.x, hc.y, sz, sz);
            ctx.fillStyle = PLAYERS[i].c;
            ctx.globalAlpha = 0.12;
            ctx.fillRect(hc.x + 8, hc.y + 8, sz - 16, sz - 16);
            ctx.globalAlpha = 1;

            // Home circles
            for (const hp of H_POS[i]) {
                ctx.beginPath();
                ctx.arc(hp.x, hp.y, 14, 0, Math.PI * 2);
                ctx.fillStyle = PLAYERS[i].c;
                ctx.fill();
                ctx.strokeStyle = 'rgba(0,0,0,0.3)';
                ctx.lineWidth = 2;
                ctx.stroke();
            }
        }
        ctx.restore();

        // Draw track cells
        for (let i = 0; i < 52; i++) {
            const p = TRACK[i];
            ctx.fillStyle = SAFE.includes(i) ? '#FFD700' : '#faf3e0';
            if (START.includes(i)) {
                const pi = START.indexOf(i);
                ctx.fillStyle = PLAYERS[pi].c;
                ctx.globalAlpha = 0.25;
                ctx.fillRect(p.x - CELL / 2 + 1, p.y - CELL / 2 + 1, CELL - 2, CELL - 2);
                ctx.globalAlpha = 1;
                ctx.fillStyle = '#faf3e0';
            }
            ctx.fillRect(p.x - CELL / 2 + 1, p.y - CELL / 2 + 1, CELL - 2, CELL - 2);
            ctx.strokeStyle = 'rgba(0,0,0,0.12)';
            ctx.lineWidth = 1;
            ctx.strokeRect(p.x - CELL / 2 + 1, p.y - CELL / 2 + 1, CELL - 2, CELL - 2);

            if (SAFE.includes(i)) {
                ctx.fillStyle = '#FFD700';
                ctx.globalAlpha = 0.5;
                ctx.beginPath();
                ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
                if (START.includes(i)) {
                    const pi = START.indexOf(i);
                    ctx.fillStyle = PLAYERS[pi].c;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        // Draw home stretches
        for (let p = 0; p < 4; p++) {
            for (let s = 0; s < 6; s++) {
                const pos = H_STRETCH[p][s];
                ctx.fillStyle = PLAYERS[p].l;
                ctx.fillRect(pos.x - CELL / 2 + 1, pos.y - CELL / 2 + 1, CELL - 2, CELL - 2);
                ctx.strokeStyle = PLAYERS[p].c;
                ctx.lineWidth = 2;
                ctx.strokeRect(pos.x - CELL / 2 + 1, pos.y - CELL / 2 + 1, CELL - 2, CELL - 2);
            }
        }

        // Center
        ctx.fillStyle = dark ? '#1a1a2e' : '#2c3e50';
        ctx.beginPath();
        ctx.arc(CX, CY, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f1c40f';
        ctx.font = 'bold 28px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', CX, CY);

        drawTokens();
        drawHighlight();
    }

    function drawTokens() {
        for (const t of state.tokens) {
            if (t.fin) continue;
            drawOne(t);
        }
    }

    function drawOne(tok) {
        const pos = tokPP(tok);
        const c = PLAYERS[tok.p].c;
        const sel = selTok === tok;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.3)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 2;
        const grd = ctx.createRadialGradient(pos.x - 3, pos.y - 3, 2, pos.x, pos.y, 13);
        grd.addColorStop(0, '#fff');
        grd.addColorStop(0.3, c);
        grd.addColorStop(1, PLAYERS[tok.p].d);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 11, 0, Math.PI * 2);
        ctx.fillStyle = grd;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = sel ? '#fff' : 'rgba(0,0,0,0.4)';
        ctx.lineWidth = sel ? 3 : 1.5;
        ctx.stroke();
        if (sel) {
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 2;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, 16, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(PLAYERS[tok.p].name[0], pos.x, pos.y + 0.5);
        ctx.restore();
    }

    function drawHighlight() {
        const p = state.currentPlayer;
        const pos = H_POS[p][0];
        ctx.save();
        ctx.strokeStyle = PLAYERS[p].c;
        ctx.lineWidth = 3;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 20, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
    }

    // ===== DICE =====
    function showDice(v) {
        const el = document.getElementById('diceFace');
        const ch = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
        el.textContent = ch[v] || v;
        el.classList.add('shake');
        setTimeout(() => el.classList.remove('shake'), 300);
    }

    // ===== GAME LOGIC =====
    function roll() {
        if (state.phase !== 'waiting' || state.over) return;
        if (state.ai[state.currentPlayer]) return;
        state.phase = 'rolling';
        document.getElementById('mainRollBtn').disabled = true;
        let n = 0;
        const int = setInterval(() => {
            showDice(Math.floor(Math.random() * 6) + 1);
            n++;
            if (n >= 10) {
                clearInterval(int);
                const v = Math.floor(Math.random() * 6) + 1;
                state.dice = v;
                showDice(v);
                sd();
                afterRoll(v);
            }
        }, 60);
    }

    function afterRoll(v) {
        document.getElementById('diceResult').textContent = `Rolled: ${v}`;
        log(`${PLAYERS[state.currentPlayer].name} rolled ${v}`);
        state.phase = 'moving';
        state.captured = false;
        avail = getMoves(myTokens(state.currentPlayer), v);
        if (avail.length === 0) {
            log(`${PLAYERS[state.currentPlayer].name}: No valid moves`);
            setTimeout(() => endTurn(), 500);
            return;
        }
        if (avail.length === 1 && !state.ai[state.currentPlayer]) {
            doMove(avail[0]);
            return;
        }
        if (state.ai[state.currentPlayer]) {
            setTimeout(() => aiMove(), 300);
            return;
        }
        selTok = null;
        updateUI();
        draw();
    }

    // Distance from currentPos forward to target (0-51)
    function fwdDist(from, to) { return (to - from + 52) % 52; }

    function getMoves(tokens, v) {
        const moves = [];
        const p = state.currentPlayer;
        const entry = H_ENT[p];

        for (const tok of tokens) {
            if (tok.fin) continue;

            // CAN BRING OUT?
            if (tok.loc === 'home' && v === 6) {
                const start = START[p];
                if (!blockedOwn(tok, start)) {
                    moves.push({ tok, act: 'enter', pos: start });
                }
                continue;
            }

            if (tok.loc === 'track') {
                const distToEntry = fwdDist(tok.pos, entry);
                const willReachEntry = v >= distToEntry;

                if (willReachEntry) {
                    const intoStretch = v - distToEntry;
                    if (intoStretch < 6) {
                        // entering stretch at position intoStretch
                        if (!blockedStretch(p, intoStretch)) {
                            moves.push({ tok, act: 'stretch', pos: intoStretch });
                        }
                    } else if (intoStretch === 6) {
                        // finishes!
                        moves.push({ tok, act: 'finish' });
                    }
                    // if intoStretch > 6, cannot (need exact roll)
                } else {
                    // just move on track
                    const np = (tok.pos + v) % 52;
                    if (!blockedOwn(tok, np)) {
                        moves.push({ tok, act: 'move', pos: np });
                    }
                }
                continue;
            }

            if (tok.loc === 'stretch') {
                const ns = tok.sp + v;
                if (ns < 6) {
                    moves.push({ tok, act: 'adv', pos: ns });
                } else if (ns === 6) {
                    moves.push({ tok, act: 'finish' });
                }
                continue;
            }
        }
        return moves;
    }

    function blockedOwn(tok, pos) {
        return myTokens(tok.p).some(t => t.i !== tok.i && t.loc === 'track' && t.pos === pos);
    }

    function blockedStretch(p, sp) {
        return myTokens(p).some(t => t.loc === 'stretch' && t.sp === sp);
    }

    function doMove(m) {
        const tok = m.tok;
        sm();
        if (m.act === 'enter') {
            tok.loc = 'track';
            tok.pos = m.pos;
            log(`${PLAYERS[tok.p].name} enters track at ${m.pos}`);
        } else if (m.act === 'move') {
            const cap = checkCap(tok, m.pos);
            tok.pos = m.pos;
            if (cap) { sc();
                state.captured = true;
                log(`${PLAYERS[tok.p].name} CAPTURED!`); }
            log(`${PLAYERS[tok.p].name} → ${m.pos}`);
        } else if (m.act === 'stretch') {
            tok.loc = 'stretch';
            tok.sp = m.pos;
            tok.pos = H_ENT[tok.p];
            log(`${PLAYERS[tok.p].name} enters home stretch`);
        } else if (m.act === 'adv') {
            tok.sp = m.pos;
            log(`${PLAYERS[tok.p].name} advances in stretch`);
        } else if (m.act === 'finish') {
            tok.fin = true;
            tok.loc = 'home';
            state.scores[tok.p]++;
            log(`${PLAYERS[tok.p].name}'s token finished! 🎉`);
            sc();
            checkWin();
        }
        updateUI();
        draw();
    }

    function checkCap(tok, np) {
        if (SAFE.includes(np)) return false;
        for (const ot of state.tokens) {
            if (ot.p === tok.p) continue;
            if (ot.loc === 'track' && ot.pos === np) {
                ot.loc = 'home';
                ot.pos = -1;
                ot.hi = ot.i;
                ot.sp = -1;
                return true;
            }
        }
        return false;
    }

    function extraTurn() {
        log(`${PLAYERS[state.currentPlayer].name} gets another turn!`);
        state.phase = 'waiting';
        document.getElementById('mainRollBtn').disabled = state.ai[state.currentPlayer];
        updateUI();
        draw();
        if (state.ai[state.currentPlayer]) setTimeout(() => roll(), 500);
    }

    function autoMove(m) {
        doMove(m);
        setTimeout(() => {
            if (state.over) return;
            if (state.dice === 6 || state.captured) {
                extraTurn();
            } else {
                endTurn();
            }
        }, 300);
    }

    function endTurn() {
        state.phase = 'waiting';
        clearInterval(state.timerInt);
        let next = (state.currentPlayer + 1) % 4;
        let tries = 0;
        while (tries < 4) {
            if (state.tokens.filter(t => t.p === next && !t.fin).length > 0) break;
            next = (next + 1) % 4;
            tries++;
        }
        state.currentPlayer = next;
        state.dice = 0;
        selTok = null;
        avail = [];
        document.getElementById('mainRollBtn').disabled = state.ai[next];
        document.getElementById('diceResult').textContent = `${PLAYERS[next].name}'s turn`;
        document.getElementById('diceFace').textContent = '?';
        startTimer();
        updateUI();
        draw();
        if (!state.over && state.ai[next]) setTimeout(() => aTurn(), 500);
    }

    function startTimer() {
        clearInterval(state.timerInt);
        state.timer = 30;
        updTimer();
        state.timerInt = setInterval(() => {
            state.timer--;
            updTimer();
            if (state.timer <= 0 && !state.ai[state.currentPlayer] && state.phase === 'waiting') {
                log(`${PLAYERS[state.currentPlayer].name} ran out of time!`);
                endTurn();
            }
        }, 1000);
    }

    function updTimer() {
        const el = document.getElementById('turnTimer');
        if (el) el.textContent = state.timer;
    }

    function checkWin() {
        const fin = state.tokens.filter(t => t.fin);
        const pf = {};
        for (const t of fin) pf[t.p] = (pf[t.p] || 0) + 1;
        for (let p = 0; p < 4; p++) {
            if (pf[p] === 4 && !state.ranking.includes(p)) {
                state.ranking.push(p);
                if (!state.winner) {
                    state.winner = p;
                    state.over = true;
                    showWin(p);
                    sv();
                    confetti();
                    log(`${PLAYERS[p].name} WINS THE GAME! 🏆`);
                } else {
                    const rn = ['2nd', '3rd', '4th'];
                    log(`${PLAYERS[p].name} finishes ${rn[state.ranking.indexOf(p) - 1]}!`);
                }
            }
        }
    }

    function showWin(p) {
        document.getElementById('winnerName').textContent = `🏆 ${PLAYERS[p].name} Wins!`;
        document.getElementById('winnerDetails').textContent = 'All 4 tokens reached home!';
        document.getElementById('winModal').classList.remove('hidden');
    }

    function confetti() {
        const c = document.getElementById('confettiContainer');
        const colors = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#e67e22'];
        for (let i = 0; i < 80; i++) {
            const el = document.createElement('div');
            const s = Math.random() * 10 + 5;
            el.style.cssText = `
                position:absolute; width:${s}px; height:${s*0.6}px;
                background:${colors[i%colors.length]};
                left:${Math.random()*100}%; top:-20px;
                border-radius:2px;
                animation: confettiFall ${Math.random()*2+2}s ease-out ${Math.random()*2}s forwards;
                transform:rotate(${Math.random()*360}deg); opacity:1;
            `;
            c.appendChild(el);
            setTimeout(() => el.remove(), 5000);
        }
    }

    // ===== AI =====
    function aTurn() {
        if (state.over || !state.ai[state.currentPlayer]) return;
        state.phase = 'rolling';
        const v = Math.floor(Math.random() * 6) + 1;
        state.dice = v;
        showDice(v);
        sd();
        setTimeout(() => {
            document.getElementById('diceResult').textContent = `${PLAYERS[state.currentPlayer].name} rolled ${v}`;
            log(`${PLAYERS[state.currentPlayer].name} rolled ${v}`);
            aiMove();
        }, 500);
    }

    function aiMove() {
        const moves = getMoves(myTokens(state.currentPlayer), state.dice);
        if (moves.length === 0) {
            log(`${PLAYERS[state.currentPlayer].name}: No moves`);
            setTimeout(() => endTurn(), 300);
            return;
        }
        // Priority: finish > capture > safe > enter > stretch > advance > any
        const fin = moves.filter(m => m.act === 'finish');
        if (fin.length) { autoMove(fin[0]); return; }
        const cap = moves.filter(m => m.act === 'move' &&
            state.tokens.some(t => t.p !== state.currentPlayer && t.loc === 'track' && t.pos === m.pos));
        if (cap.length) { autoMove(cap[0]); return; }
        const saf = moves.filter(m => m.act === 'move' && SAFE.includes(m.pos));
        if (saf.length) { autoMove(saf[0]); return; }
        const ent = moves.filter(m => m.act === 'enter');
        if (ent.length && state.dice === 6) { autoMove(ent[0]); return; }
        const str = moves.filter(m => m.act === 'stretch');
        if (str.length) { autoMove(str[0]); return; }
        const adv = moves.filter(m => m.act === 'adv');
        if (adv.length) {
            // Advance the one closest to finish
            adv.sort((a, b) => b.pos - a.pos);
            autoMove(adv[0]);
            return;
        }
        // Furthest token first
        moves.sort((a, b) => (b.tok.pos || 0) - (a.tok.pos || 0));
        autoMove(moves[0]);
    }

    // ===== UI =====
    function updateUI() {
        const cur = state.currentPlayer;
        document.querySelectorAll('.player-card').forEach((el, i) => {
            el.classList.toggle('active', i === cur);
            const nh = state.tokens.filter(t => t.p === i && t.loc === 'home' && !t.fin).length;
            const nf = state.tokens.filter(t => t.p === i && t.fin).length;
            el.querySelector('.player-tokens-home').textContent = `${nf}/4 ✓`;
            const st = ['Waiting', 'Waiting', 'Waiting', 'Waiting'];
            if (state.over) {
                const r = state.ranking.indexOf(i) + 1;
                st[i] = ['🏆', '2nd', '3rd', '4th'][r - 1] || 'Done';
            }
            document.getElementById(`status-${i}`).textContent = st[i];
        });
        document.getElementById('turnIndicator').textContent =
            state.over ? `🏆 ${PLAYERS[state.winner].name} Wins!` :
            `${PLAYERS[cur].name}'s Turn`;
        const se = document.getElementById('scores');
        se.innerHTML = PLAYERS.map((p, i) =>
            `<div class="score-row"><span class="${['red','blue','green','yellow'][i]}-text">${p.name}:</span><span>${state.scores[i]}</span></div>`
        ).join('');
    }

    function log(msg) {
        const t = new Date().toLocaleTimeString();
        state.log.push({ msg, t });
        const el = document.getElementById('historyLog');
        el.innerHTML = state.log.slice(-50).reverse().map(l =>
            `<div>[${l.t}] ${l.msg}</div>`
        ).join('');
    }

    // ===== CANVAS CLICK =====
    function onClick(e) {
        if (state.over || state.phase !== 'moving' || state.ai[state.currentPlayer]) return;
        const r = cv.getBoundingClientRect();
        const sx = cv.width / r.width,
            sy = cv.height / r.height;
        const x = (e.clientX - r.left) * sx,
            y = (e.clientY - r.top) * sy;
        for (const tok of myTokens(state.currentPlayer).filter(t => !t.fin)) {
            const pos = tokPos(tok);
            if (Math.hypot(x - pos.x, y - pos.y) < 18) {
                const m = avail.find(a => a.tok === tok);
                if (m) autoMove(m);
                return;
            }
        }
    }

    // ===== SAVE / LOAD =====
    function save() {
        try {
            localStorage.setItem('ludo', JSON.stringify({
                tokens: state.tokens, cur: state.currentPlayer,
                scores: state.scores, rank: state.ranking,
                winner: state.winner, over: state.over, log: state.log.slice(-20),
                t: Date.now()
            }));
        } catch (e) {}
    }

    function load() {
        try {
            const d = localStorage.getItem('ludo');
            if (!d) return false;
            const p = JSON.parse(d);
            state.tokens = p.tokens;
            state.currentPlayer = p.cur;
            state.scores = p.scores || [0, 0, 0, 0];
            state.ranking = p.rank || [];
            state.winner = p.winner;
            state.over = p.over || false;
            state.log = p.log || [];
            state.phase = 'waiting';
            log('Game restored!');
            updateUI();
            draw();
            startTimer();
            return true;
        } catch (e) { return false; }
    }

    // ===== DARK MODE =====
    function toggleDM() {
        document.body.classList.toggle('light');
        document.getElementById('darkModeToggle').textContent =
            document.body.classList.contains('light') ? '☀️' : '🌙';
        draw();
    }

    // ===== INIT =====
    function restart() {
        clearInterval(state.timerInt);
        state.ranking = [];
        state.winner = null;
        state.over = false;
        state.log = [];
        state.scores = [0, 0, 0, 0];
        state.phase = 'waiting';
        state.dice = 0;
        document.getElementById('winModal').classList.add('hidden');
        document.getElementById('confettiContainer').innerHTML = '';
        initTokens();
        state.currentPlayer = 0;
        document.getElementById('mainRollBtn').disabled = state.ai[0];
        document.getElementById('diceResult').textContent = 'Roll the dice!';
        document.getElementById('diceFace').textContent = '?';
        document.getElementById('historyLog').innerHTML = '';
        updateUI();
        draw();
        startTimer();
        log('New game started! 🎲');
        if (state.ai[0]) setTimeout(() => aTurn(), 500);
    }

    function init() {
        cv = document.getElementById('boardCanvas');
        ctx = cv.getContext('2d');
        cv.width = BOARD;
        cv.height = BOARD;
        cv.addEventListener('click', onClick);
        document.getElementById('mainRollBtn').addEventListener('click', roll);
        document.getElementById('restartBtn').addEventListener('click', restart);
        document.getElementById('newGameBtn').addEventListener('click', () => {
            if (confirm('New game? Progress will be lost.')) restart();
        });
        document.getElementById('darkModeToggle').addEventListener('click', toggleDM);
        document.getElementById('winRestartBtn').addEventListener('click', restart);
        if (!load()) {
            updateUI();
            log('🎲 Ludo game started! Roll the dice.');
        }
        draw();
        startTimer();
        state.ai[0] = false;
        document.getElementById('mainRollBtn').disabled = false;
        window.addEventListener('beforeunload', save);
        window.addEventListener('resize', draw);
    }

    document.addEventListener('DOMContentLoaded', init);
    window.ludo = { state, TRACK, H_STRETCH, restart, roll };
})();
