// Charlie7 web interface. All work happens in web/worker.js.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* ---------------- language ---------------- */
const T = {
  en: {},
  tr: {
    skip: 'İçeriğe geç',
    tagline: 'Sinir ağı kullanmadan metin üretimi',
    pitch: 'Romeo şimdi ne derdi? Harf harf yazan bir dil modeli geliştirdim. Yazdığı herhangi bir harfe tıkla, onu hangi olasılıkla seçtiğini gör.',
    story: 'Cahit Karahan · Deney notları', related: 'OdyssNet deneyleri',
    tabWrite: 'Yaz', tabWhy: 'Neden bu harf?', tabZip: 'Sıkıştır', tabProof: 'Kanıt', tabHow: 'Nasıl çalışır',
    pro: 'Pro mod',
    step1: 'Okuyacağı metni seç',
    cShak: 'Shakespeare', cShakD: '1,1 MB oyun metni, klasik test verisi',
    cOtt: 'Osmanlı tarihi', cOttD: '2,6 MB Türkçe Vikipedi, 2024 verisi',
    cOwn: 'Kendi metnin', cOwnD: 'yapıştır ya da .txt bırak, cihazından çıkmaz',
    ownPh: 'Buraya birkaç sayfa metin yapıştır (ne kadar çok o kadar iyi: 100 KB ve üstü) ya da bir .txt dosyası bırak.',
    preset: 'Hazır ayar', pDefault: 'varsayılan (en iyi, 1 MB metin için ~200 MB)', pSmall: 'küçük (hızlı, hafif)', pLarge: 'büyük (daha çok uzman)', pKn: 'yalnız Kneser–Ney (karşılaştırma)',
    order: 'En uzun n-gram', matchLens: 'Eşleşme uzunlukları', limit: 'En fazla okunacak karakter',
    train: 'Öğret', trainIdle: 'Shakespeare için 10–20 saniye sürer. Her şey senin cihazında çalışır.',
    saveModel: 'Modeli kaydet', loadModel: 'Model yükle',
    step2: 'İlk satırı yaz',
    temp: 'Yaratıcılık', length: 'Uzunluk', maxCopy: 'En fazla kopya', seed: 'Tohum',
    generate: 'Yaz', stop: 'Durdur', copy: 'Metni kopyala',
    lgNew: 'modelin kendi kurduğu', lgCopy: 'okuduğu bir pasajı sürdürüyor (16+ karakter)', lgHover: 'Neden seçildiğini görmek için bir harfe tıkla.',
    outEmpty: '“Yaz”a bastığında seçtiğin metni okuyup ilk satırının devamını yazacak.',
    whyLead: 'Her tahmin, küçük ve okunabilir uzmanlar arasında bir oylama. Bir başlangıç yaz; kim neye oy verdi ve şu an kime ne kadar güveniliyor, gör.',
    explain: 'Sıradaki harfi açıkla', whyPred: 'Sırada ne var', whyExperts: 'Burada kime güveniliyor', whyCounts: 'Eğitimde bu bağlamdan sonra ne geldi', whyMatch: 'Hatırladığı pasajlar',
    zipLead: 'İyi tahmin eden bir model metni daha az bitle saklayabilir: her harf −log₂(olasılık) bit tutar. Charlie7 tahminlerini aritmetik kodlamayla kayıpsız bir sıkıştırıcıya çevirir. Önceden eğitim gerekmez, okurken öğrenir.',
    zipPick: 'Sıkıştırılacak dosya seç', zipSample: '200 KB Shakespeare ile dene', unzipPick: '.c7z dosyasını geri aç',
    zipIdle: 'Saniyede yaklaşık 40 KB. Dosyalar cihazında kalır.',
    method: 'Yöntem', size: 'Boyut', bpb: 'bayt başına bit',
    proofLead: 'İddialar herkesin kontrol edebileceği sayılar ister. Bu sayılar repodaki bench/run.js\'ten geliyor; nanoGPT\'nin karakter düzeyi Shakespeare testiyle aynı protokol.',
    liveH: 'Burada kendin kontrol et', liveP: 'Yukarıdaki "Öğret" ile varsayılan modele Shakespeare\'i öğret (ilk %90\'ı okur), sonra hiç görmediği son %10\'u puanla. İki kez puanlanır: eğitilmiş bir transformer gibi dondurulmuş olarak ve okurken öğrenerek.',
    liveBtn: 'Ayrılan %10\'u puanla',
    learnPrompt: 'Yazdığım metinden öğren', learnHint: 'Verdiğin başlangıçtan öğrendiğini saklar. Kendi yazdığından asla öğrenmez.',
    forget: 'Metnimi unut',
    foot: 'Bu sayfa yapılırken hiçbir sinir ağı eğitilmedi.',
  },
};
// English strings live in the HTML; collect them once.
for (const el of $$('[data-i18n]')) T.en[el.dataset.i18n] = el.textContent;
for (const el of $$('[data-i18n-ph]')) T.en[el.dataset.i18nPh] = el.placeholder;
Object.assign(T.en, {
  changedSource: 'The previous model is still active. Press Teach it to replace it with this source.',
  reading: 'Downloading the text…', learning: 'Reading', learned: 'Learned', chars: 'characters',
  bitsWhile: 'bits per character while learning', memory: 'memory', ready: 'Ready. Press Write.', sec: 's',
  needText: 'Paste or drop some text first (at least a few hundred characters).',
  copied: 'Copied to the clipboard.', prob: 'Probability when chosen', copyLen: 'Continues a passage it read',
  chars2: 'characters', novel: 'Not copied: the experts put it together.', explainHere: 'Explain this point',
  noMatch: 'No earlier passage matches the last few characters.', matchLen: 'matched', nextWas: 'next there was',
  reliability: 'reliability of matches this long', longest: 'Longest context seen in training', counts: 'counts',
  none: 'none', compressing: 'Compressing', verifying: 'Checking the round trip', restoring: 'Restoring',
  verified: 'Round trip verified: restored file is byte-for-byte identical.', original: 'Original',
  gzipBrowser: 'gzip (your browser)', download: 'Download', restored: 'Restored', downloadFile: 'Download file',
  proofFail: 'Could not load bench/results/results.json. See BENCHMARKS.md in the repository.',
  lmH: 'Language modelling: Tiny Shakespeare, held-out 10%', lmNote: 'bits per character, lower is better. "Static": the model is frozen after training, like a trained transformer at test time. "Adaptive": it keeps learning while it reads the test text (dynamic evaluation), reported separately because it is a different setting. The nanoGPT figure is its published best validation loss (1.4697 nats), not re-run here.',
  lrH: 'Long-range memory: a 300-character passage repeated after N characters', lrNote: 'bits per character on the second appearance. Near 0 means it remembered. A transformer with a 256-character window cannot see further back than 256 characters.',
  zH: 'Compression', genH: 'Originality of generated text', genNote: 'share of 20 and 40 character windows of generated text found word for word in the training text.',
  model: 'Model', bpc: 'bits/char', distance: 'Distance', first: 'first time', second: 'second time',
  liveRun: 'Scoring 111,540 unseen characters…', liveNeedShak: 'Teach it Shakespeare first.',
  liveResult: (r, p) => `${r.bitsPerChar.toFixed(4)} bits per character (${(r.bitsPerChar * Math.LN2).toFixed(4)} nats) on ${r.symbols.toLocaleString()} unseen characters, preset "${p}", in ${r.seconds.toFixed(1)} s.`,
  smallChosen: 'This device has limited memory, so the "small" preset was chosen. Pro mode lets you change it.',
  liveFrozen: 'Frozen (like a trained transformer)', liveAdaptive: 'Learning while it reads', liveNano: 'nanoGPT "baby GPT" (published)',
  liveDone: (n, p, sec) => `${n.toLocaleString('en-US')} unseen characters, preset "${p}", ${sec.toFixed(1)} s.`,
  liveAgain: 'It has now read the held-out text, so a new score would not be fair. Press "Teach it" to test again.',
  liveYours: (n) => `It also learned ${n.toLocaleString('en-US')} characters of your own text, which can move the score a little.`,
  yoursLearned: (n) => `+ ${n.toLocaleString('en-US')} characters from your text`,
  learnedNow: (n, b) => `Learned ${n.toLocaleString('en-US')} characters from your text (${b.toFixed(2)} bits per character: the lower, the more familiar it was).`,
  forgetFile: 'This model came from a file. Load the file again to forget your text.',
  stopped: 'Stopped.', bigSave: 'Model files are large (often 100+ MB).', loaded: 'Model loaded.',
  tokS: 'characters per second',
});
Object.assign(T.tr, {
  changedSource: 'Önceki model hâlâ etkin. Yeni metne geçmek için “Öğret”e bas.',
  reading: 'Metin indiriliyor…', learning: 'Okunuyor', learned: 'Öğrendi', chars: 'karakter',
  bitsWhile: 'öğrenirken karakter başına bit', memory: 'bellek', ready: 'Hazır. Yaz\'a bas.', sec: 'sn',
  needText: 'Önce biraz metin yapıştır ya da bırak (en az birkaç yüz karakter).',
  copied: 'Panoya kopyalandı.', prob: 'Seçildiğindeki olasılığı', copyLen: 'Okuduğu bir pasajı sürdürüyor',
  chars2: 'karakter', novel: 'Kopya değil: uzmanlar birlikte kurdu.', explainHere: 'Bu noktayı açıkla',
  noMatch: 'Son birkaç karakteri tutan daha önceki bir pasaj yok.', matchLen: 'eşleşen', nextWas: 'sonrasında gelen',
  reliability: 'bu uzunluktaki eşleşmelerin isabeti', longest: 'Eğitimde görülen en uzun bağlam', counts: 'sayım',
  none: 'yok', compressing: 'Sıkıştırılıyor', verifying: 'Geri açma kontrol ediliyor', restoring: 'Geri açılıyor',
  verified: 'Geri açma doğrulandı: dosya bayt bayt aynı.', original: 'Orijinal',
  gzipBrowser: 'gzip (tarayıcın)', download: 'İndir', restored: 'Geri açıldı', downloadFile: 'Dosyayı indir',
  proofFail: 'bench/results/results.json yüklenemedi. Repodaki BENCHMARKS.md\'ye bak.',
  lmH: 'Dil modelleme: Tiny Shakespeare, ayrılmış %10', lmNote: 'karakter başına bit, düşük olan iyi. "Statik": model eğitimden sonra dondurulur, test anındaki eğitilmiş bir transformer gibi. "Uyarlanır": test metnini okurken öğrenmeye devam eder (dinamik değerlendirme); farklı bir ayar olduğu için ayrı veriliyor. nanoGPT değeri yayımlanmış en iyi doğrulama kaybı (1,4697 nat), burada yeniden koşulmadı.',
  lrH: 'Uzun menzilli hafıza: 300 karakterlik bir pasaj N karakter sonra tekrar ediyor', lrNote: 'ikinci geçişte karakter başına bit. 0\'a yakınsa hatırlamış demektir. 256 karakterlik penceresi olan bir transformer 256 karakterden geriyi göremez.',
  zH: 'Sıkıştırma', genH: 'Üretilen metnin özgünlüğü', genNote: 'üretilen metindeki 20 ve 40 karakterlik pencerelerden eğitim metninde birebir bulunanların oranı.',
  model: 'Model', bpc: 'bit/karakter', distance: 'Mesafe', first: 'ilk geçiş', second: 'ikinci geçiş',
  liveRun: 'Görülmemiş 111.540 karakter puanlanıyor…', liveNeedShak: 'Önce Shakespeare\'i öğret.',
  liveResult: (r, p) => `Görülmemiş ${r.symbols.toLocaleString('tr-TR')} karakterde karakter başına ${dec(r.bitsPerChar, 4)} bit (${dec(r.bitsPerChar * Math.LN2, 4)} nat), "${p}" ayarı, ${dec(r.seconds, 1)} sn.`,
  smallChosen: 'Bu cihazın belleği sınırlı, o yüzden "küçük" ayar seçildi. Pro modda değiştirebilirsin.',
  liveFrozen: 'Dondurulmuş (eğitilmiş bir transformer gibi)', liveAdaptive: 'Okurken öğrenerek', liveNano: 'nanoGPT "baby GPT" (yayımlanmış)',
  liveDone: (n, p, sec) => `Görülmemiş ${n.toLocaleString('tr-TR')} karakter, "${p}" ayarı, ${dec(sec, 1)} sn.`,
  liveAgain: 'Ayrılan metni artık okudu, yeni bir puan adil olmaz. Tekrar denemek için "Öğret"e bas.',
  liveYours: (n) => `Senin metninden de ${n.toLocaleString('tr-TR')} karakter öğrendi; bu, puanı biraz oynatabilir.`,
  yoursLearned: (n) => `+ senin metninden ${n.toLocaleString('tr-TR')} karakter`,
  learnedNow: (n, b) => `Senin metninden ${n.toLocaleString('tr-TR')} karakter öğrendi (karakter başına ${dec(b, 2)} bit: ne kadar düşükse o kadar tanıdıktı).`,
  forgetFile: 'Bu model bir dosyadan geldi. Metnini unutması için dosyayı yeniden yükle.',
  stopped: 'Durduruldu.', bigSave: 'Model dosyaları büyüktür (çoğu zaman 100+ MB).', loaded: 'Model yüklendi.',
  tokS: 'karakter/saniye',
});
function readSetting(key) { try { return localStorage.getItem(key); } catch { return null; } }
function saveSetting(key, value) { try { localStorage.setItem(key, value); } catch {} }
function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#theme').setAttribute('aria-pressed', String(dark));
  $('meta[name=theme-color]').content = dark ? '#191916' : '#f8f7f2';
}
setTheme(readSetting('c7.theme') === 'dark');
$('#theme').onclick = () => {
  setTheme(document.documentElement.dataset.theme !== 'dark');
  saveSetting('c7.theme', document.documentElement.dataset.theme);
};
const savedLanguage = readSetting('c7.lang');
let lang = ['tr', 'en'].includes(savedLanguage) ? savedLanguage : ((navigator.language || '').toLowerCase().startsWith('tr') ? 'tr' : 'en');
const t = (k) => (T[lang][k] ?? T.en[k] ?? k);
const loc = () => (lang === 'tr' ? 'tr-TR' : 'en-US');
/** A number with d decimals in the page language (Turkish uses a decimal comma). */
const dec = (x, d) => Number(x).toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false });
function applyLang() {
  document.documentElement.lang = lang;
  const tr = lang === 'tr';
  $('#creator').href = 'https://theomgdev.github.io/' + (tr ? 'tr/' : '');
  $('#case').href = 'https://theomgdev.github.io/' + (tr ? 'tr/projeler/' : 'projects/') + 'charlie7/';
  $('#theme').setAttribute('aria-label', tr ? 'Koyu tema' : 'Dark mode');
  $('#prompt').setAttribute('aria-label', tr ? 'İlk satır' : 'Opening line');
  $('#ownText').setAttribute('aria-label', t('cOwn'));
  $('.tabs').setAttribute('aria-label', tr ? 'Bölümler' : 'Sections');
  $('.corpora').setAttribute('aria-label', t('step1'));
  $('.switch').title = tr ? 'Tüm ayarları göster' : 'Show every setting';
  for (const el of $$('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of $$('[data-i18n-ph]')) el.placeholder = t(el.dataset.i18nPh);
  for (const el of $$('[data-lang]')) el.hidden = el.dataset.lang !== lang;
  $('#lang').textContent = lang === 'tr' ? 'EN' : 'TR';
  if (trainMsgFn) $('#trainMsg').textContent = trainMsgFn();
  if (liveFn) $('#liveOut').textContent = liveFn();
  if (proofData) renderProof(proofData);
}
let trainMsgFn = null, liveFn = null;
function setTrainMsg(fn) { trainMsgFn = fn; $('#trainMsg').textContent = fn ? fn() : ''; }
let trainMsgBase = null;
function setTrainedMsg(fn) {
  trainMsgBase = fn;
  setTrainMsg(() => trainMsgBase() + (yoursLearned ? ` ${t('yoursLearned')(yoursLearned)}.` : ''));
}
$('#lang').onclick = () => { lang = lang === 'tr' ? 'en' : 'tr'; saveSetting('c7.lang', lang); applyLang(); };

/* ---------------- small helpers ---------------- */
function toast(msg, err = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast' + (err ? ' err' : '');
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), err ? 6000 : 2800);
}
const fmtBytes = (n) => (n >= 1e6 ? dec(n / 1e6, 2) + ' MB' : n >= 1e3 ? dec(n / 1e3, 1) + ' KB' : n + ' B');
const pctOf = (n, d) => (lang === 'tr' ? '%' + dec(n, d) : dec(n, d) + '%');
/** A copied-window percentage from the benchmark file. */
const cp = (v) => pctOf(Number(v), Number(v) % 1 ? 1 : 0);
const pct = (p) => (p >= 0.995 ? pctOf(100, 0) : p >= 0.1 ? pctOf(p * 100, 1) : pctOf(p * 100, 2));
const showChar = (c) => (c === '\n' ? '⏎' : c === ' ' ? '␣' : c === '\t' ? '⇥' : c);
function download(bytes, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function esc(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

/* ---------------- tabs + pro mode ---------------- */
function selectTab(id) {
  for (const b of $$('.tabs [role=tab]')) {
    const on = b.id === id;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
    $('#' + b.getAttribute('aria-controls')).hidden = !on;
  }
  $('#intro').hidden = id !== 'tab-write';
  $('.model').hidden = id === 'tab-how' || id === 'tab-zip';
  if (id === 'tab-proof') loadProof();
  history.replaceState(null, '', '#' + id.slice(4));
}
for (const b of $$('.tabs [role=tab]')) {
  b.onclick = () => { selectTab(b.id); window.scrollTo(0,0); };
  b.onkeydown = (e) => {
    const tabs = $$('.tabs [role=tab]');
    const i = tabs.indexOf(b);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      n.focus(); selectTab(n.id);
    }
  };
}
const pro = $('#pro');
pro.checked = readSetting('c7.pro') === '1';
const applyPro = () => document.body.classList.toggle('pro', pro.checked);
pro.onchange = () => { saveSetting('c7.pro', pro.checked ? '1' : '0'); applyPro(); };
applyPro();

/* ---------------- worker ---------------- */
const worker = new Worker(new URL('./worker.js' + new URL(import.meta.url).search, import.meta.url), { type: 'module' });
const waiters = {};
const once = (type) => new Promise((res) => (waiters[type] = res));
let trainedCorpus = null;
let trainedPreset = null;
let lastLearnedPrompt = null;
let yoursLearned = 0; // characters learned from the user's own prompts
let heldOutRead = false; // the held-out text has been learned (adaptive score)
let genId = 0;
let tokens = [];
let promptUsed = '';

worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'error') {
    toast(m.message, true);
    busy(false);
    for (const k of Object.keys(waiters)) { waiters[k]({ error: m.message }); delete waiters[k]; }
    return;
  }
  if (m.type === 'progress') return onProgress(m);
  if (m.type === 'tokens') return m.id === genId && appendTokens(m.tokens);
  const w = waiters[m.type];
  if (w) { delete waiters[m.type]; w(m); }
};

