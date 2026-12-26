"use strict";

let DATA = [];
let currentSelected = null;
let dataLoaded = false;
let loadedData = ""; // data.json as loaded, to notice a newer one
let selectedCommand = "";
let currentLang = "zh-Hant"; // set by loadSettings()
let CURRENT_EVENTS = [];
let I18N = {};
let SCHEDULE_DICTIONARIES = {};

// The language is shared by every Coin Master site on der46.github.io through this key.
// Stored values: zh-Hant, en, vi, ja, ko, th, id, es, pt.
const LANG_KEY = "coin999_lang";

function toSupportedLang(value) {
    const code = String(value || "");

    if (/^zh/i.test(code)) return "zh-Hant";
    if (/^pt/i.test(code)) return "pt-BR";

    return hasOwn(I18N, code) ? code : "";
}

const readSharedLang = () => toSupportedLang(readPref(LANG_KEY, ""));

const t = key => {
    const currentPack = I18N[currentLang] || {};
    const fallbackPack = I18N["zh-Hant"] || {};

    return currentPack[key] || fallbackPack[key] || key;
};

const $ = id => document.getElementById(id);

const detailSection = $("dailyScheduleSection");
const detailEmpty = $("detailEmpty");
const detailBox = $("detailBox");
const detailCommand = $("detailCommand");
const todayBadge = $("todayBadge");
const detailTitle = $("detailTitle");
const scheduleView = $("scheduleView");
const detailDescription = $("detailDescription");
const rawToggleBtn = $("rawToggleBtn");
const toast = $("toast");
const copyrightYear = $("copyrightYear");
const languageSelect = $("languageSelect");

const weekdayButtons = $("weekdayButtons");
const weekdaySubtitle = $("weekdaySubtitle");

const mobileMenuBtn = $("mobileMenuBtn");
const desktopToolBtn = $("desktopToolBtn");
const installAppBtn = $("installAppBtn");
const mobileSidebar = $("mobileSidebar");
const mobileSidebarClose = $("mobileSidebarClose");

const pad2 = number => {
    const value = String(number);
    return value.length >= 2 ? value : `0${value}`;
};

const SOURCE_TIMEZONE_OFFSET_MINUTES = 8 * 60;

const WEEKDAY_COMMANDS = ["/1", "/2", "/3", "/4", "/5", "/6", "/7"];
const WEEKDAY_I18N_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const JS_WEEKDAY_I18N_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const TIMEZONE_PREF_KEY = "coin999_timezone";
const zoneFormatters = new Map();

// Cached formatter for an IANA zone, or null when this browser doesn't know it.
function getZoneFormatter(zone) {
    if (!zoneFormatters.has(zone)) {
        let formatter = null;

        try {
            formatter = new Intl.DateTimeFormat("en-US", {
                timeZone: zone,
                hourCycle: "h23",
                year: "numeric",
                month: "numeric",
                day: "numeric",
                hour: "numeric",
                minute: "numeric",
                second: "numeric"
            });
        } catch (error) {
            /* unknown zone */
        }

        zoneFormatters.set(zone, formatter);
    }

    return zoneFormatters.get(zone);
}

function getZoneOffsetMinutes(zone, atMs = Date.now()) {
    const formatter = zone ? getZoneFormatter(zone) : null;

    if (!formatter) return -new Date(atMs).getTimezoneOffset();

    const parts = {};

    formatter.formatToParts(new Date(atMs)).forEach(part => {
        parts[part.type] = Number(part.value);
    });

    const wallMs = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);

    return Math.round((wallMs - atMs) / 60000);
}

// The zone picked on the map; "" = follow the device.
let selectedTimezone = readPref(TIMEZONE_PREF_KEY, "");

if (selectedTimezone && !getZoneFormatter(selectedTimezone)) {
    selectedTimezone = "";
}

// Times are shown in the picked time zone (or the device's). The offset is looked
// up for a specific instant, so daylight saving time (summer/winter time) is applied
// correctly even for events after a DST switch later in the week.
function getCurrentTimezoneOffsetMinutes(atMs = Date.now()) {
    return getZoneOffsetMinutes(selectedTimezone, atMs);
}

function getDeviceTimezoneName() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (error) {
        return "";
    }
}

const getZoneCity = zone => (zone.includes("/") ? zone.split("/").pop().replace(/_/g, " ") : "");

function formatUtcOffset(offset) {
    const sign = offset >= 0 ? "+" : "-";
    const abs = Math.abs(offset);
    const hour = Math.floor(abs / 60);
    const minute = abs % 60;

    return `UTC${sign}${pad2(hour)}:${pad2(minute)}`;
}

function getTimezoneLabel() {
    const utcLabel = formatUtcOffset(getCurrentTimezoneOffsetMinutes());
    const city = getZoneCity(selectedTimezone || getDeviceTimezoneName());

    return city ? `${utcLabel} ${city}` : utcLabel;
}

// The real instant (UTC ms) of a weekly UTC+8 source time within the UTC+8
// week (Mon–Sun) that contains `referenceMs`.
function getSourceOccurrenceMs(time, sourceCommand, referenceMs = Date.now()) {
    const parts = String(time).split(":").map(Number);
    const offsetMs = SOURCE_TIMEZONE_OFFSET_MINUTES * 60000;
    const sourceNow = new Date(referenceMs + offsetMs);
    const sourceDayIndex = (sourceNow.getUTCDay() + 6) % 7;
    const sourceMidnightMs = Date.UTC(sourceNow.getUTCFullYear(), sourceNow.getUTCMonth(), sourceNow.getUTCDate()) - offsetMs;
    const weekStartMs = sourceMidnightMs - sourceDayIndex * 86400000;

    return weekStartMs + (commandToIndex(sourceCommand) * 1440 + parts[0] * 60 + parts[1]) * 60000;
}

function commandToIndex(command) {
    const index = WEEKDAY_COMMANDS.indexOf(command);
    return index >= 0 ? index : 0;
}

function indexToCommand(index) {
    const normalized = ((index % WEEKDAY_COMMANDS.length) + WEEKDAY_COMMANDS.length) % WEEKDAY_COMMANDS.length;
    return WEEKDAY_COMMANDS[normalized];
}

function convertSourceTimeToCurrentTimezone(time, sourceCommand) {
    const timeParts = String(time).split(":").map(Number);
    const hour = timeParts[0];
    const minute = timeParts[1];

    const sourceTotalMinutes = hour * 60 + minute;
    const occurrenceMs = getSourceOccurrenceMs(time, sourceCommand);
    const diff = getCurrentTimezoneOffsetMinutes(occurrenceMs) - SOURCE_TIMEZONE_OFFSET_MINUTES;

    let convertedTotalMinutes = sourceTotalMinutes + diff;
    let dayShift = 0;

    while (convertedTotalMinutes < 0) {
        convertedTotalMinutes += 1440;
        dayShift -= 1;
    }

    while (convertedTotalMinutes >= 1440) {
        convertedTotalMinutes -= 1440;
        dayShift += 1;
    }

    const convertedHour = Math.floor(convertedTotalMinutes / 60);
    const convertedMinute = convertedTotalMinutes % 60;

    const sourceIndex = commandToIndex(sourceCommand);
    const targetCommand = indexToCommand(sourceIndex + dayShift);

    return {
        time: `${pad2(convertedHour)}:${pad2(convertedMinute)}`,
        hour: convertedHour,
        minute: convertedMinute,
        dayShift,
        targetCommand
    };
}

// Wall-clock time of the current time zone, stored in the Date's UTC fields:
// read it with getUTC*() only.
function getNowInCurrentTimezone() {
    const nowMs = Date.now();
    return new Date(nowMs + getCurrentTimezoneOffsetMinutes(nowMs) * 60000);
}

function getDisplayDateInCurrentTimezone() {
    return getNowInCurrentTimezone();
}

function getWeekdayCommandInCurrentTimezone() {
    const date = getNowInCurrentTimezone();
    const day = date.getUTCDay();

    return day === 0 ? "/7" : `/${day}`;
}

const escapeHtml = text => String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const getDisplayDate = date => `${date.getUTCFullYear()}/${date.getUTCMonth() + 1}/${date.getUTCDate()}`;

const getWeekdayCommandByDate = () => getWeekdayCommandInCurrentTimezone();

const getWeekdayNameByDate = () => {
    const date = getNowInCurrentTimezone();
    return t(JS_WEEKDAY_I18N_KEYS[date.getUTCDay()]);
};

const getCommandLabel = command => {
    const index = commandToIndex(command);
    return t(WEEKDAY_I18N_KEYS[index]) || "";
};

const normalizeText = text => String(text)
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "")
    .replace(/^\/+/, "")
    .replace(/週/g, "周")
    .replace(/禮拜/g, "星期")
    .replace(/星期天/g, "星期日")
    .replace(/周天/g, "周日")
    .replace(/金鎚/g, "金槌")
    .replace(/金錘/g, "金槌")
    .replace(/攀爬/g, "攀登")
    .replace(/\/+/g, "");

const findItemByCommand = command => {
    return DATA.find(item => normalizeText(item.command) === normalizeText(command));
};

const normalizeTime = time => {
    const parts = String(time).split(":");
    const hour = parts[0];
    const minute = parts[1];

    return `${pad2(Number(hour))}:${pad2(Number(minute))}`;
};

const getUpdateText = text => {
    const match = String(text || "").match(/(\d{4}\/\d{1,2})/);

    if (!match) return "";

    return `${match[1]} ${t("updateLabel")}`;
};

