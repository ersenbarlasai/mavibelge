'use strict';
/**
 * Meslek PDF belgeleri kurtarma/eşleme araçlarının BAĞIMSIZ testleri (ağ, WordPress, gerçek yedek gerekmez):
 *  - .wpress okuyucu: geçerli arşiv, kesik başlık/veri, geçersiz boyut, eksik EOF, EOF sonrası veri, bozuk dolgu,
 *    yol içeren ad, aynı yolun iki kez geçmesi; çıkarmada boyut + SHA-256 eşitliği, ezmeme, güvensiz hedef yolu.
 *  - SQL satır ayrıştırıcı: yalnız posts/postmeta, bilinmeyen kaçış / sütun sayısı / çoklu tuple hatası, PDF URL çıkarma.
 *  - Eşleme: yanlış seviye/kod, dosya adı çelişkisi, kodsuz PDF, BPF kısaltması, başka kuruluş belgesi, yerine yenisi
 *    konmuş belge, eski yeterlilik revizyonu, aynı yeterlilikte iki aday, Mobil Vinç kapsamı — hiçbiri otomatik `aday` olmaz
 *    (Mobil Vinç yalnız kapsam notuyla ve yalnız MHC tarifesine daraltılarak).
 *  - Manifest: GERÇEK `data/documents/occupation-documents.manifest.json` gerçek katalogla doğrulanır; bozuk manifestler reddedilir.
 *
 * Kullanım: node tools/documents/test-occupation-documents.js  (çıkış kodu 0 = hepsi geçti)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const wp = require('./lib/wpress');
const sql = require('./lib/wp-sql-rows');
const map = require('./lib/occupation-map');
const man = require('./lib/occupation-documents-manifest');

let passed = 0;
let failed = 0;
function test(name, cond) {
	if (cond === true) {
		passed++;
		console.log('PASS  ' + name);
	} else {
		failed++;
		console.log('FAIL  ' + name);
	}
}
function throwsCode(fn, code) {
	try {
		fn();
		return false;
	} catch (e) {
		return e && e.code === code;
	}
}
function throwsAny(fn, Cls) {
	try {
		fn();
		return false;
	} catch (e) {
		return Cls ? e instanceof Cls : true;
	}
}
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

/* ------------------------------------------------------------------ .wpress okuyucu */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-docs-test-'));
const pdfA = Buffer.from('%PDF-1.4\n% A\n%%EOF\n');
const pdfB = Buffer.from('%PDF-1.4\n% B farklı içerik\n%%EOF\n');
const writeArc = (name, buf) => {
	const f = path.join(tmp, name);
	fs.writeFileSync(f, buf);
	return f;
};
const good = writeArc('good.wpress', wp.buildArchive([
	{ name: 'package.json', prefix: '.', data: Buffer.from('{}') },
	{ name: 'A.pdf', prefix: 'uploads/2021/08', data: pdfA },
	{ name: 'B.pdf', prefix: 'uploads/2024/08', data: pdfB },
]));
const listed = wp.listEntries(good);
test('wpress: geçerli arşiv 3 girdi; yol = önek/ad; boyutlar doğru', listed.entries.length === 3 && listed.entries[1].path === 'uploads/2021/08/A.pdf' && listed.entries[2].size === pdfB.length);