/* ---------------- corpora ---------------- */
const SOURCES = {
  shakespeare: { url: 'bench/data/tinyshakespeare.txt', prompt: 'ROMEO:\n', heldOut: 0.1 },
  ottoman: { url: 'DATA/ottoman_wikipedia.txt', prompt: 'Osmanlı İmparatorluğu', clean: true },
};
const cache = {};

// Wikipedia markup → readable prose (templates, tables, refs and links removed).
function cleanWiki(s) {
  s = s.replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  // Drop {{templates}}, nested ones included. A template left unclosed in the source would
  // otherwise swallow everything after it, so one that does not close within 20k chars is skipped.
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{' && s[i + 1] === '{') {
      let depth = 0, j = i, end = -1;
      for (const stop = Math.min(s.length, i + 20000); j < stop; j++) {
        if (s[j] === '{' && s[j + 1] === '{') { depth++; j++; } else if (s[j] === '}' && s[j + 1] === '}') { j++; if (--depth === 0) { end = j; break; } }
      }
      i = end >= 0 ? end : i + 1;
      continue;
    }
    out += s[i];
  }
  return out
    .replace(/\{\|[\s\S]*?\|\}/g, '')
    .replace(/\[\[(?:Dosya|File|Resim|Image|Kategori|Category):[^\]]*(?:\[\[[^\]]*\]\][^\]]*)*\]\]/gi, '')
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:[^\s\]]+ ?([^\]]*)\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/'''?/g, '')
    .replace(/^[|!*#:;].*$/gm, '')
    .replace(/^=+\s*(.*?)\s*=+$/gm, '\n$1\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}

async function getText(kind) {
  if (kind === 'own') {
    const s = $('#ownText').value;
    if (s.length < 200) throw new Error(t('needText'));
    return { text: s };
  }
  const src = SOURCES[kind];
  if (!cache[kind]) {
    const r = await fetch(src.url);
    if (!r.ok) throw new Error(`${src.url}: ${r.status}`);
    let s = await r.text();
    if (src.clean) s = cleanWiki(s);
    cache[kind] = s;
  }
  const all = cache[kind];
  if (src.heldOut) {
    const cut = Math.floor(all.length * (1 - src.heldOut));
    return { text: all.slice(0, cut), held: all.slice(cut) };
  }
  return { text: all };
}

let promptTouched = false;
$('#prompt').addEventListener('input', () => (promptTouched = true));
for (const r of $$('input[name=corpus]')) {
  r.onchange = () => {
    $('#own').hidden = r.value !== 'own' || !r.checked;
    if (trainedCorpus && r.value !== trainedCorpus) setTrainMsg(() => t('changedSource'));
    else if (trainMsgBase) setTrainedMsg(trainMsgBase);
    else if (!trainedCorpus) setTrainMsg(() => t('trainIdle'));
    if (!promptTouched && SOURCES[r.value]) $('#prompt').value = SOURCES[r.value].prompt;
  };
}
$('#ownFile').onchange = async (e) => {
  const f = e.target.files[0];
  if (f) $('#ownText').value = await f.text();
};
$('#own').addEventListener('dragover', (e) => e.preventDefault());
$('#own').addEventListener('drop', async (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) $('#ownText').value = await f.text();
});

// pick a lighter preset on small devices
const lowMem = (navigator.deviceMemory && navigator.deviceMemory <= 4) || /Android|iPhone|iPad/i.test(navigator.userAgent);
if (lowMem) $('#preset').value = 'small';

function modelOptions() {
  const o = { preset: $('#preset').value };
  const order = parseInt($('#order').value, 10);
  if (order > 0) o.order = order;
  const ml = $('#matchLens').value.split(',').map((x) => parseInt(x, 10)).filter((x) => x > 0);
  if (ml.length) o.matchMinLens = ml;
  return o;
}

/* ---------------- training ---------------- */
let isBusy = false;
function busy(on) {
  isBusy = on;
  $('#train').disabled = on;
  for (const radio of $$('input[name=corpus]')) radio.disabled = on;
  const ready = !on && !!trainedCorpus;
  for (const id of ['why', 'save', 'liveEval']) $('#' + id).disabled = !ready;
  $('#generate').disabled = on; // untrained: Write teaches first
  $('#stop').disabled = !on || !generating;
}
let trainStart = 0;
function onProgress(m) {
  $('#bar').style.width = (m.frac * 100).toFixed(1) + '%';
  const rate = m.symbols / Math.max(0.001, m.seconds);
  $('#trainMsg').textContent = `${t('learning')} ${m.symbols.toLocaleString(loc())} ${t('chars')} · ${dec(m.bitsPerSymbol, 3)} ${t('bitsWhile')} · ${Math.round(rate).toLocaleString(loc())}/s`;
}

async function doTrain() {
  const kind = $('input[name=corpus]:checked').value;
  busy(true);
  $('#bar').style.width = '0%';
  setTrainMsg(() => t('reading'));
  let data;
  try { data = await getText(kind); } catch (err) { toast(err.message, true); busy(false); setTrainMsg(null); return false; }
  let text = data.text;
  const limit = parseInt($('#limit').value, 10);
  if (limit > 0) text = text.slice(0, limit);
  const opts = modelOptions();
  if (kind === 'shakespeare') opts.extraChars = ''; // same 65-symbol vocabulary as the benchmark
  trainStart = performance.now();
  worker.postMessage({ type: 'train', text, options: opts });
  const m = await once('trained');
  if (m.error) return false;
  trainedCorpus = kind;
  trainedPreset = opts.preset;
  heldOut = data.held || null;
  const s = m.stats;
  $('#bar').style.width = '100%';
  yoursLearned = 0; lastLearnedPrompt = null; heldOutRead = false; $('#forget').hidden = true;
  liveFn = null; $('#liveOut').textContent = ''; $('#liveTable').innerHTML = '';
  setTrainedMsg(() => `${t('learned')}: ${s.trainedSymbols.toLocaleString(loc())} ${t('chars')}, ${dec(m.result.seconds, 1)} ${t('sec')} · ${dec(s.trainBitsPerSymbol, 3)} ${t('bitsWhile')} · ${t('memory')} ${fmtBytes(s.memoryBytes)}. ${t('ready')}`);
  busy(false);
  if (lowMem && opts.preset === 'small' && !pro.checked) toast(t('smallChosen'));
  return true;
}
$('#train').onclick = doTrain;
let heldOut = null;

/* ---------------- generation ---------------- */
let generating = false;
const out = $('#out');
$('#temperature').oninput = (e) => ($('#tempOut').value = Number(e.target.value).toFixed(2));

function genOptions() {
  const num = (id, d) => { const v = parseFloat($('#' + id).value); return Number.isFinite(v) ? v : d; };
  const o = {
    length: pro.checked ? Math.max(1, num('length', 600)) : 600,
    temperature: num('temperature', 0.8),
    learnPrompt: $('#learnPrompt').checked,
  };
  if (pro.checked) {
    o.topK = num('topK', 0); o.topP = num('topP', 1); o.minP = num('minP', 0); o.maxCopy = num('maxCopy', 0);
    const seed = parseInt($('#seed').value, 10);
    if (Number.isFinite(seed)) o.seed = seed;
  }
  return o;
}

let cursorEl = null;
function appendTokens(list) {
  const frag = document.createDocumentFragment();
  for (const tk of list) {
    const i = tokens.length;
    tokens.push(tk);
    const s = document.createElement('span');
    s.className = 't' + (tk.copied >= 16 ? ' c' : '');
    s.dataset.i = i;
    s.textContent = tk.token;
    frag.append(s);
  }
  out.insertBefore(frag, cursorEl);
  const nearBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 80;
  if (nearBottom) out.scrollTop = out.scrollHeight;
}

$('#generate').onclick = async () => {
  if (generating || isBusy) return;
  if (!trainedCorpus && !(await doTrain())) return;
  const prompt = $('#prompt').value;
  promptUsed = prompt;
  tokens = [];
  out.textContent = '';
  const p = document.createElement('span');
  p.className = 'p';
  p.textContent = prompt;
  cursorEl = document.createElement('span');
  cursorEl.className = 'cursor';
  out.append(p, cursorEl);
  generating = true;
  busy(true);
  const id = ++genId;
  const t0 = performance.now();
  const opts = genOptions();
  // Learning the same beginning twice would count it twice: learn each new beginning once.
  if (opts.learnPrompt && prompt === lastLearnedPrompt) opts.learnPrompt = false;
  if (opts.learnPrompt) lastLearnedPrompt = prompt;
  worker.postMessage({ type: 'generate', prompt, opts, id });
  const m = await once('gen-done');
  generating = false;
  cursorEl.remove(); cursorEl = null;
  busy(false);
  $('#copy').disabled = false;
  const sec = (performance.now() - t0) / 1000;
  if (m.learned && m.learned.symbols) {
    yoursLearned += m.learned.symbols;
    $('#forget').hidden = false;
    if (trainMsgFn) $('#trainMsg').textContent = trainMsgFn();
    toast(t('learnedNow')(m.learned.symbols, m.learned.bitsPerSymbol));
  } else if (m.stopped) toast(t('stopped'));
  else if (pro.checked) toast(`${tokens.length} ${t('chars')} · ${Math.round(tokens.length / sec)} ${t('tokS')}`);
};
$('#stop').onclick = () => worker.postMessage({ type: 'stop' });
// Forgetting = reading the original text again from scratch (counts cannot be un-counted).
$('#forget').onclick = async () => {
  if (isBusy) return;
  if (trainedCorpus === 'file') { toast(t('forgetFile')); return; }
  const radio = $(`input[name=corpus][value="${trainedCorpus}"]`);
  if (radio) radio.checked = true;
  await doTrain();
};
$('#prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!$('#generate').disabled) $('#generate').click(); }
});
$('#copy').onclick = async () => {
  const s = promptUsed + tokens.map((x) => x.token).join('');
  try { await navigator.clipboard.writeText(s); toast(t('copied')); } catch { toast('Clipboard is not available here.', true); }
};

/* token popover */
const tip = $('#tip');
out.addEventListener('click', (e) => {
  const s = e.target.closest('span.t');
  if (!s) return;
  const i = +s.dataset.i;
  const tk = tokens[i];
  const r = s.getBoundingClientRect();
  tip.innerHTML = `<button class="x" aria-label="Close">×</button>
    <h4>“${esc(showChar(tk.token))}”</h4>
    <div>${t('prob')}: <b>${pct(tk.prob)}</b></div>
    <div>${tk.copied >= 1 ? `${t('copyLen')}: <b>${tk.copied}</b> ${t('chars2')}` : t('novel')}</div>
    <p><button id="tipExplain">${t('explainHere')}</button></p>`;
  tip.hidden = false;
  const x = Math.min(window.innerWidth - tip.offsetWidth - 12, Math.max(12, r.left - 20));
  const below = r.bottom + 8 + tip.offsetHeight < window.innerHeight;
  tip.style.left = x + 'px';
  tip.style.top = (below ? r.bottom + 8 : r.top - tip.offsetHeight - 8) + 'px';
  $('.x', tip).onclick = () => (tip.hidden = true);
  $('#tipExplain').onclick = () => {
    tip.hidden = true;
    const ctx = promptUsed + tokens.slice(0, i).map((x) => x.token).join('');
    $('#whyCtx').value = ctx.slice(-120);
    selectTab('tab-why');
    $('#whyCtx').focus();
    $('#whyCtx').scrollIntoView({block:'center'});
    explain();
  };
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') tip.hidden = true; });
document.addEventListener('click', (e) => { if (!tip.hidden && !tip.contains(e.target) && !e.target.closest('span.t')) tip.hidden = true; });

/* ---------------- explain ---------------- */
function bars(el, rows, fmt = pct) {
  const max = Math.max(...rows.map((r) => r.v), 1e-9);
  el.innerHTML = rows.map((r, i) => `<div class="row${i === 0 ? ' top' : ''}"><span class="k" title="${esc(r.title || r.k)}">${esc(r.k)}</span><span class="track"><i style="width:${(r.v / max * 100).toFixed(1)}%"></i></span><span class="v">${fmt(r.v)}</span></div>`).join('');
}
const EXPERT_NAMES = {
  en: { kn: 'n-gram', match: 'match ≥', 'chain:word': 'word chain', 'chain:sparse': 'skip-1 chain', 'chain:line': 'line chain', 'chain:fold': 'lowercase chain', skip: 'distance vote (v0)' },
  tr: { kn: 'n-gram', match: 'eşleşme ≥', 'chain:word': 'kelime zinciri', 'chain:sparse': 'atlamalı zincir', 'chain:line': 'satır zinciri', 'chain:fold': 'küçük harf zinciri', skip: 'mesafe oyu (v0)' },
};
function expertLabel(name) {
  const N = EXPERT_NAMES[lang];
  if (name.startsWith('kn')) return `${N.kn} ${name.slice(2)}`;
  if (name.startsWith('match')) return `${N.match}${name.slice(5)}`;
  return N[name] || name;
}
async function explain() {
  if ($('#why').disabled && !trainedCorpus) return;
  worker.postMessage({ type: 'explain', context: $('#whyCtx').value });
  const m = await once('explained');
  if (m.error) return;
  const r = m.result;
  bars($('#whyPreds'), r.predictions.map((p) => ({ k: showChar(p.token), v: p.prob })));
  bars($('#whyExp'), [...r.experts].sort((a, b) => b.weight - a.weight).slice(0, 10).map((x) => ({ k: expertLabel(x.name), title: x.name, v: x.weight })));
  $('#whyCounts').innerHTML = `<p class="muted">${t('longest')}: <b>${r.knOrder}</b> ${t('chars2')}${r.knOrder ? ` (“${esc(r.context.slice(-r.knOrder).replace(/\n/g, '⏎'))}”)` : ''}</p>` +
    (r.knCounts.length ? `<div class="chips">${r.knCounts.map((c) => `<span class="chip">${esc(showChar(c.token))} × ${c.count}</span>`).join('')}</div>` : `<p class="muted">${t('none')}</p>`);
  const ms = r.matches.filter((x) => x.length > 0);
  $('#whyMatch').innerHTML = ms.length ? ms.map((x) => `<p class="muted">${t('matchLen')} ${x.length} ${t('chars2')} · ${t('nextWas')} “${esc(showChar(x.next))}” · ${t('reliability')} ${pct(x.reliability)}</p>
    <div class="snip">…${esc(x.before)}<b>${esc(x.after.slice(0, 1))}</b>${esc(x.after.slice(1))}…</div>`).join('') : `<p class="muted">${t('noMatch')}</p>`;
}
$('#why').onclick = explain;
$('#whyCtx').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('#why').disabled) explain(); });

/* ---------------- save / load ---------------- */
$('#save').onclick = async () => {
  toast(t('bigSave'));
  worker.postMessage({ type: 'save' });
  const m = await once('saved');
  if (!m.error) download(m.bytes, `charlie7-${trainedCorpus || 'model'}.c7m`);
};
$('#load').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  busy(true);
  const bytes = new Uint8Array(await f.arrayBuffer());
  worker.postMessage({ type: 'load', bytes }, [bytes.buffer]);
  const m = await once('trained');
  if (m.error) return;
  trainedCorpus = 'file';
  yoursLearned = 0; lastLearnedPrompt = null; heldOutRead = false; $('#forget').hidden = true;
  setTrainedMsg(() => `${t('loaded')} ${m.stats.trainedSymbols.toLocaleString(loc())} ${t('chars')} · ${t('memory')} ${fmtBytes(m.stats.memoryBytes)}`);
  busy(false);
};

/* ---------------- compression ---------------- */
let zworker = null;
function zjob(msg, label) {
  if (!zworker) zworker = new Worker(new URL('./worker.js' + new URL(import.meta.url).search, import.meta.url), { type: 'module' });
  return new Promise((res) => {
    zworker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'zprogress') {
        $('#zbar').style.width = (m.frac * 100).toFixed(1) + '%';
        $('#zipMsg').textContent = `${label}… ${(m.frac * 100).toFixed(0)}%`;
      } else if (m.type === 'error') { toast(m.message, true); res(null); } else res(m);
    };
    zworker.postMessage(msg, msg.bytes ? [msg.bytes.buffer] : []);
  });
}
async function gzipSize(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return (await new Response(s).arrayBuffer()).byteLength;
}
function zipRow(name, size, total, action) {
  const tr = document.createElement('tr');
  if (name.startsWith('Charlie7')) tr.className = 'me';
  tr.innerHTML = `<td>${esc(name)}</td><td class="num">${fmtBytes(size)}</td><td class="num">${total ? dec(size * 8 / total, 3) : '–'}</td><td></td>`;
  if (action) tr.lastChild.append(action);
  return tr;
}
let zipBusy = false;
async function compressBytes(bytes, name) {
  if (zipBusy) return;
  zipBusy = true;
  const table = $('#zipTable');
  const body = $('tbody', table);
  body.textContent = '';
  table.hidden = true;
  const gz = await gzipSize(bytes);
  const orig = bytes.length;
  const m = await zjob({ type: 'compress', bytes: bytes.slice() }, t('compressing'));
  if (!m) { zipBusy = false; return; }
  const packed = m.bytes;
  const v = await zjob({ type: 'decompress', bytes: packed.slice() }, t('verifying'));
  const same = v && v.bytes.length === orig && v.bytes.every((b, i) => b === bytes[i]);
  const btn = document.createElement('button');
  btn.textContent = t('download');
  btn.onclick = () => download(packed, name + '.c7z');
  body.append(zipRow(t('original'), orig, orig));
  if (gz) body.append(zipRow(t('gzipBrowser'), gz, orig));
  body.append(zipRow('Charlie7', packed.length, orig, btn));
  table.hidden = false;
  $('#zbar').style.width = '100%';
  $('#zipMsg').textContent = `${same ? '✓ ' + t('verified') : '✗'} (${dec(m.seconds, 1)} ${t('sec')})`;
  zipBusy = false;
}
$('#zipFile').onchange = async (e) => {
  const f = e.target.files[0];
  if (f) compressBytes(new Uint8Array(await f.arrayBuffer()), f.name);
  e.target.value = '';
};
$('#zipSample').onclick = async () => {
  const r = await fetch(SOURCES.shakespeare.url);
  const b = new Uint8Array(await r.arrayBuffer()).slice(0, 200000);
  compressBytes(b, 'shakespeare-200k.txt');
};
$('#unzipFile').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const m = await zjob({ type: 'decompress', bytes: new Uint8Array(await f.arrayBuffer()) }, t('restoring'));
  e.target.value = '';
  if (!m) return;
  $('#zbar').style.width = '100%';
  $('#zipMsg').textContent = `${t('restored')}: ${fmtBytes(m.bytes.length)} (${dec(m.seconds, 1)} ${t('sec')})`;
  download(m.bytes, f.name.replace(/\.c7z$/, '') || 'restored.bin');
};

/* ---------------- proof ---------------- */
let proofData = null;
async function loadProof() {
  if (proofData) return;
  try {
    const r = await fetch('bench/results/results.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    proofData = await r.json();
    renderProof(proofData);
  } catch {
    $('#proof').innerHTML = `<p class="muted">${t('proofFail')}</p>`;
  }
}
function barTable(caption, rows, unit, best) {
  const max = Math.max(...rows.map((r) => r.v));
  return `<table class="results"><caption>${esc(caption)}</caption><thead><tr><th>${t('model')}</th><th class="num">${unit}</th><th class="barcell"></th></tr></thead><tbody>` +
    rows.map((r) => `<tr class="${r.cls || ''}"><td>${esc(r.k)}</td><td class="num">${dec(r.v, r.d ?? 4)}</td><td class="barcell"><i style="width:${(r.v / max * 100).toFixed(1)}%"></i></td></tr>`).join('') + '</tbody></table>';
}
const TR_LABELS = [
  [/, static$/, ', statik'], [/, adaptive$/, ', uyarlanır'], [/\(published, not run here\)/, '(yayımlanmış, burada koşulmadı)'],
  [/^Markov chain, order (\d+)/, 'Markov zinciri, derece $1'], [/^Kneser–Ney order (\d+)/, 'Kneser–Ney derece $1'],
  [/idea \(2024\): distance vote, (\d+) chars/, 'fikri (2024): mesafe oylaması, $1 karakter'], [/^Uniform/, 'Tekdüze'],
  [/^temperature/, 'sıcaklık'], [/\(English plays\)/, '(İngilizce oyunlar)'], [/\(Turkish wiki markup\)/, '(Türkçe viki biçimi)'],
];
const L = (s) => (lang === 'tr' ? TR_LABELS.reduce((a, [re, to]) => a.replace(re, to), s) : s);
function renderProof(d) {
  let h = '';
  if (d.languageModelling) {
    const rows = d.languageModelling.filter((r) => r.kind !== 'reference').map((r) => ({
      k: L(r.name), v: r.bitsPerChar, cls: r.kind === 'cited' ? 'cited' : r.name.startsWith('Charlie7 2.0 (default)') ? 'me' : '',
    }));
    h += barTable(t('lmH'), rows, t('bpc'));
    h += `<p class="proofnote">${esc(t('lmNote'))}</p>`;
  }
  if (d.longRange) {
    h += `<table class="results"><caption>${esc(t('lrH'))}</caption><thead><tr><th>${t('distance')}</th><th class="num">Charlie7 (${t('first')} → ${t('second')})</th><th class="num">Kneser–Ney 8</th></tr></thead><tbody>` +
      d.longRange.rows.map((r) => `<tr><td class="num">${r.distance.toLocaleString(loc())}</td><td class="num">${dec(r.charlie7.firstBitsPerChar, 3)} → <b>${dec(r.charlie7.secondBitsPerChar, 3)}</b></td><td class="num">${dec(r.kneserNey8.firstBitsPerChar, 3)} → ${dec(r.kneserNey8.secondBitsPerChar, 3)}</td></tr>`).join('') + '</tbody></table>';
    h += `<p class="proofnote">${esc(t('lrNote'))}</p>`;
  }
  for (const c of d.compression || []) {
    const rows = Object.entries(c.bitsPerByte).sort((a, b) => a[1] - b[1]).map(([k, v]) => ({ k, v, d: 3, cls: k.startsWith('Charlie7') ? 'me' : '' }));
    h += barTable(`${t('zH')}: ${L(c.file)} (${fmtBytes(c.bytes)})`, rows, t('bpb'));
  }
  if (d.generation) {
    const g = d.generation;
    h += `<table class="results"><caption>${esc(t('genH'))}</caption><thead><tr><th></th><th class="num">20</th><th class="num">40</th></tr></thead><tbody>` +
      g.runs.map((r) => `<tr><td>${esc(L(r.settings))}</td><td class="num">${cp(r.copiedWindowsPercent['20'])}</td><td class="num">${cp(r.copiedWindowsPercent['40'])}</td></tr>`).join('') +
      `<tr class="cited"><td>${lang === 'tr' ? 'ayrılmış Shakespeare' : 'held-out Shakespeare'}</td><td class="num">${cp(g.heldOutShakespeareCopiedWindowsPercent['20'])}</td><td class="num">${cp(g.heldOutShakespeareCopiedWindowsPercent['40'])}</td></tr></tbody></table>`;
    h += `<p class="proofnote">${esc(t('genNote'))}</p>`;
  }
  h += `<p class="proofnote">${esc(d.machine.cpu)} · Node ${esc(d.machine.node)} · ${esc(d.date.slice(0, 10))} · <a href="https://github.com/theomgdev/Charlie7/blob/main/BENCHMARKS.md">BENCHMARKS.md</a></p>`;
  $('#proof').innerHTML = h;
}
function renderLive(fr, ad, preset, yours) {
  const rows = [
    { k: t('liveFrozen'), v: fr.bitsPerChar, cls: 'me' },
    { k: t('liveAdaptive'), v: ad.bitsPerChar, cls: 'me' },
    { k: t('liveNano'), v: 2.1203, cls: 'cited' },
  ];
  $('#liveTable').innerHTML = barTable(t('liveDone')(fr.symbols, preset, fr.seconds + ad.seconds), rows, t('bpc'));
  $('#liveOut').textContent = yours ? t('liveYours')(yours) : '';
}
$('#liveEval').onclick = async () => {
  if (trainedCorpus !== 'shakespeare' || !heldOut) { $('#liveOut').textContent = t('liveNeedShak'); return; }
  if (heldOutRead) { toast(t('liveAgain')); return; }
  liveFn = null; $('#liveOut').textContent = t('liveRun'); $('#liveTable').innerHTML = '';
  busy(true);
  worker.postMessage({ type: 'evaluateBoth', text: heldOut });
  const m = await once('evaluatedBoth');
  busy(false);
  if (m.error) return;
  heldOutRead = true;
  const fr = m.frozen, ad = m.adaptive, pr = trainedPreset, yours = yoursLearned;
  liveFn = () => { renderLive(fr, ad, pr, yours); return $('#liveOut').textContent; };
  renderLive(fr, ad, pr, yours);
};

/* ---------------- start ---------------- */
applyLang();
const hash = location.hash.slice(1);
if (document.getElementById('tab-' + hash)?.matches('.tabs [role=tab]')) selectTab('tab-' + hash);
