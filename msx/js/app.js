/******************************************************************************
 * EDPLAY para TV (Media Station X) - Interaction Plugin
 * JavaScript ES5 simples, para funcionar também em TVs antigas.
 * Mesma lógica do app Android: painel (MAC + Chave), login Xtream, ao vivo,
 * filmes, séries, busca, favoritos, continuar assistindo e PIN +18.
 ******************************************************************************/
(function () {
    "use strict";

    var CFG = window.EDPLAY_CONFIG || {};
    var P = TVXInteractionPlugin;
    var APP = CFG.appName || "EDPLAY";
    var CHUNK = CFG.chunk || 48;
    var SECURE = window.location.protocol === "https:";
    var BASE = TVXTools.getAbsoluteUrl("plugin.html");
    var PROXY = CFG.proxyUrl ? TVXTools.getAbsoluteUrl(CFG.proxyUrl) : "";
    var IMG = TVXTools.getAbsoluteUrl("img/");
    var BG = IMG + "fundo.jpg";
    var HOST = window.location.host;
    var TIMEOUT = 25000;
    var KIND_ICON = { live: "live-tv", movie: "movie", series: "video-library" };
    var SEC_NAME = { live: "TV ao vivo", movie: "Filmes", series: "Séries" };

    /* ---------------------------------------------------------------------- */
    /* Ferramentas                                                            */
    /* ---------------------------------------------------------------------- */
    function each(list, fn) {
        if (list) {
            for (var i = 0; i < list.length; i++) {
                if (fn(list[i], i) === false) break;
            }
        }
    }
    function isArr(x) {
        return Object.prototype.toString.call(x) === "[object Array]";
    }
    function toArray(x) {
        if (isArr(x)) return x;
        var out = [];
        if (x && typeof x === "object") {
            for (var k in x) {
                if (Object.prototype.hasOwnProperty.call(x, k)) out.push(x[k]);
            }
        }
        return out;
    }
    function str(x) {
        return x === null || x === undefined ? "" : String(x);
    }
    /* Texto vindo do servidor: as chaves { } são comandos do MSX, então trocamos por ( ) */
    function txt(x) {
        return str(x).replace(/\{/g, "(").replace(/\}/g, ")");
    }
    function merge(a, b) {
        var o = {}, k;
        for (k in a) o[k] = a[k];
        for (k in b) o[k] = b[k];
        return o;
    }
    function req(id) {
        return "request:interaction:" + id + "@" + BASE;
    }
    function commit(d) {
        return { action: "interaction:commit", data: d };
    }
    function pad2(n) {
        return n < 10 ? "0" + n : String(n);
    }
    function fmtDate(sec) {
        var n = parseInt(sec, 10);
        if (!n) return "";
        var d = new Date(n * 1000);
        return pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1) + "/" + d.getFullYear();
    }
    function daysLeft(sec) {
        var n = parseInt(sec, 10);
        if (!n) return null;
        return Math.ceil((n * 1000 - new Date().getTime()) / 86400000);
    }
    function norm(s) {
        s = str(s).toLowerCase();
        var from = "áàâãäéèêëíìîïóòôõöúùûüçñ", to = "aaaaaeeeeiiiiooooouuuucn", out = "";
        for (var i = 0; i < s.length; i++) {
            var p = from.indexOf(s.charAt(i));
            out += p >= 0 ? to.charAt(p) : s.charAt(i);
        }
        return out;
    }
    function b64text(s) {
        try {
            return decodeURIComponent(escape(window.atob(str(s))));
        } catch (e) {
            return str(s);
        }
    }
    function warnUser(msg) {
        P.warn(msg);
    }

    /* ---------------------------------------------------------------------- */
    /* Armazenamento na TV                                                     */
    /* ---------------------------------------------------------------------- */
    var store = TVXServices.storage;
    function sget(k, def) {
        try {
            var v = store.getFullStr("edplay." + k, null);
            return v ? JSON.parse(v) : def;
        } catch (e) {
            return def;
        }
    }
    function sset(k, v) {
        try {
            store.set("edplay." + k, JSON.stringify(v));
        } catch (e) { /* sem espaço: ignora */ }
    }
    function sdel(k) {
        try {
            store.remove("edplay." + k);
        } catch (e) { /* ignora */ }
    }

    /* ---------------------------------------------------------------------- */
    /* Rede                                                                    */
    /* ---------------------------------------------------------------------- */
    /* cb(erro, json, status). erro.net = sem conexão (ou bloqueado pelo navegador). */
    function http(method, url, body, type, timeout, cb, raw) {
        var done = false, x;
        function finish(err, data, status) {
            if (done) return;
            done = true;
            cb(err, data, status);
        }
        try {
            x = new XMLHttpRequest();
            x.open(method, url, true);
            if (body !== null && type) x.setRequestHeader("Content-Type", type);
            x.timeout = timeout || TIMEOUT;
            x.ontimeout = function () {
                finish({ net: true, message: "O servidor demorou para responder. Verifique sua internet." });
            };
            x.onerror = function () {
                finish({ net: true, message: "Sem conexão com o servidor. Verifique sua internet." });
            };
            x.onload = function () {
                var text = x.responseText || "";
                if (raw) {
                    if (x.status >= 200 && x.status < 300) finish(null, text, x.status);
                    else finish({ status: x.status, message: "O servidor respondeu com erro " + x.status + "." }, null, x.status);
                    return;
                }
                var json = null;
                try {
                    json = text ? JSON.parse(text) : null;
                } catch (e) {
                    var snip = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "").slice(0, 80);
                    finish({ status: x.status, bad: true, message: "Resposta inválida do servidor (código " + x.status + ")." + (snip ? " \"" + snip + "\"" : "") }, null, x.status);
                    return;
                }
                if (x.status >= 200 && x.status < 300) finish(null, json, x.status);
                else finish({ status: x.status, body: json, message: (json && json.message) || ("Erro " + x.status) }, json, x.status);
            };
            x.send(body);
        } catch (e) {
            finish({ net: true, message: "Sem conexão com o servidor." });
        }
    }
    function viaProxy(payload, cb, raw) {
        if (!PROXY) {
            cb({ net: true, message: "Sem conexão com o servidor." });
            return;
        }
        http("POST", PROXY, JSON.stringify(payload), "text/plain;charset=UTF-8", 45000, cb, raw);
    }

    /* ---------------------------------------------------------------------- */
    /* Aparelho (MAC + Chave) - igual ao Android, mas usando o ID do MSX       */
    /* ---------------------------------------------------------------------- */
    var device = null;
    var platform = "default";
    function loadIdentity(cb) {
        P.requestData("info", function (data) {
            var info = (data && data.info) || {};
            platform = str(info.platform) || "default";
            var seed = str(info.id);
            if (!seed) {
                seed = sget("seed", "");
                if (!seed) {
                    seed = TVXTools.createKey ? TVXTools.createKey(32) : String(Math.random()).slice(2) + String(new Date().getTime());
                    sset("seed", seed);
                }
            }
            var hash = edplaySha256("mgplay:msx:" + seed);
            var hex = hash.slice(0, 12).toUpperCase();
            device = {
                mac: hex.match(/.{2}/g).join(":"),
                key: String(parseInt(hash.slice(12, 20), 16) % 900000 + 100000),
                model: "MSX " + platform,
                version: CFG.version || "1.0.0"
            };
            cb();
        });
    }

    /* ---------------------------------------------------------------------- */
    /* Painel                                                                  */
    /* ---------------------------------------------------------------------- */
    var panelVia = sget("pvia", null) || (PROXY ? "proxy" : null);
    function panelCall(action, extra, cb) {
        var body = merge({ action: action, mac: device.mac, key: device.key, model: device.model, version: device.version }, extra || {});
        var json = JSON.stringify(body);
        function handle(err, data) {
            if (err && err.body && err.body.error) {
                cb({ message: err.body.message || "Erro no painel.", code: err.body.error });
            } else {
                cb(err, data);
            }
        }
        function direct(next) {
            http("POST", CFG.panelUrl, json, "application/json", TIMEOUT, function (err, data) {
                if (err && (err.net || err.bad) && next) {
                    next();
                } else {
                    if (!err && panelVia !== "direct") sset("pvia", panelVia = "direct");
                    handle(err, data);
                }
            });
        }
        function proxy(next) {
            viaProxy({ t: "panel", body: body }, function (err, data) {
                if (err && (err.net || err.bad || err.status === 404) && next) {
                    next();
                } else {
                    if (!err && panelVia !== "proxy") sset("pvia", panelVia = "proxy");
                    handle(err, data);
                }
            });
        }
        if (panelVia === "proxy") proxy(function () { direct(null); });
        else direct(PROXY ? function () { proxy(null); } : null);
    }
    function canWatch(d) {
        return !(d && d.device && d.device.state === "blocked");
    }

    /* ---------------------------------------------------------------------- */
    /* Controle parental (PIN +18) - igual ao Android                         */
    /* ---------------------------------------------------------------------- */
    var ADULT_RE = /(\bx{3}\b|\badult[oa]?s?\b|\+\s?18\b|\b18\s?\+|\[18\]|\(18\)|porn|er[oó]tic|playboy|brazzers|hustler|redlight|venus\s?tv|\bsex(o|y)?\b|sensual|\bhot\s?(tv|club)\b|private\s?(tv|gold))/i;
    var parental = sget("parental", { locked: true, pin: "0000" });
    var tempUnlock = false;
    function isAdult(name) {
        return !!name && ADULT_RE.test(name);
    }
    function locked() {
        return parental.locked !== false && !tempUnlock;
    }
    function saveParental() {
        sset("parental", parental);
    }

    /* ---------------------------------------------------------------------- */
    /* Fontes de conteúdo: Xtream e lista M3U                                 */
    /* ---------------------------------------------------------------------- */
    var prefs = sget("prefs", { player: "auto", live: "m3u8" });
    function savePrefs() {
        sset("prefs", prefs);
    }

    function Xtream(server, username, password) {
        var self = this;
        var base = str(server).replace(/\/+$/, "");
        var cache = {};
        var via = sget("xvia", null);
        var mixed = SECURE && /^http:/i.test(base);
        self.kind = "xtream";
        self.username = username;

        function api(params, cb, useCache) {
            var q = "username=" + encodeURIComponent(username) + "&password=" + encodeURIComponent(password);
            var key = "", k;
            for (k in params) {
                if (params[k] !== null && params[k] !== undefined && params[k] !== "") {
                    key += "&" + k + "=" + encodeURIComponent(params[k]);
                }
            }
            q += key;
            if (useCache !== false && cache[key]) {
                cb(null, cache[key]);
                return;
            }
            function ok(data) {
                if (useCache !== false) cache[key] = data;
                cb(null, data);
            }
            /* Caminhos possíveis, em ordem. O que funcionar fica guardado para a próxima vez. */
            var httpsBase = base.replace(/^http:/i, "https:").replace(/:80(\/|$)/, "$1");
            var fails = [];
            function describe(name, err) {
                return name + ": " + (err.net ? "sem resposta" : "erro " + (err.status || "?"));
            }
            function tryDirect(url, name, next) {
                http("GET", url + "/player_api.php?" + q, null, null, 45000, function (err, data) {
                    if (err) {
                        fails.push(describe(name, err));
                        next();
                    } else {
                        if (via !== name) sset("xvia", via = name);
                        ok(data);
                    }
                });
            }
            function tryProxy(next) {
                if (!PROXY) return next();
                var p = { username: username, password: password };
                for (k in params) p[k] = params[k];
                viaProxy({ t: "x", server: base, q: p }, function (err, data) {
                    if (err) {
                        fails.push(describe("ponte", err));
                        next();
                    } else {
                        if (via !== "ponte") sset("xvia", via = "ponte");
                        ok(data);
                    }
                });
            }
            var steps = [];
            if (!mixed) steps.push({ n: "direto", f: function (n) { tryDirect(base, "direto", n); } });
            if (/^http:/i.test(base)) steps.push({ n: "https", f: function (n) { tryDirect(httpsBase, "https", n); } });
            steps.push({ n: "ponte", f: tryProxy });
            /* começa pelo caminho que funcionou da última vez */
            for (var s1 = 1; s1 < steps.length; s1++) {
                if (steps[s1].n === via) steps.unshift(steps.splice(s1, 1)[0]);
            }
            var i = 0;
            function run() {
                if (i >= steps.length) {
                    cb({ message: "O servidor não respondeu (" + fails.join("; ") + "). Confira usuário e senha ou fale com o suporte." });
                    return;
                }
                steps[i++].f(run);
            }
            run();
        }

        self.clearCache = function () {
            cache = {};
        };
        self.login = function (cb) {
            api({}, function (err, r) {
                if (err) return cb(err);
                var u = r && r.user_info;
                if (!u || Number(u.auth) !== 1) return cb({ message: "Usuário ou senha incorretos." });
                if (u.status && u.status !== "Active") {
                    var map = { Expired: "Sua assinatura venceu.", Banned: "Sua conta foi bloqueada.", Disabled: "Sua conta está desativada." };
                    return cb({ message: map[u.status] || ("Conta " + u.status + ".") });
                }
                cb(null, u);
            }, false);
        };
        var CAT_ACTION = { live: "get_live_categories", movie: "get_vod_categories", series: "get_series_categories" };
        var LIST_ACTION = { live: "get_live_streams", movie: "get_vod_streams", series: "get_series" };
        self.cats = function (kind, cb) {
            api({ action: CAT_ACTION[kind] }, function (err, r) {
                if (err) return cb(err);
                var out = [];
                each(toArray(r), function (c) {
                    out.push({ id: str(c.category_id), name: txt(c.category_name) });
                });
                cb(null, out);
            });
        };
        self.list = function (kind, catId, cb) {
            api({ action: LIST_ACTION[kind], category_id: catId || null }, function (err, r) {
                if (err) return cb(err);
                var out = [];
                each(toArray(r), function (s) {
                    if (kind === "series") {
                        out.push({ id: s.series_id, name: txt(s.name), icon: s.cover || null, cat: str(s.category_id), added: parseInt(s.last_modified, 10) || 0, year: txt(s.year || s.releaseDate || s.release_date).slice(0, 4), rating: txt(s.rating) });
                    } else {
                        out.push({ id: s.stream_id, num: s.num, name: txt(s.name), icon: s.stream_icon || null, cat: str(s.category_id), ext: s.container_extension || "mp4", added: parseInt(s.added, 10) || 0, year: txt(s.year || s.releaseDate || s.release_date).slice(0, 4), rating: kind === "live" ? "" : txt(s.rating) });
                    }
                });
                cb(null, out);
            });
        };
        self.vodInfo = function (id, cb) {
            api({ action: "get_vod_info", vod_id: id }, function (err, r) {
                if (err) return cb(err);
                var i = (r && r.info) || {}, m = (r && r.movie_data) || {};
                var bd = i.backdrop_path;
                cb(null, {
                    name: txt(i.name || m.name),
                    plot: txt(i.plot || i.description),
                    genre: txt(i.genre),
                    year: txt(i.releasedate || i.release_date || i.year).slice(0, 4),
                    rating: txt(i.rating),
                    duration: txt(i.duration),
                    cover: i.movie_image || i.cover_big || null,
                    backdrop: isArr(bd) ? bd[0] : (bd || null),
                    ext: m.container_extension || "mp4"
                });
            });
        };
        self.seriesInfo = function (id, cb) {
            api({ action: "get_series_info", series_id: id }, function (err, r) {
                if (err) return cb(err);
                var i = (r && r.info) || {};
                var seasons = [];
                var eps = r && r.episodes;
                var nums = [];
                for (var k in eps) {
                    if (Object.prototype.hasOwnProperty.call(eps, k)) nums.push(k);
                }
                nums.sort(function (a, b) { return Number(a) - Number(b); });
                each(nums, function (n) {
                    var list = [];
                    each(toArray(eps[n]), function (e) {
                        var ei = e.info || {};
                        list.push({ id: e.id, n: parseInt(e.episode_num, 10) || list.length + 1, title: txt(e.title), ext: e.container_extension || "mp4", img: ei.movie_image || null });
                    });
                    list.sort(function (a, b) { return a.n - b.n; });
                    seasons.push({ n: Number(n), eps: list });
                });
                cb(null, { name: txt(i.name), plot: txt(i.plot), genre: txt(i.genre), year: txt(i.releaseDate || i.release_date).slice(0, 4), rating: txt(i.rating), cover: i.cover || null, seasons: seasons });
            });
        };
        self.epg = function (id, cb) {
            api({ action: "get_short_epg", stream_id: id, limit: 2 }, function (err, r) {
                var list = [];
                if (!err) {
                    each(r && r.epg_listings, function (e) {
                        list.push({ title: txt(b64text(e.title)), start: parseInt(e.start_timestamp, 10) || 0, end: parseInt(e.stop_timestamp, 10) || 0 });
                    });
                }
                cb(null, list);
            }, false);
        };
        function enc(s) {
            return encodeURIComponent(s);
        }
        self.url = function (kind, id, ext) {
            if (kind === "live") return base + "/live/" + enc(username) + "/" + enc(password) + "/" + id + "." + (prefs.live === "ts" ? "ts" : "m3u8");
            if (kind === "movie") return base + "/movie/" + enc(username) + "/" + enc(password) + "/" + id + "." + (ext || "mp4");
            return base + "/series/" + enc(username) + "/" + enc(password) + "/" + id + "." + (ext || "mp4");
        };
    }

    /* Lista M3U comum (cadastrada no painel ou a lista de demonstração) */
    function M3u(listUrl) {
        var self = this;
        var entries = [], byId = {};
        self.kind = "m3u";
        self.username = "Lista M3U";
        function attr(line, key) {
            var m = line.match(new RegExp(key + "=\"([^\"]*)\"", "i"));
            return m ? m[1] : null;
        }
        function parse(text) {
            var lines = str(text).split(/\r?\n/), info = null;
            entries = [];
            byId = {};
            each(lines, function (raw) {
                var line = raw.replace(/^\s+|\s+$/g, "");
                if (!line) return;
                if (line.indexOf("#EXTINF") === 0) {
                    info = line;
                    return;
                }
                if (line.charAt(0) === "#") return;
                if (info) {
                    var comma = info.indexOf(",", Math.max(0, info.lastIndexOf("\"")));
                    var name = (comma >= 0 ? info.slice(comma + 1) : "").replace(/^\s+|\s+$/g, "") || attr(info, "tvg-name") || "Sem nome";
                    var vod = /\/(movie|series)\//i.test(line) || /\.(mp4|mkv|avi|mov|webm)(\?|$)/i.test(line);
                    var e = { id: entries.length + 1, name: txt(name), icon: attr(info, "tvg-logo"), cat: (vod ? "movie:" : "live:") + (attr(info, "group-title") || "Outros"), url: line, kind: vod ? "movie" : "live", ext: "mp4", added: entries.length + 1 };
                    entries.push(e);
                    byId[e.id] = e;
                    info = null;
                }
            });
        }
        self.clearCache = function () { /* a lista fica na memória */ };
        self.login = function (cb) {
            function got(err, text) {
                if (err) return cb({ message: "Não foi possível baixar a lista M3U. Verifique o link no painel." });
                parse(text);
                if (!entries.length) return cb({ message: "A lista M3U está vazia ou em formato inválido." });
                cb(null, { username: self.username, status: "Active", exp_date: null, auth: 1 });
            }
            var mixed = SECURE && /^http:/i.test(listUrl);
            if (mixed) {
                viaProxy({ t: "m3u", url: listUrl }, got, true);
            } else {
                http("GET", listUrl, null, null, 60000, function (err, text) {
                    if (err && PROXY) viaProxy({ t: "m3u", url: listUrl }, got, true);
                    else got(err, text);
                }, true);
            }
        };
        self.cats = function (kind, cb) {
            var seen = {}, out = [];
            each(entries, function (e) {
                if (e.kind === kind && !seen[e.cat]) {
                    seen[e.cat] = true;
                    out.push({ id: e.cat, name: txt(e.cat.replace(/^(live|movie):/, "")) });
                }
            });
            cb(null, out);
        };
        self.list = function (kind, catId, cb) {
            var out = [];
            each(entries, function (e) {
                if (e.kind === kind && (!catId || e.cat === catId)) out.push(e);
            });
            cb(null, out);
        };
        self.vodInfo = function (id, cb) {
            var e = byId[id] || {};
            cb(null, { name: e.name || "", plot: "", genre: "", year: "", rating: "", duration: "", cover: e.icon || null, backdrop: null, ext: "mp4" });
        };
        self.seriesInfo = function (id, cb) {
            cb(null, { name: "", plot: "", seasons: [] });
        };
        self.epg = function (id, cb) {
            cb(null, []);
        };
        self.url = function (kind, id) {
            return (byId[id] && byId[id].url) || "";
        };
    }

    /* ---------------------------------------------------------------------- */
    /* Sessão (igual ao session.tsx do Android)                                */
    /* ---------------------------------------------------------------------- */
    var S = { phase: "loading", message: "", panel: null, src: null, user: null };
    var booted = false, booting = false, waiting = [];
    var pollTimer = null, lastSig = "";

    function isDemo(u, p) {
        return str(u).toLowerCase().replace(/^\s+|\s+$/g, "") === "demo" && str(p).replace(/^\s+|\s+$/g, "") === "edplay";
    }
    function tryLogin(server, u, p, cb) {
        var src = isDemo(u, p) ? new M3u(CFG.demoM3u) : new Xtream(server, u, p);
        src.login(function (err, info) {
            if (err) return cb(err);
            S.src = src;
            S.user = info;
            cb(null);
        });
    }
    function applyPanel(d, cb) {
        S.panel = d;
        if (d.maintenance) {
            S.phase = "maintenance";
            return cb();
        }
        if (!canWatch(d)) {
            S.phase = "activation";
            return cb();
        }
        if (d.playlist && d.playlist.type === "m3u" && d.playlist.url) {
            var m = new M3u(d.playlist.url);
            return m.login(function (err, info) {
                if (err) {
                    S.phase = "error";
                    S.message = err.message;
                } else {
                    S.src = m;
                    S.user = info;
                    S.phase = "main";
                }
                cb();
            });
        }
        var creds = d.credentials || sget("login", null);
        if (!d.server && !(creds && isDemo(creds.username, creds.password))) {
            S.phase = "login";
            S.message = creds ? "O revendedor ainda não cadastrou o servidor." : "";
            if (!creds) S.message = "O revendedor ainda não cadastrou o servidor.";
            return cb();
        }
        if (!creds) {
            S.phase = "login";
            S.message = "";
            return cb();
        }
        tryLogin(d.server || "", creds.username, creds.password, function (err) {
            if (err) {
                S.phase = "login";
                S.message = err.message;
            } else {
                S.phase = "main";
            }
            cb();
        });
    }
    function boot(cb) {
        if (booted) return cb();
        waiting.push(cb);
        if (booting) return;
        booting = true;
        function finish() {
            booted = true;
            booting = false;
            var list = waiting;
            waiting = [];
            each(list, function (fn) { fn(); });
            startPolling();
        }
        function go() {
            loadIdentity(function () {
                panelCall("init", null, function (err, d) {
                    if (err) {
                        S.phase = "error";
                        S.message = err.message || "Não foi possível conectar.";
                        if (err.code === "key_mismatch") S.message += " Fale com o suporte e informe o MAC " + device.mac + ".";
                        return finish();
                    }
                    applyPanel(d, finish);
                });
            });
        }
        if (store.isReady && !store.isReady() && store.onReady) store.onReady(go);
        else go();
    }
    /* Na tela de login/ativação: se o revendedor liberar o aparelho no painel, entra sozinho */
    function startPolling() {
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = null;
        if (S.phase !== "login" && S.phase !== "activation") return;
        pollTimer = setInterval(function () {
            panelCall("init", null, function (err, d) {
                if (err || !d) return;
                var sig = JSON.stringify([d.server, d.credentials, d.playlist && d.playlist.url, d.device && d.device.state]);
                var ready = (d.credentials || (d.playlist && d.playlist.url)) && canWatch(d) && !d.maintenance;
                var unblocked = S.phase === "activation" && canWatch(d);
                if ((ready || unblocked) && sig !== lastSig) {
                    lastSig = sig;
                    clearInterval(pollTimer);
                    pollTimer = null;
                    P.executeAction("reload");
                }
            });
        }, 6000);
    }

    /* ---------------------------------------------------------------------- */
    /* Favoritos e "Continuar assistindo"                                     */
    /* ---------------------------------------------------------------------- */
    function favs() {
        return sget("favs", []);
    }
    function isFav(k, id) {
        var f = false;
        each(favs(), function (x) {
            if (x.k === k && String(x.id) === String(id)) {
                f = true;
                return false;
            }
        });
        return f;
    }
    function toggleFav(item) {
        var list = favs(), out = [], removed = false;
        each(list, function (x) {
            if (x.k === item.k && String(x.id) === String(item.id)) removed = true;
            else out.push(x);
        });
        if (!removed) out.unshift({ k: item.k, id: item.id, name: item.name, icon: item.icon || null, ext: item.ext || null });
        sset("favs", out.slice(0, 200));
        P.success(removed ? "Removido dos favoritos." : "Adicionado aos favoritos.");
    }
    function addHistory(h) {
        if (!h || !h.k) return;
        var out = [h];
        each(sget("hist", []), function (x) {
            if (!(x.k === h.k && String(x.id) === String(h.id)) && !(h.sid && x.sid === h.sid)) out.push(x);
        });
        sset("hist", out.slice(0, 24));
    }
    function favOptions(item) {
        var on = isFav(item.k, item.id);
        return {
            headline: item.name,
            items: [merge({
                type: "button",
                layout: "0,0,8,1",
                icon: on ? "star-border" : "star",
                label: on ? "Remover dos favoritos" : "Adicionar aos favoritos"
            }, { action: "[back|interaction:commit]", data: { a: "fav", item: item } })]
        };
    }

    /* ---------------------------------------------------------------------- */
    /* Vídeo                                                                    */
    /* ---------------------------------------------------------------------- */
    function useHls() {
        if (prefs.player === "hls") return true;
        if (prefs.player === "native") return false;
        /* Navegador (versão web): "default" ou "...-detected". TVs e celulares tocam HLS sozinhos. */
        return platform === "default" || /-detected$/.test(platform) || platform === "win" || platform === "uwp" || platform === "hbbtv" || platform === "hbbtvop";
    }
    function videoAction(url, kind) {
        if (kind === "live" && /\.m3u8(\?|$)/i.test(url) && useHls()) {
            return "video:plugin:" + window.location.protocol + "//msx.benzac.de/plugins/hls.html?url=" + encodeURIComponent(url);
        }
        return "video:" + url;
    }
    /* Propriedades comuns: Voltar para o vídeo de verdade e o histórico */
    function videoProps(h, resumeKey) {
        var p = { "trigger:back": "player:stop" };
        if (resumeKey) p["resume:key"] = resumeKey;
        if (h && !isAdult(h.name)) p["edplay:h"] = JSON.stringify(h);
        return p;
    }

    /* ---------------------------------------------------------------------- */
    /* Telas simples                                                            */
    /* ---------------------------------------------------------------------- */
    function messageContent(title, lines, buttons) {
        var items = [{
            type: "default",
            layout: "0,0,12," + (buttons && buttons.length ? 4 : 6),
            color: "msx-glass",
            headline: title,
            text: lines
        }];
        each(buttons, function (b, i) {
            items.push(merge({ type: "button", layout: (i * 4) + ",5,4,1" }, b));
        });
        return { type: "pages", headline: title, pages: [{ items: items }] };
    }
    function errorContent(msg) {
        return messageContent("Algo deu errado", [txt(msg || "Erro desconhecido."), "", "Verifique sua internet e tente de novo."], [
            { icon: "refresh", label: "Tentar de novo", action: "reload:content" }
        ]);
    }
    function supportLines() {
        var p = S.panel && S.panel.app;
        var out = [];
        if (p && (p.support_whatsapp || p.support_url)) {
            var num = str(p.support_whatsapp || p.support_url).replace(/^https?:\/\/(wa\.me|api\.whatsapp\.com\/send\?phone=)\/?/i, "");
            out.push("{ico:support-agent} Suporte no WhatsApp: {txt:msx-white:" + txt(num) + "}");
        }
        if (p && p.support_text) out.push(txt(p.support_text));
        return out;
    }

    /* ---------------------------------------------------------------------- */
    /* Teclado na tela (a senha não sai da TV, só vai para o painel/servidor) */
    /* ---------------------------------------------------------------------- */
    var ROWS = {
        lower: ["abcdefghijkl", "mnopqrstuvwx", "yz0123456789"],
        upper: ["ABCDEFGHIJKL", "MNOPQRSTUVWX", "YZ0123456789"],
        sym: ["!@#$%&*()-_=", "+.,:;/?'\"[]~", "^|<>`ºª§°€£¥"]
    };
    var forms = {
        login: { fields: { user: "", pass: "" }, active: "user", mode: "lower", show: false, msg: "", max: 64 },
        search: { fields: { q: "" }, active: "q", mode: "lower", msg: "", max: 40, results: null },
        code: { fields: { c: "" }, active: "c", digits: true, msg: "", max: 10 },
        pin: { fields: { p: "" }, active: "p", digits: true, msg: "", max: 4, purpose: "adult" }
    };
    var FIELD_NAMES = { user: "Usuário", pass: "Senha", q: "Buscar", c: "Código", p: "PIN" };

    function fieldLabel(f, name) {
        var v = f.fields[name];
        var shown = (name === "pass" && !f.show) || name === "p" ? new Array(v.length + 1).join("•") : txt(v);
        var active = f.active === name;
        var label = FIELD_NAMES[name] + ": " + (v ? shown : "");
        if (active) label = "{ico:arrow-forward} " + label + "{txt:msx-white:_}";
        else if (!v) label += "{txt:msx-white-soft:(vazio)}";
        return label;
    }
    function fieldItem(fid, name, layout) {
        return merge({ id: "f_" + fid + "_" + name, type: "button", layout: layout, label: fieldLabel(forms[fid], name) },
            commit({ a: "field", f: fid, n: name }));
    }
    function msgItem(fid, layout) {
        return { id: "m_" + fid, type: "default", layout: layout, color: "msx-glass", label: forms[fid].msg || " " };
    }
    function keyItems(fid, startRow) {
        var f = forms[fid], items = [];
        each(ROWS[f.mode || "lower"], function (row, y) {
            for (var x = 0; x < row.length; x++) {
                var ch = row.charAt(x);
                var it = merge({ type: "button", layout: x + "," + (startRow + y) + ",1,1", label: ch }, commit({ a: "key", f: fid, v: ch }));
                if (/^[a-z0-9]$/.test(ch)) it.key = ch;
                items.push(it);
            }
        });
        var r = startRow + 3;
        items.push(merge({ type: "button", layout: "0," + r + ",2,1", icon: "keyboard-capslock", label: f.mode === "upper" ? "abc" : "ABC" }, commit({ a: "mode", f: fid, v: f.mode === "upper" ? "lower" : "upper" })));
        items.push(merge({ type: "button", layout: "2," + r + ",2,1", icon: "emoji-symbols", label: f.mode === "sym" ? "abc" : "#+=" }, commit({ a: "mode", f: fid, v: f.mode === "sym" ? "lower" : "sym" })));
        items.push(merge({ type: "button", layout: "4," + r + ",2,1", icon: "space-bar", label: "Espaço" }, commit({ a: "key", f: fid, v: " " })));
        items.push(merge({ type: "button", layout: "6," + r + ",2,1", icon: "backspace", label: "Apagar", key: "delete" }, commit({ a: "back", f: fid })));
        items.push(merge({ type: "button", layout: "8," + r + ",2,1", icon: "clear", label: "Limpar" }, commit({ a: "clear", f: fid })));
        return items;
    }
    function digitItems(fid, startRow) {
        var items = [], digits = "1234567890";
        for (var i = 0; i < 10; i++) {
            var d = digits.charAt(i);
            items.push(merge({ type: "button", layout: ((i % 5) * 2 + 1) + "," + (startRow + Math.floor(i / 5)) + ",2,1", label: d, key: d }, commit({ a: "key", f: fid, v: d })));
        }
        items.push(merge({ type: "button", layout: "1," + (startRow + 2) + ",5,1", icon: "backspace", label: "Apagar", key: "delete" }, commit({ a: "back", f: fid })));
        items.push(merge({ type: "button", layout: "6," + (startRow + 2) + ",5,1", icon: "clear", label: "Limpar" }, commit({ a: "clear", f: fid })));
        return items;
    }
    function refreshField(fid) {
        var f = forms[fid];
        for (var n in f.fields) {
            P.executeAction("update:content:f_" + fid + "_" + n, { label: fieldLabel(f, n) });
        }
    }
    function setMsg(fid, msg) {
        forms[fid].msg = msg;
        P.executeAction("update:content:m_" + fid, { label: msg || " " });
    }

    /* Entrar pelo celular: a TV mostra um QR code; o celular manda usuário e senha para o nosso
       servidor (api.php / e.php) e a TV pega sozinha. A senha nunca vai em endereço. */
    var pair = null, pairTimer = null, pairBusy = false;
    function pairLink() {
        return pair ? HOST + "/e/" + pair.code : "";
    }
    function pairQr() {
        if (!pair) return null;
        if (pair.qr) return pair.qr;
        try {
            var q = qrcode(0, "M");
            q.addData("https://" + pairLink());
            q.make();
            pair.qr = q.createDataURL(8, 2);
        } catch (e) {
            pair.qr = null;
        }
        return pair.qr;
    }
    function ensurePair(cb) {
        var now = new Date().getTime();
        if (pair && now - pair.t < (pair.ttl - 120) * 1000) return cb();
        if (!PROXY) return cb();
        viaProxy({ t: "pn" }, function (err, d) {
            if (!err && d && d.code && d.tok) {
                pair = { code: str(d.code), tok: str(d.tok), ttl: Number(d.ttl) || 900, t: new Date().getTime() };
            } else {
                pair = null;
            }
            cb();
        });
    }
    function stopPairPoll() {
        if (pairTimer) clearInterval(pairTimer);
        pairTimer = null;
    }
    function startPairPoll() {
        if (pairTimer || !pair) return;
        pairTimer = setInterval(function () {
            if (S.phase !== "login" || !pair) return stopPairPoll();
            if (pairBusy) return;
            pairBusy = true;
            viaProxy({ t: "pg", c: pair.code, tok: pair.tok }, function (err, d) {
                pairBusy = false;
                if (err || !d) return;
                if (d.expired) {
                    stopPairPoll();
                    pair = null;
                    P.executeAction("reload:content");
                    return;
                }
                if (d.u && d.p) {
                    stopPairPoll();
                    pair = null;
                    forms.login.fields.user = str(d.u);
                    forms.login.fields.pass = str(d.p);
                    P.info("Dados recebidos do celular. Entrando…");
                    submitLogin();
                }
            });
        }, 3000);
    }

    function loginContent(cb) {
        var f = forms.login;
        if (!f.msg && S.message) f.msg = "{txt:msx-red:" + txt(S.message) + "}";
        ensurePair(function () {
            var items = [
                { type: "space", layout: "0,0,7,6", color: "msx-glass" },
                { type: "space", layout: "0,0,7,1", headline: "Entrar pelo celular", text: "{txt:msx-white-soft:MAIS RÁPIDO}" }
            ];
            var qr = pairQr();
            if (qr) {
                items.push({ type: "space", layout: "0,1,3,4", image: qr, imageFiller: "fit" });
                items.push({
                    type: "space", layout: "3,1,4,4",
                    text: "{ico:msx-white:looks-one} Aponte a câmera do celular para o código.{br}{br}" +
                        "{ico:msx-white:looks-two} Digite seu usuário e senha no celular.{br}{br}" +
                        "{ico:msx-white:looks-3} Pronto: a TV entra sozinha."
                });
                items.push({ type: "space", layout: "0,5,7,1", text: "Sem câmera? Abra no navegador do celular:{br}{txt:msx-white:" + pairLink() + "}" });
                startPairPoll();
            } else {
                items.push({ type: "space", layout: "0,1,7,4", text: "A entrada pelo celular não está disponível agora.{br}{br}Use o controle ao lado para digitar o usuário e a senha." });
            }
            items.push({ type: "space", layout: "7,0,5,6", color: "msx-glass" });
            items.push({ type: "space", layout: "7,0,5,1", headline: "Usuário e senha", text: "{txt:msx-white-soft:PELO CONTROLE}" });
            items.push({ id: "lu", type: "button", layout: "7,2,5,1", focus: true, label: loginLabel("user"), action: "content:" + req("kbd:user") });
            items.push({ id: "lp", type: "button", layout: "7,3,5,1", label: loginLabel("pass"), action: "content:" + req("kbd:pass") });
            items.push(merge({ type: "button", layout: "7,4,5,1", icon: "login", label: "Entrar" }, commit({ a: "submit", f: "login" })));
            items.push({ id: "m_login", type: "space", layout: "7,5,5,1", label: f.msg || " " });
            cb({
                type: "pages",
                headline: "Entrar",
                cache: false,
                background: (S.panel && S.panel.app && S.panel.app.login_bg_url) || null,
                pages: [{ items: items }]
            });
        });
    }
    function loginLabel(name) {
        var v = forms.login.fields[name];
        if (!v) return FIELD_NAMES[name] + ": —";
        return FIELD_NAMES[name] + ": " + (name === "pass" ? new Array(v.length + 1).join("•") : txt(v));
    }
    /* Teclado para um campo do login. "Pronto" volta e atualiza a tela de entrada. */
    function kbdContent(name) {
        var f = forms.login;
        f.active = name;
        var items = [fieldItem("login", name, name === "pass" ? "0,0,10,1" : "0,0,12,1")];
        if (name === "pass") {
            items.push(merge({ type: "button", layout: "10,0,2,1", icon: f.show ? "visibility-off" : "visibility", label: f.show ? "Ocultar" : "Mostrar" }, commit({ a: "show", f: "login" })));
        }
        items = items.concat(keyItems("login", 1));
        items.push({ type: "button", layout: "0,5,12,1", icon: "done", label: "Pronto", action: "[back|reload:content]" });
        return { type: "pages", headline: name === "pass" ? "Digite a senha" : "Digite o usuário", pages: [{ items: items }] };
    }
    function codeContent() {
        var items = [fieldItem("code", "c", "1,0,10,1")];
        items = items.concat(digitItems("code", 1));
        items.push(merge({ type: "button", layout: "1,4,5,1", icon: "vpn-key", label: "Ativar com código" }, commit({ a: "submit", f: "code" })));
        items.push(msgItem("code", "6,4,5,1"));
        return { type: "pages", headline: "Tenho um código de ativação", pages: [{ items: items }] };
    }
    var PIN_TITLES = {
        adult: "Digite o PIN para ver o conteúdo +18",
        unlock: "Digite o PIN para liberar o conteúdo +18",
        change1: "Digite o PIN atual",
        change2: "Digite o PIN novo (4 números)"
    };
    function pinContent(purpose) {
        var f = forms.pin;
        if (f.purpose !== purpose) {
            f.purpose = purpose;
            f.fields.p = "";
            f.msg = "";
        }
        var items = [fieldItem("pin", "p", "1,0,10,1")];
        items = items.concat(digitItems("pin", 1));
        items.push(merge({ type: "button", layout: "1,4,5,1", icon: "lock-open", label: "Confirmar" }, commit({ a: "submit", f: "pin" })));
        items.push(msgItem("pin", "6,4,5,1"));
        return { type: "pages", headline: PIN_TITLES[purpose] || "PIN", pages: [{ items: items }] };
    }

    /* ---------------------------------------------------------------------- */
    /* Menu                                                                     */
    /* ---------------------------------------------------------------------- */
    function menuRoot(items) {
        var app = (S.panel && S.panel.app) || {};
        return {
            name: APP,
            version: CFG.version,
            headline: txt(app.name || APP),
            logo: app.logo_url || (IMG + "logo.png"),
            logoSize: "small",
            menu: items
        };
    }
    function initMenu() {
        if (S.phase === "main") {
            var items = [
                { icon: "home", label: "Início", data: req("home") },
                { icon: "live-tv", label: "TV ao vivo", data: req("cats:live") },
                { icon: "movie", label: "Filmes", data: req("cats:movie") },
                { icon: "video-library", label: "Séries", data: req("cats:series") }
            ];
            if (S.src.kind === "xtream") {
                items.push({ icon: "child-care", label: "Kids", data: req("match:kids") });
                items.push({ icon: "animation", label: "Animes", data: req("match:animes") });
                items.push({ icon: "favorite", label: "Novelas", data: req("match:novelas") });
            }
            items.push({ type: "separator" });
            items.push({ icon: "search", label: "Pesquisar", data: req("search:all") });
            items.push({ icon: "star", label: "Favoritos", data: req("favs:all") });
            items.push({ icon: "lock", label: "Adultos", data: req("adult") });
            items.push({ icon: "settings", label: "Ajustes", data: req("settings") });
            return menuRoot(items);
        }
        if (S.phase === "login") {
            return menuRoot([
                { icon: "login", label: "Entrar", data: req("login") },
                { icon: "phone-android", label: "Aparelho", data: req("device") }
            ]);
        }
        if (S.phase === "activation") {
            return menuRoot([
                { icon: "vpn-key", label: "Ativação", data: req("activation") },
                { icon: "dialpad", label: "Tenho um código", data: req("code") }
            ]);
        }
        if (S.phase === "maintenance") {
            return menuRoot([{ icon: "warning", label: "Manutenção", data: req("maintenance") }]);
        }
        return menuRoot([{ icon: "error", label: "Aviso", data: req("error") }]);
    }
    /* Menu lateral de uma seção (TV ao vivo, Filmes, Séries): Pesquisar, Vistos, Favoritos e as
       categorias. Abre por cima do menu principal; o Voltar do controle volta para ele. */
    function secAction(kind, focus) {
        return "menu:" + req("sec:" + kind + ":" + (focus || "@"));
    }
    function secMenu(kind, focus, cb) {
        S.src.cats(kind, function (err, cats) {
            var items = [
                { id: "s_search", icon: "search", label: "Pesquisar", data: req("search:" + kind), focus: focus === "@s" },
                { id: "s_hist", icon: "history", label: "Vistos recentemente", data: req("hist:" + kind), focus: focus === "@h" },
                { id: "s_favs", icon: "star", label: "Favoritos", data: req("favs:" + kind), focus: focus === "@f" },
                { type: "separator" }
            ];
            var first = true;
            each(cats, function (c) {
                if (locked() && isAdult(c.name)) return;
                catNames[kind + ":" + c.id] = c.name;
                var it = { icon: KIND_ICON[kind], label: c.name, data: req("grid:" + kind + ":" + c.id) };
                if (String(c.id) === focus || (focus === "@" && first)) it.focus = true;
                first = false;
                items.push(it);
            });
            if (err && items.length === 4) items.push({ icon: "error", label: "Erro ao carregar", data: errorContent(err.message) });
            var root = menuRoot(items);
            root.headline = SEC_NAME[kind];
            cb(root);
        });
    }

    function deviceLines() {
        var d = (S.panel && S.panel.device) || {};
        var lines = [
            "MAC: {txt:msx-white:" + device.mac + "}",
            "Chave: {txt:msx-white:" + device.key + "}"
        ];
        if (d.state_label) lines.push("Situação: {txt:msx-white:" + txt(d.state_label) + "}");
        if (d.lifetime) lines.push("Validade: {txt:msx-white:vitalício}");
        else if (d.expires_at) lines.push("Vence em: {txt:msx-white:" + txt(str(d.expires_at).slice(0, 10).split("-").reverse().join("/")) + "}");
        if (d.client_name) lines.push("Cliente: {txt:msx-white:" + txt(d.client_name) + "}");
        return lines;
    }
    function activationContent() {
        var d = (S.panel && S.panel.device) || {};
        var title = d.state === "blocked" ? "Aparelho bloqueado" : (d.state === "expired" ? "Seu teste terminou" : "Aparelho não ativado");
        var lines = ["Informe estes dados ao seu revendedor para ativar:", ""].concat(deviceLines()).concat([""]).concat(supportLines());
        return messageContent(title, lines, [
            { icon: "dialpad", label: "Tenho um código", action: "content:" + req("code") },
            merge({ icon: "refresh", label: "Já ativei, verificar" }, commit({ a: "recheck" }))
        ]);
    }

    /* ---------------------------------------------------------------------- */
    /* Listas: categorias e grades carregadas em partes                       */
    /* ---------------------------------------------------------------------- */
    var MATCH = {
        kids: { kinds: ["movie", "series"], re: /kid|infant|crian|desenho|anima[cç]|famil|disney/i, title: "Kids" },
        animes: { kinds: ["series", "movie"], re: /anime/i, title: "Animes" },
        novelas: { kinds: ["series"], re: /novela|dorama|turca/i, title: "Novelas" },
        adult: { kinds: ["live", "movie", "series"], re: ADULT_RE, title: "Adultos" }
    };
    var KIND_NAME = { live: "Canais", movie: "Filmes", series: "Séries" };
    var catNames = {};

    function categoriesContent(kinds, re, title, adultMode, cb) {
        var out = [], left = kinds.length, failed = null;
        each(kinds, function (kind) {
            S.src.cats(kind, function (err, cats) {
                if (err) failed = err;
                each(cats, function (c) {
                    if (re && !re.test(c.name)) return;
                    if (!adultMode && locked() && isAdult(c.name)) return;
                    catNames[kind + ":" + c.id] = c.name;
                    out.push({
                        label: (kinds.length > 1 ? "{txt:msx-white-soft:" + KIND_NAME[kind] + "} " : "") + c.name,
                        action: kinds.length > 1 || adultMode ? "content:" + req("grid:" + kind + ":" + c.id) : secAction(kind, c.id)
                    });
                });
                left--;
                if (left === 0) {
                    if (!out.length && failed) return cb(errorContent(failed.message));
                    if (!out.length) return cb(messageContent(title, ["Nenhuma categoria encontrada."], []));
                    if (kinds.length === 1 && !adultMode) {
                        var k = kinds[0];
                        out.unshift(
                            { label: "{ico:search} Pesquisar", action: secAction(k, "@s") },
                            { label: "{ico:history} Vistos recentemente", action: secAction(k, "@h") },
                            { label: "{ico:star} Favoritos", action: secAction(k, "@f") }
                        );
                    }
                    cb({
                        type: "list",
                        headline: title,
                        template: { type: "button", layout: "0,0,4,1", enumerate: false },
                        items: out
                    });
                }
            });
        });
    }

    var grids = {};
    /* Um item (canal, filme ou série) com ação, favoritos e histórico */
    function gridItem(kind, s, dataId, isLast) {
        var name = s.name;
        var fav = { k: kind, id: s.id, name: name, icon: s.icon || null, ext: s.ext || null };
        var it = {
            id: "g" + kind.charAt(0) + s.id,
            title: name,
            options: favOptions(fav)
        };
        if (s.icon) it.image = s.icon;
        else it.icon = KIND_ICON[kind];
        var live = [];
        if (kind === "live") {
            it.playerLabel = name;
            it.action = videoAction(S.src.url("live", s.id), "live");
            it.properties = videoProps({ k: "live", id: s.id, name: name, icon: s.icon || null });
        } else if (kind === "movie") {
            it.action = "panel:" + req("movie:" + s.id);
        } else {
            it.action = "content:" + req("serie:" + s.id);
        }
        if (isLast) live.push("interaction:commit:message:more:" + dataId);
        if (live.length) it.live = { type: "setup", action: live[0] };
        return it;
    }
    function metaLine(s) {
        var m = [];
        if (s.year && /^\d{4}$/.test(s.year)) m.push(s.year);
        var r = parseFloat(s.rating);
        if (r > 0) m.push("{ico:msx-yellow:star} " + (Math.round(r * 10) / 10));
        return m.length ? m.join(" · ") : " ";
    }
    /* Telas no estilo das fotos (grade 16x8 comprimida):
       - canais: 6 linhas numeradas por página e uma caixa com o nome e o guia embaixo;
       - filmes/séries: 16 capas por página (8 x 2) e o título, ano e nota embaixo. */
    var LIVE_PER_PAGE = 6, POSTER_PER_PAGE = 16;
    function pagedContent(o) {
        var kind = o.kind, list = o.list, n = list.length;
        var per = kind === "live" ? LIVE_PER_PAGE : POSTER_PER_PAGE;
        var pages = [], page = null, p = -1;
        for (var i = 0; i < n; i++) {
            var s = list[i];
            if (i % per === 0) {
                p++;
                page = { items: [] };
                pages.push(page);
                if (kind === "live") {
                    page.items.push({ type: "space", layout: "0,6,16,2", color: "msx-glass" });
                    page.items.push({ id: "li" + p, type: "space", layout: "0,6,13,2", headline: s.name, text: "{txt:msx-white-soft:Carregando guia…}" });
                    page.items.push({ id: "lo" + p, type: "space", layout: "13,6,3,2", image: s.icon || (IMG + "vazio.png"), imageFiller: "fit" });
                } else {
                    page.items.push({ id: "gi" + p, type: "space", layout: "0,6,16,2", headline: s.name, text: metaLine(s) });
                }
            }
            var it = gridItem(kind, s, o.dataId, o.more && i === n - 1);
            var k = i % per;
            if (kind === "live") {
                var num = s.num || (i + 1);
                it.type = "default";
                it.color = "msx-glass";
                it.layout = "0," + k + ",16,1";
                it.centration = "text";
                it.headline = "{txt:msx-white-soft:" + num + "}{tb}" + txt(s.name);
                delete it.title;
                delete it.image;
                delete it.icon;
                it.selection = { action: "interaction:commit:message:sel:" + p + ":" + s.id + ":" + (s.icon || "") };
                if (!o.noEpg) epgNames[s.id] = s.name;
            } else {
                it.type = "default";
                it.layout = ((k % 8) * 2) + "," + (Math.floor(k / 8) * 3) + ",2,3";
                it.imageFiller = "cover";
                it.color = "msx-glass";
                if (s.icon) delete it.title;
                it.selection = { action: "update:content:gi" + p, data: { headline: s.name, text: metaLine(s) } };
            }
            page.items.push(it);
        }
        return {
            type: "list",
            compress: true,
            important: true,
            headline: o.headline,
            extension: o.extension || null,
            pages: pages
        };
    }
    function buildGrid(g) {
        var n = Math.min(g.shown, g.all.length);
        return pagedContent({
            kind: g.kind,
            list: g.all.slice(0, n),
            dataId: g.dataId,
            more: n < g.all.length,
            headline: g.headline,
            extension: n < g.all.length ? n + " de " + g.all.length : g.all.length + (g.all.length === 1 ? " item" : " itens")
        });
    }
    function gridContent(dataId, kind, catId, cb) {
        var g = grids[dataId];
        if (g) return cb(buildGrid(g));
        S.src.list(kind, catId, function (err, list) {
            if (err) return cb(errorContent(err.message));
            var adultCat = isAdult(catNames[kind + ":" + catId]);
            var all = [];
            each(list, function (s) {
                if (locked() && (adultCat || isAdult(s.name))) return;
                all.push(s);
            });
            var cat = catNames[kind + ":" + catId] || "";
            var title = SEC_NAME[kind] + (cat ? " {txt:msx-white-soft:· " + txt(cat) + "}" : "");
            if (!all.length) return cb(messageContent(cat || SEC_NAME[kind], ["Esta lista está vazia."], []));
            g = grids[dataId] = { dataId: dataId, kind: kind, headline: title, all: all, shown: CHUNK };
            cb(buildGrid(g));
        });
    }
    function loadMore(dataId) {
        var g = grids[dataId];
        if (!g || g.shown >= g.all.length) return;
        g.shown += CHUNK;
        P.executeAction("reload:content");
    }

    /* Guia de programação: pedido quando o canal ganha o foco */
    var epgCache = {}, epgNames = {}, epgWant = null;
    function epgText(list) {
        var now = new Date().getTime() / 1000, cur = null, next = null;
        each(list, function (e) {
            if (!cur && e.start <= now && e.end > now) cur = e;
            else if (!next && e.start > now) next = e;
        });
        if (!cur && list.length) cur = list[0];
        if (!cur) return "{txt:msx-white-soft:Sem guia de programação.}";
        var hm = function (t) {
            var d = new Date(t * 1000);
            return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
        };
        var out = "{txt:msx-white-soft:Agora} " + (cur.start ? hm(cur.start) + "  " : "") + txt(cur.title);
        if (next) out += "{br}{txt:msx-white-soft:Depois} " + hm(next.start) + "  " + txt(next.title);
        return out;
    }
    function selectChannel(p, id, icon) {
        var name = epgNames[id] || "";
        var upd = { headline: name, text: "{txt:msx-white-soft:Carregando guia…}" };
        P.executeAction("update:content:lo" + p, { image: icon || (IMG + "vazio.png") });
        if (!S.src || S.src.kind !== "xtream") {
            upd.text = "{txt:msx-white-soft:Sem guia de programação.}";
            P.executeAction("update:content:li" + p, upd);
            return;
        }
        var c = epgCache[id];
        if (c && c.t > new Date().getTime() - 600000) {
            upd.text = c.text;
            P.executeAction("update:content:li" + p, upd);
            return;
        }
        P.executeAction("update:content:li" + p, upd);
        epgWant = id;
        setTimeout(function () {
            if (epgWant !== id) return;
            S.src.epg(id, function (err, list) {
                var text = epgText(list || []);
                epgCache[id] = { t: new Date().getTime(), text: text };
                if (epgWant === id) P.executeAction("update:content:li" + p, { headline: name, text: text });
            });
        }, 350);
    }

    /* ---------------------------------------------------------------------- */
    /* Filme (painel com detalhes) e série (temporadas e episódios)           */
    /* ---------------------------------------------------------------------- */
    function movieContent(id, cb) {
        S.src.vodInfo(id, function (err, m) {
            if (err) return cb(errorContent(err.message));
            var meta = [];
            if (m.year) meta.push(m.year);
            if (m.genre) meta.push(m.genre);
            if (m.duration) meta.push(m.duration);
            var lines = [];
            if (meta.length) lines.push("{txt:msx-white-soft:" + meta.join(" · ") + "}");
            if (m.rating) lines.push("{ico:msx-yellow:star} " + m.rating);
            lines.push("");
            lines.push(m.plot ? m.plot.slice(0, 600) : "Sem descrição.");
            var fav = { k: "movie", id: id, name: m.name, icon: m.cover, ext: m.ext };
            var on = isFav("movie", id);
            var items = [];
            if (m.cover) items.push({ type: "default", layout: "0,0,3,6", image: m.cover, imageFiller: "cover", color: "msx-glass", action: "back" });
            var x = m.cover ? 3 : 0, w = 8 - x;
            items.push({ type: "default", layout: x + ",0," + w + ",5", color: "msx-glass", headline: m.name, text: lines });
            items.push({
                type: "button", layout: x + ",5," + Math.ceil(w / 2) + ",1", icon: "play-arrow", label: "Assistir",
                playerLabel: m.name,
                action: videoAction(S.src.url("movie", id, m.ext), "movie"),
                properties: videoProps({ k: "movie", id: id, name: m.name, icon: m.cover, ext: m.ext }, "edplay:movie:" + id)
            });
            items.push(merge({ type: "button", layout: (x + Math.ceil(w / 2)) + ",5," + Math.floor(w / 2) + ",1", icon: on ? "star-border" : "star", label: on ? "Remover" : "Favoritar" },
                { action: "[back|interaction:commit]", data: { a: "fav", item: fav } }));
            cb({ headline: m.name, background: m.backdrop || null, pages: [{ items: items }] });
        });
    }
    function seriesContent(id, cb) {
        S.src.seriesInfo(id, function (err, s) {
            if (err) return cb(errorContent(err.message));
            if (!s.seasons.length) return cb(messageContent(s.name || "Série", ["Nenhum episódio encontrado."], []));
            var pages = [];
            var on = isFav("series", id);
            var meta = [];
            if (s.year) meta.push(s.year);
            if (s.genre) meta.push(s.genre);
            var first = [];
            if (s.cover) first.push({ type: "default", layout: "0,0,2,3", image: s.cover, imageFiller: "cover", color: "msx-glass" });
            var x = s.cover ? 2 : 0;
            first.push({ type: "default", layout: x + ",0," + (9 - x) + ",3", color: "msx-glass", headline: s.name, text: [(meta.length ? "{txt:msx-white-soft:" + meta.join(" · ") + "}" : ""), s.plot ? s.plot.slice(0, 400) : ""] });
            first.push(merge({ type: "button", layout: "9,0,3,1", icon: on ? "star-border" : "star", label: on ? "Remover" : "Favoritar" },
                commit({ a: "fav", item: { k: "series", id: id, name: s.name, icon: s.cover } })));
            var page = { items: first }, row = 3;
            pages.push(page);
            each(s.seasons, function (season) {
                var group = "Temporada " + season.n;
                if (row > 0 && row < 6 && page.items.length && row !== 3) {
                    /* nova temporada sempre começa numa página nova */
                    page = { headline: group, items: [] };
                    pages.push(page);
                    row = 0;
                } else if (row === 3) {
                    page.headline = group;
                }
                each(season.eps, function (e, i) {
                    if (row >= 6) {
                        page = { headline: group, items: [] };
                        pages.push(page);
                        row = 0;
                    }
                    var label = "E" + pad2(e.n) + (e.title ? " · " + e.title.replace(/^.*?S\d+E\d+\s*-?\s*/i, "") : "");
                    var name = s.name + " - T" + season.n + "E" + pad2(e.n);
                    page.items.push({
                        type: "button",
                        layout: ((i % 4) * 3) + "," + row + ",3,1",
                        label: label,
                        enumerate: true,
                        group: group,
                        playerLabel: name,
                        action: videoAction(S.src.url("episode", e.id, e.ext), "episode"),
                        properties: videoProps({ k: "series", id: id, name: s.name, icon: s.cover, ep: name }, "edplay:ep:" + e.id)
                    });
                    if (i % 4 === 3 || i === season.eps.length - 1) row++;
                });
                if (row < 6) row = 6;
            });
            cb({ type: "list", headline: s.name, pages: pages });
        });
    }

    /* ---------------------------------------------------------------------- */
    /* Início                                                                   */
    /* ---------------------------------------------------------------------- */
    var recent = null;
    function loadRecent(cb) {
        if (recent) return cb();
        recent = { movie: [], series: [] };
        var left = 2;
        each(["movie", "series"], function (kind) {
            S.src.list(kind, null, function (err, list) {
                if (!err && list) {
                    var copy = [];
                    each(list, function (s) {
                        if (!isAdult(s.name)) copy.push(s);
                    });
                    copy.sort(function (a, b) { return (b.added || 0) - (a.added || 0); });
                    recent[kind] = copy.slice(0, 12);
                }
                left--;
                if (left === 0) cb();
            });
        });
    }
    function posterPage(title, list, kind) {
        var items = [];
        each(list, function (s, i) {
            var it = gridItem(kind, s, "", false);
            it.type = "separate";
            it.layout = ((i % 6) * 2) + "," + (Math.floor(i / 6) * 3) + ",2,3";
            it.imageFiller = "cover";
            it.color = "msx-glass";
            items.push(it);
        });
        return { headline: title, items: items };
    }
    /* Item do histórico ("Continuar assistindo") */
    function histItem(h) {
        var it = { title: txt(h.ep || h.name) };
        if (h.icon) it.image = h.icon;
        else it.icon = "history";
        if (h.k === "live") {
            it.playerLabel = h.name;
            it.action = videoAction(S.src.url("live", h.id), "live");
            it.properties = videoProps(h);
        } else if (h.k === "movie") {
            it.action = "panel:" + req("movie:" + h.id);
        } else {
            it.action = "content:" + req("serie:" + h.id);
        }
        return it;
    }
    function homeContent(cb) {
        var app = (S.panel && S.panel.app) || {};
        var pages = [];
        var first = [
            { type: "button", layout: "0,0,4,2", icon: "live-tv", label: "TV ao vivo", action: secAction("live"), focus: true },
            { type: "button", layout: "4,0,4,2", icon: "movie", label: "Filmes", action: secAction("movie") },
            { type: "button", layout: "8,0,4,2", icon: "video-library", label: "Séries", action: secAction("series") }
        ];
        var banners = (S.panel && S.panel.banners) || [];
        var lines = [];
        var dev = (S.panel && S.panel.device) || {};
        lines.push("Olá" + (dev.client_name ? ", " + txt(dev.client_name) : "") + "! Escolha TV ao vivo, Filmes ou Séries.");
        var exp = S.user && S.user.exp_date;
        var left = daysLeft(exp);
        if (left !== null) {
            if (left <= 0) lines.push("{ico:msx-red:warning} Sua lista vence hoje.");
            else if (left <= 5) lines.push("{ico:msx-yellow:warning} Sua lista vence em " + left + (left === 1 ? " dia." : " dias.") + " (" + fmtDate(exp) + ")");
            else lines.push("{txt:msx-white-soft:Sua lista vence em " + fmtDate(exp) + "}");
        }
        each(S.panel && S.panel.notices, function (n) {
            lines.push("");
            lines.push("{ico:msx-yellow:campaign} {txt:msx-white:" + txt(n.title) + "}");
            lines.push(txt(n.message));
        });
        var bx = 0;
        each(banners.slice(0, 2), function (b, i) {
            first.push({ type: "default", layout: (i * 4) + ",2,4,4", image: b.image_url, imageFiller: "cover", color: "msx-glass", titleFooter: b.title ? txt(b.title) : null });
            bx = (i + 1) * 4;
        });
        first.push({ type: "default", layout: bx + ",2," + (12 - bx) + ",4", color: "msx-glass", headline: "Bem-vindo ao " + txt(app.name || APP), text: lines });
        pages.push({ headline: "Início", items: first });

        var hist = [];
        each(sget("hist", []), function (h) {
            if (!(locked() && isAdult(h.name))) hist.push(h);
        });
        if (hist.length) {
            var items = [];
            each(hist.slice(0, 12), function (h, i) {
                var it = histItem(h);
                it.type = "separate";
                it.layout = ((i % 6) * 2) + "," + (Math.floor(i / 6) * 3) + ",2,3";
                it.imageFiller = h.k === "live" ? "fit" : "cover";
                it.color = "msx-glass";
                items.push(it);
            });
            pages.push({ headline: "Continuar assistindo", items: items });
        }
        if (S.src.kind !== "xtream") return cb({ type: "list", headline: "Início", pages: pages });
        loadRecent(function () {
            if (recent.movie.length) pages.push(posterPage("Filmes adicionados recentemente", recent.movie, "movie"));
            if (recent.series.length) pages.push(posterPage("Séries atualizadas recentemente", recent.series, "series"));
            cb({ type: "list", headline: "Início", pages: pages });
        });
    }

    /* ---------------------------------------------------------------------- */
    /* Busca                                                                    */
    /* ---------------------------------------------------------------------- */
    var everything = {};
    function loadKinds(kinds, cb) {
        var left = kinds.length;
        each(kinds, function (kind) {
            if (everything[kind]) {
                left--;
                if (left === 0) cb();
                return;
            }
            S.src.list(kind, null, function (err, list) {
                if (!err) everything[kind] = list || [];
                left--;
                if (left === 0) cb();
            });
        });
    }
    function searchKinds() {
        var k = forms.search.kind;
        return k && k !== "all" ? [k] : ["live", "movie", "series"];
    }
    function runSearch(cb) {
        var f = forms.search;
        var q = norm(f.fields.q).replace(/^\s+|\s+$/g, "");
        if (q.length < 2) {
            setMsg("search", "Digite pelo menos 2 letras.");
            return;
        }
        setMsg("search", "Buscando…");
        var kinds = searchKinds();
        loadKinds(kinds, function () {
            var words = q.split(/\s+/), res = [];
            each(kinds, function (kind) {
                each(everything[kind] || [], function (s) {
                    if (res.length >= 64) return false;
                    if (locked() && isAdult(s.name)) return;
                    var n = norm(s.name), hit = true;
                    each(words, function (w) {
                        if (n.indexOf(w) < 0) {
                            hit = false;
                            return false;
                        }
                    });
                    if (hit) res.push({ kind: kind, s: s });
                });
            });
            f.results = res;
            f.msg = res.length ? res.length + (res.length === 1 ? " resultado" : " resultados") + (res.length >= 64 ? " (os primeiros)" : "") + ": desça para ver" : "Nada encontrado.";
            cb();
        });
    }
    function searchContent(kind) {
        var f = forms.search;
        if (f.kind !== kind) {
            f.kind = kind;
            f.results = null;
            f.msg = "";
        }
        var items = [fieldItem("search", "q", "0,0,8,1"), merge({ type: "button", layout: "8,0,4,1", icon: "search", label: "Buscar" }, commit({ a: "submit", f: "search" }))];
        items = items.concat(keyItems("search", 1));
        items.push(msgItem("search", "10,4,2,1"));
        var pages = [{ items: items }];
        var page = null;
        each(f.results, function (r, i) {
            if (i % 12 === 0) {
                page = { items: [] };
                pages.push(page);
            }
            var it = gridItem(r.kind, r.s, "", false);
            it.type = "separate";
            it.layout = ((i % 6) * 2) + "," + (Math.floor((i % 12) / 6) * 3) + ",2,3";
            it.imageFiller = r.kind === "live" ? "fit" : "cover";
            it.color = "msx-glass";
            if (kind === "all") it.title = "{txt:msx-white-soft:" + KIND_NAME[r.kind] + "} " + it.title;
            delete it.live;
            page.items.push(it);
        });
        var title = kind === "all" ? "Pesquisar" : SEC_NAME[kind] + " {txt:msx-white-soft:· Pesquisar}";
        return { type: "list", headline: title, important: kind !== "all", cache: false, pages: pages };
    }

    /* ---------------------------------------------------------------------- */
    /* Favoritos, vistos recentemente e Ajustes                                */
    /* ---------------------------------------------------------------------- */
    function favsContent(kind) {
        var list = [];
        each(favs(), function (f) {
            if (kind !== "all" && f.k !== kind) return;
            if (!(locked() && isAdult(f.name))) list.push(f);
        });
        var title = kind === "all" ? "Favoritos" : SEC_NAME[kind] + " {txt:msx-white-soft:· Favoritos}";
        if (!list.length) {
            var c = messageContent("Favoritos", ["Você ainda não tem favoritos aqui.", "", "Numa lista, pare em um item, aperte o botão de menu do controle e escolha \"Adicionar aos favoritos\"."], []);
            c.headline = title;
            c.important = kind !== "all";
            return c;
        }
        if (kind !== "all") {
            var items = [];
            each(list, function (f) {
                items.push({ id: f.id, name: f.name, icon: f.icon, ext: f.ext });
            });
            return pagedContent({ kind: kind, list: items, headline: title, extension: items.length + (items.length === 1 ? " item" : " itens") });
        }
        var all = [];
        each(list, function (f) {
            var it = gridItem(f.k, { id: f.id, name: f.name, icon: f.icon, ext: f.ext }, "", false);
            delete it.live;
            all.push(it);
        });
        return {
            type: "list",
            headline: title,
            template: { type: "separate", layout: "0,0,2,3", imageFiller: "cover", color: "msx-glass", enumerate: false },
            items: all
        };
    }
    function histContent(kind) {
        var items = [];
        each(sget("hist", []), function (h) {
            if (h.k !== kind) return;
            if (locked() && isAdult(h.name)) return;
            var it = histItem(h);
            items.push(it);
        });
        var title = SEC_NAME[kind] + " {txt:msx-white-soft:· Vistos recentemente}";
        if (!items.length) {
            var c = messageContent("Vistos recentemente", ["Nada por aqui ainda.", "", "O que você assistir aparece nesta lista."], []);
            c.headline = title;
            c.important = true;
            return c;
        }
        return {
            type: "list",
            headline: title,
            important: true,
            template: kind === "live"
                ? { type: "separate", layout: "0,0,3,2", imageFiller: "fit", color: "msx-glass", enumerate: false }
                : { type: "separate", layout: "0,0,2,3", imageFiller: "cover", color: "msx-glass", enumerate: false },
            items: items
        };
    }
    var PLAYER_NAMES = { auto: "Automático", hls: "Plugin HLS", "native": "da própria TV" };
    function settingsContent() {
        var u = S.user || {};
        var dev = (S.panel && S.panel.device) || {};
        var exp = u.exp_date, left = daysLeft(exp);
        var venc = exp ? fmtDate(exp) + (left !== null && left >= 0 ? " (" + left + (left === 1 ? " dia)" : " dias)") : "") : (dev.lifetime ? "vitalício" : "-");
        var telas = u.max_connections ? txt(u.max_connections) + (String(u.max_connections) === "1" ? " tela ao mesmo tempo" : " telas ao mesmo tempo") : "-";
        var situ = dev.state_label || (u.status ? (u.status === "Active" ? "Ativa" : u.status) : "Ativa");
        function rows(id, x, y, h, labels, values) {
            return [
                { type: "space", layout: x + "," + y + ",3," + h, text: "{txt:msx-white-soft:" + labels.join("}{br}{txt:msx-white-soft:") + "}" },
                { id: id, type: "space", layout: (x + 3) + "," + y + ",7," + h, text: "{txt:msx-white:" + values.join("}{br}{txt:msx-white:") + "}" }
            ];
        }
        var unlocked = parental.locked === false;
        var items = [
            { type: "space", layout: "0,0,10,8", color: "msx-glass" },
            { type: "space", layout: "0,0,10,1", headline: "{txt:msx-white-soft:MINHA CONTA}" }
        ];
        items = items.concat(rows("sa", 0, 1, 3, ["Usuário", "Situação", "Vence em", "Telas"],
            [txt(u.username || (S.src && S.src.username) || "-"), txt(situ), venc, telas]));
        items.push({ type: "space", layout: "0,4,10,1", headline: "{txt:msx-white-soft:ESTE APARELHO}" });
        items = items.concat(rows("sb", 0, 5, 2, ["Player", "Canais em", "MAC / Chave", "Versão"],
            [PLAYER_NAMES[prefs.player || "auto"], prefs.live === "ts" ? ".ts" : "Automático (.m3u8)", device.mac + " / " + device.key, APP + " TV " + (CFG.version || "")]));
        var tip = parental.pin === "0000" ? "{ico:msx-yellow:warning} A senha +18 ainda é 0000: troque ao lado." : "Canal travando ou sem abrir? Troque o formato dos canais ao lado e tente de novo.";
        items.push({ type: "space", layout: "0,7,10,1", text: tip });
        items.push({ type: "space", layout: "10,0,6,8", color: "msx-glass" });
        items.push({ type: "space", layout: "10,0,6,1", headline: "{txt:msx-white-soft:OPÇÕES}" });
        items.push(merge({ type: "button", layout: "10,1,6,1", label: "Atualizar conteúdo", focus: true }, commit({ a: "refresh" })));
        items.push(merge({ type: "button", layout: "10,2,6,1", label: "Formato dos canais: " + (prefs.live === "ts" ? ".ts" : "Automático") }, commit({ a: "format" })));
        items.push(merge({ type: "button", layout: "10,3,6,1", label: "Player: " + PLAYER_NAMES[prefs.player || "auto"] }, commit({ a: "player" })));
        items.push({ type: "button", layout: "10,4,6,1", label: "Mudar senha +18", action: "content:" + req("pin:change1") });
        items.push(unlocked
            ? merge({ type: "button", layout: "10,5,6,1", label: "Bloquear conteúdo +18" }, commit({ a: "lock" }))
            : { type: "button", layout: "10,5,6,1", label: "Liberar conteúdo +18", action: "content:" + req("pin:unlock") });
        items.push(merge({ type: "button", layout: "10,6,6,1", label: "Limpar vistos recentemente" }, commit({ a: "clearhist" })));
        items.push(merge({ type: "button", layout: "10,7,6,1", label: "Sair desta conta" }, commit({ a: "logout" })));
        return { type: "pages", compress: true, headline: "Ajustes", cache: false, pages: [{ items: items }] };
    }

    /* ---------------------------------------------------------------------- */
    /* Ações vindas dos botões                                                  */
    /* ---------------------------------------------------------------------- */
    function submitLogin() {
        var f = forms.login;
        var u = f.fields.user.replace(/^\s+|\s+$/g, ""), p = f.fields.pass.replace(/^\s+|\s+$/g, "");
        if (!u || !p) {
            setMsg("login", "{txt:msx-red:Digite o usuário e a senha.}");
            return;
        }
        var server = S.panel && S.panel.server;
        if (!server && !isDemo(u, p)) {
            setMsg("login", "{txt:msx-red:Servidor não configurado no painel.}");
            return;
        }
        setMsg("login", "Entrando…");
        P.startLoading();
        tryLogin(server || "", u, p, function (err) {
            P.stopLoading();
            if (err) {
                setMsg("login", "{txt:msx-red:" + txt(err.message || "Não foi possível entrar.") + "}");
                return;
            }
            sset("login", { username: u, password: p });
            f.fields.pass = "";
            P.executeAction("reload");
        });
    }
    function submitCode() {
        var code = forms.code.fields.c.replace(/\D/g, "");
        if (code.length !== 10) {
            setMsg("code", "{txt:msx-red:Digite os 10 números do código.}");
            return;
        }
        setMsg("code", "Ativando…");
        panelCall("redeem", { code: code }, function (err, d) {
            if (err) {
                setMsg("code", "{txt:msx-red:" + txt(err.message || "Não foi possível ativar.") + "}");
                return;
            }
            S.panel = d;
            P.success("Aparelho ativado!");
            P.executeAction("reload");
        });
    }
    function submitPin() {
        var f = forms.pin, v = f.fields.p;
        if (f.purpose === "change2") {
            if (!/^\d{4}$/.test(v)) {
                setMsg("pin", "{txt:msx-red:O PIN precisa ter 4 números.}");
                return;
            }
            parental.pin = v;
            saveParental();
            f.fields.p = "";
            P.success("PIN alterado.");
            P.executeAction("back");
            return;
        }
        if (v !== str(parental.pin || "0000")) {
            f.fields.p = "";
            refreshField("pin");
            setMsg("pin", "{txt:msx-red:PIN incorreto.}");
            return;
        }
        f.fields.p = "";
        if (f.purpose === "change1") {
            P.executeAction("replace:content:" + req("pin:change2"));
            return;
        }
        if (f.purpose === "unlock") {
            parental.locked = false;
            saveParental();
            clearLists();
            P.success("Conteúdo +18 liberado.");
            P.executeAction("back");
            return;
        }
        tempUnlock = true;
        clearLists();
        P.executeAction("reload:content");
    }
    function clearLists() {
        grids = {};
        everything = {};
        recent = null;
        forms.search.results = null;
    }

    function handleCommit(d) {
        var f = d.f ? forms[d.f] : null;
        switch (d.a) {
            case "field":
                f.active = d.n;
                refreshField(d.f);
                break;
            case "key":
                if (f.fields[f.active].length < f.max) f.fields[f.active] += d.v;
                refreshField(d.f);
                break;
            case "back":
                f.fields[f.active] = f.fields[f.active].slice(0, -1);
                refreshField(d.f);
                break;
            case "clear":
                f.fields[f.active] = "";
                refreshField(d.f);
                break;
            case "mode":
                f.mode = d.v;
                P.executeAction("reload:content");
                break;
            case "show":
                f.show = !f.show;
                P.executeAction("reload:content");
                break;
            case "submit":
                if (d.f === "login") submitLogin();
                else if (d.f === "code") submitCode();
                else if (d.f === "pin") submitPin();
                else if (d.f === "search") runSearch(function () { P.executeAction("reload:content"); });
                break;
            case "fav":
                toggleFav(d.item);
                break;
            case "recheck":
                P.startLoading();
                panelCall("init", null, function (err, p) {
                    P.stopLoading();
                    if (err) return warnUser(err.message || "Não foi possível conectar.");
                    if (!canWatch(p)) return P.info("O aparelho ainda não foi ativado.");
                    P.success("Situação: " + txt((p.device && p.device.state_label) || "ok"));
                    if (S.phase !== "main" || p.maintenance) P.executeAction("reload");
                    else S.panel = p;
                });
                break;
            case "refresh":
                if (S.src) S.src.clearCache();
                clearLists();
                epgCache = {};
                P.success("Listas atualizadas.");
                break;
            case "logout":
                sdel("login");
                if (S.src) S.src.clearCache();
                P.executeAction("reload");
                break;
            case "lock":
                parental.locked = true;
                tempUnlock = false;
                saveParental();
                clearLists();
                P.success("Conteúdo +18 bloqueado.");
                P.executeAction("reload:content");
                break;
            case "player":
                prefs.player = prefs.player === "auto" ? "hls" : (prefs.player === "hls" ? "native" : "auto");
                savePrefs();
                clearLists();
                P.executeAction("reload:content");
                break;
            case "format":
                prefs.live = prefs.live === "ts" ? "m3u8" : "ts";
                savePrefs();
                clearLists();
                P.executeAction("reload:content");
                break;
            case "clearhist":
                sdel("hist");
                P.success("Histórico apagado.");
                break;
            case "clearfavs":
                sdel("favs");
                P.success("Favoritos apagados.");
                break;
            default:
                break;
        }
    }

    /* ---------------------------------------------------------------------- */
    /* Rotas: cada tela é pedida pelo MSX com um "dataId"                    */
    /* ---------------------------------------------------------------------- */
    function route(id, cb) {
        var parts = id.split(":");
        var head = parts[0];
        if (head === "init") return cb(initMenu());
        if (head === "login") return loginContent(cb);
        if (head === "kbd") return cb(kbdContent(parts[1] === "pass" ? "pass" : "user"));
        if (head === "device") return cb(messageContent("Aparelho", deviceLines().concat([""]).concat(supportLines()), [merge({ icon: "refresh", label: "Verificar de novo" }, commit({ a: "recheck" }))]));
        if (head === "activation") return cb(activationContent());
        if (head === "code") return cb(codeContent());
        if (head === "maintenance") {
            var mt = (S.panel && S.panel.maintenance && S.panel.maintenance.text) || "Estamos em manutenção. Volte em alguns minutos.";
            return cb(messageContent("Manutenção", [txt(mt)].concat([""]).concat(supportLines()), [{ icon: "refresh", label: "Tentar de novo", action: "reload" }]));
        }
        if (head === "error") {
            return cb(messageContent("Não foi possível conectar", [txt(S.message), "", "MAC: " + (device ? device.mac : "-")].concat(supportLines()), [{ icon: "refresh", label: "Tentar de novo", action: "reload" }]));
        }
        if (head === "pin") return cb(pinContent(parts[1] || "adult"));
        if (S.phase !== "main" || !S.src) return cb(messageContent("Entrar", ["Faça o login primeiro."], [{ icon: "refresh", label: "Recarregar", action: "reload" }]));
        if (head === "home") return homeContent(cb);
        if (head === "search") return cb(searchContent(parts[1] || "all"));
        if (head === "favs") return cb(favsContent(parts[1] || "all"));
        if (head === "hist") return cb(histContent(parts[1] || "live"));
        if (head === "sec") return secMenu(parts[1], parts.slice(2).join(":") || "@", cb);
        if (head === "settings") return cb(settingsContent());
        if (head === "cats") return categoriesContent([parts[1]], null, SEC_NAME[parts[1]], false, cb);
        if (head === "match") {
            var m = MATCH[parts[1]];
            return categoriesContent(m.kinds, m.re, m.title, false, cb);
        }
        if (head === "adult") {
            if (locked()) return cb(pinContent("adult"));
            return categoriesContent(MATCH.adult.kinds, ADULT_RE, "Adultos", true, cb);
        }
        if (head === "grid") return gridContent(id, parts[1], parts.slice(2).join(":"), cb);
        if (head === "movie") return movieContent(parts[1], cb);
        if (head === "serie") return seriesContent(parts[1], cb);
        cb(null);
    }

    /* Botão baixo (altura 1) com ícone e texto: o ícone vai junto do texto, senão um cobre o outro */
    function fixButtons(root) {
        function fixItem(it) {
            if (!it) return;
            var h = it.layout ? Number(String(it.layout).split(",")[3]) : 1;
            if (it.type === "button" && it.icon && it.label && h <= 1) {
                it.label = "{ico:" + it.icon + "} " + it.label;
                delete it.icon;
            }
            if (isArr(it.text)) it.text = it.text.join("{br}");
            if (it.options) fixPage(it.options);
        }
        function fixPage(p) {
            if (p) each(p.items, fixItem);
        }
        if (root && !root.menu && !root.background) root.background = BG;
        if (root) {
            each(root.pages, fixPage);
            if (root.template) fixItem(root.template);
            each(root.items, fixItem);
        }
        return root;
    }

    function Handler() {
        this.init = function () { };
        this.ready = function () { };
        this.handleEvent = function (data) {
            if (data && data.event === "video:load" && data.info && data.info.properties) {
                var h = data.info.properties["edplay:h"];
                if (h) {
                    try {
                        addHistory(JSON.parse(h));
                    } catch (e) { /* ignora */ }
                }
            }
        };
        this.handleData = function (data) {
            if (!data) return;
            if (data.message) {
                var msg = str(data.message);
                if (msg.indexOf("sel:") === 0) {
                    var sp = msg.split(":");
                    selectChannel(sp[1], sp[2], sp.slice(3).join(":"));
                }
                else if (msg.indexOf("more:") === 0) loadMore(msg.slice(5));
                return;
            }
            if (data.data && data.data.a) handleCommit(data.data);
        };
        this.handleRequest = function (dataId, data, callback) {
            boot(function () {
                try {
                    route(str(dataId), function (resp) {
                        callback(fixButtons(resp));
                    });
                } catch (e) {
                    callback(errorContent(e && e.message));
                }
            });
        };
        this.onError = function (message) {
            if (window.console && console.error) console.error(message);
        };
    }

    TVXPluginTools.onReady(function () {
        P.setupHandler(new Handler());
        P.init();
    });
})();
