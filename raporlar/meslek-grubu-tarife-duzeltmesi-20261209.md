# Meslek grupları — fiyat tarifesi grubuna göre düzeltme (2026-12-09)

> Müşteri talimatı (2026-12-09): "MESLEK GRUPLARI YANLIŞ. FİYAT BİLGİSİNDEKİ GRUPLARA GÖRE YAPILACAK. İŞ MAKİNESİNDE LİMAN MESLEKLERİ, ENERJİDE ELEKTRİK MESLEKLERİ MEVCUT."
>
> Kapsam: eklenti **0.5.7**, tema **0.6.12**, düzeltme belgesi `wordpress-site/data/content/tariff-group-corrections.json` sürüm **2026-12-09.1**. YEREL çalışma; commit/push/deploy YOK; canlı/staging veritabanına yazılmadı.

## 1. Kök neden

1. **Grup kaynağı yanlıştı.** 103 ücretin `sector_slug` alanı ilk aktarımda (Faz 6/15) statik sitenin `tanitim-site/assets/data/fees.js` gruplamasından ve meslek adı benzerliğinden geldi; 2026 PDF tarifesindeki **grup başlıkları** esas alınmadı. Statik kaynak liman/terminal mesleklerini ve MHC Mobil Vinç'i "İş Makineleri", beş elektrik mesleğini "Enerji", metal kesim/levha işleme mesleklerini "Makine" altında tutuyordu.
2. **Model tek grup varsayıyordu.** Yeterlilik manifesti tek `sector_slug`, içe aktarma tek `sector_term_id` yazıyordu. Mobil Vinç (12UY0061-3/04) tarifede iki grupta (İş Makineleri Grubu + Ulaştırma&Lojistik) olduğu hâlde tek gruba bağlanabiliyordu.
3. **Elektrik grubu yoktu.** Site 14 grupla kuruldu; tarifedeki "ELEKTRİK GRUBU" karşılıksızdı.
4. **"Fiyatlı" filtresi grup bilmiyordu.** `get_active_fee_qualification_ids()` grubu yok sayıyordu; çoklu grupta başka grubun ücreti filtreye sızabilirdi.
5. **Mevcut veriyi düzeltecek dar yol yoktu.** Tam içe aktarma yönetici düzenlemelerini `conflict` sayar; canlı 103 ücreti yeniden aktarmak hem gereksiz hem riskli.

Tarife grubu **resmî MYK sektörü değildir**; sitedeki "meslek grubu" bundan sonra tarifedeki grup başlığıdır.

## 2. Ne yapıldı

- **Kanıt:** `wordpress-site/tools/fees/pdf-observations.json` — 103 satırın her biri PDF sayfa + grup başlığıyla (gözlem indeksi = ücret sırası). Ad benzerliği kullanılmadı; eşleme `tools/fees/test-tariff-groups.js` ile 103/103 grup başlığına karşı doğrulanır.
- **Sürümlü kayıt bazlı düzeltme katmanı:** `data/content/tariff-group-corrections.json` (15 ücret, 15 yeterlilik, 1 yeni grup, 7 grup alanı değişikliği; her satır PDF kanıtıyla). Manifestler `tools/import/build-manifest.js` ile bu belgeden deterministik üretilir; JSON elle düzenlenmedi. Doğrulayıcı gevşetilmedi: belge eklentideki sabitlerle birebir karşılaştırılır.
- **Yeterlilik şeması 3.0.0:** `sector_slugs` (sıralı, tekil) + yönetilen alan `sector_term_ids`. Eski tek-terim hash'i (0.5.6) eski biçim olarak tanınır.
- **Mobil Vinç:** TEK yeterlilik kaydı, iki grup (İş Makineleri + Lojistik). Sahte ikinci yeterlilik YOK. İki tarife ücreti ayrı kalır: "İş Makineleri Grubu" → İş Makineleri, "MHC, Sahil ve Gemi Vinci" → Lojistik. Filtrede sızma yok (`get_active_fee_qualification_ids( $sector_slug )`).
- **Elektrik grubu:** ad "Elektrik", ikon `bolt`, görsel `real-elektrik-1.png` (Enerji'nin ŞİMDİKİ görseli — elektrikçi fotoğrafı; yeni görsel UYDURULMADI). Enerji: ikon `flame`, görselsiz (kazan görseli yok; genel kahraman görseli kullanılır).
- **Değişmeyenler:** source_key kimlikleri, ad, fiyat, 145 seçenek, düzey, MYK kodu, 19 bağlantısız kayıt (kod uydurulmadı), %20 KDV dahil / 1.500 TL basım hariç metni, yayın kararları (103 publish). 6 hash onayı yayılmadı: yalnız grup dışı alanları değişmemiş 3 kayıt `group_correction` sürekliliğiyle taşındı (`raporlar/veri-aktarim-raporlari/ucret-2026-onay/grup-duzeltme-onay-surekliligi.md`).
- **Mevcut veri için dar bakım aracı:** Araçlar > İçe Aktarım > **7) Meslek grubu düzeltmesi** (`MaviBelge_Core_Import_Group_Correction`). Önizleme salt okunur; uygula yalnız grup alanları + ilişkiler + taban hash + (araçla yayınlanmış ücretlerde) yayın işaretini yazar; yayından kaldırma yok; terim/kayıt silme yok (geri almada yalnız aracın oluşturduğu boş Elektrik terimi). Kapılar: yetki (`manage_options` + tarife yetkisi), action-özel nonce, onay özeti + ifade, apply sabitleri, import kilidi, tek transaction, katı readback, audit. İkinci çalıştırma no-op. Geri alma yalnız arada hiçbir şey değişmediyse.