const linkifyText = text => escapeHtml(text || "").replace(
    /(https?:\/\/[^\s<]+)/g,
    url => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`
);

function cleanupTranslatedScheduleText(text) {
    let result = String(text || "");

    if (currentLang === "zh-Hant") {
        return result;
    }

    result = result
        .replace(/，/g, ", ")
        .replace(/、/g, ", ")
        .replace(/（/g, " (")
        .replace(/）/g, ") ")
        .replace(/[ ]+/g, " ")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n[ \t]+/g, "\n")
        .replace(/ ?\n ?/g, "\n")
        .replace(/(\d{1,2}:\d{2})\s+/g, "$1 ")

        .replace(/([A-Za-zÀ-ỹ])(\d+%)/g, "$1 $2")
        .replace(/(\d+%)([A-Za-zÀ-ỹ])/g, "$1 $2")

        // Neighbouring dictionary words come out glued together ("azulTorneo").
        .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
        .replace(/([A-Za-zÀ-ỹ])và([A-Za-zÀ-ỹ])/g, "$1 và $2")
        .replace(/([A-Za-zÀ-ỹ])hoặc([A-Za-zÀ-ỹ])/g, "$1 hoặc $2")

        .replace(/Team\s*Hammer/g, "Team Hammer")
        .replace(/Đội\s*Búa/g, "Đội Búa")

        .replace(/Coin Craze\s*150%/g, "Coin Craze 150%")
        .replace(/Card Boost\s*50%/g, "Card Boost 50%")
        .replace(/Set Blast\s*30%/g, "Set Blast 30%")

        .replace(/Sự kiện xu\s*150%/g, "Sự kiện xu 150%")
        .replace(/Tăng thẻ\s*50%/g, "Tăng thẻ 50%")
        .replace(/Sao băng hoàn bộ\s*30%/g, "Sao băng hoàn bộ 30%")

        .replace(/Energy\s*or\s*Right-side Event\s*Reward/g, "Energy or Right-side Event Reward")
        .replace(/Energy\s*or\s*Right-side Event/g, "Energy or Right-side Event")
        .replace(/Năng lượng\s*or\s*Sự kiện bên phải\s*Phần thưởng/g, "Năng lượng hoặc phần thưởng sự kiện bên phải")
        .replace(/Năng lượng\s*or\s*Sự kiện bên phải/g, "Năng lượng hoặc sự kiện bên phải")

        .replace(/Paid\s+Rare/g, "Paid Rare")
        .replace(/Trả phí\s+Ít xuất hiện/g, "Trả phí Ít xuất hiện")

        .replace(/\(\s+/g, "(")
        .replace(/\s+\)/g, ")")
        .replace(/[ ]{2,}/g, " ")
        .trim();

    return result;
}

function translateScheduleText(text) {
    if (currentLang === "zh-Hant") return String(text || "");

    const dictionary = SCHEDULE_DICTIONARIES[currentLang];

    if (!dictionary || typeof dictionary !== "object") {
        return String(text || "");
    }

    // Space out the "or" between Chinese words here: once translated, it can't be told from "dorado".
    let result = String(text || "").replace(/([\u4e00-\u9fff])or(?=[\u4e00-\u9fff])/gi, "$1 or ");

    Object.keys(dictionary)
        .sort((a, b) => b.length - a.length)
        .forEach(from => {
            const to = dictionary[from];
            result = result.split(from).join(to);
        });

    return cleanupTranslatedScheduleText(result);
}

function getLocalizedValue(value) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const direct = value[currentLang];

        if (direct) {
            return currentLang === "zh-Hant"
                ? String(direct || "")
                : cleanupTranslatedScheduleText(direct);
        }

        const fallback = value["zh-Hant"] || value.en || value.vi || "";

        return currentLang === "zh-Hant"
            ? String(fallback || "")
            : translateScheduleText(fallback || "");
    }

    return translateScheduleText(value || "");
}

function getItemTitle(item) {
    return getLocalizedValue(item.title);
}

function getItemDescription(item) {
    return getLocalizedValue(item.description);
}

function applyI18n(options = {}) {
    const shouldRenderCurrentItem = hasOwn(options, "renderCurrentItem")
        ? options.renderCurrentItem
        : true;

    document.documentElement.lang = currentLang;
    document.title = t("pageTitle");

    document.querySelectorAll("[data-i18n]").forEach(element => {
        const key = element.dataset.i18n;
        element.textContent = t(key);
    });

    document.querySelectorAll("[data-i18n-aria-label]").forEach(element => {
        element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
    });

    if (languageSelect) {
        languageSelect.value = currentLang;
    }

    if (rawToggleBtn && !detailDescription.classList.contains("show")) {
        rawToggleBtn.textContent = t("showRaw");
    }

    renderTools();
    updateTimezoneButton();
    updateWeekdayButtons(selectedCommand || getWeekdayCommandByDate());

    if (shouldRenderCurrentItem && currentSelected) {
        selectItem(currentSelected, false);
    }
}

function loadJsonFile(url, fallbackValue) {
    return fetch(url, { cache: "no-store" })
        .then(response => {
            if (!response.ok) {
                throw new Error(`${url} HTTP ${response.status}`);
            }

            return response.json();
        })
        .catch(error => {
            console.error(`[JSON Load Failed] ${url}`, error);
            return fallbackValue;
        });
}

function loadSettings() {
    return Promise.all([
        loadJsonFile("i18n.json", {}),
        loadJsonFile("schedule-dictionaries.json", {}),
        loadJsonFile("current-events.json", [])
    ]).then(results => {
        const i18nData = results[0];
        const dictionaryData = results[1];

        I18N = i18nData && typeof i18nData === "object" ? i18nData : {};
        SCHEDULE_DICTIONARIES = dictionaryData && typeof dictionaryData === "object" ? dictionaryData : {};

        CURRENT_EVENTS = Array.isArray(results[2]) ? results[2] : [];
        currentLang = toSupportedLang(new URLSearchParams(window.location.search).get("lang")) || readSharedLang() || "zh-Hant";
    });
}

function loadData() {
    detailEmpty.innerHTML = `
        <div class="loading-box">
            ${escapeHtml(t("loadingData"))}<br />
            ${escapeHtml(t("readingData"))} <strong>data.json</strong>
        </div>
    `;

    return loadJsonFile("data.json", null)
        .then(jsonData => {
            if (!jsonData) {
                throw new Error("data.json load failed");
            }

            if (!Array.isArray(jsonData)) {
                throw new Error(t("jsonFormatError"));
            }

            loadedData = JSON.stringify(jsonData);
            DATA = jsonData.map(item => ({
                command: item.command || "",
                title: item.title || "",
                type: item.type || "schedule",
                description: item.description || ""
            }));

            dataLoaded = true;
            selectTodayForCurrentLanguageTimezone(false);
        })
        .catch(error => {
            dataLoaded = false;
            DATA = [];

            detailEmpty.style.display = "block";
            detailBox.classList.remove("show");

            detailEmpty.innerHTML = `
                <div class="error-box">
                    <strong>${escapeHtml(t("dataLoadFailed"))}</strong><br />
                    ${escapeHtml(t("dataLoadHint"))}<br />
                    <span>${escapeHtml(error.message)}</span>
                </div>
            `;
        });
}

function updateWeekdayButtons(command) {
    selectedCommand = command;

    const todayCommand = getWeekdayCommandByDate();

    document.querySelectorAll(".weekday-btn").forEach(button => {
        const isActive = button.dataset.command === command;
        const isToday = button.dataset.command === todayCommand;

        button.classList.toggle("active", isActive);
        button.classList.toggle("today", isToday);
    });

    if (weekdaySubtitle && command) {
        const label = getCommandLabel(command);
        const todayLabel = getCommandLabel(todayCommand);
        const timezoneLabel = getTimezoneLabel();

        weekdaySubtitle.textContent = label === todayLabel
            ? `${t("currentlyShowing")}：${label}${t("activity")}（${t("today")}｜${timezoneLabel}）`
            : `${t("currentlyShowing")}：${label}${t("activity")}｜${t("todayIs")}${todayLabel}｜${timezoneLabel}`;
    }
}

function selectWeekdayCommand(command, options = {}) {
    if (!dataLoaded) {
        showToast(t("dataNotLoaded"));
        return;
    }

    const item = findItemByCommand(command);

    if (!item) {
        showToast(`${t("notFound")} ${command}`);
        return;
    }

    const scrollToDetail = hasOwn(options, "scrollToDetail")
        ? options.scrollToDetail
        : false;

    updateWeekdayButtons(command);
    selectItem(item, scrollToDetail);

    if (options.toastMessage) {
        showToast(options.toastMessage);
    }
}

function selectTodayForCurrentLanguageTimezone(showToastMessage = false) {
    const timezoneTodayCommand = getWeekdayCommandByDate();

    if (!dataLoaded) {
        updateWeekdayButtons(timezoneTodayCommand);
        return;
    }

    selectWeekdayCommand(timezoneTodayCommand, {
        scrollToDetail: false,
        toastMessage: showToastMessage
            ? `${t("switchedTo")}：${getCommandLabel(timezoneTodayCommand)}${t("activity")}｜${getTimezoneLabel()}`
            : ""
    });
}

const WEEK_MINUTES = 7 * 1440;
const DURATION_GROUP_RE = /^(.*?)\s*(\d+(?:\.\d+)?)\s*(mins?|分鐘|分|hrs?|h|小時)\s*$/i;
const PAREN_GROUP_RE = /[（(]([^（）()]*)[）)]/g;

const tf = (key, vars = {}) => t(key).replace(/\{(\w+)\}/g, (_, name) => (hasOwn(vars, name) ? vars[name] : ""));

const mod = (value, base) => ((value % base) + base) % base;

const minutesToClock = minutes => {
    const value = mod(Math.round(minutes), 1440);
    return `${pad2(Math.floor(value / 60))}:${pad2(value % 60)}`;
};

function formatDuration(minutes) {
    const total = Math.max(0, Math.round(minutes));
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    const parts = [];

    if (hours) parts.push(tf("fmtHour", { n: hours }));
    if (mins || !hours) parts.push(tf("fmtMin", { n: mins }));

    return parts.join(" ");
}

// Splits "金槌🔨（1H）（備註）" into name / notes / duration minutes.
// A parenthesised group ending in a number + unit (H / Min / 小時 / 分) is the duration;
// any text in front of the number (e.g. 登入後) is kept as a note.
function parseEventText(text) {
    const value = String(text || "").trim();
    const notes = [];
    let durationMinutes = 0;
    let match;

    PAREN_GROUP_RE.lastIndex = 0;

    while ((match = PAREN_GROUP_RE.exec(value)) !== null) {
        const inside = match[1].trim();
        const duration = !durationMinutes && inside.match(DURATION_GROUP_RE);

        if (duration && duration[1].length <= 40) {
            const amount = Number(duration[2]);
            const isHour = /^(h|hrs?|小時)$/i.test(duration[3]);

            durationMinutes = Math.round(isHour ? amount * 60 : amount);

            if (duration[1].trim()) {
                notes.unshift(duration[1].trim());
            }
        } else if (inside) {
            notes.push(inside);
        }
    }

    const name = value
        .replace(PAREN_GROUP_RE, " ")
        .replace(/[（）()]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    return {
        name: name || value,
        notes,
        durationMinutes
    };
}

const getEventCategory = text => {
    const value = String(text || "");

    if (
        /建村|完村|村落爆增|村落|Village Build|Village Completion|Village Boom|Xây làng|hoàn thành làng|Bùng nổ làng|Làng/i.test(value) ||
        /村建設|村完成報酬|村ブーム|村/i.test(value) ||
        /마을 건설|마을 완료 보상|마을 붐|마을/i.test(value) ||
        /สร้างหมู่บ้าน|รางวัลสร้างหมู่บ้าน|Village Boom|หมู่บ้าน/i.test(value) ||
        /Bangun Desa|Hadiah Selesai Desa|Desa/i.test(value) ||
        /Construcción de aldea|Recompensa por completar aldea|Auge de aldea|Aldea/i.test(value) ||
        /Construção da vila|Recompensa por concluir a vila|Boom da vila|Vila/i.test(value)
    ) {
        return "village";
    }

    if (
        /金槌|金鎚|金錘|團隊金|槌|鎚|錘|🔨|Hammer|Team Hammer|Búa|Đội Búa/i.test(value) ||
        /ハンマー|ゴールデンハンマー/i.test(value) ||
        /해머|골든 해머/i.test(value) ||
        /ค้อน|ค้อนทอง/i.test(value) ||
        /Palu|Palu Emas/i.test(value) ||
        /Martillo|Martillo dorado/i.test(value) ||
        /Martelo|Martelo dourado/i.test(value)
    ) {
        return "hammer";
    }

    if (
        /卡牌|金卡|藍卡|完冊|流星|Card Boost|Gold Card|Blue Card|Set Blast|Cards|Thẻ|Tăng thẻ|Sao băng|thẻ vàng|thẻ xanh/i.test(value) ||
        /カード|ゴールドカード|ブルーカード|セットブラスト|カードブースト/i.test(value) ||
        /카드|골드 카드|블루 카드|세트 블라스트|카드 부스트/i.test(value) ||
        /การ์ด|การ์ดทอง|การ์ดฟ้า|Set Blast|Card Boost/i.test(value) ||
        /Kartu|Kartu Emas|Kartu Biru|Set Blast|Card Boost/i.test(value) ||
        /Cartas|Carta dorada|Carta azul|Aumento de cartas|Set Blast/i.test(value) ||
        /Carta dourada|Carta azul|Aumento de cartas|Set Blast/i.test(value)
    ) {
        return "card";
    }

    if (
        /金幣狂歡|金幣|Coin Craze|Coins|Sự kiện xu|Xu|150%/i.test(value) ||
        /コインクレイズ|コイン/i.test(value) ||
        /코인 크레이즈|코인/i.test(value) ||
        /เหรียญ|Coin Craze/i.test(value) ||
        /Koin|Coin Craze/i.test(value) ||
        /Fiebre de monedas|Monedas/i.test(value) ||
        /Festa de moedas|Moedas/i.test(value)
    ) {
        return "coin";
    }

    if (
        /鬼牌|競賽|競技|任務|維京|攀登|攀爬|保險箱|雷幣|財寶|寶藏|荒野|銀河|三霸|小徑|代幣|衝刺|首領|寵物|賽季|通行證|獎賞|探索|活動|更新/i.test(value) ||
        /Event|Mission|Competition|Joker|Viking|Galaxy|Treasure|Reward Road|Build Rush|Rush|Token|Pass|Arena|Adventure|Bonus/i.test(value) ||
        /Sự kiện|Nhiệm vụ|Bộ ba|Kho báu|Con đường|Cơn sốt|Viking|Joker/i.test(value) ||
        /イベント|ジョーカー|競争|トーナメント|ミッション|バイキング|宝|荒野|ギャラクシー|トリオ|パス|報酬|ラッシュ|アリーナ|ボーナス/i.test(value) ||
        /이벤트|조커|경쟁|토너먼트|미션|바이킹|보물|황야|갤럭시|트리오|패스|보상|러시|아레나|보너스/i.test(value) ||
        /กิจกรรม|การแข่งขัน|ทัวร์นาเมนต์|ภารกิจ|สมบัติ|ป่า|เส้นทาง|รางวัล|โบนัส|Viking|Joker|Galaxy|Token|Pass/i.test(value) ||
        /Event|Kompetisi|Turnamen|Misi|Harta|Liar|Jalur|Hadiah|Bonus|Viking|Joker|Galaxy|Token|Pass/i.test(value) ||
        /Evento|Competencia|Torneo|Misión|Tesoro|Salvaje|Camino|Recompensa|Bono|Vikingo|Joker|Token|Pase/i.test(value) ||
        /Competição|Torneio|Missão|Tesouro|Selvagem|Caminho|Recompensa|Bônus|Viking|Joker|Token|Passe/i.test(value)
    ) {
        return "mission";
    }

    return "default";
};

const CATEGORY_ORDER = ["village", "coin", "hammer", "card", "mission", "default"];

const getCategoryLabel = category => ({
    village: t("categoryVillage"),
    coin: t("categoryCoin"),
    hammer: t("categoryHammer"),
    card: t("categoryCard"),
    mission: t("categoryMission"),
    default: t("categoryDefault")
}[category] || t("categoryDefault"));

const splitLines = text => String(text || "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);

function parseScheduleDescriptionForSourceItem(item) {
    const lines = splitLines(getItemDescription(item));
    const sourceLines = splitLines(item.description && item.description["zh-Hant"] || item.description);

    const headerLines = [];
    const events = [];

    lines.forEach((line, index) => {
        const match = line.match(/^(\d{1,2}:\d{2})\s+(.+)$/);

        if (!match) {
            headerLines.push(line);
            return;
        }

        const sourceTime = normalizeTime(match[1]);
        const text = match[2].trim();
        const info = parseEventText(text);
        const converted = convertSourceTimeToCurrentTimezone(sourceTime, item.command);
        const startMinute = converted.hour * 60 + converted.minute;
        const dayIndex = commandToIndex(converted.targetCommand);

        events.push({
            id: `${item.command}-${index}`,
            sourceCommand: item.command,
            sourceTime,
            time: converted.time,
            hour: converted.hour,
            minute: converted.minute,
            startMinute,
            weekStart: dayIndex * 1440 + startMinute,
            targetCommand: converted.targetCommand,
            dayShift: converted.dayShift,
            name: info.name,
            notes: info.notes,
            durationMinutes: info.durationMinutes,
            isDivider: /^[—–-]{2,}/.test(text),
            original: text,
            sourceText: sourceLines[index] || text,
            category: getEventCategory(text)
        });
    });

    return {
        header: headerLines.join(" "),
        events
    };
}

const compareEvents = (a, b) => {
    if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
    if (a.isDivider !== b.isDivider) return a.isDivider ? -1 : 1;
    return String(a.name).localeCompare(String(b.name));
};

function getAllEvents() {
    const all = [];

    DATA.forEach(item => {
        parseScheduleDescriptionForSourceItem(item).events.forEach(event => all.push(event));
    });

    return all;
}

function getEventsForDisplayCommand(displayCommand, allEvents = getAllEvents()) {
    return allEvents
        .filter(event => event.targetCommand === displayCommand)
        .sort(compareEvents);
}

// Events from the previous day whose duration runs past midnight into this day.
function getCarryOverEvents(displayCommand, allEvents) {
    const previousCommand = indexToCommand(commandToIndex(displayCommand) - 1);

    return allEvents
        .filter(event =>
            event.targetCommand === previousCommand &&
            !event.isDivider &&
            event.durationMinutes > 0 &&
            event.startMinute + event.durationMinutes > 1440
        )
        .sort(compareEvents);
}

function getNowWeekMinute() {
    const now = getNowInCurrentTimezone();
    const dayIndex = (now.getUTCDay() + 6) % 7;

    return dayIndex * 1440 + now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60;
}

// Live = now falls inside [start, start + duration), across the weekly cycle.
function getLiveInfo(event, nowWeekMinute) {
    if (!event.durationMinutes || event.isDivider) return null;

    const elapsed = mod(nowWeekMinute - event.weekStart, WEEK_MINUTES);

    if (elapsed >= event.durationMinutes) return null;

    return {
        elapsed,
        remaining: event.durationMinutes - elapsed,
        progress: elapsed / event.durationMinutes
    };
}

function getEventStatus(event, nowWeekMinute) {
    const live = getLiveInfo(event, nowWeekMinute);

    if (live) return { kind: "live", ...live };

    const startsIn = mod(event.weekStart - nowWeekMinute, WEEK_MINUTES);
    const sinceStart = WEEK_MINUTES - startsIn;

    if (sinceStart > 0 && sinceStart < 1440) {
        return event.durationMinutes ? { kind: "ended" } : { kind: "started", sinceStart };
    }

    return { kind: "upcoming", startsIn };
}

function readPref(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value;
    } catch (error) {
        return fallback;
    }
}

function writePref(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch (error) {
        /* storage unavailable: keep the in-memory value only */
    }
}

let activeFilter = readPref("coin999_filter", "all");
let showEnded = false; // 已結束的活動預設收合

function renderNotes(event) {
    const notes = event.notes.slice();

    if (event.dayShift !== 0) {
        notes.push(`${t("sourceTime")}：${getCommandLabel(event.sourceCommand)} ${event.sourceTime} UTC+08:00`);
    }

    if (!notes.length) return "";

    return `<div class="ev-notes">${notes.map(note => `<span class="ev-note">${escapeHtml(note)}</span>`).join("")}</div>`;
}

// A 24h mini track showing where in the day the event runs.
function renderTrack(event, live, offsetMinutes = 0) {
    if (!event.durationMinutes) return "";

    const start = event.startMinute - offsetMinutes;
    const end = start + event.durationMinutes;
    const left = Math.max(0, start) / 1440 * 100;
    const right = Math.min(1440, end) / 1440 * 100;

    const nowMarker = live
        ? `<i class="ev-track-now" style="left:${((start + live.elapsed) / 1440 * 100).toFixed(2)}%"></i>`
        : "";

    return `
        <div class="ev-track" aria-hidden="true">
            <span class="ev-track-bar" style="left:${left.toFixed(2)}%;width:${Math.max(right - left, 0.6).toFixed(2)}%"></span>
            ${nowMarker}
        </div>
    `;
}

function renderStatus(status) {
    if (!status) return "";

    if (status.kind === "live") {
        return `<span class="ev-status is-live"><i class="live-dot"></i>${escapeHtml(tf("liveCountdown", { t: formatDuration(Math.ceil(status.remaining)) }))}</span>`;
    }

    if (status.kind === "ended") {
        return `<span class="ev-status is-ended">${escapeHtml(t("endedLabel"))}</span>`;
    }

    if (status.kind === "started") {
        return `<span class="ev-status is-started">${escapeHtml(t("startedLabel"))}</span>`;
    }

    if (status.kind === "upcoming" && status.startsIn <= 180) {
        return `<span class="ev-status is-soon">${escapeHtml(tf("startsIn", { t: formatDuration(Math.ceil(status.startsIn)) }))}</span>`;
    }

    return "";
}

function renderEventItem(event, options = {}) {
    if (event.isDivider) {
        return `<li class="ev-divider"><span>${escapeHtml(event.time)}</span>${escapeHtml(event.name.replace(/^[—–-]+|[—–-]+$/g, "").trim())}</li>`;
    }

    const status = options.status || null;
    const live = status && status.kind === "live" ? status : null;
    const offset = options.carryOver ? 1440 : 0;
    const end = event.startMinute + event.durationMinutes;
    const crossesDay = end > 1440;

    const endHtml = event.durationMinutes
        ? `<span class="ev-end">→ ${escapeHtml(minutesToClock(end))}${crossesDay && !options.carryOver ? `<small>${escapeHtml(t("nextDay"))}</small>` : ""}</span>`
        : "";

    const durationHtml = event.durationMinutes
        ? `<span class="ev-dur">${escapeHtml(formatDuration(event.durationMinutes))}</span>`
        : `<span class="ev-dur is-unknown">${escapeHtml(t("durationUnknown"))}</span>`;

    const classes = [
        "ev",
        `cat-${event.category}`,
        status ? `is-${status.kind}` : "",
        event.durationMinutes ? "" : "no-duration"
    ].filter(Boolean).join(" ");

    const startLabel = options.carryOver
        ? `<small>${escapeHtml(t("previousDayShort"))}</small>${escapeHtml(event.time)}`
        : escapeHtml(event.time);

    return `
        <li class="${classes}">
            <div class="ev-time">
                <span class="ev-start">${startLabel}</span>
                ${endHtml}
            </div>
            <div class="ev-body">
                <div class="ev-head">
                    <span class="event-badge ${escapeHtml(event.category)}">${escapeHtml(getCategoryLabel(event.category))}</span>
                    <span class="ev-name">${escapeHtml(event.name)}</span>
                </div>
                ${renderNotes(event)}
                ${renderTrack(event, live, offset)}
            </div>
            <div class="ev-side">
                ${durationHtml}
                ${renderStatus(status)}
                ${renderEventToolLink(event)}
            </div>
            <button type="button" class="ev-cal-btn" data-ev-id="${escapeHtml(event.id)}" aria-label="${escapeHtml(`${t("addToCalendar")}：${event.name}`)}" title="${escapeHtml(t("addToCalendar"))}"><svg class="icon" aria-hidden="true"><use href="#i-bell" /></svg></button>
        </li>
    `;
}

/* ---------- Add to calendar (.ics / Google Calendar) ---------- */

// Events without a stated duration get a 1-minute slot: no made-up duration,
// and iOS refuses .ics events whose start equals their end.
const CAL_EVENT_FALLBACK_MINUTES = 1;
const CAL_ICS_PATH = "./calendar.ics";

let calDialogEvent = null;

function isAppleMobileDevice() {
    const ua = window.navigator.userAgent;
    return /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && window.navigator.maxTouchPoints > 1);
}

function isInAppBrowser() {
    return /Line\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(window.navigator.userAgent);
}

// Next real start (UTC ms) of an event, from its original UTC+8 weekday/time.
function getNextEventStartMs(event) {
    const weekMs = WEEK_MINUTES * 60000;
    const nowMs = Date.now();

    let startMs = getSourceOccurrenceMs(event.sourceTime, event.sourceCommand, nowMs);

    while (startMs <= nowMs) startMs += weekMs;
    while (startMs - weekMs > nowMs) startMs -= weekMs;

    return startMs;
}

const toCalendarUtc = ms => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const escapeIcsText = text => String(text)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

// RFC 5545: lines longer than 75 octets are folded with CRLF + space.
function foldIcsLine(line) {
    const encoder = new TextEncoder();
    const chunks = [];
    let current = "";
    let bytes = 0;

    for (const char of line) {
        const size = encoder.encode(char).length;

        if (bytes + size > (chunks.length ? 74 : 75)) {
            chunks.push(current);
            current = "";
            bytes = 0;
        }

        current += char;
        bytes += size;
    }

    chunks.push(current);
    return chunks.join("\r\n ");
}

function hashText(text) {
    let hash = 0;

    for (const char of String(text)) {
        hash = (hash * 31 + char.codePointAt(0)) >>> 0;
    }

    return hash.toString(36);
}

function getCalendarDetails(event) {
    const parts = [];

    if (event.notes.length) parts.push(event.notes.join(" · "));
    parts.push(event.durationMinutes ? tf("lastsFor", { t: formatDuration(event.durationMinutes) }) : t("durationUnknown"));
    parts.push(`${t("sourceTime")}：${getCommandLabel(event.sourceCommand)} ${event.sourceTime} UTC+08:00`);
    parts.push(`${t("pageTitle")}：${window.location.origin}${window.location.pathname}`);

    return parts.join("\n");
}

function getCalendarRange(event) {
    const startMs = getNextEventStartMs(event);
    const minutes = event.durationMinutes || CAL_EVENT_FALLBACK_MINUTES;

    return { startMs, endMs: startMs + minutes * 60000 };
}

function buildIcs(event, repeatWeekly) {
    const range = getCalendarRange(event);
    const uid = `${event.sourceCommand.replace(/\W/g, "")}-${event.sourceTime.replace(":", "")}-${hashText(event.original)}@coin999-schedule`;

    const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Coin999//Schedule//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${toCalendarUtc(Date.now())}`,
        `DTSTART:${toCalendarUtc(range.startMs)}`,
        `DTEND:${toCalendarUtc(range.endMs)}`,
        repeatWeekly ? "RRULE:FREQ=WEEKLY" : "",
        `SUMMARY:${escapeIcsText(event.name)}`,
        `DESCRIPTION:${escapeIcsText(getCalendarDetails(event))}`,
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcsText(event.name)}`,
        "TRIGGER:PT0M",
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR"
    ].filter(Boolean);

    return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

function buildGoogleCalendarUrl(event, repeatWeekly) {
    const range = getCalendarRange(event);
    const params = new URLSearchParams({
        action: "TEMPLATE",
        text: event.name,
        dates: `${toCalendarUtc(range.startMs)}/${toCalendarUtc(range.endMs)}`,
        details: getCalendarDetails(event)
    });

    if (repeatWeekly) params.set("recur", "RRULE:FREQ=WEEKLY");

    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function toBase64Url(text) {
    let binary = "";

    new TextEncoder().encode(text).forEach(byte => {
        binary += String.fromCharCode(byte);
    });

    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deliverIcs(ics, filename) {
    // iOS opens the "Add to Calendar" sheet for a navigated text/calendar
    // response, so serve it from a same-origin URL via the service worker
    // (falls back to a data: URL before the worker controls the page).
    if (isAppleMobileDevice()) {
        const controlled = "serviceWorker" in navigator && navigator.serviceWorker.controller;

        window.location.href = controlled
            ? `${CAL_ICS_PATH}?name=${encodeURIComponent(filename)}&d=${toBase64Url(ics)}`
            : `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
        return;
    }

    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);

    showToast(t("calDownloaded"));
}

