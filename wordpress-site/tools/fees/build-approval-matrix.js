#!/usr/bin/env node
'use strict';
/**
 * 2026 ücret tarifesi — kurumsal onay matrisi üreticisi (SALT OKUNUR girdiler; deterministik çıktı; ağ/sunucu/WordPress YOK).
 *
 *   node tools/fees/build-approval-matrix.js --write   raporlar/veri-aktarim-raporlari/ucret-2026-onay/ altına çıktıları yazar
 *   node tools/fees/build-approval-matrix.js --check   diskteki çıktılar üretilenle BYTE-EŞİT mi (aksi hâlde çıkış 1)
 *
 * Girdiler (hiçbiri değiştirilmez): data/content/fees.manifest.json, data/content/qualifications.manifest.json,
 * data/content/sectors.manifest.json, tools/fees/pdf-observations.json (PDF sayfa görüntülerinden elle çıkarılmış transkripsiyon),
 * tanitim-site/ucret/*.pdf (yalnız SHA-256 doğrulaması için okunur).
 *
 * Hiçbir MYK kodu üretilmez/tahmin edilmez.
 * Doğrulama sonucu (kayıt başına TEK karar): VERIFIED | MISMATCH | UNREADABLE | DECISION_REQUIRED.
 *
 * Faz 15 — KURUM KARARLARI (yalnız INSTITUTION_DECISIONS'ta; kayıt kayıt elle doldurulmaz):
 *  - KDV/basım (2026-10-19, kullanıcının tüm ücretler için kurumsal kararı): fiyatlar son kullanıcıya gösterilen %20 KDV DAHİL
 *    tutarlardır (yeniden KDV eklenmez); 1.500 TL MYK belge basım ücreti fiyatlara DAHİL DEĞİLDİR. PDF'de KDV ifadesi olmayan
 *    kayıtlar artık bu kararla çözülür; manifest bu kurala uymuyorsa MISMATCH (sessiz düzeltme yok).
 *  - Bağlantısız listeleme (2026-10-19): fiyatı PDF ile doğrulanmış bağlantısız ücret listede gösterilir; MYK kodu/yeterlilik
 *    ilişkisi kararı AÇIK kalır (kod tahmin edilmez, sahte bağlantı üretilmez).
 *  - 2026-10-20 onayı: altı kaydın ad/çift bağlantı kararı yalnız sabit kayıt özetleriyle çözülür.
 * Çıktılar: raporlar/... altındaki matris/özet dosyaları + data/content/fee-publication.manifest.json (eklentinin ücret yayınlayıcısının
 * okuduğu kayıt başına yayın kararı; her satır ücret manifest kaydının kanonik SHA-256'sına bağlıdır).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const WS = path.join(__dirname, '..', '..');
const REPO = path.join(WS, '..');
const OUT_DIR = path.join(REPO, 'raporlar', 'veri-aktarim-raporlari', 'ucret-2026-onay');
const DATA_DIR = path.join(WS, 'data', 'content');
const PUBLICATION_FILE = 'fee-publication.manifest.json';
const TEMPLATES = path.join(__dirname, 'templates');
const PDF_DIR = path.join(REPO, 'tanitim-site', 'ucret');
/** PDF yolu: `dir` (depo-göreli) varsa oradan, yoksa dondurulmuş tanitim-site/ucret'ten. 2026-12-10: yeni tarife PDF'i wordpress-site/data/sources/ucret altında. */
function pdfPath(meta) {
	return meta.dir ? path.join(REPO, meta.dir, meta.file) : path.join(PDF_DIR, meta.file);
}

/** Kurum kararları (tek kaynak). */
const INSTITUTION_DECISIONS = {
	decided_on: '2026-10-20',
	vat_decided_on: '2026-10-19',
	vat: { included: true, rate_percent: 20, certificate_print_fee_kurus: 150000, excluded_from_price: true },
	basis: 'Kullanıcının 2026-10-19 tarihli talimatı (tüm ücretler için kurumsal karar): referanstaki fiyatlar son kullanıcıya gösterilen %20 KDV dahil tutarlardır, yeniden KDV eklenmez; 1.500 TL MYK belge basım ücreti fiyatlara dahil değildir. Bağlantısız ve fiyatı doğrulanmış ücretler listede gösterilir; MYK kodu tahmin edilmez. 2026-10-20 kullanıcı onayı: altı bekletilen kayıt referanstaki adlarıyla yayımlanır; iki Mobil Vinç tarifesi grup adları ve seçenekleriyle ayrı gösterilir; Beko Loder kodsuz ve bağlantısız kalır. Onay yalnız kayıt özetleri eşleşen altı kayıt içindir.',
};

/** Yayın kararı kodları (eklentideki MaviBelge_Core_Import_Fee_Publisher sözlüğüyle AYNI; statik test eşitliği doğrular). */
const APPROVED_PUBLICATION_RECORDS = {
  "fee:is-makineleri:3:mobil-vinc-operatoru-mhc-sahil-ve-gemi-vinci": "db03ad1fd05c6f02e1a5bbfafcbbbb15cd1a7f21cfbb36bf8bd48ad9b4a1d0c3",
  "fee:makine:3:metal-levha-isleme-tezg-h-iscisi": "9ff25ebd0643fa08e4c3bd50bf55b770bd78f8b40b313ba863bd35e8283fab80",
  "fee:makine:4:metal-levha-isleme-tezg-h-operatoru": "018ca611eb5190af6e562285c68afbca47ab296526a0733fe0ae1286cfa5039f",
  "fee:insaat:3:isi-yalitimcisi": "c62f6f281f27a1c1bc669bea43e2a590c45288acc3a266fd39cbb73ec8ae5ca4",
  "fee:is-makineleri:3:mobil-vinc-operatoru-is-makineleri-grubu": "ac8ff7f8af3d16b497c6c3c5ac706d6d457d8ae364d976a485f4fca691813f25",
  "fee:is-makineleri:3:kazici-yukleyici-beko-loder-operatoru": "62f39320ffdbc46a03565de40afe79b2e053056ae8bde0d1d9c6c8357e4015d6"
};

const HOLD_REASONS = ['pdf_mismatch', 'pdf_unreadable', 'name_differs_from_pdf', 'duplicate_qualification_link'];
const PUBLICATION_NOTES = ['vat_rule_institution_decision', 'unlinked_listed_without_qualification', 'approval_carried_over_group_correction'];

/** PHP MaviBelge_Core_Import_Hash ile AYNI kanonik JSON: anahtarlar özyinelemeli sıralı, liste sırası korunur, float yok. */
function canonicalJson(value) {
	const canon = (v) => {
		if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
		if (typeof v === 'number') {
			if (!Number.isInteger(v)) throw new Error('kanonik hash: float kabul edilmez');
			return v;
		}
		if (Array.isArray(v)) return v.map(canon);
		if (typeof v === 'object') {
			const out = {};
			for (const k of Object.keys(v).sort()) out[k] = canon(v[k]);
			return out;
		}
		throw new Error('kanonik hash: desteklenmeyen tip');
	};
	return JSON.stringify(canon(value));
}

