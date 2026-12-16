# Tarifede olup sitede meslek sayfası olmayan 19 meslek — kurulum ve yayın

> Eklenti **0.5.9** / tema **0.6.16** (16 Aralık 2026). Sorun: `/sektor/enerji/` sayfasında hiç meslek yok, oysa 2026 tarifesinde üç Enerji mesleği var.

## 1. Neden böyleydi

Sektör sayfaları yalnız **meslek (yeterlilik) kayıtlarını** listeler. Sitedeki 83 meslek kaydı eski sitenin kataloğundan geldi. "2026 Yeni Meslekler Ücret
Tarifesi"ndeki 19 meslekte MYK yeterlilik kodu yazmadığı için kod tahmin edilmedi; ücretleri yayınlandı ama meslek kayıtları açılmadı. Dağılım: Enerji 3,
İş Makineleri 6, Lojistik 1, Metal 2, Tekstil 7.

## 2. Ne eklendi

- **Araçlar > İçe Aktarım Dry-Run > 9) Tarifede olup meslek kaydı olmayan meslekler.** Yayındaki bağlantısız ücretlerin adı, seviyesi ve sektöründen
  **taslak** meslek kaydı oluşturur ve ücreti o kayda bağlar. Ayrı veri dosyası yüklemek gerekmez; kaynak sitedeki ücret kayıtlarıdır.
- MYK kodu üretilmez, boş bırakılır. Ücretin adı, fiyatı, seçenekleri ve yayın durumu değişmez.
- Boş sektör sayfası artık o sektörün ücretlerine giden bir düğme gösterir; "Faz 6 aktarımı" geliştirici metni iki yerden kaldırıldı.

## 3. Kurulum (sırayla)

Paketler: `wordpress-site/dist-packages/tarife-meslekleri-20261216/`

| Dosya | SHA-256 |
|---|---|
| `mavibelge-core-0.5.9.zip` | `e2b6f296375b86097a94581a19ea7bfdfc9431566a5f8dcf51d0fa44029e218a` |
| `mavibelge-theme-0.6.16.zip` | `536ae4499e7bc7221d3ce581b3891db0b1d685084b752ce7119aabd2996c0a76` |

1. **Yedek alın:** veritabanı + `wp-content`.
2. Eklentiler > Yeni ekle > Eklenti yükle: `mavibelge-core-0.5.9.zip` > "Mevcut olanı yüklenenle değiştir".
3. Görünüm > Temalar > Yeni ekle > Tema yükle: `mavibelge-theme-0.6.16.zip` > "Mevcut olanı yüklenenle değiştir".
4. Araçlar > İçe Aktarım Dry-Run > **9)** > **Eksik meslek önizlemesi**. Beklenen: **19 ücret, 19 oluşturulacak, 0 atlanan**. Önizleme hiçbir şey yazmaz.
   Sayı farklıysa durun ve tabloyu bildirin.
5. `wp-config.php` içine apply sabitlerini **geçici** ekleyin: `MAVIBELGE_IMPORT_APPLY_ENABLED`, `MAVIBELGE_IMPORT_ADMIN_APPLY_ENABLED`,
   `MAVIBELGE_IMPORT_PRODUCTION_APPLY_ENABLED` (üçü de `true`) ve `MAVIBELGE_IMPORT_PRODUCTION_HOST` (`'mavibelge.com.tr'`).
6. Önizlemeyi yenileyin, ekrandaki `MESLEK EKLE <12 karakter>` ifadesini aynen yazın, **Meslekleri taslak olarak ekle**. Sonuç: 19 kayıt.
7. Apply sabitlerini **hemen silin**.

Bu noktada ziyaretçi için hiçbir şey değişmez; 19 meslek taslaktır.

## 4. Yayın (müşteri onayından sonra, meslek meslek)

Onay listesi: `raporlar/meslek-pdf-kurtarma/musteri-onay-listesi-20261216.xlsx` > "Kodu Beklenen Meslekler".

1. Yeterlilikler > mesleği açın. Müşterinin verdiği **MYK kodunu** girin; resmî ad farklıysa başlığı düzeltin.
2. **Yayımla.** Meslek sektör sayfasında ve Meslekler listesinde görünür; ücret satırı kendiliğinden meslek sayfasına bağlanır.
3. Müşterinin sınav yetkisi olmadığını bildirdiği meslek taslak kalır (gerekirse ücreti de pasife alınır).

Kod boşken de yayınlanabilir (kod alanı isteğe bağlıdır), ama sayfada "Bu Yeterlilik İçin Başvur" düğmesi çıkar. Yetki teyidi olmadan yayınlamayın.

## 5. Geri alma

Bölüm 9'da apply sabitleri açıkken `MESLEK EKLEME GERI AL <12 karakter>`: oluşturulan 19 taslak silinir, ücretler yeniden bağlantısız olur. Taslaklardan biri
bile düzenlendiyse veya yayınlandıysa geri alma reddedilir (`changed_since_apply`); o durumda meslek panelden taslağa alınır.

## 6. Bilinmesi gereken yan etki

Veri dosyası (`fees.manifest.json`) bu 19 ücreti hâlâ bağlantısız gösterir. Bu yüzden uygulamadan sonra aynı ekranın diğer bölümleri farklı konuşur
(yerel testte ölçüldü):

- **3) aşama önizlemesi:** 19 ücret "çakışma (conflict)" görünür ve "tüm aşamalar" uygulanamaz durumda kalır.
- **6) ücret yayını:** 103 ücretin 84'ü "yayında", 19'u "oluşturulmamış" görünür; satır açıklaması "henüz oluşturulmadı (önce all aşaması)" der.

Bu ifade yanıltıcıdır: 19 ücret sitededir ve yayındadır, hiçbir şey silinmemiştir. Bu nedenle **"all" aşamasını çalıştırmayın**; gerek yoktur.
Site ve ziyaretçi sayfaları etkilenmez, iki bölüm de bu kayıtlara yazmaz. 6. bölümün toplu geri alması da bu 19 ücreti kapsamaz;
gerekirse ücretler panelden tek tek yönetilir.
