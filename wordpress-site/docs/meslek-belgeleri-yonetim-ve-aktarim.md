# Meslek belgeleri (PDF) — yönetim ve aktarım kılavuzu (2026-12-10)

> Eklenti **0.5.8** / tema **0.6.14**. Müşteri isteği: eski sitedeki meslek talimatları (PDF) yeni sitede aynı şekilde meslek sayfalarında yer alsın.
> Kurtarma, eşleme ve test kanıtı: [`raporlar/meslek-pdf-kurtarma-ve-aktarim-20261210.md`](../../raporlar/meslek-pdf-kurtarma-ve-aktarim-20261210.md);
> eşleme tablosu [`raporlar/meslek-pdf-kurtarma/eslestirme-tablosu.md`](../../raporlar/meslek-pdf-kurtarma/eslestirme-tablosu.md).
> Kim uygular: site sahibi / sistem yöneticisi. Claude canlıya veya staging'e bağlanmaz.
> **11 Aralık:** tema **0.6.15** (`dist-packages/yeterlilik-temizlik-20261211/`, SHA-256 `e44a92dc…`) 0.6.14'ün yerine geçer; meslek belgeleri bölümü aynıdır, ek olarak yeterlilik detayındaki yer tutucular kaldırıldı. Yeni kurulumda 0.6.15 kullanılır.

## 1. Ne var

- Belge, var olan **Dokümanlar** (`mb_dokuman`) içerik türüdür; yeni içerik türü yoktur, yetkiler değişmedi.
- Meslek belgesi türleri: **Belgelendirme Programı İnceleme Talimatı** (T50, 2024/2025), **Belgelendirme Programı İnceleme Formu** (BPF/F76, 2021),
  **Belgelendirme Programı**. Diğer türler (genel, form, politika…) meslek sayfasında **görünmez**.
- Ziyaretçi: yeterlilik (meslek) detay sayfasında **"Meslek Talimatları ve Belgeler"** bölümü — tür, başlık, belge no, revizyon, PDF boyutu,
  **PDF Görüntüle** (yeni sekme) ve **İndir**. PDF HTML'e dönüştürülmez; dosya olduğu gibi açılır.
- Ziyaretçide yalnız şu belgeler görünür: **yayında** + Kayıt Durumu **aktif** + geçerlilik tarihi **geçmemiş** + bağlı dosya **gerçek PDF ve sunucuda mevcut**.
  Biri eksikse kart hiç çıkmaz (kırık bağlantı oluşmaz). Değişiklikler önbelleği kendiliğinden yeniler.

## 2. Panelden yönetim (her gün)

**Dokümanlar > Yeni Ekle** (veya mevcut belgeyi düzenle):

| Alan | Not |
|---|---|
| Başlık | Ziyaretçinin gördüğü ad ("Makine Bakımcı Seviye 3 — Belgelendirme Programı İnceleme Formu" gibi). |
| Doküman Dosyası | **"Medya kitaplığından seç / yükle"** düğmesi. Meslek belgesi türlerinde **yalnız PDF** kabul edilir; başka dosya seçilirse kayıt reddedilir, önceki dosya korunur. |
| Belge Türü | Yukarıdaki üç meslek belgesi türünden biri. |
| Belge No / Sürüm (revizyon) / Geçerlilik tarihleri | Belge üzerindeki bilgiler. Uydurma kod yazılmaz; bilinmiyorsa boş bırakılır. |
| Kapsam notu | Yalnız belge mesleğin bir bölümünü kapsıyorsa (ör. Mobil Vinç: "MHC, Sahil ve Gemi Vinci"). Ziyaretçide "Kapsam: yalnız …" olarak görünür. |
| İlgili Yeterlilikler | **Aranabilir çoklu seçim** (ad — MYK kodu — seviye). Bir belge birden çok mesleğe bağlanabilir. Geçersiz kimlik varsa ilişki hiç değişmez. |
| Geçerli Olduğu Tarifeler | İsteğe bağlı. Yalnız seçili yeterliliğe bağlı tarife seçilebilir; değilse ilişki önceki değerde kalır. |
| Kayıt Durumu | **Aktif** / Pasif. Pasif belge ziyaretçiden gizlenir. |

- **PDF yenileme:** belgeyi düzenleyin, "Medya kitaplığından seç / yükle" ile **yeni PDF'i yükleyin**. Yeni dosya yeni medya kaydı olur; **eski PDF silinmez**
  (medya kitaplığında kalır; gerekirse elle silinir). Revizyon alanını güncelleyin.
- **Belgeyi kaldırma:** Kayıt Durumu = Pasif (önerilen) veya yayından kaldırma. Silmek PDF'i silmez.
- **Yeterlilik ekranı:** yeterlilik düzenleme sayfasında sağda **"Bağlı Meslek Belgeleri (PDF)"** kutusu bağlı belgeleri ve görünmeme nedenini
  (yayında değil / pasif / süresi dolmuş / dosya yok) listeler; belgeye tek tıkla gidilir.
- Tarife (ücret) kaydına doğrudan belge bağlanmaz; belge yeterliliğe bağlanır, tarife yalnız kapsam bilgisidir.

## 3. Eski siteden toplu aktarım (bir kez)

Eski siteden kurtarılan **68 doğrulanmış belge** taslak olarak tek seferde eklenir. Araç **yalnız taslak** oluşturur; hiçbir şey kendiliğinden yayına çıkmaz.
Sunucuda Composer / Node.js / Git / WP-CLI gerekmez; her şey WordPress yönetim panelinden yapılır.

### 3.1 Paketler