const goodBuf = fs.readFileSync(good);
test('wpress: kesik başlık reddedilir (truncated_header)', throwsCode(() => wp.listEntries(writeArc('t1.wpress', goodBuf.subarray(0, wp.HEADER_LEN - 10))), 'truncated_header'));
const truncData = wp.buildArchive([{ name: 'A.pdf', prefix: 'uploads', data: pdfA, sizeOverride: pdfA.length + 5000 }], { omitEof: true });
test('wpress: bildirilen boyuttan kısa veri reddedilir (truncated_data)', throwsCode(() => wp.listEntries(writeArc('t2.wpress', truncData)), 'truncated_data'));
test('wpress: EOF bloğu olmadan biten arşiv reddedilir (missing_eof)', throwsCode(() => wp.listEntries(writeArc('t3.wpress', wp.buildArchive([{ name: 'A.pdf', prefix: 'uploads', data: pdfA }], { omitEof: true }))), 'missing_eof'));
test('wpress: EOF sonrası fazladan veri reddedilir (trailing_data)', throwsCode(() => wp.listEntries(writeArc('t4.wpress', Buffer.concat([goodBuf, Buffer.from('x')]))), 'trailing_data'));
const badSize = Buffer.from(wp.buildArchive([{ name: 'A.pdf', prefix: 'uploads', data: pdfA }]));
badSize.write('12a', 255, 'ascii');
test('wpress: sayı olmayan boyut alanı reddedilir (bad_size)', throwsCode(() => wp.listEntries(writeArc('t5.wpress', badSize)), 'bad_size'));
const negSize = Buffer.from(wp.buildArchive([{ name: 'A.pdf', prefix: 'uploads', data: pdfA }]));
negSize.fill(0, 255, 255 + 14);
negSize.write('-1', 255, 'ascii');
test('wpress: negatif boyut reddedilir (bad_size)', throwsCode(() => wp.listEntries(writeArc('t5b.wpress', negSize)), 'bad_size'));
const badPad = Buffer.from(wp.buildArchive([{ name: 'A.pdf', prefix: 'uploads', data: pdfA }]));
badPad[200] = 0x41; // ad alanında NUL sonrası veri
test('wpress: alan dolgusunda NUL sonrası veri reddedilir (bad_padding)', throwsCode(() => wp.listEntries(writeArc('t6.wpress', badPad)), 'bad_padding'));
test('wpress: ad alanında yol ayırıcı reddedilir (bad_name)', throwsCode(() => wp.listEntries(writeArc('t7.wpress', wp.buildArchive([{ name: '../x.pdf', prefix: 'uploads', data: pdfA }]))), 'bad_name'));
test('wpress: ".." adı reddedilir (bad_name)', throwsCode(() => wp.listEntries(writeArc('t8.wpress', wp.buildArchive([{ name: '..', prefix: 'uploads', data: pdfA }]))), 'bad_name'));
test('wpress: AYNI YOL iki kez (aynı ad, farklı içerik) reddedilir — sessizce biri seçilmez (duplicate_path)', throwsCode(() => wp.listEntries(writeArc('t9.wpress', wp.buildArchive([
	{ name: 'A.pdf', prefix: 'uploads/2021/08', data: pdfA },
	{ name: 'A.pdf', prefix: 'uploads/2021/08', data: pdfB },
]))), 'duplicate_path'));
test('wpress: aynı ad farklı dizinde ayrı girdi sayılır (yol düzeyinde ayrım)', wp.listEntries(writeArc('t10.wpress', wp.buildArchive([
	{ name: 'A.pdf', prefix: 'uploads/2021/08', data: pdfA },
	{ name: 'A.pdf', prefix: 'uploads/2024/08', data: pdfB },
]))).entries.length === 2);

const out = path.join(tmp, 'out');
fs.mkdirSync(out);
const fd = fs.openSync(good, 'r');
try {
	const e = listed.entries[1];
	const res = wp.extractEntry(fd, e, out, '2021/08/A.pdf');
	test('wpress çıkarma: yazılan dosyanın boyutu ve SHA-256\'sı kaynak girdiyle birebir', res.size === pdfA.length && res.sha256 === sha(pdfA) && res.sha256 === wp.hashEntry(fd, e) && sha(fs.readFileSync(path.join(out, '2021', '08', 'A.pdf'))) === sha(pdfA));
	test('wpress çıkarma: var olan dosya EZİLMEZ (ikinci çıkarma hata verir, içerik değişmez)', throwsAny(() => wp.extractEntry(fd, listed.entries[2], out, '2021/08/A.pdf')) && sha(fs.readFileSync(path.join(out, '2021', '08', 'A.pdf'))) === sha(pdfA));
	['../x.pdf', '/abs.pdf', 'C:/x.pdf', 'a\\b.pdf', 'a/./b.pdf', 'a//b.pdf', 'a/b.pdf.', 'a/b?.pdf'].forEach((rel) => {
		test('wpress çıkarma: güvensiz hedef yol reddedilir: ' + JSON.stringify(rel), throwsCode(() => wp.extractEntry(fd, listed.entries[1], out, rel), 'unsafe_path'));
	});
	test('wpress çıkarma: boyut sınırı aşan girdi reddedilir (too_large)', throwsCode(() => wp.extractEntry(fd, listed.entries[2], out, 'big.pdf', { maxSize: 4 }), 'too_large'));
	let linkMade = false;
	try {
		fs.symlinkSync(tmp, path.join(out, 'link'), 'junction');
		linkMade = true;
	} catch (err) {
		linkMade = false;
	}
	if (linkMade) {
		test('wpress çıkarma: hedef yolda symlink/junction ebeveyn reddedilir', throwsCode(() => wp.extractEntry(fd, listed.entries[2], out, 'link/B.pdf'), 'unsafe_path') && !fs.existsSync(path.join(tmp, 'B.pdf')));
	} else {
		console.log('ATLANDI  wpress çıkarma: symlink ebeveyn (bu ortamda symlink oluşturulamadı; sayılmadı)');
	}
} finally {
	fs.closeSync(fd);
}

