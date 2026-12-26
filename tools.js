"use strict";

/*
 * 工具清單，全部攻略站共用的唯一來源。
 * - 本站（app.js）用它產生首頁、側邊欄與活動連結。
 * - 其他 13 站在頁尾放 <script src="/coin-schedule/tools.js" data-tool="本站 id" defer></script>，
 *   就會在那個位置顯示 related 列出的相關工具。名稱取自本站的 i18n.json。
 *
 * match：時刻表活動（中文原文）對應到該工具的規則。
 * days：該星期的活動要開啟工具的哪一頁。
 * related：該站頁尾要顯示的工具 id（2～3 個）。
 *
 * 其他站的玩家可能用舊版瀏覽器，這個檔案請維持 ES2015 以前就有的寫法。
 */
var TOOLS = [
    { id: "reward", group: "daily", label: "toolReward", icon: "gift", path: "coin_fetch/", related: ["village", "energy", "basic"] },
    { id: "village", group: "daily", label: "toolVillageCost", icon: "coins", path: "cm_village_cost/", match: /建村|完村/, linkLabel: "linkCost", related: ["reward", "viking", "basic"] },
    { id: "energy", group: "daily", label: "toolEnergyGroup", icon: "swap", path: "energy-group-helper/", related: ["magicland", "cosmic", "explorers"] },
    { id: "viking", group: "events", label: "toolViking", icon: "swords", path: "cm-viking/", match: /維京/, days: { "/3": "#tribal", "/7": "#sunday" }, related: ["village", "reward", "boss"] },
    { id: "magicland", group: "events", label: "toolMagicLand", icon: "castle", path: "cm-magicland/", match: /魔法王國/, related: ["energy", "explorers", "cosmic"] },
    { id: "explorers", group: "events", label: "toolLostExplorers", icon: "compass", path: "cm-lost-explorers/", match: /失落探險/, related: ["energy", "magicland", "cosmic"] },
    { id: "cosmic", group: "events", label: "toolCosmicVoyage", icon: "rocket", path: "cosmic-voyage/", match: /宇宙之旅/, related: ["energy", "magicland", "explorers"] },
    { id: "order", group: "events", label: "toolOrder", icon: "package", path: "cm-order/", match: /訂單快遞/, related: ["merge", "energy", "farm"] },
    { id: "merge", group: "events", label: "toolMerge", icon: "grid", path: "cm-merge/", match: /合併島嶼|盆栽基地|遊戲中心/, related: ["order", "energy", "farm"] },
    { id: "snow", group: "events", label: "toolSnow", icon: "snowflake", path: "snow-calc/", match: /雪崩派對|極速之星/, related: ["energy", "boss", "farm"] },
    { id: "farm", group: "events", label: "toolFarm", icon: "sprout", path: "farm-hatch-calculator/", match: /耕種|孵化/, related: ["energy", "merge", "order"] },
    { id: "boss", group: "events", label: "toolBoss", icon: "skull", path: "boss-battle-calculator/", match: /首領戰/, related: ["energy", "snow", "viking"] },
    { id: "basic", group: "beginner", label: "toolBasic", icon: "book", path: "cm_basic/", related: ["reward", "village", "energy"] }
];

(function () {
    var script = document.currentScript;
    var tool = script && TOOLS.filter(function (item) { return item.id === script.getAttribute("data-tool"); })[0];

    if (!tool || !window.fetch) return;

    // 每站底色不同，所以文字與框線都沿用該站頁尾的顏色。
    var style = document.createElement("style");
    style.textContent =
        ".related-tools{box-sizing:border-box;width:100%;margin:0 0 20px;color:inherit;text-align:center}" +
        ".related-tools strong{display:block;margin:0 0 8px;color:inherit;font-size:14px;font-weight:600;line-height:1.5}" +
        ".related-tools div{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}" +
        ".related-tools a{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:44px;max-width:100%;padding:8px 14px;" +
        "color:inherit;font-size:14px;font-weight:600;line-height:1.35;text-align:center;text-decoration:none;" +
        "background:transparent;border:1px solid currentColor;border-radius:10px}" +
        ".related-tools a:hover{color:inherit;text-decoration:underline}" +
        ".related-tools a:focus-visible{outline:3px solid currentColor;outline-offset:2px}";
    document.head.appendChild(style);

    var nav = document.createElement("nav");
    var strings = null;

    nav.className = "related-tools";

    function render() {
        var lang = (document.documentElement.lang || "").split("-")[0].toLowerCase();
        var code = { zh: "zh-Hant", pt: "pt-BR" }[lang] || lang;
        var words = strings[code] || strings["zh-Hant"];
        var title = document.createElement("strong");
        var links = document.createElement("div");

        title.textContent = words.relatedTools;
        nav.setAttribute("aria-label", words.relatedTools);

        tool.related.forEach(function (id) {
            var target = TOOLS.filter(function (item) { return item.id === id; })[0];
            var link = document.createElement("a");

            link.href = new URL("../" + target.path, script.src).href;
            link.textContent = words[target.label];
            links.appendChild(link);
        });

        nav.textContent = "";
        nav.appendChild(title);
        nav.appendChild(links);
    }

    // 載入失敗就不顯示，不影響該站本身。
    fetch(new URL("i18n.json", script.src).href)
        .then(function (response) { return response.json(); })
        .then(function (data) {
            strings = data;
            render();
            script.parentNode.insertBefore(nav, script);
            new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
        })
        .catch(function () {});
})();
