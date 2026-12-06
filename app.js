/* Ask Invisible Hands — front-end logic (no build step, no framework). */
(function () {
  "use strict";

  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  const params = new URLSearchParams(location.search);
  const MOCK = params.has("mock");
  const API = "/.netlify/functions/chat";
  const DUTY_KEYS = ["cooking", "cleaning", "dishes", "laundry", "childcare", "eldercare"];
  const FIELDS = ["workerName", "workerPhone", "employerName", "address", "startDate", "dutiesOther", "workDays", "startTime", "endTime", "dayOff", "pay", "payDay", "payMethod", "overtimeRate", "paidLeave", "sickLeave", "raiseMonth", "notice", "otherTerms"];

  const LANGS = ["en", "kn", "hi"];
  const okLang = (l) => (LANGS.includes(l) ? l : "en");
  let lang = okLang(params.get("lang") || LS.get("aih_lang", "en"));
  // The printed agreement and WhatsApp text are bilingual: English plus the chosen language (Kannada if English is chosen).
  const second = () => (lang === "en" ? "kn" : lang);
  let agreement = LS.get("aih_agreement", {});
  let history = []; // {role, content}
  let busy = false;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const T = () => I18N[lang];
  const pick = (obj, path) => path.split(".").reduce((o, k) => (o ? o[k] : undefined), obj);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------------- Anonymous usage counts ---------------- */
  // Sends only an event name (never names, numbers, chat text or agreement data).
  const sent = new Set();
  const pending = [];
  let flushTimer = null, flushTries = 0;
  const gcReady = () => !!(window.goatcounter && typeof window.goatcounter.count === "function");
  function sendEvent(name) {
    try { window.goatcounter.count({ path: name, title: name, event: true }); } catch { /* blocked or offline: ignore */ }
  }
  // The counter script loads asynchronously; events fired before it is ready wait in a queue.
  function flush() {
    if (gcReady()) { while (pending.length) sendEvent(pending.shift()); clearInterval(flushTimer); flushTimer = null; return; }
    if (++flushTries > 60) { pending.length = 0; clearInterval(flushTimer); flushTimer = null; } // give up after ~30 s (e.g. blocked)
  }
  function track(name, once = false) {
    if (MOCK || (once && sent.has(name))) return;
    sent.add(name);
    if (gcReady() && !pending.length) { sendEvent(name); return; }
    pending.push(name);
    if (!flushTimer) { flushTries = 0; flushTimer = setInterval(flush, 500); }
  }

  /* ---------------- i18n ---------------- */
  function applyI18n() {
    document.documentElement.lang = lang;
    $$("[data-i18n]").forEach((el) => { const v = pick(T(), el.dataset.i18n); if (typeof v === "string") el.textContent = v; });
    $$("[data-i18n-placeholder]").forEach((el) => { el.placeholder = pick(T(), el.dataset.i18nPlaceholder) || ""; });
    $$(".lang-btn").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
    document.title = T().appName;
    renderLists();
    renderChips();
    fillSelects();
    renderShare();
    if (!$('[data-view="preview"]').hidden) renderPreview();
  }

  function setLang(l) {
    lang = okLang(l);
    LS.set("aih_lang", lang);
    track("lang-" + lang, true);
    applyI18n();
    // Refresh the greeting if the conversation hasn't started yet.
    if (!history.length) { $("#chatLog").innerHTML = ""; addBot(T().chatHello); }
  }

  function list(el, items, tag = "li") { el.innerHTML = items.map((t) => `<${tag}>${esc(t)}</${tag}>`).join(""); }

  function renderLists() {
    const t = T();
    list($("#ladder"), t.ladder);
    list($("#talkTips"), t.talkTips);
    list($("#eshramNeeds"), t.eshramNeeds);
    list($("#eshramSteps"), t.eshramSteps);
    $("#learnCards").innerHTML = t.learnCards.map(([h, p]) => `<div class="card"><h4>${esc(h)}</h4><p>${esc(p)}</p></div>`).join("");
    $("#facts").innerHTML = t.facts.map(([n, p]) => `<div class="fact"><b>${esc(n)}</b><span>${esc(p)}</span></div>`).join("");
    $("#helpItems").innerHTML = t.helpItems.map(([h, p]) => `<div class="card"><h4>${esc(h)}</h4><p>${esc(p)}</p></div>`).join("");
    const duties = agreement.duties || [];
    $("#dutyChecks").innerHTML = DUTY_KEYS.map((k) => `<label><input type="checkbox" name="duty" value="${k}" ${duties.includes(k) ? "checked" : ""}> ${esc(t.duties[k])}</label>`).join("");
  }

  function fillSelects() {
    $$("select[data-options]").forEach((sel) => {
      const opts = T()[sel.dataset.options];
      const cur = agreement[sel.name] || "";
      sel.innerHTML = `<option value="">${esc(T().select)}</option>` + Object.entries(opts).map(([v, l]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("");
    });
  }

  /* ---------------- Navigation ---------------- */
  function show(view) {
    if (view === "home") { goHome(); return; }
    stopReading();
    track("view-" + view, true);
    $$(".view").forEach((v) => (v.hidden = v.dataset.view !== view));
    $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view || (view === "preview" && b.dataset.view === "agreement")));
    closeMenu();
    $(".main").scrollTop = 0;
    if (view === "preview") renderPreview();
    // The campaign video plays (muted, looping) only while its section is open, to save mobile data.
    const vid = $(".campaign-video");
    if (vid) { if (view === "campaign") { const p = vid.play(); if (p) p.catch(() => {}); } else vid.pause(); }
    if (view === "chat") setTimeout(() => $("#input").focus({ preventScroll: true }), 50);
  }
  function openMenu() { $("#sidebar").classList.add("open"); $("#scrim").hidden = false; $("#menuBtn").setAttribute("aria-expanded", "true"); }
  function closeMenu() { $("#sidebar").classList.remove("open"); $("#scrim").hidden = true; $("#menuBtn").setAttribute("aria-expanded", "false"); }

  /* ---------------- Chat ---------------- */
  function md(text) {
    // Minimal, safe formatting: escape first, then **bold** and bullet lines.
    const lines = esc(text).split("\n");
    let html = "", inList = false;
    for (const line of lines) {
      const m = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (m) { if (!inList) { html += "<ul>"; inList = true; } html += `<li>${m[1]}</li>`; continue; }
      if (inList) { html += "</ul>"; inList = false; }
      html += line + "\n";
    }
    if (inList) html += "</ul>";
    return html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n+$/, "");
  }

  function addMsg(role, text) {
    const div = document.createElement("div");
    div.className = `msg msg-${role === "user" ? "user" : "bot"}`;
    if (role === "user") div.textContent = text; else div.innerHTML = md(text);
    $("#chatLog").appendChild(div);
    scrollChat();
    return div;
  }
  const addBot = (t) => addMsg("assistant", t);
  function scrollChat() { const m = $(".main"); requestAnimationFrame(() => (m.scrollTop = m.scrollHeight)); }

  function renderChips() {
    const box = $("#chips");
    if (history.length) { box.innerHTML = ""; return; }
    box.innerHTML = T().chips.map((c, i) => `<button type="button" class="chip" data-i="${i + 1}">${esc(c)}</button>`).join("");
    $$(".chip", box).forEach((b) => b.addEventListener("click", () => { track("chip-" + b.dataset.i); send(b.textContent); }));
  }

  const TOPICS = ["start-conversation", "agreement-content", "fill-agreement", "pay", "hours-rest", "leave", "eshram", "law", "worker-language", "campaign", "conflict-help", "other"];
  // The server asks the AI to label each reply with a general topic; we count only that label, never the text.
  function extractTopic(text) {
    const re = /<topic>\s*([a-z-]+)\s*<\/topic>/i;
    const m = text.match(re);
    const topic = m && TOPICS.includes(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
    return { text: text.replace(/<topic>[\s\S]*?<\/topic>/gi, "").trim(), topic };
  }

  function extractAgreement(text) {
    const re = /<agreement>([\s\S]*?)<\/agreement>/i;
    const m = text.match(re);
    if (!m) return { clean: text.trim(), data: null };
    let data = null;
    try { data = JSON.parse(m[1]); } catch { data = null; }
    return { clean: text.replace(re, "").trim(), data };
  }

  function mergeAgreement(data) {
    const norm = { ...data };
    ["dayOff", "payMethod", "raiseMonth"].forEach((k) => { if (norm[k]) norm[k] = String(norm[k]).toLowerCase().trim(); });
    if (norm.duties) {
      const arr = Array.isArray(norm.duties) ? norm.duties : String(norm.duties).split(/[,;]/);
      const known = [], other = [];
      arr.map((d) => String(d).toLowerCase().trim()).filter(Boolean).forEach((d) => {
        const k = DUTY_KEYS.find((key) => d.startsWith(key.slice(0, 4)) || (key === "eldercare" && d.includes("elder")) || (key === "childcare" && d.includes("child")));
        if (k) known.push(k); else other.push(d);
      });
      norm.duties = Array.from(new Set([...(agreement.duties || []), ...known]));
      if (other.length) norm.dutiesOther = [agreement.dutiesOther, ...other].filter(Boolean).join(", ");
    }
    agreement = { ...agreement, ...norm };
    LS.set("aih_agreement", agreement);
    loadForm();
  }

  async function send(text) {
    text = (text || "").trim();
    if (!text || busy) return;
    busy = true;
    $("#sendBtn").disabled = true;
    addMsg("user", text);
    track(history.length ? "chat-message" : "chat-first-message");
    history.push({ role: "user", content: text });
    renderChips();
    const typing = addBot(T().thinking);
    typing.classList.add("typing");

    let reply;
    try {
      reply = MOCK ? await mockReply(text) : await callApi();
    } catch (e) {
      console.error(e);
      reply = null;
    }
    typing.remove();

    if (!reply) {
      addBot(T().chatError);
      history.pop(); // let the user retry the same question
    } else {
      const tp = extractTopic(reply);
      if (tp.topic) track("chat-topic-" + tp.topic);
      reply = tp.text;
      const { clean, data } = extractAgreement(reply);
      const div = addBot(clean || T().agreementReady);
      history.push({ role: "assistant", content: reply });
      if (data && typeof data === "object") {
        mergeAgreement(data);
        track("agreement-filled-by-chat", true);
        const act = document.createElement("div");
        act.className = "msg-action";
        act.innerHTML = `<button type="button" class="btn btn-primary">📝 ${esc(T().reviewAgreement)}</button>`;
        act.querySelector("button").addEventListener("click", () => show("preview"));
        div.appendChild(act);
        scrollChat();
      }
    }
    busy = false;
    $("#sendBtn").disabled = false;
  }

  async function callApi() {
    const res = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lang, messages: history }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return data.reply;
  }

  // Offline demo answers (open the app with ?mock=1). Useful for testing or if the network fails during a presentation.
  function mockReply(text) {
    const t = text.toLowerCase();
    let r;
    if (lang === "hi") {
      if (/fill|भर/.test(t)) r = "ज़रूर! पहले बुनियादी बातें: उनका नाम क्या है, और आप दोनों ने मिलकर कितनी मासिक तनख़्वाह तय की है?\n<agreement>{\"duties\":[\"cooking\",\"cleaning\"],\"dayOff\":\"sunday\"}</agreement>";
      else if (/e-?shram|श्रम/.test(t)) r = "उन्हें **आधार**, OTP के लिए **मोबाइल नंबर** और IFSC वाला **बैंक खाता** चाहिए। वे eshram.gov.in पर या किसी कॉमन सर्विस सेंटर पर मुफ़्त रजिस्टर कर सकते हैं — सिर्फ़ उनकी सहमति से, और उनके दस्तावेज़ या OTP कभी अपने पास न रखें।";
      else if (/include|क्या होना/.test(t)) r = "एक पन्ना काफ़ी है:\n- काम\n- काम के दिन और समय\n- साप्ताहिक छुट्टी\n- मासिक तनख़्वाह और भुगतान की तारीख़\n- छुट्टियाँ और सालाना तनख़्वाह समीक्षा\n- नोटिस अवधि\nइसे **साथ मिलकर**, ऐसी भाषा में लिखें जो वे पढ़ सकें।";
      else r = "कोई शांत समय चुनें और सराहना से शुरू करें: “मैं चाहती हूँ कि हम दोनों के लिए कुछ साफ़-साफ़ लिखा हो।” कुछ भी सुझाने से पहले पूछें कि उनके लिए क्या ज़रूरी है।";
      return new Promise((res) => setTimeout(() => res(r), 600));
    }
    if (/fill|ತುಂಬ/.test(t)) r = lang === "kn" ? "ಖಂಡಿತ! ಮೊದಲು, ಅವರ ಹೆಸರು ಏನು, ಮತ್ತು ತಿಂಗಳ ಸಂಬಳ ಎಷ್ಟು ಎಂದು ನೀವಿಬ್ಬರೂ ಒಪ್ಪಿದ್ದೀರಿ?\n<agreement>{\"duties\":[\"cooking\",\"cleaning\"],\"dayOff\":\"sunday\"}</agreement>" : "Of course! Let's start with the basics. What is her name, and what monthly pay have you agreed on together?\n<agreement>{\"duties\":[\"cooking\",\"cleaning\"],\"dayOff\":\"sunday\"}</agreement>";
    else if (/e-?shram|ಶ್ರಮ್/.test(t)) r = lang === "kn" ? "ಅವರಿಗೆ ಆಧಾರ್, OTP ಗಾಗಿ ಮೊಬೈಲ್ ಮತ್ತು IFSC ಇರುವ ಬ್ಯಾಂಕ್ ಖಾತೆ ಬೇಕು. eshram.gov.in ನಲ್ಲಿ ಅಥವಾ ಹತ್ತಿರದ CSC ಯಲ್ಲಿ ಉಚಿತವಾಗಿ ನೋಂದಾಯಿಸಬಹುದು — ಅವರ ಒಪ್ಪಿಗೆಯೊಂದಿಗೆ ಮಾತ್ರ." : "She'll need her **Aadhaar**, a **mobile number** for the OTP and a **bank account** with IFSC. She can register free at eshram.gov.in or at a Common Service Centre. You can help — but only with her consent, and never keep her documents or OTP.";
    else if (/include|ಏನಿರ/.test(t)) r = lang === "kn" ? "ಒಂದು ಪುಟ ಸಾಕು:\n- ಕೆಲಸಗಳು\n- ಕೆಲಸದ ದಿನಗಳು ಮತ್ತು ಸಮಯ\n- ವಾರದ ರಜೆ\n- ತಿಂಗಳ ಸಂಬಳ ಮತ್ತು ಪಾವತಿ ದಿನ\n- ರಜೆ ಮತ್ತು ವಾರ್ಷಿಕ ಸಂಬಳ ಪರಿಶೀಲನೆ\n- ಸೂಚನಾ ಅವಧಿ" : "One page is enough:\n- Duties\n- Working days and hours\n- A weekly day off\n- Monthly pay and pay date\n- Leave and a yearly pay review\n- Notice period\nWrite it **together**, in a language she can read.";
    else r = lang === "kn" ? "ಶಾಂತ ಸಮಯವನ್ನು ಆರಿಸಿ ಮತ್ತು ಮೆಚ್ಚುಗೆಯಿಂದ ಪ್ರಾರಂಭಿಸಿ: “ನಮ್ಮಿಬ್ಬರಿಗೂ ಸ್ಪಷ್ಟವಾದದ್ದು ಇರಲಿ.” ಏನನ್ನಾದರೂ ಸೂಚಿಸುವ ಮೊದಲು ಅವರಿಗೆ ಯಾವುದು ಮುಖ್ಯ ಎಂದು ಕೇಳಿ." : "Pick a calm moment and start with appreciation: “I'd like us to have something clear, for both of us.” Then ask what matters most to her before proposing anything. She can take time to think.";
    return new Promise((res) => setTimeout(() => res(r), 600));
  }

  /* ---------------- Sample agreement (for demos) ---------------- */
  const SAMPLE = {
    workerName: "Lakshmi", employerName: "Priya Rao", address: "12th Cross, Indiranagar, Bengaluru", startDate: "2027-01-04",
    duties: ["cooking", "cleaning", "dishes"], workDays: "Monday – Saturday", startTime: "08:00", endTime: "13:00", dayOff: "sunday",
    pay: "12000", payDay: "5", payMethod: "upi", overtimeRate: "100",
    paidLeave: "12", sickLeave: "6", raiseMonth: "april", notice: "15", eshramDiscussed: true,
  };
  function fillSample() {
    const hasOwn = agreement.workerName && agreement.workerName !== SAMPLE.workerName;
    if (hasOwn && !confirm(T().clearConfirm)) return;
    track("agreement-sample");
    agreement = { ...SAMPLE };
    LS.set("aih_agreement", agreement);
    renderLists(); fillSelects(); loadForm();
    show("preview");
  }

  /* ---------------- Agreement form ---------------- */
  function loadForm() {
    const form = $("#agreementForm");
    FIELDS.forEach((k) => { const el = form.elements[k]; if (el && agreement[k] !== undefined) el.value = agreement[k]; });
    form.elements.eshramDiscussed.checked = !!agreement.eshramDiscussed;
    const duties = agreement.duties || [];
    $$('input[name="duty"]', form).forEach((c) => (c.checked = duties.includes(c.value)));
  }

  function saveForm() {
    const form = $("#agreementForm");
    const data = {};
    FIELDS.forEach((k) => { const el = form.elements[k]; if (el && el.value !== "") data[k] = el.value; });
    data.duties = $$('input[name="duty"]:checked', form).map((c) => c.value);
    data.eshramDiscussed = form.elements.eshramDiscussed.checked;
    agreement = data;
    LS.set("aih_agreement", agreement);
    const note = $("#savedNote");
    note.hidden = false;
    clearTimeout(saveForm._t);
    saveForm._t = setTimeout(() => (note.hidden = true), 1500);
  }

  // Translate English day names typed in free text (e.g. "Monday – Saturday") into the target language.
  const DAY_RE = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;
  const localDays = (txt, t) => String(txt ?? "").replace(DAY_RE, (m) => t.days[m.toLowerCase()] || m);

  function docColumn(l) {
    const t = I18N[l], d = t.doc, a = agreement, B = d.blank;
    const v = (x) => (x !== undefined && x !== "" ? esc(x) : B);
    const duties = [...(a.duties || []).map((k) => t.duties[k]), a.dutiesOther].filter(Boolean).join(", ");
    const sched = a.workDays || a.startTime || a.endTime ? `${v(a.workDays && localDays(a.workDays, t))}, ${v(a.startTime)} – ${v(a.endTime)}` : B;
    const item = (label, val) => `<p class="doc-item"><b>${esc(label)}</b>${val}</p>`;
    return `
      <div class="doc-col" lang="${l}">
        <h2>${esc(d.title)}</h2>
        ${item(d.between, `${v(a.workerName)} ${esc(d.and)} ${v(a.employerName)}`)}
        ${item(d.at, v(a.address))}
        ${item(d.from, v(a.startDate))}
        ${item(d.dutiesL, duties ? esc(duties) : B)}
        ${item(d.scheduleL, sched)}
        ${item(d.dayOffL, a.dayOff ? esc(t.days[a.dayOff] || a.dayOff) : B)}
        ${item(d.payL, esc(d.payLine(a.pay || B, a.payDay || B, a.payMethod ? t.payMethods[a.payMethod] || a.payMethod : B)))}
        ${item(d.overtimeL, esc(d.overtimeLine(a.overtimeRate || B)))}
        ${item(d.leaveL, esc(d.leaveLine(a.paidLeave || B, a.sickLeave || B)))}
        ${item(d.raiseL, esc(d.raiseLine(a.raiseMonth ? t.months[a.raiseMonth] || a.raiseMonth : B)))}
        ${item(d.noticeL, esc(d.noticeLine(a.notice || B)))}
        ${a.otherTerms ? item(d.otherL, esc(a.otherTerms)) : ""}
        ${a.eshramDiscussed ? item(d.eshramL, esc(d.eshramLine)) : ""}
      </div>`;
  }

  function renderPreview() {
    const o = second(), E = I18N.en.doc, O = I18N[o].doc;
    const both = (k) => `${esc(E[k])} / <span lang="${o}">${esc(O[k])}</span>`;
    $("#printDoc").innerHTML = `
      <div class="doc-head">
        <h1>${esc(I18N.en.campaignName).toUpperCase()}</h1>
        <p>${esc(E.sub)} · <span lang="${o}">${esc(O.sub)}</span></p>
      </div>
      <div class="doc-cols">${docColumn("en")}${docColumn(o)}</div>
      <div class="doc-sign">
        <div>${both("signWorker")}</div>
        <div>${both("signEmployer")}</div>
        <div>${both("signDate")}</div>
      </div>
      <p class="doc-foot">${esc(E.sub)} — <span lang="${o}">${esc(O.sub)}</span></p>`;
    $("#sendWaBtn").href = waLink();
  }

  /* ---------------- For her: plain text, read aloud, WhatsApp ---------------- */
  function docLines(l) {
    const t = I18N[l], d = t.doc, a = agreement, B = "—";
    const v = (x) => (x !== undefined && x !== "" ? String(x) : B);
    const duties = [...(a.duties || []).map((k) => t.duties[k]), a.dutiesOther].filter(Boolean).join(", ");
    const lines = [
      d.title + ".",
      `${d.between}: ${v(a.workerName)} ${d.and} ${v(a.employerName)}.`,
      a.address ? `${d.at}: ${a.address}.` : "",
      a.startDate ? `${d.from}: ${a.startDate}.` : "",
      duties ? `${d.dutiesL}: ${duties}.` : "",
      (a.workDays || a.startTime) ? `${d.scheduleL}: ${v(a.workDays && localDays(a.workDays, t))}, ${v(a.startTime)} – ${v(a.endTime)}.` : "",
      a.dayOff ? `${d.dayOffL}: ${t.days[a.dayOff] || a.dayOff}.` : "",
      a.pay ? `${d.payL}: ${d.payLine(a.pay, v(a.payDay), a.payMethod ? t.payMethods[a.payMethod] || a.payMethod : B)}` : "",
      a.overtimeRate ? `${d.overtimeL}: ${d.overtimeLine(a.overtimeRate)}` : "",
      (a.paidLeave || a.sickLeave) ? `${d.leaveL}: ${d.leaveLine(v(a.paidLeave), v(a.sickLeave))}` : "",
      a.raiseMonth ? `${d.raiseL}: ${d.raiseLine(t.months[a.raiseMonth] || a.raiseMonth)}` : "",
      a.notice ? `${d.noticeL}: ${d.noticeLine(a.notice)}` : "",
      a.otherTerms ? `${d.otherL}: ${a.otherTerms}` : "",
      a.eshramDiscussed ? `${d.eshramL}: ${d.eshramLine}` : "",
      d.sub,
    ];
    return lines.filter(Boolean);
  }

  function waLink() {
    const text = [
      "*" + I18N[second()].waIntro + " / " + I18N.en.waIntro + "*",
      "",
      ...docLines(second()),
      "",
      "———",
      "",
      ...docLines("en"),
      "",
      shareUrl(),
    ].join("\n");
    let phone = String(agreement.workerPhone || "").replace(/\D/g, "");
    if (phone.length === 10) phone = "91" + phone; // Indian mobile without country code
    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  }

  let speakQueue = [];
  let reading = null; // language currently being read, or null
  function markPlaying(l) {
    reading = l;
    $$(".read-lang").forEach((b) => {
      const on = b.dataset.read === l;
      b.classList.toggle("playing", on);
      b.querySelector(".rl-ico").textContent = on ? "■" : "▶";
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function stopReading() {
    speakQueue = [];
    try { window.speechSynthesis && speechSynthesis.cancel(); } catch { /* ignore */ }
    markPlaying(null);
  }
  function toggleRead(l) {
    // Pressing the language that is playing stops it; pressing another switches.
    if (reading === l) { stopReading(); return; }
    readAloud(l);
  }
  const SPEECH_LANG = { en: "en-IN", kn: "kn-IN", hi: "hi-IN" };
  function findVoice(l) {
    try {
      const norm = (v) => v.lang.toLowerCase().replace("_", "-");
      const vs = speechSynthesis.getVoices().filter((v) => v.lang && norm(v).startsWith(l));
      // Rank voices: natural/neural voices (e.g. Edge "Online (Natural)", Google, Siri "Enhanced/Premium")
      // sound far better than the old built-in ones; an Indian variant (en-IN) is preferred for English.
      const score = (v) => {
        const n = v.name || "";
        let s = 0;
        if (/natural|neural/i.test(n)) s += 40;
        if (/online/i.test(n)) s += 20;
        if (/google/i.test(n)) s += 15;
        if (/premium|enhanced/i.test(n)) s += 15;
        if (norm(v) === SPEECH_LANG[l].toLowerCase()) s += 10;
        if (v.localService === false) s += 5;
        return s;
      };
      return vs.sort((a, b) => score(b) - score(a))[0] || null;
    } catch { return null; }
  }
  function readAloud(l) {
    const note = $("#voiceNote");
    note.hidden = true;
    track("read-aloud-" + l);
    if (!("speechSynthesis" in window)) { note.hidden = false; markPlaying(null); return; }
    stopReading();
    markPlaying(l);
    const voice = findVoice(l);
    if (l !== "en" && !voice) note.hidden = false; // still try: some phones speak the language without listing a voice
    // Short chunks: some browsers stop long utterances after ~15 seconds.
    speakQueue = docLines(l).flatMap((line) => line.split(/(?<=[.!?।])\s+/)).filter((x) => x.trim());
    const next = () => {
      if (reading !== l) return;
      if (!speakQueue.length) { markPlaying(null); return; }
      const u = new SpeechSynthesisUtterance(speakQueue.shift().replace(/[_—]+/g, " "));
      u.lang = SPEECH_LANG[l];
      if (voice) u.voice = voice;
      u.rate = 0.9;
      u.onend = next;
      u.onerror = (e) => { if (e && (e.error === "interrupted" || e.error === "canceled")) return; markPlaying(null); if (l !== "en") note.hidden = false; };
      speechSynthesis.speak(u);
    };
    next();
  }

  /* ---------------- Share ---------------- */
  function shareUrl() { return location.origin + location.pathname; }
  function renderShare() {
    const msg = `${T().shareMsg} ${shareUrl()}`;
    $("#shareMsg").textContent = msg;
    $("#waBtn").href = "https://wa.me/?text=" + encodeURIComponent(msg);
  }

  /* ---------------- Init ---------------- */
  function goHome() {
    stopReading();
    closeMenu();
    $("#app").hidden = true;
    $("#landing").hidden = false;
    window.scrollTo(0, 0);
  }

  function startApp() {
    track("start", true);
    LS.set("aih_seen", true);
    $("#landing").hidden = true;
    $("#app").hidden = false;
    show("chat");
  }

  function init() {
    applyI18n();
    addBot(T().chatHello);
    loadForm();

    $$(".lang-btn").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));
    $("#startBtn").addEventListener("click", startApp);
    $$(".nav-item").forEach((b) => b.addEventListener("click", () => show(b.dataset.view)));
    $("#menuBtn").addEventListener("click", openMenu);
    $("#menuClose").addEventListener("click", closeMenu);
    $("#scrim").addEventListener("click", closeMenu);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

    const input = $("#input");
    $("#composer").addEventListener("submit", (e) => { e.preventDefault(); const v = input.value; input.value = ""; input.style.height = ""; send(v); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#composer").requestSubmit(); } });
    input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 140) + "px"; });

    const form = $("#agreementForm");
    form.addEventListener("input", saveForm);
    form.addEventListener("change", saveForm);
    $("#previewBtn").addEventListener("click", () => { saveForm(); track("agreement-preview"); show("preview"); });
    $("#backBtn").addEventListener("click", () => show("agreement"));
    $("#printBtn").addEventListener("click", () => { track("agreement-print"); window.print(); });
    $("#sendWaBtn").addEventListener("click", () => track("agreement-whatsapp"));
    $("#waBtn").addEventListener("click", () => track("share-whatsapp"));
    $$('a[href^="https://eshram"]').forEach((a) => a.addEventListener("click", () => track("eshram-link")));
    $("#readBtn").addEventListener("click", () => {
      const box = $("#readLangs"), open = box.hidden;
      box.hidden = !open;
      $("#readBtn").setAttribute("aria-expanded", open ? "true" : "false");
      if (!open) { stopReading(); $("#voiceNote").hidden = true; }
    });
    $$(".read-lang").forEach((b) => b.addEventListener("click", () => toggleRead(b.dataset.read)));
    $("#sampleBtn").addEventListener("click", fillSample);
    try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => {}; } catch { /* no speech support */ }
    $("#clearBtn").addEventListener("click", () => {
      if (!confirm(T().clearConfirm)) return;
      agreement = {}; LS.del("aih_agreement"); form.reset(); renderLists(); fillSelects();
    });

    $("#copyBtn").addEventListener("click", async () => {
      track("share-copy-link");
      try { await navigator.clipboard.writeText(shareUrl()); } catch { /* clipboard unavailable */ }
      const b = $("#copyBtn"); b.textContent = T().copied; setTimeout(() => (b.textContent = T().copyLink), 1500);
    });

    // Every visit (QR or link) opens on the welcome screen; "Start" goes to the chat.
    $("#landing").hidden = false;
  }

  document.addEventListener("DOMContentLoaded", init);
})();