## 3. Grup sayıları (önce → sonra)

Boşalan grup YOK; hiçbir terim silinmez, eski grup URL'leri çalışır.

| grup | ücret önce | ücret sonra | yeterlilik önce | yeterlilik sonra |
|---|---|---|---|---|
| Makine (`makine`) | 13 | 9 | 13 | 9 |
| Metalurji (`metalurji`) | 7 | 7 | 7 | 7 |
| Metal (`metal`) | 7 | 11 | 5 | 9 |
| Lojistik (`lojistik`) | 7 | 13 | 6 | 12 |
| İş Makineleri (`is-makineleri`) | 13 | 7 | 6 | 1 |
| Plastik (`plastik`) | 3 | 3 | 3 | 3 |
| Enerji (`enerji`) | 8 | 3 | 5 | 0 |
| Cam (`cam`) | 3 | 3 | 3 | 3 |
| Tekstil (`tekstil`) | 13 | 13 | 6 | 6 |
| İnşaat (`insaat`) | 12 | 12 | 12 | 12 |
| Mobilya (`mobilya`) | 3 | 3 | 3 | 3 |
| Maden (`maden`) | 4 | 4 | 4 | 4 |
| Mermer (`mermer`) | 3 | 3 | 3 | 3 |
| Güzellik ve Saç Bakım (`guzellik-sac-bakim`) | 7 | 7 | 7 | 7 |
| Elektrik (`elektrik`) | 0 | 5 | 0 | 5 |
| **toplam** | 103 | 103 | 83 (grup bağı 83) | 83 (grup bağı 84) |

Notlar:
- **Enerji:** 3 ücret (Sıcak Su Kazanı, Kızgın Yağ, Buhar Kazanı) kalır; üçü de MYK kodsuz/bağlantısız olduğundan Enerji'de **yeterlilik kalmaz** (yeterlilik arşivinde 0 kart). Terim ve URL korunur; ücret filtresi 3 satır gösterir.
- **İş Makineleri:** 7 ücret kalır; tek bağlı yeterlilik Mobil Vinç (diğerleri bağlantısız).
- Yeterlilik grup bağı 83 → 84 (Mobil Vinç iki grupta).

## 4. Belirsiz / karar gerektiren kayıtlar (ayrı liste)

| konu | kayıtlar | uygulanan | neden |
|---|---|---|---|
| "MERMER &MADEN GRUBU" tek tarife başlığı | #40–#46 (7 ücret) | Maden (4) / Mermer (3) ayrı kaldı | Kullanıcı: Maden ve Mermer birleştirilmez. Tarife başlığı birleşik; ayrım kurum kararıdır. |
| "İNŞAAT&İŞ MAKİNELERİ GRUBU" başlığı | #72–#83 (12 ücret) | İnşaat | Başlık altında iş makinesi mesleği yok (hepsi inşaat); gerçek iş makineleri ayrı "İŞ MAKİNELERİ GRUBU" başlığında (#84–#90). |
| Mobil Vinç ortak yeterlilik | 12UY0061-3/04; ücret #25 (MHC) ve #84 (İş Makineleri Grubu) | Tek yeterlilik iki grupta | İki ayrı tarife satırı, aynı MYK yeterliliği. |
| Kazan meslekleri | #17–#19 | Enerji'de kaldı | Tarifede "ENERJİ GRUBU". Kodsuz; kod uydurulmadı. |
| 19 bağlantısız ücret | `raporlar/veri-aktarim-raporlari/ucret-2026-onay/baglantisiz-19-kayit.md` | Grup tarifeden; kod YOK | Kod uydurulmaz. |

## 5. 103 ücretin önce/sonra tablosu

Grup başlığı kanıtı: `tools/fees/pdf-observations.json` (PDF `2026 YENİ MESLEKLİ ÜCRET TARİFESİ.pdf` SHA-256 `87d1002b…7832627e` ve güzellik tarifesi). Kalın: değişen grup.