/* ------------------------------------------------------------------ SQL satırları */

const cols = sql.POSTS_COLUMNS.length;
const postVals = (over) => {
	const v = { ID: '12', post_title: "'Kaynakçı \\'Test\\''", post_content: "'<a href=\\\"https:\\\\/\\\\/mavibelge.com.tr\\\\/wp-content\\\\/uploads\\\\/2021\\\\/08\\\\/A.pdf\\\">x</a>'", post_status: "'publish'", post_type: "'page'" };
	Object.assign(v, over || {});
	return sql.POSTS_COLUMNS.map((c) => (c in v ? v[c] : "''")).join(',');
};
const okLine = 'INSERT INTO `SERVMASK_PREFIX_posts` VALUES (' + postVals() + ');';
const row = sql.parseInsertLine(okLine, 'posts', 'SERVMASK_PREFIX_');
test('SQL: posts satırı çözülür (kaçışlı tırnak; SQL içinde JSON kaçışlı \\\\/ bağlantı)', row && row.ID === '12' && row.post_title === "Kaynakçı 'Test'" && row.post_status === 'publish');
test('SQL: PDF bağlantısı çıkarılır ve uploads göreli yola çevrilir', JSON.stringify(sql.extractPdfUrls(row.post_content).map(sql.uploadsRelative)) === JSON.stringify(['2021/08/A.pdf']));
test('SQL: hedef olmayan tablo (users) satırı OKUNMAZ (null)', sql.parseInsertLine('INSERT INTO `SERVMASK_PREFIX_users` VALUES (1,\'x\');', 'posts', 'SERVMASK_PREFIX_') === null);
test('SQL: bilinmeyen kaçış hata', throwsAny(() => sql.parseInsertLine('INSERT INTO `SERVMASK_PREFIX_posts` VALUES (' + postVals({ post_title: "'a\\qb'" }) + ');', 'posts', 'SERVMASK_PREFIX_'), sql.SqlRowError));
test('SQL: eksik sütun hata', throwsAny(() => sql.parseInsertLine('INSERT INTO `SERVMASK_PREFIX_posts` VALUES (1,\'a\');', 'posts', 'SERVMASK_PREFIX_'), sql.SqlRowError));
test('SQL: satırda iki tuple hata (sessiz kırpma yok)', throwsAny(() => sql.parseInsertLine(okLine.replace(/;$/, ',(' + postVals() + ');'), 'posts', 'SERVMASK_PREFIX_'), sql.SqlRowError));
test('SQL: kapanmamış dize hata', throwsAny(() => sql.parseInsertLine('INSERT INTO `SERVMASK_PREFIX_postmeta` VALUES (1,2,\'_wp_attached_file\',\'2021/08/A.pdf);', 'postmeta', 'SERVMASK_PREFIX_'), sql.SqlRowError));
test('SQL: posts sütun sayısı 23', cols === 23);

/* ------------------------------------------------------------------ eşleme sınıflandırıcısı */

