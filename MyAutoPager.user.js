// ==UserScript==
// @name         MyAutoPager
// @version      1.5.3
// @updateURL    https://raw.githubusercontent.com/bradyclh/MyAutoPager/main/MyAutoPager.user.js
// @downloadURL  https://raw.githubusercontent.com/bradyclh/MyAutoPager/main/MyAutoPager.user.js
// @author       clh (based on AutoPager by X.I.U)
// @description  自動無縫翻頁 — 將下一頁內容無縫載入至網頁底部
// @copyright    Original AutoPager (c) X.I.U (https://github.com/XIU2/UserScript) GPL-3.0
// @match        *://*/*
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_openInTab
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @grant        GM_info
// @grant        GM.info
// @grant        window.onurlchange
// @grant        unsafeWindow
// @connect      thepaperbooks.com
// @connect      workers.dev
// @connect      *
// @license      GPL-3.0
// @run-at       document-start
// @exclude      https://*.taobao.com/*
// @exclude      https://*.tmall.com/*
// @exclude      https://*.1688.com/*
// @exclude      https://*.jd.com/*
// @exclude      https://*.vip.com/*
// @exclude      https://*.suning.com/*
// @exclude      https://*.aliexpress.com/*
// @exclude      https://*.paypal.com/*
// @exclude      https://*.iqiyi.com/*
// @exclude      https://*.youku.com/*
// @exclude      https://m.v.qq.com/*
// @exclude      https://v.qq.com/*
// @exclude      https://*.acfun.cn/*
// @exclude      https://t.bilibili.com/*
// @exclude      https://www.bilibili.com/*
// @exclude      https://live.bilibili.com/*
// @exclude      https://space.bilibili.com/*
// @exclude      https://manga.bilibili.com/*
// @exclude      https://member.bilibili.com/*
// @exclude      https://message.bilibili.com/*
// @exclude      https://*.youtube.com/*
// @exclude      https://*.youtube-nocookie.com/*
// @exclude      https://*.cnki.net/*
// @exclude      https://mail.qq.com/*
// @exclude      https://weread.qq.com/*
// @exclude      https://*.weread.qq.com/*
// @exclude      https://www.qidian.com/chapter/*
// @exclude      https://bz.zzzmh.cn/*
// @exclude      https://wallhaven.cc/*
// @exclude      https://chrome.zzzmh.cn/*
// @exclude      https://*.guazi.com/*
// @exclude      https://*.liepin.com/*
// @exclude      https://*.58.com/*
// ==/UserScript==