/**
 * PDF grup başlığı -> bu gruba düşmesi ZORUNLU site meslek grubu slug'ları (tarife grubu; MYK'nın resmî sektör sınıflaması DEĞİL).
 * 2026-12-09 müşteri talimatı: "MESLEK GRUPLARI ... FİYAT BİLGİSİNDEKİ GRUPLARA GÖRE YAPILACAK." Grup farkı artık MISMATCH'tir
 * (eskiden yalnız INFO idi; Elektrik grubunun Enerji'ye, liman mesleklerinin İş Makineleri'ne düşmesi bu yüzden yakalanmadı).
 * MERMER & MADEN tek PDF başlığıdır; sitede iki grup (maden, mermer) olarak kalır (birleştirme ayrı kurum kararı).
 */
const GROUP_SECTORS = {
	'MAKİNE GRUBU': ['makine'],
	'ENERJİ GRUBU': ['enerji'],
	'ELEKTRİK GRUBU': ['elektrik'],
	'ULAŞTIRMA&LOJİSTİK GRUBU': ['lojistik'],
	'METALURJİ GRUBU': ['metalurji'],
	'MERMER &MADEN GRUBU': ['maden', 'mermer'],
	'MOBİLYA GRUBU': ['mobilya'],
	'PLASTİK GRUBU': ['plastik'],
	'CAM GRUBU': ['cam'],
	'METAL GRUBU': ['metal'],
	'İNŞAAT&İŞ MAKİNELERİ GRUBU': ['insaat'],
	'İŞ MAKİNELERİ GRUBU': ['is-makineleri'],
	'TEKSTİL GRUBU': ['tekstil'],
	'GÜZELLİK VE KUAFÖRLÜK GRUBU MESLEKLERİMİZ': ['guzellik-sac-bakim'],
};

