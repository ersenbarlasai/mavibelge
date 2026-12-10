<?php
/**
 * Faz 9 — statik referanstan (tanitim-site) doğrulanmış 41 sayfanın title/description başlangıç değerleri.
 * BU DOSYA ÜRETİLİR: node wordpress-site/tools/seo/build-page-defaults.js --write (elle düzenlemeyin).
 * Anahtar: sayfa slug'ı (ana sayfa: front-page). Editör alanı (_mb_seo_title/_mb_seo_description) doludur ise o önceliklidir.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

return array(
	'404' => array( 'Sayfa Bulunamadı (404) — Mavi Belge', 'Aradığınız sayfa bulunamadı.' ),
	'banka-hesap-bilgileri' => array( 'Banka Hesap Bilgileri — Mavi Belge', 'Sınav ve belgelendirme ücreti ödemeleri için banka hesap bilgileri.' ),
	'belge-yenileme' => array( 'Belge Yenileme — Mavi Belge', 'Geçerlilik süresi dolan MYK belgelerinin yenilenmesi ve gözetim süreci hakkında bilgi.' ),
	'bilgi-merkezi' => array( 'Bilgi Merkezi — Mavi Belge', 'Haberler, duyurular, dokümanlar, mevzuat ve SSS.' ),
	'dokumanlar' => array( 'Doküman Merkezi — Mavi Belge', 'Herkese açık, versiyonlu kurumsal ve mesleki doküman merkezi.' ),
	'duyurular' => array( 'Duyurular — Mavi Belge', 'Ücret, mevzuat ve süreçlere ilişkin resmi duyurular.' ),
	'gizlilik-politikasi' => array( 'Gizlilik Politikası — Mavi Belge', 'Mavi Belge gizlilik politikası ve çerez tercihleri.' ),
	'haber-detay' => array( 'Haber Detayı — Mavi Belge', 'Mavi Belge haber ve duyuru detay sayfası.' ),
	'haberler' => array( 'Haberler — Mavi Belge', 'Mavi Belge\'ye ait güncel haber ve duyurular; kategoriye göre filtrelenebilir.' ),
	'hakkimizda' => array( 'Hakkımızda — Mavi Belge', 'Mavi Belge kuruluş bilgileri, TÜRKAK akreditasyonu ve MYK yetkilendirmesi.' ),
	'iletisim' => array( 'İletişim — Mavi Belge', 'Mavi Belge merkez ofis, sınav alanları, telefon ve e-posta bilgileri.' ),
	'front-page' => array( 'Mavi Belge — Mesleki Yeterlilik Sınav ve Belgelendirme Kuruluşu', 'Mavi Belge; MYK yetkili, TÜRKAK akreditasyonlu, farklı meslek gruplarında mesleki yeterlilik sınav ve belgelendirme hizmeti sunan kuruluştur.' ),
	'is-basvurusu' => array( 'İş Başvurusu — Mavi Belge', 'Mavi Belge iş başvurusu demo formu.' ),
	'itiraz-sikayet' => array( 'İtiraz ve Şikayet — Mavi Belge', 'Sınav ve belgelendirme sürecine ilişkin itiraz ve şikayet bildirim formu.' ),
	'kalite-politikamiz' => array( 'Kalite Politikamız — Mavi Belge', 'Mavi Belge kalite yönetim politikası.' ),
	'kariyer' => array( 'Kariyer — Mavi Belge', 'Mavi Belge kariyer fırsatları ve iş başvurusu.' ),
	'kurumsal' => array( 'Kurumsal — Mavi Belge', 'Mavi Belge kurumsal bilgiler, politikalar ve yetkilendirme sayfaları.' ),
	'kvkk' => array( 'KVKK Aydınlatma Metni — Mavi Belge', '6698 sayılı KVKK kapsamında aydınlatma metni.' ),
	'meslekler' => array( 'Tüm Meslekler ve Yeterlilikler — Mavi Belge', 'MYK ulusal yeterlilik sistemine göre belgelendirilen tüm meslekleri arayın, sektöre ve seviyeye göre filtreleyin.' ),
	'mevzuat' => array( 'Mevzuat — Mavi Belge', 'Mesleki yeterlilik belgelendirme faaliyetlerine dayanak mevzuat.' ),
	'misyon-vizyon' => array( 'Misyon ve Vizyon — Mavi Belge', 'Mavi Belge\'nin misyon ve vizyon beyanı.' ),
	'myk' => array( 'MYK Nedir? — Mavi Belge', 'Mesleki Yeterlilik Kurumu (MYK) hakkında bilgi.' ),
	'nasil-basvururum' => array( 'Nasıl Başvururum? — Mavi Belge', 'MYK mesleki yeterlilik sınavına başvuru adımları.' ),
	'online-basvuru' => array( 'Online Başvuru — Mavi Belge', 'Mesleki yeterlilik sınavı için online başvuru: başvurulacak meslek ve sınav alanını seçin, kişisel bilgilerinizi ve belgelerinizi iletin.' ),
	'referanslar' => array( 'Referanslarımız — Mavi Belge', 'Mavi Belge\'nin kurumsal referansları.' ),
	'sektor' => array( 'Sektör Meslekleri — Mavi Belge', 'Seçilen sektöre ait MYK yeterlilik ve meslek listesi.' ),
	'sinav-surecleri' => array( 'Sınav Süreçleri — Mavi Belge', 'Başvurudan sınav ve belgelendirmeye kadar süreç adımları.' ),
	'sinav-takvimi' => array( 'Sınav Takvimi — Mavi Belge', 'Güncel sınav tarihleri için dış sınav takvimi sistemine yönlendirme.' ),
	'sinav-talepleri' => array( 'Sınav Talepleri — Mavi Belge', 'Bireysel veya kurumsal sınav talebi oluşturmak için demo form.' ),
	'sinav-ucretleri' => array( 'Sınav Ücretleri — Mavi Belge', 'Meslek ve sektöre göre filtrelenebilir, erişilebilir HTML sınav ücret tablosu.' ),
	'sinav-ve-basvuru' => array( 'Sınav ve Başvuru — Mavi Belge', 'Başvuru süreci, online başvuru, sınav takvimi, ücretler, sonuç sorgulama ve itiraz süreci.' ),
	'sonuc-belge-sorgulama' => array( 'Sonuç ve Belge Sorgulama — Mavi Belge', 'MYK resmi belge sorgulama sistemine yönlendirme sayfası.' ),
	'sosyal-sorumluluk' => array( 'Sosyal Sorumluluk — Mavi Belge', 'Mavi Belge sosyal sorumluluk çalışmaları.' ),
	'sss' => array( 'Sık Sorulan Sorular — Mavi Belge', 'Başvuru, sınav ve belgelendirme süreciyle ilgili sık sorulan sorular.' ),
	'tarafsizlik-beyani' => array( 'Tarafsızlık Beyanı — Mavi Belge', 'Mavi Belge bağımsızlık ve tarafsızlık taahhüdü.' ),
	'turkak' => array( 'TÜRKAK Nedir? — Mavi Belge', 'Türk Akreditasyon Kurumu (TÜRKAK) hakkında bilgi.' ),
	'ulusal-meslek-standartlari' => array( 'Ulusal Meslek Standartları — Mavi Belge', 'Ulusal Meslek Standardı (UMS) hakkında bilgi.' ),
	'ulusal-yeterlilikler' => array( 'Ulusal Yeterlilikler — Mavi Belge', 'Ulusal Yeterlilik (UY) hakkında bilgi.' ),
	'yasal-dayanagimiz' => array( 'Yasal Dayanağımız — Mavi Belge', 'Mavi Belge faaliyetlerinin yasal dayanağı.' ),
	'yeterlilik' => array( 'Yeterlilik Detayı — Mavi Belge', 'MYK yeterlilik kodu, seviye, sektör, yeterlilik birimleri, sınav yapısı ve başvuru bilgisi.' ),
	'yetki-akreditasyon' => array( 'Yetki ve Akreditasyon — Mavi Belge', 'Mavi Belge\'nin MYK yetkisi ve TÜRKAK akreditasyonu.' ),
);