const Q = (code, name, level) => ({ source_key: 'qualification:' + code, code, name, level });
const qualifications = [
	Q('10UY0001-3/02', 'Test Kaynakçı', 3),
	Q('10UY0002-4/01', 'Elektrik Pano Montajcısı', 4),
	Q('12UY0061-3/04', 'Mobil Vinç Operatörü', 3),
	Q('10UY0004-2/01', 'Örnek Meslek', 2),
	Q('10UY0005-3/01', 'Kontrol Meslek', 3),
];
const fees = [
	{ source_key: 'fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci', qualification_source_key: 'qualification:12UY0061-3/04' },
	{ source_key: 'fee:is-makineleri:3:mobil-vinc-operatoru-is-makineleri-grubu', qualification_source_key: 'qualification:12UY0061-3/04' },
	{ source_key: 'fee:makine:3:test-kaynakci', qualification_source_key: 'qualification:10UY0001-3/02' },
];
const FORM = 'BELGELENDİRME PROGRAMI İNCELEME FORMU';
const files = [];
const analysis = [];
const pages = [];
let pageId = 100;
function add(rel, a, pageTitles, opts) {
	const o = opts || {};
	const body = Buffer.from('%PDF-1.4 ' + rel);
	files.push({ uploads_rel: rel, file_name: rel.split('/').pop(), sha256: sha(body), size: body.length });
	analysis.push(Object.assign({ uploads_rel: rel, page_count: 3 }, a));
	(pageTitles || []).forEach((t) => {
		pages.push({ page_id: ++pageId, slug: 'p' + pageId, title: t, myk_code_in_title: (/\d{2}UY\d{4}-\d(?:\/\d{2})?/.exec(t) || [null])[0], current_pdfs: o.earlierOnly ? [] : [rel], earlier_revision_pdfs: o.earlierOnly ? [rel] : [] });
	});
}
const code = (c) => {
	const m = /^(\d{2}UY\d{4})-(\d)(?:\/(\d{2}))?$/.exec(c);
	return { base: m[1], level: m[2], rev: m[3] || null };
};
// 1 doğru BPF
add('2021/08/TKS3-BPF.pdf', { document_title: FORM, program_code: code('10UY0001-3/02'), program_line: 'Test Kaynakçı Seviye 3', control_code: { doc_no: 'F76', rev: '00', date: '20.05.2019' } }, ['10UY0001-3 Test Kaynakçı Seviye 3 Belgelendirme Programı']);
// 2 metin seviyesi kod seviyesiyle çelişiyor
add('2024/08/T50.ELEKTRIK-PANO-MONTAJCISI-4-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf', { program_code: code('10UY0002-4/01'), program_line: 'Elektrik Pano Montajcısı', program_level_text: '3' }, ['10UY0002-4 Elektrik Pano Montajcısı Seviye 4 Belgelendirme Programı']);
// 3 dosya adı başka meslek (ELEKTRONIK) diyor
add('2024/08/T50.ELEKTRONIK-PANO-MONTAJCISI-4-BELGELENDIRME-FORMU-INCELEME-TALIMATI-2.pdf', { program_code: code('10UY0002-4/01'), program_line: 'Elektrik Pano Montajcısı Seviye 4' }, ['10UY0002-4 Elektrik Pano Montajcısı Seviye 4 Belgelendirme Programı']);
// 4 PDF içinde kod okunamıyor (yazım hatası), yalnız sayfa kodu var
add('2024/08/T50.ORNEK-MESLEK-2-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf', { program_code: null, program_line: '10UY004-2 Örnek Meslek Seviye 2' }, ['10UY0004-2 Örnek Meslek Seviye 2 Belgelendirme Programı']);
// 5 yalnız BPF kısaltması var (içerik kodu yok, kodlu sayfa yok) — kısaltma çözülmez
add('2021/08/KMS3-BPF.pdf', { document_title: FORM, program_code: null, program_line: null }, []);
// 6 Mobil Vinç MHC/Gemi/Sahil — kapsam notu sayfa başlığından
add('2024/08/T50.MOBIL-VINC-OPERATORU-3-MHC-GEMI-VE-SAHIL-VINCI-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf', { program_code: code('12UY0061-3/04'), program_line: 'Mobil Vinç Operatörü Seviye' }, ['12UY0061-3 Mobil Vinç Operatörü (MHC, Sahil ve Gemi Vinci) Seviye 3 Belgelendirme Programı']);
// 7 Mobil Vinç kapsamsız (iki tarife) — çelişki
add('2021/08/MVOS3-BPF.pdf', { document_title: FORM, program_code: code('12UY0061-3/04'), program_line: 'Mobil Vinç Operatörü Seviye 3', control_code: { doc_no: 'F76', rev: '00', date: '20.05.2019' } }, ['12UY0061-3 Mobil Vinç Operatörü Seviye 3 Belgelendirme Programı']);
// 8 başka belgelendirme kuruluşunun belgesi
add('2025/09/BP-01-ASCI.pdf', { document_title: 'BELGELENDİRME PROGRAMI', program_code: code('10UY0005-3/01'), program_line: 'Kontrol Meslek Seviye 3', foreign_org_markers: ['MC Belgelendirme Ve Eğitim Hizmetleri Ticaret Ltd. Şti.'] }, ['10UY0005-3 Kontrol Meslek Seviye 3 Belgelendirme Programı']);
// 9 yerine yenisi konmuş (yalnız eski revizyonda bağlı)
add('2021/08/TKS3-ESKI-BPF.pdf', { document_title: FORM, program_code: code('10UY0005-3/01'), program_line: 'Kontrol Meslek Seviye 3', control_code: { doc_no: 'F76', rev: '00', date: '20.05.2019' } }, ['10UY0005-3 Kontrol Meslek Seviye 3 Belgelendirme Programı'], { earlierOnly: true });
// 10 eski yeterlilik revizyonu (PDF /01, katalog /02)
add('2024/08/T50.TEST-KAYNAKCI-3-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf', { program_code: code('10UY0001-3/01'), program_line: 'Test Kaynakçı Seviye 3' }, ['10UY0001-3 Test Kaynakçı Seviye 3 Belgelendirme Programı']);
// 11-12 aynı yeterlilik + aynı türde iki aday
add('2021/08/ORNA-BPF.pdf', { document_title: FORM, program_code: code('10UY0004-2/01'), program_line: 'Örnek Meslek Seviye 2', control_code: { doc_no: 'F76', rev: '00', date: '20.05.2019' } }, ['10UY0004-2 Örnek Meslek Seviye 2 Belgelendirme Programı']);
add('2021/08/ORNB-BPF.pdf', { document_title: FORM, program_code: code('10UY0004-2/01'), program_line: 'Örnek Meslek Seviye 2', control_code: { doc_no: 'F76', rev: '00', date: '20.05.2019' } }, ['10UY0004-2 Örnek Meslek Seviye 2 Belgelendirme Programı (yeni)']);
// 13 sayfa kodu PDF kodundan farklı (yanlış meslek sayfasına bağlanmış)
add('2021/08/KNT3-BPF.pdf', { document_title: FORM, program_code: code('10UY0005-3/01'), program_line: 'Kontrol Meslek Seviye 3', control_code: { doc_no: 'F76', rev: '00', date: '20.05.2019' } }, ['10UY0001-3 Test Kaynakçı Seviye 3 Belgelendirme Programı']);
// arşivde olmayan ama sayfada bağlı belge
pages.push({ page_id: 999, slug: 'eksik', title: '10UY0005-3 Kontrol Meslek Seviye 3', myk_code_in_title: '10UY0005-3', current_pdfs: ['2021/08/YOK3-BPF.pdf'], earlier_revision_pdfs: [] });