function getCalendarLocalTimeLabel(event) {
    const date = new Date(getNextEventStartMs(event));

    try {
        return new Intl.DateTimeFormat(currentLang, {
            month: "numeric",
            day: "numeric",
            weekday: "short",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
        }).format(date);
    } catch (error) {
        return date.toLocaleString();
    }
}

function renderCalendarDialog() {
    const dialog = $("calDialog");
    const event = calDialogEvent;

    if (!dialog || !event) return;

    const repeatWeekly = readPref("coin999_cal_repeat", "1") === "1";
    const appleFirst = isAppleMobileDevice();

    const appleBtn = `<button type="button" class="cal-action${appleFirst ? " is-primary" : ""}" data-cal="ics">${escapeHtml(t("calApple"))}</button>`;
    const googleBtn = `<button type="button" class="cal-action${appleFirst ? "" : " is-primary"}" data-cal="google">${escapeHtml(t("calGoogle"))}</button>`;

    dialog.innerHTML = `
        <div class="cal-sheet">
            <div class="cal-head">
                <h2 id="calDialogTitle">${escapeHtml(t("addToCalendar"))}</h2>
                <button type="button" class="cal-close" data-cal="close" aria-label="${escapeHtml(t("close"))}">×</button>
            </div>
            <div class="cal-event">
                <div class="cal-event-name">
                    <span class="event-badge ${escapeHtml(event.category)}">${escapeHtml(getCategoryLabel(event.category))}</span>
                    <strong>${escapeHtml(event.name)}</strong>
                </div>
                <span class="cal-when">${escapeHtml(tf("calLocalTime", { time: getCalendarLocalTimeLabel(event) }))}</span>
                <span class="cal-when">${escapeHtml(event.durationMinutes ? tf("lastsFor", { t: formatDuration(event.durationMinutes) }) : t("durationUnknown"))}</span>
            </div>
            <label class="cal-repeat">
                <input type="checkbox" id="calRepeatInput" ${repeatWeekly ? "checked" : ""} />
                <span>${escapeHtml(t("calRepeatWeekly"))}</span>
            </label>
            <div class="cal-actions">${appleFirst ? appleBtn + googleBtn : googleBtn + appleBtn}</div>
            <ul class="cal-hints">
                ${isInAppBrowser() ? `<li class="is-warn">${escapeHtml(t("calInAppHint"))}</li>` : ""}
                <li>${escapeHtml(t("calAlarmHint"))}</li>
                <li>${escapeHtml(t("calGoogleHint"))}</li>
                <li>${escapeHtml(t("calStaleHint"))}</li>
            </ul>
        </div>
    `;

    const repeatInput = $("calRepeatInput");

    if (repeatInput) {
        repeatInput.addEventListener("change", () => {
            writePref("coin999_cal_repeat", repeatInput.checked ? "1" : "0");
        });
    }
}

