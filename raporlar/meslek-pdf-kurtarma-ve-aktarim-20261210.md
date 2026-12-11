# Meslek PDF belgeleri — kurtarma, eşleme ve WordPress aktarımı (2026-12-10)

> Müşteri isteği: "Eski sitemizde mesleklerin içerisinde meslek talimatları vardı PDF olarak, onlar yine aynı şekilde yüklenecek."
> Dal `codex/meslek-pdf-belgeleri` (main `4abf70e` üzerinden). **Commit / push / deploy YAPILMADI.** Canlı ve staging'e bağlanılmadı.
> Eklenti **0.5.8**, tema **0.6.14** (0.6.13 + Ücret kutusu taşma düzeltmesi). Yönetim ve canlı/staging uygulama kılavuzu: [`wordpress-site/docs/meslek-belgeleri-yonetim-ve-aktarim.md`](../wordpress-site/docs/meslek-belgeleri-yonetim-ve-aktarim.md).

## 1. Sonuç özeti

| | Sayı |
|---|---|
| Yedekteki PDF (tüm `uploads`) | 159 |
| Meslek belgesi adayı olarak kurtarılan benzersiz PDF (T50 38 + BPF 51 + BP 1) | 90 (90 farklı SHA-256; yinelenen yok) |
| Eşleme **doğrulandı** / **inceleme gerekli** / **eşleşmedi** | 81 / 6 / 3 |
| Aktarıma aday (taslak; müşteri güncellik onayı bekler) | **68 belge → 68 farklı yeterlilik** |
| Bekletilen | 22 |
| Belgesi olan yeterlilik / katalog | 68 / 83 (15 yeterlilikte aday belge yok — §7) |

"38 + 51" bir **meslek sayısı değildir**: aynı mesleğin hem 2021 BPF formu hem 2024/2025 T50 talimatı olabilir; 11 meslekte ikisi de var (§6).

## 2. Yedek envanteri (salt okunur)

Kaynak klasör `E:\PROJELER\02-MÜŞTERİ DOSYALARI\02-TR\mavibelge\YEDEKLER` yalnız okundu; hiçbir dosya değiştirilmedi, taşınmadı, siteye geri yüklenmedi.

| Arşiv | Boyut | SHA-256 | Kullanım |
|---|---|---|---|
| `mavibelge.com.tr-20260926-013447-gkiojw.wpress` | 1 680 644 599 | `e58fa2b645d2116f002ceb7e3b7c673b5b4acc278c7990a554e2d5c07956b70d` | birincil kaynak (15 885 giriş; okuma öncesi/sonrası mtime aynı) |
| `17Mayıs2026_mavibelge.com.tr-20260517-135011-jqf5gu.wpress` | 1 683 948 797 | — | karşılaştırma: 159 PDF; seçilen 90 PDF'in 90'ı birebir aynı, fark 0, eksik 0 |
| `26Agustos2026.wpress` | 1 680 644 599 | — | karşılaştırma: aynı sonuç (90 aynı, fark 0, eksik 0) |

Tam tablo (boyut, SHA, mtime): kurtarma klasöründeki `kurtarma-envanteri.json`.
`yedek_26Agustos2026_tamsite` klasöründeki `wp-config.php` ve veritabanı dökümü **açılmadı**. Kullanıcı/aday/form tablolarına, özel belgelere bakılmadı.

**Okuyucu varsayımları** (`wordpress-site/tools/documents/lib/wpress.js`, kendi kodumuz; internet betiği çalıştırılmadı):
AI1WM `.wpress` 7.x — her girdi 4377 baytlık başlık (ad 255 / boyut 14 / mtime 12 / önek 4096), ardından ham veri; şifresiz ve sıkıştırmasız; dosya sonu 4377 sıfır bayt.
**Fail-closed**: kesik başlık/veri, eksik EOF, EOF sonrası veri, sayısal olmayan/negatif boyut, bozuk dolgu, geçersiz ad, **aynı yolun iki kez geçmesi**,
mutlak yol / `..` / sürücü harfi / ters bölü / NUL içeren yollar, boyut sınırı aşımı, hedefte var olan dosya ve symlink/junction üst dizin → HATA, hiçbir şey yazılmaz.
Şifreli/sıkıştırılmış `.wpress` desteklenmez (hata verir). Yalnız başlıklar dolaşılır ve seçilen `uploads/*.pdf` girdileri çıkarılır; `database.sql`
yalnız `posts`/`postmeta` satırları için akış hâlinde okunur (kullanıcı/yorum/seçenek tabloları ayrıştırılmaz), gömülü kod çalıştırılmaz.