const { rows, missingLinked } = map.classify({ files, analysis, evidence: { pages }, qualifications, fees });
const R = (name) => rows.find((r) => r.file_name === name);
test('Eşleme: doğru BPF (içerik kodu + ad + kodlu güncel sayfa) doğrulandı/aday; tür form, no F76, sürüm Rev.00 / 20.05.2019',
	R('TKS3-BPF.pdf').confidence === 'dogrulandi' && R('TKS3-BPF.pdf').decision === 'aday' && R('TKS3-BPF.pdf').document_kind === 'inceleme_formu' && R('TKS3-BPF.pdf').document_number === 'F76' && R('TKS3-BPF.pdf').version === 'Rev.00 / 20.05.2019');
test('Eşleme: PDF metnindeki seviye koddan farklıysa (yanlış seviye) inceleme/beklet', R('T50.ELEKTRIK-PANO-MONTAJCISI-4-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf').confidence === 'inceleme_gerekli' && R('T50.ELEKTRIK-PANO-MONTAJCISI-4-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf').decision === 'beklet');
test('Eşleme: dosya adı başka meslek diyorsa (ELEKTRONIK ≠ ELEKTRIK) inceleme/beklet', R('T50.ELEKTRONIK-PANO-MONTAJCISI-4-BELGELENDIRME-FORMU-INCELEME-TALIMATI-2.pdf').decision === 'beklet' && R('T50.ELEKTRONIK-PANO-MONTAJCISI-4-BELGELENDIRME-FORMU-INCELEME-TALIMATI-2.pdf').notes.some((n) => /ELEKTRONIK/.test(n)));
test('Eşleme: PDF içinde kod okunamıyorsa (yazım hatalı kod) yalnız sayfa koduyla ADAY GÖSTERİLMEZ — inceleme/beklet', R('T50.ORNEK-MESLEK-2-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf').confidence === 'inceleme_gerekli' && R('T50.ORNEK-MESLEK-2-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf').decision === 'beklet');
test('Eşleme: BPF kısaltması tek başına çözülmez (içerik kodu/kodlu sayfa yoksa eşleşmedi; yeterlilik atanmaz)', R('KMS3-BPF.pdf').confidence === 'eslesmedi' && R('KMS3-BPF.pdf').qualification_source_key === null && R('KMS3-BPF.pdf').decision === 'beklet');
const mv = R('T50.MOBIL-VINC-OPERATORU-3-MHC-GEMI-VE-SAHIL-VINCI-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf');
test('Eşleme: Mobil Vinç MHC/Gemi/Sahil talimatı kapsam notuyla doğrulandı/aday (iki tarifeli yeterlilik)', mv.decision === 'aday' && mv.scope_note === 'MHC, Sahil ve Gemi Vinci' && mv.fee_source_keys.length === 2);
test('Eşleme: kapsamsız Mobil Vinç belgesi iki tarifeli yeterlilikte çelişki — inceleme/beklet (tüm tarifelere gösterilmez)', R('MVOS3-BPF.pdf').confidence === 'inceleme_gerekli' && R('MVOS3-BPF.pdf').decision === 'beklet');
test('Eşleme: başka belgelendirme kuruluşunun belgesi eşleşmedi/beklet', R('BP-01-ASCI.pdf').confidence === 'eslesmedi' && R('BP-01-ASCI.pdf').decision === 'beklet');
test('Eşleme: yalnız eski revizyonda bağlı belge yerine_yenisi_konmus → doğrulandı ama beklet (güven ≠ güncellik)', R('TKS3-ESKI-BPF.pdf').currency === 'yerine_yenisi_konmus' && R('TKS3-ESKI-BPF.pdf').decision === 'beklet');
test('Eşleme: eski yeterlilik revizyonu (PDF /01, katalog /02) beklet + revision_flag', R('T50.TEST-KAYNAKCI-3-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf').revision_flag === 'eski_yeterlilik_revizyonu' && R('T50.TEST-KAYNAKCI-3-BELGELENDIRME-FORMU-INCELEME-TALIMATI.pdf').decision === 'beklet');
test('Eşleme: aynı yeterlilik + aynı türde iki aday belge — ikisi de beklet', R('ORNA-BPF.pdf').decision === 'beklet' && R('ORNB-BPF.pdf').decision === 'beklet');
test('Eşleme: eski sayfa kodu PDF kodundan farklıysa (yanlış meslek sayfası) inceleme/beklet', R('KNT3-BPF.pdf').confidence === 'inceleme_gerekli' && R('KNT3-BPF.pdf').decision === 'beklet');
test('Eşleme: sayfada bağlı ama arşivde olmayan belge eksik listesinde', missingLinked.length === 1 && missingLinked[0].uploads_rel === '2021/08/YOK3-BPF.pdf');
const aday = rows.filter((r) => r.decision === 'aday');
test('Eşleme: 13 dosyadan yalnız 2 aday (doğru BPF + kapsamlı Mobil Vinç)', aday.length === 2);