| # | source_key (değişmez) | meslek | sv | MYK kodu | eski grup | yeni grup | PDF grup başlığı (sayfa) | durum |
|---|---|---|---|---|---|---|---|---|
| 1 | fee:guzellik-sac-bakim:4:guzellik-uzmani | Güzellik Uzmanı | 4 | 16UY0244-4/02 | guzellik-sac-bakim | guzellik-sac-bakim | guz s.2 "GÜZELLİK VE KUAFÖRLÜK GRUBU MESLEKLERİMİZ" | aynı |
| 2 | fee:guzellik-sac-bakim:4:epilasyon-uzmani | Epilasyon Uzmanı | 4 | 18UY0344-4/00 | guzellik-sac-bakim | guzellik-sac-bakim | guz s.2 "GÜZELLİK VE KUAFÖRLÜK GRUBU MESLEKLERİMİZ" | aynı |
| 3 | fee:guzellik-sac-bakim:4:kuafor | Kuaför | 4 | 16UY0245-4/02 | guzellik-sac-bakim | guzellik-sac-bakim | guz s.2 "GÜZELLİK VE KUAFÖRLÜK GRUBU MESLEKLERİMİZ" | aynı |
| 4 | fee:guzellik-sac-bakim:3:cilt-bakim-uygulayicisi | Cilt Bakım Uygulayıcısı | 3 | 17UY0280-3/01 | guzellik-sac-bakim | guzellik-sac-bakim | guz s.2 "GÜZELLİK VE KUAFÖRLÜK GRUBU MESLEKLERİMİZ" | aynı |
| 5 | fee:guzellik-sac-bakim:3:makyaj-uygulayicisi | Makyaj Uygulayıcısı | 3 | 16UY0242-3/02 | guzellik-sac-bakim | guzellik-sac-bakim | guz s.2 "GÜZELLİK VE KUAFÖRLÜK GRUBU MESLEKLERİMİZ" | aynı |
| 6 | fee:guzellik-sac-bakim:3:protez-tirnak-uygulayicisi | Protez Tırnak Uygulayıcısı | 3 | 16UY0247-3/00 | guzellik-sac-bakim | guzellik-sac-bakim | guz s.2 "GÜZELLİK VE KUAFÖRLÜK GRUBU MESLEKLERİMİZ" | aynı |
| 7 | fee:guzellik-sac-bakim:3:kozmetik-urunler-tanitim-ve-uygulama-elemani | Kozmetik Ürünler Tanıtım ve Uygulama Elemanı | 3 | 17UY0286-3/01 | guzellik-sac-bakim | guzellik-sac-bakim | guz s.2 "GÜZELLİK VE KUAFÖRLÜK GRUBU MESLEKLERİMİZ" | aynı |
| 8 | fee:makine:3:makine-bakimci | Makine Bakımcı | 3 | 10UY0002-3/03 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 9 | fee:makine:4:makine-bakimci | Makine Bakımcı | 4 | 10UY0002-4/03 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 10 | fee:makine:5:makine-bakimci | Makine Bakımcı | 5 | 10UY0002-5/03 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 11 | fee:makine:3:nc-cnc-tezg-h-iscisi | NC/CNC Tezgâh İşçisi | 3 | 14UY0202-3/01 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 12 | fee:makine:4:nc-cnc-tezg-h-iscisi | NC/CNC Tezgâh İşçisi | 4 | 14UY0202-4/01 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 13 | fee:makine:4:tel-makineleri-operatoru | Tel Makineleri Operatörü | 4 | 18UY0351-4/00 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 14 | fee:makine:3:makine-montajcisi | Makine Montajcısı | 3 | 12UY0105-3/00 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 15 | fee:makine:3:tornaci | Tornacı | 3 | 15UY0227-3/00 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 16 | fee:makine:3:frezeci | Frezeci | 3 | 12UY0081-3/00 | makine | makine | yeni s.1 "MAKİNE GRUBU" | aynı |
| 17 | fee:enerji:3:sicak-su-kazani-operatoru | Sıcak Su Kazanı Operatörü | 3 | — (bağlantısız) | enerji | enerji | yeni s.1 "ENERJİ GRUBU" | aynı |
| 18 | fee:enerji:4:kizgin-yag-operatoru | Kızgın Yağ Operatörü | 4 | — (bağlantısız) | enerji | enerji | yeni s.1 "ENERJİ GRUBU" | aynı |
| 19 | fee:enerji:4:buhar-kazani-operatoru | Buhar Kazanı Operatörü | 4 | — (bağlantısız) | enerji | enerji | yeni s.1 "ENERJİ GRUBU" | aynı |
| 20 | fee:lojistik:3:koprulu-vinc-operatoru | Köprülü Vinç Operatörü | 3 | — (bağlantısız) | lojistik | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | aynı |
| 21 | fee:lojistik:3:endustriyel-tasimaci | Endüstriyel Taşımacı | 3 | 13UY0145-3 | lojistik | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | aynı |
| 22 | fee:lojistik:3:servis-araci-soforu | Servis Aracı Şoförü | 3 | 17UY0328-3 | lojistik | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | aynı |
| 23 | fee:lojistik:2:isaretci | İşaretçi | 2 | 15UY0218-2/01 | lojistik | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | aynı |
| 24 | fee:lojistik:3:liman-kuru-yuk-operasyon-elemani-puantor | Liman Kuru Yük Operasyon Elemanı/Puantör | 3 | 13UY0170-3/02 | lojistik | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | aynı |
| 25 | fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci | Mobil Vinç Operatörü (MHC, Sahil ve Gemi Vinci) | 3 | 12UY0061-3/04 | is-makineleri | **lojistik** | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | DÜZELTİLDİ |
| 26 | fee:is-makineleri:3:liman-rtg-operatoru | Liman RTG Operatörü | 3 | 17UY0268-3 | is-makineleri | **lojistik** | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | DÜZELTİLDİ |
| 27 | fee:is-makineleri:3:liman-forklift-operatoru | Liman Forklift Operatörü | 3 | 12UY0088-3/04 | is-makineleri | **lojistik** | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | DÜZELTİLDİ |
| 28 | fee:lojistik:3:liman-pompa-ve-tank-saha-operatoru | Liman Pompa ve Tank Saha Operatörü | 3 | 12UY0063-3 | lojistik | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | aynı |
| 29 | fee:lojistik:4:liman-operasyon-planlamacisi | Liman Operasyon Planlamacısı | 4 | 15UY0220-4 | lojistik | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | aynı |
| 30 | fee:is-makineleri:3:liman-saha-istif-makineleri-operatoru-crs-ve-ecs | Liman Saha İstif Makineleri Operatörü (CRS ve ECS) | 3 | 12UY0064-3 | is-makineleri | **lojistik** | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | DÜZELTİLDİ |
| 31 | fee:is-makineleri:3:liman-ssg-operatoru | Liman SSG Operatörü | 3 | 17UY0269-3 | is-makineleri | **lojistik** | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | DÜZELTİLDİ |
| 32 | fee:is-makineleri:3:terminal-cekici-operatoru | Terminal Çekici Operatörü | 3 | 15UY0221-3 | is-makineleri | **lojistik** | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | DÜZELTİLDİ |
| 33 | fee:metalurji:3:haddeci | Haddeci | 3 | 13UY0148-3/01 | metalurji | metalurji | yeni s.1 "METALURJİ GRUBU" | aynı |
| 34 | fee:metalurji:4:haddeci | Haddeci | 4 | 13UY0148-4/01 | metalurji | metalurji | yeni s.1 "METALURJİ GRUBU" | aynı |
| 35 | fee:metalurji:4:dokumcu | Dökümcü | 4 | 13UY0173-4/00 | metalurji | metalurji | yeni s.1 "METALURJİ GRUBU" | aynı |
| 36 | fee:metalurji:3:macaci | Maçacı | 3 | 13UY0178-3/00 | metalurji | metalurji | yeni s.1 "METALURJİ GRUBU" | aynı |
| 37 | fee:metalurji:3:refrakterci | Refrakterci | 3 | 12UY0070-3/00 | metalurji | metalurji | yeni s.1 "METALURJİ GRUBU" | aynı |
| 38 | fee:metalurji:4:refrakterci | Refrakterci | 4 | 12UY0070-4/00 | metalurji | metalurji | yeni s.1 "METALURJİ GRUBU" | aynı |
| 39 | fee:metalurji:4:izabeci | İzabeci | 4 | 13UY0149-4/00 | metalurji | metalurji | yeni s.1 "METALURJİ GRUBU" | aynı |
| 40 | fee:maden:3:kirma-eleme-tesis-operatoru | Kırma Eleme Tesis Operatörü | 3 | 16UY0265-3 | maden | maden | yeni s.2 "MERMER &MADEN GRUBU" | aynı |
| 41 | fee:mermer:3:mermer-dogaltas-ocakcisi | Mermer-Doğaltaş Ocakçısı | 3 | 16UY0266-3/01 | mermer | mermer | yeni s.2 "MERMER &MADEN GRUBU" | aynı |
| 42 | fee:mermer:3:mermer-dogaltas-imalat-elemani | Mermer-Doğaltaş İmalat Elemanı | 3 | 17UY0315-3/00 | mermer | mermer | yeni s.2 "MERMER &MADEN GRUBU" | aynı |
| 43 | fee:mermer:4:mermer-dogaltas-ozel-imalat-elemani | Mermer-Doğaltaş Özel İmalat Elemanı | 4 | 16UY0267-4/01 | mermer | mermer | yeni s.2 "MERMER &MADEN GRUBU" | aynı |
| 44 | fee:maden:3:yeralti-hazirlik-iscisi | Yeraltı Hazırlık İşçisi | 3 | 18UY0379-3 | maden | maden | yeni s.2 "MERMER &MADEN GRUBU" | aynı |
| 45 | fee:maden:4:yeralti-hazirlik-iscisi | Yeraltı Hazırlık İşçisi | 4 | 18UY0379-4 | maden | maden | yeni s.2 "MERMER &MADEN GRUBU" | aynı |
| 46 | fee:maden:4:mekanizasyon-iscisi-maden | Mekanizasyon İşçisi (Maden) | 4 | 18UY0363-4 | maden | maden | yeni s.2 "MERMER &MADEN GRUBU" | aynı |
| 47 | fee:mobilya:3:ahsap-mobilya-imalatcisi | Ahşap Mobilya İmalatçısı | 3 | 17UY0301-3/00 | mobilya | mobilya | yeni s.2 "MOBİLYA GRUBU" | aynı |
| 48 | fee:mobilya:4:ahsap-mobilya-imalatcisi | Ahşap Mobilya İmalatçısı | 4 | 17UY0301-4/00 | mobilya | mobilya | yeni s.2 "MOBİLYA GRUBU" | aynı |
| 49 | fee:mobilya:3:mobilya-dosemecisi | Mobilya Döşemecisi | 3 | 17UY0300-3/00 | mobilya | mobilya | yeni s.2 "MOBİLYA GRUBU" | aynı |
| 50 | fee:enerji:5:isletme-elektrik-bakimcisi | İşletme Elektrik Bakımcısı | 5 | 13UY0121-5 | enerji | **elektrik** | yeni s.2 "ELEKTRİK GRUBU" | DÜZELTİLDİ |
| 51 | fee:enerji:3:elektrik-pano-montajcisi | Elektrik Pano Montajcısı | 3 | 12UY0075-3 | enerji | **elektrik** | yeni s.2 "ELEKTRİK GRUBU" | DÜZELTİLDİ |
| 52 | fee:enerji:3:elektrik-tesisatcisi | Elektrik Tesisatçısı | 3 | 15UY0241-3 | enerji | **elektrik** | yeni s.2 "ELEKTRİK GRUBU" | DÜZELTİLDİ |
| 53 | fee:enerji:4:elektrik-tesisatcisi | Elektrik Tesisatçısı | 4 | 15UY0241-4 | enerji | **elektrik** | yeni s.2 "ELEKTRİK GRUBU" | DÜZELTİLDİ |
| 54 | fee:enerji:3:elektro-mekanik-montaj-iscisi | Elektro-Mekanik Montaj İşçisi | 3 | 15UY0206-3 | enerji | **elektrik** | yeni s.2 "ELEKTRİK GRUBU" | DÜZELTİLDİ |
| 55 | fee:plastik:3:plastik-enjeksiyon-uretim-elemani | Plastik Enjeksiyon Üretim Elemanı | 3 | 12UY0069-3/02 | plastik | plastik | yeni s.2 "PLASTİK GRUBU" | aynı |
| 56 | fee:plastik:3:plastik-sisirme-film-uretim-operatoru-ekstruzyon | Plastik Şişirme Film Üretim Operatörü (Ekstrüzyon) | 3 | 13UY0143-3/01 | plastik | plastik | yeni s.2 "PLASTİK GRUBU" | aynı |
| 57 | fee:plastik:3:plastik-profil-uretim-operatoru-ekstruzyon | Plastik Profil Üretim Operatörü (Ekstrüzyon) | 3 | 13UY0142-3/01 | plastik | plastik | yeni s.2 "PLASTİK GRUBU" | aynı |
| 58 | fee:cam:4:endustriyel-cam-isil-islem-elemani | Endüstriyel Cam Isıl İşlem Elemanı | 4 | 18UY0356-4 | cam | cam | yeni s.2 "CAM GRUBU" | aynı |
| 59 | fee:cam:4:endustriyel-cam-isleme-elemani | Endüstriyel Cam İşleme Elemanı | 4 | 18UY0357-4 | cam | cam | yeni s.2 "CAM GRUBU" | aynı |
| 60 | fee:cam:4:endustriyel-cam-kesim-elemani | Endüstriyel Cam Kesim Elemanı | 4 | 18UY0358-4 | cam | cam | yeni s.2 "CAM GRUBU" | aynı |
| 61 | fee:metal:3:celik-kaynakcisi | Çelik Kaynakçısı | 3 | 11UY0010-3/04 | metal | metal | yeni s.3 "METAL GRUBU" | aynı |
| 62 | fee:metal:3:aluminyum-kaynakcisi | Alüminyum Kaynakçısı | 3 | 11UY0014-3/02 | metal | metal | yeni s.3 "METAL GRUBU" | aynı |
| 63 | fee:metal:4:direnc-kaynak-ayarcisi | Direnç Kaynak Ayarcısı | 4 | 11UY0015-4/03 | metal | metal | yeni s.3 "METAL GRUBU" | aynı |
| 64 | fee:metal:4:kaynak-operatoru | Kaynak Operatörü | 4 | 11UY0016-4/03 | metal | metal | yeni s.3 "METAL GRUBU" | aynı |
| 65 | fee:metal:3:endustriyel-boru-montajcisi | Endüstriyel Boru Montajcısı | 3 | 11UY0013-3/02 | metal | metal | yeni s.3 "METAL GRUBU" | aynı |
| 66 | fee:makine:3:metal-kesimci | Metal Kesimci | 3 | 12UY0083-3/02 | makine | **metal** | yeni s.3 "METAL GRUBU" | DÜZELTİLDİ |
| 67 | fee:makine:4:metal-kesim-operatoru | Metal Kesim Operatörü | 4 | 12UY0084-4/02 | makine | **metal** | yeni s.3 "METAL GRUBU" | DÜZELTİLDİ |
| 68 | fee:makine:3:metal-levha-isleme-tezg-h-iscisi | Metal Levha İşleme Tezgâh İşçisi | 3 | 12UY0086-3/02 | makine | **metal** | yeni s.3 "METAL GRUBU" | DÜZELTİLDİ |
| 69 | fee:makine:4:metal-levha-isleme-tezg-h-operatoru | Metal Levha İşleme Tezgâh Operatörü | 4 | 12UY0087-4/02 | makine | **metal** | yeni s.3 "METAL GRUBU" | DÜZELTİLDİ |
| 70 | fee:metal:3:metal-kumlama-iscisi | Metal Kumlama İşçisi | 3 | — (bağlantısız) | metal | metal | yeni s.3 "METAL GRUBU" | aynı |
| 71 | fee:metal:4:metal-yuzey-kaplamaci | Metal Yüzey Kaplamacı | 4 | — (bağlantısız) | metal | metal | yeni s.3 "METAL GRUBU" | aynı |
| 72 | fee:insaat:3:ahsap-kalipci | Ahşap Kalıpçı | 3 | 11UY0011-3/03 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 73 | fee:insaat:3:alci-levha-uygulayicisi | Alçı Levha Uygulayıcısı | 3 | 12UY0054-3/00 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 74 | fee:insaat:3:alci-siva-uygulayicisi | Alçı Sıva Uygulayıcısı | 3 | 12UY0055-3/00 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 75 | fee:insaat:3:betonarme-demircisi | Betonarme Demircisi | 3 | 11UY0012-3/03 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 76 | fee:insaat:3:duvarci | Duvarcı | 3 | 12UY0048-3/01 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 77 | fee:insaat:3:insaat-boyacisi | İnşaat Boyacısı | 3 | 11UY0023-3/02 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 78 | fee:insaat:2:insaat-iscisi | İnşaat İşçisi | 2 | 16UY0253-2/00 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 79 | fee:insaat:3:isi-yalitimcisi | Isı Yalıtımcısı | 3 | 12UY0057-3/01 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 80 | fee:insaat:3:iskele-kurulum-elemani | İskele Kurulum Elemanı | 3 | 12UY0056-3/01 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 81 | fee:insaat:3:pvc-dograma-montajcisi | PVC Doğrama Montajcısı | 3 | 14UY0195-3/00 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 82 | fee:insaat:3:seramik-karo-kaplamacisi | Seramik Karo Kaplamacısı | 3 | 12UY0051-3/01 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 83 | fee:insaat:3:sivaci | Sıvacı | 3 | 11UY0024-3/02 | insaat | insaat | yeni s.3 "İNŞAAT&İŞ MAKİNELERİ GRUBU" | aynı |
| 84 | fee:is-makineleri:3:kule-vinc-operatoru | Kule Vinç Operatörü | 3 | — (bağlantısız) | is-makineleri | is-makineleri | yeni s.3 "İŞ MAKİNELERİ GRUBU" | aynı |
| 85 | fee:is-makineleri:3:ekskavator-operatoru | Ekskavatör Operatörü | 3 | — (bağlantısız) | is-makineleri | is-makineleri | yeni s.3 "İŞ MAKİNELERİ GRUBU" | aynı |
| 86 | fee:is-makineleri:3:mobil-vinc-operatoru-is-makineleri-grubu | Mobil Vinç Operatörü (İş Makineleri Grubu) | 3 | 12UY0061-3/04 | is-makineleri | is-makineleri | yeni s.3 "İŞ MAKİNELERİ GRUBU" | aynı |
| 87 | fee:is-makineleri:3:kazici-yukleyici-beko-loder-operatoru | Kazıcı Yükleyici (Beko Loder) Operatörü | 3 | — (bağlantısız) | is-makineleri | is-makineleri | yeni s.3 "İŞ MAKİNELERİ GRUBU" | aynı |
| 88 | fee:is-makineleri:3:beton-santral-operatoru | Beton Santral Operatörü | 3 | — (bağlantısız) | is-makineleri | is-makineleri | yeni s.3 "İŞ MAKİNELERİ GRUBU" | aynı |
| 89 | fee:is-makineleri:3:beton-transmikser-operatoru | Beton Transmikser Operatörü | 3 | — (bağlantısız) | is-makineleri | is-makineleri | yeni s.3 "İŞ MAKİNELERİ GRUBU" | aynı |
| 90 | fee:is-makineleri:3:beton-pompa-operatoru | Beton Pompa Operatörü | 3 | — (bağlantısız) | is-makineleri | is-makineleri | yeni s.3 "İŞ MAKİNELERİ GRUBU" | aynı |
| 91 | fee:tekstil:3:on-terbiye-operatoru | Ön Terbiye Operatörü | 3 | 13UY0139-3/01 | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 92 | fee:tekstil:3:boyama-operatoru | Boyama Operatörü | 3 | 13UY0138-3/01 | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 93 | fee:tekstil:3:bitim-islemleri-operatoru | Bitim İşlemleri Operatörü | 3 | 13UY0137-3/01 | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 94 | fee:tekstil:3:on-iplik-operatoru | Ön İplik Operatörü | 3 | 11UY0039-3/02 | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 95 | fee:tekstil:2:iplik-egirme-operatoru | İplik Eğirme Operatörü | 2 | 11UY0037-2/01 | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 96 | fee:tekstil:2:iplik-bitim-isleri-operatoru | İplik Bitim İşleri Operatörü | 2 | 11UY0036-2/01 | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 97 | fee:tekstil:3:dokuma-operatoru | Dokuma Operatörü | 3 | — (bağlantısız) | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 98 | fee:tekstil:4:dokuma-operatoru | Dokuma Operatörü | 4 | — (bağlantısız) | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 99 | fee:tekstil:3:tahar-operatoru | Tahar Operatörü | 3 | — (bağlantısız) | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 100 | fee:tekstil:3:cozgu-operatoru | Çözgü Operatörü | 3 | — (bağlantısız) | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 101 | fee:tekstil:4:orme-operatoru | Örme Operatörü | 4 | — (bağlantısız) | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 102 | fee:tekstil:3:cozgulu-orme-operatoru | Çözgülü Örme Operatörü | 3 | — (bağlantısız) | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |
| 103 | fee:tekstil:3:atkili-orme-operatoru | Atkılı Örme Operatörü | 3 | — (bağlantısız) | tekstil | tekstil | yeni s.4 "TEKSTİL GRUBU" | aynı |