(function apMain() {
    'use strict';

    // 在自己的雲端閱讀器（Cloudflare Workers）網頁上：只做配對，不翻頁、不攔彈窗。見 dlPairFromReader()
    if (/\.workers\.dev$/i.test(location.hostname)) {
        dlPairFromReader(
            function(k, d) { return Promise.resolve(GM_getValue(k, d)); },
            function(k, v) { GM_setValue(k, v); return Promise.resolve(); }
        );
        return;
    }

    // 不在自身的擷取 iframe（type 6）內運作：Tampermonkey 會把腳本注入
    // 子框架，而擷取流程會捲動 iframe 內容，觸發框內實例自我翻頁——
    // 造成巢狀 iframe、章節跳號與互相干擾。
    try {
        if (window.name === 'Autopage_iframe') return;
        if (window.frameElement && window.frameElement.id === 'Autopage_iframe') return;
    } catch (e) { /* 跨域 frameElement 取用失敗可忽略，window.name 已涵蓋 */ }


    // ========== 頁面世界守衛（document-start） ==========
    // 腳本以 document-start 執行：先把守衛塞進頁面世界（要搶在廣告腳本之前掛好），
    // 其餘全部等 DOMContentLoaded 再跑，時機等同原本的 document-end。
    // 所有網站（每個網域）都裝基礎防護（level 'base'）；帶 popupBlock 的小說站裝完整防護（'full'）。
    // 這時規則表還沒建，完整防護的網域另列在 AP_GUARD_HOST_RE（static.test.js 檢查涵蓋所有 popupBlock 規則）。
    // 例外：AP_GUARD_EXEMPT 列出基礎防護會誤傷的網域（後綴比對）；使用者也可從選單對單一網域關閉（GM 值 adguard_off）。
    // 只在最上層頁面裝：子框架多半是廣告或嵌入內容，popunder 的點擊攔截發生在主頁
    var AP_GUARD_HOST_RE = /(^|\.)(look\.thisiscm\.com|look\.twword\.com|uukanshu\.cc|69shuba\.tw|69shuba\.com|uuread\.tw|thepaperbooks\.com|ixdzs\.hk|ixdzs\.tw|ixdzs8\.com|qimao\.com|hjwzw\.com|ttks\.tw|twkan\.com|novels\.com\.tw|oop\.tw)$/i;
    var AP_GUARD_EXEMPT = [];
    function apGuardLevel() {
        var h = location.hostname;
        if (!h) return '';
        try { if (window.top !== window) return ''; } catch (e) { return ''; }
        if (AP_GUARD_EXEMPT.some(function(x) { return h === x || h.slice(-x.length - 1) === '.' + x; })) return '';
        try { if (GM_getValue('adguard_off', []).indexOf(h) !== -1) return ''; } catch (e) {}
        return AP_GUARD_HOST_RE.test(h) ? 'full' : 'base';
    }
    if (document.readyState === 'loading' && !apMain.deferred) {
        apMain.deferred = true;
        var apLevel = apGuardLevel();
        if (apLevel) apInstallPageGuard(apLevel);
        document.addEventListener('DOMContentLoaded', function() { apMain(); }, { once: true });
        return;
    }
    function apInstallPageGuard(level) {
        try {
            var sc = document.createElement('script');
            sc.textContent = '(' + apPageGuardMain.toString() + ')(' + JSON.stringify({ level: level }) + ');\n//# sourceURL=myautopager-guard.js';
            (document.head || document.documentElement).appendChild(sc);
            if (sc.parentNode) sc.parentNode.removeChild(sc);
            if (document.documentElement.getAttribute('data-ap-pageguard') !== '1') console.warn('[MyAutoPager] 頁面守衛未生效（多半是網站 CSP 擋掉內嵌 script）');
        } catch (e) {}
    }
    // ==== guard-shared-begin ====
    // 兩版逐字相同（static.test.js 檢查）
    // opts.level：'full'（預設，popupBlock 小說站）＝鎖 window.open／iframe／a.click，外站點擊監聽器全擋；
    //             'base'（其他所有網站）＝只擋外站腳本在捕獲階段掛的點擊監聽器（popunder 吞點擊的手法），
    //             一般網站的冒泡監聽、window.open（OAuth 登入彈窗等）都不動，避免誤傷
    function apPageGuardMain(opts) {
        if (window.__apPageGuard) return;
        var full = !(opts && opts.level === 'base');
        var root = document.documentElement;
        // 回報給 content 世界：資料放 DOM 屬性而不是 CustomEvent.detail，
        // detail 物件跨世界不一定讀得到，DOM 屬性一定可以
        function report(kind, url) {
            try {
                root.setAttribute('data-ap-blocked', kind + ' ' + String(url || '').slice(0, 200));
                root.dispatchEvent(new Event('ap-blocked'));
            } catch (e) {}
        }
        function blockedOpen(url) { report('open', url); return null; }
        // 鎖成不可寫、不可重設，頁面腳本改不回去
        function lock(win) {
            try {
                if (!win || win.__apOpenLocked) return;
                Object.defineProperty(win, 'open', { value: blockedOpen, writable: false, configurable: false });
                Object.defineProperty(win, '__apOpenLocked', { value: true });
            } catch (e) { try { win.open = blockedOpen; } catch (e2) {} }
        }
        if (full) lock(window);

        // 同源 iframe（about:blank / srcdoc）的 contentWindow.open 是乾淨的，
        // 「插一個 iframe 再呼叫它的 open」是繞過覆寫的經典手法。兩個入口都堵：
        // 一插進 DOM 就鎖（frames[0] 這條路也走這裡），取 contentWindow 時再鎖一次
        //（導航後 Window 物件可能換新）。跨域的存取 document 會丟例外 → 略過，
        // 那些交給 content 世界的 sandbox。
        function lockFrame(f) {
            try {
                var w = f.contentWindow;
                if (w && w.document) lock(w);
                // 導航後 Window 物件可能換新，載入完再鎖一次
                if (!f.__apLoadHooked) { f.__apLoadHooked = true; f.addEventListener('load', function() { lockFrame(f); }); }
            } catch (e) {}
        }
        function lockTree(n) {
            try {
                if (!n || n.nodeType !== 1) return;
                if (n.tagName === 'IFRAME') { lockFrame(n); return; }
                if (!n.querySelectorAll) return;
                var fs = n.querySelectorAll('iframe');
                for (var k = 0; k < fs.length; k++) lockFrame(fs[k]);
            } catch (e) {}
        }
        // MutationObserver 是 microtask，來不及應付「插入 iframe → 同一行就拿
        // frames[n].open」這種同步寫法（frames[] 不經 contentWindow getter）。
        // 所以插入 DOM 的常用方法也包一層，在插入的當下就鎖。
        function wrapInsert(proto, name) {
            try {
                var orig = proto[name];
                if (typeof orig !== 'function') return;
                Object.defineProperty(proto, name, {
                    value: function() {
                        var r = orig.apply(this, arguments);
                        for (var i = 0; i < arguments.length; i++) {
                            var a = arguments[i];
                            // DocumentFragment 插入後已清空，改掃目標節點
                            if (a && a.nodeType === 11) lockTree(this); else lockTree(a);
                        }
                        return r;
                    },
                    writable: true, configurable: true
                });
            } catch (e) {}
        }
        if (full) {
        wrapInsert(Node.prototype, 'appendChild');
        wrapInsert(Node.prototype, 'insertBefore');
        wrapInsert(Element.prototype, 'append');
        wrapInsert(Element.prototype, 'prepend');
        }
        // 其餘插入路徑（innerHTML、parser 解析出來的）由觀察器補上
        if (full) try {
            new MutationObserver(function(muts) {
                for (var i = 0; i < muts.length; i++) {
                    var added = muts[i].addedNodes;
                    for (var j = 0; j < added.length; j++) lockTree(added[j]);
                }
            }).observe(document, { childList: true, subtree: true });
        } catch (e) {}
        if (full) try {
            var d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
            if (d && d.get) {
                Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
                    get: function() {
                        var w = d.get.call(this);
                        try { if (w && w.document) lock(w); } catch (e) {}
                        return w;
                    },
                    configurable: true
                });
            }
        } catch (e) {}

        // 程式化點擊：a.click() 若錨點還沒進 DOM，事件傳不到 document，
        // 點擊守衛攔不到，瀏覽器卻照樣開新分頁。只影響腳本呼叫的 .click()。
        if (full) try {
            var nativeClick = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function() {
                var raw = '', tgt = null;
                try { raw = this.getAttribute('href') || ''; tgt = this.getAttribute('target'); } catch (e) {}
                var isJs = raw.toLowerCase().replace(/\s/g, '').indexOf('javascript:') === 0;
                if (isJs || tgt === '_blank' || tgt === '_new') { report('click', raw); return; }
                return nativeClick.apply(this, arguments);
            };
        } catch (e) {}

        // 外站廣告腳本（如 uuread 的 popunder）在 window／document 掛 click、touchend 等監聽器：
        // 捕獲階段吞掉整頁點擊（連腳本面板的按鈕都按不到），再趁使用者點擊開廣告分頁。
        // 呼叫堆疊裡「全是外站網址」的這類註冊直接不掛；站方自己的程式（堆疊裡有本站網址）照常。
        // 注入時帶 sourceURL，守衛自己的堆疊框沒有 http 網址，不會被當成本站。
        try {
            var siteOf = function(h) {
                var p = String(h).toLowerCase().split('.');
                var n = p.length > 2 && /^(com|net|org|edu|gov|co)$/.test(p[p.length - 2]) ? 3 : 2;
                return p.slice(-n).join('.');
            };
            var mySite = siteOf(location.hostname);
            var GUARD_EVT = /^(click|auxclick|dblclick|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|contextmenu)$/;
            var fromOtherSite = function() {
                var lim = Error.stackTraceLimit, st = '';
                try { Error.stackTraceLimit = 50; st = String(new Error().stack || ''); } catch (e) {}
                try { Error.stackTraceLimit = lim; } catch (e) {}
                var urls = st.match(/https?:\/\/[^\/\s:)]+/g);
                if (!urls) return false;
                for (var i = 0; i < urls.length; i++) if (siteOf(urls[i].replace(/^https?:\/\//, '')) === mySite) return false;
                return true;
            };
            var nativeAdd = EventTarget.prototype.addEventListener;
            EventTarget.prototype.addEventListener = function(type, fn, opt) {
                var capture = opt === true || !!(opt && typeof opt === 'object' && opt.capture);
                if ((this === window || this === document || this === document.documentElement || this === document.body) &&
                    GUARD_EVT.test(String(type)) && (full || capture) && fromOtherSite()) {
                    root.setAttribute('data-ap-listener-blocked', String(+(root.getAttribute('data-ap-listener-blocked') || 0) + 1));
                    return;
                }
                return nativeAdd.apply(this, arguments);
            };
        } catch (e) {}

        try { Object.defineProperty(window, '__apPageGuard', { value: true }); } catch (e) {}
        // 這個標記讓 content 世界知道守衛真的跑起來了（被 CSP 擋掉就不會有）
        root.setAttribute('data-ap-pageguard', '1');
    }
    // ==== guard-shared-end ====

    // ========== 彈窗攔截：條件式閘道 ==========
    // 此腳本 @match */*，攔截僅在匹配到帶 popupBlock 旗標的規則後啟用，避免破壞一般站點（如 OAuth popup）。
    // 限制：@run-at document-end，覆寫僅能攔截本腳本執行後才發生的 window.open 呼叫；
    //       頁面 <head> 中同步 inline 腳本保存的原始參考不受影響（結構性限制）。
    // 另一限制：SPA 離開小說站後，先前被中和過的錨點（data-blocked-href）不會自動還原 —
    //         當前四個小說站皆全頁刷新，非 SPA，此情境不觸發。
    var popupBlockEnabled = false;

    (function earlyOpenOverride() {
        var orig = window.open;
        try {
            Object.defineProperty(window, 'open', {
                value: function(url, target, features) {
                    if (popupBlockEnabled) {
                        console.warn('[MyAutoPager] 攔截 window.open:', url);
                        return null;
                    }
                    try { return orig.apply(window, arguments); } catch (e) { return null; }
                },
                writable: false,
                configurable: true // 允許後續清理或換手段，不鎖死
            });
        } catch (e) {
            try {
                window.open = function(url) {
                    if (popupBlockEnabled) { console.warn('[MyAutoPager] 攔截 window.open:', url); return null; }
                    return orig.apply(window, arguments);
                };
            } catch (e2) {}
        }
    })();


    // ========== 相容性 polyfill ==========

    // 相容不支援 GM_openInTab 的使用者腳本管理器
    if (typeof GM_openInTab === 'undefined') {
        window.GM_openInTab = function(url) { window.open(url); };
    }


    // ========== DOM 選擇器 ==========

    // 取得元素（CSS/Xpath），來源：https://github.com/machsix/Super-preloader

    function getCSS(css, contextNode = document) {
        return contextNode.querySelector(css);
    }

    function getAllCSS(css, contextNode = document) {
        return [].slice.call(contextNode.querySelectorAll(css));
    }

    function getXpath(xpath, contextNode, doc = document) {
        contextNode = contextNode || doc;
        try {
            const result = doc.evaluate(xpath, contextNode, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
            // 應該總是回傳一個元素節點
            return result.singleNodeValue && result.singleNodeValue.nodeType === 1 && result.singleNodeValue;
        } catch (err) {
            throw new Error(`無效 Xpath: ${xpath}`);
        }
    }

    function getAllXpath(xpath, contextNode, doc = document) {
        contextNode = contextNode || doc;
        const result = [];
        try {
            const query = doc.evaluate(xpath, contextNode, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
            for (let i = 0; i < query.snapshotLength; i++) {
                const node = query.snapshotItem(i);
                // 如果是 Element 節點
                if (node.nodeType === 1) result.push(node);
            }
        } catch (err) {
            throw new Error(`無效 Xpath: ${xpath}`);
        }
        return result;
    }

    function getOne(selector, contextNode = undefined, doc = document) {
        if (!selector) return;
        contextNode = contextNode || doc;
        if (selector.slice(0,1) === '/' || selector.slice(0,2) === './' || selector.slice(0,2) === '(/' || selector.slice(0,3) === 'id(') {
            return getXpath(selector, contextNode, doc);
        } else {
            return getCSS(selector, contextNode);
        }
    }

    function getAll(selector, contextNode = undefined, doc = document) {
        if (!selector) return [];
        contextNode = contextNode || doc;
        if (selector.slice(0,1) === '/' || selector.slice(0,2) === './' || selector.slice(0,2) === '(/' || selector.slice(0,3) === 'id(') {
            return getAllXpath(selector, contextNode, doc);
        } else {
            return getAllCSS(selector, contextNode);
        }
    }

    // 取得所有父元素
    function getAllParentElement(selector, contextNode = undefined, doc = document) {
        contextNode = contextNode || doc;
        const parents = [];
        getAll(selector, contextNode, doc).forEach((next) => {
            const parent = next.parentElement;
            if (!parents.includes(parent)) {
                parents.push(parent);
            }
        });
        return parents;
    }

    // ========== DOM 解析 ==========

    function createDocumentByString(e) {
        if (e) {
            if ('HTML' !== document.documentElement.nodeName) return (new DOMParser).parseFromString(e, 'application/xhtml+xml');
            var t;
            try { t = (new DOMParser).parseFromString(e, 'text/html'); } catch (e) {}
            if (t) return t;
            if (document.implementation.createHTMLDocument) {
                t = document.implementation.createHTMLDocument('ADocument');
            } else {
                try {
                    t = document.cloneNode(!1);
                    t.appendChild(t.importNode(document.documentElement, !1));
                    t.documentElement.appendChild(t.createElement('head'));
                    t.documentElement.appendChild(t.createElement('body'));
                } catch (e) {}
            }
            if (t) {
                var r = document.createRange(),
                    n = r.createContextualFragment(e);
                r.selectNodeContents(document.body);
                t.body.appendChild(n);
                for (var a, o = { TITLE: !0, META: !0, LINK: !0, STYLE: !0, BASE: !0 }, i = t.body, s = i.childNodes, c = s.length - 1; c >= 0; c--) o[(a = s[c]).nodeName] && i.removeChild(a);
                return t;
            }
        } else console.error('[MyAutoPager] createDocumentByString: empty input');
    }

    // ========== DOM 操作工具 ==========

    // 插入 <script>
    function insScript(selector, contextNode = document, toE = document.body) {
        let scriptElems = contextNode;
        if (selector) {
            if (contextNode instanceof Array) {
                scriptElems = [];
                contextNode.forEach(function(one) {
                    scriptElems = scriptElems.concat(getAll(selector, one, one));
                });
            } else {
                scriptElems = getAll(selector, contextNode, contextNode);
            }
        }
        scriptElems.forEach(function(one) {
            if (one.tagName === 'SCRIPT') {
                if (one.src) {
                    toE.appendChild(document.createElement('script')).src = one.src;
                } else {
                    toE.appendChild(document.createElement('script')).textContent = one.textContent;
                }
            }
        });
    }

    // 插入 <style>
    function insStyle(style) {
        if (style.indexOf('{') === -1) { style += '{display: none !important;}'; }
        document.documentElement.appendChild(document.createElement('style')).textContent = style;
    }

    // ========== URL / 環境判斷工具 ==========

    // 判斷 URL 是否存在指定文字
    function indexOF(e, l = 'p', low = true) {
        switch (l) {
            case 'h':
                l = location.href; break;
            case 'p':
                l = location.pathname; break;
            case 's':
                l = location.search; break;
        }
        if (e instanceof RegExp) {
            if (e.test(l)) return true;
        } else {
            if (low) { e = e.toLowerCase(); l = l.toLowerCase(); }
            if (l.indexOf(e) !== -1) return true;
        }
        return false;
    }

    // 判斷是否為手機版（是則回傳 true）
    function isMobile() {
        return (/(phone|pad|pod|iPhone|iPod|ios|iPad|Android|Mobile|BlackBerry|MicroMessenger|IEMobile|MQQBrowser|JUC|Fennec|wOSBrowser|BrowserNG|WebOS|Symbian|Windows Phone)/i.test(navigator.userAgent) || (window.screen.width < 500 && window.screen.height < 800));
    }

    // 判斷元素是否隱藏（隱藏回傳 true）
    function isHidden(el) {
        return el.offsetParent === null;
    }

    // 判斷網站標題是否包含指定文字
    function isTitle(title) {
        return document.title.indexOf(title) > -1;
    }

    // 取得 URL 查詢參數的值
    function getSearch(variable) {
        let query = window.location.search.substring(1),
            vars = query.split('&');
        for (let i = 0; i < vars.length; i++) {
            let pair = vars[i].split('=');
            if (pair[0] === variable) return pair[1];
        }
        return '';
    }

    // 取得 Cookie 值
    function getCookie(name) {
        if (!name) return '';
        let arr = document.cookie.split(';');
        name += '=';
        for (let i = 0; i < arr.length; i++) {
            let now = arr[i].trim();
            if (now.indexOf(name) === 0) return now.substring(name.length, now.length);
        }
        return '';
    }

    // 取得 insertAdjacentElement 插入位置字串
    function getAddTo(num) {
        switch (num) {
            case 1:
                return 'beforebegin'; break;
            case 2:
                return 'afterbegin'; break;
            case 3:
            case 6:
                return 'beforeend'; break;
            case 4:
            case 5:
                return 'afterend'; break;
        }
    }

    // 插入位置 5 時，排除 <script> <style> <link> 標籤（從陣列尾部取出）
    function toE5pop(a) {
        if (a.length === 0) return;
        let b = a.pop();
        if (b.tagName === 'SCRIPT' || b.tagName === 'STYLE' || b.tagName === 'LINK') {
            return toE5pop(a);
        }
        return b;
    }

    // ========== 全域狀態 ==========

    var menuAll = [
        ['menu_disable', '✅ 已啟用 (點擊對當前網站禁用)', '❌ 已禁用 (點擊對當前網站啟用)', []],
        ['menu_page_number', '顯示當前頁碼及點擊暫停翻頁', '顯示當前頁碼及點擊暫停翻頁', true],
        ['menu_history', '添加歷史記錄+修改地址/標題', '添加歷史記錄+修改地址/標題', true],
        ['menu_customRules', '自定義翻頁規則', '自定義翻頁規則', {}],
        ['menu_autoScrollSpeed', '自動捲頁速度', '自動捲頁速度', 40]
    ];
    // 翻頁閘門由兩個獨立旗標組成，不可再合併為一個：
    //   userPaused — 使用者意圖（頁碼按鈕左鍵切換），只有使用者能改
    //   pagerBusy  — 機器狀態（interval 節流窗、type 6 iframe 擷取互斥），只有流程能改
    // 兩者混用時，節流計時器會擦掉使用者的暫停、使用者點擊也會解開機器鎖。
    var menuId = [], curSite = {SiteTypeID: 0}, DBSite, DBSite2, DBSiteNow,
        userPaused = false, pagerBusy = false, pageNum = {now: 1, _now: 1},
        urlC = false, nowLocation = '', lp = location.pathname, curSiteKey = '';

    // 初始化 GM 存儲
    for (let i = 0; i < menuAll.length; i++) {
        if (GM_getValue(menuAll[i][0]) == null) GM_setValue(menuAll[i][0], menuAll[i][3]);
    }

    function isUrlC() { urlC = true; }

    // ========== 內建規則 ==========

    function setDBSite() {
        DBSite = {
            // ---- 個人自訂規則 ----
            novel543: {
                host: ['look.thisiscm.com', 'look.twword.com'],
                url: "/\\d+_\\d+/",
                style: 'ins.clickforceads, iframe.cfadif, div[id*="tam-ad"], div[id*="cfad"], ad {display: none !important;}',
                history: true, popupBlock: true,
                pager: {
                    nextL: '(//a[contains(text(),"下一章")])[last()]',
                    pageE: '.chapter-content',
                    replaceE: '.foot-nav',
                    scrollD: 3000
                },
                function: {
                    bF: function(pageE) { return cleanContent(pageE); },
                    aF: function() { cleanContent(getAll('.chapter-content')); var first = document.querySelector('.chapter-content .content'); if (first && first.style.fontSize) { var all = document.querySelectorAll('.chapter-content .content'); for (var i = 1; i < all.length; i++) { all[i].style.fontSize = first.style.fontSize; } } }
                }
            },
            uukanshu: {
                host: 'uukanshu.cc',
                style: '.▶, iframe[src*="political-effort"], script[src*="political-effort"], script[src*="grown-mouth"]',
                history: true, retry: 3000, popupBlock: true,
                pager: { nextL: '#linkNext', pageE: '.readcotent', replaceE: '.mulu-box', scrollD: 3000 },
                function: {
                    bF: function(pageE) { return cleanContent(pageE); },
                    aF: "const els = document.querySelectorAll('.readcotent'); if (els.length > 1) els[els.length - 1].className = els[0].className;"
                }
            },
            '69shuba': {
                host: '69shuba.tw',
                style: 'div[id*="pf-"], script[src*="novelapis"], script[src*="pubfuture"], .ad, iframe {display: none !important;} #nr1, #nr1 * {text-align: center !important; font-size: 36px !important; line-height: 1.8 !important; color: #999 !important;} .nr_title {text-align: center !important; font-size: 24px !important; color: #ddd !important; display: block !important; margin: 20px 0 !important;}',
                history: true, retry: 3000, popupBlock: true,
                pager: { nextL: '#pb_next', pageE: '.nr_title, .nr_nr', replaceE: '.nr_page', scrollD: 3000 },
                function: {
                    bF: function(pageE) { return cleanContent(pageE); }
                }
            },
            '69shuba_com': {
                host: '/69shuba\\.com/',
                style: '.yueduad1, div[id*="ad-"], script[src*="novelapis"], script[src*="pubfuture"], .ad, iframe {display: none !important;} .txtnav {text-align: center !important; font-size: 36px !important; line-height: 1.8 !important; color: #999 !important;} h1.hide720 {text-align: center !important; font-size: 24px !important; color: #ddd !important; display: block !important; margin: 20px 0 !important;}',
                history: true, retry: 3000, popupBlock: true,
                pager: { nextL: '.page1 a:last-child', pageE: '.txtnav', replaceE: '.page1', scrollD: 3000 },
                function: {
                    bF: function(pageE) { return cleanContent(pageE); }
                }
            },
            uuread: {
                host: '/(^|\\.)uuread\\.tw$/',
                url: "/\\/chapter\\//",
                history: true, retry: 3000, popupBlock: true,
                pager: {
                    nextL: "(//div[contains(@class,'operate')]//a[contains(text(),'下一頁') or contains(text(),'下一章')])[last()]",
                    pageE: '.play-title, #nr',
                    replaceE: '.operate',
                    scrollD: 2000
                },
                function: {
                    bF: function(pageE) { return cleanContent(pageE); },
                    aF: function() {
                        // uuread 字體大小由客戶端 JS 套 inline style，XHR 取得的新頁沒有，
                        // 把首個 #nr 的 font-size 複製到後續插入的內容。
                        var all = document.querySelectorAll('.txt_tcontent');
                        if (all.length > 1 && all[0].style.fontSize) {
                            for (var i = 1; i < all.length; i++) all[i].style.fontSize = all[0].style.fontSize;
                        }
                    }
                }
            },
            qimao: {
                host: '/(^|\\.)qimao\\.com$/',
                // 只匹配真正的章節閱讀頁（reader/index/<書號> 或 shuku/<書號>-<章號>），
                // 避免在書庫 /shuku/ 或書籍詳情 /shuku/<書號>/ 頁無謂啟用 popupBlock。
                url: "/^\\/(reader\\/index\\/\\d+|shuku\\/\\d+-)/",
                // initSite 清理原始頁時同樣保護正文短句
                cleanOpts: { keepText: '.article' },
                history: true, retry: 3000, popupBlock: true,
                pager: {
                    // 下一章按鈕位於 .reader-footer，連結到 /shuku/ 路徑
                    nextL: "(//div[contains(@class,'reader-footer')]//a[contains(text(),'下一章') or contains(text(),'下一页') or contains(text(),'下一頁')])[last()]",
                    // 載入章節標題（.chapter-title）與正文（.chapter-detail-article，含字體 class）
                    pageE: '.chapter-title, .chapter-detail-article',
                    replaceE: '.reader-footer',
                    scrollD: 2000
                },
                function: {
                    // keepText: '.article' 讓 cleanContent 不對正文段落套用促銷關鍵字刪除，
                    // 避免誤刪含「VIP」等字樣的短句正文（七猫正文一句一個 <p>）。
                    bF: function(pageE) { return cleanContent(pageE, {keepText: '.article'}); },
                    aF: function() {
                        var all = document.querySelectorAll('.chapter-detail-article');
                        if (!all.length) return;
                        var last = all[all.length - 1];
                        // 付費牆偵測：七猫對免費試讀範圍外的章節以 <div class="qm-canvas-txt"> 渲染，
                        // .chapter-detail-article 內無 <p> 正文，但 .chapter-title 與下一章連結仍在，
                        // 若不處理引擎會無限附加「只有標題的空章節」。偵測到即移除空章節並停止翻頁。
                        if (last.querySelector('.qm-canvas-txt') || last.querySelectorAll('p').length === 0) {
                            if (all.length > 1) last.remove();
                            var titles = document.querySelectorAll('.chapter-title');
                            if (titles.length > 1) titles[titles.length - 1].remove();
                            // 斷開 live footer 的下一章連結 → getNextE 從 live DOM 讀不到 → 乾淨停止
                            document.querySelectorAll('.reader-footer a').forEach(function(a) {
                                if (/下一章|下一页|下一頁/.test(a.textContent)) a.remove();
                            });
                            return;
                        }
                        // 正常頁：七猫字體大小由 .chapter-detail-article 上的 font-XX class 控制，
                        // XHR 取得的新頁為預設值；把首章的 font-XX class 複製到後續插入的內容。
                        if (all.length > 1) {
                            var fontClass = (all[0].className.match(/font-\d+/) || [])[0];
                            if (fontClass) {
                                for (var i = 1; i < all.length; i++) {
                                    all[i].className = all[i].className.replace(/\bfont-\d+\b/, '').trim() + ' ' + fontClass;
                                }
                            }
                        }
                        // 章節標題的大標樣式來自站方 CSS 的
                        // .chapter-detail-wrap-info .chapter-title，但插入的章節落在
                        // .chapter-detail-wrap-content 底下，選擇器不再命中，標題會縮成
                        // 14px 細體靠左。把首章標題的實際樣式複製過去 —— 值取自
                        // computed style 而非寫死，站方改版時會自動跟隨。
                        var titleEls = getAll('.chapter-title');
                        if (titleEls.length > 1) {
                            var titleBase = getComputedStyle(titleEls[0]);
                            var titleProps = ['fontSize', 'fontWeight', 'lineHeight', 'textAlign', 'color'];
                            for (var t = 1; t < titleEls.length; t++) {
                                if (titleEls[t].dataset.apTitleSynced) continue;
                                for (var q = 0; q < titleProps.length; q++) {
                                    titleEls[t].style[titleProps[q]] = titleBase[titleProps[q]];
                                }
                                titleEls[t].dataset.apTitleSynced = '1';
                            }
                        }
                    }
                }
            },
            hjwzw: {
                // 黃金屋中文（繁體 tw. / 簡體 www.）。手機站 t. / m. 版面與下一章機制不同，不在此規則範圍。
                host: '/^(tw|www)\\.hjwzw\\.com$/',
                // 只匹配章節閱讀頁 /Book/Read/<書號>,<章號>
                url: "/^\\/Book\\/Read\\/\\d+,\\d+/",
                // initSite 清理原始頁時同樣保護正文短句
                cleanOpts: { keepText: 'div[style*="text-indent"]' },
                history: true, retry: 3000, popupBlock: true,
                pager: {
                    // 底部導覽列「上一章 | 目錄 | 下一章」；最後一章該處為純文字「末頁」而非連結，
                    // 取不到 href 即自然停止翻頁，不需額外的結尾偵測。
                    nextL: "(//a[contains(text(),'下一章')])[last()]",
                    // 站方版面全用 inline style，正文容器沒有 class/id：
                    // 標題取頁面上唯一的 <h1>，正文取帶 text-indent 的 div。
                    // 同款 style 的 div 有兩個，第二個只有「請記住本站域名」頁尾，
                    // 以字數門檻排除（不用 [1] 位置條件，否則插入後仍指向首章而插錯位置）。
                    pageE: "//h1 | //div[contains(@style,'text-indent: 2em') and string-length(normalize-space(.)) > 100]",
                    replaceE: "//div[contains(@style,'width: 1000px') and contains(@style,'font-size: 20px')]",
                    scrollD: 2000
                },
                function: {
                    bF: function(pageE) {
                        pageE.forEach(function(el) {
                            if (!el.getAttribute || (el.getAttribute('style') || '').indexOf('text-indent') === -1) return;
                            // 每章正文開頭固定重複「請記住本站域名: 黃金屋」與「書名 章節名」兩行，
                            // 插入時移除，避免夾在連續章節之間打斷閱讀。
                            if (!el.querySelector('p')) return;   // 無 <p> 的異常版面不動，避免整章被清空
                            while (el.firstChild && !(el.firstChild.nodeType === 1 && el.firstChild.tagName === 'P')) {
                                el.firstChild.remove();
                            }
                            var first = el.querySelector('p');
                            if (first && first.querySelector('a[href*="/Book/"]')) first.remove();
                        });
                        // keepText 讓 cleanContent 不對正文段落套用促銷關鍵字刪除（正文一句一個 <p>，
                        // 短句若含「VIP」等字樣會被誤刪）。
                        return cleanContent(pageE, {keepText: 'div[style*="text-indent"]'});
                    }
                }
            },
            thepaperbooks: {
                // 小說站（8book 系）。伺服器對爬蟲/無頭瀏覽器偽裝（cloaking）成
                // 論文書籍關鍵字農場頁；真實瀏覽器中由內嵌混淆 script 渲染出
                // 小說閱讀器：標題 #subtitle、內文 #text（單一大 <p>）、
                // 上下導覽 .read-top-set / .read_bottom（含「上一篇/章節列表/下一篇」）。
                // XHR 取回的 HTML 中 #text 為空（內文只能由該 script 在瀏覽器渲染），
                // 故用 type 6：隱藏 iframe 載入下一章（同源 ?<章節號>），
                // 待站方 JS 渲染完成後自 iframe 文件擷取插入。
                host: '/(^|\\.)thepaperbooks\\.com$/',
                url: "/^\\/read\\/\\d+/",
                history: true, retry: 3000, popupBlock: true,
                // initSite 的 popupBlock 清理保護單一大 <p> 正文
                cleanOpts: { keepText: '#text' },
                pager: {
                    type: 6,
                    // 殼層防護：使用者環境可能是「殼層頁 + 閱讀器 iframe」雙框架，
                    // 兩者的 URL 都是 /read/ 形式、都會匹配本規則。只有閱讀器
                    // 框架有 #text；殼層框架安靜停用，避免空轉重試洗版。
                    nextL: function() {
                        if (!document.querySelector('#text')) {
                            if (!window.__tpbShellLogged) {
                                window.__tpbShellLogged = true;
                                console.info('[MyAutoPager] 本框架無閱讀器容器（殼層頁），停用翻頁；閱讀器框架將接手');
                            }
                            return '';
                        }
                        var a = getXpath("(//a[contains(text(),'下一篇')])[last()]");
                        return (a && a.href && a.href.slice(0, 4) === 'http') ? a.href : '';
                    },
                    pageE: '#subtitle, #text',
                    replaceE: '.read-top-set, .read_bottom',
                    // 等待 iframe 內混淆 script 渲染內文
                    loadTime: 1500,
                    scrollD: 2000
                },
                function: {
                    bF: function(pageE) {
                        // iframe 若拿到未渲染/偽裝版（#text 為空——站方對高頻請求
                        // 會降級供應），放棄本次插入交由引擎重試，避免插入空章節
                        var txt = pageE.filter(function(el) { return el.id === 'text'; })[0];
                        if (!txt || txt.textContent.replace(/\s+/g, '').length < 50) {
                            console.warn('[MyAutoPager] 下一章內文尚未渲染（可能為偽裝/降級頁），放棄本次擷取');
                            return [];
                        }
                        // 擷取內容可能已被站方後插廣告容器，清理；keepText 保護正文
                        return cleanContent(pageE, {keepText: '#text'});
                    },
                    aF: function() {
                        // 同步站方閱讀記錄：站方腳本只在頂層視窗寫 localStorage
                        // 'history'（值格式 items:[{id,url,eps}]，每書一筆、記最後
                        // 閱讀章節；目錄頁的「瀏覽記錄」讀取此值），我們的章節
                        // 經 iframe 載入不會被記錄，插入後在頂層照原格式補寫。
                        try {
                            var book = (location.pathname.match(/read\/(\d+)/) || [])[1];
                            var ch = (curSite.pageUrl.match(/\?(\d+)/) || [])[1];
                            if (!book || !ch) return;
                            var subs = document.querySelectorAll('#subtitle');
                            var eps = subs.length ? subs[subs.length - 1].textContent.trim() : '';
                            var items = [];
                            try { items = JSON.parse((localStorage.getItem('history') || 'items:[]').replace(/^items:/, '')); } catch (e2) {}
                            // 站方以 8book.com 網址記錄（sport. 子網域上亦然），沿用其格式
                            var url = 'https://8book.com/read/' + book + '/?' + ch + '_1';
                            var hit = false;
                            for (var i = 0; i < items.length; i++) {
                                if (String(items[i].id) === book) { items[i].url = url; items[i].eps = eps; hit = true; break; }
                            }
                            if (!hit) items.unshift({ id: book, url: url, eps: eps });
                            localStorage.setItem('history', 'items:' + JSON.stringify(items));
                        } catch (e) { /* 記錄失敗不影響翻頁 */ }
                    }
                }
            },

            ixdzs: {
                // 愛下電子書（繁中 .hk/.tw、簡中 ixdzs8.com，同一平台）
                host: '/(^|\\.)(ixdzs\\.hk|ixdzs\\.tw|ixdzs8\\.com)$/',
                url: "/^\\/read\\/\\d+\\/p\\d+\\.html/",
                history: true, retry: 3000, popupBlock: true,
                // 正文一句一個 <p>，keepText 防推廣關鍵字誤刪
                cleanOpts: { keepText: '.page-content section' },
                pager: {
                    // 末章的下一章連結指向 end.html（完本頁），[href*="/p"] 排除之
                    // → nextL 落空即乾淨停止
                    nextL: 'a.chapter-next[href*="/p"]',
                    // 含 <h3> 章節標題與 <section> 正文
                    pageE: 'article.page-content',
                    replaceE: '.page-turn',
                    scrollD: 2000
                },
                function: {
                    bF: function(pageE) { return cleanContent(pageE, {keepText: '.page-content section'}); }
                }
            },
            ttks: {
                // 天天看小說（AMP 頁面，正文與上下章導航各自是一個 .content）
                host: '/(^|\\.)ttks\\.tw$/',
                url: "/^\\/novel\\/chapters\\/[^\\/]+\\/\\d+\\.html/",
                // 段落間插入的文字廣告與版面廣告槽
                style: '.txtad, ins.pubadx-slot, div[id^="supr-ad-container"] {display: none !important;}',
                history: true, retry: 3000, popupBlock: true,
                // 正文一句一個 <p>，keepText 防推廣關鍵字誤刪
                cleanOpts: { keepText: '.content' },
                pager: {
                    // 末章的下一章連結指向目錄 index.html，:not 排除之 → nextL 落空即乾淨停止
                    nextL: '#linkNext:not([href*="index.html"])',
                    // .frame_body 下有兩個 .content（正文、上下章導航），用 :has 區分；
                    // .title 內是章節標題 <h1>
                    pageE: '.frame_body > .title, .frame_body > .content:not(:has(.next_page))',
                    replaceE: '.frame_body > .content:has(.next_page)',
                    scrollD: 2000
                },
                function: {
                    bF: function(pageE) {
                        // 正文尾端的功能列（添加書籤／返回目錄／分享）每章都有，
                        // 不移除的話每翻一章就重複堆一組。
                        pageE.forEach(function(el) {
                            el.querySelectorAll('.div_feedback, .social_share_frame, .txtad').forEach(function(n) { n.remove(); });
                        });
                        return cleanContent(pageE, {keepText: '.content'});
                    },
                    aF: function() {
                        // 站方以 inline color 控制 12 種配色：正文 <p> 的 color 由伺服器輸出，
                        // 但章節標題 <h1> 的 color 是客戶端 JS 載入後才補上的，XHR 取得的新頁沒有，
                        // 插入的標題會掉回站方 CSS 預設色（深藍灰），與首章的黑色不一致。
                        var h1s = getAll('.frame_body > .title h1');
                        var titleColor = h1s.length ? h1s[0].style.color : '';
                        if (titleColor) {
                            for (var i = 1; i < h1s.length; i++) h1s[i].style.color = titleColor;
                        }
                        // 使用者切換配色後才插入的章節，正文仍是伺服器預設色，一併同步。
                        // （切換當下站方會重套現有 DOM，故只需處理之後插入的內容）
                        var bodies = getAll('.frame_body > .content:not(:has(.next_page))');
                        var firstP = bodies.length ? bodies[0].querySelector('p') : null;
                        var textColor = firstP ? firstP.style.color : '';
                        if (!textColor) return;
                        for (var j = 1; j < bodies.length; j++) {
                            if (bodies[j].dataset.apColorSynced === textColor) continue;
                            bodies[j].querySelectorAll('p').forEach(function(p) { p.style.color = textColor; });
                            bodies[j].dataset.apColorSynced = textColor;
                        }
                    }
                }
            },
            twkan: {
                // 台灣小說網（與 69shuba 同模板：.txtnav 章節區塊、.page1 上下章導航）
                host: '/(^|\\.)twkan\\.com$/',
                url: "/^\\/txt\\/\\d+\\/\\d+/",
                // 正文中夾的文字廣告與版位（皆為 script + ins/div 的空殼）
                style: '.txtad, .txtcenter, ins.pubadx-slot {display: none !important;}',
                history: true, retry: 3000, popupBlock: true,
                pager: {
                    // 末章的「下一章」指向完本頁 end.html，:not 排除之 → nextL 落空即乾淨停止；
                    // [href*="/txt/"] 另擋掉導航列缺「下一章」時 last-child 落到「目錄」的情況
                    nextL: '.page1 a:last-child[href*="/txt/"]:not([href*="end.html"])',
                    // .txtnav 一塊涵蓋 h1 章節標題、.txtinfo 章節資訊與正文
                    pageE: '.txtnav',
                    replaceE: '.page1',
                    scrollD: 2000
                },
                function: {
                    // 正文是純文字節點 + <br>，不是 <p>，不會被推廣關鍵字規則掃到，
                    // 故不需 keepText；廣告空殼由 cleanContent 一併清掉。
                    bF: function(pageE) { return cleanContent(pageE); }
                }
            },
            novelstw: {
                // 繁體小說（novels.com.tw）：一章拆成多頁（206331926.html → _2.html → _3.html），
                // 正文加密下發，見 novelsTwDecrypt()
                host: '/(^|\\.)novels\\.com\\.tw$/',
                url: "/^\\/novels\\/[^\\/]+\\/\\d+(_\\d+)?\\.html/",
                // 首頁正文中夾的廣告版位（插入的頁面由 cleanContent 清掉）
                style: '#article ins, #article iframe, #article [id^="div-gpt-ad"], #article [id^="div-tam-ad"], #mys-wrapper {display: none !important;}',
                history: true, retry: 3000, popupBlock: true,
                // 正文一句一個 <p>，keepText 防推廣關鍵字誤刪
                cleanOpts: { keepText: '#article' },
                pager: {
                    // 末章末頁的「沒有了」指回書頁（/ 結尾），[href$=".html"] 排除之 → nextL 落空即乾淨停止
                    // 網址帶 ?aid=… 進站時，站方會把參數接到每個連結後面（…_2.html?aid=…），結尾不再是 .html，故另列一種
                    nextL: 'a#next_url[href$=".html"], a#next_url[href*=".html?"]',
                    // .text_title 含 h1（「第N章 …（2 / 3）」）與書名作者資訊列，#article 是正文
                    pageE: '.section_style > .text_title, #article',
                    replaceE: '.read_nav',
                    scrollD: 2000
                },
                function: {
                    bF: function(pageE) {
                        // 書名／作者／字數資訊列每頁都有，只留首頁那份
                        pageE.forEach(function(el) { getAllCSS('.text_info', el).forEach(function(n) { n.remove(); }); });
                        // 解密必須在 cleanContent 之前：cleanContent 會移除裝著密文的 <script>
                        return cleanContent(novelsTwDecrypt(pageE), {keepText: '#article'});
                    }
                }
            },
            oop: {
                // oop.tw（短篇小說）：一章拆成多頁（a22487a.html → a22487_2a.html），
                // 章內「下一頁」與跨章「下一章」都是 #next_url
                host: '/(^|\\.)oop\\.tw$/',
                url: "/^\\/areada\\/[^\\/]+\\/a\\d+(_\\d+)?a\\.html/",
                // 首頁正文中夾的廣告版位（插入的頁面由 cleanContent 清掉）；
                // 首頁 h1 靠 .chapter-header 置中，插入的 h1 不在其內，故統一指定置中；
                // 大螢幕上正文區塊會撐滿整個寬度、文字全擠在左側，故限寬 40em（約 40 字一行）並水平置中
                style: '#article .mid-content-ad, #article [id^="onead"], #article ins, #article iframe, .ss-vip-ad {display: none !important;} h1.chapter-title {text-align: center !important;} #article {max-width: 40em; margin-left: auto !important; margin-right: auto !important;}',
                history: true, retry: 3000, popupBlock: true,
                // 正文一句一個 <p>，keepText 防推廣關鍵字誤刪
                cleanOpts: { keepText: '#article' },
                pager: {
                    // 末章末頁的「沒有了」指回書頁（/ 結尾），[href$=".html"] 排除之 → nextL 落空即乾淨停止
                    nextL: 'a#next_url[href$=".html"]',
                    // h1 只有章號（同章各頁相同），「第N章 標題」在 #article 第一段
                    pageE: 'h1.chapter-title, #article',
                    replaceE: '.reading-nav',
                    scrollD: 2000
                },
                function: {
                    bF: function(pageE) { return cleanContent(oopFix(pageE), {keepText: '#article'}); }
                }
            },

            // ---- 搜尋引擎 ----
            google: {
                host: '/^www\\.google\\./i',
                url: function() { urlC = true; if (lp === '/search') { curSite = DBSite.google; } },
                style: '#botstuff',
                history: true,
                pager: {
                    nextL: 'a#pnnext, a[aria-label="Next"], a[aria-label="下一頁"], a[aria-label="下一页"]',
                    pageE: '#rso > div',
                    replaceE: '#botstuff'
                }
            },
            "必應搜索": {
                host: ['www.bing.com', 'cn.bing.com', 'www4.bing.com', 'global.bing.com'],
                url: function() { urlC = true; if (lp == '/search') { curSite = DBSite["必應搜索"]; if (isMobile()) { curSite.blank = 3; curSite.pager.type = 6; curSite.pager.loadTime = 1500; curSite.pager.scrollD = 3000; } } },
                style: '#b_footer,.b_msg,#bnp_rich_div,.cn_related_search_upsell_container',
                history: true,
                pager: {
                    nextL: 'a.sb_pagN,a.sb_halfnext,a.sb_fullnpl',
                    pageE: '#b_results>li.b_algo',
                    replaceE: '#b_results>.b_pag,#b_PagAboveFooter'
                },
                function: {
                    bF: function(pageE) { pageE.forEach(function (one) { getAllCSS('div.rms_iac[data-src]', one).forEach(function (one1) { one1.outerHTML = '<img src="' + one1.dataset.src + '" height="32" width="32" role="presentation" class="rms_img">'; }); }); return pageE; }
                }
            },
            baidu: {
                host: 'www.baidu.com',
                url: function() { if (lp === '/s') { curSite = DBSite.baidu; } },
                style: '#page, #rs_new, #searchTag',
                history: true,
                pager: {
                    nextL: '#page a.n, a.page-inner_2jZi2+a',
                    pageE: '#content_left > div.result, #content_left > div.c-container',
                    replaceE: '#page, #rs_new'
                }
            },
            sogou: {
                host: 'www.sogou.com',
                url: function() { if (lp === '/web' || lp === '/sogou') { curSite = DBSite.sogou; } },
                style: '#pagebar_container',
                history: true,
                pager: {
                    nextL: 'a#sogou_next, a#pager_next, a[id="sogou_next"]',
                    pageE: '.results .vrwrap, .results .rb',
                    replaceE: '#pagebar_container'
                }
            },
            duckduckgo: {
                host: '/^(www\\.)?duckduckgo\\.com$/i',
                url: function() { if (lp === '/') { curSite = DBSite.duckduckgo; } },
                pager: {
                    type: 2,
                    nextL: 'a[data-testid="next"], button#more-results, a.result--more__btn',
                    isHidden: true,
                    interval: 1000
                }
            },

            // ---- CMS 通用規則 ----
            wp_article: {
                host: '/./i',
                url: function() {
                    if (!getCSS('link[href*="/wp-content/" i], script[src*="/wp-content/" i], link[href*="/wp-includes/" i], script[src*="/wp-includes/" i], head>meta[name=generator][content*="WordPress" i]')) return false;
                    if (!indexOF('/post/') && !getCSS('#comments, .comments-area, #disqus_thread')) {
                        // 偵測下一頁連結
                        if (getCSS('a.next, a.next-page')) {
                            curSite = DBSite.wp_article; curSite.pager.nextL = 'a.next, a.next-page';
                        } else if (getCSS('a[rel="next" i], a[aria-label="next" i], a[aria-label="Next Page" i], a[aria-label="下一頁"], a[title="下一頁"]')) {
                            curSite = DBSite.wp_article; curSite.pager.nextL = 'a[rel="next" i], a[aria-label="next" i], a[aria-label="Next Page" i], a[aria-label="下一頁"], a[title="下一頁"]';
                        } else if (getCSS('li.next-page > a, li.next > a, li.pagination-next>a')) {
                            curSite = DBSite.wp_article; curSite.pager.nextL = 'li.next-page > a, li.next > a, li.pagination-next>a';
                        } else if (getCSS('span.current+a')) {
                            curSite = DBSite.wp_article; curSite.pager.nextL = 'span.current+a';
                        } else if (getCSS('.nav-previous a, a.nav-previous')) {
                            curSite = DBSite.wp_article; curSite.pager.nextL = '.nav-previous a, a.nav-previous';
                        } else {
                            return false;
                        }
                        // 偵測 pageE
                        if (getAllCSS('article[id^="post-"]').length > 3) {
                            curSite.pager.pageE = 'article[id^="post-"]';
                        } else if (getAllCSS('article[class]').length > 3) {
                            curSite.pager.pageE = 'article[class]';
                        } else if (getAllCSS('div[id^="post-"]').length > 3) {
                            curSite.pager.pageE = 'div[id^="post-"]';
                        } else if (getAllCSS('.post').length > 3) {
                            curSite.pager.pageE = '.post';
                        } else {
                            return false;
                        }
                    } else {
                        return false;
                    }
                },
                style: 'img[data-src], img[data-original] {opacity: 1 !important;}',
                blank: 3,
                pager: {
                    replaceE: '#nav-below, nav.navigation, nav.paging-navigation, #pagination:not([class*="entry"]), .pagination:not([class*="entry"]), .wp-pagenavi, .pagenavi, nav[role="navigation"], ul[class*="-pagination"]',
                    forceHTTPS: true,
                    scrollD: 3000
                },
                function: {
                    bF: src_bF
                }
            },
            wp_article_post: {
                host: '/./i',
                url: function() {
                    if (!getCSS('link[href*="/wp-content/" i], script[src*="/wp-content/" i], link[href*="/wp-includes/" i], script[src*="/wp-includes/" i], head>meta[name=generator][content*="WordPress" i]')) return false;
                    if (getXpath('(//*[contains(@class, "post-page-numbers") and contains(@class, "current")])[last()]/following-sibling::a[1]')) {
                        curSite = DBSite.wp_article_post;
                        curSite.pager.nextL = '(//*[contains(@class, "post-page-numbers") and contains(@class, "current")])[last()]/following-sibling::a[1]';
                        curSite.pager.replaceE = '//a[contains(@class,"post-page-numbers")]/..';
                        // 偵測 pageE
                        if (getAllCSS('.entry-content').length == 1) {
                            curSite.pager.pageE = '.entry-content>*:not(.page-links):not(.post-links):not(.pagination):not(footer):not([class*=pagination])';
                        } else if (getAllCSS('.article-content').length == 1) {
                            curSite.pager.pageE = '.article-content>*:not(.page-links):not(.post-links):not(.pagination):not(footer):not([class*=pagination])';
                        } else if (getAllCSS('article').length == 1) {
                            curSite.pager.pageE = 'article>*:not(.page-links):not(.post-links):not(.pagination):not(footer):not([class*=pagination])';
                        } else {
                            return false;
                        }
                    } else {
                        return false;
                    }
                },
                pager: {
                    type: 1,
                    scrollD: 3000
                },
                function: {
                    bF: src_bF
                }
            },
            discuz_guide: {
                host: '/./i',
                url: function() {
                    if (!getCSS('head>meta[name="generator" i][content*="Discuz" i]') && !getCSS('body[id="nv_forum"][class^="pg_"]')) return false;
                    if (getCSS('a.nxt:not([href^="javascript"]), a.next:not([href^="javascript"])') && getCSS('tbody[id^="normalthread_"], tbody[id^="stickthread_"]')) {
                        curSite = DBSite.discuz_guide;
                    } else {
                        return false;
                    }
                },
                pager: {
                    nextL: 'a.nxt:not([href^="javascript"]) ,a.next:not([href^="javascript"])',
                    pageE: 'tbody[id^="normalthread_"],tbody[id^="stickthread_"]',
                    replaceE: '.pg, .pages',
                    forceHTTPS: true
                }
            },
            discuz_thread: {
                host: '/./i',
                url: function() {
                    if (!getCSS('head>meta[name="generator" i][content*="Discuz" i]') && !getCSS('body[id="nv_forum"][class^="pg_"]')) return false;
                    if (getCSS('a.nxt:not([href^="javascript"]), a.next:not([href^="javascript"])') && getCSS('#postlist > div[id^="post_"], form>.viewthread')) {
                        curSite = DBSite.discuz_thread;
                    } else {
                        return false;
                    }
                },
                thread: true,
                style: '.pgbtn, .viewthread:not(:first-of-type)>h1, .viewthread:not(:first-of-type)>ins, .viewthread:not(:first-of-type)>.headactions {display: none;}',
                pager: {
                    nextL: 'a.nxt:not([href^="javascript"]) ,a.next:not([href^="javascript"])',
                    pageE: '#postlist > div[id^="post_"], form>.viewthread',
                    replaceE: '//div[contains(@class,"pg") or contains(@class,"pages")][./a[contains(@class,"nxt") or contains(@class,"next") or contains(@class,"prev")][not(contains(@href,"javascript") or contains(@href,"commentmore"))]]',
                    forceHTTPS: true
                },
                function: {
                    bF: src_bF,
                    bFp: [0, 'img[file]', 'file']
                }
            },

            // ---- 常用網站 ----
            zhihu: {
                host: 'www.zhihu.com',
                url: function() { urlC = true; if (indexOF('/search') || indexOF('/topic') || indexOF('/collection')) { curSite = DBSite.zhihu; } },
                pager: {
                    type: 2,
                    nextL: 'button.QuestionMainAction, a[data-za-detail-view-element_name="NextPage"], a[rel="next"]',
                    isHidden: true,
                    interval: 1000
                }
            },
            github: {
                host: 'github.com',
                url: function() { urlC = true; if (indexOF('/issues') || indexOF('/discussions') || indexOF('/pulls') || indexOF('/search')) { curSite = DBSite.github; } },
                pager: {
                    nextL: 'a.next_page, a[rel="next"]',
                    pageE: 'div[id^="issue_"], div.js-navigation-container > div, div[data-testid="results-list"] > div',
                    replaceE: '.paginate-container, nav[aria-label="Pagination"]'
                }
            },
            greasyfork: {
                host: '/^(www\\.)?greasyfork\\.org$/i',
                url: function() { if (indexOF('/scripts') || indexOF('/users')) { curSite = DBSite.greasyfork; } },
                blank: 4,
                pager: {
                    nextL: 'li.pagination-next > a, a[rel="next"]',
                    pageE: '#browse-script-list > li, ol.script-list > li',
                    replaceE: '.pagination'
                }
            },
            stackoverflow: {
                host: '/stackoverflow\\.com|stackexchange\\.com|superuser\\.com|serverfault\\.com|askubuntu\\.com/i',
                url: function() { if (indexOF('/questions') || indexOF('/search')) { curSite = DBSite.stackoverflow; } },
                blank: 4,
                pager: {
                    nextL: 'a[rel="next"]',
                    pageE: '#questions .s-post-summary, .js-search-results .s-post-summary, #question-mini-list .s-post-summary',
                    replaceE: '.s-pagination'
                }
            },
            v2ex: {
                host: '/^(www\\.)?v2ex\\.com$/i',
                url: function() { urlC = true; if (lp === '/' || indexOF('/go/') || indexOF('/recent') || indexOF('/t/')) { curSite = DBSite.v2ex; } },
                pager: {
                    nextL: 'a.page_normal:last-of-type, a.page_current+a',
                    pageE: '.cell.item, div[id^="r_"]',
                    replaceE: '.cell:last-of-type .page_normal, .cell:last-of-type .page_current'
                }
            }
        };
    }
    setDBSite();

    // ========== 規則合併 ==========

    function mergeRules() {
        let _customRules = GM_getValue('menu_customRules', {});
        if (Object.prototype.toString.call(_customRules) !== '[object Object]') _customRules = {};
        let _customKeys = Object.keys(_customRules);

        if (_customKeys.length === 0) {
            DBSite2 = JSON.parse(JSON.stringify(DBSite));
        } else {
            let _builtinKeys = Object.keys(DBSite);
            for (let i = 0; i < _customKeys.length; i++) {
                let key = _customKeys[i];
                if (_builtinKeys.indexOf(key) !== -1) {
                    if (_customRules[key].inherits === true) {
                        if (_customRules[key].pager && DBSite[key].pager) {
                            _customRules[key].pager = Object.assign({}, DBSite[key].pager, _customRules[key].pager);
                        }
                        _customRules[key] = Object.assign({}, DBSite[key], _customRules[key]);
                    }
                    delete DBSite[key];
                }
            }
            DBSite = Object.assign({}, _customRules, DBSite);
            DBSite2 = Object.assign({}, JSON.parse(JSON.stringify(_customRules)), JSON.parse(JSON.stringify(DBSite)));
        }

        // 生成 SiteTypeID
        let num = 0;
        for (let val in DBSite) { DBSite[val].SiteTypeID = ++num; }
    }
    mergeRules();

    // ========== 暴露 API ==========

    window.autoPage = {
        lp: () => location.pathname, indexOF, isMobile, isUrlC,
        isPager: function() { return false; },
        isTitle, getAll, getOne, getAllXpath, getXpath, getAllCSS, getCSS,
        getNextE: function() { return ''; }, getNextEP: function() { return ''; },
        getNextSP: function() { return ''; }, getNextEPN: function() { return ''; },
        getNextUPN: function() { return ''; }, getNextUP: function() { return ''; },
        getNextF: function() { return ''; }, getSearch, getCookie,
        insStyle, insScript, cleanuEvent: function() {},
        src_bF: function(p) { return p; }, xs_bF: function(p) { return p; },
        pageNumIncrement: function() {}
    };

    // ========== 規則匹配 ==========

    function matchRule() {
        curSite = {SiteTypeID: 0};
        urlC = false;
        const disableList = GM_getValue('menu_disable', []);
        const isDisabled = disableList.indexOf(location.hostname) !== -1;

        for (let key in DBSite) {
            let rule = DBSite[key];
            DBSiteNow = rule;

            // 1. host 匹配
            if (!matchHost(rule.host)) continue;

            // 2. url 匹配（可選）
            if (rule.url !== undefined && !matchUrl(rule.url, rule)) continue;

            // 3. 禁用清單
            if (isDisabled) {
                curSite = {SiteTypeID: 0};
                return;
            }

            curSite = rule;
            curSiteKey = key;
            console.info('[MyAutoPager] 匹配規則:', key);
            return;
        }
    }

    function matchSingleHost(h) {
        if (typeof h === 'string' && h.charAt(0) === '/' && h.charAt(h.length - 1) === '/') {
            return new RegExp(h.slice(1, -1)).test(location.hostname);
        }
        return location.hostname === h;
    }

    function matchHost(host) {
        if (!host) return false;
        if (typeof host === 'string') return matchSingleHost(host);
        if (Array.isArray(host)) return host.some(matchSingleHost);
        return false;
    }

    function matchUrl(url, rule) {
        if (typeof url === 'string') {
            if (url.charAt(0) === '/' && url.charAt(url.length - 1) === '/') {
                return new RegExp(url.slice(1, -1)).test(location.pathname + location.search);
            }
            try {
                return new Function('fun', 'rule', url)(window.autoPage, rule);
            } catch (e) {
                console.error('[MyAutoPager] url 規則執行錯誤:', url, e);
                return false;
            }
        }
        if (typeof url === 'function') {
            return url(window.autoPage, rule);
        }
        return false;
    }

    function isPager(type) {
        if (!type) {
            if (!DBSiteNow || !DBSiteNow.pager) return false;
            let pType = DBSiteNow.pager.type;
            if (pType === undefined || pType === 1 || pType === 6) {
                if (typeof DBSiteNow.pager.nextL === 'string' && !DBSiteNow.pager.nextL.match(/^js;/i)) {
                    type = DBSiteNow.pager.pageE ? 'n,p' : 'n';
                } else if (DBSiteNow.pager.pageE) {
                    type = 'p';
                }
            } else if (pType === 2) {
                if (typeof DBSiteNow.pager.nextL === 'string' && !DBSiteNow.pager.nextL.match(/^js;/i)) type = 'n';
            }
            if (!type) return false;
        }
        const typeArr = type.split(',');
        for (let i = 0; i < typeArr.length; i++) {
            switch (typeArr[i]) {
                case 'n': if (!getOne(DBSiteNow.pager.nextL)) return false; break;
                case 'p': if (!getOne(DBSiteNow.pager.pageE)) return false; break;
                case 'i': if (!getOne(DBSiteNow.pager.insertP[0])) return false; break;
                case 'r': if (!getOne(DBSiteNow.pager.replaceE)) return false; break;
            }
        }
        return true;
    }

    window.autoPage.isPager = isPager;

    // ========== 核心翻頁引擎 ==========

    // 滾動事件監聯（延遲 1 秒啟動，避免頁面載入時立即觸發）
    var _scrollHandler = null; // 防止 SPA 導航時重複註冊
    function windowScroll(fn1) {
        var beforeScrollTop = document.documentElement.scrollTop || document.body.scrollTop,
            fn = fn1 || function () {};

        // 移除上一次的 scroll handler（SPA 重新匹配規則時）
        if (_scrollHandler) {
            window.removeEventListener('scroll', _scrollHandler, false);
            _scrollHandler = null;
        }

        setTimeout(function () {
            // 避免網頁內容太少，高度撐不起滾動條而無法觸發翻頁
            let scrollTop = document.documentElement.scrollTop || window.pageYOffset || document.body.scrollTop,
                scrollHeight = window.innerHeight || document.documentElement.clientHeight;
            if (scrollTop === 0 && document.documentElement.scrollHeight === scrollHeight) {
                insStyle(`html, body {min-height: ${document.documentElement.scrollHeight + 10}px;}`);
            }

            _scrollHandler = function (e) {
                var afterScrollTop = document.documentElement.scrollTop || document.body.scrollTop,
                    delta = afterScrollTop - beforeScrollTop;
                if (delta == 0) return false;
                fn(delta > 0 ? 'down' : 'up', e);
                beforeScrollTop = afterScrollTop;
            };
            window.addEventListener('scroll', _scrollHandler, false);
        }, 1000);
    }

    // 翻頁間隔節流（機器狀態；不動 userPaused，故不會擦掉使用者的暫停）
    function intervalPause() {
        if (curSite.pager && curSite.pager.interval) {
            pagerBusy = true;
            setTimeout(function() { pagerBusy = false; }, curSite.pager.interval);
        }
    }

    // 設定 pager 預設值
    function setPagerDefaults() {
        if (curSite.pager.type === undefined) curSite.pager.type = 1;
        if (curSite.pager.scrollD === undefined) curSite.pager.scrollD = 2000;
        if (curSite.pager.interval === undefined) curSite.pager.interval = 500;
    }

    // 翻頁觸發的基準元素（取最後一個符合者，即目前畫面上最後一段正文）；回傳 null 表示以頁底為準
    function contentBaseElement() {
        let sel = curSite.pager.scrollE || (curSite.popupBlock ? curSite.pager.pageE : '');
        if (!sel) return null;
        let all = [];
        try { all = getAll(sel); } catch (e) {}
        return all.length ? all[all.length - 1] : null;
    }

    // 主入口：設定預設值並綁定滾動處理器
    function pageLoading() {
        if (curSite.SiteTypeID === 0 || !curSite.pager) return;
        setPagerDefaults();
        curSite.pageUrl = '';

        windowScroll(function (direction, e) {
            // 僅在向下滾動、使用者未暫停、流程不忙、且 SiteTypeID > 0 時觸發
            if (direction != 'down' || userPaused || pagerBusy || curSite.SiteTypeID == 0) return;

            let scrollTop = document.documentElement.scrollTop || window.pageYOffset || document.body.scrollTop,
                scrollHeight = window.innerHeight || document.documentElement.clientHeight,
                scrollD = curSite.pager.scrollD,
                triggered = false;

            // 觸發基準：正文底部，而非整頁底部。小說站正文下方常有很長的推薦書單、留言區
            // （如 oop.tw），以頁底為準時讀完正文還得再捲一大段才會載入下一章。
            // scrollE 指定基準元素；未指定時小說站規則以 pageE 最後一個元素為準，其餘規則維持頁底
            let baseE = contentBaseElement();
            if (baseE) {
                if (baseE.getBoundingClientRect().bottom - scrollHeight <= scrollD) triggered = true;
            } else if (document.documentElement.scrollHeight <= scrollHeight + scrollTop + scrollD) {
                triggered = true;
            }

            if (!triggered) return;

            // 依類型分派
            if (curSite.pager.type === 1) {
                intervalPause(); checkURL(fetchNextPage);
            } else if (curSite.pager.type === 2) {
                clickNextButton();
            } else if (curSite.pager.type === 6) {
                // 不呼叫 intervalPause()：iframeExtract 自身即以 pagerBusy 為
                // 「擷取中」互斥鎖（進入時設 true、擷取結束設回 false），
                // 若先開節流窗會讓它入口的 `if (pagerBusy) return` 直接退出。
                checkURL(iframeExtract);
            }
        });
    }

    // Type 2 按鈕點擊（Task 5 實作）
    function clickNextButton() {
        let btn = getOne(curSite.pager.nextL);
        if (!btn) return;
        if (curSite.pager.isHidden && isHidden(btn)) return;
        if (curSite.pager.nextText) {
            if (btn.innerText === curSite.pager.nextText) { btn.click(); pageNumIncrement(); }
        } else if (curSite.pager.nextTextOf) {
            if (btn.innerText.indexOf(curSite.pager.nextTextOf) > -1) { btn.click(); pageNumIncrement(); }
        } else if (curSite.pager.nextHTML) {
            if (btn.innerHTML === curSite.pager.nextHTML) { btn.click(); pageNumIncrement(); }
        } else {
            // 沒指定文字條件，直接點擊
            intervalPause();
            btn.click(); pageNumIncrement();
        }
    }
    // Type 6 iframe 擷取（Task 5 實作）
    function iframeExtract(src) {
        if (pagerBusy) return;
        pagerBusy = true;

        let existing = document.getElementById('Autopage_iframe');
        let iframe = existing || document.createElement('iframe');

        if (!existing) {
            iframe.id = 'Autopage_iframe';
            // name 讓框內的腳本實例（含跨域）能透過 window.name 自我識別並退出
            iframe.name = 'Autopage_iframe';
            insStyle('iframe#Autopage_iframe {position: absolute !important; top: -9999px !important; left: -9999px !important; width: 100% !important; height: 100% !important; border: none !important; z-index: -999 !important;}');
        }

        iframe.onload = function() {
            if (!curSite.pager.loadTime) curSite.pager.loadTime = 300;
            // 站方/廣告腳本可能把 iframe 再導航（onload 會多次觸發）：
            // 先清掉上一輪的計時器，避免疊加
            if (iframe._apTimer) { clearInterval(iframe._apTimer); iframe._apTimer = null; }
            let step = 0, timer = setInterval(function() {
                try {
                    let sh = (iframe.contentWindow.document.documentElement.scrollHeight || iframe.contentWindow.document.body.scrollHeight) / 10;
                    iframe.contentWindow.scrollTo(0, 999999);
                    iframe.contentWindow.scrollTo(0, sh * step);
                    if (++step === 12) {
                        clearInterval(timer); iframe._apTimer = null;
                        if (iframe._apWatchdog) { clearTimeout(iframe._apWatchdog); iframe._apWatchdog = null; }
                        processElements(iframe.contentWindow.document);
                        pagerBusy = false;
                    }
                } catch (e) {
                    // iframe 被導航至跨域等 → contentWindow 取用拋錯。
                    // 未保護時 clearInterval 永遠不會執行、pagerBusy 卡在 true，
                    // 翻頁從此死鎖。中止本輪並允許稍後重試。
                    clearInterval(timer); iframe._apTimer = null;
                    console.warn('[MyAutoPager] iframe 擷取中斷（可能被頁面腳本導航），稍後可重試', e);
                    pagerBusy = false;
                    setTimeout(function() { curSite.pageUrl = ''; }, curSite.retry || 3000);
                }
            }, curSite.pager.loadTime / 10);
            iframe._apTimer = timer;
        };

        iframe.src = src.replace(/#.+$/, '');

        // 看門狗：onload 遲遲不觸發（網路卡住）或流程異常時，
        // 解除 pagerBusy 死鎖並允許重試
        if (iframe._apWatchdog) clearTimeout(iframe._apWatchdog);
        iframe._apWatchdog = setTimeout(function() {
            iframe._apWatchdog = null;
            if (pagerBusy) {
                console.warn('[MyAutoPager] iframe 載入逾時，重置後可再次滾動重試');
                if (iframe._apTimer) { clearInterval(iframe._apTimer); iframe._apTimer = null; }
                pagerBusy = false;
                setTimeout(function() { curSite.pageUrl = ''; }, 1000);
            }
        }, (curSite.pager.loadTime || 300) + 20000);

        if (!existing) document.documentElement.appendChild(iframe);
    }
    // 強制新分頁開啟連結
    function forceTarget(pageE) {
        if (curSite.blank === 1) {
            // blank 1：在 <head> 插入 <base target="_blank">
            document.head.appendChild(document.createElement('base')).target = '_blank';

        } else if (curSite.blank === 5 || curSite.blank === 6) {
            // blank 5/6：克隆 <a> 並加上 target="_blank"（清除事件）
            if (!pageE) pageE = getAll(curSite.pager.pageE);
            pageE.forEach(function (dd) {
                getAllCSS('a[href]:not([target="_blank"]):not([href^="#"]):not([href^="javascript:"])', dd).forEach(function (a) {
                    if (a.href.slice(0, 4) == 'http') {
                        const clonedLink = a.cloneNode(true);
                        clonedLink.target = '_blank';
                        // blank 6：額外阻止冒泡，避免父元素事件委託捕獲
                        if (curSite.blank === 6) clonedLink.addEventListener('click', function(e) { e.stopPropagation(); });
                        a.insertAdjacentElement('afterend', clonedLink);
                        a.remove();
                    }
                });
            });
            return pageE;

        } else if (curSite.blank === 4) {
            // blank 4：直接對 pageE 中的 <a> 加上 target="_blank"
            if (!pageE) pageE = getAll(curSite.pager.pageE);
            pageE.forEach(function (dd) {
                getAllCSS('a[href]:not([target="_blank"]):not([onclick]):not([href^="#"]):not([href^="javascript:"])', dd).forEach(function (a) {
                    if (a.href.slice(0, 4) == 'http') { a.target = '_blank'; }
                });
            });
            return pageE;

        } else {
            // blank 2/3：事件委託，攔截 <a> 點擊，透過 GM_openInTab 開啟
            let d;
            if (curSite.blank === 2) {
                d = document.body;
            } else if (curSite.blank === 3) {
                let dd = toE5pop(getAll(curSite.pager.pageE));
                if (dd && dd.parentElement != null) d = dd.parentElement;
            }
            if (!d) return;

            function forceTarget_(target, e) {
                if (target.href && target.target != '_blank' && !(target.getAttribute('onclick')) && target.href.slice(0, 4) == 'http' && target.getAttribute('href').slice(0, 1) != '#') {
                    e.stopPropagation();
                    e.preventDefault();
                    GM_openInTab(target.href, {active: true, insert: true, setParent: true});
                }
            }
            d.addEventListener('click', function(e) {
                if (e.target.tagName === 'A') {
                    forceTarget_(e.target, e);
                } else {
                    let path = e.path || e.composedPath();
                    for (let i = 1; i < path.length - 4; i++) {
                        if (path[i].tagName === 'A') { forceTarget_(path[i], e); break; }
                    }
                }
            });
        }
    }

    // 檢查下一頁 URL 並呼叫回呼函數
    function checkURL(func) {
        if (!curSite.pager.nextL) return;
        if (typeof curSite.pager.nextL == 'function') {
            let tempUrl = curSite.pager.nextL();
            if (!tempUrl || tempUrl === curSite.pageUrl || tempUrl.slice(0, 4) !== 'http') return;
            curSite.pageUrl = tempUrl;
            func(curSite.pageUrl);
        } else if (curSite.pager.nextL.search(/^js;/i) === 0) {
            // 自訂規則中執行 JavaScript 代碼
            try {
                let tempUrl = new Function('fun', curSite.pager.nextL.slice(3))(window.autoPage);
                if (!tempUrl || tempUrl === curSite.pageUrl || tempUrl.slice(0, 4) !== 'http') return;
                curSite.pageUrl = tempUrl;
                func(curSite.pageUrl);
            } catch (e) {
                console.error('[MyAutoPager] nextL JS 代碼有誤：\n', curSite.pager.nextL + '\n\n', e);
            }
        } else if (getNextE_()) {
            curSite._noNextLogged = false;
            func(curSite.pageUrl);
        } else if (!curSite._noNextLogged && curSite.pageUrl === '') {
            // pageUrl 為空 = 非「載入中」，是初始就取不到連結 → 留一次診斷線索
            // （載入中或已到末頁時 pageUrl 非空，不會誤報）
            curSite._noNextLogged = true;
            console.info('[MyAutoPager] nextL 未命中有效連結，翻頁未觸發：', curSite.pager.nextL);
        }
    }

    // ---- getNext* URL 輔助函數 ----

    // 內部用：從元素取得下一頁 URL，設定 curSite.pageUrl，回傳 boolean
    function getNextE_(css) {
        if (!css) css = curSite.pager.nextL;
        const url = getNextE(css);
        if (!url) return false;
        curSite.pageUrl = url;
        return true;
    }

    // 外部 API：從元素取得下一頁 URL，回傳 URL 字串
    function getNextE(css) {
        if (!css) {
            if (typeof curSite.pager.nextL == 'string' && curSite.pager.nextL.match(/^js;/i) === null) {
                css = curSite.pager.nextL;
            } else { return ''; }
        }
        let next = getOne(css);
        if (next && next.nodeType === 1 && next.href && next.href.slice(0, 4) === 'http' && next.getAttribute('href').slice(0, 1) !== '#') {
            if (next.href != curSite.pageUrl) {
                if (curSite.pager.forceHTTPS && location.protocol === 'https:') {
                    if (next.href.replace(/^http:/, 'https:') === curSite.pageUrl) { return ''; }
                    return next.href.replace(/^http:/, 'https:');
                } else {
                    return next.href;
                }
            } else {
                return '';
            }
        }
        return '';
    }

    // 組合 search 參數 URL
    function buildSearchUrl(nextNum, pf, reg, lp_ = location.pathname) {
        let url;
        if (location.search) {
            url = indexOF(pf, 's') ? location.search.replace(reg, pf + nextNum) : location.search + '&' + pf + nextNum;
        } else {
            url = '?' + pf + nextNum;
        }
        return location.origin + lp_ + url;
    }

    // 從元素文字取得頁碼，替換 URL search 參數
    function getNextEP(css, pf, reg) {
        let nextNum = getOne(css);
        if (nextNum && nextNum.textContent) {
            nextNum = nextNum.textContent.replaceAll(' ', '');
            return buildSearchUrl(nextNum, pf, reg);
        }
        return '';
    }

    // 直接給定頁碼，替換 URL search 參數
    function getNextSP(page, pf, reg) {
        if (!page) return '';
        if (typeof page === 'number') page = page.toString();
        return buildSearchUrl(page, pf, reg);
    }

    // 組合 pathname URL
    function buildPathnameUrl(nextNum, reg, a, b) {
        let url = indexOF(reg) ? location.pathname.replace(reg, a + nextNum + b) : location.pathname + a + nextNum + b;
        return location.origin + url + location.search;
    }

    // 從元素文字取得頁碼，替換 URL pathname 路徑
    function getNextEPN(css, reg, a, b = '') {
        let nextNum = getOne(css);
        if (nextNum && nextNum.textContent) {
            nextNum = nextNum.textContent.replaceAll(' ', '');
            return buildPathnameUrl(nextNum, reg, a, b);
        }
        return '';
    }

    // 從 URL pathname 取得頁碼並 +1，替換 pathname 路徑
    function getNextUPN(urlReg, reg, a, b = '', initP = '2', endP) {
        let nextNum = urlReg.exec(location.pathname);
        if (nextNum) {
            if (nextNum.length > 1) {
                nextNum = String(parseInt(nextNum[1]) + 1);
            } else {
                nextNum = String(parseInt(nextNum[0]) + 1);
            }
            if (endP && (parseInt(nextNum) > parseInt(endP))) return '';
        } else {
            nextNum = initP;
            if (endP && (parseInt(nextNum) > parseInt(endP))) return '';
        }
        return buildPathnameUrl(nextNum, reg, a, b);
    }

    // 從 URL search 取得頁碼並 +1，替換 search 參數
    function getNextUP(pf, reg, lp_ = location.pathname, initP = '2', endP) {
        let nextNum = getSearch(pf.replace('=', ''));
        if (nextNum) {
            nextNum = String(parseInt(nextNum) + 1);
            if (endP && (parseInt(nextNum) > parseInt(endP))) return '';
        } else {
            nextNum = initP;
            if (endP && (parseInt(nextNum) > parseInt(endP))) return '';
        }
        return buildSearchUrl(nextNum, pf, reg, lp_);
    }

    // 從 form input 取得參數，組成 GET URL
    function getNextF(css) {
        let form = getOne(css), value = '';
        if (form) {
            form.querySelectorAll('input[name]').forEach(function(input) {
                value += input.name + '=' + input.value + '&';
            });
            value = encodeURI(value.replace(/&$/, ''));
            if (form.action && value) return (form.action + '?' + value);
        }
        return '';
    }

    // ---- XHR 取得下一頁 ----

    function onXhrError(url, detail) {
        // 與 timeout 相同：3 秒後允許再次滾動重試，否則一次失敗就永久卡住
        setTimeout(function() { curSite.pageUrl = ''; }, 3000);
        console.error('[MyAutoPager] XHR error URL:', url, detail);
        var reason = '';
        if (detail && typeof detail === 'object') reason = detail.error || detail.statusText || '';
        GM_notification({text: '❌ 取得下一頁失敗' + (reason ? '（' + reason + '）' : '') + '，可 3 秒後再次滾動重試...', timeout: 5000});
    }
    function onXhrTimeout(url, detail) {
        setTimeout(function() { curSite.pageUrl = ''; }, 3000);
        console.log('[MyAutoPager] XHR timeout URL:', url, detail);
        GM_notification({text: '❌ 取得下一頁逾時，可 3 秒後再次滾動重試...', timeout: 5000});
    }

    // Type 1：XHR 取得下一頁內容（Chrome/Firefox 雙路徑）
    function fetchNextPage(url) {
        console.info('[MyAutoPager] 取得下一頁：', url);
        // Firefox 或規則指定 gmxhr 時使用 GM_xmlhttpRequest + cookiePartition
        // Chrome 使用原生 XMLHttpRequest 以保留跨域 cookie
        if (curSite.gmxhr || navigator.userAgent.includes('Firefox')) {
            let headers = {
                'Accept': 'text/html,application/xhtml+xml,application/xml'
            };
            if (curSite.xRequestedWith === true) headers['x-requested-with'] = 'XMLHttpRequest';
            if (curSite.noReferer !== true) headers.Referer = location.href;

            // cookiePartition 僅 Tampermonkey 5.1+ 支援，且此參數在 Chrome 上未經上游實戰
            // （上游只在 Firefox 走此路徑）。帶著它同步拋錯或非同步失敗時，
            // 自動改用精簡參數重試一次，避免單一參數不相容就讓翻頁整個死掉。
            var gmFire = function(withPartition) {
                var opts = {
                    url: url,
                    method: 'GET',
                    responseType: 'arraybuffer',
                    headers: headers,
                    timeout: curSite.xhrTimeout || 5000,
                    onload: function (response) {
                        try {
                            processElements(createDocumentByString(
                                (new TextDecoder((document.characterSet || document.charset || document.inputEncoding))).decode(response.response)
                            ));
                        } catch (e) {
                            console.error('[MyAutoPager] 處理下一頁內容時出錯\n', e, '\nURL：' + url, '\n最終 URL：' + response.finalUrl, '\n狀態：' + response.statusText);
                        }
                    },
                    onerror: function (response) {
                        if (withPartition) {
                            console.warn('[MyAutoPager] GM_xmlhttpRequest 帶 cookiePartition 失敗，改用精簡參數重試', response);
                            gmFire(false);
                        } else {
                            onXhrError(url, response);
                        }
                    },
                    ontimeout: function (response) { onXhrTimeout(url, response); }
                };
                if (withPartition) opts.cookiePartition = { topLevelSite: location.origin };
                GM_xmlhttpRequest(opts);
            };
            try {
                gmFire(true);
            } catch (e) {
                console.warn('[MyAutoPager] GM_xmlhttpRequest 拋出例外，改用精簡參數重試', e);
                try { gmFire(false); } catch (e2) { onXhrError(url, e2); }
            }
        } else {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', url, true);
            xhr.overrideMimeType('text/html; charset=' + (document.characterSet || document.charset || document.inputEncoding));

            if (curSite.xRequestedWith === true) { xhr.setRequestHeader('x-requested-with', 'XMLHttpRequest'); }
            xhr.setRequestHeader('Accept', 'text/html,application/xhtml+xml,application/xml');

            xhr.timeout = 5000;
            xhr.onload = function() {
                try {
                    processElements(createDocumentByString(xhr.responseText));
                } catch (e) {
                    console.error('[MyAutoPager] 處理下一頁內容時出錯\n', e, '\nURL：' + url, '\n最終 URL：' + xhr.responseURL, '\n狀態：' + xhr.statusText);
                }
            };
            xhr.onerror = function() { onXhrError(url, xhr.statusText); };
            xhr.ontimeout = function() { onXhrTimeout(url, xhr.statusText); };
            xhr.send();
        }
    }

    // ---- Hook 函數 ----

    function callBeforeHook(pageE) {
        if (!curSite.function || !curSite.function.bF) return pageE;
        let fn = curSite.function.bF, fp = curSite.function.bFp;
        if (typeof fn === 'string') {
            return fp ? new Function('pageE', 'bFp', 'fun', fn)(pageE, fp, window.autoPage)
                      : new Function('pageE', 'fun', fn)(pageE, window.autoPage);
        }
        return fp ? fn(pageE, fp) : fn(pageE);
    }

    function callAfterHook() {
        if (!curSite.function || !curSite.function.aF) return;
        let fn = curSite.function.aF, fp = curSite.function.aFp;
        if (typeof fn === 'string') {
            fp ? new Function('aFp', 'fun', fn)(fp, window.autoPage)
               : new Function('fun', fn)(window.autoPage);
        } else {
            fp ? fn(fp) : fn();
        }
    }

    // ---- DOM 插入管線 ----

    // 處理並插入下一頁元素
    function processElements(response) {
        // 1. 預設 insertP
        if (!curSite.pager.insertP) { curSite.pager.insertP = [curSite.pager.pageE, 5]; }

        // 2. 從 response 取得 pageE 元素，以及插入目標 toE
        let pageE = getAll(curSite.pager.pageE, response, response), toE;
        if (curSite.pager.insertP[1] === 5) {
            toE = toE5pop(getAll(curSite.pager.insertP[0]));
        } else {
            toE = getOne(curSite.pager.insertP[0]);
        }

        if (pageE.length > 0 && toE) {
            // 5. 執行 bF 插入前函數
            pageE = callBeforeHook(pageE);

            // bF 回傳空陣列 = 明確放棄本次插入（如內容尚未渲染）。
            // 不能繼續走成功分支：頁碼、歷史與 replaceE 會照常前進，
            // 造成無聲跳章。改走與「取得主體元素失敗」相同的重試路徑。
            if (!pageE || pageE.length === 0) {
                if (curSite.retry) {
                    console.warn('[MyAutoPager] bF 放棄本次內容，' + curSite.retry + ' 毫秒後可重試...');
                    setTimeout(function(){ curSite.pageUrl = ''; }, curSite.retry);
                } else {
                    console.error('[MyAutoPager] bF 放棄本次內容...');
                }
                return;
            }

            // 強制新分頁開啟連結（blank 4/5/6）
            if (curSite.blank === 4 || curSite.blank === 5 || curSite.blank === 6) {
                pageE = forceTarget(pageE);
            }

            // 6. 插入元素
            let addTo = getAddTo(curSite.pager.insertP[1]);

            if (curSite.pager.insertP[1] === 6) {
                // 位置 6：插入到目標內部末尾（文字類，如小說）
                let afterend = '';
                if (curSite.pager.insertP6Br === false) {
                    // 通用規則：需偵測是否加 <br>
                    if (unsafeWindow.insertP6Br === true) {
                        afterend += '<br/><br/>';
                    } else if (unsafeWindow.insertP6Br === undefined) {
                        const mainElem = getOne(curSite.pager.pageE);
                        if (getAll('br', mainElem).length > 10) {
                            if (!checkLastBr(mainElem)) {
                                unsafeWindow.insertP6Br = true;
                                afterend += '<br/><br/>';
                            } else {
                                unsafeWindow.insertP6Br = false;
                            }
                        }
                    }
                } else if (curSite.pager.insertP6Br) {
                    afterend += '<br/><br/>';
                }
                pageE.forEach(function (one) { afterend += one.innerHTML; });
                toE.insertAdjacentHTML(addTo, afterend);
            } else {
                // 位置 2/4/5 需反轉順序
                if (curSite.pager.insertP[1] === 2 || curSite.pager.insertP[1] === 4 || curSite.pager.insertP[1] === 5) pageE.reverse();
                pageE.forEach(function (one) { toE.insertAdjacentElement(addTo, one); });
            }

            // 8. 頁碼 +1
            pageNumIncrement();
            console.info('[MyAutoPager] 已插入下一頁內容：', curSite.pageUrl);

            // 9. 新增歷史記錄
            if (curSite.history === undefined) {
                if (GM_getValue('menu_history', true)) addHistory(response);
            } else {
                if (curSite.history) addHistory(response);
            }

            // 10. 替換元素
            if (curSite.pager.replaceE !== undefined) replaceElems(response);

            // 11. 處理 scriptT
            if (curSite.pager.scriptT || curSite.pager.scriptT == 0) {
                switch (curSite.pager.scriptT) {
                    case 0: // 下一頁所有 <script>
                        insScript('script', response); break;
                    case 1: // 下一頁所有 <script>（不含 src）
                        insScript('script:not([src])', response); break;
                    case 2: // pageE 同級 <script>
                        if (curSite.pager.insertP[1] === 2 || curSite.pager.insertP[1] === 4 || curSite.pager.insertP[1] === 5) pageE.reverse();
                        insScript(null, pageE); break;
                    case 3: // pageE 子元素 <script>
                        if (curSite.pager.insertP[1] === 2 || curSite.pager.insertP[1] === 4 || curSite.pager.insertP[1] === 5) pageE.reverse();
                        insScript('script:not([src])', pageE); break;
                }
            }

            // 12. 執行 aF 插入後函數
            callAfterHook();
            // 插入後重新套用閱讀樣式：CSS 本身已涵蓋新節點，這裡主要是補新容器的 data-ap-bg 標記
            applyReadingStyle();
        } else {
            // 13. 取得主體元素失敗
            console.log(curSite.pager.pageE, pageE, curSite.pager.insertP, toE, response);
            if (curSite.retry) {
                console.warn('[MyAutoPager] 取得主體元素失敗，' + curSite.retry + ' 毫秒後可重試...');
                setTimeout(function(){ curSite.pageUrl = ''; }, curSite.retry);
            } else {
                console.error('[MyAutoPager] 取得主體元素失敗...');
            }
        }
    }

    // 替換元素（含自動推斷邏輯）
    function replaceElems(response, o, r) {
        if (o === undefined) o = curSite.pager.replaceE;
        if (r === undefined) r = curSite.pager.replaceE;
        let oE, rE;

        if (curSite.pager.replaceE === undefined && curSite.pager.nextL && curSite.pager.nextL.search(/^js;/i) !== 0) {
            // replaceE 未定義，nextL 存在且非 js 代碼：自動推斷
            let a = getOne(curSite.pager.nextL);
            if (a && ((a.nextElementSibling && a.nextElementSibling.tagName === a.tagName) || (a.previousElementSibling && a.previousElementSibling.tagName === a.tagName))) {
                // nextL 元素前後有同類型相鄰兄弟元素 → 替換父元素
                if (curSite.pager.nextL.slice(0, 1) === '/' || curSite.pager.nextL.slice(0, 2) === './' || curSite.pager.nextL.slice(0, 2) === '(/' || curSite.pager.nextL.slice(0, 3) === 'id(') {
                    o = r = curSite.pager.nextL + '/..';
                } else {
                    oE = getAllParentElement(curSite.pager.nextL);
                    rE = getAllParentElement(curSite.pager.nextL, response, response);
                }
            } else if (a) {
                // 無同類型相鄰兄弟元素 → 替換 nextL 本身
                o = r = curSite.pager.nextL;
            }
        }

        if (!oE && !rE && o && r) {
            oE = getAll(o);
            rE = getAll(r, response, response);
        }

        if (oE && rE && oE.length != 0 && rE.length != 0 && oE.length === rE.length) {
            for (let i = 0; i < oE.length; i++) {
                oE[i].outerHTML = rE[i].outerHTML;
            }
            return true;
        } else if (curSite.pager.replaceE !== undefined) {
            console.log(response, oE, rE);
        }
        return false;
    }

    // 新增瀏覽器歷史記錄
    function addHistory(pageE, title, url) {
        if (!curSite.pageUrl) return;
        // 對於自帶類似功能或覆蓋了 history 的網站，跳過
        if (window.top.history.toString() !== '[object History]') return;
        const titleEl = pageE.querySelector && pageE.querySelector('title');
        title = title || (titleEl ? titleEl.textContent : window.top.document.title);
        url = url || curSite.pageUrl;
        window.top.document.Autopage_nowUrl = curSite.pageUrl;
        // 下一頁 URL 與當前網頁 URL 協議不同時，以當前網頁協議為準
        if (url.indexOf(window.top.location.protocol) === -1) url = url.replace(/^https?:/, window.top.location.protocol);
        window.top.history.pushState('Autopage_history', title, url);
        window.top.document.title = title;
    }

    // 頁碼遞增
    function pageNumIncrement(num = 1) {
        pageNum.now = pageNum._now + num;
    }

    // ---- 輔助函數 ----

    // 修復懶載入圖片
    function src_bF(pageE, css = [0, 'img[data-original], img[data-src]', 'data-original']) {
        if (css[2] === undefined) css[2] = 'data-original';
        pageE.forEach(function (one) {
            if (css[0] == 0) {
                // src 圖片
                if (one.tagName === 'IMG') {
                    if (one.getAttribute(css[2])) { one.src = one.getAttribute(css[2]); } else if (one.dataset.src) { one.src = one.dataset.src; }
                } else {
                    one.querySelectorAll(css[1]).forEach(function (now) {
                        if (now.getAttribute(css[2])) { now.src = now.getAttribute(css[2]); } else if (now.dataset.src) { now.src = now.dataset.src; }
                    });
                }
            } else if (css[0] == 1) {
                // 背景圖片
                if (one.tagName === 'IMG') {
                    if (one.getAttribute(css[2])) { one.style.backgroundImage = 'url("' + one.getAttribute(css[2]) + '")'; } else if (one.dataset.src) { one.style.backgroundImage = 'url("' + one.dataset.src + '")'; }
                } else {
                    one.querySelectorAll(css[1]).forEach(function (now) {
                        if (now.getAttribute(css[2])) { now.style.backgroundImage = 'url("' + now.getAttribute(css[2]) + '")'; } else if (now.dataset.src) { now.style.backgroundImage = 'url("' + now.dataset.src + '")'; }
                    });
                }
            }
        });
        return pageE;
    }

    // 正則文字過濾
    function xs_bF(pageE, reg) {
        pageE.forEach(function (one) { one.innerHTML = one.innerHTML.replace(reg[0], reg[1]); });
        return pageE;
    }

    // 內聯事件屬性（會觸發彈窗/跳轉）
    var INLINE_EVENT_ATTRS = ['onclick', 'onmousedown', 'onmouseup', 'ontouchstart', 'ontouchend', 'onpointerdown', 'onauxclick', 'onsubmit', 'oncontextmenu'];

    // 跨域判斷（假設兩段式 TLD；對當前小說站有效）
    function getBaseDomain() {
        var parts = location.hostname.split('.');
        return parts.length >= 2 ? parts.slice(-2).join('.') : location.hostname;
    }
    function isCrossOrigin(url) {
        try {
            var host = new URL(url, location.href).hostname;
            if (!host || host === location.hostname) return false;
            return host.indexOf(getBaseDomain()) === -1;
        } catch (e) { return false; }
    }

    // 清除內聯事件屬性 + 中和危險連結（javascript: / 跨域）
    function stripPopupTriggers(el) {
        if (!el || el.nodeType !== 1) return;
        INLINE_EVENT_ATTRS.forEach(function(a) { el.removeAttribute(a); });
        var sel = '[' + INLINE_EVENT_ATTRS.join('],[') + ']';
        try {
            el.querySelectorAll(sel).forEach(function(n) {
                INLINE_EVENT_ATTRS.forEach(function(a) { n.removeAttribute(a); });
            });
        } catch (e) {}
        el.querySelectorAll('a[href]').forEach(function(a) {
            var raw = a.getAttribute('href') || '';
            var isJs = raw.toLowerCase().replace(/\s/g, '').indexOf('javascript:') === 0;
            // 用原始 href 字串餵 isCrossOrigin，避免 DOMParser 文件無 baseURI 時 a.href 畸形
            if (isJs || isCrossOrigin(raw)) {
                a.setAttribute('data-blocked-href', raw);
                a.removeAttribute('href');
                a.removeAttribute('target');
                a.style.setProperty('pointer-events', 'none', 'important');
            }
        });
    }

    // 廣告特徵（class / id）。cleanContent 移除廣告容器與 apIsSiteUiControl 判斷錨點是否身處廣告都用它，故抽成共用常數。
    var AD_CLASS_RE = /\b(gadBlock|clickforce|cfad|ad[-_]?wrap)/i;
    // 較寬鬆的廣告字樣，只用於判斷站方控制項的祖先鏈，不用來刪除內容（誤刪風險高）
    var AD_HINT_RE = /\b(ad|ads|advert|banner|sponsor|promo|gpt|taboola|clickforce|onead)\b|(^|[^a-z])ad[-_]/i;

    // 清除非文字內容（小說閱讀專用）
    // 移除廣告、圖片、iframe、腳本等非文字元素，以及站點推廣文字，保留純文字閱讀體驗
    // opts.keepText（CSS 選擇器）：該選擇器命中的正文容器內節點，跳過「推廣關鍵字」刪除，
    // 避免誤刪含 VIP 等字樣的短句正文；未傳入時行為與舊版完全相同（向後相容）。
    function cleanContent(pageE, opts) {
        var removeList = 'iframe, img, script, style, link, ins, noscript, ad, video, audio, canvas, svg, object, embed, form, input, button, select, textarea';
        var keepText = opts && opts.keepText;
        // keepImg：圖片本身即內容的站點（如書籍封面）保留 <img>
        if (opts && opts.keepImg) {
            removeList = removeList.split(',').map(function(t) { return t.trim(); }).filter(function(t) { return t !== 'img'; }).join(', ');
        }
        pageE.forEach(function(el) {
            // 移除非文字元素
            el.querySelectorAll(removeList).forEach(function(node) { node.remove(); });
            // 清除彈窗觸發點（僅在啟用時）
            if (popupBlockEnabled) stripPopupTriggers(el);
            // 移除廣告容器、站點推廣文字（div 和 p 都檢查）
            el.querySelectorAll('div, p').forEach(function(node) {
                // 移除廣告容器 class
                if (node.className && AD_CLASS_RE.test(node.className)) { node.remove(); return; }
                var txt = node.textContent.trim();
                // 移除空元素（無文字、無子元素）
                if (!txt && node.children.length === 0) { node.remove(); return; }
                // 正文容器內的節點不套用推廣關鍵字刪除（保護純文字正文）
                if (keepText && node.closest && node.closest(keepText)) return;
                // 只對短文字元素檢查推廣關鍵字（避免誤刪包含正文的大容器）
                if (txt.length < 200 && (txt.indexOf('溫馨提示') > -1 || txt.indexOf('VIP') > -1 || txt.indexOf('免廣告') > -1 || txt.indexOf('加入書架') > -1 || txt.indexOf('搜書名') > -1)) { node.remove(); return; }
            });
        });
        return pageE;
    }

    // novels.com.tw 正文以 AES-CBC 加密放在 <script>window.encryptedContent = "..."</script>，
    // 由站方 gfncgd.js 在 DOMContentLoaded 時解密；XHR 取回的頁面不會執行 script，只拿得到密文。
    // 金鑰寫死在該 js 的字串表內（跨書通用），IV 全零。WebCrypto 只有非同步 API，而 bF 是同步呼叫，
    // 所以這裡先把 <article> 換成佔位文字讓插入照常進行，解密完成後再填回同一個節點（插入後參照不變）。
    // 必須填 <article> 而非內層 #chapter-content：清空的 div 會被 cleanContent 當成空元素移除。
    const NOVELS_TW_KEY = 'WZc0cbzgY3lhz3X6';
    function novelsTwDecrypt(pageE) {
        pageE.forEach(function(el) {
            if (el.id !== 'article') return;
            let src = getAllCSS('script', el).map(function(s) { return s.textContent; })
                .filter(function(t) { return t.indexOf('encryptedContent') > -1; })[0];
            let m = src && src.match(/encryptedContent\s*=\s*("(?:[^"\\]|\\.)*")/);
            if (!m) return;
            let b64 = JSON.parse(m[1]);
            el.innerHTML = '<p>（MyAutoPager：正文解密中…）</p>';
            let raw = Uint8Array.from(atob(b64), function(c) { return c.charCodeAt(0); });
            // 下載到閱讀器時要等解密完成才能取文字（見 dlParsePage）
            el.__apDecrypt = crypto.subtle.importKey('raw', new TextEncoder().encode(NOVELS_TW_KEY), {name: 'AES-CBC'}, false, ['decrypt'])
                .then(function(key) { return crypto.subtle.decrypt({name: 'AES-CBC', iv: new Uint8Array(16)}, key, raw); })
                .then(function(buf) {
                    let html = new TextDecoder().decode(buf);
                    // 明文通常已是 <p> 段落；舊格式是純文字換行，比照站方逐行包 <p>
                    if (html.indexOf('<p') === -1) {
                        html = html.split('\n').map(function(l) { return l.trim() ? '<p>' + l + '</p>' : '<p><br></p>'; }).join('');
                    }
                    el.innerHTML = html;
                })
                .catch(function(e) {
                    console.error('[MyAutoPager] novels.com.tw 正文解密失敗（站方可能已換金鑰）\n', e);
                    el.innerHTML = '<p>（MyAutoPager：正文解密失敗，站方可能已更換金鑰，請重新整理此頁閱讀）</p>';
                });
        });
        return pageE;
    }

    // oop.tw 反爬：#article 的 data-ct=N 表示最後 N 個 <p> 的文字是倒序存放，由站方 JS 於載入後轉正；
    // XHR 取回的頁面不會執行站方 JS，這裡自行轉正。另移除站方混在正文的推廣句（「oop.tw 無錯章節」等）。
    // 一章拆成多頁時，站方按字數切頁，切點常落在句子中間（「不」｜「過眨眼的功夫…」）：
    // 同章續頁（新頁 h1 章號與畫面上最後一個相同）就把被切開的段落接回上一段，並丟掉重複的 h1。
    var OOP_PROMO_RE = /ｏｏｐ|𝗼𝗼𝗽|𝐨𝐨𝐩|oop\s*[.．]\s*tw|無錯章節|記住我們的域名/i;
    // 推廣句會變形躲關鍵字：全形、數學粗體、小型大寫（ᴏᴏᴘ.ᴛᴡ）、字母間加空白（o o p . t w）。
    // 比對前先 NFKC（全形與數學字母轉回 ASCII）、去空白，再把 NFKC 不處理的小型大寫轉回來
    var OOP_SMALLCAPS = { 'ᴏ': 'o', 'ᴘ': 'p', 'ᴛ': 't', 'ᴡ': 'w' };
    function oopFold(t) {
        try { t = t.normalize('NFKC'); } catch (e) {}
        return t.replace(/\s+/g, '').replace(/[ᴏᴘᴛᴡ]/g, function(c) { return OOP_SMALLCAPS[c]; });
    }
    function oopDropPromo(ps) {
        for (var i = 0; i < ps.length; i++) {
            var t = ps[i].textContent.trim();
            if (t.length < 40 && OOP_PROMO_RE.test(oopFold(t))) ps[i].remove();
        }
    }
    function oopFix(pageE) {
        var arts = pageE.filter(function(el) { return el.id === 'article'; });
        arts.forEach(function(art) {
            var ct = parseInt(art.getAttribute('data-ct'), 10) || 0;
            var ps = art.querySelectorAll('p');
            for (var i = Math.max(0, ps.length - ct); i < ps.length; i++) {
                ps[i].textContent = Array.from(ps[i].textContent).reverse().join('');
            }
            art.removeAttribute('data-ct');
            oopDropPromo(art.querySelectorAll('p'));
        });
        // 下載到閱讀器時頁面是抓來的、沒有插進畫面：後面的同章續頁合併會去改畫面上的 DOM，不可執行
        //（下載端自己用 dlJoinLines 合併同章分頁）
        if (dlHookMode) return pageE;
        // 首頁由站方 JS 插入的推廣句也一併清掉
        oopDropPromo(document.querySelectorAll('#article p'));

        var newH1 = pageE.filter(function(el) { return el.matches && el.matches('h1.chapter-title'); })[0];
        var h1s = document.querySelectorAll('h1.chapter-title');
        var lastH1 = h1s[h1s.length - 1];
        if (!newH1 || !lastH1 || newH1.textContent.trim() !== lastH1.textContent.trim()) return pageE;
        // 同章續頁
        pageE.splice(pageE.indexOf(newH1), 1);
        var docArts = document.querySelectorAll('#article');
        var prevArt = docArts[docArts.length - 1];
        // 每頁 #article 結尾有個 <br>，續頁接上時會在接縫多出一行空白
        while (prevArt && prevArt.lastChild && (prevArt.lastChild.nodeName === 'BR' || (prevArt.lastChild.nodeType === 3 && !prevArt.lastChild.textContent.trim()))) {
            prevArt.removeChild(prevArt.lastChild);
        }
        var prevPs = prevArt ? prevArt.querySelectorAll('p') : [];
        var prevP = prevPs[prevPs.length - 1];
        var firstP = arts[0] && arts[0].querySelector('p');
        if (prevP && firstP) {
            var prevT = prevP.textContent.replace(/\s+$/, ''), nextT = firstP.textContent.replace(/^\s+/, '');
            // 上一段沒以句末標點結尾，或下一段以標點開頭 → 視為同一段被切開
            if (!/[。！？!?…”」』）)]$/.test(prevT) || /^[，。、！？；：,.!?;:”」』）)]/.test(nextT)) {
                prevP.textContent = prevT + nextT;
                firstP.remove();
            }
        }
        return pageE;
    }

    // ---- 站方閱讀設定控制項放行（字級、夜間模式、背景…）----
    // 站方的設定按鈕常寫成 href="javascript:isnight();" 或 href="javascript:;"（點擊由 jQuery 綁定），
    // 一律攔截會連同設定功能一起失效。這裡只放行窄幅判定為「設定控制項」的錨點，其餘照舊攔截。
    // 放行的只是站方自己的 handler；window.open 鎖與 iframe 守衛不動，即使它偷開分頁仍會被擋下。
    var SITE_UI_FN_RE = /(size|font|zoom|night|dark|day|light|theme|skin|color|colour|bg|background|mode|cog|setting|config|style|width|line|spacing|bookmark|shelf)/i;
    var SITE_UI_CTX_RE = /(set|cog|control|tool|font|size|theme|skin|night|dark|day|color|bg|read[-_]?set|reader|字|夜|日間|白天|背景|主題|護眼|設定|設置|字號|字体|字體)/i;
    // 程式碼含這些字樣一律不放行：導頁、開窗、動態執行字串
    var SITE_UI_FORBID_RE = /open|location|href|window\.|document\.|eval|http/i;

    // 錨點是否落在正文範圍內（curSite.pager.pageE 命中的元素包含它）。
    // 正文範圍未知時視為不在正文內；選擇器解析失敗則保守視為在正文內（照擋）。
    function apInsideContent(el) {
        const sel = curSite && curSite.pager && curSite.pager.pageE;
        if (!sel) return false;
        try {
            return getAll(sel).some(function(node) { return node.contains(el); });
        } catch (e) {
            return true;
        }
    }

    // 錨點本身與往上最多 6 層（到 body 為止）是否帶廣告特徵的 class / id
    function apHasAdTrait(el) {
        for (let n = el, depth = 0; n && n.nodeType === 1 && n !== document.body && depth <= 6; n = n.parentElement, depth++) {
            const s = (n.getAttribute('class') || '') + ' ' + (n.id || '');
            if (AD_CLASS_RE.test(s) || AD_HINT_RE.test(s)) return true;
        }
        return false;
    }

    // 錨點本身、往上最多 4 層（到 body 為止）的 class / id / title / aria-label，以及錨點文字，是否像設定控制項。
    // 到 body 為止：站方常把夜間模式寫成 body 的 class，若算進去，所有空的 javascript: 錨點都會被放行。
    function apCtxLooksLikeUi(el) {
        for (let n = el, depth = 0; n && n.nodeType === 1 && n !== document.body && depth <= 4; n = n.parentElement, depth++) {
            const s = [n.getAttribute('class'), n.id, n.getAttribute('title'), n.getAttribute('aria-label')].join(' ');
            if (SITE_UI_CTX_RE.test(s)) return true;
        }
        return SITE_UI_CTX_RE.test(el.textContent || '');
    }

    // 判斷 javascript: 錨點是否為站方的閱讀設定控制項；任何例外都視為不放行（維持攔截）
    function apIsSiteUiControl(anchor) {
        try {
            const m = (anchor.getAttribute('href') || '').match(/^\s*javascript:([\s\S]*)$/i);
            if (!m) return false;
            // target=_blank 會開新分頁，這條路 window.open 鎖管不到，不放行（與 iPhone 版一致）
            const tgt = anchor.getAttribute('target');
            if (tgt === '_blank' || tgt === '_new') return false;
            // 1. 正文內的 javascript: 一律照擋
            if (apInsideContent(anchor)) return false;
            // 2. 錨點或祖先帶廣告特徵，照擋
            if (apHasAdTrait(anchor)) return false;
            // 去掉結尾的分號與空白，只比對程式碼本體
            const code = m[1].trim().replace(/;+$/, '').trim();
            // 3a. 單純的函式呼叫，且函式名稱像設定類（如 isnight()、changeSize('plus')）
            const call = code.match(/^([A-Za-z_$][\w$.]*)\s*\([^()]*\)$/);
            if (call && SITE_UI_FN_RE.test(call[1]) && !SITE_UI_FORBID_RE.test(code)) return true;
            // 3b. 「空」程式碼（無、void(0)、void 0）：功能靠站方綁定的事件處理，因此上下文要像設定控制項
            if ((code === '' || /^void\s*(\(\s*0\s*\)|0)$/i.test(code)) && apCtxLooksLikeUi(anchor)) return true;
            return false;
        } catch (e) {
            return false;
        }
    }

    // 第三層：攔截 document 級別的點擊劫持（僅小說站啟用）
    var clickGuardInstalled = false;
    function installClickGuard() {
        if (clickGuardInstalled) return;
        clickGuardInstalled = true;

        document.addEventListener('click', function(e) {
            if (!popupBlockEnabled) return;
            var t = e.target;
            if (!t || t.nodeType !== 1) return;

            // 放行腳本自身 UI
            if (t.id === 'Autopage_number' || t.id === 'Autopage_reading' || (t.closest && t.closest('#Autopage_number, #Autopage_reading'))) return;

            // A. 攔截危險錨點（javascript: 協議 / 跨域 target=_blank）
            var anchor = t.closest ? t.closest('a') : null;
            if (anchor) {
                var rawHref = anchor.getAttribute('href') || '';
                if (rawHref.toLowerCase().replace(/\s/g, '').indexOf('javascript:') === 0) {
                    // 站方自己的閱讀設定按鈕也是 javascript: 錨點，窄幅判定為設定控制項者放行，讓站方 handler 照常執行
                    if (apIsSiteUiControl(anchor)) {
                        console.info('[MyAutoPager] 放行站方設定控制項:', rawHref);
                        return;
                    }
                    console.warn('[MyAutoPager] 攔截 javascript: 連結');
                    e.stopPropagation(); e.preventDefault();
                    return;
                }
                if (anchor.getAttribute('target') === '_blank' && anchor.href && isCrossOrigin(anchor.href)) {
                    console.warn('[MyAutoPager] 攔截跨域 _blank 連結:', anchor.href);
                    e.stopPropagation(); e.preventDefault();
                    return;
                }
            }

            // B. 放行 pageE 內容範圍
            if (curSite && curSite.pager && curSite.pager.pageE) {
                try {
                    var contentEls = getAll(curSite.pager.pageE);
                    for (var i = 0; i < contentEls.length; i++) {
                        if (contentEls[i].contains(t)) return;
                    }
                } catch (err) {}
            }

            // C. 偵測可疑全頁/半頁固定覆蓋層
            var rect = t.getBoundingClientRect();
            var vw = window.innerWidth, vh = window.innerHeight;
            if (rect.width >= vw * 0.7 && rect.height >= vh * 0.5) {
                var style = getComputedStyle(t);
                var pos = style.position;
                if (pos === 'fixed' || pos === 'absolute') {
                    var zIdx = parseInt(style.zIndex) || 0;
                    if (zIdx >= 100) {
                        console.warn('[MyAutoPager] 攔截可疑覆蓋層點擊', t);
                        e.stopPropagation();
                        e.preventDefault();
                    }
                }
            }
        }, true);

        // 攔截可疑 form 提交（target=_blank 或跨域 action）
        document.addEventListener('submit', function(e) {
            if (!popupBlockEnabled) return;
            var f = e.target;
            if (!f || f.tagName !== 'FORM') return;
            if (f.getAttribute('target') === '_blank') {
                console.warn('[MyAutoPager] 攔截 target=_blank form 提交');
                e.stopPropagation(); e.preventDefault();
                return;
            }
            var action = f.getAttribute('action') || '';
            if (action && isCrossOrigin(action)) {
                console.warn('[MyAutoPager] 攔截跨域 form 提交:', action);
                e.stopPropagation(); e.preventDefault();
            }
        }, true);
    }

    // 清除 DOM 事件（克隆元素）
    function cleanuEvent(css, delay = 0, mode = -1) {
        setTimeout(() => {
            getAll(css).forEach(function (a) {
                const clonedLink = a.cloneNode(true);
                if (mode == 0 || mode == 1) { if (clonedLink.getAttribute('onclick') != undefined) { clonedLink.removeAttribute('onclick'); } }
                if (mode == 0 || mode == 2) clonedLink.addEventListener('click', function(e) { e.stopPropagation(); });
                a.insertAdjacentElement('afterend', clonedLink);
                a.remove();
            });
        }, delay);
    }

    // 檢查元素末尾是否為 <br>（用於 insertP6Br 判斷）
    function checkLastBr(e) {
        const children = Array.from(e.childNodes).filter(node => {
            return node.nodeType === Node.ELEMENT_NODE || (node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== '');
        });
        if (children.length === 0) return false;
        const lastElement = children[children.length - 1];
        if (lastElement.tagName === 'BR') {
            return true;
        } else if (lastElement.tagName === 'P' && lastElement.classList.contains('readinline')) {
            return children[children.length - 2].tagName === 'BR';
        }
        return false;
    }

    // 更新 window.autoPage 公開 API
    Object.assign(window.autoPage, {
        getNextE, getNextEP, getNextSP, getNextEPN, getNextUPN, getNextUP, getNextF,
        src_bF, xs_bF, cleanContent, cleanuEvent, pageNumIncrement
    });

    // ========== UI：頁碼按鈕（Shadow DOM）==========

    function pageNumber(type) {
        const host = getCSS('#Autopage_number');
        const shadow = host && host.shadowRoot;
        let status = shadow && getCSS('#Autopage_number_button', shadow);

        if (curSite.SiteTypeID === 0 || curSite.hiddenPN || (curSite.pager && curSite.pager.type == 5 && self != top)) {
            if (status) status.style.display = 'none';
            return;
        }
        switch (type) {
            case 'add':
                add(); break;
            case 'del':
                del(); break;
            case 'set':
                set(); break;
        }

        function add() {
            if (status) {
                if (status.style.display === 'none') { status.style.display = 'flex'; }
                return;
            }
            // 插入網頁
            let _style = `<style>#Autopage_number_button {top: calc(75vh);left: 0;width: 32px;height: 32px;padding: 6px;display: flex;position: fixed;opacity: 0.3;transition: .2s;z-index: 9999998;cursor: pointer;user-select: none;flex-direction: column;align-items: center;justify-content: center;box-sizing: content-box;border-radius: 0 50% 50% 0;transform-origin: center;transform: translateX(-8px);background-color: #eee;-webkit-tap-highlight-color: transparent;box-shadow: 1px 1px 3px 0px #aaa;color: #000;font-size: medium;font-family: system-ui;} @media (any-hover: none) {#Autopage_number_button:active {opacity: 0.8;transform: translateX(0);}}@media (any-hover: hover) {#Autopage_number_button:hover {opacity: 0.8;transform: translateX(0);}}</style>`,
                _html = `<div id="Autopage_number_button" title="1. 此為【當前頁碼】（僅指腳本翻了多少頁，並非實際頁碼，該頁碼可在腳本菜單中關閉）&#10;&#10;2. 滑鼠【左鍵】點擊此處可【臨時暫停翻頁】（再次點擊可恢復）&#10;&#10;3. 滑鼠【右鍵】點擊此處可【回到頂部】">${pageNum._now}</div>`;

            document.documentElement.insertAdjacentHTML('beforeend', `<div id="Autopage_number" style="display: flex !important;position: fixed !important;z-index: 9999998 !important;"></div>`);
            let Autopage_number = getCSS('#Autopage_number'), shadowRoot = Autopage_number.attachShadow({ mode: 'open' }); // 建立 Shadow DOM 避免網頁樣式影響頁碼元素
            shadowRoot.innerHTML = _style + _html; // 插入元素

            if (curSite.pager && curSite.pager.type == 5) window.top.document.xiu_pausePage = !userPaused;
            status = getCSS('#Autopage_number_button', shadowRoot);
            // 左鍵單擊＝臨時暫停翻頁（只動 userPaused，不影響進行中的機器鎖）；
            // 快速點兩下＝啟動／停止自動捲頁。第二擊會還原第一擊的暫停切換，
            // 所以單擊不需要 debounce、暫停仍是即時反應，代價只是雙擊時
            // 暫停指示會閃一下。
            let lastTapAt = 0, tapPrevPaused = false;
            status.onclick = function(e) {
                e.preventDefault();
                e.stopPropagation();
                const now = performance.now();
                if (now - lastTapAt < 320) {
                    lastTapAt = 0;
                    userPaused = tapPrevPaused;
                    paintPauseState(this);
                    if (curSite.pager && curSite.pager.type == 5) window.top.document.xiu_pausePage = !userPaused;
                    asToggle();
                    return false;
                }
                lastTapAt = now;
                tapPrevPaused = userPaused;
                userPaused = !userPaused;
                paintPauseState(this);
                if (curSite.pager && curSite.pager.type == 5) window.top.document.xiu_pausePage = !userPaused;
                return false;
            };
            // 右鍵點擊事件（回到頂部）
            status.oncontextmenu = function(e) {
                window.scrollTo(0, 0);
                e.preventDefault();
                e.stopPropagation();
                return false;
            };
            set();
        }
        // 監聽儲存當前頁碼的物件值變化
        function set() {
            Object.defineProperty(pageNum, 'now', {
                configurable: true,
                set: function(value) {
                    this._now = value;
                    if (status) status.textContent = value;
                }
            });
        }
        function del() {
            if (!status) return;
            status.style.display = 'none';
        }
    }

    // ========== UI：菜單 ==========

    // ========== 自動捲頁 ==========
    // 與翻頁解耦：本模組只負責平滑捲動。捲動產生的 scroll 事件照常餵給
    // pageLoading() 的閘門，所以捲到頁底時會自然接續既有的無縫翻頁。

    const AS_MIN = 10, AS_MAX = 200, AS_IDLE_STOP = 30000, AS_TAP_MS = 350, AS_TAP_DIST = 20;
    let autoScroll = false, asSpeed = 40, asRaf = null, asLastTs = 0, asAcc = 0,
        asIdleMs = 0, asLastY = -1, asLastH = -1, asInstalled = false;

    function asBtn() {
        const host = getCSS('#Autopage_number');
        const shadow = host && host.shadowRoot;
        return shadow ? getCSS('#Autopage_number_button', shadow) : null;
    }

    function asClampSpeed(v) {
        v = parseInt(v, 10);
        if (isNaN(v)) return 40;
        return v < AS_MIN ? AS_MIN : (v > AS_MAX ? AS_MAX : v);
    }

    // 只動 backgroundColor，避免與暫停指示（color / fontStyle）互相蓋掉
    function asIndicate() {
        const btn = asBtn();
        if (btn) btn.style.backgroundColor = autoScroll ? '#A5D6A7' : '';
    }

    function paintPauseState(btn) {
        btn.style.color = userPaused ? '#FF5722' : '';
        btn.style.fontStyle = userPaused ? 'italic' : '';
    }

    function asStep(ts) {
        if (!autoScroll) { asRaf = null; return; }
        if (!asLastTs) asLastTs = ts;
        let dt = ts - asLastTs;
        asLastTs = ts;
        // 分頁切回前景或長時間停頓（rAF 在背景分頁被凍結）：丟棄該幀的位移，
        // 否則會一次跳掉一大段
        if (dt < 0 || dt > 250) dt = 0;

        // 亞像素累積：低速時仍平順，不用 setInterval + scrollBy(0,1) 那種抖動做法
        asAcc += asSpeed * dt / 1000;
        const px = Math.floor(asAcc);
        if (px >= 1) { asAcc -= px; window.scrollBy(0, px); }

        // 停滯＝位置與文件高度都不變（既沒捲動、也沒有新內容進來）。
        // 只看位置無法區分「在頁底等下一頁」和「讀完了」，但下一頁落地時
        // scrollHeight 會變，所以加上高度就能讓等待中的抓取繼續延命。
        // 門檻取 30 秒，遠大於引擎自身的 XHR 逾時（8 秒）與重試延遲，
        // 免得把慢速網路誤判成讀完。y 取整：頁面縮放下 pageYOffset 可能
        // 帶小數，逐幀抖動會讓計時永遠歸零、rAF 在書末永久空轉。
        const y = Math.round(window.pageYOffset || document.documentElement.scrollTop || 0);
        const h = document.documentElement.scrollHeight;
        if (y === asLastY && h === asLastH) {
            asIdleMs += dt;
            if (asIdleMs >= AS_IDLE_STOP) { asStop('停滯 ' + (AS_IDLE_STOP / 1000) + ' 秒'); return; }
        } else { asIdleMs = 0; asLastY = y; asLastH = h; }

        asRaf = requestAnimationFrame(asStep);
    }

    function asStart() {
        if (autoScroll) return;
        autoScroll = true;
        asLastTs = 0; asAcc = 0; asIdleMs = 0; asLastY = -1; asLastH = -1;
        asIndicate();
        console.info('[MyAutoPager] 自動捲頁開始：' + asSpeed + ' px/秒');
        asRaf = requestAnimationFrame(asStep);
    }

    function asStop(reason) {
        if (!autoScroll) return;
        autoScroll = false;
        if (asRaf) { cancelAnimationFrame(asRaf); asRaf = null; }
        asIndicate();
        console.info('[MyAutoPager] 自動捲頁停止' + (reason ? '：' + reason : ''));
    }

    function asToggle() { autoScroll ? asStop('使用者') : asStart(); }

    // 真人介入即停。程式化 scrollBy 不會產生 wheel / touchmove / keydown，
    // 所以不需要額外的「這是腳本自己捲的」旗標。
    // 手動捲動（滾輪／拖動／方向鍵）刻意不再停止自動捲頁：使用者拖到想看的
    // 位置後，捲動會從新位置繼續。停止方式是再點兩下，或按 Esc。
    function asInstallInterrupt() {
        window.addEventListener('keydown', function(e) {
            if (autoScroll && e.key === 'Escape') asStop('Esc');
        }, true);
    }

    // 互動元素不當手勢起點：小說站正文裡常夾廣告錨點，雙擊等於連點兩次，
    // 我們至少不把它認成啟動手勢
    function asIsInteractive(t) {
        if (!t || t.nodeType !== 1 || !t.closest) return false;
        return !!t.closest('a,button,input,select,textarea,label,summary,[role="button"],[onclick],[contenteditable]');
    }

    // 頁面任意處點兩下＝啟動／停止自動捲頁。
    // 自行以 pointerdown 計時而非監聽 dblclick，才能同時覆蓋滑鼠與觸控，
    // 且不必攔截第一擊的預設行為（選字、點連結都照常）。
    function asInstallPageTap() {
        let lastT = 0, lastX = 0, lastY = 0;
        document.addEventListener('pointerdown', function(e) {
            if (e.isPrimary === false) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            const t = e.target;
            // 腳本自身 UI 有自己的處理器
            if (t && t.nodeType === 1 && t.closest && t.closest('#Autopage_number, #Autopage_reading')) return;
            if (asIsInteractive(t)) { lastT = 0; return; }

            const now = performance.now();
            if (now - lastT < AS_TAP_MS &&
                Math.abs(e.clientX - lastX) < AS_TAP_DIST &&
                Math.abs(e.clientY - lastY) < AS_TAP_DIST) {
                lastT = 0;
                // 正在選字（含雙擊選詞）時不搶手勢
                try { const s = window.getSelection(); if (s && !s.isCollapsed) return; } catch (err) {}
                asToggle();
                return;
            }
            lastT = now; lastX = e.clientX; lastY = e.clientY;
        }, true);

        // 雙擊在觸控裝置上原生是「放大」，不抑制的話會同時縮放頁面。
        // manipulation 只關掉雙擊放大，pinch 縮放不受影響。
        insStyle('body {touch-action: manipulation;}');
    }

    // ========== 閱讀樣式（小說站）==========
    // 站方正文的字級與配色常與閱讀背景衝突（例如正文 <p> 帶 inline color），
    // 這裡用一張可更新的 <style> 統一套用字級、行高與背景，設定存於 GM 儲存。
    // 只在命中小說站規則（popupBlock）時生效，其餘頁面不碰站方樣式。

    const READING_FONT_DEFAULT = 20, READING_FONT_MIN = 14, READING_FONT_MAX = 60, READING_FONT_STEP = 2;
    const READING_LINE_HEIGHT = 1.8;   // 固定值，不提供 UI
    var READING_THEMES = {
        paper: { name: '米黃', bg: '#f6f1e3', fg: '#2b2b2b' },
        white: { name: '純白', bg: '#ffffff', fg: '#222222' },
        green: { name: '護眼綠', bg: '#cce8cf', fg: '#1f2d1f' },
        night: { name: '夜間', bg: '#1e1e1e', fg: '#c8c8c8' }
    };
    var READING_THEME_ORDER = ['paper', 'white', 'green', 'night'];
    // readingFontAuto：字級依視窗寬度自動決定（預設）；按過 A−／A+ 就改用手動的 readingFontSize
    var readingStyleOn = true, readingFontSize = READING_FONT_DEFAULT, readingFontAuto = true, readingTheme = 'night';

    // 自動字級：同一個字級在手機上太大、在大螢幕上又太小，所以依視窗寬度分三段。
    // 斷點與 iPhone 版相同
    function autoReadingFontSize() {
        const w = window.innerWidth || document.documentElement.clientWidth || 1024;
        return w < 480 ? 18 : (w < 1600 ? 20 : 22);
    }

    // 實際套用的字級
    function effectiveReadingFontSize() {
        return readingFontAuto ? autoReadingFontSize() : readingFontSize;
    }

    // 命中小說站規則才可用（與 popupBlockEnabled 同一判準，但不依賴 initSite 的執行順序）
    function readingStyleEligible() {
        return !!(curSite && curSite.popupBlock);
    }

    // 讀取設定；值不合法時退回預設，避免 GM 儲存被改壞後整頁樣式失效
    function loadReadingCfg() {
        readingStyleOn = GM_getValue('menu_readingStyleOn', true) !== false;
        readingFontAuto = GM_getValue('menu_readingFontAuto', true) !== false;
        const fs = parseInt(GM_getValue('menu_readingFontSize', READING_FONT_DEFAULT), 10);
        readingFontSize = isNaN(fs) ? READING_FONT_DEFAULT : Math.min(READING_FONT_MAX, Math.max(READING_FONT_MIN, fs));
        const th = GM_getValue('menu_readingTheme', 'night');   // 預設夜間
        readingTheme = READING_THEME_ORDER.indexOf(th) !== -1 ? th : 'night';
    }

    function saveReadingCfg() {
        GM_setValue('menu_readingStyleOn', readingStyleOn);
        GM_setValue('menu_readingFontSize', readingFontSize);
        GM_setValue('menu_readingFontAuto', readingFontAuto);
        GM_setValue('menu_readingTheme', readingTheme);
    }

    // 自動字級模式下，視窗縮放（含旋轉、分割畫面）要跟著換字級；只在跨過斷點時才重套樣式
    let readingResizeInstalled = false, readingResizeRaf = 0, readingLastAutoSize = 0;
    function installReadingResize() {
        if (readingResizeInstalled) return;
        readingResizeInstalled = true;
        window.addEventListener('resize', function() {
            if (readingResizeRaf) return;
            readingResizeRaf = requestAnimationFrame(function() {
                readingResizeRaf = 0;
                if (!readingFontAuto || !readingStyleOn || !readingStyleEligible()) return;
                if (autoReadingFontSize() === readingLastAutoSize) return;
                applyReadingStyle();
                renderReadingPanel();
            });
        });
    }

    function clearReadingMarks() {
        document.querySelectorAll('[data-ap-bg]').forEach(function(el) { el.removeAttribute('data-ap-bg'); });
    }

    // 套用閱讀樣式。關閉或未命中時清空樣式與標記，SPA 導航後不會殘留上一頁的樣式
    function applyReadingStyle() {
        let styleEl = document.getElementById('ap-reading-style');
        if (!(readingStyleOn && readingStyleEligible())) {
            if (styleEl) styleEl.textContent = '';
            clearReadingMarks();
            return;
        }
        // 同一頁只保留一張樣式表，之後只更新內容，不重複插入
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'ap-reading-style';
            (document.head || document.documentElement).appendChild(styleEl);
        }
        const t = READING_THEMES[readingTheme];
        const sel = (curSite.pager && typeof curSite.pager.pageE === 'string') ? curSite.pager.pageE.trim() : '';
        // XPath 規則無法對應成 CSS 選擇器，只套背景，正文字級與配色維持站方原樣
        const textSel = sel && !/^(\/|\(|\.\/|id\()/.test(sel) ? sel : '';
        let css = 'html, body { background: ' + t.bg + ' !important; }\n' +
                  '[data-ap-bg] { background: ' + t.bg + ' !important; }\n';
        const fs = effectiveReadingFontSize();
        readingLastAutoSize = autoReadingFontSize();
        if (textSel) {
            // :is() 包住整串選擇器，就不必自己切逗號（選擇器內可能有 :not(:has(a, b)) 之類的逗號）
            const s = ':is(' + textSel + ')';
            css += s + ', ' + s + ' * { color: ' + t.fg + ' !important; font-size: ' + fs + 'px !important; line-height: ' + READING_LINE_HEIGHT + ' !important; background-color: transparent !important; }\n';
            // 標題放大 1.3 倍。特異性高於上面的 `* {}`，所以不靠規則順序也能蓋過正文字級
            css += s + ' :is(h1, h2, h3), ' + s + ':is(h1, h2, h3) { font-size: ' + Math.round(fs * 1.3) + 'px !important; }\n';
        }
        styleEl.textContent = css;

        // 正文的祖先標上 data-ap-bg，站方容器自帶的底色才會一起換成閱讀背景（只標到 body 之前）。
        // 每次都重標：翻頁後 DOM 會變，舊標記未必還是正文的祖先
        clearReadingMarks();
        if (sel) {
            let first = null;
            try { first = getOne(sel); } catch (e) {}
            for (let p = first ? first.parentElement : null; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
                p.setAttribute('data-ap-bg', '1');
            }
        }
    }

    // 設定變更：存檔、套用、更新面板
    function readingChanged() {
        saveReadingCfg();
        applyReadingStyle();
        renderReadingPanel();
    }

    // 頁面上的「Aa」按鈕與設定面板（介面與 iPhone 版一致）。
    // 放在頁面上而非 Tampermonkey 選單：選單要點開擴充功能圖示好幾層，閱讀中調字級太不方便。
    // 獨立一個宿主，不寄生在頁碼按鈕裡：頁碼按鈕要翻過頁才出現，而且可以在選單關掉。
    let readingBtnEl = null, readingPanelEl = null, readingPanelOpen = false;

    function readingPanelHtml() {
        let sw = '';
        READING_THEME_ORDER.forEach(function(k) {
            sw += '<button class="rsSw" data-theme="' + k + '" title="' + READING_THEMES[k].name + '" aria-label="' + READING_THEMES[k].name +
                  '" style="background:' + READING_THEMES[k].bg + '"></button>';
        });
        return '<div class="row">' +
                   '<button class="fbtn" data-act="down" title="字級縮小">A−</button>' +
                   '<span id="rsSize"></span>' +
                   '<button class="fbtn" data-act="up" title="字級放大">A+</button>' +
               '</div>' +
               '<div class="row">' + sw + '</div>' +
               '<div class="row"><button id="rsAuto" data-act="auto" title="依視窗寬度自動決定字級">自動</button>' +
                   '<button id="rsToggle" data-act="toggle"></button></div>' +
               '<div class="row"><button class="dlb" data-act="dl" title="下載到雲端閱讀器，不必再開網頁就能讀">⬇ 下載</button>' +
                   '<button class="dlb" data-act="shelf" title="開啟雲端閱讀器書架">📚 書架</button></div>';
    }

    function createReadingPanel() {
        if (getCSS('#Autopage_reading')) return;
        const host = document.createElement('div');
        host.id = 'Autopage_reading';
        host.style.cssText = 'display:flex!important;position:fixed!important;z-index:9999998!important';
        document.documentElement.appendChild(host);
        const shadow = host.attachShadow({ mode: 'open' }); // Shadow DOM 避免網頁樣式影響
        // #rs 外觀比照頁碼按鈕（#Autopage_number_button），位置在它正下方
        shadow.innerHTML = '<style>' +
            '#rs{top:calc(75vh + 52px);left:0;width:32px;height:32px;padding:6px;display:flex;position:fixed;opacity:0.3;transition:.2s;z-index:9999998;' +
                'cursor:pointer;user-select:none;align-items:center;justify-content:center;box-sizing:content-box;border-radius:0 50% 50% 0;' +
                'transform:translateX(-8px);background-color:#eee;box-shadow:1px 1px 3px 0px #aaa;color:#000;font-size:15px;font-family:system-ui;}' +
            '#rs:hover,#rs.open{opacity:0.8;transform:translateX(0);}' +
            '#rsPanel{display:none;position:fixed;left:48px;top:calc(75vh - 30px);z-index:9999998;width:208px;box-sizing:border-box;padding:10px;' +
                'border-radius:12px;background:rgba(20,20,20,.92);color:#fff;font:14px/1.5 system-ui;box-shadow:0 2px 8px rgba(0,0,0,.35);}' +
            '#rsPanel .row{display:flex;align-items:center;justify-content:space-between;margin:8px 0;}' +
            '#rsPanel button{font:inherit;color:#fff;background:#3a3a3a;border:0;border-radius:8px;height:36px;padding:0 10px;cursor:pointer;}' +
            '#rsPanel button:hover{background:#505050;}' +
            '#rsPanel .fbtn{width:56px;}' +
            '#rsPanel #rsSize{flex:1;text-align:center;font-size:16px;font-variant-numeric:tabular-nums;}' +
            '#rsPanel .rsSw{width:36px;height:36px;padding:0;border-radius:50%;border:1px solid #777;}' +
            '#rsPanel #rsAuto{width:64px;}' +
            '#rsPanel #rsToggle{flex:1;margin-left:8px;}' +
            '#rsPanel .dlb{flex:1;}#rsPanel .dlb+.dlb{margin-left:8px;}' +
            '</style>' +
            '<div id="rs" role="button" title="閱讀樣式（字級、背景）">Aa</div>' +
            '<div id="rsPanel" role="dialog" aria-label="閱讀樣式設定">' + readingPanelHtml() + '</div>';
        readingBtnEl = shadow.querySelector('#rs');
        readingPanelEl = shadow.querySelector('#rsPanel');
        renderReadingPanel();

        readingBtnEl.addEventListener('click', function(e) {
            e.preventDefault(); e.stopPropagation();
            setReadingPanelOpen(!readingPanelOpen);
        });
        readingPanelEl.addEventListener('click', function(e) {
            e.preventDefault(); e.stopPropagation();
            const b = e.target && e.target.closest ? e.target.closest('button') : null;
            if (!b) return;
            const act = b.getAttribute('data-act'), th = b.getAttribute('data-theme');
            if (act === 'dl') { setReadingPanelOpen(false); dlOpenDialog(); return; }
            if (act === 'shelf') { setReadingPanelOpen(false); dlOpenReader(); return; }
            // A−／A+ 以「目前看到的字級」為起點（自動模式下就是自動值），按下後改為手動
            if (act === 'down' || act === 'up') {
                const cur = effectiveReadingFontSize(), d = act === 'up' ? READING_FONT_STEP : -READING_FONT_STEP;
                readingFontSize = Math.min(READING_FONT_MAX, Math.max(READING_FONT_MIN, cur + d));
                readingFontAuto = false;
            }
            else if (act === 'auto') readingFontAuto = true;
            else if (act === 'toggle') readingStyleOn = !readingStyleOn;
            else if (th && READING_THEMES[th]) readingTheme = th;
            else return;
            readingChanged();
        });
        // 點面板外就收起。用 capture 階段：正文的 click 若已被別處 stopPropagation，冒泡階段就看不到了
        document.addEventListener('click', function(e) {
            if (!readingPanelOpen) return;
            const path = (e.composedPath && e.composedPath()) || [];
            if (path.indexOf(readingPanelEl) !== -1 || path.indexOf(readingBtnEl) !== -1) return;
            setReadingPanelOpen(false);
        }, true);
    }

    // SPA 導航到非小說站時移除，回到小說站時重建
    function removeReadingPanel() {
        const host = getCSS('#Autopage_reading');
        if (host) host.remove();
        readingBtnEl = readingPanelEl = null;
        readingPanelOpen = false;
    }

    function setReadingPanelOpen(open) {
        readingPanelOpen = !!open;
        if (readingPanelEl) readingPanelEl.style.display = readingPanelOpen ? 'block' : 'none';
        if (readingBtnEl) readingBtnEl.classList.toggle('open', readingPanelOpen);
    }

    // 面板的字級、主題外框與切換鈕文字隨設定即時更新；閱讀樣式關閉時 Aa 變灰
    function renderReadingPanel() {
        if (readingBtnEl) readingBtnEl.style.color = readingStyleOn ? '' : '#888';
        if (!readingPanelEl) return;
        readingPanelEl.querySelector('#rsSize').textContent = effectiveReadingFontSize();
        const autoBtn = readingPanelEl.querySelector('#rsAuto');
        autoBtn.style.outline = readingFontAuto ? '2px solid #FF9800' : '';
        autoBtn.style.outlineOffset = readingFontAuto ? '-2px' : '';
        readingPanelEl.querySelectorAll('.rsSw').forEach(function(sw) {
            const cur = sw.getAttribute('data-theme') === readingTheme;
            sw.style.outline = cur ? '2px solid #FF9800' : '';
            sw.style.outlineOffset = cur ? '2px' : '';
        });
        readingPanelEl.querySelector('#rsToggle').textContent = readingStyleOn ? '改用原網站' : '套用閱讀樣式';
    }

    function registerMenuCommand() {
        menuId.forEach(id => { try { GM_unregisterMenuCommand(id); } catch(e){} });
        menuId = [];

        // 1. 啟用/禁用（當前網站）
        let isDisabled = GM_getValue('menu_disable', []).indexOf(location.hostname) !== -1;
        menuId.push(GM_registerMenuCommand(isDisabled ? menuAll[0][2] : menuAll[0][1], function() {
            isDisabled ? menu_disable('del') : menu_disable('add');
            location.reload();
        }));

        // 2. 顯示頁碼
        let showPageNum = GM_getValue('menu_page_number', true);
        menuId.push(GM_registerMenuCommand((showPageNum ? '✅ ' : '❌ ') + menuAll[1][1], function() {
            menu_switch(showPageNum, 'menu_page_number');
        }));

        // 3. 歷史記錄
        let showHistory = GM_getValue('menu_history', true);
        menuId.push(GM_registerMenuCommand((showHistory ? '✅ ' : '❌ ') + menuAll[2][1], function() {
            menu_switch(showHistory, 'menu_history');
        }));

        // 4. 自定義規則
        menuId.push(GM_registerMenuCommand('#️⃣ ' + menuAll[3][1], function() {
            customRules();
        }));

        // 5. 自動捲頁速度
        menuId.push(GM_registerMenuCommand('▼ ' + menuAll[4][1] + '：' + asSpeed + ' px/秒', function() {
            const v = prompt('自動捲頁速度（' + AS_MIN + '–' + AS_MAX + ' px/秒）\n\n在左側頁碼按鈕上快速點兩下即可啟動／停止自動捲頁。', asSpeed);
            if (v === null) return;
            asSpeed = asClampSpeed(v);
            GM_setValue('menu_autoScrollSpeed', asSpeed);
            registerMenuCommand();
        }));
        // 6. 下載到雲端閱讀器（Aa 面板也有同樣的入口）；書架在任何網站都能開
        if (dlEligible()) menuId.push(GM_registerMenuCommand('⬇ 下載本書到閱讀器', function() { dlOpenDialog(); }));
        menuId.push(GM_registerMenuCommand('📚 開啟閱讀器書架', function() { dlOpenReader(); }));
        // 7. 廣告防護（每個網域預設開；網站被誤傷時從這裡對本網域關閉）
        let adOff = GM_getValue('adguard_off', []), adOn = adOff.indexOf(location.hostname) === -1;
        menuId.push(GM_registerMenuCommand((adOn ? '🛡 廣告防護：已啟用（點擊對本網域停用）' : '⚪ 廣告防護：本網域已停用（點擊恢復）'), function() {
            GM_setValue('adguard_off', adOn ? adOff.concat(location.hostname) : adOff.filter(function(h) { return h !== location.hostname; }));
            location.reload();
        }));
        // 閱讀樣式的設定在頁面上的「Aa」面板（createReadingPanel），不放選單
    }

    function menu_switch(status, name) {
        GM_setValue(name, !status);
        if (name === 'menu_page_number') {
            status ? pageNumber('del') : pageNumber('add');
            registerMenuCommand();
            // 避免頁碼開關後翻頁失效
            if (curSite.SiteTypeID !== 0 && curSite.pager) {
                setPagerDefaults();
            }
        } else {
            location.reload();
        }
    }

    function menu_disable(type) {
        let list = GM_getValue('menu_disable', []);
        if (type === 'add') {
            if (list.indexOf(location.hostname) === -1) list.push(location.hostname);
        } else if (type === 'del') {
            list = list.filter(h => h !== location.hostname);
        }
        GM_setValue('menu_disable', list);
    }

    // 自定義翻頁規則編輯器
    function customRules() {
        if (getCSS('#Autopage_customRules')) return

        let customRules = customStringify(GM_getValue('menu_customRules', {}))
        if (customRules == '{}') customRules = '{\n    \n}'; // 引導用戶插入規則的位置
        let _html = `<style>* {font-family: system-ui !important;}</style><div style="left: 0; right: 0; top: 0; bottom: 0; width: 100%; height: 100%; margin: auto; padding: 25px 10px 10px 10px; position: fixed; opacity: 0.95; z-index: 9999999; background-color: #eee; color: #222; font-size: 14px; overflow: scroll; text-align: left;-webkit-touch-callout: text !important;-webkit-user-select: text !important;-khtml-user-select: text !important;-moz-user-select: text !important;-ms-user-select: text !important;user-select: text !important;">
<h3 style="font-size: 22px;overflow: hidden;text-overflow: ellipsis;white-space: nowrap;"><strong># 自定義翻頁規則（優先級最高，會覆蓋同名的外置翻頁規則）-【將規則插入默認的 <code>{ }</code> 中間】</strong></h3>
<details><summary style="cursor: pointer;overflow: hidden;text-overflow: ellipsis;white-space: nowrap;"><kbd><strong>「 點擊展開 查看規則示例 」</strong></kbd></summary>
<ul style="list-style: disc; margin-left: 35px;">
<li>翻頁規則為 JSON 格式，因此需要了解一點 JSON 的基本格式（主要就是末尾逗號、轉義、雙引號等）。</li>
<li>腳本會自動格式化規則，因此<strong>無需手動縮進、換行</strong>，只需把規則<strong>插入默認的 { } 中間</strong>即可。</li>
</ul>
<pre class="notranslate" style="white-space: pre-wrap;user-select: auto;">
// 規則說明：
// "規則名"     唯一名稱，自定義規則優先級最高，會覆蓋同名的外置規則
// "host"       域名，支持正則表達式，也可寫多個域名的陣列
// "url"        控制哪些頁面適用該規則，省略後代表全站適用
// "nextL"      含有下一頁地址的元素選擇器（CSS 或 XPath）
// "pageE"      要從下一頁獲取的元素選擇器（網頁主體內容）
// "replaceE"   用於替換當前頁碼元素的選擇器，省略後自動判斷
// "scrollD"    觸發翻頁的滾動條與底部之間的距離，預設 2000
// "inherits"   繼承標識，僅需修改部分規則時使用

// === 示例一：基本規則（type 1，XHR 模式，預設） ===
{
    "example_basic": {
        "host": "example.com",
        "url": "return fun.isPager()",
        "pager": {
            "nextL": "a.next-page",
            "pageE": "#content",
            "replaceE": ".pagination",
            "scrollD": 2000
        }
    },

// === 示例二：繼承規則（僅修改部分內容） ===
    "example_basic": {
        "host": "other.example.com",
        "inherits": true
    },

// === 示例三：type 2（手動點擊「載入更多」按鈕） ===
    "example_loadmore": {
        "host": "forum.example.com",
        "pager": {
            "type": 2,
            "nextL": "#load-more-btn",
            "pageE": ".post-list"
        }
    },

// === 示例四：type 6（拼接 URL 翻頁） ===
    "example_url": {
        "host": "blog.example.com",
        "pager": {
            "type": 6,
            "nextL": "js; return location.href.replace(/(page=)(\\d+)/, (m,p1,p2) => p1+(+p2+1))",
            "pageE": ".article-list"
        }
    }
}
</pre></details>
<details><summary style="cursor: pointer;overflow: hidden;text-overflow: ellipsis;white-space: nowrap;"><kbd><strong>「 點擊展開 查看所有規則 」（可按 Ctrl+F 搜索規則）</strong></kbd></summary>
<pre id="Autopage_customRules_all" class="notranslate" style="overflow-y: scroll; overflow-x: hidden; height: 500px; word-break: break-all; white-space: pre-wrap;user-select: auto;"> </pre></details>

<textarea id="Autopage_customRules_textarea" style="min-width:95%; min-height:70%; display: block; margin: 10px 0 10px 0; white-space:pre; overflow:scroll; resize: revert; text-transform: initial;" placeholder="留空等於默認的 {}，請把規則插入 {} 之間"></textarea>
<button id="Autopage_customRules_save" style="margin-right: 20px;">保存並刷新</button><button id="Autopage_customRules_cancel">取消修改</button>
</div>`
        document.documentElement.insertAdjacentHTML('beforeend', `<div id="Autopage_customRules" style="display: initial !important;position: fixed !important;z-index: 9999999 !important;"></div>`);
        let Autopage_customRules = getCSS('#Autopage_customRules'), shadowRoot = Autopage_customRules.attachShadow({ mode: 'open' }); // 創建 Shadow DOM 避免網頁樣式影響
        shadowRoot.innerHTML = _html;
        document.documentElement.style.overflow = document.body.style.overflow = 'hidden'; // 避免網頁本身滾動
        getCSS('#Autopage_customRules_textarea', shadowRoot).textContent = customRules; // 單獨插入自定義規則，避免被 insertAdjacentHTML 語義化
        getCSS('#Autopage_customRules_all', shadowRoot).textContent = customStringify(DBSite2); // 單獨插入全部規則列表
        // 保存按鈕
        getCSS('#Autopage_customRules_save', shadowRoot).onclick = function () {
            let customRules_textarea = getCSS('#Autopage_customRules_textarea', shadowRoot)
            customRules = customRules_textarea.value;
            if (!customRules) customRules = '{}'
            try {
                customRules = JSON.parse(customRules)
                GM_setValue('menu_customRules', customRules)
                location.reload();
            } catch (e) {
                let match = e.message.match(/at position (\d+)/), position;
                if (match) {
                    position = parseInt(match[1]);
                } else {
                    match = e.message.match(/line (\d+) column (\d+)/i);
                    position = calculatePositionFromLineColumn(customRules, match[1], match[2])
                }
                console.error('自定義規則存在格式錯誤：\n' + e.message + '\n錯誤位置為該區域中間：\n------\n' + customRules.slice((position<30)?0:position-30,position+29) + '\n------\n\n常見格式錯誤：\n1. 逗號：每組 { } 中的最後一個值末尾不能加逗號\n2. 轉義：如果正則表達式中含有轉義符 \\ 那就要對其再次轉義為 \\\\\n3. 引號：規則中冒號左右的內容都需要加上雙引號，如果內容中含有雙引號則需要對雙引號轉義（即 \\" 這樣），或改為單引號')
                window.alert('自定義規則存在格式錯誤：\n' + e.message + '\n錯誤位置為該區域中間：\n------\n' + customRules.slice((position<30)?0:position-30,position+29) + '\n------\n點擊【確定】後腳本會為你定位並選中編輯框中格式錯誤的文字\n\n常見格式錯誤：\n1. 逗號：每組 { } 中的最後一個值末尾不能加逗號\n2. 轉義：如果正則表達式中含有轉義符 \\ 那就要對其再次轉義為 \\\\\n3. 引號：規則中冒號左右的內容都需要加上雙引號，如果內容中含有雙引號則需要對雙引號轉義（即 \\" 這樣），或改為單引號');
                customRules_textarea.selectionStart = position - 1;
                customRules_textarea.selectionEnd = position;
                customRules_textarea.focus();
            }
        }
        // 取消按鈕
        getCSS('#Autopage_customRules_cancel', shadowRoot).onclick = function () { document.documentElement.style.overflow = document.body.style.overflow = ''; getCSS('#Autopage_customRules').remove(); }
    }

    // 自定義的 stringify 函數，將 [ ] 內的元素格式化為一行顯示
    function customStringify(obj) {
        return JSON.stringify(obj, null, 4).replace(/(: \[)([\s\S]*?)(\],?\n)/g, (match, p1, p2, p3) => {
            return p1 + p2.replace(/\n/g, '').replace(/\s{4}/g, '') + p3;
        });
    }

    // 根據行號和列號計算字串中的 position 位置
    function calculatePositionFromLineColumn(text, line, column) {
        if (!text || line < 1 || column < 1) return -1;
        const lines = text.split('\n');
        if (line > lines.length) return -1;
        let position = 0;
        for (let i = 0; i < line - 1; i++) position += lines[i].length + 1;
        return position + Math.min(column - 1, lines[line - 1].length);
    }

    // ========== SPA 支援 ==========

    function addUrlChangeEvent() {
        history.pushState = (f => function pushState() {
            var ret = f.apply(this, arguments);
            window.dispatchEvent(new Event('pushstate'));
            window.dispatchEvent(new Event('urlchange'));
            return ret;
        })(history.pushState);

        history.replaceState = (f => function replaceState() {
            var ret = f.apply(this, arguments);
            window.dispatchEvent(new Event('replacestate'));
            window.dispatchEvent(new Event('urlchange'));
            return ret;
        })(history.replaceState);

        window.addEventListener('popstate', () => {
            window.dispatchEvent(new Event('urlchange'));
        });
    }

    // ========== 下載到雲端閱讀器：桌面版平台介面（dlEnv） ==========
    var dlEnv = {
        rule: function() { return curSite; },
        ruleKey: function() { return curSiteKey; },
        // 只開放小說站規則（popupBlock）且是 XHR 翻頁（type 1）的：iframe 擷取的站抓不到真正內文
        eligible: function() { return !!(curSite.popupBlock && (!curSite.pager.type || curSite.pager.type === 1)); },
        // 與翻頁插入時相同的處理：bF（站方修正）→ cleanContent（清廣告）
        prepare: function(pageE) {
            const r = callBeforeHook(pageE);
            return (r && r.length) ? cleanContent(r, curSite.cleanOpts) : [];
        },
        get: function(k, d) { return Promise.resolve(GM_getValue(k, d)); },
        set: function(k, v) { GM_setValue(k, v); return Promise.resolve(); },
        notice: function(msg) { GM_notification({ text: msg, timeout: 4000 }); },
        // window.open 在小說站被 earlyOpenOverride 擋掉，改用 GM_openInTab
        openTab: function(url) { GM_openInTab(url, { active: true, insert: true, setParent: true }); },
        xhr: function(o) {
            return new Promise(function(resolve, reject) {
                GM_xmlhttpRequest({
                    method: o.method, url: o.url, headers: o.headers || {}, data: o.data, timeout: 30000,
                    responseType: o.html ? 'arraybuffer' : undefined,
                    onload: function(r) { resolve({ status: r.status, text: o.html ? (r.response ? new TextDecoder(document.characterSet || 'utf-8').decode(r.response) : (r.responseText || '')) : (r.responseText || '') }); },
                    onerror: function() { reject(new Error('網路錯誤')); },
                    ontimeout: function() { reject(new Error('逾時')); }
                });
            });
        }
    };

    // ==== dl-shared-begin ====
    // ========== 下載到雲端閱讀器（桌面版與 iPhone 版共用，改這段請兩邊一起改） ==========
    // 手動觸發：從目前這章、或從第一章（整本）開始，沿著規則的 nextL 逐頁抓取，
    // 用規則的 pageE ＋站方 hook 取出正文，轉成純文字、同章分頁合併後分批上傳到
    // reader/ 的 Cloudflare Worker。閱讀與跨裝置進度同步都在那個網頁上，不必再開小說站。
    // static.test.js 會檢查兩個腳本中 dl-shared-begin～end 之間逐字相同；
    // 平台差異（儲存、跨域請求、開分頁、站方 hook）一律透過 dlEnv，由各版本在這段之前定義。
    var DL_KEY_SERVER = 'apdl_server', DL_KEY_TOKEN = 'apdl_token';
    // 節奏：基準間隔 × 隨機 0.8–1.7 × 減速倍率。被限流（403／429／503）時倍率翻倍、最高 8 倍，
    // 之後每順利抓一頁回落 10%；每 40 頁長休息一次。固定間隔太像機器人，也不給站方喘息
    var DL_PAGE_DELAY = 900, DL_SLOW_MAX = 8, DL_REST_EVERY = 40, DL_REST_MS = [15000, 30000];
    var DL_BATCH_MAX = 20, DL_BATCH_CHARS = 300000;
    var DL_RETRY_WAIT = [2000, 5000, 12000];     // 抓頁／上傳失敗的重試間隔
    // 下載中呼叫站方 hook 時為 true：hook 不可改動畫面上的 DOM（oopFix 的同章續頁合併就會）
    var dlHookMode = false;
    var dlJob = null, dlUi = null;

    // 背景分頁的計時器會被瀏覽器節流（Chrome 分頁隱藏 5 分鐘後，連鎖的 setTimeout 約一分鐘才醒一次），
    // 下載就會慢到一分鐘一頁。Dedicated Worker 裡的計時器不受這個限制，所以優先用它計時；
    // 一般的 setTimeout 同時掛著當保底 —— 站方 CSP 擋掉 blob Worker 時照樣會醒（只是在背景會變慢）
    var dlTimer = null, dlTimerSeq = 0, dlTimerCbs = {};
    function dlTimerWorker() {
        if (dlTimer !== null) return dlTimer;
        dlTimer = false;
        try {
            var src = 'onmessage=function(e){setTimeout(function(){postMessage(e.data.id)},e.data.ms)}';
            var w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
            w.onmessage = function(e) { var f = dlTimerCbs[e.data]; delete dlTimerCbs[e.data]; if (f) f(); };
            w.onerror = function() { dlTimer = false; };
            dlTimer = w;
        } catch (e) {}
        return dlTimer;
    }
    function dlSleep(ms) {
        return new Promise(function(resolve) {
            var done = false, fin = function() { if (!done) { done = true; resolve(); } };
            setTimeout(fin, ms);
            var w = dlTimerWorker();
            if (w) {
                var id = ++dlTimerSeq;
                dlTimerCbs[id] = fin;
                try { w.postMessage({ id: id, ms: ms }); } catch (e) { delete dlTimerCbs[id]; }
            }
        });
    }

    function dlPace(job) {
        var ms = DL_PAGE_DELAY * (0.8 + Math.random() * 0.9) * (job.slow || 1);
        if (job.pages && job.pages % DL_REST_EVERY === 0) {
            var rest = DL_REST_MS[0] + Math.random() * (DL_REST_MS[1] - DL_REST_MS[0]);
            ms += rest;
            dlStatus('已抓 ' + job.pages + ' 頁，休息 ' + Math.round(rest / 1000) + ' 秒，避免被站方限流…');
        }
        return dlSleep(ms);
    }

    function dlAbsUrl(href, base) {
        if (!href) return '';
        href = String(href).trim();
        if (!href || href.charAt(0) === '#' || /^(javascript|mailto|tel):/i.test(href)) return '';
        try {
            var u = new URL(href, base);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
            u.hash = '';
            return u.href;
        } catch (e) { return ''; }
    }

    // ---- 書本識別 ----
    function dlNormHost(h) { return String(h || '').toLowerCase().replace(/^(www|m|wap|tw)\./, ''); }

    // 網址「形狀」：數字一律換成 #、去掉同章分頁的 _#。用來在目錄頁挑出章節連結
    function dlShape(u) {
        try { u = new URL(u); } catch (e) { return ''; }
        return u.pathname.replace(/\d+/g, '#').replace(/_#/g, '');
    }

    // 路徑中最後一段數字（章節序號或 id），挑第一章時取最小者
    function dlLastNum(u) {
        try { u = new URL(u); } catch (e) { return Infinity; }
        var m = u.pathname.match(/\d+/g);
        return m ? parseInt(m[m.length - 1], 10) : Infinity;
    }

    var DL_TOC_RE = /^(章節)?目[錄录](列表)?$|^(返回|回到?)(章節)?目[錄录]$|^章節列表$|^全部章節$|^(返回)?書頁$|^(返回)?书页$/;
    function dlFindToc(doc, base) {
        var as = doc.querySelectorAll('a[href]');
        for (var i = 0; i < as.length; i++) {
            var t = as[i].textContent.replace(/[\s　]+/g, '');
            if (t.length > 8 || !DL_TOC_RE.test(t)) continue;
            var u = dlAbsUrl(as[i].getAttribute('href'), base);
            if (u && new URL(u).hostname === new URL(base).hostname) return u;
        }
        return '';
    }

    // 書本 id：優先用目錄頁網址（每本書唯一），找不到才用章節網址的目錄部分。
    // 去掉 www./m./tw. 前綴，電腦與手機開的網域略有不同時仍對得上同一本書
    function dlBookId(tocUrl, pageUrl) {
        var u = new URL(tocUrl || pageUrl);
        var path = tocUrl ? u.pathname : u.pathname.replace(/[^\/]*$/, '');
        return dlNormHost(u.hostname) + path;
    }

    function dlLooksLikeChapter(s) {
        return /^\s*(第\s*[0-9０-９零〇一二兩两三四五六七八九十百千萬万]+\s*[章回節节話话卷集篇]|chapter\s*\d|ch\.?\s*\d)/i.test(s || '');
    }
    function dlGuessTitle(doc) {
        var m = doc.querySelector('meta[property="og:novel:book_name"], meta[name="og:novel:book_name"]');
        if (m && m.getAttribute('content')) return m.getAttribute('content').trim();
        // 「《書名》 第N章 … - 站名」：有書名號就取書名號內（用分隔符切常切到站名）
        var bm = /《([^》]{1,100})》/.exec(doc.title || '');
        if (bm) return bm[1].trim();
        var parts = (doc.title || '').split(/\s*[_|｜\-–—]\s*/).filter(Boolean);
        // 標題可能是「章名_書名_站名」或「書名_章名_…_站名」（如 uuread）：先剔除像章名的段，取剩下的第一段
        var rest = parts.filter(function(p) { return !dlLooksLikeChapter(p); });
        if (rest.length && rest.length < parts.length) return rest[0].trim().slice(0, 100);
        return (parts.length >= 2 ? parts[1] : parts[0] || '').trim().slice(0, 100);
    }

    // ---- 正文轉純文字 ----
    var DL_BLOCK_RE = /^(P|DIV|H[1-6]|LI|SECTION|ARTICLE|BLOCKQUOTE|TR|DD|DT|PRE|HEADER|FOOTER)$/;
    var DL_SKIP_RE = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|BUTTON|SELECT|TEXTAREA|IFRAME)$/;
    function dlText(el) {
        var out = [], buf = '';
        (function walk(n) {
            for (var c = n.firstChild; c; c = c.nextSibling) {
                if (c.nodeType === 3) { buf += c.nodeValue; continue; }
                if (c.nodeType !== 1) continue;
                var tag = c.tagName.toUpperCase();
                if (tag === 'BR') { out.push(buf); buf = ''; continue; }
                if (DL_SKIP_RE.test(tag)) continue;
                // 站方反爬常塞 display:none 的干擾字
                if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(c.getAttribute('style') || '')) continue;
                var block = DL_BLOCK_RE.test(tag);
                if (block) { out.push(buf); buf = ''; }
                walk(c);
                if (block) { out.push(buf); buf = ''; }
            }
        })(el);
        out.push(buf);
        return out.map(function(s) { return s.replace(/[\s　 ]+/g, ' ').trim(); }).filter(Boolean);
    }

    // 同章分頁的標題常帶頁碼：「第12章 xxx（2/3）」「第12章(2)」「第12章_2」
    function dlTitleKey(t) {
        return String(t || '').replace(/[\s　]+/g, '')
            .replace(/[（(\[【]\d+[\/／]\d+[)）\]】]$/, '')
            .replace(/[（(\[【](第?\d+頁?|第?[一二三四五六七八九十]+頁?)[)）\]】]$/, '')
            .replace(/[-_]\d+$/, '');
    }

    // 站方按字數切頁，切點常在句子中間：上一頁末段沒有句末標點、或下一頁首段以標點開頭，就接回同一段
    function dlJoinLines(prev, next) {
        if (!prev.length || !next.length) return prev.concat(next);
        var a = prev[prev.length - 1], b = next[0];
        if (!/[。！？!?…”」』）)～~]$/.test(a) || /^[，。、！？；：,.!?;:”」』）)]/.test(b)) {
            return prev.slice(0, -1).concat([a + b], next.slice(1));
        }
        return prev.concat(next);
    }

    function dlIsTitleEl(el) {
        if (/^H[1-3]$/i.test(el.tagName)) return true;
        var len = dlText(el).join('').length;
        if (len > 150) return false;
        return !!(el.querySelector && el.querySelector('h1, h2, h3')) || /title/i.test((el.className || '') + ' ' + (el.id || ''));
    }

    function dlNextUrl(doc, pageUrl) {
        var r = dlEnv.rule();
        var a = getOne(r.pager.nextL, doc, doc);
        if (!a || a.nodeType !== 1) return '';
        var u = dlAbsUrl(a.getAttribute('href'), pageUrl);
        return u && u !== pageUrl ? u : '';
    }

    // 解析一頁：回傳 { key, title, lines, next }；抓不到正文回傳 null
    function dlParsePage(doc, url) {
        var r = dlEnv.rule();
        var next = dlNextUrl(doc, url);   // 先取：hook 與清理可能會動到導覽列
        var pageE = getAll(r.pager.pageE, doc, doc);
        if (!pageE.length) return Promise.resolve(null);
        dlHookMode = true;
        try { pageE = dlEnv.prepare(pageE); } finally { dlHookMode = false; }
        if (!pageE || !pageE.length) return Promise.resolve(null);
        // novels.com.tw 的正文是非同步解密後才填回（見 novelsTwDecrypt）
        var waits = pageE.map(function(e) { return e.__apDecrypt; }).filter(Boolean);
        return Promise.all(waits).then(function() {
            var key = '', title = '', lines = [];
            pageE.forEach(function(el) {
                if (dlIsTitleEl(el)) {
                    if (!title) {
                        var h = (el.matches && el.matches('h1, h2, h3')) ? el : (el.querySelector('h1, h2, h3') || el);
                        title = dlText(h).join(' ');
                    }
                    return;
                }
                lines = lines.concat(dlText(el));
            });
            key = dlTitleKey(title);
            if (!title) title = (doc.title || '').split(/\s*[_|｜\-–—]\s*/)[0].trim();
            // 正文第一行常是完整標題（oop 的 h1 只有章號，「第N章 標題」在第一段）
            if (lines.length && lines[0].length <= 60 && title && dlTitleKey(lines[0]).indexOf(dlTitleKey(title)) === 0) {
                title = lines.shift();
            } else if (lines.length && lines[0].length <= 40 && /^第[\d一二三四五六七八九十百千零〇两兩]+[章節节回卷]/.test(lines[0])) {
                // 標題元素只有編號（oop 的 h1 是「002」），正文首行才是「第2章 …」
                title = lines.shift();
            }
            if (!lines.length) return null;
            return { key: key, title: title || '（無標題）', lines: lines, next: next };
        });
    }

    // ---- 網路 ----
    // 站方的人機驗證頁（Cloudflare 等）。只在「HTTP 錯誤」或「找不到正文」時才拿來判斷，
    // 正常章節頁裡就算有 captcha 字樣也不會誤判。碰到時交給 dlPassChallenge：讓瀏覽器自己跑一次驗證
    var DL_CHALLENGE_RE = /cf-chl|challenge-platform|cf_chl_opt|Just a moment|Attention Required|請稍候|verify you are human|captcha|turnstile/i;
    function dlChallengeError() {
        var e = new Error('站方要求人機驗證');
        e.challenge = true;
        return e;
    }
    function dlHttpError(status, retryAfter, body) {
        if (body && DL_CHALLENGE_RE.test(body.slice(0, 20000))) return dlChallengeError();
        var e = new Error('HTTP ' + status);
        e.status = status;
        var ra = parseInt(retryAfter, 10);
        if (ra > 0) e.retryAfter = Math.min(ra, 600) * 1000;
        return e;
    }

    // ---- 人機驗證 ----
    // 不破解驗證：在同源 iframe 裡正常載入那一頁，讓 Cloudflare 的瀏覽器檢查在這個瀏覽器裡跑完
    // （等同使用者手動重新整理），通過後站方會發新的 clearance cookie，下載原地接著抓。
    // 先藏起來等 DL_CHL_AUTO_MS（非互動檢查多半幾秒內自己過）；沒過就把 iframe 浮到畫面上、發通知，
    // 請使用者點一下勾選框，通過後自動繼續；DL_CHL_WAIT_MS 內都沒過才停下來保存。
    // sandbox 不給 allow-popups／allow-top-navigation：框內廣告開不了新分頁、也換不掉這一頁。
    // 框的 name 是 Autopage_iframe，框內的腳本實例看到就自我退出（見腳本開頭）
    var DL_CHL_AUTO_MS = 30000, DL_CHL_WAIT_MS = 15 * 60000, DL_CHL_MAX = 30;
    function dlChallengeFrameOk(f) {
        var d;
        try { d = f.contentDocument; } catch (e) { return false; }
        if (!d || !d.body || d.readyState === 'loading') return false;
        try { if (/^about:/.test(d.location.href)) return false; } catch (e) { return false; }
        // 只看標題與正文：Cloudflare 在通過後的正常頁面上也會注入 /cdn-cgi/challenge-platform/ 腳本，不能拿來判斷
        if (/Just a moment|Attention Required|請稍候/i.test(d.title || '')) return false;
        var r = dlEnv.rule();
        try { return getAll(r.pager.pageE, d, d).length > 0; } catch (e) { return false; }
    }
    async function dlPassChallenge(job, url) {
        var box = document.createElement('div');
        box.id = 'Autopage_chl';
        var hidden = 'all:initial;position:fixed!important;left:-10000px;top:0;width:420px;height:560px;opacity:0;pointer-events:none;z-index:-1';
        box.style.cssText = hidden;
        var bar = document.createElement('div');
        bar.style.cssText = 'all:initial;display:block;padding:8px 12px;background:#c46a1b;color:#fff;font:14px/1.5 system-ui,-apple-system,sans-serif';
        bar.textContent = '站方要求人機驗證：請在下方完成（通常點一下勾選框），通過後會自動繼續下載';
        var f = document.createElement('iframe');
        f.name = 'Autopage_iframe';
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
        // 有些站規則注入了 iframe{display:none!important}（廣告清除），行內 !important 才蓋得過
        f.style.cssText = 'all:initial;display:block!important;visibility:visible!important;width:100%;height:calc(100% - 40px);border:0;background:#fff';
        box.appendChild(bar);
        box.appendChild(f);
        document.documentElement.appendChild(box);
        f.src = url;
        var t0 = Date.now(), shown = false, ok = false;
        try {
            while (!job.stop) {
                await dlSleep(1500);
                if (dlChallengeFrameOk(f)) { ok = true; break; }
                var spent = Date.now() - t0;
                if (spent > DL_CHL_WAIT_MS) break;
                if (!shown && spent > DL_CHL_AUTO_MS) {
                    shown = true;
                    box.style.cssText = 'all:initial;position:fixed!important;left:50%;top:50%;transform:translate(-50%,-50%);' +
                        'width:min(420px,calc(100vw - 32px));height:min(560px,calc(100vh - 32px));z-index:2147483001!important;' +
                        'background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.5)';
                    dlStatus('站方要求人機驗證：請在畫面中間的框裡完成，通過後自動繼續（已存 ' + job.chapters + ' 章）');
                    dlEnv.notice('下載需要你點一下人機驗證，通過後會自動繼續');
                }
            }
        } finally {
            box.remove();
        }
        return ok;
    }

    function dlFetchHtml(url) {
        var same = false;
        try { same = new URL(url).origin === location.origin; } catch (e) {}
        // 同源走原生 fetch：帶得到站方用 JS 設的第一方 cookie（見 fetchNextPage 的說明）
        if (same) {
            // fetch 沒有預設逾時：站方卡住不回時，整個下載會無聲停在這裡、也不回報。逾時就中止，交給 dlRetry 重試
            var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
            if (ctrl) dlSleep(DL_FETCH_TIMEOUT).then(function() { ctrl.abort(); });
            return fetch(url, { credentials: 'include', headers: { 'Accept': 'text/html,application/xhtml+xml' }, signal: ctrl ? ctrl.signal : undefined }).catch(function(e) {
                if (e && e.name === 'AbortError') throw new Error('逾時（' + DL_FETCH_TIMEOUT / 1000 + ' 秒沒有回應）');
                throw e;
            }).then(function(res) {
                if (!res.ok) {
                    return res.text().catch(function() { return ''; }).then(function(t) {
                        throw dlHttpError(res.status, res.headers.get('retry-after'), t);
                    });
                }
                return res.arrayBuffer();
            }).then(function(buf) {
                return new TextDecoder(document.characterSet || 'utf-8').decode(buf);
            });
        }
        return dlEnv.xhr({ method: 'GET', url: url, html: true }).then(function(r) {
            if (r.status && (r.status < 200 || r.status >= 400)) throw dlHttpError(r.status, '', r.text);
            return r.text;
        });
    }

    // 讀目錄專用：有些站的目錄會轉址到別的網域（look.thisiscm.com/…/dir → www.novel543.com），
    // 同源 fetch 跟著轉址就被 CORS 擋下，只丟出沒有細節的 TypeError，重試也不會好。改走 GM 跨網域請求。
    // 章節頁不用這條退路：GM 請求的 cookie 與頁面不同，部分站會因此拿不到正文
    function dlFetchToc(url) {
        return dlFetchHtml(url).catch(function(e) {
            if (!e || e.name !== 'TypeError') throw e;
            return dlEnv.xhr({ method: 'GET', url: url, html: true }).then(function(r) {
                if (r.status && (r.status < 200 || r.status >= 400)) throw dlHttpError(r.status, '', r.text);
                return r.text;
            });
        });
    }

    function dlParseDoc(html) {
        var d = (new DOMParser()).parseFromString(html, 'text/html');
        return d;
    }

    function dlApi(cfg, method, path, body) {
        return dlEnv.xhr({
            method: method,
            url: cfg.server + '/api' + path,
            headers: { 'authorization': 'Bearer ' + cfg.token, 'content-type': 'application/json' },
            data: body === undefined ? undefined : JSON.stringify(body)
        }).then(function(r) {
            var d = {};
            try { d = JSON.parse(r.text || '{}'); } catch (e) {}
            var err;
            if (r.status === 401) err = new Error('TOKEN 錯誤（到「設定」重新輸入）');
            else if (!(r.status >= 200 && r.status < 300)) err = new Error(d.error || ('HTTP ' + r.status));
            if (err) { err.status = r.status; throw err; }
            return d;
        });
    }

    async function dlRetry(fn, what) {
        for (var i = 0; ; i++) {
            try { return await fn(); }
            catch (e) {
                // 人機驗證直接重試沒用，只會讓站方更確定這是機器人：交給下載迴圈的 dlPassChallenge
                if (e.challenge || i >= DL_RETRY_WAIT.length || (dlJob && dlJob.stop)) throw e;
                if (e.status >= 400 && e.status < 500 && e.status !== 403 && e.status !== 429) throw e;
                // 403／429／503 多半是站方限流：之後每頁都放慢，這次也等久一點；站方有給 Retry-After 就照它
                var limited = e.status === 403 || e.status === 429 || e.status === 503;
                if (limited && dlJob) dlJob.slow = Math.min(DL_SLOW_MAX, (dlJob.slow || 1) * 2);
                var wait = e.retryAfter || DL_RETRY_WAIT[i] * (limited ? 3 : 1);
                dlStatus(what + '失敗（' + (e.message || e) + '），' + Math.round(wait / 1000) + ' 秒後重試…');
                await dlSleep(wait);
            }
        }
    }

    async function dlLoadCfg() {
        var s = await dlEnv.get(DL_KEY_SERVER, '');
        var t = await dlEnv.get(DL_KEY_TOKEN, '');
        return { server: String(s || '').replace(/\/+$/, ''), token: String(t || '') };
    }

    // ---- 下載紀錄（閱讀器書架顯示「下載中 120 / 約 350 章」） ----
    // 回報失敗不影響下載：舊版伺服器沒有這支 API、或網路一時不通，都只是書架上看不到進度
    var DL_REPORT_EVERY = 15000, DL_FETCH_TIMEOUT = 30000;
    function dlDevice() {
        var ua = navigator.userAgent;
        if (/iPhone/.test(ua)) return 'iPhone';
        if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
        if (/Android/.test(ua)) return 'Android';
        return '電腦';
    }
    function dlReport(cfg, bp, job, state, message) {
        if (!job.runId) return Promise.resolve();
        job.reportedAt = Date.now();
        return dlApi(cfg, 'PUT', bp + '/runs/' + job.runId, {
            state: state, chapters: job.chapters, est: job.est, message: message || null
        }).catch(function() {});
    }

    // 心跳用 Worker 計時（dlSleep），背景分頁也照常送出；只在下載還在跑時送
    async function dlHeartbeat(cfg, bp, job) {
        while (dlJob === job) {
            await dlSleep(DL_REPORT_EVERY);
            if (dlJob === job && Date.now() - (job.reportedAt || 0) >= DL_REPORT_EVERY - 500) {
                dlReport(cfg, bp, job, 'running', job.lastStatus);
            }
        }
    }

    // 下載期間持有一把 Web Lock：Chrome 比較不會凍結或丟棄持有鎖的背景分頁（不保證，電腦休眠仍會停）
    function dlHoldLock(job) {
        try {
            if (!navigator.locks || !navigator.locks.request) return;
            navigator.locks.request('myautopager-download', function() {
                return new Promise(function(release) { job.releaseLock = release; });
            }).catch(function() {});
        } catch (e) {}
    }

    // ---- 下載流程 ----
    function dlEligible() {
        var r = dlEnv.rule();
        return !!(r && r.pager && typeof r.pager.nextL === 'string' && r.pager.pageE && dlEnv.eligible());
    }

    // 讀目錄頁：網址形狀與本章相同的連結就是章節（依序號排序，用來估算總章數），
    // 第一章優先取「開始閱讀／第一章」連結，沒有就取序號最小的那個
    // once：只試一次、失敗就丟出（估算章數用，不值得讓使用者等重試）
    async function dlTocInfo(tocUrl, once) {
        var load = function() { return dlFetchToc(tocUrl); };
        var doc = dlParseDoc(await (once ? load() : dlRetry(load, '讀取目錄')));
        var shape = dlShape(location.href), host = location.hostname;
        var as = doc.querySelectorAll('a[href]'), seen = {}, list = [], first = '';
        for (var i = 0; i < as.length; i++) {
            var u = dlAbsUrl(as[i].getAttribute('href'), tocUrl);
            if (!u || new URL(u).hostname !== host || dlShape(u) !== shape) continue;
            var t = as[i].textContent.replace(/\s+/g, '');
            if (!first && /^(開始閱讀|从头阅读|從頭閱讀|開始閲讀|第[一1０0]+章|第0*1章)/.test(t)) first = u;
            if (!seen[u]) { seen[u] = true; list.push(u); }
        }
        list.sort(function(a, b) { return dlLastNum(a) - dlLastNum(b); });
        // 目錄常分頁或只列最新幾章，連結數會比實際少；站方寫明的「共 N 章」「目錄（N章）」比較準
        var txt = ((doc.body && doc.body.textContent) || '').replace(/\s+/g, '');
        var declared = 0, re = /(?:共|全|目[錄录][（(]?)(\d{1,5})[章回]/g, m;
        while ((m = re.exec(txt))) declared = Math.max(declared, parseInt(m[1], 10));
        return { first: first || list[0] || '', list: list, total: Math.max(list.length, declared) };
    }

    // 本章在目錄清單中的位置。站方可能在網址後面加追蹤參數（look.thisiscm.com 的 ?ck=…），
    // 完全相同的找不到時，去掉參數再比一次；目錄連結本身帶參數的站（參數就是章節號）不受影響
    function dlTocIndex(list, url) {
        var i = list.indexOf(url);
        return i >= 0 ? i : list.indexOf(String(url).replace(/\?.*$/, ''));
    }

    // 估計還有幾章：總章數減去本章在目錄清單中的位置；本章不在清單裡（目錄只列一部分）就不估
    function dlEstimate(toc, fromUrl) {
        if (!toc || !toc.list.length) return 0;
        var i = dlTocIndex(toc.list, fromUrl);
        return i >= 0 ? toc.total - i : 0;
    }

    function dlProgressText(job, title) {
        var t = '已抓 ' + job.chapters + ' 章';
        if (job.est > job.chapters) {
            t += ' / 約 ' + job.est + ' 章';
            var left = job.est - job.chapters;
            if (job.chapters >= 3 && left > 0) {
                var per = (Date.now() - job.t0) / job.chapters;
                var min = Math.ceil(per * left / 60000);
                t += '，約剩 ' + (min >= 60 ? Math.floor(min / 60) + ' 小時 ' + (min % 60) + ' 分' : min + ' 分鐘');
            }
        }
        if (job.slow > 1.05) t += '（站方限流中，已放慢 ' + job.slow.toFixed(1) + ' 倍）';
        return t + (title ? '：' + title : '');
    }

    // mode：'here' 從本章到最後；'all' 整本 = 先跑一次 'here'（讓正在讀的這章馬上能讀），
    // 成功後自動接著跑 'front'（從第一章補到本章之前，碰到已存的就停）；'resume' 從上次結尾續抓新章節
    async function dlStart(mode) {
        if (dlJob) return;
        var cfg = await dlLoadCfg();
        if (!cfg.server || !cfg.token) { dlShowSettings(true); dlStatus('請先設定閱讀器網址與 TOKEN'); return; }
        var title = (dlUi && dlUi.q('#dlTitle').value.trim()) || dlGuessTitle(document);
        if (!title) { dlStatus('請輸入書名'); return; }
        var job = dlJob = { stop: false, chapters: 0, pages: 0, slow: 1, t0: Date.now(), est: 0 };
        window.addEventListener('beforeunload', dlBeforeUnload);
        dlRender();
        try {
            var tocUrl = dlFindToc(document, location.href);
            var id = dlBookId(tocUrl, location.href);
            job.bookId = id;
            var bp = '/books/' + encodeURIComponent(id);
            dlStatus('連線閱讀器…');
            // 先查再建：還沒下載過的書按「續抓」時直接提示，不在書架上留下一本 0 章的空書
            var info = null;
            try { info = await dlRetry(function() { return dlApi(cfg, 'GET', bp); }, '讀取書本'); }
            catch (e) { if (e.status !== 404) throw e; }
            if (mode === 'resume' && !(info && info.chapters.length)) {
                throw new Error('這本書還沒下載過，請先按「從本章開始」或「整本」');
            }
            await dlRetry(function() { return dlApi(cfg, 'PUT', bp, { title: title, site: dlEnv.ruleKey(), sourceUrl: tocUrl || location.href }); }, '建立書本');
            if (!info) info = { book: { next_url: null, next_skip: 0 }, chapters: [] };
            // 下載紀錄一開始就建立：之後任何一步失敗，書架的「下載紀錄」都看得到原因
            try {
                var run = await dlApi(cfg, 'POST', bp + '/runs', { mode: mode, device: dlDevice(), est: 0 });
                job.runId = run.run && run.run.id;
                job.reportedAt = Date.now();
            } catch (e) {}
            if (job.runId) dlHeartbeat(cfg, bp, job);
            dlHoldLock(job);
            var known = {};
            info.chapters.forEach(function(c) { known[c.url] = true; });
            var stored = info.chapters.length;
            var tailUrl = stored ? info.chapters[stored - 1].url : null;

            var url, skipFirst = false, start = false, prevUrl = tailUrl;
            // atTail：這次抓的內容接在全書最後。只有這時候才更新伺服器的續抓點；
            // 在書的前段補抓時中途停止，不能把指向書尾的續抓點改寫成中段
            var atTail = mode === 'resume' || !stored;
            if (mode === 'resume') {
                if (info.book.next_url) { url = info.book.next_url; skipFirst = !!info.book.next_skip; }
                // 沒記到續抓點（例如上次在書的前段補抓）：重讀已存的最後一章，從它的「下一章」接著抓
                else { url = tailUrl; skipFirst = true; }
            } else if (mode === 'front') {
                if (!tocUrl) throw new Error('這頁找不到「目錄」連結，沒辦法補前面的章節；可到第一章按「從本章開始」');
                dlStatus('從目錄找第一章…');
                var tocAll;
                try { tocAll = await dlTocInfo(tocUrl); }
                catch (e) { throw new Error('讀不到目錄（' + (e.message || e) + '），沒辦法補前面的章節；可到第一章按「從本章開始」'); }
                url = tocAll.first;
                if (!url) throw new Error('目錄頁裡找不到章節連結，沒辦法補前面的章節；可到第一章按「從本章開始」');
                // 要補的章數 ≈ 本章在目錄中的位置
                job.est = Math.max(0, dlTocIndex(tocAll.list, location.href));
                start = true; prevUrl = null;
            } else {
                url = location.href;
                // 本章沒存過、這本書卻已有章節：不知道本章該排在已存範圍的前面還是後面，問使用者
                if (stored && !known[url]) {
                    var before = confirm('《' + title + '》已存 ' + stored + ' 章（「' + info.chapters[0].title + '」～「' + info.chapters[stored - 1].title +
                        '」）。\n\n本章在已存範圍「之前」嗎？\n確定＝插在最前面；取消＝接在最後面');
                    if (before) { start = true; prevUrl = null; }
                }
                if (!start) atTail = true;
            }
            // 估算總章數只是錦上添花：目錄讀不到就不顯示，不影響下載
            if (!job.est && tocUrl) {
                try { job.est = dlEstimate(await dlTocInfo(tocUrl, true), url); } catch (e) {}
            }

            if (job.est) dlReport(cfg, bp, job, 'running');

            var visited = {}, batch = [], batchChars = 0, cur = null, jumped = false, ended = false, skipKey = '';
            var upload = async function(next) {
                if (!batch.length && !next) return;
                var body = { chapters: batch };
                if (next && atTail) body.next = next;
                if (start) body.start = true; else if (prevUrl) body.prevUrl = prevUrl;
                dlStatus('上傳 ' + batch.length + ' 章…');
                var res = await dlRetry(function() { return dlApi(cfg, 'POST', bp + '/chapters', body); }, '上傳');
                if (batch.length) { prevUrl = batch[batch.length - 1].url; start = false; }
                job.total = res.total;
                batch = []; batchChars = 0;
            };
            var finish = function(c) {
                var ch = { url: c.url, title: c.title, content: c.lines.join('\n') };
                batch.push(ch);
                batchChars += ch.content.length;
                job.chapters++;
                job.lastTitle = c.title;
            };

            while (url && !job.stop) {
                if (visited[url]) break;          // 防呆：nextL 繞回已抓過的頁面
                // 碰到已存過的章節：後面那段也存過了，直接跳到上次的結尾續抓。
                // 已存的網址一定是某章的第一頁，所以手上暫存的那章到此已完整
                if (known[url] && !skipFirst) {
                    if (cur) { finish(cur); cur = null; }
                    await upload();
                    prevUrl = tailUrl;
                    start = false;
                    if (jumped || !info.book.next_url || mode === 'front') { ended = true; url = ''; break; }
                    jumped = true;
                    atTail = true;
                    dlStatus('「' + (job.lastTitle || '本章') + '」之後已存過，跳到上次的結尾續抓…');
                    url = info.book.next_url; skipFirst = !!info.book.next_skip;
                    continue;
                }
                visited[url] = true;
                var pageUrl = url;
                var page = null;
                while (!page) {
                    try {
                        page = await dlRetry(function() {
                            return dlFetchHtml(pageUrl).then(function(html) {
                                return dlParsePage(dlParseDoc(html), pageUrl).then(function(p) {
                                    if (p) return p;
                                    throw DL_CHALLENGE_RE.test(html.slice(0, 20000)) ? dlChallengeError() : new Error('頁面裡找不到正文');
                                });
                            });
                        }, '抓取');
                    } catch (e) {
                        // 人機驗證：讓瀏覽器自己跑一次驗證，過了就原地重抓這頁；
                        // 之後節奏底線調慢，減少再被擋的次數（觸發多半是短時間內請求太密）
                        if (e.challenge && !job.stop && (job.chl || 0) < DL_CHL_MAX) {
                            job.chl = (job.chl || 0) + 1;
                            job.slowFloor = Math.min(4, (job.slowFloor || 1) * 1.5);
                            job.slow = Math.max(job.slow, job.slowFloor);
                            dlStatus('站方要求人機驗證，正在自動通過…（第 ' + job.chl + ' 次，已存 ' + job.chapters + ' 章）');
                            if (await dlPassChallenge(job, pageUrl)) {
                                dlStatus('驗證通過，繼續下載…');
                                await dlPace(job);
                                continue;
                            }
                        }
                        // 抓頁失敗不直接丟出去：已抓的章節先上傳、記好續抓點，下次能從這裡接著抓
                        job.error = e;
                        break;
                    }
                }
                if (!page) break;
                job.pages++;
                job.slow = Math.max(job.slowFloor || 1, job.slow * 0.9);
                if (skipFirst || (skipKey && page.key === skipKey)) {
                    if (skipFirst) skipKey = page.key;
                    skipFirst = false; url = page.next; await dlPace(job); continue;
                }
                skipKey = '';
                if (cur && page.key && page.key === cur.key) {
                    cur.lines = dlJoinLines(cur.lines, page.lines);
                    cur.lastUrl = pageUrl;
                } else {
                    if (cur) finish(cur);
                    cur = { url: pageUrl, lastUrl: pageUrl, key: page.key, title: page.title, lines: page.lines };
                }
                dlStatus(dlProgressText(job, page.title));
                if (Date.now() - (job.reportedAt || 0) > DL_REPORT_EVERY) dlReport(cfg, bp, job, 'running', job.lastStatus);
                // 未完成的那章不上傳；續抓位置指向它的第一頁，下次從頭抓這章
                if (batch.length >= DL_BATCH_MAX || batchChars >= DL_BATCH_CHARS) await upload({ url: cur.url, skip: false });
                url = page.next;
                if (url) await dlPace(job);
            }

            if (job.stop || job.error) {
                // 未完成的那章不存，續抓點指向它的第一頁（失敗在新的一章時，就是失敗的那一頁）
                await upload({ url: cur ? cur.url : url, skip: false });
                var again = atTail ? '「續抓新章節」' : '「整本」（已存的會跳過）';
                var e2 = job.error;
                job.endState = e2 ? 'error' : 'stopped';
                job.endMsg = !e2 ? '已停止。存了 ' + job.chapters + ' 章，可用' + again + '接著抓。'
                    : e2.challenge ? '站方要求人機驗證，自動通過與等你點選都沒成功，已暫停並保存 ' + job.chapters + ' 章。請重新整理這一頁、完成驗證，再按' + again + '。'
                    : '抓取失敗（' + (e2.message || e2) + '），已保存 ' + job.chapters + ' 章。稍後再按' + again + '。';
                dlStatus(job.endMsg);
            } else if (ended) {
                await upload();
            } else {
                if (cur) finish(cur);
                // 抓到最後一頁：續抓時重新讀這頁找新的「下一章」，但不重存它
                await upload({ url: cur ? cur.lastUrl : null, skip: true });
            }
            if (!job.endState) {
                job.endState = 'done';
                job.endMsg = mode === 'all'
                    ? '本章到最後已完成（新增 ' + job.chapters + ' 章），接著回頭補前面的章節…'
                    : '完成：新增 ' + job.chapters + ' 章，全書共 ' + (job.total || stored) + ' 章。';
                dlStatus(job.endMsg);
            }
            job.done = true;
        } catch (e) {
            job.endState = 'error';
            job.endMsg = '下載中斷：' + (e.message || e) + (job.chapters ? '（已存 ' + job.chapters + ' 章之前的部分）' : '');
            dlStatus(job.endMsg);
        } finally {
            if (job.releaseLock) job.releaseLock();
            if (job.runId) await dlReport(cfg, bp, job, job.endState || 'error', job.endMsg);
            window.removeEventListener('beforeunload', dlBeforeUnload);
            dlJob = null;
            dlLastBookId = job.bookId || dlLastBookId;
            if (dlUi && job.chapters) dlUi.canResume = true;
            dlRender();
            if (mode === 'all' && job.endState === 'done') setTimeout(function() { dlStart('front'); }, 1500);
        }
    }

    // 下載中關掉或離開分頁會中斷下載：先跳瀏覽器的確認（iPhone Safari 不一定會跳）
    function dlBeforeUnload(e) {
        if (!dlJob) return;
        e.preventDefault();
        e.returnValue = '';
    }

    var dlLastBookId = '';
    async function dlOpenReader(bookId) {
        var cfg = await dlLoadCfg();
        if (!cfg.server || !cfg.token) { dlOpenDialog(); dlShowSettings(true); return; }
        var url = cfg.server + '/#t=' + encodeURIComponent(cfg.token) + (bookId ? '&b=' + encodeURIComponent(bookId) : '');
        dlEnv.openTab(url);
    }

    // ---- 面板 ----
    function dlStatus(msg) {
        if (dlJob) dlJob.lastStatus = msg;
        if (!dlUi) return;
        dlUi.q('#dlStatus').textContent = msg;
        if (dlJob) dlUi.q('#mini').textContent = '⬇ ' + dlJob.chapters + (dlJob.est > dlJob.chapters ? ' / ' + dlJob.est : '') + ' 章' + (dlJob.slow > 1.05 ? ' · 放慢中' : '');
    }

    function dlRender() {
        if (!dlUi) return;
        var busy = !!dlJob;
        ['#dlHere', '#dlAll'].forEach(function(s) { dlUi.q(s).disabled = busy; });
        dlUi.q('#dlResume').disabled = busy || dlUi.canResume === false;
        dlUi.q('#dlStop').style.display = busy ? '' : 'none';
        dlUi.q('#dlRead').textContent = dlLastBookId ? '📚 開啟這本' : '📚 開啟書架';
        // 面板關著、下載還在跑：角落留一個進度小標籤，點它打開面板
        dlUi.q('#mini').hidden = !(busy && dlUi.q('#p').hidden);
    }

    function dlShowSettings(open) {
        if (!dlUi) return;
        dlUi.q('#dlCfg').style.display = open ? 'block' : 'none';
        if (open) dlLoadCfg().then(function(c) { dlUi.q('#dlServer').value = c.server; dlUi.q('#dlToken').value = c.token; });
    }

    function dlOpenDialog() {
        if (!dlEligible()) { dlEnv.notice('這個網站的規則不支援下載'); return; }
        if (dlUi) { dlUi.q('#p').hidden = false; dlRender(); return; }
        var host = document.createElement('div');
        host.id = 'Autopage_dl';
        host.style.cssText = 'all:initial;position:fixed!important;z-index:2147483000!important;left:0;top:0';
        document.documentElement.appendChild(host);
        var sh = host.attachShadow({ mode: 'open' });
        sh.innerHTML = '<style>' +
            '#p{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(360px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;box-sizing:border-box;' +
                'padding:14px 16px;border-radius:14px;background:rgba(20,20,20,.95);color:#fff;font:14px/1.5 system-ui,-apple-system,sans-serif;box-shadow:0 4px 20px rgba(0,0,0,.4);-webkit-tap-highlight-color:transparent}' +
            'h3{margin:0 0 10px;font-size:16px;display:flex;justify-content:space-between;align-items:center}' +
            'label{display:block;color:#bbb;font-size:12px;margin:8px 0 2px}' +
            'input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:8px;border-radius:8px;border:1px solid #555;background:#2a2a2a;color:#fff}' +
            'button{font:inherit;color:#fff;background:#3a3a3a;border:0;border-radius:8px;min-height:38px;padding:0 12px;cursor:pointer;touch-action:manipulation}' +
            'button:disabled{opacity:.4;cursor:default}button.pri{background:#c46a1b}' +
            '.row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.row button{flex:1}' +
            '#dlStatus{margin-top:10px;min-height:1.5em;color:#ddd;word-break:break-all}' +
            '.hint{color:#999;font-size:12px;margin-top:8px}#x{background:none;min-height:0;padding:0 4px;font-size:20px}' +
            '#dlCfg{display:none;border-top:1px solid #444;margin-top:12px;padding-top:4px}' +
            '[hidden]{display:none!important}' +
            '#mini{position:fixed;right:calc(12px + env(safe-area-inset-right,0px));bottom:calc(12px + env(safe-area-inset-bottom,0px));' +
                'padding:6px 12px;border-radius:999px;background:rgba(20,20,20,.9);color:#fff;font:13px/1.4 system-ui,-apple-system,sans-serif;' +
                'cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.35);-webkit-tap-highlight-color:transparent;touch-action:manipulation}' +
            '</style>' +
            '<div id="mini" role="button" aria-label="下載進度，點一下打開面板" hidden></div>' +
            '<div id="p" role="dialog" aria-label="下載到閱讀器">' +
              '<h3><span>⬇ 下載到閱讀器</span><button id="x" aria-label="關閉">×</button></h3>' +
              '<label for="dlTitle">書名</label><input id="dlTitle">' +
              '<div class="row"><button id="dlHere" class="pri">從本章開始</button><button id="dlAll">整本</button></div>' +
              '<div class="row"><button id="dlResume">續抓新章節</button><button id="dlStop">停止</button></div>' +
              '<div id="dlStatus"></div>' +
              '<div class="hint">整本＝先從本章抓到最後（馬上能接著讀），再回頭從第一章補到本章之前。</div>' +
              '<div class="hint">下載在背景進行，可以關掉面板繼續閱讀，右下角會顯示進度。請讓這個分頁開著（iPhone 請留在前景，Safari 會暫停背景分頁）。已存過的章節會自動跳過。</div>' +
              '<div class="row"><button id="dlRead">📚 開啟書架</button><button id="dlSet">設定</button></div>' +
              '<div id="dlCfg">' +
                '<label for="dlServer">閱讀器網址（Cloudflare Worker）</label><input id="dlServer" placeholder="https://myautopager-reader.xxx.workers.dev" autocomplete="off" autocapitalize="off">' +
                '<label for="dlToken">TOKEN</label><input id="dlToken" type="password" autocomplete="off">' +
                '<div class="row"><button id="dlSave" class="pri">儲存並測試</button></div>' +
              '</div>' +
            '</div>';
        dlUi = { host: host, q: function(s) { return sh.querySelector(s); } };
        dlUi.q('#dlTitle').value = dlGuessTitle(document);
        // 點擊與觸控都攔在面板內，不讓它們落到雙擊自動捲動與正文點擊守衛
        ['click', 'touchstart', 'touchend', 'dblclick'].forEach(function(n) { host.addEventListener(n, function(e) { e.stopPropagation(); }); });
        // 有些站（如 uuread）的廣告腳本在 window 捕獲階段吞掉所有 click／touchend，面板按鈕收不到；
        // 按鈕改由 pointerup 觸發（按下與放開在同一顆才算），click 只在 pointerup 沒觸發時才處理（鍵盤 Enter／空白鍵）
        var tapBtn = null, tapAt = 0;
        function dlTapTarget(e) { var t = e.target; return t && t.closest ? t.closest('button, [role="button"]') : null; }
        sh.addEventListener('pointerdown', function(e) { tapBtn = dlTapTarget(e); }, true);
        sh.addEventListener('pointercancel', function() { tapBtn = null; }, true);
        sh.addEventListener('pointerup', function(e) {
            var b = dlTapTarget(e);
            if (!b || b !== tapBtn || b.disabled || !b.onclick) return;
            tapBtn = null; tapAt = Date.now();
            b.onclick.call(b, e);
        }, true);
        sh.addEventListener('click', function(e) { if (Date.now() - tapAt < 800) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
        dlUi.q('#x').onclick = function() { dlUi.q('#p').hidden = true; dlRender(); };
        dlUi.q('#mini').onclick = function() { dlUi.q('#p').hidden = false; dlRender(); };
        dlUi.q('#dlHere').onclick = function() { dlStart('here'); };
        dlUi.q('#dlAll').onclick = function() { dlStart('all'); };
        dlUi.q('#dlResume').onclick = function() { dlStart('resume'); };
        dlUi.q('#dlStop').onclick = function() { if (dlJob) { dlJob.stop = true; dlStatus('停止中（目前這頁抓完就停）…'); } };
        dlUi.q('#dlRead').onclick = function() { dlOpenReader(dlLastBookId); };
        dlUi.q('#dlSet').onclick = function() { dlShowSettings(dlUi.q('#dlCfg').style.display !== 'block'); };
        dlUi.q('#dlSave').onclick = async function() {
            var server = dlUi.q('#dlServer').value.trim().replace(/\/+$/, ''), token = dlUi.q('#dlToken').value.trim();
            if (!/^https:\/\/[^\/]+/.test(server)) { dlStatus('閱讀器網址要以 https:// 開頭'); return; }
            await dlEnv.set(DL_KEY_SERVER, server);
            await dlEnv.set(DL_KEY_TOKEN, token);
            dlStatus('測試連線…');
            try { await dlApi({ server: server, token: token }, 'GET', '/ping'); dlStatus('連線成功 ✓'); dlShowSettings(false); }
            catch (e) { dlStatus('連線失敗：' + (e.message || e)); }
        };
        dlRender();
        // 這頁所屬的書若已存過，帶出已存章數與書名
        dlLoadCfg().then(function(cfg) {
            if (!cfg.server || !cfg.token) { dlShowSettings(true); dlStatus('第一次使用：填入閱讀器網址與 TOKEN'); return; }
            var id = dlBookId(dlFindToc(document, location.href), location.href);
            return dlApi(cfg, 'GET', '/books/' + encodeURIComponent(id)).then(function(d) {
                dlLastBookId = id;
                dlUi.canResume = d.chapters.length > 0;
                // 舊版曾把章名存成書名：存的書名像章名、這頁又猜得到別的書名時，改帶猜到的，下次下載就會寫回書架
                var guess = dlGuessTitle(document), fixTitle = dlLooksLikeChapter(d.book.title) && guess && !dlLooksLikeChapter(guess);
                dlUi.q('#dlTitle').value = fixTitle ? guess : d.book.title;
                dlStatus('已存 ' + d.chapters.length + ' 章' + (d.book.next_url ? '，可續抓新章節' : '') + '。' +
                    (fixTitle ? '書名已更正，下次下載時更新到書架。' : ''));
                dlRender();
            }).catch(function(e) {
                if (e.status === 404) { dlUi.canResume = false; dlStatus('這本書還沒下載過，請按「從本章開始」或「整本」。'); dlRender(); }
                else dlStatus('連不到閱讀器：' + (e.message || e));
            });
        });
    }
    // ---- 配對：在自己的雲端閱讀器網頁上，自動把網址與 TOKEN 存進下載設定 ----
    // 腳本在閱讀器網頁上一開頭就 return（不翻頁、不攔彈窗），後面的 var 常數與 dlEnv 都還沒賦值，
    // 所以這個函式自給自足：設定的 key 寫死，存取方式由呼叫端傳入（桌面同步、iPhone 非同步）。
    // 閱讀器用配對 QR code 或 TOKEN 登入後會存在 localStorage 的 apr_token；
    // 已經連到別的書架時先問過才覆蓋，免得任何長得像閱讀器的網頁都能把下載導走
    function dlPairFromReader(get, set) {
        var tries = 0, timer = 0;
        var check = function() {
            if (!document.querySelector('meta[name="myautopager-reader"]')) { clearInterval(timer); return; }
            var token = '';
            try { token = JSON.parse(localStorage.getItem('apr_token') || '""'); } catch (e) {}
            if (++tries > 100) clearInterval(timer);   // 開著頁面約 5 分鐘內登入都算數
            if (!token || typeof token !== 'string') return;
            clearInterval(timer);
            var server = location.origin;
            Promise.all([get('apdl_server', ''), get('apdl_token', '')]).then(function(v) {
                if (v[0] === server && v[1] === token) return;
                if (v[0] && v[0] !== server &&
                    !confirm('MyAutoPager：要把下載改存到這個書架嗎？\n\n目前：' + v[0] + '\n改成：' + server)) return;
                return Promise.all([set('apdl_server', server), set('apdl_token', token)]).then(function() {
                    var n = document.createElement('div');
                    n.textContent = 'MyAutoPager：這台裝置的下載設定已連到這個書架';
                    n.style.cssText = 'position:fixed;z-index:2147483000;left:50%;top:calc(12px + env(safe-area-inset-top,0px));transform:translateX(-50%);' +
                        'max-width:calc(100vw - 32px);padding:10px 14px;border-radius:12px;background:rgba(20,20,20,.92);color:#fff;font:14px/1.5 system-ui,sans-serif';
                    document.documentElement.appendChild(n);
                    setTimeout(function() { n.remove(); }, 5000);
                });
            }).catch(function() {});
        };
        var go = function() { timer = setInterval(check, 3000); check(); };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { setTimeout(go, 300); });
        else setTimeout(go, 300);
    }
    // ==== dl-shared-end ====

    // ========== 初始化 ==========

    function initSite() {
        // 旗標來自規則物件本身，避免與 host 偵測雙源漂移；SPA 導航重進時依新 curSite 重設
        popupBlockEnabled = !!(curSite && curSite.popupBlock);
        if (popupBlockEnabled) {
            installClickGuard();
            if (curSite && curSite.pager && curSite.pager.pageE) {
                // 帶上規則的 cleanOpts，原始頁與插入頁的清理行為才一致
                // （否則 keepImg/keepText 站點的第一頁會被通用規則誤清）
                try { cleanContent(getAll(curSite.pager.pageE), curSite.cleanOpts); } catch (e) {}
            }
        }
        // 閱讀樣式：先讀設定再套用。每次初始化都重做，SPA 導航後換到非小說站時會清掉殘留樣式與 Aa 面板
        loadReadingCfg();
        applyReadingStyle();
        if (readingStyleEligible()) { createReadingPanel(); installReadingResize(); } else removeReadingPanel();
        // 自動捲頁只需初始化一次（SPA 導航會重進 initSite，不可重複掛監聽）；
        // 必須早於 registerMenuCommand()，否則菜單標籤會顯示預設值而非已存速度
        if (!asInstalled) {
            asSpeed = asClampSpeed(GM_getValue('menu_autoScrollSpeed', 40));
            asInstallInterrupt();
            asInstallPageTap();
            asInstalled = true;
        }
        registerMenuCommand();
        if (GM_getValue('menu_page_number')) { pageNumber('add'); } else { pageNumber('set'); }
        // SPA 導航會重建按鈕，捲動還在進行時要把指示燈補回去
        asIndicate();
        if (curSite.blank !== undefined) setTimeout(forceTarget, 1000);
        if (curSite.style) insStyle(curSite.style);
        pageLoading();
    }

    matchRule();
    initSite();

    // SPA/PJAX 支援
    if (urlC) {
        nowLocation = location.href;
        if (window.onurlchange === undefined) addUrlChangeEvent();

        window.addEventListener('urlchange', function() {
            lp = location.pathname;
            if (curSite.history !== false && window.top.document.Autopage_nowUrl === location.href) {
                nowLocation = location.href; return;
            }
            if (nowLocation === location.href) return;

            nowLocation = location.href;
            curSite = {SiteTypeID: 0};
            pageNum.now = 1;

            setDBSite();
            mergeRules();
            matchRule();
            initSite();
        });
    }

})();
