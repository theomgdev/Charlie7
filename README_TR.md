<p align="center"><img src="web/icon.svg" width="72" alt=""></p>

<h1 align="center">Charlie7</h1>

<p align="center"><b>İstatistik ve algoritmalarla metin üretimi. Sinir ağı yok.</b><br>
Standart Shakespeare testinde küçük bir transformer ile başa baş, bir milyon karakter önceki metni hatırlıyor, PPMd'den daha iyi sıkıştırıyor ve tarayıcında çalışıyor.</p>

<p align="center">
<a href="https://theomgdev.github.io/Charlie7/"><b>Tarayıcında dene</b></a> ·
<a href="BENCHMARKS.md">Benchmarklar</a> ·
<a href="THEORY.md">Teori</a> ·
<a href="README.md">English</a>
</p>

---

Büyük dil modelleri dili modellemenin tek yolu değil. Charlie7 bu fikrin sınaması: tamamen sayımlardan, olasılık kurallarından ve çevrimiçi Bayesçi karıştırmadan kurulmuş bir dil modeli. Gömme (embedding) yok, gizli katman yok, gradyan inişi yok. İçindeki her sayı okunabilir ve açıklanabilir.

| Tiny Shakespeare, ayrılmış %10 | bit/karakter | nat/karakter | Eğitim |
|---|---:|---:|---|
| nanoGPT "baby GPT" transformer (yayımlanmış) | 2,1203 | 1,4697 | A100 GPU'da ~3 dk |
| **Charlie7 2.0** | **2,1185** | **1,4684** | tek CPU çekirdeğinde 13 sn |
| Kneser–Ney 8-gram | 2,1610 | 1,4979 | 3 sn |
| Markov zinciri, 3. derece | 2,5752 | 1,7850 | 0,1 sn |

Transformer ile başa baş, önünde değil: fark %0,1. Önemli olan, oraya yalnızca istatistikle varması. Tam protokol, uzun menzilli hafıza, sıkıştırma ve bu sonuçların sınırları: **[BENCHMARKS.md](BENCHMARKS.md)** (İngilizce).

## Neler yapabiliyor

* **Yazar:** okuduğu metnin tarzında yazar: oyun, Türkçe düzyazı, kod, kendi notların.
* **Kendini açıklar:** her tahminde hangi uzmanların oy verdiğini, bu bağlamda hangisine ne kadar güvenildiğini, arkasındaki sayımları ve hatırladığı önceki pasajı gösterir.
* **Pencere olmadan hatırlar:** eşleşme uzmanları o anki metnin daha önce geçtiği yeri, mesafe sınırı olmadan bulur. Bir milyon karakter önce bir kez görülen bir pasaj, ikinci geçişinde 10 kat daha az bit tutar.
* **Kayıpsız sıkıştırır:** aynı model bir aritmetik kodlayıcıyı sürer: Shakespeare'de bayt başına 2,03 bit, Türkçe Vikipedi'de 1,56 bit; PPMd, bzip2, xz, zstd ve brotli'nin önünde.
* **Her yerde çalışır:** düz JavaScript, sıfır bağımlılık, Node ve tarayıcıda aynı kod. Olasılıklar her motorda bit bit aynı.

## Dene