## 6. Kurulum ve canlı veriye uygulama sırası (yapılmadı — kullanıcı onayıyla)

Bu turda staging/canlıya HİÇBİR şey kurulmadı veya yazılmadı. Önce staging, sonra canlı; her ortamda önce yedek (veritabanı + `wp-content`) ve geri dönüş denemesi.

1. **Eklenti 0.5.7** (`mavibelge-core-0.5.7.zip`) kur. Etkinleştirme şema değiştirmez; yeni option yalnız uygulamada yazılır.
2. **Tema 0.6.12** (`mavibelge-theme-0.6.12.zip`) kur.
3. **Ücret veri paketi** (`mavibelge-ucret-verisi-20261020-622c66c7.zip`) içeriğini `MAVIBELGE_IMPORT_MANIFEST_DIR` dizinine koy (5 JSON + `tariff-group-corrections.json`).
4. **Araçlar > İçe Aktarım Dry-Run > 7) Meslek grubu düzeltmesi > "Grup düzeltme önizlemesi"** (salt okunur). Beklenen: 36 satır, engel 0. Yönetici düzenlemesi olan kayıtlar `ready_local_edits` (korunur). Engel varsa DUR; satırdaki engel kodunu incele.
5. Apply sabitlerini geçici aç (`docs/admin-import-operations.md` §7), **"GRUP DUZELT <özet ilk 12>"** ifadesiyle uygula. Sabitleri kapat.
6. Doğrula: ikinci önizleme 36 "zaten düzeltilmiş"; Sınav Ücretleri İş Makineleri filtresinde liman/MHC yok, Lojistik'te var, Elektrik 5 kayıt; anasayfa 15 grup; Mobil Vinç detayında iki grup.
7. Gerekirse geri al: aynı bölümde **"GRUP DUZELTME GERI AL <özet ilk 12>"** (arada kayıt değiştiyse reddedilir).
8. Görsel eşlemesini (bölüm 2) yeniden kaydet: liste artık `elektrik` içerir. (Grup aracı için gerekmez; sonraki tam önizleme için gerekir.)

