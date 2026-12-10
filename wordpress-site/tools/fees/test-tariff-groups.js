#!/usr/bin/env node
'use strict';
/**
 * Meslek grubu = ücret tarifesi grup başlığı — REGRESYON testi (2026-12-09 müşteri talimatı).
 *
 *   node tools/fees/test-tariff-groups.js
 *
 * Bağımsız kehanet: tarife grup başlığı -> site meslek grubu eşlemesi BU dosyada ayrıca yazılıdır (üretici/doğrulayıcıdan
 * içe aktarılmaz). Girdi: data/content/{sectors,qualifications,fees}.manifest.json, data/content/tariff-group-corrections.json,
 * tools/fees/pdf-observations.json, tanitim-site/assets/data/fees.js (dondurulmuş kaynak; yalnız okunur).
 * Ad/sezgiyle sınıflandırma YOK: her ücretin beklenen grubu yalnız açık gözlem indeksindeki PDF grup başlığından gelir.
 * Fiyat/ad/seviye/kod/kimlik değişmezliği düzeltme öncesi manifestten alınmış altın özetlerle kanıtlanır.
 */
const path = require('path');
const crypto = require('crypto');

const WS = path.join(__dirname, '..', '..');
const DATA = path.join(WS, 'data', 'content');

/** Bağımsız kehanet (MYK sektörü DEĞİL; tarife düzeni). MERMER & MADEN birleşik başlığı mevcut iki grupla korunur. */
const TARIFF_TO_SITE = {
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

/** Düzeltme öncesi (main 46ec63d) manifestten: ücret kimliği + ad + seviye + kod + fiyat alanlarının özeti; grup HARİÇ. */
const GOLDEN_FEE_INVARIANT = 'e4e4aacb0a37cc6515c773711de9b9b4c030193c93be56ed30a514ecd80a868d';
/** Düzeltme öncesi yeterlilik kimliği + kod + ad + seviye + revizyon özeti; grup HARİÇ. */
const GOLDEN_QUAL_INVARIANT = 'd9a76fa73c0f9cf7c286ad8935b7dc761ab001fb33e7cee7784e4695ef042ca0';

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
	if (ok) {
		pass++;
		process.stdout.write('  ✓ ' + name + '\n');
	} else {
		fail++;
		process.stdout.write('  ✗ ' + name + (detail ? ' — ' + detail : '') + '\n');
	}
}
function sha(v) {
	return crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
}
function load(name) {
	return require(path.join(DATA, name));
}

const fees = load('fees.manifest.json').records;
const quals = load('qualifications.manifest.json').records;
const sectors = load('sectors.manifest.json').records;
const obs = require(path.join(__dirname, 'pdf-observations.json'));
const sectorSlugs = sectors.map((s) => s.slug);
const qBy = new Map(quals.map((q) => [q.source_key, q]));
const qualGroups = (q) => (Array.isArray(q.sector_slugs) ? q.sector_slugs : [q.sector_slug]);

process.stdout.write('Tarife grubu eşlemesi (103 ücret, gözlem indeksiyle):\n');
check('103 ücret kaydı, 103 gözlem', fees.length === 103 && obs.entries.length === 103);
const wrong = [];
obs.entries.forEach((e) => {
	const r = fees[e.i];
	const allowed = TARIFF_TO_SITE[e.group];
	if (!allowed) wrong.push('#' + e.i + ' bilinmeyen tarife grubu ' + e.group);
	else if (allowed.indexOf(r.sector_slug) === -1) wrong.push('#' + e.i + ' ' + r.profession_name + ': ' + r.sector_slug + ' (tarife: ' + e.group + ')');
});
check('her ücret tarife grup başlığının site grubunda', wrong.length === 0, wrong.length + ' yanlış: ' + wrong.join('; '));