function readJson(p) {
	return JSON.parse(fs.readFileSync(p, 'utf8'));
}
function sha256(buf) {
	return crypto.createHash('sha256').update(buf).digest('hex');
}
/** Türkçe büyük harf + ASCII katlama + yalnız harf/rakam (ad karşılaştırması; noktalama/boşluk/büyük-küçük harf yok sayılır). */
function normName(s) {
	return String(s)
		.toLocaleUpperCase('tr-TR')
		.replace(/[ÇĞİIÖŞÜÂÎÛ]/g, (c) => ({ 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'I': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U', 'Â': 'A', 'Î': 'I', 'Û': 'U' }[c]))
		.replace(/[^A-Z0-9]/g, '');
}
/** Etiket/birim metinlerinden birim kodları (A1, B7...; "B1-B9" aralığı açılır). */
function extractCodes(texts) {
	const set = new Set();
	for (const t of texts) {
		const s = String(t);
		let m;
		const range = /\bB(\d{1,2})\s*-\s*B(\d{1,2})\b/g;
		while ((m = range.exec(s)) !== null) {
			for (let k = Number(m[1]); k <= Number(m[2]); k++) set.add('B' + k);
		}
		const single = /\b([AB])(\d{1,2})\b/g;
		while ((m = single.exec(s)) !== null) set.add(m[1] + Number(m[2]));
	}
	return Array.from(set).sort((a, b) => (a[0] === b[0] ? Number(a.slice(1)) - Number(b.slice(1)) : a < b ? -1 : 1));
}
function fmtKurus(k) {
	const lira = Math.floor(k / 100);
	const kr = String(k % 100).padStart(2, '0');
	return String(lira).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + kr + ' TL';
}
function csvCell(v) {
	const s = String(v === null || v === undefined ? '' : v);
	return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function mdCell(v) {
	return String(v === null || v === undefined ? '' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}
function sortedEq(a, b) {
	return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Girdileri yükler ve yapısal bütünlüğü (103 kayıt, eksik/fazla/çift yok, PDF SHA-256) doğrular.
 * Hata varsa fırlatır (fail-closed).
 */
function loadInputs(opts) {
	opts = opts || {};
	const feesDoc = opts.fees || readJson(path.join(WS, 'data', 'content', 'fees.manifest.json'));
	const qualsDoc = opts.quals || readJson(path.join(WS, 'data', 'content', 'qualifications.manifest.json'));
	const sectorsDoc = opts.sectors || readJson(path.join(WS, 'data', 'content', 'sectors.manifest.json'));
	const obsDoc = opts.obs || readJson(path.join(__dirname, 'pdf-observations.json'));
	const corrDoc = opts.corrections || readJson(path.join(WS, 'data', 'content', 'tariff-group-corrections.json'));
	const errors = [];
	const records = feesDoc.records;
	if (!Array.isArray(records) || records.length !== 103) errors.push('fees.manifest.json: 103 kayıt beklenir, ' + (records ? records.length : 'yok'));
	const keys = new Set();
	records.forEach((r, i) => {
		if (keys.has(r.source_key)) errors.push('çift source_key: ' + r.source_key);
		keys.add(r.source_key);
		if (r.source_index !== i) errors.push('source_index sırası bozuk: #' + i);
	});
	const seen = new Set();
	for (const e of obsDoc.entries) {
		if (seen.has(e.i)) errors.push('gözlem çift: i=' + e.i);
		seen.add(e.i);
		if (!records[e.i]) errors.push('gözlem fazla (manifestte yok): i=' + e.i);
		// Okunabilirlik AÇIK olmalı; okunamayan gözlemde elle fiyat/birim/ad/seviye yazılamaz (uydurma veri reddi).
		if (e.legibility !== 'readable' && e.legibility !== 'unreadable') errors.push('gözlem okunabilirliği tanımsız (readable|unreadable): i=' + e.i);
		const pdfMeta = obsDoc.pdfs[e.pdf];
		if (!pdfMeta) errors.push('gözlem bilinmeyen PDF: i=' + e.i);
		else if ((pdfMeta.unreadable_pages || []).indexOf(e.page) !== -1 && e.legibility !== 'unreadable') errors.push('okunamayan sayfadaki gözlem readable işaretlenemez: i=' + e.i + ' s.' + e.page);
		if (e.legibility === 'unreadable' && ((e.cells && e.cells.length) || (e.codes && e.codes.length) || e.name !== null || e.level !== null)) {
			errors.push('okunamayan gözlemde fiyat/birim/ad/seviye bulunamaz (cells=[], codes=[], name=null, level=null olmalı): i=' + e.i);
		}
		if (e.legibility === 'readable' && (!Array.isArray(e.cells) || e.cells.length === 0)) errors.push('okunabilir gözlemde en az bir fiyat hücresi gerekir: i=' + e.i);
	}
	for (const k of Object.keys(obsDoc.pdfs)) {
		if (!Array.isArray(obsDoc.pdfs[k].unreadable_pages)) errors.push('PDF okunamayan sayfa listesi tanımsız (unreadable_pages): ' + k);
	}
	records.forEach((r, i) => {
		if (!seen.has(i)) errors.push('gözlem eksik: i=' + i + ' ' + r.source_key);
	});
	if (!opts.skipPdfHash) {
		for (const k of Object.keys(obsDoc.pdfs)) {
			const p = pdfPath(obsDoc.pdfs[k]);
			if (!fs.existsSync(p)) errors.push('PDF yok: ' + obsDoc.pdfs[k].file);
			else if (sha256(fs.readFileSync(p)) !== obsDoc.pdfs[k].sha256) errors.push('PDF SHA-256 değişmiş (transkripsiyon geçersiz): ' + obsDoc.pdfs[k].file);
		}
	}
	if (errors.length) {
		const e = new Error('Girdi doğrulaması başarısız:\n - ' + errors.join('\n - '));
		e.errors = errors;
		throw e;
	}
	const qBySourceKey = new Map(qualsDoc.records.map((q) => [q.source_key, q]));
	const qLinkCount = new Map();
	records.forEach((r) => {
		if (r.qualification_source_key) qLinkCount.set(r.qualification_source_key, (qLinkCount.get(r.qualification_source_key) || 0) + 1);
	});
	const sectorNames = new Map((sectorsDoc.records || []).map((s) => [s.slug, s.name]));
	const feeGroupChanges = new Map((corrDoc.fee_group_changes || []).map((c) => [c.source_key, c]));
	return { feesDoc, qualsDoc, sectorsDoc, obsDoc, corrDoc, qBySourceKey, qLinkCount, sectorNames, feeGroupChanges };
}

function unlinkedEvidence(rec, qualsDoc) {
	const n = normName(rec.profession_name);
	const exact = qualsDoc.records.filter((q) => normName(q.name) === n && q.level === rec.level);
	const sameNameOtherLevel = qualsDoc.records.filter((q) => normName(q.name) === n && q.level !== rec.level);
	return { exact, sameNameOtherLevel };
}

/** Tek kaydın PDF + yeterlilik karşılaştırması. */
function verifyRecord(rec, obs, ctx) {
	const pdf = ctx.obsDoc.pdfs[obs.pdf];
	const diffs = []; // {kind:'MISMATCH'|'DECISION'|'INFO', text}
	const checks = {};
	// 1) kaynak/sayfa
	checks.source = rec.source_name === pdf.source_name ? 'OK' : 'FARKLI';
	if (checks.source !== 'OK') diffs.push({ kind: 'MISMATCH', text: 'kaynak adı: manifest "' + rec.source_name + '" ≠ PDF "' + pdf.source_name + '"' });
	checks.page = rec.source_page === obs.page && obs.page >= 1 && obs.page <= pdf.pages ? 'OK' : 'FARKLI';
	if (checks.page !== 'OK') diffs.push({ kind: 'MISMATCH', text: 'kaynak sayfa: manifest ' + rec.source_page + ' ≠ PDF gözlemi ' + obs.page });
	const unreadable = obs.legibility === 'unreadable';
	if (unreadable) {
		// Okunamayan kaynak: ad/seviye/tutar/birim KARŞILAŞTIRILMAZ (kanıt yok); VERIFIED/DECISION_REQUIRED olamaz.
		checks.name = checks.level = checks.amounts = checks.codes = 'OKUNAMADI';
		diffs.push({ kind: 'UNREADABLE', text: 'PDF s.' + obs.page + ' bu kayıt için okunamadı' + (obs.note ? ' (' + obs.note + ')' : '') + '; ad/seviye/fiyat/birim doğrulanamadı' });
	}
	// 2) ad + seviye
	if (!unreadable) {
		const nameOk = normName(rec.profession_name) === normName(obs.name.replace(/\s*\(.*\)\s*$/, '')) || normName(rec.profession_name) === normName(obs.name);
		checks.name = nameOk ? 'OK' : 'AD_FARKI';
		if (!nameOk) diffs.push({ kind: 'DECISION', text: 'ad: PDF "' + obs.name + '" ≠ manifest "' + rec.profession_name + '" (PDF kısaltma/yazım farkı; manifest adı MYK yeterlilik adına dayanır)' });
		checks.level = rec.level === obs.level ? 'OK' : 'FARKLI';
		if (checks.level !== 'OK') diffs.push({ kind: 'MISMATCH', text: 'seviye: manifest ' + rec.level + ' ≠ PDF ' + obs.level });
	}
	// 3) tutarlar (çoklu küme; hücre başına n)
	const mAmounts = rec.price_options.map((o) => o.amount_kurus).sort((a, b) => a - b);
	const pAmounts = [];
	for (const c of obs.cells) for (let k = 0; k < c.n; k++) pAmounts.push(Math.round(c.amount_try * 100));
	pAmounts.sort((a, b) => a - b);
	if (!unreadable) checks.amounts = sortedEq(mAmounts, pAmounts) ? 'OK' : 'FARKLI';
	if (checks.amounts === 'FARKLI') diffs.push({ kind: 'MISMATCH', text: 'tutarlar: manifest [' + mAmounts.map(fmtKurus).join('; ') + '] ≠ PDF [' + pAmounts.map(fmtKurus).join('; ') + ']' });
	const sumMin = Math.min.apply(null, mAmounts);
	const sumMax = Math.max.apply(null, mAmounts);
	if (rec.min_amount_kurus !== sumMin || rec.max_amount_kurus !== sumMax) {
		checks.minmax = 'FARKLI';
		diffs.push({ kind: 'MISMATCH', text: 'min/max tutar seçeneklerle tutarsız' });
	}
	// 4) birim kodları
	const mCodes = extractCodes([].concat(rec.price_options.map((o) => o.label), rec.price_options.reduce((a, o) => a.concat(o.units || []), [])));
	const pCodes = extractCodes(obs.codes);
	if (!unreadable) checks.codes = sortedEq(mCodes, pCodes) ? 'OK' : 'FARKLI';
	if (checks.codes === 'FARKLI') diffs.push({ kind: 'MISMATCH', text: 'birim kodları: manifest [' + mCodes.join(',') + '] ≠ PDF [' + pCodes.join(',') + ']' });
	// 5) KDV + belge basım
	const inst = INSTITUTION_DECISIONS.vat;
	if (rec.vat_included !== inst.included || rec.certificate_print_fee_kurus !== inst.certificate_print_fee_kurus) {
		// Kurum kararına (tüm ücretler: %20 KDV dahil, 1.500 TL hariç) aykırı manifest değeri sessizce düzeltilmez.
		checks.vat = 'KURUM_KARARINA_AYKIRI';
		diffs.push({ kind: 'MISMATCH', text: 'KDV/basım: manifest (vat_included=' + rec.vat_included + ', basım ' + fmtKurus(rec.certificate_print_fee_kurus) + ') ' + INSTITUTION_DECISIONS.decided_on + ' kurum kararına (%' + inst.rate_percent + ' KDV dahil, ' + fmtKurus(inst.certificate_print_fee_kurus) + ' hariç) aykırı' });
	} else if (pdf.vat_statement.included === null) {
		checks.vat = 'KURUM_KARARI';
		diffs.push({ kind: 'INFO', text: 'KDV: "' + pdf.file + '" sayfalarında KDV ifadesi yok; ' + INSTITUTION_DECISIONS.decided_on + ' kurum kararıyla çözüldü (%' + inst.rate_percent + ' KDV dahil, ' + fmtKurus(inst.certificate_print_fee_kurus) + ' belge basım ücreti hariç)' });
	} else if (rec.vat_included === pdf.vat_statement.included) {
		checks.vat = 'OK';
	} else {
		checks.vat = 'FARKLI';
		diffs.push({ kind: 'MISMATCH', text: 'KDV: manifest ' + rec.vat_included + ' ≠ PDF ' + pdf.vat_statement.included });
	}
	checks.print = rec.certificate_print_fee_kurus === pdf.print_fee_try * 100 ? 'OK' : 'FARKLI';
	if (checks.print !== 'OK') diffs.push({ kind: 'MISMATCH', text: 'belge basım ücreti: manifest ' + fmtKurus(rec.certificate_print_fee_kurus) + ' ≠ PDF ' + fmtKurus(pdf.print_fee_try * 100) });
	// 6) tarife dönemi (PDF sayfalarında yıl basılı değil; yalnız dosya adı)
	checks.period = rec.planned_tariff_period === '2026' && pdf.file.indexOf('2026') === 0 ? 'DOSYA_ADI' : 'FARKLI';
	if (checks.period === 'FARKLI') diffs.push({ kind: 'MISMATCH', text: 'tarife dönemi dosya adıyla tutarsız' });
	// 7) sektör (PDF grubu yalnız tarife düzenidir)
	const allowed = GROUP_SECTORS[obs.group] || [];
	checks.sector = allowed.indexOf(rec.sector_slug) !== -1 ? 'GRUP_UYUMLU' : 'GRUP_FARKLI';
	if (checks.sector === 'GRUP_FARKLI') {
		diffs.push({ kind: 'MISMATCH', text: 'meslek grubu: PDF grubu "' + obs.group + '" (beklenen site grubu: ' + (allowed.length ? allowed.join('/') : 'TANIMSIZ') + ') ≠ manifest grubu "' + rec.sector_slug + '" (2026-12-09 kararı: gruplar fiyat tarifesindeki gruplara göre)' });
	}
	// 8) bağlantı / MYK kodu (PDF'lerde MYK kodu YOKTUR; ikinci bağımsız kaynak: qualifications.manifest.json)
	let qual = null;
	if (rec.qualification_source_key) {
		qual = ctx.qBySourceKey.get(rec.qualification_source_key) || null;
		if (!qual) {
			checks.link = 'YETERLILIK_YOK';
			diffs.push({ kind: 'MISMATCH', text: 'bağlı yeterlilik manifestte yok: ' + rec.qualification_source_key });
		} else {
			const problems = [];
			if (qual.code !== rec.qualification_code) problems.push('kod');
			if (qual.level !== rec.level) problems.push('seviye');
			if (!Array.isArray(qual.sector_slugs) || qual.sector_slugs.indexOf(rec.sector_slug) === -1) problems.push('sektör');
			const baseName = (n) => normName(String(n).replace(/\s*\([^)]*\)\s*$/, ''));
			if (baseName(qual.name) !== baseName(rec.profession_name)) problems.push('ad');
			else if (normName(qual.name) !== normName(rec.profession_name)) diffs.push({ kind: 'INFO', text: 'ücret adı yeterlilik adına parantez ayrımı ekler: "' + rec.profession_name + '" ↔ yeterlilik "' + qual.name + '"' });
			const sharers = ctx.qLinkCount.get(rec.qualification_source_key) || 0;
			if (sharers > 1) diffs.push({ kind: 'DECISION', text: 'aynı yeterliliğe (' + qual.code + ') ' + sharers + ' ücret kaydı bağlı; yeterlilik detayında hangisinin gösterileceği kurum kararı gerektirir' });
			checks.link = problems.length ? 'TUTARSIZ' : 'OK';
			if (problems.length) diffs.push({ kind: 'MISMATCH', text: 'bağlı yeterlilik ile tutarsız alan(lar): ' + problems.join(',') });
		}
	} else {
		checks.link = 'BAGLANTISIZ';
		if (rec.qualification_code) diffs.push({ kind: 'MISMATCH', text: 'qualification_code dolu ama qualification_source_key boş' });
		diffs.push({ kind: 'DECISION', text: 'MYK kodu yok: PDF\'lerde MYK kodu sütunu yok, manifest bilinçli olarak bağlantısız (qualification_source_key=null)' });
	}
	// karar (öncelik: MISMATCH > UNREADABLE > DECISION_REQUIRED > VERIFIED)
	let verdict = 'VERIFIED';
	if (diffs.some((d) => d.kind === 'DECISION')) verdict = 'DECISION_REQUIRED';
	if (diffs.some((d) => d.kind === 'UNREADABLE')) verdict = 'UNREADABLE';
	if (diffs.some((d) => d.kind === 'MISMATCH')) verdict = 'MISMATCH';
	return { verdict, checks, diffs, qual };
}

const HOLD_LABELS = {
	pdf_mismatch: 'PDF ile manifest arasında fark',
	pdf_unreadable: 'PDF okunamadı',
	name_differs_from_pdf: 'PDF adı ile manifest adı farklı — kamuya yazılacak ad kararı bekliyor',
	duplicate_qualification_link: 'aynı yeterliliğe birden çok ücret bağlı — yeterlilik detayında gösterim kararı bekliyor',
};

/**
 * Kayıt başına yayın kararı (publish|hold). Yalnız INSTITUTION_DECISIONS'taki kararlar çözülmüş sayılır; ad farkı ve çift
 * bağlantı bekletilir. Bağlantısız ama fiyatı tutarlı kayıt listelenir (MYK kodu kararı açık kalır, kod tahmin edilmez).
 */
function publicationDecision(rec, v, linked, ctx) {
	const hold = [];
	if (v.verdict === 'MISMATCH') hold.push('pdf_mismatch');
	if (v.verdict === 'UNREADABLE') hold.push('pdf_unreadable');
	const approval = approvalStatus(rec, ctx);
	const approved = approval.approved;
	if (!approved && v.checks.name === 'AD_FARKI') hold.push('name_differs_from_pdf');
	if (!approved && linked && (ctx.qLinkCount.get(rec.qualification_source_key) || 0) > 1) hold.push('duplicate_qualification_link');
	const notes = ['vat_rule_institution_decision'];
	if (!linked) notes.push('unlinked_listed_without_qualification');
	if (approval.via === 'group_correction') notes.push('approval_carried_over_group_correction');
	return { decision: hold.length ? 'hold' : 'publish', hold_reasons: hold, notes, approval };
}

/**
 * 2026-10-20 kayıt-özetine bağlı onayın sürekliliği (2026-12-09 grup düzeltmesi). Onay YAYILMAZ; yalnız şu iki durumda geçerlidir:
 *  (a) 'exact'            — güncel kaydın özeti onaylı özetle aynı;
 *  (b) 'group_correction' — kayıt için düzeltme katmanında grup değişikliği VAR ve kaydın sector_slug'ı düzeltmenin `from`
 *      değerine geri alındığında özet onaylı özetle BİREBİR aynı. Kanonik özet tüm alanları kapsadığından bu, ad/tutar/seçenek/
 *      seviye/KDV/bağlantı dahil sector_slug DIŞINDA HİÇBİR alanın değişmediğinin kanıtıdır.
 * Diğer her durumda onay yoktur (bekletme nedenleri normal kurallarla uygulanır).
 */
function approvalStatus(rec, ctx) {
	const approvedHash = APPROVED_PUBLICATION_RECORDS[rec.source_key];
	if (!approvedHash) return { approved: false, via: null };
	const current = recordDigest(rec);
	if (approvedHash === current) return { approved: true, via: 'exact', approved_sha256: approvedHash, current_sha256: current };
	const change = ctx.feeGroupChanges ? ctx.feeGroupChanges.get(rec.source_key) : null;
	if (change && change.to === rec.sector_slug) {
		const uncorrected = JSON.parse(JSON.stringify(rec));
		uncorrected.sector_slug = change.from;
		const uncorrectedHash = recordDigest(uncorrected);
		if (uncorrectedHash === approvedHash) {
			return { approved: true, via: 'group_correction', approved_sha256: approvedHash, uncorrected_sha256: uncorrectedHash, current_sha256: current, from: change.from, to: change.to };
		}
	}
	return { approved: false, via: 'digest_mismatch', approved_sha256: approvedHash, current_sha256: current };
}

/** Ücret manifest kaydının kanonik SHA-256'sı (PHP: MaviBelge_Core_Import_Hash::hash($record)). */
function recordDigest(rec) {
	return sha256(canonicalJson(rec));
}

function build(opts) {
	const ctx = loadInputs(opts);
	const { feesDoc, qualsDoc, obsDoc, sectorNames } = ctx;
	const obsByIdx = new Map(obsDoc.entries.map((e) => [e.i, e]));
	const rows = feesDoc.records.map((rec, i) => {
		const obs = obsByIdx.get(i);
		const v = verifyRecord(rec, obs, ctx);
		const linked = !!rec.qualification_source_key;
		const pub = publicationDecision(rec, v, linked, ctx);
		let eligibility;
		if ('hold' === pub.decision) eligibility = 'BEKLETİLİR: ' + pub.hold_reasons.map((c) => HOLD_LABELS[c]).join('; ');
		else eligibility = linked ? 'YAYINA UYGUN — etkinleştirme ayrı, onaylı işlemdir' : 'YAYINA UYGUN (bağlantısız listelenir; MYK kodu kararı açık) — etkinleştirme ayrı, onaylı işlemdir';
		return { i, rec, obs, v, linked, pub, eligibility, evidence: linked ? null : unlinkedEvidence(rec, qualsDoc) };
	});
	const count = (fn) => rows.filter(fn).length;
	const bySource = {};
	const byPdfPage = {};
	for (const r of rows) {
		bySource[r.rec.source_name] = (bySource[r.rec.source_name] || 0) + 1;
		const k = r.obs.pdf + '|' + r.obs.page;
		byPdfPage[k] = (byPdfPage[k] || 0) + 1;
	}
	const S = {
		total: rows.length,
		verdict: { VERIFIED: count((r) => r.v.verdict === 'VERIFIED'), MISMATCH: count((r) => r.v.verdict === 'MISMATCH'), UNREADABLE: count((r) => r.v.verdict === 'UNREADABLE'), DECISION_REQUIRED: count((r) => r.v.verdict === 'DECISION_REQUIRED') },
		bySource,
		byPdfPage,
		linked: count((r) => r.linked),
		unlinked: count((r) => !r.linked),
		options: rows.reduce((a, r) => a + r.rec.price_options.length, 0),
		single: count((r) => r.rec.pricing_type === 'single'),
		notSingle: count((r) => r.rec.pricing_type !== 'single'),
		singleOption: count((r) => r.rec.price_options.length === 1),
		multiOption: count((r) => r.rec.price_options.length > 1),
		multiOptionsTotal: rows.filter((r) => r.rec.price_options.length > 1).reduce((a, r) => a + r.rec.price_options.length, 0),
		byType: rows.reduce((a, r) => { a[r.rec.pricing_type] = (a[r.rec.pricing_type] || 0) + 1; return a; }, {}),
		vatInstitution: count((r) => r.v.checks.vat === 'KURUM_KARARI'),
		publish: count((r) => r.pub.decision === 'publish'),
		hold: count((r) => r.pub.decision === 'hold'),
		publishUnlinked: count((r) => r.pub.decision === 'publish' && !r.linked),
		nameDiff: count((r) => r.v.checks.name === 'AD_FARKI'),
		sectorGroupDiff: count((r) => r.v.checks.sector === 'GRUP_FARKLI'),
		distinctQualifications: new Set(rows.filter((r) => r.linked).map((r) => r.rec.qualification_source_key)).size,
		manifestCounts: feesDoc.counts,
		pdfPages: Object.keys(obsDoc.pdfs).reduce((a, k) => { a[k] = obsDoc.pdfs[k].pages; return a; }, {}),
	};
	// mutabakat: manifestin kendi sayaç bloğu ile bağımsız yeniden sayım
	S.reconcile = [
		['toplam kayıt', 103, S.total],
		['96 Yeni Meslekler + 7 Güzellik', '96+7', (bySource['2026 Yeni Meslekler Ücret Tarifesi'] || 0) + '+' + (bySource['2026 Güzellik Fiyat Listesi'] || 0)],
		['84 bağlı + 19 bağlantısız', '84+19', S.linked + '+' + S.unlinked],
		['manifest counts.feesWithCode', feesDoc.counts.feesWithCode, S.linked],
		['manifest counts.feesWithoutCode', feesDoc.counts.feesWithoutCode, S.unlinked],
		['manifest counts.priceOptionsTotal', feesDoc.counts.priceOptionsTotal, S.options],
		['manifest counts.pricingSingle', feesDoc.counts.pricingSingle, S.single],
		['manifest counts.pricingMulti', feesDoc.counts.pricingMulti, S.notSingle],
		['manifest counts.multiOptionsTotal', feesDoc.counts.multiOptionsTotal, S.multiOptionsTotal],
	];
	S.reconcileOk = S.reconcile.every((r) => String(r[1]) === String(r[2]));
	return { rows, S, ctx };
}

function optionsText(rec) {
	return rec.price_options.map((o) => o.label + ': ' + fmtKurus(o.amount_kurus)).join(' | ');
}
function verdictNote(r) {
	const parts = r.v.diffs.map((d) => '[' + d.kind + '] ' + d.text);
	return parts.length ? parts.join(' ;; ') : 'PDF ile tutarlı (fiyat, birim, sayfa, seviye, KDV, belge basım); bağlantı qualifications.manifest ile tutarlı';
}
function pdfFile(obsDoc, r) {
	return obsDoc.pdfs[r.obs.pdf].file;
}

const MATRIX_HEADERS = ['source_key', 'meslek', 'seviye', 'sektör', 'MYK kodu', 'bağlı yeterlilik', 'fiyatlandırma türü', 'fiyat seçenekleri', 'KDV', 'belge basım ücreti', 'kaynak PDF', 'kaynak sayfa', 'PDF grubu', 'doğrulama sonucu', 'fark/açıklama', 'kurum kararı', 'yayına uygunluk'];

/** `kurum kararı` sütunu: KDV/basım kuralı tüm kayıtlarda kurum kararıdır; yayın kararı kayıt bazlıdır (bekletme nedenleriyle). */
function institutionColumn(r) {
	const vat = 'KDV/basım: ONAY (' + INSTITUTION_DECISIONS.vat_decided_on + ')';
	return 'hold' === r.pub.decision ? vat + '; yayın: BEKLIYOR' : vat + '; yayın: UYGUN';
}

function matrixRow(r, ctx) {
	const rec = r.rec;
	return [
		rec.source_key,
		rec.profession_name,
		rec.level,
		rec.sector_slug + ' (' + (ctx.sectorNames.get(rec.sector_slug) || '?') + ')',
		rec.qualification_code || '',
		r.v.qual ? r.v.qual.name + ' [' + r.v.qual.code + ']' : '— (bağlantısız)',
		rec.pricing_type,
		optionsText(rec),
		r.v.checks.vat === 'KURUM_KARARI' ? 'KDV dahil (%20; PDF\'de ifade yok — kurum kararı ' + INSTITUTION_DECISIONS.decided_on + ')' : rec.vat_included ? 'KDV dahil (PDF: %20)' : 'KDV hariç',
		fmtKurus(rec.certificate_print_fee_kurus) + ' (fiyatlara dahil değil)',
		pdfFile(ctx.obsDoc, r),
		rec.source_page,
		r.obs.group,
		r.v.verdict,
		verdictNote(r),
		institutionColumn(r),
		r.eligibility,
	];
}

function renderCsv(headers, rowsArr) {
	return '\uFEFF' + [headers.map(csvCell).join(',')].concat(rowsArr.map((row) => row.map(csvCell).join(','))).join('\r\n') + '\r\n';
}
function renderMdTable(headers, rowsArr) {
	return '| ' + headers.map(mdCell).join(' | ') + ' |\n|' + headers.map(() => '---').join('|') + '|\n' + rowsArr.map((row) => '| ' + row.map(mdCell).join(' | ') + ' |').join('\n') + '\n';
}

function template(name, vars) {
	let t = fs.readFileSync(path.join(TEMPLATES, name), 'utf8').replace(/\r\n/g, '\n');
	t = t.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k) => {
		if (!(k in vars)) throw new Error('şablon değişkeni yok: ' + k + ' (' + name + ')');
		return vars[k];
	});
	return t;
}

function renderOutputs(opts) {
	const { rows, S, ctx } = build(opts);
	const { obsDoc } = ctx;
	const outputs = {};
	const matrix = rows.map((r) => matrixRow(r, ctx));
	outputs['onay-matrisi.csv'] = renderCsv(MATRIX_HEADERS, matrix);
	const mdHeaders = ['#', 'source_key', 'meslek', 'sv', 'sektör', 'MYK kodu', 'bağlı yeterlilik', 'tür', 'fiyat seçenekleri', 'KDV / basım', 'kaynak', 'sonuç', 'fark/açıklama', 'kurum kararı', 'yayına uygunluk'];
	const mdRows = rows.map((r, idx) => {
		const m = matrix[idx];
		return [idx + 1, m[0], m[1], m[2], r.rec.sector_slug, m[4] || '—', m[5], m[6], m[7], '%20 KDV dahil / 1.500,00 TL hariç', (r.obs.pdf === 'yeni' ? 'Yeni Meslekler' : 'Güzellik') + ' s.' + m[11], m[13], m[14], m[15], m[16]];
	});
	const verdictLines = Object.keys(S.verdict).map((k) => '- **' + k + '**: ' + S.verdict[k]).join('\n');
	outputs['onay-matrisi.md'] = template('onay-matrisi.md', {
		TOTAL: S.total, VERDICT_LINES: verdictLines, TABLE: renderMdTable(mdHeaders, mdRows),
		YENI_SHA: obsDoc.pdfs.yeni.sha256, GUZ_SHA: obsDoc.pdfs.guz.sha256,
		YENI_FILE: (obsDoc.pdfs.yeni.dir ? obsDoc.pdfs.yeni.dir : 'tanitim-site/ucret') + '/' + obsDoc.pdfs.yeni.file,
	});
	// 19 bağlantısız
	const un = rows.filter((r) => !r.linked);
	const unHeaders = ['#', 'source_key', 'meslek', 'seviye', 'sektör', 'fiyat seçenekleri', 'kaynak PDF', 'kaynak sayfa', 'kaynakta MYK kodu', 'qualifications manifestinde birebir (ad+seviye) eşleşme', 'aynı adlı, farklı seviyeli yeterlilik (yalnız bilgi; eşleşme DEĞİL)', 'otomatik bağlanamama nedeni', 'gereken kurum kararı', 'öneri'];
	const unRows = un.map((r, idx) => {
		const ev = r.evidence;
		const exact = ev.exact.length ? ev.exact.map((q) => q.code + ' ' + q.name).join('; ') : 'YOK';
		const other = ev.sameNameOtherLevel.length ? ev.sameNameOtherLevel.map((q) => q.code + ' (seviye ' + q.level + ')').join('; ') : 'YOK';
		const reason = ev.exact.length ? 'Manifestte birebir ad+seviye adayı var ancak fees.js bu kayda kod atamamış; otomatik bağlanmadı' : 'PDF\'de MYK kodu yok; qualifications manifestinde birebir ad+seviye eşleşmesi yok';
		return [idx + 1, r.rec.source_key, r.rec.profession_name, r.rec.level, r.rec.sector_slug, optionsText(r.rec), pdfFile(obsDoc, r), r.rec.source_page, 'YOK (PDF\'lerde MYK kodu sütunu yok)', exact, other, reason, 'Kurum: bu meslek için geçerli MYK yeterlilik kodunu yazılı bildirmeli (bağlantısız listeleme ' + INSTITUTION_DECISIONS.decided_on + ' kararıyla açık; kod kararı bekliyor)', (ev.exact.length ? 'BAĞLANTISIZ LİSTELENİR — MYK KODU KARARI BEKLİYOR (birebir aday: kurum teyit etsin)' : 'BAĞLANTISIZ LİSTELENİR — MYK KODU KARARI BEKLİYOR') + ('hold' === r.pub.decision ? '; YAYIN BEKLETİLİR: ' + r.pub.hold_reasons.map((c) => HOLD_LABELS[c]).join('; ') : '')];
	});
	outputs['baglantisiz-19-kayit.csv'] = renderCsv(unHeaders, unRows);
	outputs['baglantisiz-19-kayit.md'] = template('baglantisiz-19-kayit.md', { COUNT: un.length, TABLE: renderMdTable(unHeaders, unRows) });
	// özet
	const pageRows = Object.keys(S.byPdfPage).sort().map((k) => {
		const [p, pg] = k.split('|');
		return [obsDoc.pdfs[p].file, pg, S.byPdfPage[k]];
	});
	const diffLines = rows.filter((r) => r.v.diffs.length).map((r) => '- **#' + (r.i + 1) + ' ' + r.rec.source_key + '** — ' + r.v.verdict + ': ' + r.v.diffs.map((d) => '[' + d.kind + '] ' + d.text).join(' ;; ')).join('\n');
	const infoOnly = rows.filter((r) => r.v.diffs.length && r.v.diffs.every((d) => d.kind === 'INFO')).length;
	outputs['dogrulama-ozeti.md'] = template('dogrulama-ozeti.md', {
		TOTAL: S.total, VERDICT_LINES: verdictLines,
		RECONCILE_TABLE: renderMdTable(['kontrol', 'beklenen', 'bulunan', 'sonuç'], S.reconcile.map((r) => [r[0], r[1], r[2], String(r[1]) === String(r[2]) ? 'EŞİT' : 'FARKLI'])),
		RECONCILE_OK: S.reconcileOk ? 'TÜM MUTABAKATLAR EŞİT' : 'MUTABAKAT HATASI VAR',
		PAGE_TABLE: renderMdTable(['PDF', 'sayfa', 'kayıt sayısı'], pageRows),
		OPTIONS: S.options, SINGLE_OPT: S.singleOption, MULTI_OPT: S.multiOption, MULTI_OPT_TOTAL: S.multiOptionsTotal,
		TYPES: Object.keys(S.byType).sort().map((k) => k + '=' + S.byType[k]).join(', '),
		DISTINCT_QUAL: S.distinctQualifications, LINKED: S.linked, UNLINKED: S.unlinked,
		VAT_INSTITUTION: S.vatInstitution, PUBLISH: S.publish, HOLD: S.hold, DECIDED_ON: INSTITUTION_DECISIONS.decided_on, NAME_DIFF: S.nameDiff, SECTOR_DIFF: S.sectorGroupDiff, INFO_ONLY: infoOnly,
		UNREADABLE_LINE: S.verdict.UNREADABLE === 0 ? '- `UNREADABLE`: okunamayan sayfa/kayıt yok (6 PDF sayfasının tamamı okundu).' : '- `UNREADABLE`: ' + S.verdict.UNREADABLE + ' kayıt okunamadı (ad/seviye/fiyat/birim doğrulanamadı; bu kayıtlar yayına aday OLAMAZ) — bkz. §5.',
		MISMATCH_LINE: S.verdict.MISMATCH === 0 ? '- `MISMATCH`: PDF ile manifest arasında **fiyat, birim, sayfa, seviye, belge basım ücreti veya bağlantı** farkı bulunmadı.' : '- `MISMATCH`: ' + S.verdict.MISMATCH + ' kayıtta PDF ile manifest arasında fark var — bkz. §5 (fail-closed).',
		DIFF_LINES: diffLines, YENI_SHA: obsDoc.pdfs.yeni.sha256, GUZ_SHA: obsDoc.pdfs.guz.sha256,
	});
	// PDF medya planı + aktivasyon planı
	const perPdf = {};
	for (const r of rows) {
		perPdf[r.obs.pdf] = perPdf[r.obs.pdf] || { n: 0, pages: {}, keys: [] };
		perPdf[r.obs.pdf].n++;
		perPdf[r.obs.pdf].pages[r.obs.page] = (perPdf[r.obs.pdf].pages[r.obs.page] || 0) + 1;
		perPdf[r.obs.pdf].keys.push(r.rec.source_key);
	}
	const pdfLine = (k) => obsDoc.pdfs[k].file + ' — SHA-256 `' + obsDoc.pdfs[k].sha256 + '` — ' + perPdf[k].n + ' kayıt — sayfalar: ' + Object.keys(perPdf[k].pages).map((p) => 's.' + p + '=' + perPdf[k].pages[p]).join(', ');
	outputs['pdf-medya-esleme-plani.md'] = template('pdf-medya-esleme-plani.md', {
		YENI_LINE: pdfLine('yeni'), GUZ_LINE: pdfLine('guz'), YENI_N: perPdf.yeni.n, GUZ_N: perPdf.guz.n, TOTAL: S.total,
		YENI_SHA: obsDoc.pdfs.yeni.sha256, GUZ_SHA: obsDoc.pdfs.guz.sha256,
		YENI_FILE: obsDoc.pdfs.yeni.file, GUZ_FILE: obsDoc.pdfs.guz.file,
		YENI_KEYS: perPdf.yeni.keys.map((k) => '`' + k + '`').join(', '), GUZ_KEYS: perPdf.guz.keys.map((k) => '`' + k + '`').join(', '),
	});
	const holdRows = rows.filter((r) => 'hold' === r.pub.decision);
	outputs['staging-aktivasyon-plani.md'] = template('staging-aktivasyon-plani.md', {
		TOTAL: S.total, LINKED: S.linked, UNLINKED: S.unlinked, VERIFIED: S.verdict.VERIFIED, DECISION: S.verdict.DECISION_REQUIRED, MISMATCH: S.verdict.MISMATCH,
		PUBLISH: S.publish, HOLD: S.hold, PUBLISH_UNLINKED: S.publishUnlinked, DECIDED_ON: INSTITUTION_DECISIONS.decided_on,
		BATCHES_PUBLISH: Math.ceil(S.publish / 10),
		HOLD_LINES: holdRows.map((r) => '- #' + (r.i + 1) + ' `' + r.rec.source_key + '` — ' + r.rec.profession_name + ' (seviye ' + r.rec.level + '): ' + r.pub.hold_reasons.map((c) => HOLD_LABELS[c]).join('; ')).join('\n'),
	});
	outputs['grup-duzeltme-onay-surekliligi.md'] = continuityReport(rows, ctx);
	const dataOutputs = {};
	dataOutputs[PUBLICATION_FILE] = JSON.stringify(publicationManifest(rows), null, 2) + '\n';
	return { outputs, dataOutputs, S, rows };
}

/** 2026-12-09 grup düzeltmesi: düzeltilen 15 ücret + 6 onaylı kaydın onay sürekliliği kanıtı (denetlenebilir, deterministik). */
function continuityReport(rows, ctx) {
	const c = ctx.corrDoc;
	const changed = rows.filter((r) => ctx.feeGroupChanges.has(r.rec.source_key));
	const approvedRows = rows.filter((r) => APPROVED_PUBLICATION_RECORDS[r.rec.source_key]);
	const L = [];
	L.push('# 2026 ücret tarifesi — meslek grubu düzeltmesi ve onay sürekliliği');
	L.push('');
	L.push('> Üretici: `wordpress-site/tools/fees/build-approval-matrix.js --write` (deterministik; elle düzenlenmez).');
	L.push('> Düzeltme katmanı: `wordpress-site/data/content/tariff-group-corrections.json` — sürüm `' + c.correction_version + '`, karar tarihi ' + c.decided_on + '.');
	L.push('> Gerekçe: ' + c.basis);
	L.push('');
	L.push('Tarife grubu, MYK\'nın resmî sektör sınıflaması değildir; sitedeki meslek grupları 2026-12-09 kararıyla fiyat tarifesindeki gruplara göre düzenlenir. Ücret `source_key` kimlikleri dondurulmuştur (ilk segment kaynaktaki eski grubu taşır; yeni kayıt sayılmaz).');
	L.push('');
	L.push('## 1. Grubu değişen ' + changed.length + ' ücret kaydı');
	L.push('');
	L.push(renderMdTable(['#', 'source_key (değişmez)', 'meslek', 'sv', 'MYK kodu', 'eski grup', 'yeni grup', 'PDF kanıtı', 'karar'], changed.map((r) => {
		const ch = ctx.feeGroupChanges.get(r.rec.source_key);
		return [r.i + 1, r.rec.source_key, r.rec.profession_name, r.rec.level, r.rec.qualification_code || '—', ch.from, ch.to, ch.evidence.pdf + ' s.' + ch.evidence.page + ' "' + ch.evidence.group + '"', r.pub.decision];
	})).trimEnd());
	L.push('');
	L.push('## 2. 2026-10-20 kayıt-özetine bağlı ' + approvedRows.length + ' onayın durumu');
	L.push('');
	L.push('Onay yayılmaz. `group_correction` sürekliliği yalnız şu koşulda kabul edilir: kayıt düzeltme katmanında listelidir ve `sector_slug` düzeltmenin `from` değerine geri alındığında kanonik özet onaylı özetle birebir aynıdır (yani `sector_slug` dışında hiçbir alan değişmemiştir).');
	L.push('');
	L.push(renderMdTable(['source_key', 'süreklilik', 'onaylı özet', 'düzeltme öncesi özet', 'güncel özet', 'yayın kararı'], approvedRows.map((r) => {
		const a = r.pub.approval;
		return [r.rec.source_key, a.via || 'yok', '`' + a.approved_sha256 + '`', a.uncorrected_sha256 ? '`' + a.uncorrected_sha256 + '`' : '—', '`' + a.current_sha256 + '`', r.pub.decision];
	})).trimEnd());
	L.push('');
	return L.join('\n') + '\n';
}

/** data/content/fee-publication.manifest.json — kayıt başına yayın kararı (eklenti salt okur; sözleşme: Fee_Publisher). */
function publicationManifest(rows) {
	return {
		schema_version: '1.0.0',
		record_type: 'fee_publication',
		count: rows.length,
		decided_on: INSTITUTION_DECISIONS.decided_on,
		basis: INSTITUTION_DECISIONS.basis,
		vat_rule: { included: INSTITUTION_DECISIONS.vat.included, rate_percent: INSTITUTION_DECISIONS.vat.rate_percent, certificate_print_fee_kurus: INSTITUTION_DECISIONS.vat.certificate_print_fee_kurus },
		records: rows.map((r) => ({
			source_index: r.i,
			source_key: r.rec.source_key,
			record_sha256: recordDigest(r.rec),
			decision: r.pub.decision,
			hold_reasons: r.pub.hold_reasons,
			notes: r.pub.notes,
		})),
	};
}

module.exports = { build, renderOutputs, verifyRecord, loadInputs, normName, extractCodes, fmtKurus, canonicalJson, recordDigest, publicationDecision, approvalStatus, APPROVED_PUBLICATION_RECORDS, GROUP_SECTORS, OUT_DIR, DATA_DIR, PUBLICATION_FILE, HOLD_REASONS, PUBLICATION_NOTES, INSTITUTION_DECISIONS, MATRIX_HEADERS };

if (require.main === module) {
	const mode = process.argv[2];
	let res;
	try {
		res = renderOutputs();
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
	const targets = Object.entries(res.outputs).map(([name, text]) => [OUT_DIR, name, text]).concat(Object.entries(res.dataOutputs).map(([name, text]) => [DATA_DIR, name, text]));
	if (mode === '--write') {
		fs.mkdirSync(OUT_DIR, { recursive: true });
		for (const [dir, name, text] of targets) {
			fs.writeFileSync(path.join(dir, name), text);
			console.log('yazıldı  ' + path.relative(REPO, path.join(dir, name)).replace(/\\/g, '/') + ' (' + Buffer.byteLength(text) + ' bayt)');
		}
		console.log('\nkayıt: ' + res.S.total + ' | ' + Object.keys(res.S.verdict).map((k) => k + '=' + res.S.verdict[k]).join(' ') + ' | yayın: publish=' + res.S.publish + ' hold=' + res.S.hold + ' | mutabakat: ' + (res.S.reconcileOk ? 'EŞİT' : 'HATA'));
	} else if (mode === '--check') {
		let bad = 0;
		for (const [dir, name, text] of targets) {
			const p = path.join(dir, name);
			const same = fs.existsSync(p) && fs.readFileSync(p, 'utf8') === text;
			console.log((same ? 'EŞİT   ' : 'FARKLI ') + name);
			if (!same) bad++;
		}
		process.exit(bad || !res.S.reconcileOk ? 1 : 0);
	} else {
		console.error('Kullanım: --write | --check');
		process.exit(2);
	}
}
