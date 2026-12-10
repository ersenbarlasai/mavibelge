# Meslek grubu düzeltmesi — canlı uygulama yönergesi (2026-12-10)

> Kim uygular: site sahibi / sistem yöneticisi (Claude canlı panele giremez, sunucuya bağlanmaz).
> Ne değişir: meslek grupları fiyat tarifesindeki gruplara göre — liman meslekleri + MHC Mobil Vinç → **Lojistik**, 5 elektrik mesleği → yeni **Elektrik** grubu,
> 4 metal kesim/levha mesleği → **Metal**; Mobil Vinç yeterliliği hem İş Makineleri hem Lojistik'te. Ayrıntı: [`raporlar/meslek-grubu-tarife-duzeltmesi-20261209.md`](../../raporlar/meslek-grubu-tarife-duzeltmesi-20261209.md).
> Ne değişMEZ: ad, fiyat, seçenek, düzey, MYK kodu, KDV/basım metni, yayın durumu. Hiçbir kayıt yayından kalkmaz, hiçbir grup/kayıt silinmez.
> **Tam içe aktarma ÇALIŞTIRILMAZ.** Yalnız bölüm **7) Meslek grubu düzeltmesi** kullanılır.

## 0. Paketler (yerel: `wordpress-site/dist-packages/faz17-20261209/`)

| Dosya | SHA-256 |
|---|---|
| `mavibelge-core-0.5.7.zip` | `96f7fac5fed69cb1a80c3d5d0f65e056c5732a75e07a0456d53c18f8e937a11f` |
| `mavibelge-theme-0.6.12.zip` | `9f9e221a4820c442c4af4998c43b0633493a25c2591eb37846482db3d9f765ac` |
| `mavibelge-ucret-verisi-20261020-622c66c7.zip` | `6b9fcbe59c8dc7f560dcea4d6732a38e79bcc3788ca41c4c9d380ee54039c154` |

Yüklemeden önce bilgisayarda kontrol (PowerShell): `Get-FileHash <dosya> -Algorithm SHA256` — değer tablodakiyle birebir aynı olmalı.

**Dikkat — bu kurulum Faz 16'yı da getirir.** Canlıda son doğrulanan eklenti 0.5.4 (Faz 15 ücret paketi 0.5.5 kullanıcı tarafından yüklendi), Faz 16 (eklenti 0.5.6 / tema 0.6.11)
canlıya hiç kurulmadı. 0.5.7 / 0.6.12 kurulunca online başvuru formundaki meslek listesi de **yayındaki ücret kayıtlarından** oluşur (103 seçenek, `?ucret=` ön seçimi).
Bu, Faz 16 raporunda anlatılan davranıştır: [`raporlar/basvuru-meslek-ucret-faz16-raporu-20261020.md`](../../raporlar/basvuru-meslek-ucret-faz16-raporu-20261020.md).

## 1. Önce: yedek ve not (ZORUNLU)

1. DirectAdmin'den **veritabanı yedeği** + `public_html/wp-content` yedeği alın; ikisini bilgisayara indirip açılabildiğini kontrol edin.
2. `wp-config.php`'nin bir kopyasını alın (`wp-config.php.yedek-20261210`, web kökü dışında saklayın).
3. Yönetim > Eklentiler'de "Mavi Belge Core" sürümünü, Görünüm > Temalar'da "Mavi Belge" sürümünü not edin.
4. Mümkünse trafik az iken (akşam) yapın. Toplam süre ~20 dakika.

## 2. Eklenti 0.5.7

Eklentiler > Yeni Ekle > **Eklenti Yükle** > `mavibelge-core-0.5.7.zip` > Şimdi Kur > **"Mevcut olanı yüklenenle değiştir"**. Eklenti etkin kalır.
Kontrol: Eklentiler ekranında sürüm **0.5.7**; Araçlar > Mavi Belge Sağlık sayfası hatasız açılır; ana sayfa açılır.

## 3. Tema 0.6.12

Görünüm > Temalar > Yeni Ekle > **Tema Yükle** > `mavibelge-theme-0.6.12.zip` > **"Mevcut olanı yüklenenle değiştir"**.
Kontrol: tema sürümü **0.6.12**; ana sayfa, Sınav Ücretleri, bir yeterlilik detayı açılır. (Bu an itibarıyla görünen gruplar HENÜZ değişmedi — veri §6'da düzeltilir.)

## 4. Veri paketi

1. `mavibelge-ucret-verisi-20261020-622c66c7.zip` dosyasını **web kökü dışında YENİ bir dizine** açın, örn. `/home/<hesap>/mavibelge-data-20261210/content/`
   (içinde 5 JSON: `sectors`, `qualifications`, `fees`, `fee-publication` manifestleri + `tariff-group-corrections.json`). **Eski veri dizinini silmeyin.**
2. `wp-config.php`'deki mevcut satırın eski değerini not edip yeni dizine çevirin:

   ```php
   define( 'MAVIBELGE_IMPORT_MANIFEST_DIR', '/home/<hesap>/mavibelge-data-20261210/content' );
   ```

## 5. Önizleme (salt okunur — veritabanına HİÇBİR ŞEY yazmaz)

Araçlar > **İçe Aktarım Dry-Run** > en altta **7) Meslek grubu düzeltmesi (2026-12-09.1)** > **"Grup düzeltme önizlemesi (salt okunur)"**.

