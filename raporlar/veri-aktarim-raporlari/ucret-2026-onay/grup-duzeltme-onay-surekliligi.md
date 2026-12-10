# 2026 ücret tarifesi — meslek grubu düzeltmesi ve onay sürekliliği

> Üretici: `wordpress-site/tools/fees/build-approval-matrix.js --write` (deterministik; elle düzenlenmez).
> Düzeltme katmanı: `wordpress-site/data/content/tariff-group-corrections.json` — sürüm `2026-12-09.1`, karar tarihi 2026-12-09.
> Gerekçe: Müşteri talimatı (2026-12-09): "MESLEK GRUPLARI YANLIŞ. FİYAT BİLGİSİNDEKİ GRUPLARA GÖRE YAPILACAK. İŞ MAKİNESİNDE LİMAN MESLEKLERİ, ENERJİDE ELEKTRİK MESLEKLERİ MEVCUT." Web sitesindeki meslek grubu, ücret tarifesindeki grup başlığıdır (MYK'nın resmî sektör sınıflandırması DEĞİLDİR). Kanıt: tools/fees/pdf-observations.json (2026 Yeni Meslekler Ücret Tarifesi sayfa görüntülerinden elle transkripsiyon; her satır açık gözlem indeksiyle). Ücret source_key değerleri değişmez: anahtarın sektör parçası ilk aktarımdaki kimliktir, grup değildir. Ad, seviye, fiyat, fiyat seçeneği, MYK kodu ve KDV/basım kuralı bu düzeltmeyle değişmez. MERMER & MADEN birleşik tarife grubu mevcut Maden/Mermer ayrımıyla korunur (kurum kararı açık).

Tarife grubu, MYK'nın resmî sektör sınıflaması değildir; sitedeki meslek grupları 2026-12-09 kararıyla fiyat tarifesindeki gruplara göre düzenlenir. Ücret `source_key` kimlikleri dondurulmuştur (ilk segment kaynaktaki eski grubu taşır; yeni kayıt sayılmaz).

## 1. Grubu değişen 15 ücret kaydı

| # | source_key (değişmez) | meslek | sv | MYK kodu | eski grup | yeni grup | PDF kanıtı | karar |
|---|---|---|---|---|---|---|---|---|
| 25 | fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci | Mobil Vinç Operatörü (MHC, Sahil ve Gemi Vinci) | 3 | 12UY0061-3/04 | is-makineleri | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | publish |
| 26 | fee:is-makineleri:3:liman-rtg-operatoru | Liman RTG Operatörü | 3 | 17UY0268-3 | is-makineleri | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | publish |
| 27 | fee:is-makineleri:3:liman-forklift-operatoru | Liman Forklift Operatörü | 3 | 12UY0088-3/04 | is-makineleri | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | publish |
| 30 | fee:is-makineleri:3:liman-saha-istif-makineleri-operatoru-crs-ve-ecs | Liman Saha İstif Makineleri Operatörü (CRS ve ECS) | 3 | 12UY0064-3 | is-makineleri | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | publish |
| 31 | fee:is-makineleri:3:liman-ssg-operatoru | Liman SSG Operatörü | 3 | 17UY0269-3 | is-makineleri | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | publish |
| 32 | fee:is-makineleri:3:terminal-cekici-operatoru | Terminal Çekici Operatörü | 3 | 15UY0221-3 | is-makineleri | lojistik | yeni s.1 "ULAŞTIRMA&LOJİSTİK GRUBU" | publish |
| 50 | fee:enerji:5:isletme-elektrik-bakimcisi | İşletme Elektrik Bakımcısı | 5 | 13UY0121-5 | enerji | elektrik | yeni s.2 "ELEKTRİK GRUBU" | publish |
| 51 | fee:enerji:3:elektrik-pano-montajcisi | Elektrik Pano Montajcısı | 3 | 12UY0075-3 | enerji | elektrik | yeni s.2 "ELEKTRİK GRUBU" | publish |
| 52 | fee:enerji:3:elektrik-tesisatcisi | Elektrik Tesisatçısı | 3 | 15UY0241-3 | enerji | elektrik | yeni s.2 "ELEKTRİK GRUBU" | publish |
| 53 | fee:enerji:4:elektrik-tesisatcisi | Elektrik Tesisatçısı | 4 | 15UY0241-4 | enerji | elektrik | yeni s.2 "ELEKTRİK GRUBU" | publish |
| 54 | fee:enerji:3:elektro-mekanik-montaj-iscisi | Elektro-Mekanik Montaj İşçisi | 3 | 15UY0206-3 | enerji | elektrik | yeni s.2 "ELEKTRİK GRUBU" | publish |
| 66 | fee:makine:3:metal-kesimci | Metal Kesimci | 3 | 12UY0083-3/02 | makine | metal | yeni s.3 "METAL GRUBU" | publish |
| 67 | fee:makine:4:metal-kesim-operatoru | Metal Kesim Operatörü | 4 | 12UY0084-4/02 | makine | metal | yeni s.3 "METAL GRUBU" | publish |
| 68 | fee:makine:3:metal-levha-isleme-tezg-h-iscisi | Metal Levha İşleme Tezgâh İşçisi | 3 | 12UY0086-3/02 | makine | metal | yeni s.3 "METAL GRUBU" | publish |
| 69 | fee:makine:4:metal-levha-isleme-tezg-h-operatoru | Metal Levha İşleme Tezgâh Operatörü | 4 | 12UY0087-4/02 | makine | metal | yeni s.3 "METAL GRUBU" | publish |

## 2. 2026-10-20 kayıt-özetine bağlı 6 onayın durumu

Onay yayılmaz. `group_correction` sürekliliği yalnız şu koşulda kabul edilir: kayıt düzeltme katmanında listelidir ve `sector_slug` düzeltmenin `from` değerine geri alındığında kanonik özet onaylı özetle birebir aynıdır (yani `sector_slug` dışında hiçbir alan değişmemiştir).

| source_key | süreklilik | onaylı özet | düzeltme öncesi özet | güncel özet | yayın kararı |
|---|---|---|---|---|---|
| fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci | group_correction | `db03ad1fd05c6f02e1a5bbfafcbbbb15cd1a7f21cfbb36bf8bd48ad9b4a1d0c3` | `db03ad1fd05c6f02e1a5bbfafcbbbb15cd1a7f21cfbb36bf8bd48ad9b4a1d0c3` | `0fbf70225988bf4357e254fc7899ab0797e84556f9f8f2b614d7baccc2f17f7c` | publish |
| fee:makine:3:metal-levha-isleme-tezg-h-iscisi | group_correction | `9ff25ebd0643fa08e4c3bd50bf55b770bd78f8b40b313ba863bd35e8283fab80` | `9ff25ebd0643fa08e4c3bd50bf55b770bd78f8b40b313ba863bd35e8283fab80` | `742bdafc3bedd34a4049a5930e6c1319575d81766259f9925ecc2bfe9afafee1` | publish |
| fee:makine:4:metal-levha-isleme-tezg-h-operatoru | group_correction | `018ca611eb5190af6e562285c68afbca47ab296526a0733fe0ae1286cfa5039f` | `018ca611eb5190af6e562285c68afbca47ab296526a0733fe0ae1286cfa5039f` | `081f1d1b265f167f1e776d5da7e8fd7ab77d7b28b25689ac5e4ffdd2bd426ea0` | publish |
| fee:insaat:3:isi-yalitimcisi | exact | `c62f6f281f27a1c1bc669bea43e2a590c45288acc3a266fd39cbb73ec8ae5ca4` | — | `c62f6f281f27a1c1bc669bea43e2a590c45288acc3a266fd39cbb73ec8ae5ca4` | publish |
| fee:is-makineleri:3:mobil-vinc-operatoru-is-makineleri-grubu | exact | `ac8ff7f8af3d16b497c6c3c5ac706d6d457d8ae364d976a485f4fca691813f25` | — | `ac8ff7f8af3d16b497c6c3c5ac706d6d457d8ae364d976a485f4fca691813f25` | publish |
| fee:is-makineleri:3:kazici-yukleyici-beko-loder-operatoru | exact | `62f39320ffdbc46a03565de40afe79b2e053056ae8bde0d1d9c6c8357e4015d6` | — | `62f39320ffdbc46a03565de40afe79b2e053056ae8bde0d1d9c6c8357e4015d6` | publish |