| Dosya | Ne |
|---|---|
| `mavibelge-core-0.5.8.zip` | eklenti — `775afc6003fa8d6ce467df52187ccaabe275b340555972119a49c0c1cc5abe8b` |
| `mavibelge-theme-0.6.14.zip` | tema — `d7498ffd11a83903887dce9b1c028db266aba41abadd2090e64c79c87828fe54` |
| `mavibelge-meslek-belgeleri-20261210-29b551a2.zip` | belge veri paketi: manifest + 68 PDF (~51 MB) — `b887e057cdcc0ecc76686a29472896086ae225b02ac67705f74c80f969cb84a6` |

Yerleri: tema/eklenti `wordpress-site/dist-packages/meslek-belgeleri-20261211/`; belge paketi depo dışı
`E:\PROJELER\MaviBelge-belge-kurtarma-20261210-200943\paket\` (PDF'ler depoya girmez). Yüklemeden önce bilgisayarda `Get-FileHash <dosya> -Algorithm SHA256` ile karşılaştırın.

### 3.2 Adımlar

1. **Yedek** (zorunlu): veritabanı + `wp-content` yedeği; açılabildiğini kontrol edin.
2. Eklenti 0.5.8 ve tema 0.6.14'ü "Mevcut olanı yüklenenle değiştir" ile kurun.
3. Belge veri paketini, ücret verisinin bulunduğu dizinin **yanına** açın. `MAVIBELGE_IMPORT_MANIFEST_DIR` `…/mavibelge-data-XXXX/content` ise belgeler
   `…/mavibelge-data-XXXX/documents/` altına gelir (zip içindeki `mavibelge-data/documents/` klasörü). Sonuç:
   `documents/occupation-documents.manifest.json` + `documents/files/*.pdf` (68). Dizin web kökü **dışında** kalmalı. `content/` klasörüne dokunulmaz.
   Zip'teki `mavibelge-data/.htaccess` ve `index.php` dosyaları ücret paketindekilerle birebir aynıdır.
4. **Önizleme (salt okunur):** Araçlar > İçe Aktarım Dry-Run > **8) Meslek belgeleri (PDF) aktarımı** > önizleme. Beklenen: **68 hazır, engel 0**.
   Her satırda belge, tür/no/sürüm, PDF adı/boyutu/özeti, bağlanacağı yeterlilik, kapsam, medya (yeni / mevcut medya yeniden kullanılır) ve durum görünür.
   **DUR** ve bildirin: engel > 0 (`file_missing`, `file_invalid`, `qualification_missing`, `title_conflict`, `fee_not_related`…) veya `manifest_unavailable`.
5. **Uygula:** apply sabitlerini (`MAVIBELGE_IMPORT_APPLY_ENABLED`, `MAVIBELGE_IMPORT_ADMIN_APPLY_ENABLED` ve üretimde
   `MAVIBELGE_IMPORT_PRODUCTION_APPLY_ENABLED` + `MAVIBELGE_IMPORT_PRODUCTION_HOST`) geçici olarak ekleyin, önizlemeyi yenileyin, ekranda yazan
   `BELGE AKTAR <12 karakter>` ifadesini birebir yazıp uygulayın, **sabitleri hemen silin**. Sonuç: 68 taslak doküman.
6. **Kontrol ve yayın (insan onayı):** her belgenin **güncel geçerli sürüm** olduğunu müşteriyle teyit edin (2021 tarihli BPF formları T50 talimatlarının
   eski kuşağıdır). Onaylananları tek tek **Yayınla**. Yalnız yayınlananlar ziyaretçiye görünür.
7. Sayfa önbelleği eklentisi / Cloudflare varsa önbelleği temizleyin.

### 3.3 Güvenceler

- Önizleme hiçbir şey yazmaz. Onay ifadesi önizleme özetine bağlıdır; arada veri değişirse uygulama reddedilir.
- Hepsi ya da hiçbiri: bir belge yazılamazsa tüm işlem geri alınır, kopyalanan PDF dosyaları da silinir.
- Aynı PDF (aynı SHA-256) medya kitaplığında zaten varsa **yeniden kullanılır**; ikinci kopya oluşmaz.
- İkinci kez çalıştırmak hiçbir şey değiştirmez ("zaten aktarılmış"). Panelde yapılan düzenlemeler **ezilmez**.
- Pakette aynı belgenin farklı PDF'i gelirse "yeni sürüm bekliyor" görünür, **üzerine yazılmaz**; yenileme §2'deki gibi panelden yapılır.
- Her uygulama/geri alma denetim kaydına (audit) yazılır.

### 3.4 Geri alma

Bölüm 8'de `BELGE AKTARIM GERI AL <12 karakter>` ifadesiyle (apply sabitleri açıkken) son aktarım geri alınır: bu aktarımın oluşturduğu
dokümanlar ve **yalnız bu aktarımın oluşturduğu, başka hiçbir kayıtta kullanılmayan** PDF medyası silinir. Önceden var olan medya ve başka kayıtlar
korunur. Aktarılan belgelerden biri sonradan panelde düzenlendiyse veya **yayınlandıysa** geri alma reddedilir (`changed_since_apply`); o durumda
belgeler panelden tek tek pasife alınır veya yedeğe dönülür.

## 4. Bekleyen kararlar (müşteri)

- 68 belgenin güncellik onayı (özellikle 2021 BPF formları; aynı mesleğin T50 talimatı varsa hangisinin yayınlanacağı).
- Rapor §6'daki 22 bekletilen PDF (inceleme gerekli 6, eşleşmeyen 3, aynı belgenin eski kopyaları vb.) — eşleme kararı verilmeden aktarılmaz.
- Belgesi olmayan meslekler (rapor §7): müşteri PDF sağlarsa panelden §2 ile eklenir.