const byIdx = (i) => fees[i];
const groupOf = (i) => byIdx(i).sector_slug;
const LIMAN = [25, 26, 29, 30, 31];
check('beş liman/terminal ücreti Lojistik\'te', LIMAN.every((i) => groupOf(i) === 'lojistik'), LIMAN.map((i) => byIdx(i).profession_name + '=' + groupOf(i)).join(', '));
check('İş Makineleri grubunda liman/terminal ücreti yok', fees.filter((r) => r.sector_slug === 'is-makineleri').every((r) => obs.entries[r.source_index].group === 'İŞ MAKİNELERİ GRUBU'));
const ELEK = [49, 50, 51, 52, 53];
check('beş elektrik ücreti Elektrik grubunda', ELEK.every((i) => groupOf(i) === 'elektrik'), ELEK.map((i) => byIdx(i).profession_name + '=' + groupOf(i)).join(', '));
const enerji = fees.filter((r) => r.sector_slug === 'enerji').map((r) => r.source_index).sort((a, b) => a - b);
check('Enerji yalnız üç kazan mesleği (16,17,18)', JSON.stringify(enerji) === '[16,17,18]', JSON.stringify(enerji));
const METAL = [65, 66, 67, 68];
check('dört metal kesim/levha ücreti Metal grubunda', METAL.every((i) => groupOf(i) === 'metal'), METAL.map((i) => groupOf(i)).join(','));
check('İş Makineleri yalnız İŞ MAKİNELERİ GRUBU satırları (83-89)', JSON.stringify(fees.filter((r) => r.sector_slug === 'is-makineleri').map((r) => r.source_index)) === '[83,84,85,86,87,88,89]');

process.stdout.write('İki Mobil Vinç tarifesi:\n');
const mhc = byIdx(24);
const ism = byIdx(85);
check('MHC tarifesi Lojistik\'te', mhc.sector_slug === 'lojistik' && /MHC/.test(mhc.profession_name));
check('İş Makineleri Grubu tarifesi İş Makineleri\'nde', ism.sector_slug === 'is-makineleri' && /İş Makineleri Grubu/.test(ism.profession_name));
check('iki tarife ayrı kayıt, aynı yeterlilik kodu', mhc.source_key !== ism.source_key && mhc.qualification_code === '12UY0061-3/04' && ism.qualification_code === '12UY0061-3/04');
check('iki tarifenin fiyat seçenekleri ayrı ve değişmemiş', mhc.price_options.length === 4 && ism.price_options.length === 1 && ism.price_options[0].amount_kurus === 950000);
const mvq = qBy.get('qualification:12UY0061-3/04');
check('tek Mobil Vinç yeterliliği iki gruba bağlı (sahte ikinci yeterlilik yok)', !!mvq && JSON.stringify(qualGroups(mvq)) === '["is-makineleri","lojistik"]' && quals.filter((q) => q.code === '12UY0061-3/04').length === 1, mvq ? JSON.stringify(qualGroups(mvq)) : 'yok');

process.stdout.write('Yeterlilik grupları ücret gruplarıyla tutarlı:\n');
const bad = [];
quals.forEach((q) => {
	const linked = fees.filter((f) => f.qualification_source_key === q.source_key);
	const union = Array.from(new Set(linked.map((f) => f.sector_slug))).sort();
	if (JSON.stringify(union) !== JSON.stringify(qualGroups(q).slice().sort())) bad.push(q.code + ' ' + JSON.stringify(qualGroups(q)) + '≠' + JSON.stringify(union));
	if (!Array.isArray(q.sector_slugs) || q.sector_slugs.length === 0) bad.push(q.code + ' sector_slugs listesi yok');
	else if (JSON.stringify(q.sector_slugs) !== JSON.stringify(q.sector_slugs.slice().sort()) || new Set(q.sector_slugs).size !== q.sector_slugs.length) bad.push(q.code + ' sector_slugs sırasız/tekrarlı');
});
check('83 yeterliliğin grupları = bağlı ücretlerin grupları (sıralı, tekrarsız)', quals.length === 83 && bad.length === 0, bad.slice(0, 8).join('; '));