function openCalendarDialog(eventId) {
    const dialog = $("calDialog");
    const event = getAllEvents().find(item => item.id === eventId && !item.isDivider);

    if (!dialog || !event) return;

    calDialogEvent = event;
    renderCalendarDialog();

    if (typeof dialog.showModal === "function") {
        dialog.showModal();
    } else {
        dialog.setAttribute("open", "");
    }
}

function closeCalendarDialog() {
    const dialog = $("calDialog");

    if (!dialog) return;

    if (typeof dialog.close === "function") {
        if (dialog.open) dialog.close();
    } else {
        dialog.removeAttribute("open");
    }
}

function handleCalendarDialogClick(clickEvent) {
    const dialog = $("calDialog");

    // A click on the backdrop (the dialog box itself, outside the sheet) closes it.
    if (clickEvent.target === dialog) {
        closeCalendarDialog();
        return;
    }

    const button = clickEvent.target.closest("[data-cal]");

    if (!button || !calDialogEvent) return;

    const repeatInput = $("calRepeatInput");
    const repeatWeekly = repeatInput ? repeatInput.checked : true;
    const action = button.dataset.cal;

    if (action === "close") {
        closeCalendarDialog();
        return;
    }

    if (action === "google") {
        window.open(buildGoogleCalendarUrl(calDialogEvent, repeatWeekly), "_blank", "noopener");
        closeCalendarDialog();
        return;
    }

    if (action === "ics") {
        const filename = `coin999-${calDialogEvent.sourceCommand.replace(/\W/g, "")}-${calDialogEvent.sourceTime.replace(":", "")}.ics`;

        closeCalendarDialog();
        deliverIcs(buildIcs(calDialogEvent, repeatWeekly), filename);
    }
}