/* ------------------------------------------------------------------ manifest */

const inv = { archive: { file: 'test.wpress', sha256: 'a'.repeat(64) } };
const doc = man.fromRows(aday, inv);
const catalog = { qualifications, fees };
test('Manifest: adaylardan üretilen manifest doğrulanır; kayıtlar taslak + güncellik onayı bekliyor', man.validate(doc, catalog).length === 0 && doc.records.every((r) => r.planned_record_status === 'draft' && r.currency_approval === 'pending'));
const mvRec = doc.records.find((r) => r.source_key === 'document:12UY0061-3:inceleme-talimati');
test('Manifest: Mobil Vinç kaydı YALNIZ MHC tarifesine daraltılır; başlıkta kapsam', mvRec && JSON.stringify(mvRec.fee_source_keys) === JSON.stringify(['fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci']) && /\(MHC, Sahil ve Gemi Vinci\)/.test(mvRec.title));
test('Manifest: kapsamsız belgede tarife ilişkisi yok (yeterlilik düzeyinde gösterilir)', doc.records.find((r) => r.source_key === 'document:10UY0001-3:inceleme-formu').fee_source_keys.length === 0);
const mut = (fn) => {
	const d = JSON.parse(JSON.stringify(doc));
	fn(d);
	return man.validate(d, catalog).length > 0;
};
test('Manifest reddi: inceleme gerekli güven', mut((d) => { d.records[0].evidence.confidence = 'inceleme_gerekli'; }));
test('Manifest reddi: katalogda olmayan yeterlilik (uydurma kod)', mut((d) => { d.records[0].qualification_source_keys = ['qualification:99UY9999-3/01']; }));
test('Manifest reddi: source_key kodu yeterlilik koduyla uyuşmuyor', mut((d) => { d.records[0].source_key = 'document:10UY0004-2:inceleme-formu'; }));
test('Manifest reddi: başka yeterliliğin tarifesi', mut((d) => { d.records[0].fee_source_keys = ['fee:makine:3:test-kaynakci']; }));
test('Manifest reddi: kapsam notu olmadan tarifeye daraltma', mut((d) => { d.records[1].scope_note = ''; }));
test('Manifest reddi: yayın planı', mut((d) => { d.records[0].planned_record_status = 'publish'; }));
test('Manifest reddi: bilinmeyen alan', mut((d) => { d.records[0].url = 'https://x'; }));
test('Manifest reddi: yol geçişli özgün yol', mut((d) => { d.records[0].file.original_uploads_path = '../wp-config.php'; }));
test('Manifest reddi: eski sayfa kanıtı yok', mut((d) => { d.records[0].evidence.old_page_ids = []; }));
test('Manifest reddi: aynı PDF iki kayıtta', mut((d) => { d.records[1].file.sha256 = d.records[0].file.sha256; }));

