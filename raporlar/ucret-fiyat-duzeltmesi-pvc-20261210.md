# Ücret fiyat düzeltmesi — PVC Doğrama Montajcısı (2026-12-10)

## 1. Ne oldu

Kullanıcı 2026-12-10'da yeni bir `2026 YENİ MESLEKLİ ÜCRET TARİFESİ.pdf` verdi
(SHA-256 `35953e8fc66f9eb710ca495a1a7927e5bd775795ea0a1eeb5a0ed46caee209c0`, 4 sayfa).

Bu PDF, sitede kullanılan önceki sürümle karşılaştırıldı: `tanitim-site/ucret/2026 YENİ MESLEKLİ ÜCRET TARİFESİ.pdf`, SHA-256 `87d1002b…`.

- Yöntem: dört sayfa kelime düzeyinde karşılaştırıldı (PyMuPDF), değişen satır sayfa görüntüsüyle de kontrol edildi.
- Sonuç: tek bir fark var.

| Sayfa | Meslek | MYK kodu | Seviye | Grup | Eski | Yeni |
|---|---|---|---|---|---|---|
| 3 | PVC Doğrama Montajcısı | 14UY0195-3/00 | 3 | İnşaat | 14.500 TL | **14.000 TL** |

Yeni PDF'te yeni meslek, yeni grup, seviye, kod veya birim değişikliği yok; başka bir tutar da değişmedi. KDV notu (%20 dahil) ve basım notu (1.500 TL hariç) aynı.

## 2. Canlı

Kullanıcı tutarı 2026-12-10'da yönetim panelinden değiştirdi: Ücret Kayıtları > Fiyat Seçenekleri.

Claude canlı siteyi yalnız okuyarak (GET) doğruladı: PVC 14.000,00 TL gösteriliyor, diğer 102 ücret kaynakla aynı.

Canlıda başka bir kurulum gerekmez.

## 3. Kaynak veri nasıl güncellendi

Dondurulmuş `tanitim-site/assets/data/fees.js` ve `tanitim-site/ucret/*.pdf` değiştirilmedi. Değişiklik meslek grubu düzeltmesiyle aynı yöntemle yapıldı: elle JSON düzenlenmedi, kayıt bazlı ve sürümlü bir katman kullanıldı.

| Dosya | Değişiklik |
|---|---|
| `wordpress-site/data/content/tariff-price-corrections.json` (yeni) | Sürüm 2026-12-10.1. Tek kayıt: `fee:insaat:3:pvc-dograma-montajcisi`, seçenek 0 "Sınav ücreti", `from_amount_try` 14500 → `to_amount_try` 14000. Kanıt: yeni ve eski PDF'in yolu ile SHA-256'sı. |
| `wordpress-site/data/sources/ucret/2026-yeni-meslekli-ucret-tarifesi-20261210.pdf` (yeni) | Kullanıcının verdiği PDF; bayt bayt aynı. |
| `wordpress-site/tools/import/lib/tariff-price-corrections.js` (yeni) | Katmanın tek okuyucusu, doğrulayıcısı ve uygulayıcısı. Fail-closed çalışır (ayrıntı aşağıda). |
| `tools/import/build-manifest.js`, `tools/import/lib/validate-manifest-set.js` | Üretici katmanı uygular. Paylaşılan doğrulayıcı tutarı "kaynak + katman" ile karşılaştırır; katman yoksa doğrulama durur. |
| `data/content/fees.manifest.json` (yeniden üretildi) | Yalnız PVC: `amount_kurus`, `min_amount_kurus` ve `max_amount_kurus` 1.450.000 → 1.400.000. |
| `tools/fees/pdf-observations.json` | `pdfs.yeni` yeni PDF'e bağlandı (`dir`, `file`, `sha256`; eski PDF `supersedes` altında). PVC gözlemi 14000. |
| `tools/fees/build-approval-matrix.js`, `verify-pdf-text-layer.js`, şablon | PDF yolu artık `dir` alanından da okunabiliyor. Raporda yeni PDF'in tam yolu görünüyor. |
| `data/content/fee-publication.manifest.json` (yeniden üretildi) | Yalnız PVC'nin `record_sha256` değeri değişti; karar yine `publish`. Altı onaylı özet etkilenmedi. |
| `raporlar/veri-aktarim-raporlari/ucret-2026-onay/*` (yeniden üretildi) | Onay matrisi: 103 kayıt, MISMATCH 0, VERIFIED 79, DECISION_REQUIRED 24, publish 103 / hold 0. |

Katman doğrulayıcısının fail-closed kuralları:
- yalnız kapalı alan kümesi kabul edilir;
- `from` değeri kaynaktaki güncel tutara eşit olmalı, değilse katman bayat sayılır;
- yalnız tutar değişebilir;
- PDF özetleri dosyalarla eşleşmeli;
- yol kaçışı reddedilir.