function renderNowCard(allEvents = getAllEvents()) {
    const nowCard = $("nowCard");

    if (!nowCard || !dataLoaded) return;

    const nowWeekMinute = getNowWeekMinute();
    const nowClock = minutesToClock(Math.floor(mod(nowWeekMinute, 1440)));
    const realEvents = allEvents.filter(event => !event.isDivider);
    const todayCommand = getWeekdayCommandByDate();

    const liveEvents = realEvents
        .map(event => ({ event, live: getLiveInfo(event, nowWeekMinute) }))
        .filter(entry => entry.live)
        .sort((a, b) => a.live.remaining - b.live.remaining);

    const justStarted = realEvents
        .filter(event => !event.durationMinutes)
        .map(event => ({ event, since: mod(nowWeekMinute - event.weekStart, WEEK_MINUTES) }))
        .filter(entry => entry.since < 60)
        .sort((a, b) => a.since - b.since);

    const upcomingAll = realEvents
        .map(event => ({ event, startsIn: mod(event.weekStart - nowWeekMinute, WEEK_MINUTES) }))
        .filter(entry => entry.startsIn > 0)
        .sort((a, b) => a.startsIn - b.startsIn);

    const nextStarts = [...new Set(upcomingAll.map(entry => entry.event.weekStart))].slice(0, 2);
    const upcoming = upcomingAll.filter(entry => nextStarts.includes(entry.event.weekStart)).slice(0, 6);

    const liveHtml = liveEvents.length
        ? liveEvents.map(({ event, live }) => `
            <li class="now-item">
                <div class="now-item-top">
                    <span class="event-badge ${escapeHtml(event.category)}">${escapeHtml(getCategoryLabel(event.category))}</span>
                    <span class="now-item-name">${escapeHtml(event.name)}</span>
                    <span class="now-item-left">${escapeHtml(tf("liveCountdown", { t: formatDuration(Math.ceil(live.remaining)) }))}</span>
                </div>
                <div class="now-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(live.progress * 100)}">
                    <span style="width:${(live.progress * 100).toFixed(1)}%"></span>
                </div>
                <div class="now-item-range">${escapeHtml(event.targetCommand !== todayCommand ? `${t(`${WEEKDAY_I18N_KEYS[commandToIndex(event.targetCommand)]}Short`)} ` : "")}${escapeHtml(event.time)} → ${escapeHtml(minutesToClock(event.startMinute + event.durationMinutes))}${event.startMinute + event.durationMinutes > 1440 ? ` (${escapeHtml(t("nextDay"))})` : ""} · ${escapeHtml(formatDuration(event.durationMinutes))}</div>
                ${renderEventToolLink(event)}
            </li>
        `).join("")
        : `<li class="now-empty">${escapeHtml(t("noLive"))}</li>`;

    const startedHtml = justStarted.length
        ? `
            <div class="now-subtitle is-muted">${escapeHtml(t("justStarted"))}</div>
            <ul class="now-chips">
                ${justStarted.map(({ event }) => `<li><b>${escapeHtml(event.time)}</b>${escapeHtml(event.name)}</li>`).join("")}
            </ul>
        `
        : "";

    const upcomingHtml = upcoming.map(({ event, startsIn }) => `
        <li class="next-item">
            <span class="next-time">${event.targetCommand !== todayCommand ? `<small>${escapeHtml(t(`${WEEKDAY_I18N_KEYS[commandToIndex(event.targetCommand)]}Short`))}</small>` : ""}${escapeHtml(event.time)}</span>
            <div class="next-body">
                <div class="next-head">
                    <span class="event-badge ${escapeHtml(event.category)}">${escapeHtml(getCategoryLabel(event.category))}</span>
                    <span class="next-name">${escapeHtml(event.name)}</span>
                </div>
                <span class="next-meta">${escapeHtml(tf("startsIn", { t: formatDuration(Math.ceil(startsIn)) }))} · ${escapeHtml(event.durationMinutes ? tf("lastsFor", { t: formatDuration(event.durationMinutes) }) : t("durationUnknown"))}</span>
                ${renderEventToolLink(event)}
            </div>
        </li>
    `).join("");

    nowCard.innerHTML = `
        <div class="now-header">
            <h2>${escapeHtml(t("nowTitle"))}<span class="now-clock">${escapeHtml(nowClock)}</span></h2>
            <span class="now-tz">${escapeHtml(getWeekdayNameByDate())} · ${escapeHtml(getTimezoneLabel())}</span>
        </div>
        <div class="now-grid">
            <section class="now-col">
                <div class="now-subtitle"><i class="live-dot"></i>${escapeHtml(t("liveNow"))}<span class="now-count">${liveEvents.length}</span></div>
                <ul class="now-list">${liveHtml}</ul>
                ${startedHtml}
            </section>
            <section class="now-col">
                <div class="now-subtitle">${escapeHtml(t("startingSoon"))}</div>
                <ul class="next-list">${upcomingHtml}</ul>
            </section>
        </div>
    `;
}