/* GERÇEK manifest + GERÇEK katalog */
const ROOT = path.resolve(__dirname, '..', '..');
const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'documents', 'occupation-documents.manifest.json'), 'utf8'));
const realCatalog = {
	qualifications: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'content', 'qualifications.manifest.json'), 'utf8')).records,
	fees: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'content', 'fees.manifest.json'), 'utf8')).records,
};
const realErrs = man.validate(real, realCatalog);
test('GERÇEK manifest: gerçek katalogla hatasız (' + real.count + ' kayıt)', realErrs.length === 0 && real.count === 68);
if (realErrs.length) {
	realErrs.slice(0, 10).forEach((e) => console.log('   ' + e));
}
test('GERÇEK manifest: her kayıt farklı yeterlilik (aynı yeterlilik + türde ikinci belge yok)', new Set(real.records.map((r) => r.qualification_source_keys[0] + '|' + r.document_type)).size === real.count);
test('GERÇEK manifest: kişisel/özel belge adı yok (tarafsızlık beyanı, başvuru, CV, kimlik)', !real.records.some((r) => /tarafsizlik|beyan|basvuru|cv|kimlik/i.test(r.file.name + r.file.original_uploads_path)));

fs.rmSync(tmp, { recursive: true, force: true });
console.log('\n' + passed + '/' + (passed + failed) + ' meslek belgesi araç testi geçti.');
process.exit(failed === 0 ? 0 : 1);