Katman eklentiye ve veri paketine girmez. Eklenti yalnız üretilmiş `fees.manifest.json` dosyasını okur; PHP kodu değişmedi.

## 4. Testler (QA klonu, PHP 7.3.33 / WordPress 6.9.9 Docker)

Tam kapı (`run-all-gates.sh --runtime`) sonucu: **63 PASS / 0 FAIL**, "TÜM KAPILAR GEÇTİ (yerel)". Log: `E:\PROJELER\MaviBelge-qa-faz17-loglar\fiyat3\`.

**Yeni kapı:** `tools/import/test-tariff-price-corrections.js` **35/35**. Kapsadığı kontroller:
- 22 bozulma senaryosunun her biri reddediliyor;
- PVC tutarı 1.400.000 kuruş;
- diğer 102 ücretin her tutarı kaynağın ×100'ü;
- uygulayıcı kaynak satırını değiştirmiyor;
- paylaşılan doğrulayıcı eski tutarı ve katman dışı bir tutar değişikliğini reddediyor.

**Güncellenen testler:**
- `tools/fees/test-tariff-groups.js` (22/22). Grup katmanının fiyata dokunmadığını gösteren altın özet artık fiyat katmanı geri alınmış veri üzerinden hesaplanıyor ve önceki değerle birebir aynı çıkıyor. Bu, PVC dışında hiçbir alanın değişmediğinin kanıtı. Fiyat katmanının yalnız listelediği tutarı değiştirdiği ayrıca doğrulanıyor.
- `tools/runtime-test/group-correction-test.js` (57/57). Düzeltme öncesi eski veride (14.500) tam içe aktarım önizlemesi artık **yalnız PVC'yi** `safe_update` olarak bekliyor. Faz 15 yayıncısında da beklenti 101 yayında ve 2 `not_unchanged` (yönetici düzenlemesi + PVC).
- `tools/runtime-test/group-correction.sh`. Eski durum artık `git archive HEAD` ile değil, sabit `46ec63d` commit'inden alınıyor (`MB_GC_OLD_REF` ile değiştirilebilir); 0.5.6 olduğu da denetleniyor. Neden: PR #6 birleştikten sonra ana depoda HEAD 0.5.7'yi gösteriyor ve test orada zaten kırılacaktı. QA klonunda HEAD hâlâ 46ec63d olduğu için bu fark önceki koşularda görünmedi.

**Diğer kapılar:**
- Eklenti birim testleri iki koşuda 1687/1687, iki koşunun çıktısı bayt düzeyinde aynı.
- Onay matrisi testleri 66/66.
- Manifest doğrulama 97/97 ve 32/32.
- PDF metin katmanı çapraz kontrolü yeni PDF'in 4 sayfasında EŞİT. Güzellik PDF'inin sayfaları bilinen nedenle ATLANDI.
- Ücret veri paketi testleri 14/14.

## 5. Paket

Yalnız ücret veri paketi değişti; tema (0.6.12) ve eklenti (0.5.7) aynı kaldı. Paket QA klonundan (git içeriğiyle aynı LF/CRLF düzeni) üretildi ve `--check` ile EŞİT doğrulandı:

- `wordpress-site/dist-packages/fiyat-20261210/mavibelge-ucret-verisi-20261020-7c7bd8cb.zip`
- SHA-256 `bfca8d2e0d34b3dc379d5accee34ef4e2142a703e3256901f3d7d1bcc9025834`

Not: Windows çalışma ağacında `tariff-group-corrections.json` CRLF olarak çıkarıldığı için oradan üretilen paket adı farklı çıkar (`f112fa82`). Doğru paket, git içeriğine dayanan `7c7bd8cb`'dir.

## 6. Canlıya etkisi ve sınırlar

- **Canlıda zorunlu adım yok:** tutar panelde zaten 14.000.
- **Veri paketi isteğe bağlı:** yeni paket kurulursa sunucudaki başvuru verisi depoyla eşitlenir. Kurulursa önce yeni bir dizine açılmalı, sonra `MAVIBELGE_IMPORT_MANIFEST_DIR` o dizine çevrilmeli; eski dizin silinmez.
- **İçe aktarım önizlemesinde PVC `conflict` görünür:** paket kurulsa da kurulmasa da böyle olur. Paket yoksa neden `manual_edit_detected`, paket kurulursa `both_changed`. Sebep, içe aktarıcının yönetici düzenlemesini ezmemesi ve kendiliğinden yeni taban olarak benimsememesi; karar motoru değiştirilmedi. Bu satır uygulanmamalıdır.
- **Sitede PDF bağlantısı yok;** yeni PDF yalnız kanıt olarak depoda.