## 3. Kurtarma

Klasör (depo DIŞI): `E:\PROJELER\MaviBelge-belge-kurtarma-20261210-200943\`

- `pdf/<özgün uploads yolu>` — 90 PDF; her biri `wx` (ezmeden) yazıldı, boyut + SHA-256 arşiv başlığıyla doğrulandı.
- `kurtarma-envanteri.json` — arşiv kimliği, okuyucu varsayımları, 90 dosyanın yolu/boyutu/SHA-256'sı, karşılaştırma arşivleri.
- `eski-baglanti-kaniti.json` — eski sitenin sayfa → PDF bağlantıları (güncel içerik + revizyonlar), ek kayıtları, menü bağlantıları.
- `icerik-analizi-v3.json` — PDF içerik analizi (PyMuPDF 2.1; şifre/gömülü dosya/etkin içerik işaretleri, sayfa, metin, belge no/revizyon, MYK kodu).
- `ilk-sayfa/` — kritik belgelerin ilk sayfa görüntüleri (görsel kontrol).

Kapsam dışı bırakılanlar: kişi adı taşıyan iki "üst yönetim tarafsızlık beyanı" PDF'i (adlar hiçbir rapora yazılmadı), sertifika/yetki/aday formları ve
diğer kurumsal belgeler (meslek belgesi değil).

## 4. İçerik incelemesi

- 90 PDF'in tamamı açılabiliyor, şifresiz, metni çıkarılabilir; gömülü dosya ve etkin içerik (JavaScript/OpenAction/Launch) işareti **yok**.
- **BPF** = "Belgelendirme Programı İnceleme Formu", F76 / Rev.00 / 20.05.2019, `2021/08` yüklemeleri (51).
- **T50** = "… Belgelendirme Formu İnceleme Talimatı", `2024/08` ve `2025/09` yüklemeleri (38).
- **T50 ve BPF aynı amaca hizmet eder**: ikisi de bir yeterliliğin belgelendirme programını (sınav birimleri, başarım ölçütleri, değerlendirme)
  adaya açıklar. T50 yeni kuşaktır; eski sitede 11 meslekte BPF sayfadan kaldırılıp yerine T50 konmuştur (revizyon geçmişi kanıtı).
- `BP-01 … Aşçı Rev.03` başka bir belgelendirme kuruluşuna ait (metindeki kuruluş unvanı) → **eşleşmedi**, aktarılmaz.
- BPF kısaltması çözülmeye çalışılmadı; belge başlığı esas alındı. Dosya adı yazım hataları (ör. `15UY00227-3`, "ELEKTRONİK" pano, seviye uyuşmazlıkları)
  **otomatik bağlanmadı** → inceleme gerekli/eşleşmedi.
- Kritik ilk sayfalar (Mobil Vinç MHC, seviye çelişkili T50'ler, BP-01) görsel olarak kontrol edildi.

## 5. Eski sayfa → PDF bağlantı kanıtı ve eşleme

Kanıt sırası: (1) eski sitenin yayımlanmış sayfasındaki bağlantı (güncel içerik veya revizyon), (2) ek (attachment) kaydı, (3) PDF içindeki MYK kodu,
(4) ad. Bir belge yalnız **sayfa bağlantısı + PDF içi kod + yeni katalogdaki yeterlilik** üçü tutarlıysa "doğrulandı" sayıldı.

- Tablolar: [`raporlar/meslek-pdf-kurtarma/eslestirme-tablosu.md`](meslek-pdf-kurtarma/eslestirme-tablosu.md) ve `.csv` (her satır: dosya, SHA, sayfa,
  tür, no, revizyon, PDF içi kod, eski sayfa, yeterlilik, tarife, kapsam, **güven**, eski sitedeki durum, **karar**, kanıt).
- Üretici: `wordpress-site/tools/documents/build-occupation-document-map.js` (elle düzenlenmez).
- Aktarım manifesti: `wordpress-site/data/documents/occupation-documents.manifest.json` — yalnız "doğrulandı + aday" 68 kayıt, hepsi `draft` +
  `currency_approval: pending`.

**Mobil Vinç**: eski sitedeki talimat yalnız **MHC, Sahil ve Gemi Vinci** kapsamındadır. Belge `12UY0061-3/04` yeterliliğine bağlandı, kapsam notu
"MHC, Sahil ve Gemi Vinci" ve **yalnız** MHC/Sahil/Gemi tarifesi (Lojistik) ile ilişkilendirildi; İş Makineleri grubundaki Mobil Vinç tarifesine bağlanmadı.
Ziyaretçide "Kapsam: yalnız MHC, Sahil ve Gemi Vinci · Geçerli tarife: …" satırı görünür.

## 6. Bekletilen 22 PDF

| Neden | Adet | Dosyalar |
|---|---|---|
| Eski sitede sayfadan kaldırılıp yerine T50 konmuş (eski kopya) | 11 | CKS3, EBMS3, IBYS3, IBIOS2, IEOS2, ALUS3, ASUS3, MMS3, BIOS3, BOS3, OTOS3 (-BPF.pdf) |
| PDF eski yeterlilik revizyonuna ait | 2 | BDS3-BPF (rev 02 ↔ katalog 03), AKS3-BPF (rev 01 ↔ katalog 02) |
| İnceleme gerekli (seviye/ad çelişkisi, kod okunamadı, sayfadan bağlı değil) | 6 | T50 İplik Bitim, T50 İplik Eğirme, T50 Plastik Enjeksiyon, T50 "Elektronik" Pano, T50 Frezeci, T50 Liman Operasyon Planlamacısı |
| Eşleşmedi | 3 | BP-01 Aşçı (başka kuruluş), KVO-BPF (katalogda karşılığı yok), TS3-BPF (kod okunamadı) |

Bunlar pakete girmez; müşteri kararıyla panelden (§2 kılavuz) tek tek eklenebilir.

## 7. Kapsam ve boşluklar

- **68 / 83** yeterlilikte aday belge var (her yeterlilikte tam 1).
- **6** yeterlilikte yalnız bekletilen belge var: Alüminyum Kaynakçısı, Liman Operasyon Planlamacısı, Plastik Enjeksiyon Üretim Elemanı,
  İplik Bitim İşleri Operatörü, İplik Eğirme Operatörü, Betonarme Demircisi.
- **9** yeterlilikte kurtarılmış belge yok: Liman Kuru Yük Operasyon Elemanı/Puantör, Endüstriyel Taşımacı, Plastik Şişirme Film Üretim Operatörü,
  Plastik Profil Üretim Operatörü, Elektro-Mekanik Montaj İşçisi, Mobilya Döşemecisi, Mermer Doğaltaş Ocakçısı, Mermer-Doğaltaş İmalat Elemanı,
  Mermer-Doğaltaş Özel İmalat Elemanı.
- Eski sitede bağlantısı olan ama **yedekte dosyası olmayan 7 PDF** (MDS3, MDOS3, MDIES3, MDOIES3, LKYOS4, PPUOS3, PSFUS3 -BPF) — bunlar
  yukarıdaki 9'un 7'sine aittir. Müşteriden istenmeli.
- Tarifeye (ücret kaydına) doğrudan belge bağlama **desteklenmez**: belge yeterliliğe bağlanır; tarife yalnız kapsam bilgisidir.

## 8. WordPress (mevcut `mb_dokuman` üzerinde)

**Yönetim** — Dokümanlar düzenleme ekranı: medya kitaplığından PDF seç/yükle (meslek türlerinde yalnız PDF), başlık, tür, belge no, revizyon,
geçerlilik tarihleri, kapsam notu, Kayıt Durumu (aktif/pasif), **aranabilir çoklu yeterlilik seçimi**, tarife seçimi (yalnız seçili yeterliliğe bağlı
tarife). Geçersiz/uydurma kimlik → ilişki hiç değişmez. PDF yenileme yeni medya kaydı oluşturur, **eskisi silinmez**. Yeterlilik ekranında
"Bağlı Meslek Belgeleri (PDF)" kutusu (görünmeme nedeniyle). Yetkiler (capability) değişmedi.

**Ziyaretçi** — yeterlilik detayında "Meslek Talimatları ve Belgeler": tür, başlık, no, revizyon, PDF boyutu, "PDF Görüntüle" (yeni sekme, ekran
okuyucu bilgisi) ve "İndir". Yalnız **yayında + aktif + süresi geçmemiş + dosyası gerçek PDF ve diskte** olan belgeler. PDF HTML'e dönüştürülmez.
Önbellek, belge/ek/meta değişiminde nesil artırımıyla yenilenir.

**Toplu aktarım** — Araçlar > İçe Aktarım Dry-Run > **8) Meslek belgeleri (PDF) aktarımı**: önizleme (yazmaz) → `BELGE AKTAR <12>` onayıyla
uygula → `BELGE AKTARIM GERI AL <12>` ile geri al. Var olan tx/kilit/audit/geri alma altyapısı; aynı SHA-256'lı medya yeniden kullanılır;
farklı SHA'lı yeni sürüm üzerine yazılmaz (`new_version_pending`); yönetici düzenlemesi ezilmez; hata olursa hepsi geri alınır ve kopyalanan
dosyalar telafi edilir; geri alma yalnız bu aktarımın oluşturduğu ve değişmemiş kayıtları siler, önceden var olan/paylaşılan medyaya dokunmaz.
Sunucuda Composer/Node/Git/WP-CLI gerekmez.

## 9. Paketler

| Paket | Yer | SHA-256 |
|---|---|---|
| `mavibelge-core-0.5.8.zip` (429 590 bayt) | `wordpress-site/dist-packages/meslek-belgeleri-20261210/` (zip'ler git-ignore) | `775afc6003fa8d6ce467df52187ccaabe275b340555972119a49c0c1cc5abe8b` |
| `mavibelge-theme-0.6.14.zip` | `wordpress-site/dist-packages/meslek-belgeleri-20261211/` (yanında aynı eklenti zip'i, SHA aynı) | `d7498ffd11a83903887dce9b1c028db266aba41abadd2090e64c79c87828fe54` |
| ~~`mavibelge-theme-0.6.13.zip`~~ (yerine 0.6.14 kurulur; dosya silinmedi) | `…/meslek-belgeleri-20261210/` | `988951c512e9d435f1381b804c92526b84afd5730d001442e1fad6d369fe90c5` |
| `mavibelge-meslek-belgeleri-20261210-29b551a2.zip` (51 277 933 bayt; manifest + 68 PDF) | **depo dışı** `E:\PROJELER\MaviBelge-belge-kurtarma-20261210-200943\paket\` | `b887e057cdcc0ecc76686a29472896086ae225b02ac67705f74c80f969cb84a6` |

- Tema/eklenti zip'leri LF kanonik QA klonundan (`E:\PROJELER\MaviBelge-qa-faz17`, `build-packages.js`, `MB_PACKAGE_OUT`) üretildi; mevcut paketler ezilmedi (yeni alt dizin).
- Belge veri paketi `wordpress-site/tools/package/build-occupation-documents-package.js` ile: her PDF kurtarma klasöründen boyut + SHA-256 + `%PDF-` doğrulamasıyla alınır,
  biri tutmazsa hiçbir şey yazılmaz; depo içine yazmayı reddeder; aynı adlı farklı içeriği ezmez. Yanında `.zip.sha256`, `-icerik.sha256` (73 satır) ve `-manifest.json`.
- Ücret veri paketi değişmedi (yeniden kurulması gerekmez).

## 10. Testler

Tam kapı: `bash wordpress-site/tools/qa/run-all-gates.sh --runtime E:/PROJELER/MaviBelge-qa-gates-meslek-20261210-2` (QA klonunda; PHP 7.3.33 / WordPress 6.9.9 Docker)
→ **66 PASS / 0 FAIL, "TÜM KAPILAR GEÇTİ (yerel)", çıkış kodu 0**. Günlük: `E:\PROJELER\MaviBelge-qa-gates-meslek-20261210-2.log` + aynı adlı dizin (depo dışı).

İlk tam koşu (`…-20261210.log`) 65/1, çıkış 1: "Faz 6B4 admin HTTP kapıları" testi eski action sayısını (15) bekliyordu; yeni üç belge action'ı ile 18'e
güncellendi (`admin-import-http-test.js`, `group-correction-test.js`), ikinci koşu temiz.

| Kapı | Sonuç |
|---|---|
| Meslek PDF araçları (`.wpress` okuyucu fail-closed, SQL satırları, sınıflandırıcı, manifest, gerçek manifest + katalog) | 62/62 |
| Belge veri paketi (determinizm, kapalı liste, PDF'ler kurtarma kaynağıyla byte-eşit, bozuk/eksik PDF → yazmaz, depo içine yazmaz, ezmez) | 19/19 |
| Admin statik sözleşme (18 action, PHP↔Node anahtar eşitliği, store yalnız taslak, güvenli silme/telafi, JS textContent) | 56/56 |
| Eklenti birim testleri (PHP 7.3; yeni `faz18-occupation-documents` paketi: önizleme yazmaz, reddler, hata enjeksiyonu + dosya telafisi, uygula, no-op, düzenleme korunur, yeni sürüm, geri alma, paylaşılan medya korunur, engeller) | 1749/1749, iki koşu byte-eşit |
| PHP 7.3 lint (eklenti + tema) / yasak sözdizimi taraması | 208 dosya hatasız / temiz |
| **Gerçek WordPress + HTTP + Chrome** — `occupation-documents.sh` (gerçek katalog 83/103 + kurtarılmış 68 PDF) | **57/57**; ana DB/dosya/uploads farkı 0; debug.log 0 satır |
| Regresyon: grup düzeltme runtime | 57/57 |
| Regresyon: Faz 16 başvuru meslekleri | 87/87 |
| Regresyon: Faz 15 ücret kataloğu | 74/74 + 9/9 (11 Aralık, taşma kontrolleriyle: 76/76 + 9/9) |
| Diğer tüm mevcut kapılar (içerik, sayfalar, render QA, admin HTTP, apply döngüsü…) | geçti |

Runtime testin kapsamı: yetki (editör/abone/oturumsuz/yanlış nonce), önizleme yazmaz (DB + docs dizini imzası), engelli paket (sahte PDF → `file_invalid`,
katalogda olmayan yeterlilik → `qualification_missing`) reddi, sabitler kapalıyken 403, yanlış ifade/özet reddi, 3. dokümanda hata → tümü geri alındı + kopyalanan
PDF'ler silindi, uygula (68 taslak, manifestle birebir, önceden yüklenmiş aynı PDF yeniden kullanıldı), ikinci çalıştırma no-op, yönetici düzenlemesi ezilmedi ve geri
almayı engelledi, farklı SHA'lı yeni sürüm atlandı, meta kutusu korumaları (PDF olmayan ek, geçersiz ilişki, bağsız tarife, yetkisiz kullanıcı, geçersiz nonce, yeni PDF
eskisini silmez), geri alma (yalnız bu aktarımın medyası silindi; önceden var olan medya ve genel doküman korundu), yeniden uygulama; ziyaretçi (önbellek açık): taslak/
pasif/süresi dolmuş/dosyası eksik belge gizli, yanlış meslekte görünmez, PDF 200 + `application/pdf` + SHA eşit, Mobil Vinç kapsam satırı, Doküman Merkezi; Chrome masaüstü +
375 px (düğmeler ≥44 px, taşma yok) + klavye odağı + konsol hatası yok. Ekran görüntüleri: `…-20261210-2\occupation-documents\screens\`.

**Çalıştırılmayanlar:** staging/canlı kurulum (yasak/kapsam dışı), gerçek ekran okuyucu ile elle deneme, gerçek mobil cihaz (yalnız Chrome öykünmesi).

**Ücret kutusu taşması (bu işten önce de vardı; 11 Aralık'ta düzeltildi, tema 0.6.14):** 375 px'te yeterlilik detayındaki Ücret kutusunda çok seçenekli tarifelerin tutarları sağdan taşıyordu (ör. Mobil Vinç "14.800,00 T"). Neden: `base.css` genel `* { min-width: 0 }` kuralı `white-space: nowrap` tutarı flex satırında ~45 px'e daraltıyordu. Düzeltme `pages.css`: `.fee-options-list .fee-option-amount { flex: 0 0 auto; }`, etiket `flex: 1 1 auto; overflow-wrap: anywhere`. Kanıt: `fee-catalog-test.js`'e iki Chrome kontrolü (375 / 1280 px, Mobil Vinç MHC: her tutar kesilmeden satır ve kart içinde, yatay taşma yok) → ücret testi 76/76; tam kapı yeniden 66 PASS / 0 FAIL, çıkış 0 (`E:\PROJELER\MaviBelge-qa-gates-feebox-20261211.log`).

## 11. Canlıya kalan adımlar (kullanıcı)

1. Müşteriden 68 belgenin güncellik onayı (özellikle 2021 BPF'ler) ve §6/§7 için karar/eksik PDF'ler.
2. Commit + PR + merge (kullanıcı onayıyla).
3. Staging (`cms-yeni`, henüz yok) veya doğrudan canlı: yedek → eklenti 0.5.8 + tema 0.6.14 → belge veri paketini `…/mavibelge-data-XXXX/documents/`
   olarak açma → bölüm 8 önizleme (68 / engel 0) → uygula → sabitleri silme → onaylanan belgeleri yayınlama → önbellek temizliği.
   Ayrıntı: kılavuz §3.
4. Canlıda kontrol: birkaç meslek sayfasında bölüm, PDF açılıyor/iniyor, Mobil Vinç kapsam satırı, belgesi olmayan meslekte bölüm yok.