process.stdout.write('Sayılar ve değişmezlik:\n');
check('fiyat seçeneği toplamı 145', fees.reduce((a, r) => a + r.price_options.length, 0) === 145);
const unlinked = fees.filter((r) => r.qualification_source_key === null);
check('19 bağlantısız kayıt korunmuş (kod uydurulmamış)', unlinked.length === 19 && unlinked.every((r) => r.qualification_code === ''));
check('Elektrik grubu var; 15 site grubu; tüm ücret grupları gerçek', sectorSlugs.indexOf('elektrik') !== -1 && sectors.length === 15 && fees.every((r) => sectorSlugs.indexOf(r.sector_slug) !== -1));
// 2026-12-10 — fiyat düzeltme katmanı (tariff-price-corrections.json) tutarları bilinçli değiştirir. Grup katmanının fiyata
// dokunmadığını kanıtlayan altın özet bu yüzden fiyat katmanı GERİ ALINMIŞ (from_amount_try) kayıtlar üzerinden hesaplanır;
// katmanın yalnız listelediği tutarları değiştirdiği ayrıca doğrulanır.
const priceDoc = load('tariff-price-corrections.json');
const priceUndo = {};
priceDoc.fee_price_changes.forEach((c) => { (priceUndo[c.source_key] = priceUndo[c.source_key] || {})[c.option_index] = c; });
const priceBad = [];
const undone = fees.map((r) => {
	const ch = priceUndo[r.source_key];
	if (!ch) return r;
	const o = r.price_options.map((opt, i) => {
		if (!ch[i]) return opt;
		if (opt.amount_kurus !== ch[i].to_amount_try * 100) priceBad.push(r.source_key + '#' + i + ' manifest ' + opt.amount_kurus + ' ≠ katman ' + ch[i].to_amount_try * 100);
		return Object.assign({}, opt, { amount_kurus: ch[i].from_amount_try * 100 });
	});
	const amounts = o.map((x) => x.amount_kurus);
	return Object.assign({}, r, { price_options: o, min_amount_kurus: Math.min.apply(null, amounts), max_amount_kurus: Math.max.apply(null, amounts) });
});
check('fiyat katmanı yalnız listelediği tutarları değiştirir (1 kayıt: PVC Doğrama Montajcısı 14.500 → 14.000 TL)', priceBad.length === 0 && priceDoc.fee_price_changes.length === 1 && fees.find((r) => r.source_key === 'fee:insaat:3:pvc-dograma-montajcisi').min_amount_kurus === 1400000, priceBad.join('; '));
const inv = undone.map((r) => ({ k: r.source_key, i: r.source_index, n: r.profession_name, l: r.level, c: r.qualification_code, q: r.qualification_source_key, t: r.pricing_type, o: r.price_options, v: r.vat_included, p: r.certificate_print_fee_kurus, s: r.source_name, pg: r.source_page, mn: r.min_amount_kurus, mx: r.max_amount_kurus }));
check('ücret kimliği/ad/seviye/kod/fiyat/KDV/basım değişmedi (altın özet; fiyat katmanı geri alınmış)', sha(inv) === GOLDEN_FEE_INVARIANT, sha(inv));
check('%20 KDV dahil + 1.500 TL basım hariç her kayıtta', fees.every((r) => r.vat_included === true && r.certificate_print_fee_kurus === 150000));
const qinv = quals.map((r) => ({ k: r.source_key, c: r.code, n: r.name, l: r.level, rv: r.revision }));
check('yeterlilik kimliği/kod/ad/seviye değişmedi (altın özet)', sha(qinv) === GOLDEN_QUAL_INVARIANT, sha(qinv));
check('enerji görseli/açıklaması elektrik içermiyor', !/elektrik/i.test(JSON.stringify(sectors.find((s) => s.slug === 'enerji'))));

process.stdout.write('\n' + pass + ' geçti, ' + fail + ' kaldı\n');
process.exit(fail ? 1 : 0);