**Tam içe aktarma ÇALIŞTIRILMAZ.** Canlıdaki 103 ücret yeniden aktarılmaz.

**Önbellek:** uygulama ve geri alma `mavibelge_core_cache_gen` nesnesini artırır; eklentinin katalog önbelleği geçersizleşir. Sunucu/CDN sayfa önbelleği varsa ayrıca temizlenmeli (bu depodan doğrulanamaz).

**Eski URL'ler:** `/sektor/is-makineleri/`, `/sektor/enerji/` vb. hepsi kalır (terim silinmez, slug değişmez). Yeni `/sektor/elektrik/` uygulamayla oluşur.

## 7. Canlıya uygulanmayan / doğrulanmayan

- Staging ve canlıda eklenti/tema/veri kurulmadı; bakım aracı gerçek canlı veride çalıştırılmadı. Canlıdaki gerçek kayıt kimlikleri, panel düzenlemeleri ve yayın işaretleri bilinmiyor: önizleme bunları gerçek veriden hesaplar.
- Canlıda ücretler kullanıcı tarafından **elle** etkinleştirildi (Faz 15 notu). Elle etkinleştirilmiş ücretlerde yayın işareti yoktur; araç işareti yalnız varsa yeniden bağlar, yoksa işaret yazmaz (yerel testte iki durum da kapsandı — PHP birim).
- Sunucu sayfa önbelleği / CDN davranışı doğrulanmadı.
- Commit/push/PR yapılmadı.