function renderScheduleView(item) {
    const displayCommand = selectedCommand || item.command;
    const allEvents = getAllEvents();
    const eventsForDisplay = getEventsForDisplayCommand(displayCommand, allEvents);
    const carryOver = getCarryOverEvents(displayCommand, allEvents);

    renderNowCard(allEvents);

    if (!eventsForDisplay.length && !carryOver.length) {
        scheduleView.innerHTML = `<div class="no-result">${escapeHtml(t("noSchedule"))}</div>`;
        return;
    }

    const isSelectedToday = displayCommand === getWeekdayCommandByDate();
    const nowWeekMinute = getNowWeekMinute();
    const nowDayMinute = mod(nowWeekMinute, 1440);
    const nowMarkerHtml = `<li class="now-marker"><span>${escapeHtml(tf("nowMarker", { time: minutesToClock(Math.floor(nowDayMinute)) }))}</span></li>`;

    const presentCategories = CATEGORY_ORDER.filter(category =>
        eventsForDisplay.some(event => !event.isDivider && event.category === category)
    );

    if (activeFilter !== "all" && !presentCategories.includes(activeFilter)) {
        activeFilter = "all";
    }

    const matchesFilter = event => activeFilter === "all" || event.isDivider || event.category === activeFilter;
    const isEnded = ({ status }) => Boolean(status && status.kind === "ended");

    const matched = eventsForDisplay
        .map(event => ({
            event,
            status: isSelectedToday && !event.isDivider ? getEventStatus(event, nowWeekMinute) : null
        }))
        .filter(({ event }) => matchesFilter(event));

    const matchedCarryOver = carryOver
        .filter(matchesFilter)
        .map(event => {
            const live = isSelectedToday ? getLiveInfo(event, nowWeekMinute) : null;
            return {
                event,
                status: isSelectedToday ? (live ? { kind: "live", ...live } : { kind: "ended" }) : null
            };
        });

    const endedCount = [...matched, ...matchedCarryOver].filter(isEnded).length;
    const visible = matched.filter(entry => showEnded || !isEnded(entry));
    const visibleCarryOver = matchedCarryOver.filter(entry => showEnded || !isEnded(entry));

    const listParts = [];
    let markerInserted = !isSelectedToday;

    visible.forEach(({ event, status }) => {
        if (!markerInserted && event.startMinute > nowDayMinute) {
            listParts.push(nowMarkerHtml);
            markerInserted = true;
        }

        listParts.push(renderEventItem(event, { status }));
    });

    if (!markerInserted && visible.length) {
        listParts.push(nowMarkerHtml);
    }

    const carryHtml = visibleCarryOver.length
        ? `
            <div class="ev-group-title">${escapeHtml(t("carryOver"))}</div>
            <ul class="ev-list is-carry">${visibleCarryOver.map(({ event, status }) => renderEventItem(event, { status, carryOver: true })).join("")}</ul>
        `
        : "";

    const realEvents = eventsForDisplay.filter(event => !event.isDivider);
    const realCount = realEvents.length;
    const timedCount = realEvents.filter(event => event.durationMinutes).length;
    const updateText = getUpdateText(getItemDescription(item));

    const chips = ["all", ...presentCategories].map(category => {
        const label = category === "all" ? t("filterAll") : getCategoryLabel(category);
        const count = category === "all"
            ? realCount
            : realEvents.filter(event => event.category === category).length;
        const isActive = activeFilter === category;

        return `<button type="button" class="filter-chip cat-${category}${isActive ? " active" : ""}" data-filter="${category}" aria-pressed="${isActive}">${escapeHtml(label)}<span>${count}</span></button>`;
    }).join("");

    scheduleView.innerHTML = `
        <div class="schedule-meta">
            <span>${escapeHtml(tf("eventsCount", { n: realCount }))}</span>
            <span>${escapeHtml(tf("timedCount", { n: timedCount }))}</span>
            <span>${escapeHtml(getTimezoneLabel())}</span>
            ${updateText ? `<span>${escapeHtml(updateText)}</span>` : ""}
        </div>

        <div class="schedule-toolbar">
            <div class="filter-chips" role="group">${chips}</div>
        </div>

        ${endedCount ? `
            <button type="button" id="endedToggle" class="ended-toggle" aria-expanded="${showEnded}">
                ${escapeHtml(tf("endedCount", { n: endedCount }))}<svg class="icon" aria-hidden="true"><use href="#i-chevron" /></svg>
            </button>
        ` : ""}
        ${carryHtml}
        <ul class="ev-list">${listParts.join("") || (endedCount ? nowMarkerHtml : `<li class="no-result">${escapeHtml(t("noMatch"))}</li>`)}</ul>
    `;

    watchNowMarker();

    scheduleView.querySelectorAll(".filter-chip").forEach(button => {
        button.addEventListener("click", () => {
            activeFilter = button.dataset.filter;
            writePref("coin999_filter", activeFilter);
            renderScheduleView(item);
        });
    });

    const endedToggle = $("endedToggle");

    if (endedToggle) {
        endedToggle.addEventListener("click", event => {
            showEnded = !showEnded;
            renderScheduleView(item);

            // Keyboard activation (detail 0) keeps its focus; a tap must not, or live updates pause.
            if (event.detail === 0 && $("endedToggle")) $("endedToggle").focus();
        });
    }
}

/* ---------- 跳到現在 ---------- */

let markerObserver = null;

// The button shows whenever today's "now" line is off-screen, or another day is selected.
function watchNowMarker() {
    const button = $("jumpNowBtn");
    const marker = scheduleView.querySelector(".now-marker");

    if (markerObserver) markerObserver.disconnect();

    if (!marker) {
        button.hidden = selectedCommand === getWeekdayCommandByDate();
        button.classList.remove("is-above");
        return;
    }

    markerObserver = new IntersectionObserver(([entry]) => {
        button.hidden = entry.isIntersecting;
        button.classList.toggle("is-above", entry.boundingClientRect.top < 0);
    });
    markerObserver.observe(marker);
}

function jumpToNow() {
    if (!dataLoaded) return;

    if (selectedCommand !== getWeekdayCommandByDate()) selectTodayForCurrentLanguageTimezone();

    const marker = scheduleView.querySelector(".now-marker");

    if (!marker) return;

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Near the top: what comes next matters more than what already ran.
    window.scrollTo({
        top: marker.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3,
        behavior: calm ? "auto" : "smooth"
    });
}

function renderVisibleDescription(item) {
    const description = String(getItemDescription(item) || "").trim();

    if (!description) {
        hideRawDescription();
        return;
    }

    detailDescription.innerHTML = linkifyText(description).replace(/\n/g, "<br>");
    detailDescription.classList.add("show");
}

function hideRawDescription() {
    detailDescription.replaceChildren();
    detailDescription.classList.remove("show");

    if (rawToggleBtn) {
        rawToggleBtn.textContent = t("showRaw");
    }
}

function selectItem(item, scrollToDetail = false) {
    currentSelected = item;

    detailEmpty.style.display = "none";
    detailBox.classList.add("show");

    detailCommand.textContent = item.command || "";
    detailTitle.textContent = getItemTitle(item) || t("dailySchedule");

    const todayCommand = getWeekdayCommandByDate();
    const selectedLabel = getCommandLabel(selectedCommand);
    const todayLabel = getCommandLabel(todayCommand);
    const timezoneNow = getDisplayDateInCurrentTimezone();

    todayBadge.textContent = selectedCommand === todayCommand
        ? `${t("today")}｜${getDisplayDate(timezoneNow)} ${getWeekdayNameByDate()}｜${getTimezoneLabel()}`
        : `${t("currentSelection")}：${selectedLabel}｜${t("todayIs")}${todayLabel}｜${getTimezoneLabel()}`;

    hideRawDescription();
    renderScheduleView(item);

    if (scrollToDetail && detailSection) {
        detailSection.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }
}

function refreshLiveViews() {
    if (!document.hidden) {
        updateTimezoneButton();
        renderTimezoneSelection();
    }

    if (!dataLoaded || !currentSelected || document.hidden) return;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest("#scheduleView")) {
        renderNowCard();
        return;
    }

    updateWeekdayButtons(selectedCommand);
    renderScheduleView(currentSelected);
}

function showToast(message) {
    if (!toast || !message) return;

    toast.textContent = message;
    toast.classList.add("show");

    window.clearTimeout(showToast.timer);

    showToast.timer = window.setTimeout(() => {
        toast.classList.remove("show");
    }, 1800);
}

/* ---------- 工具與攻略 ---------- */

const SITE_ROOT = "https://der46.github.io/";
const MAX_PINNED_TOOLS = 3;
const PINNED_TOOLS_KEY = "coin999_pinned_tools";

// TOOLS 在 tools.js（所有攻略站共用）。
const TOOL_GROUPS = [
    { id: "daily", label: "groupDaily" },
    { id: "events", label: "groupEvents" },
    { id: "beginner", label: "groupBeginner" }
];

// "2026-12-14 05:00" in Taiwan time → UTC ms (NaN when malformed).
const parseTaiwanTime = text => Date.parse(`${String(text || "").trim().replace(" ", "T")}:00+08:00`);

// End time (UTC ms) of the limited-time event running for a tool, or 0.
function getToolEventEnd(tool, nowMs = Date.now()) {
    return CURRENT_EVENTS.reduce((latest, entry) => {
        if (!entry || entry.tool !== tool.id) return latest;

        const end = parseTaiwanTime(entry.end);

        return parseTaiwanTime(entry.start) <= nowMs && nowMs < end ? Math.max(latest, end) : latest;
    }, 0);
}

function renderTools() {
    const nowMs = Date.now();

    const groupHtml = group => {
        const tools = TOOLS
            .filter(tool => tool.group === group.id)
            .map(tool => ({ tool, end: getToolEventEnd(tool, nowMs) }))
            .sort((a, b) => Boolean(b.end) - Boolean(a.end));

        const links = tools.map(({ tool, end }) => {
            const badge = end
                ? `<small class="tool-now">${escapeHtml(t("eventNow"))} · ${escapeHtml(tf("eventDaysLeft", { n: Math.ceil((end - nowMs) / 86400000) }))}</small>`
                : "";

            return `
                <a href="${SITE_ROOT}${tool.path}"${end ? ' class="is-current"' : ""}>
                    <span class="tool-link-icon" aria-hidden="true"><svg class="icon"><use href="#i-${tool.icon}" /></svg></span>
                    <span class="tool-link-text">${escapeHtml(t(tool.label))}${badge}</span>
                </a>
            `;
        }).join("");

        return `
            <div class="tool-group is-${group.id}">
                <h3 class="sidebar-section-title">${escapeHtml(t(group.label))}</h3>
                <div class="tool-links">${links}</div>
            </div>
        `;
    };

    const html = TOOL_GROUPS.map(groupHtml).join("");

    $("sidebarTools").innerHTML = html;
    $("toolGroups").innerHTML = html;
    renderPinnedTools();
}

/* ---------- 自選常用工具 ---------- */

let pinnedTools = readPinnedTools();
let editingPins = false;

function readPinnedTools() {
    try {
        const ids = JSON.parse(readPref(PINNED_TOOLS_KEY, "[]"));

        return Array.isArray(ids)
            ? [...new Set(ids)].filter(id => TOOLS.some(tool => tool.id === id)).slice(0, MAX_PINNED_TOOLS)
            : [];
    } catch (error) {
        return [];
    }
}

const toolIcon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}" /></svg>`;

function renderPinnedTools() {
    const pinned = pinnedTools.map(id => TOOLS.find(tool => tool.id === id));

    $("pinnedTools").hidden = !pinned.length;
    $("pinnedTools").setAttribute("aria-label", t("pinnedTitle"));
    $("pinnedTools").innerHTML = pinned
        .map(tool => `<a href="${SITE_ROOT}${tool.path}">${toolIcon(tool.icon)}<span>${escapeHtml(t(tool.label))}</span></a>`)
        .join("");

    $("pinEditBtn").textContent = t(editingPins ? "pinDone" : "pinEdit");
    $("pinEditBtn").setAttribute("aria-pressed", String(editingPins));
    $("pinHint").hidden = !editingPins;
    $("pinHint").textContent = tf("pinHint", { n: MAX_PINNED_TOOLS });
    $("toolGroups").hidden = editingPins;
    $("pinPicker").hidden = !editingPins;

    if (!editingPins) return;

    $("pinPicker").innerHTML = TOOLS.map(tool => `
        <button type="button" data-pin="${tool.id}" aria-pressed="${pinnedTools.includes(tool.id)}">
            ${toolIcon("star")}<span>${escapeHtml(t(tool.label))}</span>
        </button>
    `).join("");
}