Beklenen:
- Özet: **36 satır**, uygulanacak 36, **engelli 0** (1 yeni grup Elektrik + 5 grup alanı + 15 yeterlilik + 15 ücret).
- Panelden başka alanı düzenlenmiş kayıtlar "yerel düzenlemeler korunur" durumunda görünebilir — normaldir, düzenleme korunur.

**DUR** (uygulamayın, ekran görüntüsünü bana iletin) eğer:
- `manifest_not_corrected` → eski veri dizini okunuyor (§4 sabiti yanlış).
- Engelli > 0 (`group_differs`, `base_unrecognized`, `not_found`, `slug_taken`…) → bir kayıt elle başka gruba taşınmış veya beklenmeyen durumda.
- Satır sayısı 36 değil.

## 6. Uygula

1. `wp-config.php`'ye, "That's all, stop editing!" satırından **önce**, geçici olarak ekleyin:

   ```php
   define( 'MAVIBELGE_IMPORT_APPLY_ENABLED', true );
   define( 'MAVIBELGE_IMPORT_ADMIN_APPLY_ENABLED', true );
   define( 'MAVIBELGE_IMPORT_PRODUCTION_APPLY_ENABLED', true );
   define( 'MAVIBELGE_IMPORT_PRODUCTION_HOST', 'mavibelge.com.tr' ); // tarayıcı adres çubuğundaki host BİREBİR (www varsa www.mavibelge.com.tr)
   ```

   `WP_ENVIRONMENT_TYPE` canlıda tanımlı değilse WordPress `production` sayar; `staging`/`local` olarak tanımlıysa DOKUNMAYIN ve bana yazın.
2. Sayfayı yenileyin, bölüm 7'de **önizlemeyi yeniden** alın (yine 36 / engel 0).
3. Ekranda yazan onay ifadesini **birebir** yazın: `GRUP DUZELT <12 karakter>` → **Uygula**. Sonuç: "tamamlandı, 36 kayıt".
4. **Hemen** §6.1'deki dört satırı `wp-config.php`'den silin. Sayfayı yenileyin: apply durumu "KAPALI".

## 7. Doğrula

- Bölüm 7'yi tekrar önizleyin: **36 "zaten düzeltilmiş"**, uygulanacak 0 (ikinci kez uygulamak hiçbir şey değiştirmez).
- Sınav Ücretleri > Sektör **İş Makineleri**: Liman / Terminal Çekici / MHC **yok**; "Mobil Vinç Operatörü (İş Makineleri Grubu)" **var**.
- Sektör **Lojistik**: liman meslekleri + "Mobil Vinç Operatörü (MHC, Sahil ve Gemi Vinci)" var.
- Sektör **Elektrik**: 5 kayıt (pano, tesisatçı S3/S4, elektro-mekanik, işletme elektrik bakımcısı). **Enerji**: yalnız 3 kazan/kızgın yağ ücreti.
- Ana sayfa: **15** sektör kartı (Elektrik dahil), metinde "15 sektörde".
- Mobil Vinç yeterlilik detayı: kahramanda İş Makineleri + Lojistik bağlantısı.
- Fiyatlar aynı (örnek birkaç kayıt). Toplam "103 ücret kaydından".
- Online Başvuru: meslek listesinde 103 seçenek.
- Sunucuda/eklentide sayfa önbelleği (LiteSpeed, WP Super Cache vb.) varsa **önbelleği temizleyin**; Cloudflare varsa "Purge Everything".

Notlar: Enerji'de 3 ücret kalır ama bağlı yeterlilik kalmaz (kazan meslekleri MYK kodsuz) — Enerji yeterlilik arşivi boş görünür; bu beklenen durumdur.
Eski adresler (`/sektor/enerji/`, `/sektor/is-makineleri/`) çalışmaya devam eder; yeni `/sektor/elektrik/` oluşur.

## 8. Geri dönüş

- **Araçla geri alma** (tercih): §6.1 sabitlerini tekrar ekleyin, bölüm 7 önizlemesinde çıkan `GRUP DUZELTME GERI AL <12 karakter>` ifadesiyle geri alın,
  sabitleri silin. Uygulamadan sonra bu kayıtlardan biri panelde değiştirildiyse araç geri almayı **reddeder** (`changed_since_apply`) — o zaman yedek.
- **Yedekten**: §1 veritabanı + `wp-content` yedeği; `wp-config.php` kopyası. Eklenti/tema eski zip'leri `dist-packages/` altında.

## 9. Sonra bana iletin

Önizleme özeti (36 / engel 0), uygulama sonucu ve §7 kontrolleri; bir şey farklıysa ekran görüntüsü. Bu bilgilerle `raporlar/proje-durumu.md` ve canlı geçiş kaydı güncellenir.