## 8. Gerçekten çalışan testler (QA klonu `E:\PROJELER\MaviBelge-qa-faz17`, PHP 7.3.33 / WordPress 6.9.9 Docker)

- PHP birim: 1687 PASS / 0 FAIL, çıkış 0.
- Grup düzeltme runtime (`tools/runtime-test/group-correction.sh`, 0.5.6 eski veriden): **57/57**, çıkış 0; ana DB farkı 0, debug.log 0 satır. Chrome masaüstü + 375 px ekranları `E:\PROJELER\MaviBelge-qa-faz17-loglar\gc5\screens\`.
- Tam kapı, ilk koşu (tam1, 2026-12-09): 60 PASS / 2 FAIL, çıkış 2. İki FAIL eski test beklentisiydi (boş hedefte `all` create 33 → 34 = 15 grup + 19 bağlantısız ücret; veri paketi 4 → 5 JSON). `scripts/admin-import-runtime.php` ve `fee-catalog-test.js` güncellendi.
- Tam kapı, ikinci koşu (tam2, 2026-12-10, düzeltmelerden sonra): **62 PASS / 0 FAIL, çıkış 0, "TÜM KAPILAR GEÇTİ (yerel)"**. Eklenti birim testleri iki koşuda 1687/1687, byte-eşit. Tek ATLANDI notu eski ve bilinen: Güzellik PDF'inin s.2'sinde metin katmanı yok (kapı PASS).
- Not: 2026-12-10 sabahı Docker Desktop kapalıyken `admin-import.sh` tek başına çıkış 0 verdi (hiç test koşmadan). Bu sonuç SAYILMADI; Docker başlatılıp tam kapı yeniden koşuldu. Betiğin Docker yokken 0 dönmesi ayrı bir düzeltme konusudur.

## 9. Paketler (2026-12-10; `wordpress-site/dist-packages/faz17-20261209/`, eski paketler ezilmedi)

QA klonundan (LF blob düzeni) üretildi; `--check` ile kaynakla BYTE-EŞİT; paket testleri 27/27, veri paketi testleri 14/14. QA klonu kaynak ağacı çalışma kopyasıyla satır sonu dışında birebir (diff 0).

| Dosya | SHA-256 |
|---|---|
| `mavibelge-core-0.5.7.zip` | `96f7fac5fed69cb1a80c3d5d0f65e056c5732a75e07a0456d53c18f8e937a11f` |
| `mavibelge-theme-0.6.12.zip` | `9f9e221a4820c442c4af4998c43b0633493a25c2591eb37846482db3d9f765ac` |
| `mavibelge-ucret-verisi-20261020-622c66c7.zip` | `6b9fcbe59c8dc7f560dcea4d6732a38e79bcc3788ca41c4c9d380ee54039c154` |

Canlı uygulama yönergesi: [`wordpress-site/docs/meslek-grubu-canli-uygulama-yonergesi.md`](../wordpress-site/docs/meslek-grubu-canli-uygulama-yonergesi.md).