function togglePinnedTool(id) {
    if (pinnedTools.includes(id)) {
        pinnedTools = pinnedTools.filter(item => item !== id);
    } else if (pinnedTools.length < MAX_PINNED_TOOLS) {
        pinnedTools = [...pinnedTools, id];
    } else {
        showToast(tf("pinFull", { n: MAX_PINNED_TOOLS }));
        return;
    }

    writePref(PINNED_TOOLS_KEY, JSON.stringify(pinnedTools));

    const before = $("pinnedTools").offsetHeight;

    renderPinnedTools();

    // The strip sits above the picker: keep the tiles under the finger where they were.
    window.scrollBy({ top: $("pinnedTools").offsetHeight - before, behavior: "instant" });
    $("pinPicker").querySelector(`[data-pin="${id}"]`).focus({ preventScroll: true });
}

function initPinnedTools() {
    $("pinEditBtn").addEventListener("click", () => {
        editingPins = !editingPins;
        renderPinnedTools();
    });

    $("pinPicker").addEventListener("click", event => {
        const button = event.target.closest("[data-pin]");

        if (button) togglePinnedTool(button.dataset.pin);
    });
}

// Link from a schedule event to the page that helps with it.
function renderEventToolLink(event) {
    const tool = TOOLS.find(item => item.match && item.match.test(event.sourceText));

    if (!tool) return "";

    const hash = (tool.days && tool.days[event.sourceCommand]) || "";

    return `<a class="ev-tool-link" href="${SITE_ROOT}${tool.path}${hash}" aria-label="${escapeHtml(`${t(tool.linkLabel || "linkGuide")}：${event.name}`)}">${escapeHtml(t(tool.linkLabel || "linkGuide"))}<svg class="icon" aria-hidden="true"><use href="#i-chevron" /></svg></a>`;
}

function setSidebarExpanded(expanded) {
    [mobileMenuBtn, desktopToolBtn].forEach(button => {
        if (button) button.setAttribute("aria-expanded", String(expanded));
    });
}

function openSidebar() {
    if (!mobileSidebar || mobileSidebar.open) return;

    mobileSidebar.showModal();
    setSidebarExpanded(true);
}

function closeSidebar() {
    if (mobileSidebar && mobileSidebar.open) mobileSidebar.close();
}

// Light-dismiss fallback for browsers without <dialog closedby> (Safari).
function addLightDismissFallback(dialog) {
    if ("closedBy" in HTMLDialogElement.prototype) return;

    dialog.addEventListener("click", event => {
        if (event.target !== dialog) return;

        const rect = dialog.getBoundingClientRect();
        const inside = rect.top <= event.clientY && event.clientY <= rect.bottom &&
            rect.left <= event.clientX && event.clientX <= rect.right;

        if (!inside) dialog.close();
    });
}

/* ---------- 時區地圖 ---------- */

const TZ_ZOOM_LEVELS = [1, 2, 4];
const TZ_MAX_RESULTS = 30;

// Names some browsers still report for zones that timezone-map.json lists under the current name.
const ZONE_ALIASES = {
    "Asia/Calcutta": "Asia/Kolkata",
    "Asia/Saigon": "Asia/Ho_Chi_Minh",
    "Asia/Katmandu": "Asia/Kathmandu",
    "Asia/Rangoon": "Asia/Yangon",
    "Europe/Kiev": "Europe/Kyiv",
    "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
    "America/Indianapolis": "America/Indiana/Indianapolis",
    "America/Godthab": "America/Nuuk"
};

let tzMap = null; // { width, height, cities: [{ zone, country, x, y, region, points }] }
let tzPending = ""; // highlighted in the dialog, not applied yet
let tzZoom = 0;

function updateTimezoneButton() {
    const label = getTimezoneLabel();

    $("timezoneLabel").textContent = label;
    $("timezoneBtn").setAttribute("aria-label", `${t("tzTitle")}：${label}`);
}

const findTzCity = zone => {
    const name = ZONE_ALIASES[zone] || zone;
    return tzMap ? tzMap.cities.find(city => city.zone === name) : undefined;
};

function getCountryName(code, lang = currentLang) {
    try {
        return new Intl.DisplayNames([lang], { type: "region" }).of(code) || code;
    } catch (error) {
        return code;
    }
}

async function loadTimezoneMap() {
    if (tzMap) return;

    const data = await loadJsonFile("timezone-map.json", null);

    if (tzMap) return;

    if (!data) {
        $("tzHint").textContent = t("tzLoadFailed");
        return;
    }

    $("tzSvg").setAttribute("viewBox", `0 0 ${data.width} ${data.height}`);
    $("tzSvg").innerHTML = data.regions
        .map((path, index) => `<path data-region="${index}" d="${escapeHtml(path)}" />`)
        .join("");

    tzMap = {
        width: data.width,
        height: data.height,
        cities: data.cities
            .map(([zone, country, x, y, region]) => ({
                zone,
                country,
                x,
                y,
                region,
                // Extra points keep a click in a large country from landing on a neighbour's city.
                points: [[x, y], ...(data.anchors[zone] || [])]
            }))
            .filter(city => getZoneFormatter(city.zone))
    };
}

function renderTimezoneSelection() {
    if (!$("tzDialog").open) return;

    const zone = tzPending || getDeviceTimezoneName();
    const city = findTzCity(zone);
    const offset = getZoneOffsetMinutes(tzPending);
    const now = new Date(Date.now() + offset * 60000);
    const clock = `${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())}`;
    const place = [getZoneCity(city ? city.zone : zone), city ? getCountryName(city.country) : ""].filter(Boolean).join(" · ");

    $("tzPlace").textContent = place || formatUtcOffset(offset);
    $("tzMeta").textContent = `${formatUtcOffset(offset)} · ${tf("nowMarker", { time: clock })}`;

    if (!tzMap) return;

    // The picked region is gold; other regions sharing its current UTC offset are tinted.
    const sameOffset = new Set(tzMap.cities
        .filter(item => getZoneOffsetMinutes(item.zone) === offset)
        .map(item => item.region));

    $("tzSvg").querySelectorAll("path").forEach(path => {
        const region = Number(path.dataset.region);

        path.classList.toggle("is-selected", Boolean(city) && city.region === region);
        path.classList.toggle("is-same", sameOffset.has(region));
    });

    const pin = $("tzPin");

    pin.hidden = !city;

    if (city) {
        pin.style.left = `${city.x / tzMap.width * 100}%`;
        pin.style.top = `${city.y / tzMap.height * 100}%`;
    }
}

function setTimezoneZoom(level) {
    tzZoom = Math.max(0, Math.min(TZ_ZOOM_LEVELS.length - 1, level));

    $("tzCanvas").style.setProperty("--tz-zoom", TZ_ZOOM_LEVELS[tzZoom]);
    $("tzZoomOut").disabled = tzZoom === 0;
    $("tzZoomIn").disabled = tzZoom === TZ_ZOOM_LEVELS.length - 1;
    centerTimezoneMap();
}

function centerTimezoneMap() {
    const city = findTzCity(tzPending || getDeviceTimezoneName());
    const scroller = $("tzScroller");
    const canvas = $("tzCanvas");

    if (!city) return;

    scroller.scrollLeft = city.x / tzMap.width * canvas.offsetWidth - scroller.clientWidth / 2;
    scroller.scrollTop = city.y / tzMap.height * canvas.offsetHeight - scroller.clientHeight / 2;
}

// Nearest listed city inside the clicked region, or nearest anywhere for sea and small islands.
function pickTimezoneAt(event) {
    if (!tzMap) return;

    const rect = $("tzSvg").getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * tzMap.width;
    const y = (event.clientY - rect.top) / rect.height * tzMap.height;
    const path = event.target.closest("path");
    const region = path ? Number(path.dataset.region) : -1;

    let best = null;
    let bestDistance = Infinity;

    tzMap.cities.forEach(city => {
        if (city.region < 0 || (region >= 0 && city.region !== region)) return;

        city.points.forEach(([pointX, pointY]) => {
            const dx = Math.abs(pointX - x);
            const distance = Math.hypot(Math.min(dx, tzMap.width - dx), pointY - y);

            if (distance < bestDistance) {
                best = city;
                bestDistance = distance;
            }
        });
    });

    if (best) {
        tzPending = best.zone;
        renderTimezoneSelection();
    }
}

const normalizeSearch = text => String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s_]+/g, "");

function renderTimezoneResults() {
    const query = normalizeSearch($("tzSearch").value);
    const results = $("tzResults");

    results.hidden = !query || !tzMap;

    if (results.hidden) {
        results.replaceChildren();
        return;
    }

    const offsetQuery = query.match(/^(?:utc|gmt)?([+-])(\d{1,2})(?::?(\d{2}))?$/);
    const wantedOffset = offsetQuery
        ? (offsetQuery[1] === "-" ? -1 : 1) * (Number(offsetQuery[2]) * 60 + Number(offsetQuery[3] || 0))
        : null;

    const matches = tzMap.cities.filter(city => (wantedOffset !== null
        ? getZoneOffsetMinutes(city.zone) === wantedOffset
        : normalizeSearch(`${city.zone}|${getCountryName(city.country)}|${getCountryName(city.country, "en")}`).includes(query)));

    results.innerHTML = matches.slice(0, TZ_MAX_RESULTS).map(city => `
        <li><button type="button" data-zone="${escapeHtml(city.zone)}">
            <span>${escapeHtml(getZoneCity(city.zone))} · ${escapeHtml(getCountryName(city.country))}</span>
            <small>${escapeHtml(formatUtcOffset(getZoneOffsetMinutes(city.zone)))}</small>
        </button></li>
    `).join("") || `<li class="tz-empty">${escapeHtml(t("tzNoMatch"))}</li>`;
}

async function openTimezoneDialog() {
    const dialog = $("tzDialog");

    if (dialog.open) return;

    tzPending = selectedTimezone;
    $("tzSearch").value = "";
    $("tzHint").textContent = t("tzHint");
    renderTimezoneResults();
    dialog.showModal();
    renderTimezoneSelection();

    await loadTimezoneMap();
    renderTimezoneSelection();
    setTimezoneZoom(0);
}