**Tarayıcıda:** **[theomgdev.github.io/Charlie7](https://theomgdev.github.io/Charlie7/)** adresini aç, Shakespeare, Osmanlı tarihi ya da kendi metnini seç, *Öğret*'e bas, sonra *Yaz*. Hiçbir şey yüklenmez; eğitim cihazında 10–20 saniyede biter. *Pro mod* tüm ayarları gösterir. Sağ üstteki düğmeyle arayüz Türkçe olur.

**Komut satırından** (Node 18 ya da üstü):

```bash
git clone https://github.com/theomgdev/Charlie7.git && cd Charlie7
node bin/charlie7.js chat bench/data/tinyshakespeare.txt      # öğren, sonra başlangıç yaz
                                                              # --learn eklersen yazdıklarından da öğrenir
node bin/charlie7.js train bench/data/tinyshakespeare.txt -o shakespeare.c7m
node bin/charlie7.js generate -m shakespeare.c7m --prompt "ROMEO:" --length 500 --seed 7
node bin/charlie7.js explain -m shakespeare.c7m --prompt "To be, or not to "
node bin/charlie7.js compress kitap.txt -o kitap.c7z && node bin/charlie7.js decompress kitap.c7z -o kitap.txt
```

**Kütüphane olarak:**

```bash
npm install github:theomgdev/Charlie7
```

```js
import { Charlie7, compress, decompress } from 'charlie7';
import { readFileSync, writeFileSync } from 'node:fs';

const lm = new Charlie7();                       // ya da { preset: 'small' }
lm.train(readFileSync('metin.txt', 'utf8'));

lm.generate('Osmanlı İmparatorluğu', { length: 400, temperature: 0.8, seed: 7 });
lm.evaluate(ayrilmisMetin);          // { bitsPerChar, natsPerSymbol, perplexity, ... }
lm.explain('Osmanlı İmparatorluğu'); // uzmanlar, ağırlıklar, sayımlar, hatırlanan pasajlar

writeFileSync('model.c7m', lm.save());
const tekrar = Charlie7.load(readFileSync('model.c7m'));

const paket = compress(readFileSync('kitap.txt'));
const asli = decompress(paket);
```

API'nin tamamı ve seçenekler için [README.md](README.md#api).

## Nasıl çalışır

On sekiz küçük uzmanın her biri sıradaki karakter için tam bir olasılık dağılımı verir, çevrimiçi Bayesçi bir karıştırıcı bunları birleştirir:

* **Kneser–Ney n-gram'ları**, 0'dan 8'e kadar her derece ayrı bir uzman; böylece karıştırıcı bağlamın ne kadarına güveneceğini seçebilir.
* **Eşleşme uzmanları:** son okunan metnin en son nerede geçtiğini mesafe sınırı olmadan bulur ve aynı devamı tahmin eder. Sınırsız hafıza buradan gelir.
* **Pitman–Yor zincirleri:** soyut bağlamlar üzerinde: o anki kelime, önceki kelimeler, satırdaki konum, küçük harfe çevrilmiş metin.
* **2024'teki Charlie7 fikri:** 1–8 karakter gerideki harflerin sonrası için oy vermesi.
* **Sabit paylı Soft-Bayes karıştırma:** farklı durumlar için farklı ağırlık setleri (uzun bir eşleşmeden sonra, kelime başında, belirli bir harften sonra) ve üstünde ikinci bir karıştırma katmanı.

Eğitim tek geçiştir: her karakteri önce tahmin eder, sonra sayımları ve ağırlıkları günceller. Kaynaklarıyla birlikte tüm matematik: **[THEORY.md](THEORY.md)** (İngilizce).

## Kanıt (benchmarklar)

| Test | Charlie7 2.0 | Karşılaştırma |
|---|---|---|
| Shakespeare, statik, bit/karakter | **2,1185** | nanoGPT 2,1203 · Kneser–Ney 8 2,1610 · Markov 2,5752 |
| Shakespeare, uyarlanır (okurken öğrenir) | **1,9576** | Kneser–Ney 8 2,0102 |
| 1 milyon karakter sonra tekrar eden pasaj, bit/karakter | 1,682 → **0,161** | Kneser–Ney 8: 1,737 → 1,321 |
| Shakespeare sıkıştırma, bayt başına bit | **2,029** | PPMd 2,087 · bzip2 2,356 · xz 2,614 · gzip 3,112 |
| Osmanlı Vikipedi sıkıştırma, bayt başına bit | **1,560** | PPMd 1,678 · brotli 1,941 · xz 1,962 · gzip 2,566 |
| Üretilen metinde eğitimden birebir 40 karakter | **%0** | – |

Bütün sayılar `node bench/run.js` ile yeniden üretilir. Ayarlar yalnızca eğitim verisinin içindeki bir geliştirme bölümünde seçildi; test metni sadece en sonda puanlandı. Ayrıntılar ve sınırlar [BENCHMARKS.md](BENCHMARKS.md) dosyasında.

## Dürüst sınırlar

* Testler 1–3 MB metin üzerinde. Sayıma dayalı modellerin gigabaytlarca çeşitli metinde transformer'larla yarışıp yarışamayacağı, bu projenin zorladığı açık soru; burada çözülmüş değil.
* Bellek okunan metinle büyür (varsayılan ayarla milyon karakter başına yaklaşık 200 MB).
* Bir karakter modeli: metninin tarzında yazar, yerel yapıda iyidir; ama bu boyutta akıl yürütmez, uzun bir tartışmayı sürdürmez. Aynı kalitede bir transformer da sürdürmez.

## Katkı

Fikir, hata bildirimi ve deneyler memnuniyetle: [CONTRIBUTING.md](CONTRIBUTING.md). Projenin tek kuralı: **sinir ağı yok**. İstatistik, bilgi kuramı, sıkıştırma ya da algoritmalardan gelen her fikir serbest. Modeli iyileştirirsen `node bench/run.js` çalıştır ve sayıları ekle.

## Lisans

[MIT](LICENSE) © Cahit Karahan