// zone "" = follow the device again.
function applyTimezone(zone) {
    selectedTimezone = zone;
    writePref(TIMEZONE_PREF_KEY, zone);
    $("tzDialog").close();
    updateTimezoneButton();
    selectTodayForCurrentLanguageTimezone(true);
}

function initTimezoneDialog() {
    const dialog = $("tzDialog");
    const scroller = $("tzScroller");
    let drag = null;
    let dragged = false;

    $("timezoneBtn").addEventListener("click", openTimezoneDialog);
    $("tzClose").addEventListener("click", () => dialog.close());
    $("tzApply").addEventListener("click", () => applyTimezone(tzPending));
    $("tzDevice").addEventListener("click", () => applyTimezone(""));
    $("tzZoomIn").addEventListener("click", () => setTimezoneZoom(tzZoom + 1));
    $("tzZoomOut").addEventListener("click", () => setTimezoneZoom(tzZoom - 1));
    $("tzSearch").addEventListener("input", renderTimezoneResults);

    $("tzResults").addEventListener("click", event => {
        const button = event.target.closest("[data-zone]");

        if (!button) return;

        tzPending = button.dataset.zone;
        $("tzSearch").value = "";
        renderTimezoneResults();
        renderTimezoneSelection();
        centerTimezoneMap();
        $("tzApply").focus();
    });

    // Touch pans through native scrolling; the mouse drags.
    scroller.addEventListener("pointerdown", event => {
        dragged = false;
        drag = event.pointerType === "mouse" && event.button === 0
            ? { x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop }
            : null;
    });

    window.addEventListener("pointermove", event => {
        if (!drag) return;

        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;

        if (Math.hypot(dx, dy) > 4) dragged = true;

        if (dragged) {
            scroller.scrollLeft = drag.left - dx;
            scroller.scrollTop = drag.top - dy;
        }
    });

    window.addEventListener("pointerup", () => {
        drag = null;
    });

    $("tzCanvas").addEventListener("click", event => {
        if (!dragged) pickTimezoneAt(event);
    });

    addLightDismissFallback(dialog);
}

function switchLanguage(lang) {
    currentLang = lang;

    applyI18n({
        renderCurrentItem: false
    });

    selectTodayForCurrentLanguageTimezone(true);
}

function bindEvents() {
    initTimezoneDialog();
    initPinnedTools();
    $("jumpNowBtn").addEventListener("click", jumpToNow);
    $("updateBtn").addEventListener("click", () => window.location.reload());

    if (languageSelect) {
        languageSelect.addEventListener("change", () => {
            writePref(LANG_KEY, languageSelect.value === "pt-BR" ? "pt" : languageSelect.value);

            // A ?lang= link must not undo this choice on reload.
            const url = new URL(window.location.href);
            url.searchParams.delete("lang");
            window.history.replaceState(null, "", url);

            switchLanguage(languageSelect.value);
        });
    }

    // Back button: the language may have been changed on one of the other sites.
    window.addEventListener("pageshow", event => {
        const lang = event.persisted ? readSharedLang() : "";

        if (lang && lang !== currentLang) switchLanguage(lang);
    });

    if (weekdayButtons) {
        weekdayButtons.querySelectorAll(".weekday-btn").forEach(button => {
            button.addEventListener("click", () => {
                const command = button.dataset.command;

                selectWeekdayCommand(command, {
                    scrollToDetail: false,
                    toastMessage: `${t("switchedTo")}：${getCommandLabel(command)}${t("activity")}`
                });
            });
        });
    }

    if (rawToggleBtn) {
        rawToggleBtn.addEventListener("click", () => {
            if (!currentSelected) return;

            const isVisible = detailDescription.classList.contains("show");

            if (isVisible) {
                hideRawDescription();
            } else {
                renderVisibleDescription(currentSelected);
                rawToggleBtn.textContent = t("hideRaw");
            }
        });
    }

    if (mobileMenuBtn) {
        mobileMenuBtn.addEventListener("click", openSidebar);
    }

    if (desktopToolBtn) {
        desktopToolBtn.addEventListener("click", openSidebar);
    }

    if (installAppBtn) {
        installAppBtn.addEventListener("click", handleInstallAppClick);
    }

    if (mobileSidebarClose) {
        mobileSidebarClose.addEventListener("click", closeSidebar);
    }

    if (mobileSidebar) {
        // Esc, closedby="any" and close() all end here, so sync the triggers once.
        mobileSidebar.addEventListener("close", () => setSidebarExpanded(false));

        addLightDismissFallback(mobileSidebar);
    }

    if (scheduleView) {
        scheduleView.addEventListener("click", clickEvent => {
            const button = clickEvent.target.closest(".ev-cal-btn");

            if (button) openCalendarDialog(button.dataset.evId);
        });
    }

    const calDialog = $("calDialog");

    if (calDialog) {
        calDialog.addEventListener("click", handleCalendarDialogClick);
    }

    // Keep live countdowns / statuses fresh.
    window.setInterval(refreshLiveViews, 30000);

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;

        refreshLiveViews();
        checkForUpdate();
    });
}

/* ---------- 開場 Logo 與頁尾大佬群視窗 ---------- */

const MARK_TEAMS = [
    { src: "team-cm.webp", name: "CM大佬群" },
    { src: "team-sof.webp", name: "SOF大佬群" },
    { src: "team-gangster.webp", name: "Gangster大佬群" },
    { src: "team-cmb.webp", name: "CM.B大佬群" }
];

function initSplash() {
    const splash = $("splash");
    if (!splash) return;

    const remove = () => splash.remove();

    splash.addEventListener("animationend", event => {
        if (event.target === splash) remove();
    });
    splash.addEventListener("click", remove);
    setTimeout(remove, 1800);
}

function initMarkDialog() {
    const dialog = $("markDialog");
    const openBtn = $("markBtn");
    const closeBtn = $("markClose");
    const figure = $("markFigure");
    const img = $("mkImg");
    if (!dialog || !openBtn || !figure || !img) return;

    const tabs = [...dialog.querySelectorAll(".mark-tab")];

    const showTeam = i => {
        const team = MARK_TEAMS[i];
        figure.classList.toggle("is-team", Boolean(team));
        dialog.classList.toggle("is-team", Boolean(team));
        img.src = team ? team.src : "mark.webp";
        img.alt = team ? team.name : "大佬群";
        tabs.forEach(tab => {
            tab.setAttribute("aria-selected", String(Number(tab.dataset.team) === i));
        });
    };

    dialog.querySelectorAll("[data-team]").forEach(button => {
        button.addEventListener("click", () => showTeam(Number(button.dataset.team)));
    });

    const open = () => {
        if (!dialog.open) dialog.showModal();
    };
    openBtn.addEventListener("click", open);
    const heroBtn = $("heroMarkBtn");
    if (heroBtn) heroBtn.addEventListener("click", open);

    if (closeBtn) closeBtn.addEventListener("click", () => dialog.close());

    dialog.addEventListener("close", () => showTeam(-1));

    addLightDismissFallback(dialog);

    const preload = () => MARK_TEAMS.forEach(team => { new Image().src = team.src; });
    if (document.readyState === "complete") preload();
    else window.addEventListener("load", preload, { once: true });
}

initSplash();

document.addEventListener("DOMContentLoaded", () => {
    initMarkDialog();

    if (copyrightYear) {
        copyrightYear.textContent = new Date().getFullYear();
    }

    loadSettings()
        .then(() => {
            if (languageSelect) {
                languageSelect.value = currentLang;
            }

            applyI18n();
            bindEvents();

            return loadData();
        })
        .catch(error => {
            console.error("[App Init Failed]", error);
        });
});

/* ---------- 有新版時提示 ---------- */

const UPDATE_CHECK_INTERVAL_MS = 10 * 60 * 1000;
let lastUpdateCheck = Date.now();

const showUpdateBar = () => { $("updateBar").hidden = false; };

// Reopening the app often resumes an old page, so look for new code and new data then.
async function checkForUpdate() {
    if (!dataLoaded || Date.now() - lastUpdateCheck < UPDATE_CHECK_INTERVAL_MS) return;

    lastUpdateCheck = Date.now();

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.getRegistration()
            .then(registration => registration && registration.update())
            .catch(() => {});
    }

    const [data, events] = await Promise.all([
        loadJsonFile("data.json", null),
        loadJsonFile("current-events.json", null)
    ]);
    const isNew = (fresh, used) => Array.isArray(fresh) && JSON.stringify(fresh) !== used;

    if (isNew(data, loadedData) || isNew(events, JSON.stringify(CURRENT_EVENTS))) showUpdateBar();
}

if ("serviceWorker" in navigator) {
    // Without a controller this is the first visit: nothing older is on screen.
    const hadController = Boolean(navigator.serviceWorker.controller);

    // The new worker takes over at once, but this page still runs the old files.
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (hadController) showUpdateBar();
    });

    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./service-worker.js").catch(error => {
            console.error("Service Worker registration failed:", error);
        });
    });
}
let deferredInstallPrompt = null;

function isStandaloneMode() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function isIosDevice() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

function isSafariBrowser() {
    return /^((?!chrome|android).)*safari/i.test(window.navigator.userAgent);
}

function showInstallButton() {
    if (!installAppBtn) return;

    if (isStandaloneMode()) {
        installAppBtn.classList.remove("is-visible");
        return;
    }

    installAppBtn.classList.add("is-visible");
}

function hideInstallButton() {
    if (!installAppBtn) return;

    installAppBtn.classList.remove("is-visible");
}

async function handleInstallAppClick() {
    if (isStandaloneMode()) {
        hideInstallButton();
        return;
    }

    if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();

        const choiceResult = await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;

        if (choiceResult.outcome === "accepted") {
            hideInstallButton();
            showToast(t("installingApp"));
        }

        return;
    }

    if (isIosDevice() && isSafariBrowser()) {
        showToast(t("iosInstallHint"));
        return;
    }

    showToast(t("browserInstallHint"));
}

window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();

    deferredInstallPrompt = event;
    showInstallButton();
});

window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    hideInstallButton();
    showToast(t("appInstalled"));
});

window.addEventListener("load", () => {
    if (isStandaloneMode()) {
        hideInstallButton();
        return;
    }

    if (isIosDevice() && isSafariBrowser()) {
        showInstallButton();
    }
});
